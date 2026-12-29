/* eslint-disable max-len, no-continue, no-await-in-loop */
/**
 * skills/replica/scripts/capture-moves.mjs — a drawing that moves by itself on the live page has to move on ours, and it is compared where it stands still.
 *
 * What counts: a canvas (2D or WebGL, also in a shadow root) and an element with a CSS or script animation without an end. Each is photographed twice, a second
 * apart, before the page is frozen for its picture; one that changes too little gets a second pair, three seconds apart. All of it is judged on the cells in which
 * something is drawn: those that change when the element is hidden.
 *   live record:  moves [{ name, kind: 'canvas' | 'animation', at: [x, y, w, h], cells, gap, share, fields, moves, colours: [[r, g, b] × 16] × moments, own, still? }]
 *                 cells = the drawn ones, as a hex string; share = the part of them that changed; fields = in how many of the 4 × 4 fields; own = how far the live
 *                 moments lie apart in colour. still (canvas that moves only) = { at, stands, full, replaced, why } from one more load that asks for less motion
 *   our record:   moves [{ at, share, fields, moved, distance, limit, colour }] for each live one that moves; moved and colour only fail when two loads say so
 * The picture: a canvas shows another moment in every load. Where the live one stands still when a visitor asks for less motion (prefers-reduced-motion) and still
 * shows its drawing, that state is put into the picture, on both sides at the same place. Nothing is masked. Else the moment counts, and the record says why.
 * An animation without an end is shown at its first frame, on both sides (endlessAtStart).
 * Not seen: a drawing in SVG or HTML that a script moves, and what moves only under the mouse. Imported by stitch-shot.mjs and check-once.mjs.
 */
import { readFileSync } from 'node:fs';

// All of these are chosen, not measured on many sites: the first live pairs that are one second apart confirm them or not.
export const MOVE_WIDTHS = [1440, 360]; // where ours is asked: a desktop and a phone, as for the actions
export const CELL = 16; // px: what is compared at once
const PIXEL = 12; // the sum of the three colour differences from which a pixel has changed
const TOUCHED = 0.02; // the part of a cell's pixels from which the cell has
export const LIVE_SHARE = 0.05; export const LIVE_FIELDS = 2; // from here on a live drawing moves
const OUR_PART = 1 / 4; const FIELD_PART = 1 / 3; // of live's share, and of its number of fields: ours has to reach both
const FULL = 0.8; // of the drawn cells: less than that is no full drawing
const FLOOR = 10; const CEILING = 20; // the colour distance that is always allowed, and the most that ever is
const SEARCH_MS = Number(process.env.STARDUST_MOMENT_MS) || 24000; const SEARCH_STEP = 500; // so long ours may look for a moment that fits
const FIRST = 1000; const LAST = 4000; // ms: the two moments after the first
const NEAR = 200; // px a drawing of ours may stand higher or lower
export const SAME = 4; // fields a side

