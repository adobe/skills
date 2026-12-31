#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * drift.mjs, alone and through check-once.mjs with a real Chrome: a page that fails because small differences in height add up names the first box; a real difference does not.
 *   node test/drift.test.mjs
 */
import assert from 'node:assert/strict';
import { driftHint, exactOf, exactOurs, firstDrift, isDrift, namedStep, sayDrift, stepHint } from '../drift.mjs';
import { nudged } from '../pixel-compare.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

// a page of ten boxes, 100 px each; `tall` = how much higher some of ours are, `off` = one that only stands differently itself
const page = (tall = {}, off = {}, room = {}) => { let y = 0; return Array.from({ length: 12 }, (_, i) => { y += room[i] || 0; const at = y + (off[i] || 0); const h = 100 + (tall[i] || 0); y += h; return { key: `text ${i}`, text: `Text ${i}`, kind: i % 2 ? 'image' : 'text', box: [at, h, at, h] }; }); };
const live = page(); assert.equal(firstDrift(live, page()), null); assert.equal(firstDrift(live, page({}, { 4: 5 })), null, 'one that is off alone moves nothing');
assert.deepEqual(firstDrift(live, page({ 3: 0.14, 7: 0.14 })), { y: 300, kind: 'image', text: 'Text 3', next: 'Text 4', live: 100, ours: 100.14, more: 1 });
{ const d = firstDrift(live, page({ 1: 0.03, 3: 0.03 })); assert.equal(d.y, 100, 'two that add up'); assert.equal(d.ours, 100.03); }
{ const d = firstDrift(live, page({ 1: 0.02, 3: 0.04, 5: 0.04 })); assert.equal(d.text, 'Text 3', 'the first of the largest, not the first that is off by a step of rounding'); }
assert.equal(firstDrift(live, page({ 1: 0.02 }, { 4: 0.3, 5: 0.3, 6: 0.3, 7: 0.3, 8: 0.3, 9: 0.3, 10: 0.3, 11: 0.3 }))?.room, true, 'one that explains a small part of it is not the cause: the room is');
{ const d = firstDrift(live, page({}, {}, { 5: -0.4 })); assert.equal(d.room, true); assert.deepEqual([d.y, d.live, d.ours], [400, 100, 99.6]); }
assert.equal(firstDrift(live, page().slice(0, 3)), null); assert.equal(firstDrift([], []), null);
const table = { cols: ['end', 'parent', 'sel', 'y', 'h'], rows: [[5, -1, 'body', 0, 500], [3, 0, 'figure', 10, 100.36], [3, 1, 'div', 10, 100.36], [3, 2, 'img', 10, 100.1], [4, 0, 'p', 120, 20]] };
assert.deepEqual(exactOf([{ n: 3, kind: 'image', text: 'A' }, { n: 4, kind: 'text', text: 'B' }], table).map((i) => i.box), [[10, 100.1, 10, 100.36], [120, 20, 120, 20]], 'the box around a picture that holds nothing else');
assert.equal(isDrift({ pass: false, pct: 1.64, nudged: { pct: 0.87 } }), true); assert.equal(isDrift({ pass: false, pct: 1.64, nudged: { pct: 1.2 } }), false); assert.equal(isDrift({ pass: false, pct: 1.64 }), false); assert.equal(isDrift({ pass: true, pct: 0.9, nudged: { pct: 0.1 } }), false); assert.equal(sayDrift({ pass: false, pct: 2, nudged: { pct: 0.5 } }, null), null);
{ const px = { pass: false, pct: 1.64, nudged: { pct: 0.87 } }; const read = { exact: page({ 3: 0.14 }) }; assert.match(driftHint(px, { exact: () => live }, read), /^hint: 0\.77 of the 1\.64 %/); // a broken record says nothing and ends nothing
  for (const exact of [() => exactOf([{ n: 0 }], { cols: null }), () => { throw new Error('no table'); }, () => null]) assert.equal(driftHint(px, { exact }, read), null); assert.equal(driftHint(px, null, read), null); assert.equal(driftHint(null, null, {}), null); assert.equal(driftHint(px, { exact: () => live }, { exact: [{}] }), null); }
