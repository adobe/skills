/* eslint-disable max-len, no-continue, no-await-in-loop */
/**
 * skills/replica/scripts/capture-moves.mjs — a drawing that moves by itself on the live page has to move on ours, and it is compared where it stands still.
 *
 * What counts: a canvas (2D or WebGL, also in a shadow root) and an element with a CSS or script animation without an end. Each is photographed twice, a second
 * apart, before the page is frozen for its picture; one that changes too little gets a second pair, three seconds apart, on ours too. All of it is judged on the cells in which
 * a visitor sees it: those that change when the element is hidden, and over which nothing solid lies. For these pictures only the drawing is shown, with what stands
 * behind it (aloneInPage): a card in front that changes, or a second drawing, is not its movement. The same on both sides.
 *   live record:  moves [{ name, kind: 'canvas' | 'animation', at: [x, y, w, h], cells, gap, share, fields, moves, colours: [[r, g, b] × 16] × moments, own, still? }]
 *                 cells = the drawn ones, as a hex string; share = the part of them that changed; fields = in how many of the 4 × 4 fields; own = how far the live
 *                 moments lie apart in colour. still (canvas that moves only) = { at, stands, full, replaced, why } from one more load that asks for less motion
 *   our record:   moves [{ at, share, fields, moved, distance, limit, colour }] for each live one that moves; moved and colour only fail when two loads say so
 * The picture: a canvas shows another moment in every load. Where the live one stands still when a visitor asks for less motion (prefers-reduced-motion) and still
 * shows its drawing, that state is put into the picture, on both sides at the same place. Nothing is masked. Else the moment counts, and the record says why.
 * An animation without an end is shown at its first frame, on both sides (endlessAtStart), also one of SVG's own (<animate>). One in a picture file is out of reach.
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
const BIG = 0.5; // of the picture: more than that, and what lies outside the drawing has to look the same in both states
const FULL = 0.8; // of the drawn cells: less than that is no full drawing
const FLOOR = 10; const CEILING = 20; // the colour distance that is always allowed, and the most that ever is
const SEARCH_MS = Number(process.env.STARDUST_MOMENT_MS) || 24000; const SEARCH_STEP = 500; // so long ours may look for a moment that fits
const FIRST = 1000; const LAST = 4000; // ms: the two moments after the first
const BETWEEN = [4150, 4400]; // ms: two more for an animation without an end that shows no change in those: at 1 s and 3 s apart one that repeats every second looks the same each time
const NEAR = 200; // px a drawing of ours may stand higher or lower
export const SAME = 4; // fields a side
export const EMPTY_FROM = 200 * 200; const EMPTY_PART = 0.01; const PATIENCE_MS = 5000; // px: a drawing of this size that paints less than 1 % of its open cells, also when it is given this long, is not seen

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
    l = Math.max(l, 0); r = Math.min(r, document.documentElement.clientWidth); const fixed = kinds.includes('fixed'); // its place in the picture is its place in the window, wherever the page stands
    return { at: [Math.round(l + (fixed ? 0 : scrollX)), Math.round(t + (fixed ? 0 : scrollY)), Math.round(r - l), Math.round(u - t)], ...(fixed ? { fixed: true } : {}), ...(kinds.some((k) => /^(fixed|sticky)$/.test(k)) ? { pinned: true } : {}) };
  };
  const name = (e) => `${e.localName}${e.id ? `#${e.id}` : ''}${[...e.classList].slice(0, 2).map((c) => `.${c}`).join('')}`;
  const endless = new Map(); if (animations) for (const a of new Set(roots.flatMap((r) => (r.getAnimations ? r.getAnimations() : [])))) { const e = a.effect && a.effect.target; if (e && a.playState === 'running' && a.effect.getComputedTiming().iterations === Infinity && !endless.has(e)) endless.set(e, a.animationName || ''); }
  const all = roots.flatMap((r) => [...r.querySelectorAll('*')]).filter((e) => e.localName === 'canvas' || endless.has(e)); const found = [];
  for (const e of all.sort((a, b) => (b.localName === 'canvas') - (a.localName === 'canvas'))) {
    if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && e.localName === 'canvas') continue; if (!e.checkVisibility({ visibilityProperty: true })) continue;
    const where = place(e); const { at } = where; const [x, y, w, h] = at; if (w <= 20 || h <= 20 || w * h < 2500 || y + h <= 0) continue;
    // two of a kind that lie on each other are one drawing, and a part of an animation, or what holds a canvas, belongs to it. What only lies on another is a drawing of its own
    const kind = e.localName === 'canvas' ? 'canvas' : 'animation'; const holds = (a, b) => { for (let p = b; p; p = up(p)) if (p === a) return true; return false; };
    const on = found.map((f) => { const [u, v, p, q] = f.at; const both = Math.max(0, Math.min(x + w, u + p) - Math.max(x, u)) * Math.max(0, Math.min(y + h, v + q) - Math.max(y, v)); return { f, same: f.kind === kind && both >= 0.8 * Math.max(w * h, p * q), part: both >= 0.8 * Math.min(w * h, p * q) && f.all.some((o) => holds(o, e) || holds(e, o)) }; });
    if (on.some((o) => o.part)) continue; const twin = on.find((o) => o.same); if (twin) { twin.f.all.push(e); continue; }
    found.push({ all: [e], name: name(e) + (e.localName !== 'canvas' && endless.get(e) ? ` (${endless.get(e)})` : ''), kind, ...where });
  }
  if (keep) { delete window.__sdOurs; window.__sdMoves = found.map((f) => f.all); window.__sdPlace = place; } return found.map(({ all: _, ...f }) => f);
}
/** Runs IN THE PAGE, once it is frozen: an animation without an end is shown at its start, on both sides. Frozen where it was, it stood at another moment in every load. One that began before the page (a negative delay) keeps that.
 * A drawing in SVG has a clock of its own (<animate>, begin="-3s"): it is set to its start as well, or to where the last of its animations that end has ended. */
