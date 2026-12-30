#!/usr/bin/env node
/**
 * check-once.mjs: what fails on the home page is told as soon as the frozen picture and a second look at the live page agree, while the further looks for
 * another layout go on. Another layout found then takes it back; a newer check of the home page ends the looks, and the round counts. Real Chrome, local
 * servers. Run: node check-once-home-told.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { counted, homeTold, ROUNDS, uncounted } from '../check-once.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; const high = { build: 60, live: 0 };
const t = await siteFixture('check-once-home-told', { slugs: ['index', 'other'], css: CSS, body: (p, side) => `<main><section><p>The page called ${p}</p></section>${p === 'index' && high[side] ? `<section style="height:${high[side]}px;background:#f7ede8"></section>` : ''}</main>` });
if (!t) process.exit(0);
const W = ['--widths', '360,768']; const home = (h) => { high.build = h; t.put('content/index.html', `<main><div>index ${h}</div></main>`); }; const count = (step, slug = 'index') => { try { return t.steps(step).filter((x) => x.slug === slug).length; } catch { return 0; } };
const until = async (f) => { for (let i = 0; i < 1800; i += 1) { if (f()) return; await new Promise((ok) => { setTimeout(ok, 100); }); } throw new Error('waited 3 minutes for nothing'); };
const fails = () => Object.values(t.file('index').widths).map((r) => r.fails || 0); let r; let first; const FILE = 'stardust/replica/gates/check/pages/index.json';
await t.check('the line: every cause, where it is looked at further, what a new check does; a width that is measured again is not named', () => {
  const widths = { 360: { pass: false, reasons: ['too high'], counts: 2 }, 768: { pass: false, reasons: ['too low'], counts: 1 }, 1440: { pass: true, reasons: [] } }; const say = (more) => homeTold({ slug: 'index', widths, more: [360], moved: [], again: false, ...more });
  assert.match(say(), /^NOW: the home page fails [^\n]*begin the repair now[^\n]*--only index\. 360: too high; 768: too low\. The live page is looked at up to 3 more times at 360, [^\n]*this round counts as failed$/); assert.match(say({ moved: [768] }), /360: too high\. Not 768: measured again\./);
  widths[360].counts = ROUNDS; assert.match(say(), /--only index --again, once\./); assert.equal(say({ again: true, early: true }), null, 'no check left: nothing to begin with');
  assert.deepEqual(counted({ fails: 1, counts: 2, said: true, pass: false }), { fails: 2, pass: false }); assert.deepEqual(uncounted({ fails: 1, counts: 2, said: true }), { fails: 1 });
});
await t.check('told before the third load of the live page; the verdict and the round are written after the last', async () => {
  r = await t.freeze(...W); assert.equal(r.code, 0, r.out); r = await t.run(...W); assert.equal(r.code, 2, r.out); assert.doesNotMatch(r.out, /begin the repair now/, 'a first failure waits for no look'); first = t.get(FILE);
  home(90); const run = t.run(...W, '--only', 'index'); await until(() => count('told')); assert.ok(count('second look') <= 3, 'one look at each width, one more may have ended'); assert.ok(t.file('index').pending); assert.deepEqual(fails(), [1, 1], 'no round before the last look');
  r = await run; assert.equal(r.code, 2, r.out); assert.equal(count('second look'), 8, r.out); assert.deepEqual(fails(), [2, 2]); assert.equal(t.file('index').pending, undefined); assert.equal(r.out.match(/begin the repair now/g).length, 1); assert.doesNotMatch(r.out, /taken back/);
  assert.ok(Object.values(t.file('index').widths).every((x) => x.counts === undefined && x.said === undefined)); assert.equal(t.file('index').looks, undefined);
});
/** As after its first failed check, and changed since: the next check fails for the second time. */
const start = () => { for (const w of [360, 768]) t.put(`stardust/replica/gates/all-${w}/index/rechecks.json`, '[]'); high.build = 80; high.live = 0; t.put('content/index.html', '<main><div>index anew</div></main>'); t.put(FILE, first); };
await t.check('a newer check of it ends the looks: they stop, the round counts once, and the newer one judges what is here now', async () => {
  start(); const looks = count('second look'); const told = count('told'); const old = t.run(...W, '--only', 'index'); await until(() => count('told') > told); home(0); const now = await t.run(...W, '--only', 'index'); const was = await old;
  assert.equal(now.code, 0, now.out); assert.match(now.out, /index: its faults were told by the check before: that round counts as failed/); assert.ok(count('second look') - looks < 8, `${count('second look') - looks} looks`); assert.equal(count('looks ended'), 1, was.out);
  assert.match(was.out, /index: a newer check of it has begun/); assert.doesNotMatch(was.out, /^NEXT: /m); assert.equal(was.code, 2); assert.ok(Object.values(t.file('index').widths).every((x) => x.pass)); assert.equal(t.file('index').looks, undefined);
});
await t.check('the same with what still fails: one round for the check that was ended, one for the newer', async () => {
  start(); const told = count('told'); const old = t.run(...W, '--only', 'index'); await until(() => count('told') > told); home(120); const now = await t.run(...W, '--only', 'index'); await old; assert.equal(now.code, 2, now.out); assert.deepEqual(fails(), [3, 3], now.out);
});
await t.check('another layout found late, which ours is like: taken back in a line NOW, no round counts, and it passes in the same check', async () => {
  start(); const told = count('told'); const run = t.run(...W, '--only', 'index'); await until(() => count('told') > told); high.live = 80; r = await run; high.live = 0;
  assert.equal(r.code, 0, r.out); assert.match(r.out, /^NOW: taken back for index at 360/m); assert.match(r.out, /^NOW: taken back for index at 768/m); assert.ok(r.out.indexOf('begin the repair now') < r.out.indexOf('taken back')); assert.ok(Object.values(t.file('index').widths).every((x) => x.pass && !x.fails), JSON.stringify(t.file('index').widths).slice(0, 300));
});
t.end();