// a step: the room above box 5 is 22 px too wide, box 8 is 76 px too low
{ const ours = page({ 8: -76 }, {}, { 5: 22 }); assert.deepEqual(namedStep([490, 22], live, ours), { y: 400, kind: 'text', text: 'Text 4', live: 0, ours: 22, next: { kind: 'image', text: 'Text 5' } }); assert.deepEqual(namedStep([900, -76], live, ours), { y: 800, kind: 'text', text: 'Text 8', live: 100, ours: 24 });
  assert.equal(namedStep([500, 40], live, ours), null, 'no box and no room is off by as much'); assert.equal(namedStep([500, 22], live, page({}, { 5: 22 })), null, 'one that stands lower alone is no step'); assert.equal(namedStep([500, 22], live, []), null);
  // the words are as high on both sides, the box around them is not: that is said, or a run would make the words higher
  const boxed = (o) => live.map((i, n) => { const [y, h] = i.box; return { ...i, box: n === 8 ? o : n > 8 ? [y - 16, h, y - 16, h] : i.box }; }); const y8 = live[8].box[0]; const hint = (o, l = live) => stepHint({ pass: false, aligned: { used: true, steps: [{ y: live[9].box[0], shift: -16 }] } }, { exact: () => l }, { exact: boxed(o) });
  const room = (at) => live.map((i, n) => (n === 8 ? { ...i, box: at } : i)); assert.match(hint([y8, 84, y8, 84], room([y8, 84, y8, 100])), /the box around the text "Text 8" \(y 800\) is 100 px high on the live page and 84 here, the text itself 84 px on both: what differs is the room below it\. Repair/);
  assert.match(hint([y8, 84, y8, 84], room([y8 + 16, 84, y8, 100])), /what differs is the room above it/); assert.match(hint([y8, 84, y8, 84]), /: the text "Text 8" \(y 800\) is 100 px high on the live page and 84 here\. Repair/); assert.match(hint([y8, 60, y8, 84]), /: the box around the text "Text 8" \(y 800\) is 100 px high on the live page and 84 here\. Repair/);
  assert.equal(hint([y8, 110, y8, 84], room([y8, 110, y8, 100])), null, 'words that stand out of their box');
  const px = { pass: false, aligned: { used: true, steps: [{ y: 490, shift: 22 }, { y: 900, shift: -76 }, { y: 950, shift: 3 }] } }; assert.equal(stepHint(px, { exact: () => live }, { exact: ours }), 'hint: heights that are off, each moves all that is below it: from the end of the text "Text 4" (y 400) to the top of the picture "Text 5" it is 0 px on the live page and 22 here; the text "Text 8" (y 800) is 100 px high on the live page and 24 here. Repair them together');
  assert.equal(stepHint({ ...px, pass: true }, { exact: () => live }, { exact: ours }), null); assert.equal(stepHint(px, { exact: () => { throw new Error('no table'); } }, { exact: ours }), null); assert.equal(stepHint(px, null, null), null); assert.equal(stepHint(null, null, null), null); }
{ // strips: 300 rows, the second strip one row lower
  const w = 4; const at = (f) => { const b = Buffer.alloc(w * 300 * 4, 255); for (let y = 0; y < 300; y += 1) for (let i = 0; i < w * 3; i += 1) b[y * w * 4 + i + (i / 3 | 0)] = f(y); return b; }; // eslint-disable-line no-bitwise
  const A = at((y) => (y % 7) * 30); const B = at((y) => ((y > 150 ? y - 1 : y) % 7) * 30); const countDiff = (x, y, _, wide, rows, reds) => { let n = 0; for (let r = 0; r < rows; r += 1) { let c = 0; for (let p = 0; p < wide; p += 1) if (x[(r * wide + p) * 4] !== y[(r * wide + p) * 4]) c += 1; n += c; if (reds) reds[r] = c; } return n; };
  const reds = new Int32Array(300); countDiff(A, B, null, w, 300, reds); assert.ok(reds.reduce((n, c) => n + c) > 500); assert.ok(nudged(A, B, w, 300, { countDiff, reds }).pct <= 50.4, 'the last strip has no row below it'); assert.equal(nudged(A, A, w, 300, { countDiff, reds: new Int32Array(300) }).pct, 0);
}

