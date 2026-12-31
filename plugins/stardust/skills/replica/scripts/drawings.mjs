/* eslint-disable no-restricted-syntax, no-continue, max-len, object-curly-newline, no-nested-ternary, no-plusplus, no-bitwise */
/**
 * skills/replica/scripts/drawings.mjs: is an icon, a logo or a picture of ours the one the live page shows at that place?
 *
 * A wrong logo is far below 1 % of a page: the comparison of the whole picture says nothing. Here each is compared in its own box, on the two pictures that pixel-compare.mjs has
 * open (--drawings). The share of the box that differs does not tell it: of a thin arrow drawn half a pixel off three quarters of the points differ, and nobody sees it. Two measures
 * together do, which such a shift leaves as they are: `fields`, how far the means of 8 x 8 fields of the box are apart, as a part of the drawing's own contrast, and `ink`, how far the
 * sums of all that is drawn are apart, per colour. Limits from 639 saved page x widths of eight sites, 19,349 icons and 2,795 pictures.
 *
 * Asked only where ours has a drawing of its own at that place (NEAR): one that stands elsewhere is a matter of place (SLID), one that is missing a spot, and a drawing made of elements may be
 * one picture here. Not asked: what moves by itself, on either side, rows that the live page changes itself (masks), what lies on the plain area for another company's map or player,
 * and a place where the live picture is empty. Not caught: a small logo in a paler green on white, an icon a
 * tenth smaller, a drawing in the ground of a box. And the font of a field (fieldProblems), whose words are in no text node. Imported by pixel-compare.mjs and check-once.mjs.
 */
import { picturesBy } from './picture-size.mjs';

export const NEAR = 8; // px: so far the edges of the two boxes may be apart, and no further than half the box
const AROUND = 12; // px: so far around the live place a ground of ours is looked for in its element
const SLID = 150; // px: a drawing of the live page that ours has so far up or down is in the wrong place, and what stands in its place is not wrong
const ICON = [240, 64]; // px: up to here an icon or a logo, above it a picture
const LARGEST = 90000; // px of a box: a larger picture moves the percentage of the page
const FIELDS = 0.3; const INK = 0.2; const POINTS = 0.25; // an icon: all three
const APART = 0.8; // fields: from here on another drawing, also where there is as much ink (a cross for a bar)
const PICTURE_FIELDS = 0.25; const PICTURE_POINTS = 0.5; // a picture: both. Its ground is no ground, so its ink says nothing
const ALIKE = 0.45; // the edges of two photos: other photos 0.08 at most, the same one from a copy whose colours the live server changed 0.58 and more: a fault with its own cure (photoProblems)
const FAR = 48; // of 255: from here on a point has another colour
const DRAWN = 40; // from here on a point is drawn, and not the ground
const PLAIN = [138, 127, 150]; // stitch-shot.mjs paints the map or player of another company in this colour: what lies on it says nothing

