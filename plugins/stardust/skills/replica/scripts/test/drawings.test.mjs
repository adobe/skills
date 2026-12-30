#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-bitwise, no-plusplus, no-continue */
/** Icons, logos and pictures of ours that are not the live page's, each in its own box (drawings.mjs), and pixel-compare.mjs --drawings. No browser.   node test/drawings.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { recheckDecision } from '../check-once.mjs';
import { fieldProblems, liveDrawings, otherDrawings, oursAt, photoProblems, sayDrawings } from '../drawings.mjs';
import { DEFAULTS, assess, maskArg, realDeps } from '../reference.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
const [W, H] = [400, 600]; const WHITE = [255, 255, 255]; const BLACK = [0, 0, 0]; const ORANGE = [255, 100, 45]; const BLUE = [8, 102, 255];
const paper = (ground = WHITE) => { const data = Buffer.alloc(W * H * 4, 255); for (let i = 0; i < W * H; i++) data.set(ground, i * 4); return { data, width: W, height: H }; };
/** Draws `shape(u, v)` (0..1 each: how much of the point is drawn) into the box, each point the mean of 16. */
const draw = (p, [x, y, w, h], colour, shape) => { for (let r = Math.floor(y); r < y + h; r++) for (let c = Math.floor(x); c < x + w; c++) { let n = 0; for (let k = 0; k < 16; k++) { const [u, v] = [(c + ((k % 4) + 0.5) / 4 - x) / w, (r + ((k >> 2) + 0.5) / 4 - y) / h]; if (u >= 0 && v >= 0 && u < 1 && v < 1 && shape(u, v)) n++; } const i = (r * W + c) * 4; for (let q = 0; q < 3; q++) p.data[i + q] = Math.round((p.data[i + q] * (16 - n) + colour[q] * n) / 16); } return p; };
const disc = (u, v) => Math.hypot(u - 0.5, v - 0.5) < 0.48; const bar = (u) => Math.abs(u - 0.5) < 0.14; const arrow = (u, v) => Math.abs(v - 0.5) < 0.05 || (u > 0.5 && Math.abs(Math.abs(v - 0.5) - (1 - u)) < 0.06); const cross = (u, v) => Math.abs(u - v) < 0.1 || Math.abs(u + v - 1) < 0.1; const dots = (u, v) => ((Math.floor(u * 7) + Math.floor(v * 5)) % 3 === 0);
const AT = [100, 100, 24, 24]; const one = (box, what = 'svg') => [{ box, what, icon: box[2] <= 240 && box[3] <= 64 }]; const own = (box, more = {}) => [{ box, what: 'svg', ...more }];
const run = (live, ours, there = one(AT), here = own(AT), more = {}) => otherDrawings(live, ours, there, here, more); const what = (r) => r.map((f) => f.what);