/** Runs IN THE PAGE: the drawings, in document order; the elements stay behind in window.__sdMoves. `animations`: those without an end as well. */
export function drawingsNow({ animations = true, keep = true } = {}) {
  const roots = [document]; for (const r of roots) for (const e of r.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
  const up = (e) => e.assignedSlot || e.parentElement || (e.getRootNode().host ?? null);
  const place = (e) => { // the part of it that its parents show
    const b = e.getBoundingClientRect(); let [l, t, r, u] = [b.left, b.top, b.right, b.bottom]; const kinds = [getComputedStyle(e).position];
    for (let p = up(e); p && p !== document.body && p !== document.documentElement; p = up(p)) {
      const s = getComputedStyle(p); kinds.push(s.position);
      if (s.overflowX !== 'visible' || s.overflowY !== 'visible') { const q = p.getBoundingClientRect(); l = Math.max(l, q.left); r = Math.min(r, q.right); t = Math.max(t, q.top); u = Math.min(u, q.bottom); }
    }
    l = Math.max(l, 0); r = Math.min(r, document.documentElement.clientWidth); return { at: [Math.round(l + scrollX), Math.round(t + scrollY), Math.round(r - l), Math.round(u - t)], ...(kinds.includes('fixed') ? { fixed: true } : {}), ...(kinds.some((k) => /^(fixed|sticky)$/.test(k)) ? { pinned: true } : {}) };
  };
  const name = (e) => `${e.localName}${e.id ? `#${e.id}` : ''}${[...e.classList].slice(0, 2).map((c) => `.${c}`).join('')}`;
  const endless = new Map(); if (animations) for (const a of new Set(roots.flatMap((r) => (r.getAnimations ? r.getAnimations() : [])))) { const e = a.effect && a.effect.target; if (e && a.playState === 'running' && a.effect.getComputedTiming().iterations === Infinity && !endless.has(e)) endless.set(e, a.animationName || ''); }
  const all = roots.flatMap((r) => [...r.querySelectorAll('*')]).filter((e) => e.localName === 'canvas' || endless.has(e)); const found = [];
  for (const e of all.sort((a, b) => (b.localName === 'canvas') - (a.localName === 'canvas'))) {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.localName === 'canvas') continue; if (!e.checkVisibility({ visibilityProperty: true })) continue;
    const where = place(e); const { at } = where; const [x, y, w, h] = at; if (w <= 20 || h <= 20 || w * h < 2500 || y + h <= 0) continue;
    // one inside another counts once
    if (found.some((f) => { const [u, v, p, q] = f.at; const both = Math.max(0, Math.min(x + w, u + p) - Math.max(x, u)) * Math.max(0, Math.min(y + h, v + q) - Math.max(y, v)); return both >= 0.8 * Math.min(w * h, p * q) && (f.kind === 'animation' || e.localName !== 'canvas'); })) continue;
    found.push({ e, name: name(e) + (e.localName !== 'canvas' && endless.get(e) ? ` (${endless.get(e)})` : ''), kind: e.localName === 'canvas' ? 'canvas' : 'animation', ...where });
  }
  if (keep) { window.__sdMoves = found.map((f) => f.e); window.__sdPlace = place; } return found.map(({ e, ...f }) => f);
}
/** Runs IN THE PAGE, once it is frozen: an animation without an end is shown at its start, on both sides. Frozen where it was, it stood at another moment in every load. One that began before the page (a negative delay) keeps that. */
export function endlessAtStart() {
  const roots = [document]; for (const r of roots) for (const e of r.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot); let n = 0; const held = (window.__sdHeld ??= []);
  for (const a of new Set(roots.flatMap((r) => (r.getAnimations ? r.getAnimations() : [])))) {
    const t = a.effect && a.effect.getComputedTiming(); if (!t || t.iterations !== Infinity || a.timeline !== document.timeline || !(a.playState === 'running' || (a instanceof CSSAnimation && a.playState === 'paused'))) continue;
    try { if (a.playState === 'running') { a.pause(); held.push(a); } a.currentTime = Math.max(0, t.delay); n += 1; } catch { /* the page holds it: it stays where it is */ }
  }
  return n;
}
/** Runs IN THE PAGE: where the drawings of these numbers are now. */
export const placesNow = (which) => which.map((i) => window.__sdPlace(window.__sdMoves[i]).at);
/** Runs IN THE PAGE: hides the drawings of these numbers, or shows them again. */
export function hideDrawings({ which, hide }) {
  for (const i of which) { const e = window.__sdMoves[i]; for (const [k, v] of [['transition', 'none'], ['visibility', 'hidden']]) { const had = `__sd_${k}`; if (hide) { e[had] = [e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]; e.style.setProperty(k, v, 'important'); } else if (e[had]) { if (e[had][0]) e.style.setProperty(k, ...e[had]); else e.style.removeProperty(k); delete e[had]; } } }
}

