#!/usr/bin/env node
// skills/stardust/scripts/test/eds-fetch.test.mjs — the delivery-host fetch (lib/eds-fetch.mjs): it paces one host at
// its rate and never paces a second host against the first; a 429 is retried after the backoff (Retry-After: 0 is no
// hint), slows the host to half its rate, and a 429 that outlasts the retries is RATE_LIMITED, never a status — the host
// then gets no more requests; STARDUST_EDS_RPS sets the rate. A fake clock and a stub fetch: no network, no waiting.
// Run: node --test <this file>   (or node <this file>).
import assert from 'node:assert/strict';
import test from 'node:test';
import { getEventListeners } from 'node:events';
import { createServer } from 'node:http';
import { abortableSleep, edsFetcher, RATE_LIMITED, EDS_RPS } from '../lib/eds-fetch.mjs';

// A fake clock: sleep(ms) waits for the clock, drive(promise) moves time to the next timer until the promise settles.
// Nothing waits for real; concurrent requests interleave as they would on a real clock.
function fakeClock({ start = 0, stall = null } = {}) {
  let t = start;
  let stalled = false;
  const timers = [];
  return {
    now: () => t,
    // as abortableSleep: an aborted signal ends the wait at once, before or during it, and leaves no listener behind
    sleep: (ms, signal) => new Promise((resolve) => {
      if (signal?.aborted) { resolve(); return; }
      const onAbort = () => { const i = timers.indexOf(timer); if (i !== -1) timers.splice(i, 1); resolve(); };
      const timer = { at: t + ms, resolve: () => { signal?.removeEventListener('abort', onAbort); resolve(); } };
      timers.push(timer);
      signal?.addEventListener('abort', onAbort, { once: true });
    }),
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
        // `stall` { at, ms }: the event loop is busy once, so every timer due in that window fires late, together
        if (stall && !stalled && t >= stall.at) { stalled = true; t += stall.ms; }
        next.resolve();
      }
    },
  };
}
// sent records each request's host and send time; waits, every sleep the fetcher asked for.
function harness(answer, opts = {}, clockOpts = {}) {
  const clock = fakeClock(clockOpts);
  const sent = [];
  const fetchImpl = async (url) => { sent.push({ host: new URL(url).host, path: new URL(url).pathname, at: clock.now() }); return answer(url, sent.length, clock); };
  const request = edsFetcher({ fetchImpl, now: clock.now, sleep: clock.sleep, ...opts });
  const run = (fn) => clock.drive(fn());
  return { request, run, sent, now: clock.now, sleepUntil: (at) => clock.sleep(at - clock.now()) };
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
  assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/c')), RATE_LIMITED);
  assert.equal(h.sent.length, 10, 'the first refused path may be alone: /b is retried too, then nothing more is sent');
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.page/b'))).status, 200);
});

test('requests already waiting on a host that becomes blocked return RATE_LIMITED without being sent', async () => {
  const h = harness(() => tooMany());
  const results = await h.run(() => Promise.all(['a', 'b', 'c'].map((p) => h.request(`https://main--site--org.aem.live/${p}`))));
  assert.ok(results.every((r) => r === RATE_LIMITED));
  assert.equal(h.sent.length, 5, 'one request per hold: the requests waiting on the host are never sent');
});

test('timers that fire late never release a burst: every request starts at least one interval after the last one (#1016 F4)', async () => {
  const h = harness(ok, {}, { stall: { at: 100, ms: 65 } });
  await h.run(() => Promise.all(Array.from({ length: 200 }, (_, i) => h.request(`https://main--site--org.aem.live/p${i}`))));
  const times = h.sent.map((s) => s.at);
  assert.ok(times.every((x, i) => i === 0 || x - times[i - 1] >= 10), `no two requests closer than 10 ms (${times.slice(0, 12)})`);
  assert.ok(maxInAnySecond(times) <= 100);
});

test('a blocked host answers RATE_LIMITED at once: no pacing slot, no clock time, no request (#1016 F2)', async () => {
  const h = harness(() => tooMany());
  for (const p of ['a', 'b']) await h.run(() => h.request(`https://main--site--org.aem.live/${p}`));
  const [at, count] = [h.now(), h.sent.length];
  const results = await h.run(() => Promise.all(Array.from({ length: 1000 }, (_, i) => h.request(`https://main--site--org.aem.live/p${i}`))));
  assert.ok(results.every((r) => r === RATE_LIMITED));
  assert.deepEqual([h.now(), h.sent.length], [at, count]);
});