/** In our page: every icon, logo and picture with its box, the block it stands in and its file; also one that is the ground or the mask of an element, or of its ::before or ::after (`in` = the element's box, `size` = its own). `moves` = it, or what holds it in its block, has an animation without an end. */
export function drawingsInPage() {
  const roots = [document]; const all = []; for (const r of roots) for (const e of r.querySelectorAll('*')) { all.push(e); if (e.shadowRoot) roots.push(e.shadowRoot); }
  const endless = new Set(); for (const a of new Set(roots.flatMap((r) => (r.getAnimations ? r.getAnimations() : [])))) { const t = a.effect && a.effect.target; if (t && a.effect.getComputedTiming().iterations === Infinity) endless.add(t); }
  const file = (v) => { const m = /url\((["']?)(.*?)\1\)/.exec(v || ''); return m ? m[2] : null; }; const name = (u) => (/^data:/.test(u) ? 'data:' : String(u).replace(/[?#].*$/, '').split('/').pop().slice(0, 80)); const out = [];
  for (const e of all) {
    if (out.length >= 1500) break; if (e.ownerSVGElement) continue; const b = e.getBoundingClientRect(); if (b.width < 8 || b.height < 8 || (e.checkVisibility && !e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))) continue;
    const box = [b.left + window.scrollX, b.top + window.scrollY, b.width, b.height].map((v) => Math.round(v * 10) / 10); const block = e.closest('.block[data-block-name]')?.dataset.blockName; const moves = () => { for (let p = e; p && p !== document.body && !p.matches('.section'); p = p.parentElement) if (endless.has(p)) return true; return [...e.querySelectorAll('animate,animateTransform,animateMotion')].some((a) => [a.getAttribute('repeatCount'), a.getAttribute('repeatDur')].includes('indefinite')); };
    const add = (what, more) => out.push({ box, what, ...(block ? { block } : {}), ...(moves() ? { moves: true } : {}), ...more });
    if (e.localName === 'img') { add(name(e.currentSrc || e.src)); continue; } if (e.localName === 'svg') { add('svg'); continue; } if (b.width > 700 && b.height > 700) continue;
    const s = getComputedStyle(e); const own = file(s.backgroundImage) || file(s.maskImage); if (own) add(name(own));
    for (const at of ['::before', '::after']) { const q = getComputedStyle(e, at); if (q.content === 'none' || q.content === 'normal' || q.display === 'none') continue; const u = file(q.backgroundImage) || file(q.maskImage) || file(q.content); const [w, h] = [parseFloat(q.width), parseFloat(q.height)]; if (u && w >= 8 && h >= 8) add(name(u), { in: box, size: [w, h] }); }
  }
  return out;
}

/** The drawings of the live page's record: [{ box, what, icon }], each place once. `moves` = its drawings that move (baseline.json). Pure. */
const nameOf = (src) => String(src || 'img').replace(/^.*url=/, '').split('&')[0].replace(/%2F/gi, '/').replace(/[?#].*$/, '').split('/').pop().slice(0, 80);
export function liveDrawings(snapshot, moves = []) {
  const { rows } = snapshot.elements || {}; if (!rows) return []; const files = picturesBy(snapshot); const out = []; const seen = new Set();
  const still = moves.filter((m) => Array.isArray(m.at)).map((m) => m.at);
  for (const [n, , , sel, x, y, w, h, flags] of rows) {
    const tag = /^[\w-]+/.exec(sel)?.[0]; if ((tag !== 'img' && tag !== 'svg') || !(flags & 1) || flags & 14 || w < 8 || h < 8) continue; // drawn, not for screen readers only, not cut off
    const [l, t] = [Math.round(x), Math.round(y)]; const box = [l, t, Math.round(x + w) - l, Math.round(y + h) - t]; if (l < 0 || t < 0 || box[2] * box[3] > LARGEST || seen.has(box.join())) continue; seen.add(box.join());
    if (still.some(([a, b, c, d]) => Math.max(0, Math.min(l + box[2], a + c) - Math.max(l, a)) * Math.max(0, Math.min(t + box[3], b + d) - Math.max(t, b)) > 0.3 * box[2] * box[3])) continue;
    out.push({ box, what: tag === 'img' ? nameOf((files.get(String(n)) || files.get(n) || {}).src) : 'svg', icon: box[2] <= ICON[0] && box[3] <= ICON[1] });
  }
  return out;
}

/** Ours at the place of a live one, `shift` px further down: the nearest whose edges are all within NEAR. Pure. */
export function oursAt([x, y, w, h], ours, shift = 0) {
  const far = Math.min(NEAR, Math.max(2, Math.min(w, h) / 2)); let best = null;
  for (const o of ours) {
    if (o.size) { const [l, t, a, b] = o.in; const off = Math.max(Math.abs(o.size[0] - w), Math.abs(o.size[1] - h)); if (off <= far && x >= l - far && y + shift >= t - far && x + w <= l + a + far && y + shift + h <= t + b + far && (!best || off < best.off)) best = { o, off, dx: 0, dy: shift }; continue; }
    const [l, t, a, b] = o.box; const off = Math.max(Math.abs(l - x), Math.abs(t - y - shift), Math.abs(l + a - x - w), Math.abs(t + b - y - shift - h)); if (off <= far && (!best || off < best.off)) best = { o, off, dx: Math.round(l + a / 2 - x - w / 2), dy: Math.round(t + b / 2 - y - h / 2) };
  }
  return best;
}

const cut = ({ data, width }, x, y, w, h) => { const out = new Uint8Array(w * h * 3); let k = 0; for (let r = y; r < y + h; r++) for (let c = x, i = (r * width + x) * 4; c < x + w; c++, i += 4) { out[k++] = data[i]; out[k++] = data[i + 1]; out[k++] = data[i + 2]; } return { data: out, w, h }; };
const middle = (l) => l.sort((a, b) => a - b)[l.length >> 1];
/** The colour of the ground: the median of the outermost points. */
const groundOf = ({ data, w, h }) => { const at = []; for (let x = 0; x < w; x++) at.push(x, (h - 1) * w + x); for (let y = 0; y < h; y++) at.push(y * w, y * w + w - 1); return [0, 1, 2].map((c) => middle(at.map((i) => data[i * 3 + c]))); };
const apart = (a, i, b, j) => Math.max(Math.abs(a[i] - b[j]), Math.abs(a[i + 1] - b[j + 1]), Math.abs(a[i + 2] - b[j + 2]));
const N = 8;
const fieldsOf = ({ data, w, h }) => {
  const out = []; for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
    const [y0, x0] = [Math.floor((r * h) / N), Math.floor((c * w) / N)]; const y1 = Math.max(y0 + 1, Math.floor(((r + 1) * h) / N)); const x1 = Math.max(x0 + 1, Math.floor(((c + 1) * w) / N)); const s = [0, 0, 0];
    for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const i = (y * w + x) * 3; s[0] += data[i]; s[1] += data[i + 1]; s[2] += data[i + 2]; } const n = (y1 - y0) * (x1 - x0); out.push(s.map((v) => v / n));
  } return out;
};
const inkOf = ({ data }, g) => { const s = [0, 0, 0]; for (let i = 0; i < data.length; i += 3) { const d = [data[i] - g[0], data[i + 1] - g[1], data[i + 2] - g[2]]; if (Math.max(...d.map(Math.abs)) >= 12) { s[0] += d[0]; s[1] += d[1]; s[2] += d[2]; } } return s; };
const long = (v) => Math.hypot(...v);
/** `fields` and `ink` of two cuts of the same size. Pure. */
export function measure(a, b) {
  const [ga, gb] = [groundOf(a), groundOf(b)]; const [fa, fb] = [fieldsOf(a), fieldsOf(b)]; const mean = (f) => f.reduce((s, v) => s + v, 0) / f.length; const most = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i])));
  const contrast = Math.max(mean(fa.map((f) => most(f, ga))), mean(fb.map((f) => most(f, gb))), 4); const [ia, ib] = [inkOf(a, ga), inkOf(b, gb)]; const m = Math.max(long(ia), long(ib));
  return { fields: mean(fa.map((f, i) => most(f, fb[i]))) / contrast, ink: m ? long(ia.map((v, i) => v - ib[i])) / m : 0 };
}
/** How alike the edges of two cuts are, whatever their colours: the correlation of the steps in brightness, -1 to 1. */
function alike(a, b) {
  const { w, h } = a; const steps = ({ data }) => { const l = new Float32Array(w * h); for (let i = 0; i < l.length; i++) l[i] = 0.3 * data[i * 3] + 0.59 * data[i * 3 + 1] + 0.11 * data[i * 3 + 2]; const out = new Float32Array(w * h); for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) { const i = y * w + x; out[i] = Math.hypot(l[i + 1] - l[i - 1], l[i + w] - l[i - w]); } return out; };
  const [p, q] = [steps(a), steps(b)]; const n = p.length; let [mp, mq] = [0, 0]; for (let i = 0; i < n; i++) { mp += p[i] / n; mq += q[i] / n; } let [pq, pp, qq] = [0, 0, 0]; for (let i = 0; i < n; i++) { const [u, v] = [p[i] - mp, q[i] - mq]; pq += u * v; pp += u * u; qq += v * v; } return pp && qq ? pq / Math.sqrt(pp * qq) : 0;
}
/** Which points are drawn, and which of them have no point of the same colour beside their place on the other side. */
function points(a, b) {
  const { w, h } = a; const [ga, gb] = [groundOf(a), groundOf(b)]; const n = w * h; const da = new Uint8Array(n); const db = new Uint8Array(n); for (let i = 0; i < n; i++) { da[i] = apart(a.data, i * 3, ga, 0) > DRAWN ? 1 : 0; db[i] = apart(b.data, i * 3, gb, 0) > DRAWN ? 1 : 0; }
  const near = (i, test) => { const x = i % w; const y = (i - x) / w; for (let r = Math.max(0, y - 1); r <= Math.min(h - 1, y + 1); r++) for (let c = Math.max(0, x - 1); c <= Math.min(w - 1, x + 1); c++) if (test(r * w + c)) return true; return false; };
  let [drawn, off, lone, sum] = [0, 0, 0, 0]; const where = []; for (let i = 0; i < n; i++) {
    if (da[i] || db[i]) { drawn += 1; if (apart(a.data, i * 3, b.data, i * 3) > FAR && (!near(i, (j) => apart(a.data, i * 3, b.data, j * 3) <= FAR) || !near(i, (j) => apart(b.data, i * 3, a.data, j * 3) <= FAR))) { off += 1; where.push(i); } }
    if (da[i]) { sum += 1; if (!near(i, (j) => db[j])) lone += 1; } if (db[i]) { sum += 1; if (!near(i, (j) => da[j])) lone += 1; }
  }
  const box = (d) => { let [l, t, r, u] = [w, h, -1, -1]; for (let i = 0; i < n; i++) if (d[i]) { const x = i % w; const y = (i - x) / w; l = Math.min(l, x); r = Math.max(r, x); t = Math.min(t, y); u = Math.max(u, y); } return r < 0 ? null : [r - l + 1, u - t + 1]; };
  // the two colours that stand against each other at most of the points that differ and are drawn on both sides. The edge of a thinner line has a paler one: that is another drawing, no other colour
  const both = where.filter((i) => da[i] && db[i]); const pairs = new Map(); for (const i of both.length ? both : where) { let k = ''; for (let c = 0; c < 3; c++) k += `${a.data[i * 3 + c] >> 4} ${b.data[i * 3 + c] >> 4} `; if (!pairs.has(k)) pairs.set(k, []); pairs.get(k).push(i); } const most = [...pairs.values()].sort((p, q) => q.length - p.length)[0];
  const of = (p, l) => [0, 1, 2].map((c) => middle(l.map((i) => p.data[i * 3 + c]))); const strongest = (p, d, g) => { const l = []; for (let i = 0; i < n; i++) if (d[i]) l.push([apart(p.data, i * 3, g, 0), i]); return l.length ? of(p, l.sort((x, y) => y[0] - x[0]).slice(0, Math.ceil(l.length / 10)).map(([, i]) => i)) : null; };
  const [c, d] = most ? [of(a, most), of(b, most)] : [null, null]; const [u, v] = [strongest(a, da, ga), strongest(b, db, gb)]; const way = (x, g) => x.map((q, i) => q - g[i]); const same = (x, y) => x.reduce((t, q, i) => t + q * y[i], 0) > 0.97 * long(x) * long(y);
  const paler = !!(c && u && v && apart(ga, 0, gb, 0) <= FAR && apart(u, 0, v, 0) <= FAR && same(way(c, ga), way(d, gb)));
  return { points: drawn ? off / drawn : 0, shape: sum ? lone / sum : 0, seen: sum > 0 && da.some(Boolean), sizes: [box(da), box(db)], colours: [c, d], strongest: u, paler, grounds: [ga, gb] };
}
/** What differs, in words that say what to repair. */
const wordsFor = ({ shape, sizes: [p, q], colours: [c, d], strongest, paler, grounds: [g, k] }, icon) => {
  if (!icon) return 'another picture'; const hex = (v) => (v ? `#${v.map((x) => x.toString(16).padStart(2, '0')).join('')}` : 'nothing');
  if (p && q && [0, 1].every((i) => Math.abs(p[i] - q[i]) >= 2 && Math.abs(p[i] - q[i]) >= 0.15 * p[i])) return `another size: ${p.join('×')} px there, ${q.join('×')} here`;
  if (paler) return `another drawing in the same colour, ${hex(strongest)}: thicker or thinner lines, or another shape`;
  if (shape < 0.12) return apart(g, 0, k, 0) > FAR ? `another colour: ${hex(c)} on ${hex(g)} there, ${hex(d)} on ${hex(k)} here` : `another colour: ${hex(c)} there, ${hex(d)} here`; return `another drawing, ${hex(c)} there and ${hex(d)} here`;
};
/** How large ours is drawn in its own box, which may be larger than the live one; a ground counts as in the middle of an element that is not much larger. */
const drawnIn = (o, ours) => {
  if (o.size && [0, 1].some((i) => o.in[i + 2] > 3 * o.size[i])) return null;
  const [l, t, c, d] = (o.size ? [o.in[0] + (o.in[2] - o.size[0]) / 2, o.in[1] + (o.in[3] - o.size[1]) / 2, ...o.size] : o.box).map(Math.round); if (l < 0 || t < 0 || l + c > ours.width || t + d > ours.height || c * d > LARGEST) return null; const p = cut(ours, l, t, c, d); const g = groundOf(p); let [x0, y0, x1, y1] = [c, d, -1, -1];
  for (let y = 0; y < d; y++) for (let x = 0; x < c; x++) if (apart(p.data, (y * c + x) * 3, g, 0) > DRAWN) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } return x1 < 0 ? null : [x1 - x0 + 1, y1 - y0 + 1];
};