export function endlessAtStart() {
  const roots = [document]; for (const r of roots) for (const e of r.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot); let n = 0; const held = (window.__sdHeld ??= []);
  for (const a of new Set(roots.flatMap((r) => (r.getAnimations ? r.getAnimations() : [])))) {
    const t = a.effect && a.effect.getComputedTiming(); if (!t || t.iterations !== Infinity || a.timeline !== document.timeline || !(a.playState === 'running' || (a instanceof CSSAnimation && a.playState === 'paused'))) continue;
    try { if (a.playState === 'running') { a.pause(); held.push(a); } a.currentTime = Math.max(0, t.delay); n += 1; } catch { /* the page holds it: it stays where it is */ }
  }
  // where one that ends has ended, in s; one that waits for a press or for another one: 0. Its getStartTime throws once it is over
  const ends = (a) => { const [, at, ms] = /^\s*(-?[\d.]+)(ms|s)?\s*$/.exec(a.getAttribute('begin') || '0') || []; try { return at === undefined ? 0 : at / (ms === 'ms' ? 1000 : 1) + a.getSimpleDuration() * (Number(a.getAttribute('repeatCount')) || 1); } catch { return 0; } };
  for (const svg of roots.flatMap((r) => [...r.querySelectorAll('svg')])) {
    if (svg.ownerSVGElement) continue; const own = [...svg.querySelectorAll('animate,animateTransform,animateMotion')]; const endless = own.filter((a) => [a.getAttribute('repeatCount'), a.getAttribute('repeatDur')].includes('indefinite')); if (!endless.length) continue;
    if (!svg.animationsPaused()) { svg.pauseAnimations(); held.push({ play: () => svg.unpauseAnimations() }); } svg.setCurrentTime(Math.max(0, ...own.filter((a) => !endless.includes(a)).map(ends))); n += 1;
  }
  return n;
}
/** Runs IN THE PAGE: where the drawings of these numbers are now. */
export const placesNow = (which) => which.map((i) => window.__sdPlace(window.__sdMoves[i][0]).at);
/** Runs IN THE PAGE: hides the drawings of these numbers, or shows them again. `all`: each part of them, for alone (aloneInPage) each was shown by itself. */
export function hideDrawings({ which, hide, all = false }) {
  const tree = (e) => [e, ...[...e.children, ...(e.shadowRoot ? e.shadowRoot.children : [])].flatMap(tree)];
  const parts = which.flatMap((i) => window.__sdMoves[i] || []).flatMap((x) => (all ? tree(x) : [x])).filter((e) => e.style);
  // shown again first, and only then may it have its transitions back: else it would fade in, and the page would hear of it
  for (const [k, v] of hide ? [['transition', 'none'], ['visibility', 'hidden']] : [['visibility'], ['transition']]) {
    const had = `__sd_${k}`; for (const e of parts) if (hide) { e[had] = [e.style.getPropertyValue(k), e.style.getPropertyPriority(k)]; e.style.setProperty(k, v, 'important'); } else if (e[had]) { if (e[had][0]) e.style.setProperty(k, ...e[had]); else e.style.removeProperty(k); delete e[had]; if (!e.getAttribute('style')) e.removeAttribute('style'); }
    for (const e of parts) void getComputedStyle(e).visibility;
  }
}
/**
 * Runs IN THE PAGE: shows nothing but the drawings of `list` ([{ i, box in the window }]) and what stands behind them, or all of it again (null). An empty list shows nothing.
 * What stands behind: their parents, and what the browser finds under them, but nothing that moves by itself. → for each, the numbers of the cells over which something solid lies.
 * The page hears nothing of it: no attribute but `style` is touched and given back as it was, no transition starts, and what has the focus keeps it (it is only not drawn).
 */
