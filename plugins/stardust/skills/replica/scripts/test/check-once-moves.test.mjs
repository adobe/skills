#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * capture-moves.mjs through check-once.mjs, with a real Chrome: a drawing that moves by itself on the live page. Its moment is another one in every load.
 *   node test/check-once-moves.test.mjs
 */
import assert from 'node:assert/strict';
import { apart, changedCells, colourLimit, coloursOf, either, elsewhere, inRows, isBig, lessArgs, lower, moveNotes, moveProblems, movedBy, movesEnough, otherwise, packed, paste, rowsOf, stripsOf, unpacked, windowsOf, withStill } from '../capture-moves.mjs';
import { drawings, wave } from './lib/drawings.mjs';

// the rules, on pictures of one colour
const img = (width, height, at = () => [0, 0, 0]) => { const data = Buffer.alloc(width * height * 4, 255); for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) at(x, y).forEach((v, k) => { data[(y * width + x) * 4 + k] = v; }); return { width, height, data }; };
const black = img(64, 64); const half = img(64, 64, (x) => (x < 32 ? [200, 0, 0] : [0, 0, 0])); const box = [0, 0, 64, 64]; const all = new Uint8Array(16).fill(1);
assert.deepEqual([...changedCells(black, half, box)], [1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0, 1, 1, 0, 0]); assert.deepEqual(movedBy(changedCells(black, half, box), all, box), { share: 0.5, fields: 8 }); assert.equal(movedBy(changedCells(black, half, box), unpacked('3333', 16), box).share, 0, 'only what is drawn counts');
assert.equal(movedBy(changedCells(black, img(64, 64, () => [4, 4, 4]), box), all, box).share, 0, 'a shade is no change'); assert.deepEqual([...unpacked(packed(Uint8Array.from([1, 0, 0, 1, 1, 1])), 6)], [1, 0, 0, 1, 1, 1]);
assert.equal(apart(coloursOf(black, box, all), coloursOf(half, box, all)), 100, 'the mean over the fields'); assert.equal(coloursOf(half, box, unpacked('8000', 16)).filter(Boolean).length, 1); assert.deepEqual([colourLimit(1), colourLimit(7), colourLimit(60)], [10, 14, 20]); assert.equal(colourLimit(1, 3), 20);
assert.equal(movesEnough({ share: 0.8, fields: 12 }, { share: 0.2, fields: 4 }), true); assert.equal(movesEnough({ share: 0.8, fields: 12 }, { share: 0.9, fields: 3 }), false, 'a corner'); assert.equal(movesEnough({ share: 0.8, fields: 12 }, { share: 0.1, fields: 12 }), false);
assert.deepEqual(windowsOf([{ at: [0, 900, 9, 200] }, { at: [0, 100, 9, 300] }, { at: [0, 500, 9, 300] }, { at: [0, 700, 9, 90], fixed: true }], 800), [{ from: 0, which: [3, 1, 2] }, { from: 820, which: [0] }]);
assert.equal(lower([0, 500, 300, 200], [{ at: [0, 530, 300, 210] }, { at: [0, 420, 300, 200] }]), 30); assert.equal(lower([0, 500, 300, 200], [{ at: [0, 900, 300, 200] }, { at: [0, 510, 90, 200] }]), 0);
assert.deepEqual(either([{ share: 0, moved: false, colour: true, distance: 3, limit: 10 }], [{ share: 0.4, moved: true, colour: false, distance: 30, limit: 10 }]), [{ share: 0.4, moved: true, colour: true, distance: 3, limit: 10, looks: 2 }]);
assert.deepEqual(lessArgs(['http://a.example/', 'd/live.png', '--width', '360', '--settle', '--consent', '#ok', '--hold-timers', '--hold-min', '900', '--freeze-baseline', '--snapshot', 'd/live.png', '--moving', 'b.json'], 'http://a.example/', 'd/live.png', 'x.png', rowsOf([[0, 557, 9, 100], [0, 4000, 9, 50]])), ['http://a.example/', 'x.png', '--width', '360', '--settle', '--consent', '#ok', '--less-motion', '357-857,3800-4250']); assert.deepEqual([0, 900, 1800, 3600, 4500].filter((y) => inRows('1000-1500,3800-4250', y, 900)), [0, 900, 3600]);
{ const to = img(4, 4); paste(to, img(8, 8, (x) => [x, 0, 0]), [2, 1, 9, 2], [5, 0]); assert.deepEqual([0, 1, 2, 3].map((x) => to.data[(4 + x) * 4]), [0, 0, 5, 6]); assert.equal(to.data[3 * 16 + 8], 0); }
assert.deepEqual(stripsOf([0, 300, 9, 240], false, 1707, 900), [[0, 300, 9, 240]]); assert.deepEqual(stripsOf([0, 300, 9, 240], true, 1707, 900), [[0, 300, 9, 240], [0, 1107, 9, 240]]); assert.deepEqual(stripsOf([0, 0, 9, 976], true, 1027, 900), [[0, 0, 9, 127], [0, 127, 9, 900]], 'the later screen has the rows that two show');
assert.deepEqual(stripsOf([0, 700, 9, 240], false, 1027, 900), [], 'covered by the next screen, in which it is not'); assert.deepEqual(stripsOf([0, 700, 9, 240], true, 600, 900), []);
const one = { name: 'canvas', kind: 'canvas', at: [0, 80, 320, 240], cells: 'ffff', moves: true, shown: [0, 80, 320, 240] }; const then = { ...one, moves: false, drawn: 16 }; const why = (x) => withStill([one], x)[0].still;
assert.equal(why([then]).replaced, true); for (const [x, t] of [[[], /shows no drawing/], [[{ ...then, moves: true }], /moves there too/], [[{ ...then, drawn: 9 }], /not show its full/]]) { assert.equal(why(x).replaced, false); assert.match(why(x).why, t); } assert.match(withStill([{ ...one, pinned: true }], [then])[0].still.why, /keeps its place/); assert.equal(withStill([{ ...one, pinned: true, fixed: true }], [then])[0].still.replaced, true, 'fixed'); assert.match(withStill([{ ...one, pinned: true, fixed: true, every: true }], [then], null, false)[0].still.why, /another height/); assert.match(withStill([one], null, 'closed')[0].still.why, /closed/);
{ const far = { ...one, at: [0, 700, 320, 240] }; const wide = { ...one, at: [0, 90, 500, 240] }; assert.equal(elsewhere(one, [far]), far); assert.equal(elsewhere(one, [far, wide]), wide, 'the nearest'); assert.equal(elsewhere(one, [{ ...one, at: [0, 200, 320, 240] }]), null, 'like it: in its place'); assert.equal(elsewhere(one, [far], [one, { ...one, at: [0, 650, 320, 240] }]), null, 'that one is another');
  assert.equal(elsewhere(one, [{ ...far, kind: 'animation' }]), null); assert.equal(elsewhere(one, [{ ...far, at: [0, 700, 60, 60] }]), null, 'far too small'); assert.match(moveProblems([one], [{ share: 0, fields: 0, moved: false, away: { name: 'canvas', at: far.at } }])[0].text, /stands elsewhere here: ours is at y 700 \(canvas, 320×240\)/); }
