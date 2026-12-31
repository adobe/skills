#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * stopped.mjs, and check-once.mjs with a real Chrome: a check that is stopped leaves a page without a verdict. The next check releases it: no other page waits for it, its
 * unfinished round is given back once, and --again takes it like the others. A check that still works keeps its page, also one of another session.
 *   node test/stopped.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { siteFixture } from './lib/check-fixture.mjs';
import { beforeOf, command, judgedNow, leftOf, me, released, releasedLine, startOf } from '../stopped.mjs';

const gone = spawnSync(process.execPath, ['-e', '']).pid; const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore', detached: true }); // another session's
let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
check('who judges a page: its process by number and start; a number that came back, or one of another machine, is another process', () => {
  const now = { pending: '360', by: other.pid, since: startOf(other.pid) }; assert.ok(now.since); assert.equal(judgedNow(now), true, 'another session'); assert.equal(judgedNow({ ...now, since: undefined }), true, 'a record of an older version');
  assert.equal(judgedNow({ ...now, since: 'Mon Jan 1 00:00:00 2001' }), false); assert.equal(judgedNow({ ...now, by: gone }), false); assert.equal(judgedNow({ ...now, pending: undefined }), false); assert.equal(judgedNow({ pending: '360' }), false); assert.equal(judgedNow({ pending: '360', ...me() }), false, 'this one'); assert.equal(judgedNow(null), false);
  assert.equal(judgedNow({ pending: '360', by: 1, since: startOf(1) }), true, 'another user\'s'); assert.equal(judgedNow({ pending: '360', by: 1, since: 'another' }), false);
});
const was = { inputs: 'a', rounds: 2, widths: { 360: { pass: false, fails: 2, look: 'x' }, 768: { pass: true, look: 'y' } } };
const lost = { slug: 'a', inputs: 'b', rounds: 3, pending: '768', by: 9, since: 's', looks: 9, before: beforeOf(was, 2), widths: { 360: { pass: false, pct: 4, fails: 3, look: 'z' }, 768: { pass: false, pct: 5, look: 'z', fails: 0, counts: 1 } } };
check('released: still without a verdict, nobody\'s, and the rounds are those before it; the second time, and when its faults were told as final, they stay', () => {
  const { record, given } = released(lost); assert.equal(given, true); assert.deepEqual(record, { slug: 'a', inputs: 'a', rounds: 2, pending: '768', stopped: true, widths: { 360: { pass: false, pct: 4, fails: 2, look: 'x' }, 768: { pass: false, pct: 5 } } });
  for (const x of [{ ...lost, stopped: true }, { ...lost, widths: { ...lost.widths, 360: { ...lost.widths[360], said: true } } }, { ...lost, before: undefined }]) { const r = released(x); assert.equal(r.given, false); assert.equal(r.record.rounds, 3); assert.equal(r.record.widths[360].fails, 3); assert.equal(r.record.by, undefined); assert.equal(r.record.pending, '768'); }
});
check('what is left, and the line with the command', () => {
  const at = (more) => leftOf({ widths: { 360: { fails: 3 } }, ...more }, 3); assert.deepEqual([leftOf(was, 3), at(), at({ again: true }), at({ again: true, late: true })], ['rounds', 'again', 'late', 'none']);
  const go = command('s', 'again', ['check', '--eds-host', 'https://x.test', '--x', "it's"]); assert.equal(go, "node s/run-bg.mjs start --name again --slots 9 -- node s/check-once.mjs check --eds-host https://x.test --x 'it'\\''s'"); assert.equal(releasedLine([], go), null);
  assert.equal(releasedLine([{ name: 'a', given: true, left: 'again' }], go), `not judged, the check of it was stopped and its process is gone: a. No other page waits for it, and the round without a verdict does not count (once per page). Check it again: ${go}`);
  assert.match(releasedLine([{ name: 'a', given: true, left: 'rounds' }, { name: 'b', left: 'none' }], null), /does not count for a \(once per page\)\. b: every check is used, list it first in the report$/);
});
if (failed) process.exitCode = 1;

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:900px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; const high = { blog: 0, bad: 0 };
const t = await siteFixture('stopped', { slugs: ['blog', 'bad'], css: CSS, body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && high[p] ? `<section style="height:${high[p]}px;background:#f7ede8"></section>` : ''}</main>` });
if (t) {
  const change = (slug, h) => { high[slug] = h; t.put(`content/${slug}.html`, `<main><div>${slug} ${h}</div></main>`); }; const FILE = (slug) => `stardust/replica/gates/check/pages/${slug}.json`; const set = (slug, more) => t.put(FILE(slug), JSON.stringify({ ...t.file(slug), ...more })); let r;
  /** A check that is stopped while the live page is looked at for a second time: the faults were printed, no verdict was given. */
  const stop = async (...args) => { const n = t.steps('start').length; let done = false; const run = t.run(...args).finally(() => { done = true; }); for (let i = 0; i < 3000 && !done && !(t.steps('start').length > n && t.file('bad').before); i += 1) await new Promise((ok) => { setTimeout(ok, 20); }); assert.equal(done, false, 'it ended before it was stopped'); process.kill(t.steps('start').at(-1).pid, 'SIGTERM'); return run; };
  await t.check('stopped in its second round: the next check says so, the round does not count, and it is judged as if nothing had been', async () => {
    assert.equal((await t.freeze()).code, 0); change('bad', 60); r = await t.run(); assert.equal(r.code, 2, r.out); assert.equal(t.record('bad').fails, 1); assert.equal(t.file('bad').rounds, 1);
    change('bad', 80); r = await stop(); const left = t.file('bad'); assert.ok(left.pending && left.by && left.since && left.before, r.out); assert.equal(left.rounds, 2);
    r = await t.run(); assert.match(r.out, /^not judged, the check of it was stopped and its process is gone: bad\. No other page waits for it, and the round without a verdict does not count \(once per page\)$/m); assert.equal(t.record('bad').fails, 2, r.out); const now = t.file('bad'); assert.deepEqual([now.rounds, now.pending, now.by, now.before, now.stopped], [2, undefined, undefined, undefined, true]);
  });
  await t.check('a page out of rounds that was stopped holds no other one up: --again takes both; before it was given, the line has the command', async () => {
    const out = { ...t.record('bad'), fails: 3 }; set('bad', { widths: { 360: out }, rounds: 3 }); set('blog', { widths: { 360: { ...out } }, rounds: 3, pending: '360', by: gone });
    r = await t.run(); assert.equal(r.code, 2); assert.match(r.out, /its process is gone: blog\. No other page waits for it\. Check it again: node \S*run-bg\.mjs start --name again --slots 9 -- node \S*check-once\.mjs [^\n]*--again$/m); assert.equal(t.file('blog').by, undefined); assert.ok(t.file('blog').pending, 'still no pass and no verdict');
    change('bad', 90); r = await t.run('--again'); assert.doesNotMatch(r.out, /in work: /); assert.deepEqual([t.file('blog').again, t.file('bad').again], [true, true], r.out); assert.equal(t.record('blog').pass, true, r.out); assert.equal(t.record('bad').fails, 3);
  });
  await t.check('a check of another session that works holds it as before; the same number with another start does not', async () => {
    set('bad', { again: undefined, rounds: 3, widths: { 360: { ...t.record('bad'), fails: 3 } } }); const free = t.file('bad'); const busy = { pending: '360', by: other.pid, since: startOf(other.pid) }; set('blog', busy); r = await t.run('--again', '--only', 'bad'); assert.match(r.out, /in work: blog \(another check judges it now\)/); assert.equal(t.file('bad').again, undefined); assert.equal(t.file('blog').by, other.pid);
    t.put(FILE('bad'), JSON.stringify(free)); set('blog', { ...busy, since: 'another' }); r = await t.run('--again', '--only', 'bad'); assert.doesNotMatch(r.out, /in work: /); assert.equal(t.file('bad').again, true, r.out);
  });
  await t.check('stopped a second time, the round is not given back again: no way to more rounds', async () => {
    set('bad', { widths: { 360: { ...t.record('bad'), fails: 2 } }, rounds: 2, again: undefined }); change('bad', 100); t.put('stardust/replica/gates/all-360/bad/rechecks.json', '[]'); await stop('--only', 'bad'); const left = t.file('bad'); assert.equal(left.rounds, 3, 'at the stop'); r = await t.run('--only', 'bad'); assert.match(r.out, /its process is gone: bad\. No other page waits for it$/m); assert.ok(t.file('bad').rounds >= 3, 'not given back again'); assert.equal(t.record('bad').fails, 3);
  });
  other.kill(); t.end();
} else other.kill();