export function aloneInPage({ list, cell }) {
  const roots = [document]; for (const r of roots) for (const e of r.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot); const up = (e) => e.assignedSlot || e.parentElement || (e.getRootNode().host ?? null);
  const adopt = (css) => { const sheet = new CSSStyleSheet(); sheet.replaceSync(css); for (const r of roots) r.adoptedStyleSheets = [...r.adoptedStyleSheets, sheet]; return () => { for (const r of roots) r.adoptedStyleSheets = [...r.adoptedStyleSheets].filter((x) => x !== sheet); }; };
  const was = window.__sdAlone; const back = () => { for (const [e, all] of was.set) { for (const [k, v, p] of all) if (v) e.style.setProperty(k, v, p); else e.style.removeProperty(k); if (!e.getAttribute('style')) e.removeAttribute('style'); } };
  if (was) { const calm = adopt('*,*::before,*::after{transition:none!important}'); was.drop(); back(); delete window.__sdAlone; void document.documentElement.offsetWidth; if (!list) { calm(); return {}; } calm(); }
  if (!list) return {};
  const endless = new Set(roots.flatMap((r) => (r.getAnimations ? r.getAnimations() : [])).filter((a) => a.playState === 'running' && !Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.effect.target));
  const moves = (e) => { for (let p = e; p; p = up(p)) if (endless.has(p)) return true; return /^(canvas|video|iframe)$/.test(e.localName); };
  const solids = new Map(); const solid = (e) => { if (!solids.has(e)) { const c = getComputedStyle(e); const m = c.backgroundColor.match(/[\d.]+/g) || []; let o = 1; for (let p = e; p; p = up(p)) o *= Number(getComputedStyle(p).opacity); solids.set(e, o > 0.95 && (/^(img|video|iframe)$/.test(e.localName) || (m.length === 3 || Number(m[3]) > 0.95))); } return solids.get(e); };
  const show = new Set(); const covered = {}; const probe = adopt('*{pointer-events:auto!important}');
  for (const { i, box: [x, y, w, h] } of list) {
    const own = window.__sdMoves[i]; const behind = new Set(); const front = new Set(); const over = []; const cols = Math.max(1, Math.ceil(w / cell)); const rows = Math.max(1, Math.ceil(h / cell)); const mine = (e) => own.some((o) => o === e || o.contains(e));
    const parents = new Set(); for (const o of own) for (let p = up(o); p; p = up(p)) parents.add(p);
    for (let r = 0; r < rows; r += 1) for (let c = 0; c < cols; c += 1) {
      const px = Math.min(x + w - 1, x + (c + 0.5) * cell); const py = Math.min(y + h - 1, y + (r + 0.5) * cell); let hid = false;
      for (let root = own[0].getRootNode(); root; root = root.host ? root.host.getRootNode() : null) {
        const stack = root.elementsFromPoint(px, py); const at = stack.findIndex((e) => mine(e) || own.some((o) => { for (let p = o; p; p = p.getRootNode().host) if (p === e) return true; return false; })); if (at < 0) continue;
        for (const e of stack.slice(0, at)) { front.add(e); if (!parents.has(e) && solid(e)) hid = true; } for (const e of stack.slice(at)) if (!mine(e)) behind.add(e);
      }
      if (hid) over.push(r * cols + c);
    }
    covered[i] = over; for (const e of behind) if (!front.has(e) && !moves(e)) show.add(e); for (const e of parents) show.add(e);
    const tree = (e) => { if (getComputedStyle(e).visibility === 'visible') show.add(e); for (const k of [...e.children, ...(e.shadowRoot ? e.shadowRoot.children : [])]) tree(k); }; own.forEach(tree);
  }
  probe(); const set = []; const put = (e, all) => { if (!e.style) return; set.push([e, all.map(([k]) => [k, e.style.getPropertyValue(k), e.style.getPropertyPriority(k)])]); for (const [k, v] of all) e.style.setProperty(k, v, 'important'); };
  let on = document.activeElement; while (on && on.shadowRoot && on.shadowRoot.activeElement) on = on.shadowRoot.activeElement; const seen = [...show].filter((e) => getComputedStyle(e).visibility === 'visible');
  window.__sdAlone = { set, drop: adopt('*,*::before,*::after{transition:none!important}*{visibility:hidden!important}') }; if (on && on !== document.body && !show.has(on)) put(on, [['visibility', 'visible'], ['opacity', '0']]); for (const e of seen) put(e, [['visibility', 'visible']]); return covered;
}
/**
 * Runs IN THE PAGE of ours: what draws at each of these places. `list` = [{ i, at, own }]: own = the number of the drawing of ours that is like the live one; null = none is: then all that
 * moves there, by an animation, a script or as a film. `others` = the places of the other live drawings: what stands there is one of those. → how many elements that are
 */