check('another colour, another drawing and another size are told, with both files and the block', () => {
  const r = run(draw(paper(), AT, ORANGE, disc), draw(paper(), AT, BLACK, disc), one(AT, 'logo.svg'), own(AT, { block: 'promo' })); assert.deepEqual(what(r), ['another colour: #ff642d there, #000000 here']); assert.deepEqual([r[0].live, r[0].ours, r[0].block], ['logo.svg', 'svg', 'promo']);
  assert.match(what(run(draw(paper(), AT, BLACK, disc), draw(paper(), AT, BLACK, bar)))[0], /^another drawing/);
  const [flat, tall] = [(u, v) => Math.abs(v - 0.5) < 0.14, bar]; assert.equal(run(draw(paper(), AT, BLACK, flat), draw(paper(), AT, BLACK, tall)).length, 1, 'as much ink, and nothing in the same place');
  const ring = (t) => (u, v) => Math.abs(Math.hypot(u - 0.5, v - 0.5) - 0.38) < t; assert.match(what(run(draw(paper(), AT, BLUE, ring(0.11)), draw(paper(), AT, BLUE, ring(0.05))))[0], /^another drawing in the same colour, #0/, 'a thinner line is no other colour');
  assert.match(what(run(draw(paper(), AT, BLACK, bar), draw(paper(), [92, 92, 40, 40], BLACK, bar), one(AT), own([92, 92, 40, 40])))[0], /^another size: [78]×24 px there, 1\d×40 here$/, 'measured in our own box');
  assert.deepEqual(what(run(draw(paper(), AT, BLACK, disc), draw(paper(), [105, 105, 14, 14], BLACK, disc))), ['another size: 24×24 px there, 14×14 here']);
});
check('a thin arrow half a pixel off, the same one 1 px down and one in a slightly other blue are the same', () => {
  const live = draw(paper(), AT, BLUE, arrow); for (const [dx, dy] of [[0.5, 0.5], [0, 1], [0.25, 0]]) assert.deepEqual(run(live, draw(paper(), [100 + dx, 100 + dy, 24, 24], BLUE, arrow)), [], `${dx} ${dy}`); assert.deepEqual(run(live, draw(paper(), AT, [20, 110, 250], arrow)), []);
});
check('asked only where ours has a drawing of its own at that place, of that size within 8 px, and no more than half the box', () => {
  const live = draw(paper(), AT, BLACK, disc); const ours = draw(paper(), AT, ORANGE, bar); assert.equal(run(live, ours).length, 1); assert.deepEqual(run(live, ours, one(AT), []), [], 'none'); assert.deepEqual(run(live, ours, one(AT), own([60, 60, 200, 200])), [], 'one large picture of ours around it');
  assert.ok(oursAt(AT, own([106, 100, 24, 24]))); assert.equal(oursAt(AT, own([110, 100, 24, 24])), null); assert.equal(oursAt([100, 100, 10, 10], own([106, 100, 10, 10])), null); assert.ok(oursAt(AT, [{ in: [90, 80, 200, 60], size: [24, 24], what: 'a.svg' }]), 'the ground of a ::before inside its element');
  const button = [{ in: [80, 90, 70, 44], size: [24, 24], what: 'arrow.svg' }]; const right = draw(paper(), AT, BLACK, arrow); assert.deepEqual(run(right, draw(paper(), [92, 99, 24, 24], BLACK, arrow), one(AT), button), [], 'the same one some px beside its place in the button'); assert.equal(run(right, draw(paper(), [92, 99, 24, 24], BLACK, disc), one(AT), button).length, 1);
});
check('ours lies lower where the page does: the steps of the alignment', () => {
  const [live, low] = [draw(paper(), AT, BLACK, disc), [100, 340, 24, 24]]; const steps = [{ y: 50, shift: 240, cumulative: 240 }]; assert.deepEqual(run(live, draw(paper(), low, BLACK, disc), one(AT), own(low), { steps }), []); assert.equal(run(live, draw(paper(), low, ORANGE, bar), one(AT), own(low), { steps }).length, 1);
});
check('icons that slid up together are a matter of place; two that changed places are wrong', () => {
  const shapes = [bar, disc, cross]; const y = (i) => 100 + i * 50; const live = paper(); const slid = paper(); const swapped = paper(); shapes.forEach((s, i) => { draw(live, [100, y(i), 24, 24], BLACK, s); draw(slid, [100, y(i) - 50, 24, 24], BLACK, s); draw(swapped, [100, y([1, 0, 2][i]), 24, 24], BLACK, s); });
  const there = shapes.map((_, i) => one([100, y(i), 24, 24])[0]); const here = (d) => shapes.map((_, i) => own([100, y(i) + d, 24, 24])[0]); assert.deepEqual(otherDrawings(live, slid, there, here(-50)), []); assert.deepEqual(otherDrawings(live, swapped, there, here(0)).map((f) => f.y), [100, 150]);
});
check('not asked: what moves by itself on either side, and rows the live page changes', () => {
  const live = draw(paper(), AT, BLACK, disc); const ours = draw(paper(), AT, ORANGE, bar); assert.deepEqual(run(live, ours, one(AT), own(AT, { moves: true })), []); const skip = new Uint8Array(H); skip[110] = 1; assert.deepEqual(run(live, ours, one(AT), own(AT), { skip }), []);
  const plain = [138, 127, 150]; assert.deepEqual(run(draw(paper([120, 210, 230]), AT, BLACK, disc), draw(paper(plain), AT, BLACK, disc)), [], 'a pin on a map that is a plain area'); assert.deepEqual(run(paper(), ours), [], 'nothing drawn in the live picture'); assert.equal(run(live, paper()).length, 1, 'ours is there and cannot be seen');
  const rows = [[1, 0, 0, 'svg.a', 100, 100, 24, 24, 1], [2, 0, 0, 'svg.b', 200, 100, 24, 24, 1], [3, 0, 0, 'svg.c', 300, 100, 24, 24, 0], [4, 0, 0, 'div', 0, 0, 24, 24, 1]]; assert.deepEqual(liveDrawings({ elements: { rows }, nodes: {} }, [{ at: [190, 90, 60, 60] }]).map((d) => d.box[0]), [100]); assert.deepEqual(liveDrawings({}), []);
});
check('a picture: another one is told, the same a little paler or cut by a pixel is not', () => {
  const box = [50, 100, 300, 200]; const scene = (g) => (p) => { draw(p, box, [40, 90, 60].map((v) => v + g), () => true); draw(p, [80, 130, 120, 120], [230, 200, 60].map((v) => v + g), disc); return p; }; const live = scene(0)(paper()); const there = one(box, 'a.jpg'); const here = [{ box, what: 'b.jpg' }];
  assert.deepEqual(what(otherDrawings(live, draw(draw(paper(), box, [200, 60, 60], () => true), box, [20, 20, 120], dots), there, here)), ['another picture']); assert.deepEqual(otherDrawings(live, scene(12)(paper()), there, here), []);
  const two = (ground, sun) => { const p = draw(paper(), box, ground, () => true); draw(p, [80, 130, 120, 120], sun, disc); return p; }; const pale = two([150, 150, 150], [60, 60, 60]); const full = two([40, 160, 250], [160, 20, 30]); const notes = otherDrawings(pale, full, there, here); assert.deepEqual(notes.map((n) => [n.recoloured, n.what]), [[true, 'the same picture in other colours']]);
  const wide = [{ src: 'https://h.test/w/a.jpg', box, copy: 'https://h.test/w/a-300x200.webp' }, { src: 'https://h.test/w/z.jpg', box, copy: 'https://h.test/w/z.webp', px: 5000 }]; const large = [{ ...wide[0], px: 700, copy: 'https://h.test/w/a-700x467.webp' }]; const at = (p) => [{ pictures: wide, png: () => p }, { pictures: large, png: () => pale }];
  assert.deepEqual(photoProblems(notes, at(full)), [], 'at another width the live page shows the colours of ours'); const [said] = photoProblems(notes, at(pale)); assert.equal(said.kind, 'photo'); assert.match(said.text, /^a\.jpg at x 50, y 100 \(300×200 px\): ours, b\.jpg, is the same picture in other colours\..* take the copy the live page loads, https:\/\/h\.test\/w\/a-700x467\.webp$/); assert.match(photoProblems(notes, [])[0].text, /the copy the live page loads, not the original$/); assert.deepEqual(what(otherDrawings(pale, full, one(box, 'a.svg'), here)), ['another picture'], 'a drawing: its colour counts');
});
check('the line for the report: page places of one fault together, no more than four faults', () => {
  const f = (o) => ({ x: 1, y: 2, w: 20, h: 10, live: 'a.svg', ours: 'svg', block: 'hero', what: 'another colour: #ff0000 there, #000000 here', ...o }); assert.equal(sayDrawings([f(), f({ y: 90 }), f({ y: 180 })]), 'a.svg at x 1, y 2 (20×10 px, and 2 more places): ours, svg in block hero, has another colour: #ff0000 there, #000000 here');
  assert.match(sayDrawings([1, 2, 3, 4, 5, 6].map((n) => f({ live: `${n}.svg` }))), /; and 2 more drawings$/); assert.equal(sayDrawings([]), null);
  assert.match(sayDrawings([f(), f({ y: 90, what: 'another colour: #fe0100 there, #000000 here' })]), /and 1 more place\)/, 'a step of colour is the same fault');
});
check('a field whose words have another font, or are more than 1 px larger or smaller; not one the record says no font of', () => {
  const snap = (ff, fs) => ({ elements: { rows: [[7, 0, 0, 'input', 20, 100, 300, 40, 1]] }, nodes: { 7: { ff, fs } }, dom: ['body', {}, -1, ['input', { placeholder: 'Enter your domain' }, 7]] }); const ours = (font, px, box = [21, 104, 300, 40]) => [{ box, words: 'Enter your domain', font, px }];
  const [p] = fieldProblems(snap('Arial', 14), ours('Inter', 16)); assert.equal(p.text, 'the words of the field "Enter your domain" at x 20, y 100 are in Inter 16 px, on the live page in Arial 14 px'); assert.equal(p.noLook, true);
  assert.deepEqual(fieldProblems(snap('Inter Variable', 15), ours('Inter', 16)), []); assert.equal(fieldProblems(snap('Inter', 14), ours('Inter', 16)).length, 1); assert.deepEqual(fieldProblems(snap(undefined, 14), ours('Inter', 16)), []); assert.deepEqual(fieldProblems(snap('Arial', 14), ours('Inter', 16, [200, 500, 90, 40])), []); assert.deepEqual(fieldProblems({}, ours('Inter', 16)), []);
  const two = snap('Arial', 14); two.elements.rows.push([8, 0, 0, 'input', 20, 900, 300, 40, 1]); two.nodes[8] = two.nodes[7]; two.dom.push(['input', { placeholder: 'Enter your domain' }, 8]); assert.deepEqual(fieldProblems(two, [...ours('Inter', 16), ...ours('Inter', 16, [21, 904, 300, 40])]).map((q) => q.text), ['the words of the field "Enter your domain" at x 20, y 100 (and 1 more place) are in Inter 16 px, on the live page in Arial 14 px']);
});
check('pixel-compare --drawings: says it in the JSON where the page as a whole is the same, and leaves the exit as it is', () => {
  const here = join(dirname(fileURLToPath(import.meta.url)), '..'); const { PNG } = createRequire(import.meta.url)('pngjs'); const dir = mkdtempSync(join(tmpdir(), 'drawings-')); const put = (n, p) => { const g = new PNG({ width: W, height: H }); p.data.copy(g.data); writeFileSync(join(dir, n), PNG.sync.write(g)); };
  try {
    put('a.png', draw(paper(), AT, ORANGE, disc)); put('b.png', draw(paper(), AT, BLACK, disc)); writeFileSync(join(dir, 'live-snapshot.json'), JSON.stringify({ elements: { rows: [[1, 0, 0, 'svg', ...AT, 1]] }, nodes: {} })); const compare = (said) => { writeFileSync(join(dir, 'said.json'), JSON.stringify(said)); const r = spawnSync(process.execPath, [join(here, 'pixel-compare.mjs'), join(dir, 'a.png'), join(dir, 'b.png'), '--threshold', '1', '--no-pass-picture', '--json', '--json-out', join(dir, 'p.json'), '--out', join(dir, 'd.png'), '--drawings', join(dir, 'live-snapshot.json'), join(dir, 'said.json')], { encoding: 'utf8', cwd: dir }); return { r, json: JSON.parse(readFileSync(join(dir, 'p.json'), 'utf8')) }; };
    const { r, json } = compare({ drawings: own(AT) }); assert.equal(r.status, 0, r.stderr); assert.equal(json.pass, true); assert.equal(json.drawings.length, 1); assert.deepEqual([json.drawings[0].x, json.drawings[0].w], [100, 24]); assert.equal(compare({}).json.drawings ?? null, null, 'an older read of ours: not asked');
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
await (async () => {
  const what1 = 'a photo the live page changes on every load: the second look masks its rows, and it is no fault any more'; const here = join(dirname(fileURLToPath(import.meta.url)), '..'); const { PNG } = createRequire(import.meta.url)('pngjs'); const dir = mkdtempSync(join(tmpdir(), 'drawings-look-'));
  try {
    const box = [50, 100, 120, 80]; const photo = (seed) => (p) => { for (let r = 0; r < box[3]; r += 8) for (let c = 0; c < box[2]; c += 8) draw(p, [box[0] + c, box[1] + r, 8, 8], [0, 1, 2].map((k) => (seed * (r + 3) * (c + 7) * (k + 5)) % 230), () => true); return p; };
    const put = (n, p) => { const g = new PNG({ width: W, height: H }); p.data.copy(g.data); writeFileSync(join(dir, n), PNG.sync.write(g)); }; put('live-1.png', photo(13)(paper())); put('live-2.png', photo(29)(paper())); put('ours.png', photo(47)(paper()));
    writeFileSync(join(dir, 'live-snapshot.json'), JSON.stringify({ elements: { rows: [[1, 0, 0, 'img', ...box, 1]] }, nodes: {} })); writeFileSync(join(dir, 'said.json'), JSON.stringify({ drawings: [{ box, what: 'c.jpg' }] }));
    const compare = (mask) => JSON.parse(spawnSync(process.execPath, [join(here, 'pixel-compare.mjs'), join(dir, 'live-1.png'), join(dir, 'ours.png'), '--threshold', '100', '--json', '--no-pass-picture', '--out', join(dir, 'd.png'), ...(mask ? ['--mask', mask] : []), '--drawings', join(dir, 'live-snapshot.json'), join(dir, 'said.json')], { encoding: 'utf8', cwd: dir }).stdout);
    const first = compare(); const look = await assess([join(dir, 'live-1.png'), join(dir, 'live-2.png')], { ...DEFAULTS }, realDeps, { diffDir: dir }); const d = recheckDecision(look, { height: H }); const second = compare(maskArg(d.variable));
    check(what1, () => { assert.deepEqual(first.drawings.map((x) => x.what), ['another picture']); assert.equal(d.action, 'mask'); assert.equal(second.drawings, undefined); });
  } finally { rmSync(dir, { recursive: true, force: true }); }
})();
process.exitCode = failed ? 1 : 0;
