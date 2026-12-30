#!/usr/bin/env node
/**
 * check-once.mjs: a home page that failed goes back into a check by itself. The check says so at once, while it judges the others; a check of the home
 * page alone beside it takes nobody along and is done before it; without another check it takes along who was never judged, as before. It uses
 * its rounds as every page does. Real Chrome, local servers. Run: node check-once-home-beside.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { causesOf, homeAgain, homeNext, repairedLine, ROUNDS } from '../check-once.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; let more = 60;
const SLOW = [...'abcdefghij'].map((x) => `slow-${x}`);
// our copy of these has a timer left for 9 s, so that the check of all pages still works when the home page is back
const t = await siteFixture('check-once-home-beside', { env: { STARDUST_REPAIRED_MS: '1500' }, slugs: ['index', ...SLOW, 'later'], css: CSS, body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && p === 'index' && more ? `<section style="height:${more}px;background:#f7ede8"></section>` : ''}</main>${side === 'build' && p.startsWith('slow') ? '<script>setTimeout(()=>{},9000)</script>' : ''}` });
if (!t) process.exit(0);
t.put('blocks/none/none.css', ''); // a project whose files can be told apart
let r; const home = (h) => { more = h; t.put('content/index.html', `<main><div>index ${h}</div></main>`); }; const has = (f) => { try { return f(); } catch { return false; } };
const until = async (f) => { for (let i = 0; i < 2400; i += 1) { if (has(f)) return; await new Promise((ok) => { setTimeout(ok, 100); }); } throw new Error('waited 4 minutes for nothing'); };
await t.check('the line: only for a home page that failed, has a check left and others behind it', () => {
  const row = { pass: false, reasons: ['360: height'] }; assert.match(homeAgain({ slug: 'index', row, fails: 1, left: 2 }), /^NOW: the home page failed, 2 other[^\n]*--only index\. 360: height$/);
  assert.match(homeAgain({ slug: 'index', row, fails: ROUNDS, left: 2 }), /^NOW: the home page failed, its 3 rounds are used, 2 other[^\n]*--only index --again, once\. 360: height$/);
  for (const x of [{ left: 0 }, { fails: ROUNDS, again: true, early: true }, { row: { ...row, pass: true } }, { row: { ...row, owed: true } }, { row: { ...row, error: 'not read' } }]) assert.equal(homeAgain({ slug: 'index', row, fails: 1, left: 2, ...x }), null, JSON.stringify(x));
  assert.match(homeNext({ slug: 'index', row, fails: 1 }), /^NEXT: the home page\. .*check it alone \(--only index\)/); assert.match(homeNext({ slug: 'index', row, fails: ROUNDS }), /--only index --again, once\)/); assert.match(homeAgain({ slug: 'index', row, fails: ROUNDS, again: true, left: 2 }), /its 3 rounds and --again are used, 2 other[^\n]*--only index: it gets one more check at once, this once only\. 360: height$/); assert.match(homeNext({ slug: 'index', row, fails: ROUNDS, again: true }), /\(--only index: it gets one more check at once, this once only\), before/);
  for (const x of [{ fails: ROUNDS, again: true, early: true }, { row: { ...row, pass: true } }, { row: { ...row, owed: true } }]) assert.equal(homeNext({ slug: 'index', row, fails: 1, ...x }), null, JSON.stringify(x));
});
await t.check('what to repair: first what is no picture, each in its own words, then where the pictures differ; nothing is left out', () => {
  const film = '360, 768: film: hero.mp4 does not play on the live page'; const link = '1440: action "More" leads nowhere: there is no #more on the page'; const spots = '360: something the live page does not show at x 104, y 1256 (56×8 px); something the live page does not show at x 0, y 4248 (40×24 px); 6 more such spots';
  const row = { pass: false, reasons: ['360: pixel aligned 9.18% (unaligned 24.04%) > 1%', spots, film, '768: pixel 7.88% > 1% (hint: a box; 20% of it)', link] };
  assert.equal(causesOf(row.reasons), `${film}; ${link}; then the pictures differ at 360 (9.18%), 768 (7.88%), 8 place(s) named`); assert.equal(causesOf(['360: pixel 2% > 1%']), 'the pictures differ at 360 (2%)'); assert.equal(causesOf([film]), film);
  assert.match(homeNext({ slug: 'index', row, fails: 1 }), /^NEXT: the home page\. Repair all its causes in one go: 360, 768: film: hero\.mp4 .* then the pictures differ .*\. Then publish it and check it alone \(--only index\), before/); assert.match(homeAgain({ slug: 'index', row, fails: 1, left: 2 }), /--only index\. 360, 768: film: /);
});
await t.check('it fails: said before the others are judged; repaired and checked beside them, it passes first and takes nobody along', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out); const all = t.run('--only', ['index', ...SLOW].join(','));
  await until(() => t.record('index').pass === false && !t.file('index').pending); home(0); await until(() => t.steps('home repaired').length === 1); const sums = () => t.get('stardust/replica/gates/check/summary.md').split('\n')[0]; assert.match(sums(), /^\*\*NOT FINISHED: this check still runs/); const one = await t.run('--only', 'index'); assert.match(sums(), /^\*\*NOT FINISHED: (another|this) check still runs/, 'the big one writes it anew every 20 s'); const big = await all; assert.match(sums(), /^# Quick check: /);
  assert.equal(one.code, 0, one.out); assert.equal(t.record('index').pass, true); assert.match(one.out, /1 of 1 page/); assert.doesNotMatch(one.out, /taken along|NOW: /);
  assert.doesNotMatch(big.out, /^NEXT: /m, 'it passed beside this check'); assert.ok(big.out.indexOf('NOW: the home page failed, 10 other') > 0 && big.out.indexOf('NOW: ') < big.out.indexOf('[2/11]'), big.out); assert.equal(big.out.match(/NOW: /g).length, 2, big.out); assert.match(big.out, /^NOW: the home page's files changed since it failed\. .* -- node stardust\/scripts\/replica\/check-once\.mjs --only index --eds-host http/m);
  const ends = t.steps('done').map((x) => x.of); assert.deepEqual(ends, [1, 11], 'the home page was done first'); for (const p of SLOW) assert.equal(t.record(p).pass, true);
});
await t.check('repaired while the check goes on, and nobody checks it: said once, with the whole command', () => {
  const args = ['--eds-host', 'https://a.example', '--only', 'index,b', '--again', '--dismiss', '.a b']; const l = (x) => repairedLine({ slug: 'index', fails: 1, again: false, args, dir: 'stardust/scripts/replica', ...x });
  assert.equal(l({}), "NOW: the home page's files changed since it failed. When its repair is published, do not wait for the end of this check: node stardust/scripts/replica/run-bg.mjs start --name home-after-1 --slots 9 -- node stardust/scripts/replica/check-once.mjs --only index --eds-host https://a.example --dismiss '.a b'");
  assert.match(l({ fails: ROUNDS }), /--only index --again --eds-host/); assert.match(l({ fails: ROUNDS, again: true }), /home-after-3-again .*--only index --eds-host/);
});
await t.check('without another check: before its second round it takes along the type never judged, and says nothing', async () => {
  home(60); r = await t.run('--only', 'index'); assert.equal(r.code, 2, r.out); assert.match(r.out, /taken along before the second rounds: later/); assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page/); assert.ok(r.out.indexOf('] index') < r.out.indexOf('] later'), r.out); assert.equal(t.record('later').pass, true);
});
await t.check('its rounds are the usual ones: after the last the line names --again, and after that the one more check it gets at once', async () => {
  const again = (h) => { home(h); t.put('content/later.html', `<main><div>later ${h}</div></main>`); };
  for (const h of [70, 80]) { again(h); r = await t.run(); assert.equal(r.code, 2, r.out); const line = h === 80 ? /NOW: the home page failed, its 3 rounds are used, \d+ other[^\n]*--only index --again, once/ : /NOW: the home page failed, \d+ other[^\n]*--only index\. /; if (/\[12\/12\] index/.test(r.out)) assert.doesNotMatch(r.out, /NOW: the home page failed/, 'judged last after its second look: nobody is left to go on beside; what fails was told before that'); else assert.match(r.out, line); }
  assert.equal(t.record('index').fails, ROUNDS); home(90); r = await t.run('--only', 'index'); assert.match(r.out, /set aside after 3 failed rounds, not measured[^\n]*: index/);
  again(100); r = await t.run('--again'); assert.equal(r.code, 2, r.out); assert.equal(t.file('index').again, true); assert.equal(t.record('index').fails, ROUNDS); assert.doesNotMatch(r.out, /--again, once/); assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page.*one more check at once/);
});
t.end();
