#!/usr/bin/env node
// skills/stardust/scripts/test/eds-fetch.test.mjs — the delivery-host fetch (lib/eds-fetch.mjs): it paces one host at
// its rate and never paces a second host against the first; a 429 is retried after the backoff (Retry-After: 0 is no
// hint), slows the host to half its rate, and a 429 that outlasts the retries is RATE_LIMITED, never a status — the host
// then gets no more requests; STARDUST_EDS_RPS sets the rate. A fake clock and a stub fetch: no network, no waiting.
// Run: node --test <this file>   (or node <this file>).
import assert from 'node:assert/strict';
import test from 'node:test';
import { edsFetcher, RATE_LIMITED, EDS_RPS } from '../lib/eds-fetch.mjs';

// A fake clock: sleep(ms) waits for the clock, drive(promise) moves time to the next timer until the promise settles.
// Nothing waits for real; concurrent requests interleave as they would on a real clock.
function fakeClock() {
  let t = 0;
  const timers = [];
  return {
    now: () => t,
    sleep: (ms) => new Promise((resolve) => { timers.push({ at: t + ms, resolve }); }),
    async drive(promise) {
      let settled = false;
      promise.then(() => { settled = true; }, () => { settled = true; });
      for (;;) {
        await new Promise((r) => { setImmediate(r); });
        if (settled) return promise;
        timers.sort((a, b) => a.at - b.at);
        const next = timers.shift();
        if (!next) throw new Error('nothing to wait for and the promise is not settled');
        t = Math.max(t, next.at);
        next.resolve();
      }
    },
  };
}
// sent records each request's host and send time; waits, every sleep the fetcher asked for.
function harness(answer, opts = {}) {
  const clock = fakeClock();
  const sent = [];
  const fetchImpl = async (url) => { sent.push({ host: new URL(url).host, at: clock.now() }); return answer(url, sent.length); };
  const request = edsFetcher({ fetchImpl, now: clock.now, sleep: clock.sleep, ...opts });
  const run = (fn) => clock.drive(fn());
  return { request, run, sent, now: clock.now };
}
const ok = () => ({ status: 200 });
const tooMany = (retryAfter) => ({ status: 429, headers: new Headers(retryAfter === undefined ? {} : { 'retry-after': retryAfter }) });
const maxInAnySecond = (times) => Math.max(...times.map((s) => times.filter((x) => x >= s && x < s + 1000).length));

test('one host gets no more than the rate in any second, spaced evenly; the default is 100 per second', async () => {
  assert.equal(EDS_RPS, 100);
  const h = harness(ok);
  await h.run(() => Promise.all(Array.from({ length: 300 }, (_, i) => h.request(`https://main--site--org.aem.live/p${i}`, { method: 'HEAD' }))));
  const times = h.sent.map((s) => s.at);
  assert.equal(maxInAnySecond(times), 100);
  assert.ok(times.every((x, i) => i === 0 || x - times[i - 1] === 10), 'evenly spaced, no burst');
});

test('a second host is not paced against the first', async () => {
  const h = harness(ok, { rps: 10 });
  const hosts = ['a--site--org.aem.live', 'a--site--org.aem.page'];
  await h.run(() => Promise.all(hosts.flatMap((host) => Array.from({ length: 20 }, (_, i) => h.request(`https://${host}/p${i}`)))));
  assert.ok(h.now() < 2000, `20 requests per host at 10 per second take about 2 s, not 4 s (took ${h.now()} ms)`);
  for (const host of hosts) assert.equal(maxInAnySecond(h.sent.filter((s) => s.host === host).map((s) => s.at)), 10, host);
});

test('a 429 once, then 200: the caller gets the 200 after one retry of 2 s, and the host runs at half its rate from then on', async () => {
  const h = harness((url, n) => (n === 1 ? tooMany() : ok()));
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/a'))).status, 200);
  assert.deepEqual(h.sent.map((s) => s.at), [0, 2000]);
  await h.run(() => Promise.all(Array.from({ length: 5 }, (_, i) => h.request(`https://main--site--org.aem.live/b${i}`))));
  const gaps = h.sent.slice(2).map((s, i) => s.at - h.sent[i + 1].at);
  assert.deepEqual(gaps, [20, 20, 20, 20, 20], 'half of 100 per second is one request per 20 ms');
});

