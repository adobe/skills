#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/actions-edges.test.mjs — a control in an opened panel that starts or ends elsewhere than on the live page (edgesApart): a fault where a visitor sees it, one
 * line for a panel. Nobody sees how wide the area of a link is; on another ground, or outside the picture, it is a note. Pictures made here, no browser.
 *   node test/actions-edges.test.mjs
 */
import assert from 'node:assert/strict';
import { ACTIONS_VERSION } from '../actions-use.mjs'; import { bothSay, compareActions, headerOnce, sayAction, tellNotes } from '../actions-compare.mjs';

const W = 600; const H = 400; const WHITE = [255, 255, 255]; const GREY = [243, 244, 248]; const NIGHT = [40, 30, 120];
/** A picture of the window: ground, then boxes [x0, y0, x1, y1, colour]. */
const picture = (ground, boxes) => { const data = Buffer.alloc(W * H * 4, 255); for (let y = 0; y < H; y += 1) for (let x = 0; x < W; x += 1) { const b = boxes.findLast(([l, t, r, f]) => x >= l && x < r && y >= t && y < f); (b ? b[4] : ground).forEach((v, i) => { data[(y * W + x) * 4 + i] = v; }); } return { width: W, height: H, data }; };
const text = (t, y) => ({ k: 'text', t, x: 90, y, w: 60, h: 20 }); const NAMES = ['Popular', 'Search', 'Links'];
/** A menu whose three controls reach from 74 to `right`; drawn = to where the grey under the first one is painted. */
const record = ({ right, drawn = right, ground = WHITE, y = 80, x0 = 74, at = 'header' }) => ({ version: ACTIONS_VERSION, url: 'http://a.test/', width: 1440, height: 3000, header: { key: 'k' }, used: 1, links: [], words: [], forms: [], controls: [{ kind: 'button', at, text: 'Articles', says: 'Articles', x: 300, y: 20, w: 80, h: 30, closed: true,
  pic: picture(ground, drawn ? [[x0, y - 30, drawn, y + 30, GREY.map((v, i) => Math.round((v * ground[i]) / 255))]] : []),
  did: { by: 'press', appeared: NAMES.map((t, i) => text(t, y - 10 + 68 * i)), gone: [], dx: 0, dy: 0, scroll: 0, media: [], goes: null, none: false, picture: { f: '1.png', y: 0 }, box: { x: 74, y: y - 30, r: right, b: y + 200 } },
  inside: NAMES.map((t, i) => ({ kind: 'button', at, text: t, says: t, x: (x0 + right) / 2, y: y + 68 * i, w: right - x0, h: 60, did: { by: 'press', appeared: [], gone: [], dx: 0, dy: 0, scroll: 0, media: ['plays'], goes: null, none: false } })) }] });
const eyes = { match: () => 0, read: (_, c) => c.pic || null }; const compare = (l, b) => compareActions(record(l), record(b), { place: (h) => h, eyes }); const lines = (r) => r.problems.map(sayAction);

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
check('a highlight that runs on for 34 px is a fault: one line for the panel, with the control, both edges and how far', () => {
  const r = compare({ right: 388 }, { right: 422 }); assert.deepEqual(lines(r), ['action "Articles" shows controls that start or end elsewhere: "Popular" ends at 422 px, on the live page at 388 (+34 px)']); assert.equal(r.notes.filter((n) => /elsewhere/.test(n.what)).length, 0, 'the two below it are not highlighted: their strip is white on both sides');
  assert.equal(r.problems[0].header, true); assert.equal(headerOnce(r.problems, 'home')[0].detail, '1 fault of the header they share'); assert.equal(compare({ right: 388, at: 'page' }, { right: 422, at: 'page' }).problems[0].header, undefined);
});
check('several in one panel are one line with a number; the farthest is named', () => {
  const all = (o, more = 0) => { const r = record(o); const y = [80, 148, 216]; r.controls[0].pic = picture(WHITE, y.map((v, i) => [74, v - 30, o.right + (i === 1 ? more : 0), v + 30, GREY])); r.controls[0].inside[1].w += more; r.controls[0].inside[1].x += more / 2; return r; };
  assert.deepEqual(lines(compareActions(all({ right: 388 }), all({ right: 406 }, 20), { place: (h) => h, eyes })), ['action "Articles" shows controls that start or end elsewhere: "Search" ends at 426 px, on the live page at 388 (+38 px); 2 more in this panel']);
});
check('8 px are allowed, 9 are not', () => { assert.deepEqual(lines(compare({ right: 388 }, { right: 396 })), []); assert.equal(lines(compare({ right: 388 }, { right: 397 })).length, 1); });
check('the area of a link that nobody sees may be as wide as it likes: neither a fault nor a note', () => { const r = compare({ right: 131, drawn: 0 }, { right: 358, drawn: 0 }); assert.deepEqual(lines(r), []); assert.deepEqual(r.notes, []); });
check('on another ground the strip differs by itself: a note, said out loud', () => {
  const r = compare({ right: 388 }, { right: 422, ground: NIGHT }); assert.deepEqual(lines(r), []); assert.match(tellNotes(r.notes).join('\n'), /^1 opened panel\(s\) with controls that start or end elsewhere, NOT JUDGED: look at both: "Articles": "Popular" ends at 422 px, on the live page at 388 \(\+34 px\); 2 more in this panel\. Not judged: the ground behind it is another one too$/);
});
check('outside the picture: a note', () => { const r = compare({ right: 388, y: 460 }, { right: 422, y: 460 }); assert.deepEqual(lines(r), []); assert.match(tellNotes(r.notes).join('\n'), /; 2 more in this panel\. Not judged: no picture shows it/); });
check('without pictures nothing is said of it; a panel that stands elsewhere as a whole is told once, as that', () => {
  assert.deepEqual(lines(compareActions(record({ right: 388 }), record({ right: 422 }), { place: (h) => h })), []); const b = record({ right: 408, x0: 94 }); b.controls[0].did.appeared.forEach((r) => { r.x += 20; });
  const r = lines(compareActions(record({ right: 388 }), b, { place: (h) => h, eyes: { ...eyes, match: () => 1e6 } })); assert.equal(r.length, 1, r.join('\n')); assert.match(r[0], /another place/);
});
check('a second look at the live page that ends where ours does takes it away; one like the first does not', () => {
  const first = compare({ right: 388 }, { right: 422 }).problems; const again = (right) => bothSay(first, compare({ right }, { right: 422 }).problems, record({ right })); assert.equal(again(388).length, 1); assert.equal(again(422).length, 0);
});
console.log(failed ? `\nactions-edges: ${failed} check(s) failed` : '\nactions-edges: all checks passed'); process.exit(failed ? 1 : 0);