assert.deepEqual(moveProblems(undefined, undefined), []); assert.match(moveNotes(undefined)[0], /from before movement was measured/); assert.deepEqual(moveProblems([one], undefined, false), []); assert.match(moveProblems([one], undefined)[0].text, /take our picture again/); assert.deepEqual(moveProblems([{ ...one, moves: false }], []), []);

// behind the page: in every screen; over it: in the first one only
const behind = (o) => `<div style="position:fixed;right:0;top:300px;z-index:-1">${wave(o)}</div>`; const fixed = behind(); const swings = behind({ swing: [Math.PI, 1] }); const over = `<div style="position:fixed;right:0;top:300px">${wave()}</div>`; const away = `<div style="height:600px"></div>`;
// so big that the whole picture would be the other state's: all else has to look the same in both
assert.deepEqual([isBig({ every: true }, [0, 0, 9, 9], 360, 900, 900), isBig({}, [0, 0, 360, 500], 360, 900, 900), isBig({}, [0, 0, 360, 400], 360, 900, 900), isBig({ fixed: true }, [0, 0, 360, 900], 360, 3000, 900)], [true, true, false, false]);
{ const h1 = ['h1', 'Title', 1, 2, false]; const p1 = ['p', '', 3, 4, false]; assert.equal(otherwise([h1, p1], [h1, p1]), null); assert.equal(otherwise([h1, p1], [['h1', 'Title', 9, 2, false], p1]), 'h1 "Title"'); assert.equal(otherwise([h1, p1], [h1, ['p', '', 9, 4, true]]), null, 'it moves without an end'); assert.equal(otherwise([h1, p1], [h1, ['p', '', 3, 9, true]]), 'p', 'its words count all the same');
  assert.match(otherwise([h1, p1], [h1]), /^p shows in one of the two only/); assert.match(otherwise([h1], [h1, p1]), /^p shows in one/); assert.match(withStill([one], [then], null, true, new Map([[one, 'h1']]))[0].still.why, /looks otherwise there, outside the drawing: h1/); }