test('a Retry-After longer than a minute is never cut short: the host is RATE_LIMITED, not retried early (#1016 F3)', async () => {
  const h = harness(() => tooMany('120'));
  assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/a')), RATE_LIMITED);
  assert.equal(h.sent.length, 1);
});

test('a Retry-After as an HTTP date is honored (#1016 F3)', async () => {
  const start = Date.parse('2026-12-17T08:00:00Z');
  const h = harness((url, n) => (n === 1 ? tooMany(new Date(start + 9000).toUTCString()) : ok()), {}, { start });
  await h.run(() => h.request('https://main--site--org.aem.live/a'));
  assert.equal(h.sent[1].at - start, 9000);
});

test('a 429 that arrives during a hold, from a request sent before it, extends the hold to its longer hint without a new strike (#1016 F3)', async () => {
  const h = harness(async (url, n, clock) => { await clock.sleep(50); return n === 1 ? tooMany() : n === 2 ? tooMany('9') : ok(); });
  await h.run(() => Promise.all(['a', 'b'].map((p) => h.request(`https://main--site--org.aem.live/${p}`))));
  assert.deepEqual(h.sent.slice(0, 2).map((s) => s.at), [0, 10]);
  assert.ok(h.sent.slice(2).every((s) => s.at >= 10 + 50 + 9000), `nothing before the longer hint ends (${h.sent.map((s) => s.at)})`);
  assert.ok(h.sent.slice(2).every((s) => s.at < 20000), 'one strike: the next hold would have been 5 s on top');
});

test('a 503 does not use up the 429 retries: four 503s, then a 429, then 200 is the 200 (#1016 F5)', async () => {
  const answers = [503, 503, 503, 503, 429, 200];
  const h = harness((url, n) => (answers[n - 1] === 429 ? tooMany() : { status: answers[n - 1] }));
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/a'))).status, 200);
  assert.equal(h.sent.length, 6);
});

test('a 503 between 429s starts the count over: 429s that are not in a row never block the host (#1016 F5)', async () => {
  const answers = [429, 503, 429, 503, 429, 503, 429, 503, 200];
  const h = harness((url, n) => (answers[n - 1] === 429 ? tooMany() : { status: answers[n - 1] ?? 200 }));
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/a'))).status, 200);
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/b'))).status, 200, 'the host is not blocked');
});

test('a 200 that arrives during a hold, from a request sent before it, does not start the count over', async () => {
  // /slow was sent first and answers 200 late, while the 429s keep the host on hold: the host still blocks at the fifth
  const h = harness(async (url, n, clock) => { if (url.endsWith('/slow')) { await clock.sleep(1000); return ok(); } return tooMany(); });
  const [slow, other] = await h.run(() => Promise.all([h.request('https://main--site--org.aem.live/slow'), h.request('https://main--site--org.aem.live/b')]));
  assert.equal(slow.status, 200);
  assert.equal(other, RATE_LIMITED);
  assert.equal(h.sent.length, 6, 'one /slow, then five 429s for /b');
});

test('a host blocked while a request waits out a hold answers new requests at once, not after the hold', async () => {
  // Every answer takes 40 ms. /a (sent at 0) gets a 429 at 40: a 2 s hold, and /a waits it out to retry. /c (sent at
  // 10, before the hold) gets a 429 with a Retry-After of 5 minutes at 50: the host is blocked. A request made at 60
  // gets RATE_LIMITED at 60, not when /a's wait ends.
  const h = harness(async (url, n, clock) => { await clock.sleep(40); return tooMany(url.endsWith('/c') ? '300' : undefined); });
  let lateAt = null;
  const results = await h.run(() => Promise.all([
    h.request('https://main--site--org.aem.live/a'),
    h.request('https://main--site--org.aem.live/c'),
    (async () => { await h.sleepUntil(60); const r = await h.request('https://main--site--org.aem.live/late'); lateAt = h.now(); return r; })(),
  ]));
  assert.deepEqual(h.sent.map((s) => s.at), [0, 10]);
  assert.ok(results.every((r) => r === RATE_LIMITED));
  assert.equal(lateAt, 60);
});

test('one path the host keeps refusing while other paths answer: that path is RATE_LIMITED after 5 tries, the host is not blocked (#1016 round 2)', async () => {
  const h = harness(async (url, n, clock) => { await clock.sleep(50); return url.endsWith('/bad') ? tooMany() : ok(); });
  const urls = ['bad', ...Array.from({ length: 300 }, (_, i) => `p${i}`)].map((p) => `https://main--site--org.aem.live/${p}`);
  const results = await h.run(() => Promise.all(urls.map((u) => h.request(u))));
  assert.equal(results[0], RATE_LIMITED);
  assert.equal(h.sent.filter((x) => x.path === '/bad').length, 5, 'one try and 4 retries');
  assert.ok(results.slice(1).every((r) => r.status === 200));
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/after'))).status, 200, 'the host still answers');
});