/** The areas that fit into one window, together: → [{ from: scroll position, which: [numbers] }]. A canvas outside the window does not draw. What is fixed in the window is looked at where the page begins. Pure. */
export function windowsOf(areas, vh) {
  const out = []; const fixed = areas.flatMap((a, i) => (a.fixed ? [i] : [])); if (fixed.length) out.push({ from: 0, which: fixed }); const order = areas.map((a, i) => [a.at, i]).filter(([, i]) => !areas[i].fixed).sort((a, b) => a[0][1] - b[0][1]);
  for (const [[, y, , h], i] of order) { const last = out.at(-1); if (last && y + Math.min(h, vh - 80) <= last.from + vh) last.which.push(i); else out.push({ from: Math.max(0, y - 80), which: [i] }); }
  return out;
}
/** The part of an area that the window shows from `scroll` on: [x, y, w, h] in the picture of the window. Pure. */
export const inWindow = ([x, y, w, h], scroll, img) => { const t = Math.max(0, y - scroll); return [Math.max(0, x), t, Math.min(img.width, x + w) - Math.max(0, x), Math.min(img.height, y - scroll + h) - t]; };
const size = ([, , w, h]) => [Math.max(1, Math.ceil(w / CELL)), Math.max(1, Math.ceil(h / CELL))];
const fieldOf = (i, [cols, rows]) => Math.floor((Math.floor(i / cols) * SAME) / rows) * SAME + Math.floor(((i % cols) * SAME) / cols);
/** Which cells of a part of two pictures differ: a Uint8Array. `b` may lie elsewhere in its picture. Pure. */
export function changedCells(a, b, box, at = box) {
  const [cols, rows] = size(box); const out = new Uint8Array(cols * rows); const [x, y, w, h] = box;
  for (let r = 0; r < rows; r += 1) {
    for (let c = 0; c < cols; c += 1) {
      const wide = Math.min(CELL, w - c * CELL); const high = Math.min(CELL, h - r * CELL); let n = 0;
      for (let q = 0; q < high; q += 1) for (let p = 0; p < wide; p += 1) { const i = ((y + r * CELL + q) * a.width + x + c * CELL + p) * 4; const k = ((at[1] + r * CELL + q) * b.width + at[0] + c * CELL + p) * 4; if (Math.abs(a.data[i] - b.data[k]) + Math.abs(a.data[i + 1] - b.data[k + 1]) + Math.abs(a.data[i + 2] - b.data[k + 2]) > PIXEL) n += 1; }
      if (n > TOUCHED * wide * high) out[r * cols + c] = 1;
    }
  }
  return out;
}
export const packed = (cells) => { let s = ''; for (let i = 0; i < cells.length; i += 4) s += ((cells[i] ? 8 : 0) + (cells[i + 1] ? 4 : 0) + (cells[i + 2] ? 2 : 0) + (cells[i + 3] ? 1 : 0)).toString(16); return s; };
export const unpacked = (s, n) => Uint8Array.from({ length: n }, (_, i) => (parseInt(s[i >> 2] || '0', 16) >> (3 - (i % 4))) & 1); // eslint-disable-line no-bitwise
const count = (cells) => cells.reduce((n, v) => n + v, 0);
/** How much of the drawn cells changed, and in how many fields. Pure. */
export function movedBy(changed, drawn, box) { const s = size(box); const fields = new Set(); let n = 0; for (let i = 0; i < drawn.length; i += 1) if (drawn[i] && changed[i]) { n += 1; fields.add(fieldOf(i, s)); } return { share: Math.round((1000 * n) / Math.max(1, count(drawn))) / 1000, fields: fields.size }; }
/** The mean colour of what is drawn in each field; null where nothing is. Pure. */
export function coloursOf(img, box, drawn) {
  const s = size(box); const sum = Array.from({ length: SAME * SAME }, () => [0, 0, 0, 0]); const [x, y, w, h] = box;
  for (let q = 0; q < h; q += 2) { const row = Math.floor(q / CELL) * s[0]; for (let p = 0; p < w; p += 2) { const i = row + Math.floor(p / CELL); if (!drawn[i]) continue; const f = sum[fieldOf(i, s)]; const k = ((y + q) * img.width + x + p) * 4; f[0] += img.data[k]; f[1] += img.data[k + 1]; f[2] += img.data[k + 2]; f[3] += 1; } }
  return sum.map(([r, g, b, n]) => (n ? [r, g, b].map((v) => Math.round((10 * v) / n) / 10) : null));
}
/** How far two of them lie apart: the largest channel difference of each field, in the mean over the fields. One field alone would refuse the live page itself: its light wanders. Pure. */
export function apart(a, b) { const l = a.map((v, i) => (v && b[i] ? Math.max(...v.map((c, k) => Math.abs(c - b[i][k]))) : null)).filter((v) => v !== null); return l.length ? Math.round((10 * l.reduce((n, v) => n + v, 0)) / l.length) / 10 : 0; }
/** A slow one (gap 3) shows too little of its way in four seconds to say how far its moments lie apart. Pure. */
export const colourLimit = (own, gap = 1) => (gap === 3 ? CEILING : Math.min(CEILING, Math.max(FLOOR, 2 * own)));
/** Does ours move as much as it has to? Pure. */
export const movesEnough = (live, { share, fields }) => share >= live.share * OUR_PART && fields >= Math.max(LIVE_FIELDS, Math.ceil(live.fields * FIELD_PART));
/** How much lower (or higher) than on the live page the same drawing stands on ours: 0 where none of ours is like it. Pure. */
export function lower(at, ours) {
  const [x, y, w, h] = at; const like = (ours || []).filter(({ at: [u, v, p, q] }) => Math.abs(u - x) <= 0.1 * w + 4 && Math.abs(p - w) <= 0.2 * w && Math.abs(q - h) <= 0.2 * h && Math.abs(v - y) <= NEAR).sort((a, b) => Math.abs(a.at[1] - y) - Math.abs(b.at[1] - y))[0];
  return like ? like.at[1] - y : 0;
}