const red = '<style>@media (prefers-reduced-motion: no-preference){h1{color:#c00}}</style>';
const t = await drawings('check-once-moves', { // [live, ours]
  same: [wave(), wave()], still: [wave(), wave({ still: true })], wrong: [wave(), wave({ colour: [190, 60, 60], less: [90, 60, 200] })], corner: [wave(), wave({ part: 48 })], plain: ['<p>No drawing</p>', '<p>No drawing</p>'], old: [wave({ still: true }), wave({ still: true })], fixed: [fixed, fixed], over: [over, over], ours: [swings, swings + red], lives: [fixed + red, fixed + red], away: [wave() + away, away + wave()],
});
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); const G = 'stardust/replica/gates/all-360'; const base = (p) => JSON.parse(t.get(`${G}/${p}/baseline.json`)); const said = (p) => `${t.record(p).reasons.join('\n')}\n${JSON.stringify(base(p).moves.map(({ cells, colours, ...x }) => x))}\n${r.out}`;
await t.check('the live record says what moves by itself and how much; a page is loaded once more only for a canvas that does', () => {
  const [m] = base('same').moves; assert.equal(m.moves, true, JSON.stringify(m)); assert.equal(m.kind, 'canvas'); assert.equal(m.gap, 1); assert.ok(m.share > 0.5 && m.fields > 8, JSON.stringify(m)); assert.deepEqual(m.still.at.slice(2), [320, 240]); assert.equal(m.still.replaced, true, m.still.why);
  assert.deepEqual(base('plain').moves, []); assert.equal(base('old').moves[0].moves, false); assert.equal(base('fixed').moves[0].still.replaced, true, base('fixed').moves[0].still.why); assert.deepEqual([base('fixed'), base('over')].map((b) => !!b.moves[0].every), [true, false]); assert.equal(base('lives').moves[0].still.replaced, false); assert.match(base('lives').moves[0].still.why, /outside the drawing: h1 "Page lives"/); assert.equal(t.loads.live, 11 + 9);
});
{ const f = `${G}/old/baseline.json`; const b = base('old'); delete b.moves; t.put(f, JSON.stringify(b)); }
r = await t.run(); const summary = t.get('stardust/replica/gates/check/summary.md');
await t.check('ours moves as well, from another moment on: it passes, compared where the drawing stands still, and the note says so', () => {
  for (const p of ['same', 'plain', 'fixed', 'over']) assert.equal(t.record(p).pass, true, `${p}: ${said(p)}`); for (const p of ['same', 'fixed', 'over']) assert.ok(t.record(p).pct < 0.1, `${p} ${t.record(p).pct}`);
  assert.match(summary, /same: 360: the drawing at y \d+ \(canvas, 320×240\) is compared as it stands when less motion is asked for/);
});
await t.check('a still picture of it, or one of which only a corner moves: it fails, by name', () => {
  assert.equal(t.record('still').pass, false); assert.match(t.record('still').reasons.join(), /a drawing at y \d+ \(canvas, 320×240\) moves on the live page and stands still here/, said('still')); assert.ok(t.record('still').pct < 0.1, 'its picture is right');
  assert.equal(t.record('corner').pass, false); assert.match(t.record('corner').reasons.join(), /hardly does here/, said('corner'));
});
await t.check('behind the whole page, and the heading of ours has another colour only where less motion is not asked for: it does not pass, and is told', () => {
  assert.equal(t.record('ours').pass, false, said('ours')); assert.match(summary, /ours: 360: the drawing at y \d+ [^\n]*but not here: outside the drawing our page looks otherwise then, and the live page does not: h1 "Page ours"/); assert.doesNotMatch(summary, /fixed: 360: [^\n]*but not here/);
});
await t.check('ours moves at another place: that is said, and where', () => { assert.equal(t.record('away').pass, false); assert.match(t.record('away').reasons.join(), /moves on the live page and stands elsewhere here: ours is at y \d+ \(canvas, 320×240\)/, said('away')); assert.doesNotMatch(t.record('away').reasons.join(), /stands still here/); });
await t.check('right where it stands still, other colours while it moves: it fails, by name', () => { assert.equal(t.record('wrong').pass, false); assert.ok(t.record('wrong').pct < 0.1); assert.match(t.record('wrong').reasons.join(), /moves here through other colours than on the live page: [\d.]+ apart/, said('wrong')); });
await t.check('a live record from before movement was measured: judged as before, and told', () => { assert.equal(t.record('old').pass, true, t.record('old').reasons.join()); assert.match(summary, /old: the live picture is from before movement was measured/); assert.doesNotMatch(summary, /plain: the live picture is from before/); });
t.end();
