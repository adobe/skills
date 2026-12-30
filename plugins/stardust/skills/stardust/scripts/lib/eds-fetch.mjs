/**
 * skills/stardust/scripts/lib/eds-fetch.mjs: owns how a script sends many requests to the delivery hosts
 * (`*.aem.live`, `*.aem.page`). Edge Delivery allows 200 requests per second from one IP address to one host name and
 * answers 429 above that. A blocked host can stay blocked for many minutes (#163). Rollout's done-check and verify
 * and deploy's deploy-batch send through it.
 *
 *   edsFetcher({ rps, fetchImpl, now, sleep, backoffMs }) returns request(url, init). `backoffMs` is the four waits
 *   (a test makes them short).
 *     Make one fetcher per process. Every request it sends shares its pace and its blocked hosts.
 *     - Pace: per host name, `rps` per second. The default, EDS_RPS = 100, is half the limit, so gate browsers, hand
 *       checks and other tools keep the other half. STARDUST_EDS_RPS sets it. A value that is not a finite number
 *       above 0 throws, and the message names the variable. Requests start one at a time per host, each at least one
 *       interval after the last one started, so timers that fire late never release a burst.
 *     - A 429 holds the whole host for 2, 5, 15, then 30 s, or until its Retry-After (seconds or an HTTP date) when
 *       that is later. Retry-After: 0 is no hint, never "retry now". A 429 from a request sent before the hold
 *       extends the hold to its own Retry-After and counts no strike. The request that got a 429 is retried after
 *       the hold.
 *     - The first 429 halves the host's rate for the rest of the process. It never speeds up again.
 *     - One request gets 4 retries after a 429, each after a wait: a path the host keeps refusing while it answers
 *       others is RATE_LIMITED on its own, and the host is not blocked. The next request then waits for its pace only.
 *     - A fifth 429 in a row blocks the host, unless all of them were for one URL: then the count starts over, and
 *       five more in a row for another URL block it. So two refused paths in a row block the host, and a host that
 *       refuses everything gets 10 requests when asked one at a time. A Retry-After more than MAX_WAIT_MS (60 s) away
 *       blocks the host too: waiting that long inside a bulk check is the caller's decision, not this helper's. Every
 *       request to a blocked host returns RATE_LIMITED at once: no wait, nothing sent, and a request waiting out a
 *       hold wakes. Another host is not affected. Any answer that is not a 429, a 503 included, starts the count over
 *       and forgets the refused path, unless it comes during a hold.
 *     - A 503 is retried after the same waits, counted apart from the 429s. A 503 that outlasts them is the response.
 *       Every other answer is the response. A network error throws.
 *     - A redirect is followed here, not by fetch: each one is a request of its own, paced and counted on the host it
 *       goes to, at most 20. Authorization, Cookie and Proxy-Authorization are dropped when the origin changes. With
 *       `redirect: 'manual'` the redirect is the response.
 *   request.blocked(url) is true once the host of that URL is blocked: a caller that got RATE_LIMITED asks it whether
 *   the host refused, or only that path or a host it redirects to.
 *   RATE_LIMITED is the result of a request the host kept refusing. Compare it by identity. It has no status, so a
 *   caller cannot read it as "not found".
 */
export const EDS_RPS = 100;
export const RATE_LIMITED = Object.freeze({ rateLimited: true });
const BACKOFF_MS = [2000, 5000, 15000, 30000];
const MAX_WAIT_MS = 60000;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);
const MAX_REDIRECTS = 20; // as fetch
const CREDENTIALS = ['authorization', 'cookie', 'proxy-authorization']; // never sent on to another origin, as fetch

function rateFromEnv() {
  const raw = process.env.STARDUST_EDS_RPS;
  if (raw === undefined || raw === '') return EDS_RPS;
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) throw new Error(`STARDUST_EDS_RPS must be a finite number of requests per second above 0 (got ${raw})`);
  return n;
}

/** The time Retry-After names (seconds or an HTTP date), or 0 when it names none or names now. */
function retryAt(res, at) {
  const raw = res.headers && res.headers.get('retry-after');
  if (!raw) return 0;
  const s = Number(raw);
  if (Number.isFinite(s)) return s > 0 ? at + s * 1000 : 0;
  const date = Date.parse(raw);
  return Number.isFinite(date) && date > at ? date : 0;
}

/**
 * Resolves after ms, or at once when `signal` is aborted, before or during the wait (a host blocked while a request
 * waits out its hold or its 503 backoff). A wait that ends on its timer removes its listener: the host keeps one
 * signal for the whole run.
 */