/** How far up (below 0) or down ours has the live drawing `a` in the same column, 0 if it has not. */
function slidFrom(a, { box: [x, y, w, h], icon }, own, shift, part, inside) {
  for (const o of own) {
    if (o.size) continue; const [l, t, c, d] = o.box; const dx = Math.round(l + c / 2 - x - w / 2); const dy = Math.round(t + d / 2 - y - h / 2); const from = dy - shift; if (Math.abs(dx) > NEAR || Math.abs(from) <= NEAR || Math.abs(from) > SLID || Math.abs(c - w) > NEAR || Math.abs(d - h) > NEAR) continue;
    for (const v of [0, -1, 1]) for (const u of [0, -1, 1]) if (inside(dx + u, dy + v)) { const b = part(dx + u, dy + v); if (points(a, b).points < (icon ? POINTS : PICTURE_POINTS)) return from; const m = measure(a, b); if (icon && m.fields < FIELDS && m.ink < INK) return from; }
  }
  return 0;
}

/**
 * live, ours = { data: RGBA, width, height }, there = liveDrawings, here = drawingsInPage, steps = the rows ours stands lower from a height on (pixel-compare's aligned.steps), skip = rows of the live
 * picture that are masked → [{ x, y, w, h, live, ours, block, what, fields, ink, points }], the faults only; with `recoloured: true` a photo in other colours, for photoProblems. Pure.
 */
