#!/usr/bin/env node
/**
 * check-once.mjs: a page that is out of rounds and was fixed after its last one gets exactly one more check (the final one after that: check-once-final); without a fix it gets none,
 * and neither this one nor --again is spent while another page is in work.
 * Real Chrome, local servers. Run: node check-once-late.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { refusedPages, stillInWork } from '../check-once.mjs';

// a page with a service that refuses our address cannot pass: it holds up no other page. Never judged, or judged now, it still does
const row = (more) => ({ type: 'outside', owner: true, pass: false, refused: [{ page: '/map/', address: 'https://a.test/x' }], ...more });
assert.deepEqual([...refusedPages({ results: [row(), row({ owner: false, refused: [{ page: '/ours' }] }), { type: 'click-changes', owner: true }] })], ['/map']); assert.equal(refusedPages(null).size, 0);
const judged = { inputs: 'a', widths: { 360: { pass: false, pct: 2, fails: 1 } } }; const now = { record: judged, inputs: 'b', ready: true, busy: false };
assert.equal(stillInWork(now), 'failed, changed since'); assert.equal(stillInWork({ ...now, refused: true }), null); assert.equal(stillInWork({ ...now, refused: true, record: null }), 'not judged yet'); assert.ok(stillInWork({ ...now, refused: true, busy: true }));

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box;background:#e8eef7}.wide{white-space:nowrap;width:max-content}\n';
// the live page scrolls sideways to its long line; the build cuts it off. The other page is too high: only its picture shows that
let high = 300; const long = 'This line is much too long for a small screen, and a visitor of the live page swipes to the end of it to read the rest of what it says about this';
const t = await siteFixture('check-once-late', { slugs: ['cut', 'high', 'calm'], css: CSS, body: (p, side) => `<main><section><p${p === 'cut' ? ` class="wide">${long}` : '>A page with one part too many, or none'}</p></section>${p === 'high' && side === 'build' ? `<section style="height:${high}px"></section>` : ''}</main>` });
if (!t) process.exit(0); t.put('blocks/card/card.css', '.card { color: red; }\n'); // without blocks/ nothing says what a page is made of
const CUT = 'body.build main{overflow-x:clip}'; const code = (more) => t.put('styles/styles.css', `${CSS}${more}\n`); let r; const last = /failed after its last round, not measured: list it first in the report: /;
await t.check('both pages use up their rounds, --again included', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out);
  for (const n of [1, 2, 3, 4]) { code(`${CUT}p{letter-spacing:${n / 100}px}`); high += 10; r = await t.run(...(n === 4 ? ['--again'] : [])); assert.equal(r.code, 2, r.out); }
  assert.match(t.record('cut').reasons.join(), /text cut off/); for (const p of ['cut', 'high']) { assert.equal(t.file(p).again, true); assert.equal(t.record(p).fails, 3); }
});
await t.check('nothing changed: no extra check', async () => {
  const was = [t.file('cut'), t.file('high')]; r = await t.run(); assert.equal(r.code, 2, r.out); assert.match(r.out, last); assert.match(r.out, /cut 360: it draws what it drew when it failed/); assert.match(r.out, /high 360: it draws what it drew when it failed/); assert.deepEqual([t.file('cut'), t.file('high')], was);
});
await t.check('a change that leaves the cause: no extra check, and it is not used up', async () => {
  code(`${CUT}p{letter-spacing:0.05px}`); r = await t.run('--only', 'cut'); assert.equal(r.code, 2, r.out); assert.match(r.out, /cut 360: text cut off/); assert.equal(t.file('cut').late, undefined); assert.equal(t.record('cut').fails, 3);
});
await t.check('the cause is fixed while another page is in work: the last check is kept, --again too, and it says for whom', async () => {
  const fix = 'body.build p.wide{width:auto;overflow-x:auto}'; const calm = (px) => `body.build.calm section{height:${px}px}`; const kept = /keeps its last check until no other page is in work, because they share code: cut(, high)?\n {2}in work: calm \(failed, changed since\)\. Check (without --only|again) when they pass/;
  code(`${CUT}${calm(600)}`); r = await t.run('--only', 'calm'); assert.equal(t.record('calm').fails, 1, r.out);
  code(`${fix}${calm(620)}`); r = await t.run(); assert.match(r.out, kept); assert.doesNotMatch(r.out, /list it first in the report/); assert.equal(t.file('cut').late, undefined); assert.equal(t.record('cut').fails, 3); assert.equal(t.record('calm').fails, 2, r.out);
  code(`${fix}${calm(500)}`); r = await t.run('--only', 'cut'); assert.match(r.out, kept); assert.equal(t.file('cut').late, undefined, 'the other page was changed and not judged yet');
  code(`${CUT}${calm(500)}`); r = await t.run('--only', 'calm'); assert.equal(t.record('calm').pass, true, r.out);
});
await t.check('the cause is fixed: judged once more, by the whole gate, and it passes', async () => {
  code('body.build p.wide{width:auto;overflow-x:auto}'); r = await t.run('--only', 'cut'); assert.equal(r.code, 0, r.out); assert.match(r.out, /cut: fixed after its last round, checked once more/); assert.doesNotMatch(r.out, /nothing left/, 'the other page still has a check'); assert.match(r.out, /1 of 1 page/); const x = t.record('cut'); assert.equal(x.pass, true); assert.ok(x.pct !== null && x.pixelPass, JSON.stringify(x)); assert.equal(t.steps('picture').at(-1).reused, undefined, 'photographed'); assert.equal(t.file('cut').late, true);
});
await t.check('a page that fails its extra check gets no second one', async () => {
  high += 10; r = await t.run('--only', 'high'); assert.equal(r.code, 2, r.out); assert.match(r.out, /high: fixed after its last round/); assert.match(r.out, /0 of 1 page/); assert.match(r.out, /nothing left that this run may do: every page passes but high/); assert.equal(t.file('high').late, true); assert.equal(t.record('high').fails, 3);
  high = 0; code('body.build p.wide{width:auto;overflow-x:auto}p{letter-spacing:0.06px}'); r = await t.run('--only', 'high'); assert.equal(r.code, 2, r.out); assert.match(r.out, last); assert.match(r.out, /changed after its last check: high\. One final check comes with the check of all pages, without --only/); assert.doesNotMatch(r.out, /fixed after its last round/); assert.equal(t.record('high').pass, false); assert.match(r.out, /nothing left/); assert.match(t.get('stardust/replica/gates/check/summary.md'), /nothing left that this run may do: every page passes but high, with every check used but the final one/);
});
t.end();