const words = (i) => `<p>Line ${i}: the quick brown fox jumps over the lazy dog, and nobody in this house minds it much.</p>`;
// each box ends within a pixel: 0.3 px more above it draws about every third line one pixel lower, more often than the comparison follows
const long = (first, red = '') => Array.from({ length: 200 }, (_, i) => `${i % 2 ? `<figure style="height:${i === 5 ? first : 40.37}px"><img alt="Drawing ${i}" width="120" height="40" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='60' height='40'%3E%3Crect width='60' height='40' fill='%23246'/%3E%3C/svg%3E"></figure>` : ''}${i === 20 && red ? `<div style="height:900px;background:${red}"></div>` : ''}${words(i)}`).join('');
const stepped = (live) => Array.from({ length: 60 }, (_, i) => `${i === 20 ? `<div style="height:300px;background:${live ? '#246' : '#a24'}"></div>` : ''}<p style="background:hsl(${(i * 47) % 360} 60% 80%);min-height:${20 + ((i * 13) % 47)}px;${i === 10 ? `margin-bottom:${live ? 88 : 110}px` : i === 40 ? `padding-bottom:${live ? 76 : 0}px` : ''}">Line ${i}: the quick brown fox jumps over the lazy dog.</p>`).join('');
const t = await siteFixture('drift', { slugs: ['creeps', 'real', 'steps'], css: 'body{margin:0;font:14px/20px sans-serif;color:#000}main{padding:20px}p,h1{margin:0 0 10px}figure{margin:0 0 10px;overflow:hidden}img{display:block}',
  body: (p, side) => `<main><h1>Page ${p}</h1>${p === 'steps' ? stepped(side === 'live') : p === 'creeps' ? long(side === 'live' ? 40.37 : 40.67) : long(40.37, side === 'live' ? '#246' : '#a24')}</main>` });
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); const why = (p) => t.record(p).reasons.join('\n');
await t.check('the record of our page says how wide each text is, where that is known', () => {
  const box = [1, 2, 3, 4]; assert.deepEqual(exactOurs([{ n: 3, text: 'A', kind: 'text', x: 47.2, w: 363.9 }, { n: 4, text: 'B', kind: 'text' }], { 3: box, 4: box }).map((x) => x.across), [[47, 364], undefined]);
});
await t.check('one box a little too high: it is named, with both heights, and the page still fails', () => {
  assert.equal(t.record('creeps').pass, false, r.out); assert.match(why('creeps'), /^pixel [\d.]+% > 1% \(hint: [\d.]+ of the [\d.]+ % is text and pictures 1 or 2 px too high or low\. It begins at y \d+: the box of the picture "drawing 5" is 40\.36 px high on the live page and 40\.6\d here: take the height of the live box\)$/m, `${why('creeps')} ${JSON.stringify((({ pct, nudged, aligned }) => ({ pct, nudged, used: aligned.used, why: aligned.reason }))(JSON.parse(t.get('stardust/replica/gates/all-360/creeps/pixel.json'))))}`);
});
await t.check('a real difference: no hint', () => { assert.equal(t.record('real').pass, false, r.out); assert.doesNotMatch(why('real'), /hint:/); });
await t.check('two wrong heights: both are named by what stands there, in the first check', () => {
  assert.equal(t.record('steps').pass, false, r.out); assert.match(why('steps'), /^pixel .*hint: heights that are off, .*from the end of the text "Line 10: [^"]*" \(y \d+\) to the top of the text "Line 11: [^"]*" it is 88 px on the live page and 110 here; the text "Line 40: [^"]*" \(y \d+\) is (\d+) px high on the live page and \d+ here\. Repair them together/m, `${why('steps')} ${JSON.stringify(t.record('steps').steps)}`);
});
await t.check('the log has how many pictures are as high as on the live page, and which hint was given', () => {
  const l = t.get('stardust/replica/gates/check/log.jsonl').trim().split('\n').map((x) => JSON.parse(x)).filter((x) => x.step === 'picture heights'); const of = (p) => l.filter((x) => x.slug === p).map(({ same, of: all, hint }) => [same, all, hint]); assert.deepEqual([of('creeps'), of('real')], [[[100, 100, 'drift']], [[100, 100, undefined]]]);
});
t.end();