export function otherDrawings(live, ours, there, here, { steps = [], skip = null } = {}) {
  const out = []; const slid = []; const own = here.filter((o) => (o.size ? o.size[0] * o.size[1] : o.box[2] * o.box[3]) <= 2 * LARGEST);
  for (const l of there) {
    const [x, y, w, h] = l.box; if (x + w > live.width || y + h > live.height) continue; if (skip && skip.subarray(y, y + h).some(Boolean)) continue;
    let shift = 0; for (const s of steps) if (s.y <= y) shift = s.cumulative; const at = oursAt(l.box, own, shift); if (!at || at.o.moves) continue;
    const a = cut(live, x, y, w, h); const inside = (dx, dy) => x + dx >= 0 && y + dy >= 0 && x + dx + w <= ours.width && y + dy + h <= ours.height; const part = (dx, dy) => cut(ours, x + dx, y + dy, w, h);
    // where they fit best: around the place both pages give it, and around the middle of our own box
    const step = w * h > 40000 ? 5 : w * h > 10000 ? 2 : 1; const off = (dx, dy) => { let n = 0; for (let r = 0; r < h; r += step) for (let c = 0; c < w; c += step) if (apart(a.data, (r * w + c) * 3, ours.data, ((y + dy + r) * ours.width + x + dx + c) * 4) > FAR) n += 1; return n; };
    let best = null; const tried = new Set(); const look = (dx, dy) => { const k = `${dx} ${dy}`; if (tried.has(k) || !inside(dx, dy) || (best && !best.n)) return; tried.add(k); const n = off(dx, dy); if (!best || n < best.n) best = { n, dx, dy }; };
    for (const dy of [0, -1, 1, -2, 2, -3, 3]) for (const dx of [0, -1, 1, -2, 2]) look(dx, shift + dy); for (const dy of [0, -1, 1]) for (const dx of [0, -1, 1]) look(at.dx + dx, at.dy + dy);
    if (at.o.size && best && best.n * step * step >= 0.02 * w * h) for (let dy = -AROUND; dy <= AROUND; dy++) for (let dx = -AROUND; dx <= AROUND; dx++) look(dx, shift + dy); // a ground: only its element's place is known
    if (!best || best.n * step * step < 0.02 * w * h) continue; const b = part(best.dx, best.dy); const p = points(a, b); if (!p.seen || p.points < (l.icon ? POINTS : PICTURE_POINTS) || p.grounds.some((g) => apart(g, 0, PLAIN, 0) <= 6)) continue;
    let [fields, ink] = [Infinity, Infinity]; for (const dy of [0, -1, 1]) for (const dx of [0, -1, 1]) if (inside(best.dx + dx, best.dy + dy)) { const m = measure(a, part(best.dx + dx, best.dy + dy)); fields = Math.min(fields, m.fields); ink = Math.min(ink, m.ink); }
    if (l.icon ? fields < FIELDS || (ink < INK && fields < APART) : fields < PICTURE_FIELDS) continue; if (!l.icon && !/^svg$|\.svg$/i.test(l.what) && [0, -1, 1].some((dy) => [0, -1, 1].some((dx) => inside(best.dx + dx, best.dy + dy) && alike(a, part(best.dx + dx, best.dy + dy)) >= ALIKE))) { out.push({ recoloured: true, x, y, w, h, live: l.what, ours: at.o.what, ...(at.o.block ? { block: at.o.block } : {}), what: 'the same picture in other colours', own: fieldsOf(b).map((f) => f.map(Math.round)) }); continue; } const from = slidFrom(a, l, own, shift, part, inside); if (from) slid.push([out.length, from]); const r = (v) => Math.round(v * 100) / 100; if (l.icon) p.sizes[1] = drawnIn(at.o, ours) || p.sizes[1];
    out.push({ x, y, w, h, live: l.what, ours: at.o.what, ...(at.o.block ? { block: at.o.block } : {}), what: wordsFor(p, l.icon), fields: r(fields), ink: r(ink), points: r(p.points) });
  }
  // several that slid went the same way; two that changed places went opposite ways, and are wrong
  const moved = new Set(slid.filter(([i, from]) => !slid.some(([k, other]) => other * from < 0 && Math.abs(out[k].x - out[i].x) <= SLID && Math.abs(out[k].y - out[i].y) <= SLID)).map(([i]) => i));
  return out.filter((_, i) => !moved.has(i));
}
/**
 * The photos of ours in other colours than the live page's: a fault each, unless a copy of the same file that the live page shows at another width has the colours of ours. list = those of one width, widths =
 * [{ pictures: livePictures, png: () => { data, width, height } }], the live page at every width. The cure is a file the live page loads, the widest: one file serves all widths. Pure but for png().
 */