export async function drawersNow({ list, others }) {
  const mine = (window.__sdOurs ??= window.__sdMoves); const out = {}; const loose = list.filter((l) => l.own === null); window.__sdMoves = window.__sdMoves === mine ? [] : window.__sdMoves; for (const l of list) if (l.own !== null) window.__sdMoves[l.i] = mine[l.own];
  if (loose.length) {
    const roots = [document]; for (const r of roots) for (const e of r.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot); const all = roots.flatMap((r) => [...r.querySelectorAll('*')]).filter((e) => !/^(script|style|link|meta|title|head|html|body)$/.test(e.localName));
    const where = (e) => { const b = e.getBoundingClientRect(); return [b.left + scrollX, b.top + scrollY, b.width, b.height]; }; const part = ([x, y, w, h], [u, v, p, q]) => (Math.max(0, Math.min(x + w, u + p) - Math.max(x, u)) * Math.max(0, Math.min(y + h, v + q) - Math.max(y, v))) / Math.max(1, Math.min(w * h, p * q));
    const like = ([x, y, w, h], [u, v, p, q]) => Math.abs(x - u) <= 0.1 * w + 4 && Math.abs(y - v) <= 200 && Math.abs(p - w) <= 0.2 * w && Math.abs(q - h) <= 0.2 * h;
    const near = all.filter((e) => { const b = where(e); return b[2] * b[3] >= 100 && loose.some((l) => part(l.at, b) >= 0.5) && e.checkVisibility({ visibilityProperty: true }); });
    const state = (e) => { const c = getComputedStyle(e); return `${where(e).map((v) => v.toFixed(1))} ${c.transform} ${c.translate} ${c.rotate} ${c.scale} ${c.opacity} ${c.filter} ${c.clipPath} ${c.backgroundPosition} ${c.backgroundImage} ${e.ownerSVGElement ? [...e.attributes].map((a) => a.value) : ''}`; };
    const before = near.map(state); await new Promise((ok) => { setTimeout(ok, 400); }); const moving = near.filter((e, k) => state(e) !== before[k] || e.localName === 'canvas' || (e.localName === 'video' && !e.paused));
    for (const l of loose) window.__sdMoves[l.i] = moving.filter((e) => part(l.at, where(e)) >= 0.5 && !others.some((o) => o.i !== l.i && like(o.at, where(e))));
  }
  for (const l of list) out[l.i] = window.__sdMoves[l.i].length; return out;
}