const settle = (page, to) => page.evaluate(async (y) => { window.scrollTo({ top: y, behavior: 'instant' }); await new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); setTimeout(r, 500); }); return window.scrollY; }, to);
const drawing = async (page) => { await page.waitForTimeout(600); }; // it starts to draw when it comes into view
/** Photographs the open page at moments counted from the first: `shot` → { width, height, data }. */
function camera(shot) { let since = 0; return { async at(ms, page) { const wait = since ? since + ms - Date.now() : 0; if (wait > 0) await page.waitForTimeout(wait); const start = Date.now(); const p = await shot(); if (!since) since = start; return p; } }; }

/** The live side, before the page is frozen. → what the record keeps as `moves`; [] = nothing on it moves by itself or could. */
export async function measureDrawings(page, { shot, vh, animations = true, alive = () => {} }) {
  await settle(page, 0); const areas = await page.evaluate(drawingsNow, { animations }); const out = [];
  for (const { from, which } of windowsOf(areas, vh)) {
    const scroll = await settle(page, from); await drawing(page); const cam = camera(shot); alive();
    const p = [await cam.at(0, page), await cam.at(FIRST, page)]; const now = await page.evaluate(placesNow, which); const box = new Map(which.map((i, k) => [i, inWindow(now[k], scroll, p[0])]));
    const seen = which.filter((i) => box.get(i)[2] > CELL && box.get(i)[3] > CELL); const early = new Map(seen.map((i) => [i, changedCells(p[0], p[1], box.get(i))]));
    if (!seen.length) continue; const all = (i) => new Uint8Array(early.get(i).length).fill(1); const enough = (m) => m.share >= LIVE_SHARE && m.fields >= LIVE_FIELDS;
    if (seen.some((i) => areas[i].kind === 'canvas' || !enough(movedBy(early.get(i), all(i), box.get(i))))) p.push(await cam.at(LAST, page)); const end = p.at(-1); const late = new Map(seen.map((i) => [i, changedCells(p[1], end, box.get(i))])); alive();
    await page.evaluate(hideDrawings, { which: seen, hide: true }); await page.waitForTimeout(100); const without = await shot(); await page.evaluate(hideDrawings, { which: seen, hide: false });
    for (const i of seen) {
      const b = box.get(i); const drawn = changedCells(end, without, b); const own = count(drawn); for (let k = 0; k < drawn.length; k += 1) if (early.get(i)[k] || late.get(i)[k]) drawn[k] = 1; // what passed there
      if (!count(drawn)) continue; let gap = 1; let by = movedBy(early.get(i), drawn, b);
      if (!enough(by) && p.length > 2) { gap = 3; by = movedBy(late.get(i), drawn, b); }
      const colours = p.map((x) => coloursOf(x, b, drawn)); const at = [b[0], b[1] + scroll, b[2], b[3]];
      out.push({ ...areas[i], n: i, at, cells: packed(drawn), drawn: own, gap, ...by, moves: enough(by), colours, own: Math.max(...colours.flatMap((x, k) => colours.slice(k + 1).map((y) => apart(x, y)))) });
    }
  }
  return out;
}