export function photoProblems(list, widths) {
  const far = (own, f) => { const mean = (l) => l.reduce((s, v) => s + v, 0) / l.length; const most = (p, q) => Math.max(...p.map((v, i) => Math.abs(v - q[i]))); const spread = (l) => { const m = [0, 1, 2].map((c) => mean(l.map((v) => v[c]))); return mean(l.map((v) => most(v, m))); }; return mean(own.map((v, i) => most(v, f[i]))) / Math.max(spread(own), spread(f), 4); };
  const seen = new Map(); const at = (o) => { if (!seen.has(o)) seen.set(o, o.png()); return seen.get(o); }; const same = (n) => (p) => nameOf(p.src) === n.live && Math.abs(p.box[2] / p.box[3] - n.w / n.h) <= 0.05 * (n.w / n.h);
  const hasOurs = (n) => widths.some((o) => o.pictures.filter(same(n)).some((p) => { const [x, y] = [Math.round(p.box[0]), Math.round(p.box[1])]; const [w, h] = [Math.round(p.box[0] + p.box[2]) - x, Math.round(p.box[1] + p.box[3]) - y]; if (w < N || h < N) return false; const live = at(o); return !!live && x >= 0 && y >= 0 && x + w <= live.width && y + h <= live.height && far(n.own, fieldsOf(cut(live, x, y, w, h))) < PICTURE_FIELDS; }));
  const copy = (n) => widths.flatMap((o) => o.pictures.filter((p) => p.copy && same(n)(p))).sort((p, q) => (q.px || q.box[2]) - (p.px || p.box[2]))[0]?.copy;
  return list.filter((n) => !hasOurs(n)).map((n) => ({ kind: 'photo', text: `${n.live} at x ${n.x}, y ${n.y} (${n.w}×${n.h} px): ours, ${n.ours}${n.block ? ` in block ${n.block}` : ''}, is the same picture in other colours. The server of the live page changed the colours in the copies it hands out: take the copy the live page loads${copy(n) ? `, ${copy(n)}` : ', not the original'}` }));
}
/** One line for the report: every drawing that is wrong once, with its first place and how many more there are. Pure. */
export function sayDrawings(list) {
  const near = (t) => t.replace(/#[0-9a-f]{6}/g, (c) => [1, 3, 5].map((i) => Math.round(parseInt(c.slice(i, i + 2), 16) / 24)).join('.')); // the same colour over another ground is a step apart
  const by = new Map(); for (const d of list) { const k = `${d.live} ${d.ours} ${d.block} ${d.live === 'svg' ? `${d.w}x${d.h} ` : ''}${near(d.what)}`; if (!by.has(k)) by.set(k, []); by.get(k).push(d); }
  const l = [...by.values()].map((v) => { const [d] = v; return `${d.live === 'svg' ? 'the svg' : d.live} at x ${d.x}, y ${d.y} (${d.w}×${d.h} px${v.length > 1 ? `, and ${v.length - 1} more place${v.length > 2 ? 's' : ''}` : ''}): ours, ${d.ours}${d.block ? ` in block ${d.block}` : ''}, has ${d.what}`; });
  return l.length ? `${l.slice(0, 4).join('; ')}${l.length > 4 ? `; and ${l.length - 4} more drawings` : ''}` : null;
}

/** In our page: the fields with words in them (placeholder, value or a choice): [{ box, words, font, px }]. The font is no part of a text node, so nothing else reads it. */
export function fieldsInPage() {
  const roots = [document]; const all = []; for (const r of roots) for (const e of r.querySelectorAll('*')) { if (/^(input|select|textarea)$/.test(e.localName)) all.push(e); if (e.shadowRoot) roots.push(e.shadowRoot); }
  return all.filter((e) => !/^(hidden|checkbox|radio|range|color|file|image|submit|button|reset)$/.test(e.type) && (!e.checkVisibility || e.checkVisibility({ opacityProperty: true, visibilityProperty: true }))).map((e) => { const b = e.getBoundingClientRect(); const s = getComputedStyle(e); return { box: [b.left + window.scrollX, b.top + window.scrollY, b.width, b.height].map(Math.round), words: (e.placeholder || (e.localName === 'select' ? e.selectedOptions[0]?.text : e.value) || '').replace(/\s+/g, ' ').trim().slice(0, 60), font: s.fontFamily.split(',')[0].replace(/["']/g, '').trim(), px: Math.round(parseFloat(s.fontSize)) }; }).filter((f) => f.box[2] > 0);
}
const family = (f) => { const k = String(f || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ''); return /^(systemui|applesystem|blinkmacsystemfont)$/.test(k) ? 'system' : k; };
/** Fields of ours whose words have another font than on the live page, or are more than 1 px larger or smaller: `snapshot` = its record. One without a font there is not asked. Pure. */
export function fieldProblems(snapshot, ours = []) {
  const { rows } = (snapshot || {}).elements || {}; if (!rows || !ours.length) return []; const attrs = {}; const stack = snapshot.dom ? [snapshot.dom] : []; while (stack.length) { const n = stack.pop(); if (n[2] >= 0 && /^(input|select|textarea)$/.test(n[0])) attrs[n[2]] = { tag: n[0], ...(n[1] || {}) }; stack.push(...n.slice(3).filter(Array.isArray)); }
  const out = []; const free = new Set(ours);
  for (const [n, , , , x, y, w, h, flags] of rows) {
    const s = (snapshot.nodes || {})[n]; const a = attrs[n]; if (!a || !s || !s.ff || !s.fs || !(flags & 1) || flags & 14 || !(a.placeholder || a.value || a.tag === 'select')) continue; const same = (o) => Number(o.words.toLowerCase() !== String(a.placeholder || a.value || o.words).replace(/\s+/g, ' ').trim().slice(0, 60).toLowerCase());
    const [o] = [...free].filter((f) => f.words && Math.abs(f.box[0] - x) <= 20 && Math.abs(f.box[1] - y) <= 200 && Math.abs(f.box[2] - w) <= 40 && Math.abs(f.box[3] - h) <= 20).sort((p, q) => same(p) - same(q) || Math.abs(p.box[1] - y) - Math.abs(q.box[1] - y)); if (!o) continue; free.delete(o);
    const [p, q] = [family(s.ff), family(o.font)]; const other = p !== q && !(p.length > 3 && q.length > 3 && (p.includes(q) || q.includes(p))); if (other || Math.abs(o.px - s.fs) > 1) out.push({ words: o.words, at: `x ${Math.round(x)}, y ${Math.round(y)}`, says: `${o.font} ${o.px} px, on the live page in ${s.ff} ${s.fs} px` });
  }
  const by = new Map(); for (const f of out) { const k = `${f.words} ${f.says}`; if (!by.has(k)) by.set(k, []); by.get(k).push(f); }
  return [...by.values()].map((v) => ({ kind: 'field', noLook: true, text: `the words of the field "${v[0].words}" at ${v[0].at}${v.length > 1 ? ` (and ${v.length - 1} more place${v.length > 2 ? 's' : ''})` : ''} are in ${v[0].says}` }));
}