/** Those of one window that lie on each other are photographed one after the other: each round shows one of them. Pure. */
export function roundsOf(which, box) {
  const out = []; const on = (a, b) => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
  for (const i of which) { const r = out.find((l) => l.every((k) => !on(box.get(k), box.get(i)))); if (r) r.push(i); else out.push([i]); } return out;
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
/** Only these drawings from here on, or the whole page again (null). */
const stage = async (page, list) => { const over = await page.evaluate(aloneInPage, { list, cell: CELL }); await page.waitForTimeout(100); return over; };
/** Whatever happens in between, the page is shown whole again. */
const whole = async (page, fn) => { try { return await fn(); } catch (e) { const n = await page.evaluate(() => (window.__sdMoves || []).length).catch(() => 0); await page.evaluate(hideDrawings, { which: Array.from({ length: n }, (_, i) => i), hide: false, all: true }).catch(() => {}); await page.evaluate(aloneInPage, { list: null }).catch(() => {}); throw e; } };
const drawing = async (page, ms = 600) => { await page.waitForTimeout(ms); }; // it starts to draw when it comes into view
/** Photographs the open page at moments counted from the first: `shot` → { width, height, data }. */
function camera(shot) { let since = 0; return { async at(ms, page) { const wait = since ? since + ms - Date.now() : 0; if (wait > 0) await page.waitForTimeout(wait); const start = Date.now(); const p = await shot(); if (!since) since = start; return p; } }; }

/** Of all pairs of these pictures the one in which most of the box has changed: → changedCells of it. */
const mostChanged = (pictures, box) => pictures.flatMap((x, k) => pictures.slice(k + 1).map((y) => changedCells(x, y, box))).reduce((a, b) => (count(b) > count(a) ? b : a));

/**
 * The live side, before the page is frozen. → { moves, empty }: what the record keeps as `moves` ([] = nothing on it moves by itself or could), and the large drawings that show
 * nothing though nothing lies over them, not in a second look that waits longer either. Such a place is not seen: a visitor's own computer may draw something there.
 */
export async function measureDrawings(page, how) {
  const names = async () => (await page.evaluate(drawingsNow, { animations: false, keep: false })).map((a) => a.name).sort().join();
  const look = async (rest) => { const there = await names(); const empty = []; const moves = await whole(page, () => drawingsOf(page, { ...how, empty, rest })); return { there, moves, empty: empty.map(({ name, at }) => ({ name, at })) }; };
  let r = await look(600); if (r.empty.length || await names() !== r.there) r = await look(PATIENCE_MS); // some pages put a drawing in only once its place was in view
  return { moves: r.moves, empty: r.empty };
}
async function drawingsOf(page, { shot, vh, animations = true, alive = () => {}, empty, rest }) {
  await settle(page, 0); const areas = await page.evaluate(drawingsNow, { animations }); const out = [];
  for (const { from, which } of windowsOf(areas, vh)) {
    const scroll = await settle(page, from); await drawing(page, rest); alive(); const first = await shot(); const now = await page.evaluate(placesNow, which); const box = new Map(which.map((i, k) => [i, inWindow(now[k], scroll, first)]));
    for (const seen of roundsOf(which.filter((i) => box.get(i)[2] > CELL && box.get(i)[3] > CELL), box)) {
      const over = await stage(page, seen.map((i) => ({ i, box: box.get(i) }))); const cam = camera(shot); const p = [await cam.at(0, page), await cam.at(FIRST, page)]; alive();
      const early = new Map(seen.map((i) => [i, changedCells(p[0], p[1], box.get(i))])); const all = (i) => new Uint8Array(early.get(i).length).fill(1); const enough = (m) => m.share >= LIVE_SHARE && m.fields >= LIVE_FIELDS;
      if (seen.some((i) => areas[i].kind === 'canvas' || !enough(movedBy(early.get(i), all(i), box.get(i))))) p.push(await cam.at(LAST, page)); const end = p.at(-1); const late = new Map(seen.map((i) => [i, changedCells(p[1], end, box.get(i))])); alive();
      const hidden = p.length > 2 ? seen.filter((i) => areas[i].kind === 'animation' && ![early, late].some((l) => enough(movedBy(l.get(i), all(i), box.get(i))))) : [];
      if (hidden.length) { const more = [...p]; for (const ms of BETWEEN) more.push(await cam.at(ms, page)); for (const i of hidden) late.set(i, mostChanged(more, box.get(i))); alive(); }
      await page.evaluate(hideDrawings, { which: seen, hide: true, all: true }); await page.waitForTimeout(100); const blank = await shot(); await page.evaluate(hideDrawings, { which: seen, hide: false, all: true });
      await stage(page, null); const full = await shot(); await page.evaluate(hideDrawings, { which: seen, hide: true }); await page.waitForTimeout(100); const without = await shot(); await page.evaluate(hideDrawings, { which: seen, hide: false });
      for (const i of seen) {
        const b = box.get(i); const drawn = changedCells(end, blank, b); const shows = changedCells(full, without, b); const solid = new Set(over[i]);
        for (let k = 0; k < drawn.length; k += 1) if (solid.has(k) || (drawn[k] && !shows[k])) { drawn[k] = 0; early.get(i)[k] = 0; late.get(i)[k] = 0; } // a visitor does not see it there
        const own = count(drawn); for (let k = 0; k < drawn.length; k += 1) if (early.get(i)[k] || late.get(i)[k]) drawn[k] = 1; // what passed there
        const open = drawn.length - solid.size; if (areas[i].kind === 'canvas' && b[2] * b[3] >= EMPTY_FROM && open >= drawn.length / 2 && count(drawn) < EMPTY_PART * open) empty.push({ ...areas[i], at: [b[0], b[1] + scroll, b[2], b[3]] });
        if (!count(drawn)) continue; let gap = 1; let by = movedBy(early.get(i), drawn, b);
        if (!enough(by) && p.length > 2) { gap = 3; by = movedBy(late.get(i), drawn, b); }
        const colours = p.map((x) => coloursOf(x, b, drawn)); const at = [b[0], b[1] + scroll, b[2], b[3]];
        out.push({ ...areas[i], n: i, at, cells: packed(drawn), drawn: own, gap, ...by, moves: enough(by), colours, own: Math.max(...colours.flatMap((x, k) => colours.slice(k + 1).map((y) => apart(x, y)))) });
      }
    }
  }
  return out;
}

/** The number of the drawing of ours that is like the live one, one of its kind before another; null where none is. Pure. */
export function alike(live, ours) {
  const [x, y, w, h] = live.at; const like = (ours || []).map((o, i) => [o, i]).filter(([{ at: [u, v, p, q] }]) => Math.abs(u - x) <= 0.1 * w + 4 && Math.abs(p - w) <= 0.2 * w && Math.abs(q - h) <= 0.2 * h && Math.abs(v - y) <= NEAR);
  like.sort(([a], [b]) => (b.kind === live.kind) - (a.kind === live.kind) || Math.abs(a.at[1] - y) - Math.abs(b.at[1] - y)); return like.length ? like[0][1] : null;
}
/**
 * Where none of ours is like the live drawing: the one that is probably meant for it, of its kind, too far from its place or of another size; null = there is none.
 * `every` = all live ones: what is like one of them is that one. Pure.
 */
export function elsewhere(live, ours, every = [live]) {
  if (alike(live, ours) !== null) return null; const taken = new Set(every.map((a) => alike(a, ours))); const area = (o) => o.at[2] * o.at[3];
  return (ours || []).filter((o, i) => !taken.has(i) && o.kind === live.kind && area(o) >= area(live) / 4 && area(o) <= area(live) * 4).sort((a, b) => Math.abs(a.at[1] - live.at[1]) - Math.abs(b.at[1] - live.at[1]))[0] || null;
}
/** One look at ours: does it move at the places where the live page does, and through the same colours? `live` = the live ones that do. */
/** `every`: all live ones, also those this look does not ask for: what is one of them is not another. */
const lookOnce = (page, live, how) => whole(page, () => looked(page, live, how));
async function looked(page, live, { shot, vh, alive, every = live }) {
  const ours = await page.evaluate(drawingsNow, {}); const own = live.map((a) => alike(a, ours)); const areas = live.map((a, i) => ({ at: [a.at[0], a.at[1] + (a.fixed || own[i] === null ? 0 : ours[own[i]].at[1] - a.at[1]), a.at[2], a.at[3]], fixed: a.fixed })); const out = [];
  for (const { from, which: here } of windowsOf(areas, vh)) {
    const scroll = await settle(page, from); await drawing(page); alive(); const img = await shot(); const box = new Map(here.map((i) => [i, inWindow(areas[i].at, scroll, img)])); const others = every.map((a) => ({ i: live.indexOf(a), at: a.at }));
    for (const which of roundsOf(here, box)) {
      const found = await page.evaluate(drawersNow, { list: which.map((i) => ({ i, at: areas[i].at, own: own[i] })), others });
      await stage(page, which.filter((i) => found[i]).map((i) => ({ i, box: box.get(i) }))); const cam = camera(shot); const p = [await cam.at(0, page), await cam.at(FIRST, page)];
      if (which.some((i) => live[i].gap === 3)) p.push(await cam.at(LAST, page));
      const look = new Map(which.map((i) => { const b = box.get(i); const a = live[i]; const [w, h] = [a.at[2], a.at[3]]; const [c, r] = size([0, 0, w, h]); const drawn = unpacked(a.cells, c * r); const fits = b[2] === w && b[3] === h; return [i, { a, b, drawn, fits, distance: Infinity }]; }));
      const pair = (l, k) => movedBy(changedCells(p[k], p[k + 1], l.b), l.drawn, l.b); for (const l of look.values()) l.by = l.fits ? pair(l, l.a.gap === 3 ? 1 : 0) : null;
      // a drawing may rest between its movements, after every load at the same moment: ours gets the later pair too, as the live one did
      const rests = [...look].filter(([i, l]) => l.fits && found[i] && l.a.gap !== 3 && !movesEnough(l.a, l.by)).map(([, l]) => l);
      if (rests.length) { if (p.length < 3) p.push(await cam.at(LAST, page)); alive(); for (const l of rests) { const later = pair(l, 1); if (movesEnough(l.a, later)) l.by = later; } }
      const hidden = [...look].filter(([i, l]) => l.fits && found[i] && l.a.kind === 'animation' && !movesEnough(l.a, l.by)).map(([, l]) => l);
      if (hidden.length) { if (p.length < 3) p.push(await cam.at(LAST, page)); const more = [...p]; for (const ms of BETWEEN) more.push(await cam.at(ms, page)); alive(); for (const l of hidden) { const any = movedBy(mostChanged(more, l.b), l.drawn, l.b); if (movesEnough(l.a, any)) l.by = any; } }
      const near = (x) => { // no moment is looked for of one that does not move: that is its fault already
        let open = false; for (const [i, l] of look) { if (!l.fits || !found[i] || l.a.kind !== 'canvas') continue; const c = coloursOf(x, l.b, l.drawn); l.distance = Math.min(l.distance, ...l.a.colours.map((y) => apart(y, c))); if (l.distance > colourLimit(l.a.own, l.a.gap) && movesEnough(l.a, l.by)) open = true; } return open; };
      let open = false; for (const x of p) open = near(x);
      for (const end = Date.now() + SEARCH_MS; open && Date.now() < end;) { await page.waitForTimeout(SEARCH_STEP); open = near(await shot()); alive(); }
      await stage(page, null);
      for (const [i, l] of look) {
        const canvas = l.a.kind === 'canvas'; const limit = colourLimit(l.a.own, l.a.gap); const away = elsewhere(l.a, ours, every); const none = { at: areas[i].at, share: 0, fields: 0, moved: false, ...(away ? { away: { name: away.name, at: away.at } } : {}) };
        if (!l.fits || !found[i]) { out[i] = { ...none, ...(canvas ? { distance: null, limit, colour: l.fits } : {}) }; continue; } // nothing there that could move: that is what is said, not its colours
        const { by } = l; const colour = l.distance <= limit;
        // nothing of ours is like it, and what moves there has not its colours: it is something else
        if (canvas && own[i] === null && !colour) { out[i] = { ...none, distance: l.distance, limit, colour }; continue; }
        out[i] = { at: areas[i].at, ...by, moved: movesEnough(l.a, by), ...(canvas ? { distance: l.distance, limit, colour } : {}) };
      }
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
  const other = await again(); try { const second = await lookOnce(other.page, bad.map((i) => list[i]), { shot: other.shot, vh, alive, every: list }); const out = [...first]; bad.forEach((i, k) => { [out[i]] = either([first[i]], [second[k]]); }); return out; } finally { await other.close(); }
}
/** A page of ours at a width where nothing is asked: it is taken to the same places, so that both sides have been there equally often. */
export async function visit(page, live, vh) { for (const { from } of windowsOf(live, vh)) { await settle(page, from); await drawing(page); } }

/** Does this drawing cover so much of the picture that nearly all of it would come from the page with less motion? Pure. */
export const isBig = (a, at, width, height, vh) => !!a.every || (a.fixed ? stripsOf(at, false, height, vh) : [at]).reduce((n, [, , w, h]) => n + w * h, 0) > BIG * width * height;
/**
 * Runs IN THE PAGE: how everything on it looks, element by element: [name, its first words, box and colours, pictures and own words, does it move without an end]. Read in both
 * states of a page: only where they are the same but for the drawing may the one stand for the other. A canvas counts with its box.
 */
export function lookOf() {
  const out = []; const roots = [document]; for (const r of roots) for (const e of r.querySelectorAll('*')) if (e.shadowRoot) roots.push(e.shadowRoot);
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i += 1) h = ((h * 33) ^ s.charCodeAt(i)) | 0; return h; }; // eslint-disable-line no-bitwise
  const endless = new Set(roots.flatMap((r) => r.getAnimations()).filter((a) => !Number.isFinite(a.effect?.getComputedTiming().endTime)).map((a) => a.effect.target));
  const paint = (c) => ['color', 'backgroundColor', 'backgroundImage', 'borderTopColor', 'borderBottomColor', 'borderLeftColor', 'borderRightColor', 'boxShadow', 'textDecorationLine', 'fontFamily', 'fontSize', 'fontWeight', 'fontStyle', 'filter', 'clipPath', 'fill', 'stroke'].map((k) => c[k]).join('|');
  const walk = (root, free) => {
    for (const e of root.children) {
      if (/^(script|style|link|meta|title|noscript|template)$/i.test(e.localName)) continue; const c = getComputedStyle(e); if (c.display === 'none') continue; const moves = free || endless.has(e); const b = e.getBoundingClientRect();
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.data.trim()).map((n) => n.data.replace(/\s+/g, ' ').trim()).join(' ');
      const extra = ['::before', '::after'].map((k) => { const p = getComputedStyle(e, k); return p.content === 'none' || p.content === 'normal' ? '' : `${p.content} ${paint(p)}`; }).join(' ');
      const picture = e.localName === 'img' ? e.currentSrc : e.localName === 'video' ? e.poster : e.localName === 'svg' ? e.childElementCount : /^(input|textarea|select)$/.test(e.localName) ? `${e.value} ${e.placeholder || ''}` : '';
      out.push([`${e.localName}${e.id ? `#${e.id}` : ''}${[...e.classList].slice(0, 1).map((k) => `.${k}`).join('')}`, own.slice(0, 40), hash(`${Math.round(b.x + scrollX)} ${Math.round(b.y + scrollY)} ${Math.round(b.width)} ${Math.round(b.height)} ${c.visibility} ${c.opacity} ${paint(c)} ${extra}`), hash(`${picture} ${own}`), moves]);
      walk(e.shadowRoot || e, moves);
    }
  };
  walk(document.documentElement, false); return out;
}
/** What differs between two such looks, in words; null = nothing. What moves without an end counts with its words and pictures only. Pure. */
export function otherwise(a, b) {
  if (!a || !b) return 'nobody looked'; const named = ([n, t]) => `${n}${t ? ` "${t}"` : ''}`; const gone = a.findIndex((x, i) => !b[i] || b[i][0] !== x[0]);
  if (gone >= 0 || a.length !== b.length) return `${named(a[gone] || b[a.length])} shows in one of the two only`;
  const bad = a.filter((x, i) => x[3] !== b[i][3] || (x[2] !== b[i][2] && !x[4] && !b[i][4])); return bad.length ? `${bad.slice(0, 3).map(named).join(', ')}${bad.length > 3 ? ` and ${bad.length - 3} more` : ''}` : null;
}
/** The live record, once the page was loaded for less motion: `less` = what measureDrawings found there, with the place in its picture. Pure. */
export function withStill(moves, less, why = null, tall = true, differs = new Map()) { // tall: that page is as high as this one; differs: for a big drawing, what else looks otherwise there
  return moves.map((a) => {
    if (!a.moves) return a; const like = (less || []).filter((b) => b.kind === a.kind && b.name === a.name && Math.abs(b.at[0] - a.at[0]) <= 4 && Math.abs(b.at[1] - a.at[1]) <= NEAR && Math.abs(b.at[2] - a.at[2]) <= 2 && Math.abs(b.at[3] - a.at[3]) <= 2)[0];
    if (a.kind !== 'canvas') return less ? { ...a, still: { stands: !like || !like.moves } } : a; // no longer animated: it stands
    const no = (text, x = {}) => ({ ...a, still: { ...x, replaced: false, why: text } });
    if (why) return no(why); if (a.pinned && !a.fixed) return no('it keeps its place in the window while the page moves on'); /* what is fixed is in the picture once, on the first screen */ if (!like || !like.shown || !a.shown || Math.abs(like.shown[2] - a.shown[2]) > 2 || Math.abs(like.shown[3] - a.shown[3]) > 2) return no('it shows no drawing there'); if (a.every && !tall) return no('the page has another height there'); if (differs.get(a)) return no(`the page looks otherwise there, outside the drawing: ${differs.get(a)}`); const stands = !like.moves; const all = unpacked(a.cells, a.cells.length * 4); const full = like.drawn >= FULL * count(all);
    if (!stands) return no('it moves there too', { stands, full }); if (!full) return no('it does not show its full drawing there', { stands, full });
    return { ...a, still: { at: a.shown, from: like.shown, stands, full, replaced: true } };
  });
}
/**
 * Where a drawing that is fixed in the window stands in the picture of the whole page, which is put together from screens: → [[x, y, w, h]]. `every`: it is the page's
 * backdrop and stands in each screen; else it is in the first one only. A row that two screens show is the later one's. Pure.
 */
export function stripsOf([x, y, w, h], every, height, vh) {
  const tops = []; for (let t = 0; t < height; t += vh) tops.push(Math.max(0, Math.min(t, height - vh))); const out = [];
  (every ? tops : tops.slice(0, 1)).forEach((top, k) => { const from = Math.max(top, top + y); const to = Math.min(top + y + h, tops[k + 1] ?? height); if (to > from) out.push([x, from, w, to - from]); }); return out;
}
/** Runs IN THE PAGE after its last screen, while its layers are as they were there: does each of these fixed drawings stand in every screen? One in a layer that is hidden now does not (stitch-shot.mjs, layerPass). */
export const inEveryScreen = (which) => which.map((i) => { for (let e = window.__sdMoves[i][0]; e; e = e.assignedSlot || e.parentElement || (e.getRootNode().host ?? null)) if (e.hasAttribute('data-sd-opacity')) return false; return true; });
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
    if (!b.moved && b.away) return [bad(`${what} at ${placed(a)} moves on the live page and stands elsewhere here: ours is at ${placed(b.away)}. Put it in its place, in its size`)];
    if (!b.moved) return [bad(`${what} at ${placed(a)} moves on the live page and ${b.share > 0.01 ? `hardly does here: ${Math.round(b.share * 100)} % of it changes in ${b.fields} of 16 fields, there ${Math.round(a.share * 100)} % in ${a.fields}` : 'stands still here'}: rebuild its movement with our own code`)];
    return b.colour === false ? [bad(`the drawing at ${placed(a)} moves here through other colours than on the live page: ${b.distance} apart at the nearest moment, ${b.limit} is allowed. With less motion it can look right and still be another drawing`)] : []; });
}
/** What nobody has seen: a large drawing that is empty in the live picture. The page does not pass on it. Pure. */
export const emptyItems = (empty) => (empty || []).map((a) => ({ kind: 'empty', name: a.name, text: `the drawing at ${placed(a)} is empty in the live picture, in two looks: NOT SEEN, a visitor may see one there. Read in the live page's script what it draws and when; if it draws something by itself, build that` }));
/** What the owner and the builder are told, and what fails nothing. Pure. */
export function moveNotes(live, ours, width = '', less = null, differs = null) {
  if (!live) return ['the live picture is from before movement was measured: nobody has checked whether its drawings move here too']; const out = [];
  for (const a of live.filter((x) => x.moves)) {
    if (a.still && a.still.replaced && differs && differs.at.includes(a.at[1])) out.push(`${width}: the drawing at ${placed(a)} is compared as it stands when less motion is asked for on the live page, but not here: outside the drawing our page looks otherwise then, and the live page does not: ${differs.what}`);
    else if (a.still && a.still.replaced) out.push(`${width}: the drawing at ${placed(a)} is compared as it stands when less motion is asked for (prefers-reduced-motion: reduce), on both sides`);
    else if (a.kind === 'canvas') out.push(`${width}: the drawing at ${placed(a)} is compared at the moment of the picture: ${(a.still || {}).why || 'it was not loaded with less motion'}`);
    else if (a.still && a.still.stands && (less || []).some((b) => b.kind === 'animation' && Math.abs(b.at[1] - a.at[1]) <= NEAR && Math.abs(b.at[0] - a.at[0]) <= a.at[2] / 2)) out.push(`${width}: the animation at ${placed(a)} stands still on the live page when less motion is asked for, ours goes on. Only told, it fails nothing`);
  }
  return out;
}