/** One look at ours: does it move at the places where the live page does, and through the same colours? `live` = the live ones that do. */
async function lookOnce(page, live, { shot, vh, alive }) {
  const ours = await page.evaluate(drawingsNow, { keep: false }); const areas = live.map((a) => ({ at: [a.at[0], a.at[1] + (a.fixed ? 0 : lower(a.at, ours)), a.at[2], a.at[3]], fixed: a.fixed })); const out = [];
  for (const { from, which } of windowsOf(areas, vh)) {
    const scroll = await settle(page, from); await drawing(page); const cam = camera(shot); alive(); const p = [await cam.at(0, page), await cam.at(FIRST, page)];
    if (which.some((i) => live[i].gap === 3)) p.push(await cam.at(LAST, page));
    const look = new Map(which.map((i) => { const b = inWindow(areas[i].at, scroll, p[0]); const a = live[i]; const [w, h] = [a.at[2], a.at[3]]; const [c, r] = size([0, 0, w, h]); const drawn = unpacked(a.cells, c * r); const fits = b[2] === w && b[3] === h; return [i, { a, b, drawn, fits, distance: Infinity }]; }));
    const near = (img) => { let open = false; for (const l of look.values()) { if (!l.fits || l.a.kind !== 'canvas') continue; const c = coloursOf(img, l.b, l.drawn); l.distance = Math.min(l.distance, ...l.a.colours.map((x) => apart(x, c))); if (l.distance > colourLimit(l.a.own, l.a.gap)) open = true; } return open; };
    let open = false; for (const x of p) open = near(x);
    for (const end = Date.now() + SEARCH_MS; open && Date.now() < end;) { await page.waitForTimeout(SEARCH_STEP); open = near(await shot()); alive(); }
    for (const [i, l] of look) {
      if (!l.fits) { out[i] = { at: areas[i].at, share: 0, fields: 0, moved: false, ...(l.a.kind === 'canvas' ? { distance: null, limit: colourLimit(l.a.own, l.a.gap), colour: false } : {}) }; continue; }
      const by = movedBy(l.a.gap === 3 ? changedCells(p[1], p[2], l.b) : changedCells(p[0], p[1], l.b), l.drawn, l.b);
      out[i] = { at: areas[i].at, ...by, moved: movesEnough(l.a, by), ...(l.a.kind === 'canvas' ? { distance: l.distance, limit: colourLimit(l.a.own, l.a.gap), colour: l.distance <= colourLimit(l.a.own, l.a.gap) } : {}) };
    }
  }
  return out;
}
/** Two looks at the same places: what one of them found is there. Pure. */
export const either = (a, b) => a.map((x, i) => { const y = b[i]; if (!y) return x; const best = x.share >= y.share ? x : y; return { ...best, moved: x.moved || y.moved, ...('colour' in x ? { colour: x.colour || y.colour, distance: Math.min(x.distance ?? Infinity, y.distance ?? Infinity), limit: x.limit } : {}), looks: 2 }; });
/** Our side. `again()` opens the page once more, for what fails: → { page, shot, close }. */
export async function measureOurs(page, live, { shot, vh, alive = () => {}, again }) {
  const list = live.filter((a) => a.moves); if (!list.length) return []; const first = await lookOnce(page, list, { shot, vh, alive });
  const bad = first.map((x, i) => (x.moved && x.colour !== false ? -1 : i)).filter((i) => i >= 0); if (!bad.length) return first;
  const other = await again(); try { const second = await lookOnce(other.page, bad.map((i) => list[i]), { shot: other.shot, vh, alive }); const out = [...first]; bad.forEach((i, k) => { [out[i]] = either([first[i]], [second[k]]); }); return out; } finally { await other.close(); }
}
/** A page of ours at a width where nothing is asked: it is taken to the same places, so that both sides have been there equally often. */
export async function visit(page, live, vh) { for (const { from } of windowsOf(live, vh)) { await settle(page, from); await drawing(page); } }