test('a 503 that outlasts its retries is returned with its body unread (#1016 round 2)', async () => {
  const h = harness(() => new Response('unavailable', { status: 503 }));
  const res = await h.run(() => h.request('https://main--site--org.aem.live/a'));
  assert.equal(res.status, 503);
  assert.equal(await res.text(), 'unavailable');
});

test('a host blocked while a request waits out an earlier hold wakes that request at once (#1016 round 2)', async () => {
  // Every answer takes 40 ms. /a (sent at 0) gets a 429 with Retry-After: 60 at 40: a hold to 60040, and /a waits.
  // /c (sent at 10) gets a 429 with Retry-After: 300 at 50: blocked. /a returns RATE_LIMITED at 50, not at 60040.
  const h = harness(async (url, n, clock) => { await clock.sleep(40); return tooMany(url.endsWith('/c') ? '300' : '60'); });
  const done = {};
  const at = (p) => h.request(`https://main--site--org.aem.live/${p}`).then((r) => { done[p] = h.now(); return r; });
  const results = await h.run(() => Promise.all([at('a'), at('c')]));
  assert.ok(results.every((r) => r === RATE_LIMITED));
  assert.deepEqual(done, { a: 50, c: 50 });
});

test('a 503 that arrives after the host was blocked returns RATE_LIMITED at once, without its backoff (#1016 round 3)', async () => {
  // /a (sent at 0) answers 503 at 50. /b (sent at 10) answers 429 with Retry-After: 300 at 32: blocked.
  const h = harness(async (url, n, clock) => (url.endsWith('/a') ? (await clock.sleep(50), { status: 503 }) : (await clock.sleep(22), tooMany('300'))));
  const done = {};
  const at = (p) => h.request(`https://main--site--org.aem.live/${p}`).then((r) => { done[p] = h.now(); return r; });
  const results = await h.run(() => Promise.all([at('a'), at('b')]));
  assert.ok(results.every((r) => r === RATE_LIMITED));
  assert.deepEqual(done, { a: 50, b: 32 });
});

test('abortableSleep leaves no listener behind when its timer ends, and ends at once on a signal aborted before or during it (#1016 round 3)', async () => {
  const c = new AbortController();
  for (let i = 0; i < 50; i += 1) await abortableSleep(1, c.signal);
  assert.equal(getEventListeners(c.signal, 'abort').length, 0);
  const during = abortableSleep(60000, c.signal);
  c.abort();
  const t = Date.now();
  await during;
  await abortableSleep(60000, c.signal);
  assert.ok(Date.now() - t < 1000);
});

test('the real timers: one path the host keeps refusing ends RATE_LIMITED while the others answer, and the host is not blocked (#1016 round 3)', async () => {
  const request = edsFetcher({ rps: 1000, backoffMs: [1, 1, 1, 1], fetchImpl: async (url) => (url.endsWith('/bad') ? tooMany() : new Response('ok')) });
  const results = await Promise.all(['bad', ...Array.from({ length: 50 }, (_, i) => `p${i}`)].map((p) => request(`https://main--site--org.aem.live/${p}`)));
  assert.equal(results[0], RATE_LIMITED);
  assert.ok(results.slice(1).every((r) => r.status === 200));
  assert.equal((await request('https://main--site--org.aem.live/after')).status, 200);
});

test('a 503 is retried; one that persists is returned as the response, not as RATE_LIMITED', async () => {
  const h = harness(() => ({ status: 503 }));
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/a'))).status, 503);
  assert.equal(h.sent.length, 5);
});

