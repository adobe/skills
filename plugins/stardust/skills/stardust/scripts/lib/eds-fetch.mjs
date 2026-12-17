/**
 * skills/stardust/scripts/lib/eds-fetch.mjs: owns how a script sends many requests to the delivery hosts
 * (`*.aem.live`, `*.aem.page`). Edge Delivery allows 200 requests per second from one IP address to one host name and
 * answers 429 above that. A blocked host can stay blocked for many minutes (#163). Rollout's done-check (the live
 * probes) and deploy's deploy-batch (the delivered .plain.html check) send through it.
 *
 *   edsFetcher({ rps, fetchImpl, now, sleep, backoffMs }) returns request(url, init). `backoffMs` is the four waits
 *   (a test makes them short).
 *     Make one fetcher per process. Every request it sends shares its pace and its blocked hosts.
 *     - Pace: per host name, evenly spaced, `rps` per second. The default, EDS_RPS = 100, is half the limit, so gate
 *       browsers, hand checks and other tools keep the other half. STARDUST_EDS_RPS sets it. A value that is not a
 *       number above 0 throws, and the message names the variable.
 *     - A 429 holds the whole host for 2, 5, 15, then 30 s, or for Retry-After when that is longer. Retry-After: 0
 *       is no hint, never "retry now". The request that got it is retried after the hold.
 *     - The first 429 halves the host's rate for the rest of the process. It never speeds up again.
 *     - A fifth 429 in a row blocks the host. Every request to it then returns RATE_LIMITED at once, and nothing more
 *       is sent to it. Another host is not affected. An answer that is not a 429 starts the count over.
 *     - A 503 is retried after the same waits, and a 503 that outlasts them is the response. Every other answer is the
 *       response. A network error throws.
 *   RATE_LIMITED is the result of a request the host kept refusing. Compare it by identity. It has no status, so a
 *   caller cannot read it as "not found".
 */
export const EDS_RPS = 100;
export const RATE_LIMITED = Object.freeze({ rateLimited: true });
const BACKOFF_MS = [2000, 5000, 15000, 30000];
const MAX_WAIT_MS = 60000;

function rateFromEnv() {
  const raw = process.env.STARDUST_EDS_RPS;
  if (raw === undefined || raw === '') return EDS_RPS;
  const n = Number(raw);
  if (!(n > 0)) throw new Error(`STARDUST_EDS_RPS must be a number of requests per second above 0 (got ${raw})`);
  return n;
}

function retryAfterMs(res) {
  const s = Number(res.headers && res.headers.get('retry-after'));
  return s > 0 ? s * 1000 : 0;
}

export function edsFetcher({ rps = rateFromEnv(), fetchImpl = fetch, now = Date.now, sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }), backoffMs = BACKOFF_MS } = {}) {
  const hosts = new Map();
  const hostOf = (url) => {
    const name = new URL(url).host;
    if (!hosts.has(name)) hosts.set(name, { interval: 1000 / rps, next: 0, holdUntil: 0, strikes: 0, slowed: false, blocked: false });
    return hosts.get(name);
  };
  // Wait for this request's slot: the pace, and any hold a 429 put on the host while it waited.
  const paced = async (h) => {
    for (;;) {
      const at = Math.max(now(), h.next, h.holdUntil);
      h.next = at + h.interval; // reserved before the wait, so concurrent callers queue behind each other
      if (at > now()) await sleep(at - now());
      if (h.blocked || h.holdUntil <= now()) return;
    }
  };
  // A 429 that arrives during a hold is from a request sent before it: no new strike.
  const strike = (h, res) => {
    if (now() < h.holdUntil) return;
    h.strikes += 1;
    if (!h.slowed) { h.slowed = true; h.interval *= 2; }
    if (h.strikes > backoffMs.length) { h.blocked = true; return; }
    h.holdUntil = now() + Math.min(MAX_WAIT_MS, Math.max(backoffMs[h.strikes - 1], retryAfterMs(res)));
  };
  return async function request(url, init) {
    const h = hostOf(url);
    for (let attempt = 0; ; attempt += 1) {
      await paced(h);
      if (h.blocked) return RATE_LIMITED;
      const res = await fetchImpl(url, init);
      if (res.status !== 429 && res.status !== 503) {
        if (now() >= h.holdUntil) h.strikes = 0; // answered again: the next block starts over at 2 s, at the halved rate
        return res;
      }
      await res.body?.cancel?.();
      if (res.status === 429) strike(h, res);
      if (attempt === backoffMs.length) return res.status === 429 ? RATE_LIMITED : res;
      if (res.status === 503) await sleep(backoffMs[attempt]);
    }
  };
}