/** The live record, once the page was loaded for less motion: `less` = what measureDrawings found there, with the place in its picture. Pure. */
export function withStill(moves, less, why = null) {
  return moves.map((a) => {
    if (!a.moves) return a; const like = (less || []).filter((b) => b.kind === a.kind && b.name === a.name && Math.abs(b.at[0] - a.at[0]) <= 4 && Math.abs(b.at[1] - a.at[1]) <= NEAR && Math.abs(b.at[2] - a.at[2]) <= 2 && Math.abs(b.at[3] - a.at[3]) <= 2)[0];
    if (a.kind !== 'canvas') return less ? { ...a, still: { stands: !like || !like.moves } } : a; // no longer animated: it stands
    const no = (text, x = {}) => ({ ...a, still: { ...x, replaced: false, why: text } });
    if (why) return no(why); if (a.pinned) return no('it keeps its place in the window'); if (!like || !like.shown || !a.shown || Math.abs(like.shown[2] - a.shown[2]) > 2 || Math.abs(like.shown[3] - a.shown[3]) > 2) return no('it shows no drawing there'); const stands = !like.moves; const all = unpacked(a.cells, a.cells.length * 4); const full = like.drawn >= FULL * count(all);
    if (!stands) return no('it moves there too', { stands, full }); if (!full) return no('it does not show its full drawing there', { stands, full });
    return { ...a, still: { at: a.shown, from: like.shown, stands, full, replaced: true } };
  });
}
/** Copies a rectangle from one picture into another. Pure. */
export function paste(to, from, [x, y, w, h], [u, v]) {
  const wide = Math.min(w, to.width - x, from.width - u); if (wide <= 0) return;
  for (let r = 0; r < h; r += 1) { if (y + r < 0 || v + r < 0 || y + r >= to.height || v + r >= from.height) continue; const k = ((v + r) * from.width + u) * 4; from.data.copy(to.data, ((y + r) * to.width + x) * 4, k, k + wide * 4); }
}
const WITH_VALUE = ['--read', '--snapshot', '--snapshot-spec', '--actions', '--menus', '--page', '--follows', '--broken', '--hold-first', '--hold-min', '--moving'];
const ALONE = ['--freeze-baseline', '--check-baseline', '--force', '--hold-timers'];
/** The rows of the page that are needed of it, with room for a place that lies a little higher or lower: '0-900,…'. Pure. */
export const rowsOf = (places) => places.map(([, y, , h]) => `${Math.max(0, Math.round(y) - NEAR)}-${Math.round(y + h) + NEAR}`).join(',');
/** Is a screen that begins at y among them? The first always is: what is fixed in the window is drawn there, and nowhere else. Pure. */
export const inRows = (rows, y, vh) => y === 0 || rows.split(',').some((r) => { const [a, b] = r.split('-').map(Number); return a < y + vh && b > y; });
/** The arguments of a capture → those of the same one with less motion, which writes a picture and nothing else. Pure. */
export function lessArgs(args, url, given, out, rows) {
  const l = []; let left = 2; for (let i = 0; i < args.length; i += 1) { const a = args[i]; if (WITH_VALUE.includes(a)) { i += 1; continue; } if (ALONE.includes(a)) continue; if (left && (left === 2 ? a === url : a === given) && !(args[i - 1] || '').startsWith('--')) { left -= 1; continue; } l.push(a); }
  return [url, out, ...l, '--less-motion', rows];
}
/** What a live record says of its drawings; null = it is from before they were measured. */
export const movesIn = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')).moves || null; } catch { return null; } };

const placed = (a) => `y ${a.at[1]} (${a.name}, ${a.at[2]}×${a.at[3]})`;
/** What fails: ours stands still, or shows something else while it moves. `asked`: a width at which that is measured. Pure. */
export function moveProblems(live, ours, asked = true) {
  const list = (live || []).filter((a) => a.moves); if (!asked || !list.length) return []; const bad = (text) => ({ kind: 'moves', text });
  if (!ours) return [bad('nothing says whether our drawings move: take our picture again')];
  return list.flatMap((a, i) => { const b = ours[i]; if (!b) return []; const what = a.kind === 'canvas' ? 'a drawing' : 'an animation';
    if (!b.moved) return [bad(`${what} at ${placed(a)} moves on the live page and ${b.share > 0.01 ? `hardly does here: ${Math.round(b.share * 100)} % of it changes in ${b.fields} of 16 fields, there ${Math.round(a.share * 100)} % in ${a.fields}` : 'stands still here'}: rebuild its movement with our own code`)];
    return b.colour === false ? [bad(`the drawing at ${placed(a)} moves here through other colours than on the live page: ${b.distance} apart at the nearest moment, ${b.limit} is allowed. With less motion it can look right and still be another drawing`)] : []; });
}
/** What the owner and the builder are told, and what fails nothing. Pure. */
export function moveNotes(live, ours, width = '', less = null) {
  if (!live) return ['the live picture is from before movement was measured: nobody has checked whether its drawings move here too']; const out = [];
  for (const a of live.filter((x) => x.moves)) {
    if (a.still && a.still.replaced) out.push(`${width}: the drawing at ${placed(a)} is compared as it stands when less motion is asked for (prefers-reduced-motion: reduce), on both sides`);
    else if (a.kind === 'canvas') out.push(`${width}: the drawing at ${placed(a)} is compared at the moment of the picture: ${(a.still || {}).why || 'it was not loaded with less motion'}`);
    else if (a.still && a.still.stands && (less || []).some((b) => b.kind === 'animation' && Math.abs(b.at[1] - a.at[1]) <= NEAR && Math.abs(b.at[0] - a.at[0]) <= a.at[2] / 2)) out.push(`${width}: the animation at ${placed(a)} stands still on the live page when less motion is asked for, ours goes on. Only told, it fails nothing`);
  }
  return out;
}