test('STARDUST_EDS_RPS sets the rate; a value that is not a number above 0 is an error that names it', async () => {
  const saved = process.env.STARDUST_EDS_RPS;
  try {
    for (const bad of ['0', '-5', 'fast', 'Infinity', '1e309']) {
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

test('a 429 whose body stream is in error is RATE_LIMITED, not an exception (#1055 item 5)', async () => {
  const h = harness(() => new Response(new ReadableStream({ start(c) { c.error(new Error('stream broke')); } }), { status: 429 }));
  assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/a')), RATE_LIMITED);
  assert.equal(h.sent.length, 5);
});

// A real server: fetch follows a redirect inside one call, which a stub fetch cannot show.
async function serve(t, answer) {
  const seen = [];
  const server = createServer((req, res) => {
    seen.push({ path: req.url, at: performance.now(), headers: req.headers });
    const [status, headers = {}] = answer(req.url);
    res.writeHead(status, headers); res.end();
  });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { seen, base: `http://127.0.0.1:${server.address().port}` };
}

test('a redirect to the same host is paced as a request of its own (#1055 item 2)', async (t) => {
  const a = await serve(t, (url) => (url === '/old' ? [301, { location: '/new' }] : [200]));
  const res = await edsFetcher({ rps: 5 })(`${a.base}/old`);
  assert.equal(res.status, 200);
  assert.deepEqual(a.seen.map((s) => s.path), ['/old', '/new']);
  const gap = a.seen[1].at - a.seen[0].at;
  assert.ok(gap >= 150, `at 5 per second the two requests are 200 ms apart (were ${gap.toFixed(1)} ms)`);
});

test('a 429 from the host a redirect leads to blocks that host, never the one that redirected (#1055 item 2)', async (t) => {
  const b = await serve(t, () => [429, { 'retry-after': '120' }]);
  const a = await serve(t, (url) => (url === '/old' ? [302, { location: `${b.base}/new` }] : [200]));
  const request = edsFetcher({ rps: 1000 });
  assert.equal(await request(`${a.base}/old`), RATE_LIMITED);
  assert.deepEqual([a, b].map((s) => request.blocked(`${s.base}/old`)), [false, true], 'blocked() is about the host of the URL it gets');
  const healthy = await request(`${a.base}/healthy`);
  assert.equal(healthy.status, 200, `the redirecting host still answers (sent to it: ${a.seen.map((s) => s.path)})`);
  assert.equal(await request(`${b.base}/other`), RATE_LIMITED);
  assert.deepEqual(b.seen.map((s) => s.path), ['/new'], 'the refusing host gets nothing more');
});

test('a redirect to another origin loses the credentials for good, in every form of headers, as with fetch; the same origin keeps them (#1055 item 2)', async (t) => {
  const plain = { Authorization: 'Bearer x', cookie: 'a=1', 'Proxy-Authorization': 'Basic y', 'x-kept': 'yes' };
  const other = await serve(t, (url) => (url === '/new' ? [302, { location: '/newer' }] : [200]));
  const first = await serve(t, (url) => (url === '/old' ? [301, { location: '/moved' }] : [302, { location: `${other.base}/new` }]));
  const held = (s) => ['authorization', 'cookie', 'proxy-authorization', 'x-kept'].filter((n) => s.headers[n]);
  for (const send of [fetch, edsFetcher({ rps: 1000 })]) {
    for (const headers of [plain, new Headers(plain), Object.entries(plain)]) {
      first.seen.length = 0; other.seen.length = 0;
      assert.equal((await send(`${first.base}/old`, { headers })).status, 200);
      assert.deepEqual(first.seen.map(held), Array(2).fill(['authorization', 'cookie', 'proxy-authorization', 'x-kept']));
      assert.deepEqual(other.seen.map(held), [['x-kept'], ['x-kept']], `${send.name}, ${headers.constructor.name}`);
    }
  }
});

test('redirects without end throw after 20, as with fetch; a redirect the caller handles itself is returned (#1055 item 2)', async (t) => {
  const a = await serve(t, () => [302, { location: '/again' }]);
  const request = edsFetcher({ rps: 1000 });
  for (const send of [fetch, request]) {
    a.seen.length = 0;
    await assert.rejects(send(`${a.base}/again`));
    assert.equal(a.seen.length, 21, send.name);
  }
  assert.equal((await request(`${a.base}/again`, { method: 'HEAD', redirect: 'manual' })).status, 302);
  assert.equal(a.seen.length, 22);
});

test('a redirect to something that is not http or https throws, as with fetch (#1055 item 2)', async (t) => {
  const a = await serve(t, () => [302, { location: 'data:text/plain,hello' }]);
  for (const send of [fetch, edsFetcher({ rps: 1000 })]) await assert.rejects(send(`${a.base}/a`), send.name);
});

test('one refused path asked on its own, nothing else in flight, does not block the host (#1055 item 1)', async () => {
  const h = harness((url) => (url.endsWith('/bad') ? tooMany() : ok()));
  assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/bad')), RATE_LIMITED);
  assert.equal(h.request.blocked('https://main--site--org.aem.live/good'), false);
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/good'))).status, 200);
  assert.deepEqual(h.sent.slice(-2).map((s) => s.at), [52000, 52020], 'the healthy page waits for its pacing slot only');
});

test('a refused path asked again backs off again: every retry waits (#1055 item 1)', async () => {
  const h = harness(() => tooMany());
  for (const _ of [1, 2]) assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/bad')), RATE_LIMITED);
  assert.deepEqual(h.sent.map((s) => s.at), [0, 2000, 7000, 22000, 52000, 52020, 54020, 59020, 74020, 104020]);
  assert.equal(h.request.blocked('https://main--site--org.aem.live/bad'), false, 'the same path twice is still one path');
});

test('a refused path asked again after an answer in between: its first retry waits too (#1055 item 1)', async () => {
  // /ok answers at 2000, so the first request for /bad gives up at the host's fourth 429 in a row, and the second one starts at the fifth
  const h = harness((url) => (url.endsWith('/bad') ? tooMany() : ok()));
  await h.run(() => Promise.all(['bad', 'ok'].map((p) => h.request(`https://main--site--org.aem.live/${p}`))));
  await h.run(() => h.request('https://main--site--org.aem.live/bad'));
  assert.deepEqual(h.sent.filter((s) => s.path === '/bad').map((s) => s.at), [0, 2020, 4020, 9020, 24020, 54020, 56020, 58020, 63020, 78020]);
});

test('blocked(url) says whether the host is blocked: a second refused path right after the first one blocks it, another host is not (#1055 item 1)', async () => {
  const h = harness((url) => (url.endsWith('/c') ? ok() : tooMany()));
  const at = (p) => `https://main--site--org.aem.live/${p}`;
  await h.run(() => h.request(at('a')));
  assert.equal(h.request.blocked(at('a')), false);
  await h.run(() => h.request(at('b')));
  assert.equal(h.request.blocked(at('a')), true);
  assert.equal(h.request.blocked('https://main--site--org.aem.page/a'), false);
  assert.equal(await h.run(() => h.request(at('c'))), RATE_LIMITED);
  assert.equal(h.sent.length, 10);
});

test('a refused path, then one 429 for the next one: the next one gets its own retries and its 200 (#1070 review)', async () => {
  let b = 0;
  const h = harness((url) => (url.endsWith('/a') || (url.endsWith('/b') && (b += 1) === 1) ? tooMany() : ok()));
  assert.equal(await h.run(() => h.request('https://main--site--org.aem.live/a')), RATE_LIMITED);
  assert.equal((await h.run(() => h.request('https://main--site--org.aem.live/b'))).status, 200);
  assert.deepEqual(h.sent.slice(-2).map((s) => s.at), [52020, 54020]);
});

test('an answer that is not a 429 between two refused paths: neither blocks the host (#1070 review)', async () => {
  for (const status of [200, 404]) {
    const h = harness((url) => (/\/(a|b)$/.test(url) ? tooMany() : { status }));
    const got = [];
    for (const p of ['a', 'ok', 'b', 'ok']) got.push(await h.run(() => h.request(`https://main--site--org.aem.live/${p}`)));
    assert.deepEqual(got.map((r) => (r === RATE_LIMITED ? 429 : r.status)), [429, status, 429, status]);
  }
});

// 100 paths asked by 8 workers, as done-check does, each answer taking `ms`
async function eightWorkers(refused, ms) {
  const count = 100;
  const h = harness(async (url, n, clock) => { await clock.sleep(ms); return refused(new URL(url).pathname) ? tooMany() : ok(); });
  const results = new Map(); let next = 0;
  const worker = async () => { while (next < count) { const p = `/p${next}`; next += 1; results.set(p, await h.request(`https://main--site--org.aem.live${p}`)); } };
  await h.run(() => Promise.all(Array.from({ length: 8 }, worker)));
  return { ...h, limited: [...results].filter(([, r]) => r === RATE_LIMITED).map(([p]) => p) };
}

test('8 requests at a time: a host that refuses everything is blocked before 100 paths are asked (#1070 review)', async () => {
  for (const ms of [5, 50]) {
    const h = await eightWorkers(() => true, ms);
    assert.equal(h.limited.length, 100);
    assert.equal(h.request.blocked('https://main--site--org.aem.live/'), true);
    assert.ok(h.sent.length <= 20, `${h.sent.length} requests`);
  }
});

test('8 requests at a time: refused paths among healthy ones do not block the host, next to each other or not (#1070 review)', async () => {
  for (const [ms, refused] of [5, 50].flatMap((x) => [[x, ['/p20']], [x, ['/p20', '/p21']], [x, ['/p20', '/p21', '/p22', '/p23']]])) {
    const h = await eightWorkers((p) => refused.includes(p), ms);
    assert.deepEqual(h.limited.sort(), refused);
    assert.equal(h.request.blocked('https://main--site--org.aem.live/'), false);
  }
});