test('a host that answers again starts its next block over at 2 s, still at half its rate', async () => {
  const h = harness((url, n) => (n === 1 || n === 3 ? tooMany() : ok()));
  await h.run(() => h.request('https://main--site--org.aem.live/a'));
  await h.run(() => h.request('https://main--site--org.aem.live/b'));
  assert.deepEqual(h.sent.map((s) => s.at), [0, 2000, 2020, 4020]);
});

test('a 429 holds the whole host for the backoff: a concurrent request to it waits too', async () => {
  const h = harness((url, n) => (n === 1 ? tooMany() : ok()));
  await h.run(() => Promise.all(['a', 'b', 'c'].map((p) => h.request(`https://main--site--org.aem.live/${p}`))));
  assert.equal(h.sent.length, 4);
  assert.ok(h.sent.slice(1).every((s) => s.at >= 2000), `nothing is sent to the host before the backoff ends (${h.sent.map((s) => s.at)})`);
});

test('Retry-After: 0 waits for the backoff, never retries at once; a longer Retry-After is honored', async () => {
  const zero = harness((url, n) => (n === 1 ? tooMany('0') : ok()));
  await zero.run(() => zero.request('https://main--site--org.aem.live/a'));
  assert.equal(zero.sent[1].at, 2000, 'Retry-After: 0 is no hint');
  const long = harness((url, n) => (n === 1 ? tooMany('9') : ok()));
  await long.run(() => long.request('https://main--site--org.aem.live/a'));
  assert.equal(long.sent[1].at, 9000, 'Retry-After: 9 waits 9 s');
  const bare = harness((url, n) => (n === 1 ? { status: 429 } : ok()));
  await bare.run(() => bare.request('https://main--site--org.aem.live/a'));
  assert.equal(bare.sent[1].at, 2000, 'an answer without headers waits for the backoff');
});

test('a 429 that persists is RATE_LIMITED after 4 retries (2, 5, 15, 30 s); the host then gets no more requests, another host still does', async () => {
  const h = harness((url) => (new URL(url).host.endsWith('.aem.live') ? tooMany() : ok()));
  assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/a')), RATE_LIMITED);
  assert.deepEqual(h.sent.map((s) => s.at), [0, 2000, 7000, 22000, 52000]);
  assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/b')), RATE_LIMITED);
  assert.equal(h.sent.length, 5, 'nothing more is sent to a host that keeps refusing');
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.page/b'))).status, 200);
});

test('requests already waiting on a host that becomes blocked return RATE_LIMITED without being sent', async () => {
  const h = harness(() => tooMany());
  const results = await h.run(() => Promise.all(['a', 'b', 'c'].map((p) => h.request(`https://main--site--org.aem.live/${p}`))));
  assert.ok(results.every((r) => r === RATE_LIMITED));
  assert.equal(h.sent.length, 5, 'one request per hold: the requests waiting on the host are never sent');
});

test('a 503 is retried; one that persists is returned as the response, not as RATE_LIMITED', async () => {
  const h = harness(() => ({ status: 503 }));
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/a'))).status, 503);
  assert.equal(h.sent.length, 5);
});

test('STARDUST_EDS_RPS sets the rate; a value that is not a number above 0 is an error that names it', async () => {
  const saved = process.env.STARDUST_EDS_RPS;
  try {
    for (const bad of ['0', '-5', 'fast']) {
      process.env.STARDUST_EDS_RPS = bad;
      assert.throws(() => edsFetcher(), /STARDUST_EDS_RPS/);
    }
    process.env.STARDUST_EDS_RPS = '20';
    const h = harness(ok);
    await h.run(() => Promise.all([0, 1, 2].map((i) => h.request(`https://main--site--org.aem.live/p${i}`))));
    assert.deepEqual(h.sent.map((s) => s.at), [0, 50, 100], '20 per second is one request per 50 ms');
  } finally {
    if (saved === undefined) delete process.env.STARDUST_EDS_RPS; else process.env.STARDUST_EDS_RPS = saved;
  }
});
