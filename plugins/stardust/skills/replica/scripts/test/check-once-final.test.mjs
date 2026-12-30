#!/usr/bin/env node
/**
 * check-once.mjs: a page that has used all its checks and was changed since gets one final check, with all pages like it, when nothing else is open. It passes or stays open;
 * its faults are not named again and there is no second one. Without a change it gets none.
 * Real Chrome, local servers. Run: node check-once-final.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { finalChecks, finalLines, stillFailing } from '../check-once.mjs';

const pass = { pass: true, pct: 0 }; const bad = { pass: false, pct: 3, fails: 3 }; const rec = (slug, r, more = {}) => ({ slug, record: { widths: { 360: r }, ...more } }); const spent = { slug: 'a', last: true, late: true, final: false, changed: true };
const ask = (more, others = []) => finalChecks({ aside: [spent], inWork: [], whole: true, others: [rec('a', bad), rec('b', pass), ...others], ...more });
assert.deepEqual(ask().now, [spent]); for (const x of [{ changed: false }, { final: true }, { late: false }]) assert.deepEqual(ask({ aside: [{ ...spent, ...x }] }).now, []);
assert.deepEqual(ask({ whole: false }), { now: [], kept: ['a'], open: [] }); assert.deepEqual(ask({ inWork: ['c (not judged yet)'] }, [{ slug: 'c', record: null }]).open, ['c (not judged yet)']); assert.deepEqual(ask({}, [rec('c', { ...bad, fails: 1 })]), { now: [], kept: ['a'], open: ['c'] });
assert.equal(ask({}, [{ ...rec('c', bad), refused: true }, rec('d', { pass: false, owed: true })]).now.length, 1); assert.equal(ask({ aside: [spent, { slug: 'c', last: true, late: false, changed: false }] }, [rec('c', bad)]).now.length, 1, 'one that is given up holds up no other');
assert.equal(stillFailing({ 360: { look: 'x' } }, { 360: { look: 'y', missing: [{ text: 'gone' }], content: [] } }, true), null); assert.match(stillFailing({ 360: { look: 'x' } }, { 360: { look: 'x' } }, true), /it draws what it drew/);
const line = (r, page) => finalLines([{ slug: 'a', pass: r.pass, now: true, page: { widths: { 360: r }, ...page } }]); assert.match(line(bad, { late: true }).join(), /^NOW all checks of a are used but one/); assert.deepEqual(line(bad, { late: true, final: true }), []); assert.deepEqual(line(bad, {}), []); assert.match(line(pass, { late: true, final: true }).join(), /^passed at its final check: a/);

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; const high = { right: 100, wrong: 100, calm: 0 };
const t = await siteFixture('check-once-final', { slugs: Object.keys(high), css: CSS, body: (p, side) => `<main><section><p>A page with one part too many, or none</p></section>${side === 'build' && high[p] ? `<section style="height:${high[p]}px"></section>` : ''}</main>` });
if (!t) process.exit(0); t.put('blocks/card/card.css', '.card { color: red; }\n'); let r; let n = 0; const code = () => t.put('styles/styles.css', `${CSS}p{letter-spacing:${n += 0.01}px}\n`); const slugs = ['right', 'wrong'];
const file = (p) => `stardust/replica/gates/check/pages/${p}.json`; const last = /failed after its last round, not measured: list it first in the report: right, wrong/;
await t.check('two pages have used all their checks; nothing is changed: no final one', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out); code(); r = await t.run(); assert.equal(r.code, 2, r.out); assert.equal(t.record('calm').pass, true, r.out);
  for (const p of slugs) { const x = t.file(p); t.put(file(p), JSON.stringify({ ...x, again: true, late: true, widths: { 360: { ...x.widths[360], fails: 3 } } })); }
  r = await t.run(); assert.equal(r.code, 2, r.out); assert.match(r.out, last); assert.doesNotMatch(r.out, /final check/); for (const p of slugs) assert.equal(t.file(p).final, undefined);
});
await t.check('changed: not with --only', async () => {
  high.right = 0; high.wrong = 60; code(); r = await t.run('--only', 'right'); assert.match(r.out, /changed after its last check: right\. One final check comes with the check of all pages/); assert.equal(t.file('right').final, undefined); assert.equal(t.record('right').pass, false);
});
await t.check('all pages: both get it at once. One passes, the other stays open and its faults are not told', async () => {
  r = await t.run(); assert.equal(r.code, 2, r.out); for (const p of slugs) { assert.match(r.out, new RegExp(`${p}: changed after its last check: this is its final one`)); assert.equal(t.file(p).final, true); }
  assert.match(r.out, /passed at its final check: right/); assert.match(r.out, /✗ wrong — failed its final check: it stays open/); assert.doesNotMatch(r.out, /wrong[^\n]*(height [+-]|pixel|fix it)/); assert.equal(t.record('right').pass, true); assert.equal(t.record('wrong').pass, false); assert.match(r.out, /every page passes but wrong, with every check used\. /);
  assert.equal(JSON.parse(t.get('stardust/replica/gates/check/summary.json')).rows.find((x) => x.slug === 'right').final, true);
});
await t.check('repaired after it: refused, for good', async () => { high.wrong = 0; code(); r = await t.run(); assert.equal(r.code, 2, r.out); assert.doesNotMatch(r.out, /this is its final one|One final check/); assert.equal(t.record('wrong').pass, false); assert.match(r.out, /every page passes but wrong, with every check used\. /); });
t.end();