export function abortableSleep(ms, signal) {
  return new Promise((resolve) => {
    if (signal?.aborted) { resolve(); return; }
    const onAbort = () => { clearTimeout(timer); resolve(); };
    const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, ms);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function edsFetcher({ rps = rateFromEnv(), fetchImpl = fetch, now = Date.now, sleep = abortableSleep, backoffMs = BACKOFF_MS } = {}) {
  const hosts = new Map();
  const hostOf = (url) => {
    const name = new URL(url).host;
    if (!hosts.has(name)) hosts.set(name, { interval: 1000 / rps, lastStart: -Infinity, holdUntil: 0, strikes: 0, slowed: false, blocked: false, gate: Promise.resolve(), unblock: new AbortController() });
    return hosts.get(name);
  };
  // One start at a time per host: each waits for the one before it, then for the pace and any hold, checked again
  // after every wait. The start time is the real one, so a late timer delays the next start instead of bunching it.
  const start = (h) => {
    const turn = h.gate.then(async () => {
      for (;;) {
        if (h.blocked) return false;
        const at = Math.max(h.lastStart + h.interval, h.holdUntil);
        if (at <= now()) { h.lastStart = now(); return true; }
        await sleep(at - now(), h.unblock.signal);
      }
    });
    h.gate = turn.then(() => {}, () => {});
    return turn;
  };
  const block = (h) => { h.blocked = true; h.unblock.abort(); };
  const on429 = (h, res, url, retries) => {
    if (!h.slowed) { h.slowed = true; h.interval *= 2; }
    const hint = retryAt(res, now());
    if (hint > now() + MAX_WAIT_MS) return block(h);
    if (now() < h.holdUntil) { h.holdUntil = Math.max(h.holdUntil, hint); return undefined; } // sent before the hold
    h.strikes += 1;
    // the one URL all the 429s in a row were for, or false
    h.oneUrl = h.strikes === 1 ? url : h.oneUrl === url && url;
    const five = h.strikes > backoffMs.length;
    if (five && (!h.oneUrl || (h.refused && h.refused !== url))) return block(h);
    // past the host's four waits, a retry waits by its own count; a request that gave up holds nobody
    h.holdUntil = Math.max(now() + (backoffMs[h.strikes - 1] ?? backoffMs[retries] ?? 0), hint);
    if (five) { h.refused = url; h.strikes = 0; } // that path alone, so far: the next one gets its own retries
    return undefined;
  };
  // an error in the body never hides the status that came before it
  const discard = async (res) => { try { await res.body?.cancel?.(); } catch { /* nothing to read */ } };
  const send = async (url, init) => {
    const h = hostOf(url);
    // Each request has its own budget of 4 retries after a 429 and 4 after a 503, apart from the host's count.
    for (let fours = 0, fives = 0; ;) {
      if (h.blocked || !(await start(h))) return RATE_LIMITED;
      const res = await fetchImpl(url, init);
      // answered: the next block starts over at 2 s, at the halved rate. An answer to a request sent before a hold does not
      // undo the hold's count.
      if (res.status !== 429 && now() >= h.holdUntil) { h.strikes = 0; h.refused = null; }
      if (res.status !== 429 && res.status !== 503) return res;
      if (res.status === 503 && fives === backoffMs.length) return res; // its body unread: the caller may read it
      await discard(res);
      if (res.status === 429) {
        on429(h, res, url, fours);
        if (fours === backoffMs.length) return RATE_LIMITED;
        fours += 1;
        continue;
      }
      await sleep(backoffMs[fives], h.unblock.signal);
      fives += 1;
    }
  };
  // fetch would follow a redirect inside one call, unpaced and on the first host's account: here each one is a send.
  const request = async (url, init) => {
    if ((init?.redirect ?? 'follow') !== 'follow') return send(url, init);
    let opts = { ...init, redirect: 'manual' }; // the method stays: every caller sends GET or HEAD, which no redirect changes
    for (let at = new URL(url), n = 0; ; n += 1) {
      const res = await send(at.href, opts);
      const location = REDIRECTS.has(res.status) && res.headers?.get('location');
      if (!location) return res;
      await discard(res);
      if (n === MAX_REDIRECTS) throw new Error(`more than ${MAX_REDIRECTS} redirects from ${url}`);
      const next = new URL(location, at);
      if (!/^https?:$/.test(next.protocol)) throw new Error(`redirect to ${next.protocol} not followed, from ${at.href}`);
      if (next.origin !== at.origin) {
        const headers = new Headers(opts.headers);
        for (const name of CREDENTIALS) headers.delete(name);
        opts = { ...opts, headers };
      }
      at = next;
    }
  };
  request.blocked = (url) => hostOf(url).blocked;
  return request;
}
