/* eslint-disable max-len, no-continue */
/**
 * skills/replica/scripts/drift.mjs — the box from which a long page of ours starts to drift away from the live one.
 *
 * A picture's room that is a few hundredths of a pixel too high moves nothing at first. After twenty of them all that follows stands one pixel off, and the page
 * fails with a percentage that names no place. Where most of the difference goes away once each strip of the picture may move by a pixel or two
 * (pixel-compare.mjs `nudged`), the exact boxes of both sides say where it begins: those of the live page from its snapshot, ours from the load of its picture.
 * A page that passes may have a gap too many or too few as well: the comparison moves the rest back, so it weighs little. Those places are named (`stepsOff`).
 * It is a hint: the verdict and the percentage stay as they are. Imported by check-once.mjs.
 */
export const HIGH = 12; // px of height at one place that a page which passes is told about
export const STEP = 0.05; // px: below that it is how the browser rounds
const LASTS = 6; const OF = 5; // of so many boxes from there on so many have to stand off to the same side: one alone (a cell that is centred otherwise) moves nothing after it
const GONE = 0.6; // of the percentage: so little is left once the strips may move
const key = (i) => `${i.kind} ${String(i.text || i.file || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60)}`;
const r2 = (v) => Math.round(v * 100) / 100;

/** Runs IN THE PAGE: the items of the inventory (each with its number n in document order) → { n: [y, height, y and height of the outermost box around it that holds no other item] }. */
export function exactInPage(numbers) {
  const all = [...document.querySelectorAll('*')]; const own = new Set(numbers.map((n) => all[n])); const at = (e) => { const b = e.getBoundingClientRect(); return [b.top + scrollY, b.height].map((v) => Math.round(v * 1000) / 1000); };
  const inside = new Map(); for (const e of own) for (let p = e; p; p = p.parentElement) inside.set(p, (inside.get(p) || 0) + 1);
  return Object.fromEntries(numbers.map((n) => { const e = all[n]; let box = e; for (let p = e.parentElement; p && p !== document.body && inside.get(p) === 1; p = p.parentElement) box = p; return [n, [...at(e), ...at(box)]]; }));
}
/** The same of a live snapshot's own table. Pure. */
export function exactOf(items, { cols, rows }) {
  const c = Object.fromEntries(cols.map((k, i) => [k, i])); const own = new Set(items.map((i) => i.n)); const inside = new Map(); for (const n of own) for (let p = n; p >= 0 && rows[p]; p = rows[p][c.parent]) inside.set(p, (inside.get(p) || 0) + 1);
  return items.filter((i) => rows[i.n]).map((i) => { let box = i.n; for (let p = rows[i.n][c.parent]; p >= 0 && rows[p] && rows[p][c.sel] !== 'body' && inside.get(p) === 1; p = rows[p][c.parent]) box = p; return { key: key(i), text: i.text, kind: i.kind, box: [rows[i.n][c.y], rows[i.n][c.h], rows[box][c.y], rows[box][c.h]] }; });
}
/** Ours, for the record of a read: `across` = where it stands from the left and how wide it is; nothing compares that yet. Pure. */
export const exactOurs = (items, boxes) => items.filter((i) => boxes[i.n]).map((i) => ({ key: key(i), text: i.text, kind: i.kind, box: boxes[i.n], ...(Number.isFinite(i.x) && Number.isFinite(i.w) ? { across: [i.x, i.w].map(Math.round) } : {}) }));

/**
 * The first box after which ours stands higher or lower than before, by its height or by the room below it → { y, kind, text, live, ours, room, more } or null.
 * room: not the box itself, the distance from it to the next one. more = how many boxes further down differ in height in the same direction. Pure.
 */
export function firstDrift(live, ours) {
  const count = (l) => l.reduce((m, i) => m.set(i.key, (m.get(i.key) || 0) + 1), new Map()); const [a, b] = [count(live), count(ours)]; const queue = new Map(); for (const i of ours) queue.set(i.key, [...(queue.get(i.key) || []), i]);
  const pairs = live.filter((i) => i.box[1] > 0 && a.get(i.key) === b.get(i.key)).map((i) => ({ l: i, o: queue.get(i.key).shift() })).filter((p) => p.o.box[1] > 0).sort((p, q) => p.l.box[0] - q.l.box[0]);
  const off = (p) => p.o.box[2] - p.l.box[2]; const taller = (p) => p.o.box[3] - p.l.box[3]; const before = 0; // both begin at the top
  // a box that is off by one step of the browser's rounding stands above most drifts and is not what makes them
  const largest = (l, step) => { const by = l.map((p) => Math.abs(taller(p))); return by.reduce((n, v) => n + v, 0) >= Math.abs(step) - STEP / 2 ? l.find((p, i) => by[i] >= Math.max(...by) * 0.6) : null; };
  for (let i = 0; i < pairs.length; i += 1) {
    const here = off(pairs[i]); const next = pairs.slice(i, i + LASTS); if (Math.abs(here - before) < STEP || next.filter((p) => (off(p) - before) * Math.sign(here - before) >= STEP).length < Math.min(OF, next.length)) continue;
    const step = here - before; const above = pairs.slice(0, i).filter((p) => p.l.box[2] + p.l.box[3] <= pairs[i].l.box[2] + 1); const gap = (p) => pairs[i].o.box[2] - p.o.box[2] - pairs[i].l.box[2] + p.l.box[2];
    const cause = above.filter((p) => Math.abs(taller(p) - step) < STEP / 2).pop() || largest(above.filter((p) => taller(p) * Math.sign(step) >= STEP / 5), step); // one that is off by as much, or of several that add up to it the first of the largest
    const p = cause || above.at(-1); if (!p || (!cause && Math.abs(gap(p) - step) >= STEP)) return null; // nothing recorded explains it: nothing is said
    const more = pairs.filter((q) => q !== p && q.l.box[2] > p.l.box[2] && q.l.kind === p.l.kind && Math.abs(taller(q)) >= STEP / 5 && cause).length;
    const base = { y: Math.round(p.l.box[2]), kind: p.l.kind, text: p.l.text || '', next: pairs[i].l.text || '' };
    return cause ? { ...base, live: r2(p.l.box[3]), ours: r2(p.o.box[3]), more } : { ...base, room: true, live: r2(pairs[i].l.box[2] - p.l.box[2]), ours: r2(pairs[i].o.box[2] - p.o.box[2]), more: 0 };
  }
  return null;
}
/** Where the comparison had to move ours by HIGH px or more to find the live page again: [[y on the live page, px ours has too much, or too little (-)]]. Pure. */
export const stepsOff = (px) => (px?.aligned?.used ? (px.aligned.steps || []).filter((s) => Math.abs(s.shift) >= HIGH).map((s) => [s.y, s.shift]) : []);
/** One line for a page, of its widths whose pictures pass (whatever else fails there), or null: with the verdict it has nothing to do. widths = { <w>: { pass, reasons, steps } }. Pure. */
const drawnRight = (r) => r.pass || (!!(r.reasons || []).length && !r.error && !r.reasons.some((x) => /^(pixel|height|Δh|overflow)/.test(x)));
export function heightLine(slug, widths) {
  const l = Object.entries(widths || {}).filter(([, r]) => drawnRight(r) && (r.steps || []).length).map(([w, r]) => `${w}: ${r.steps.slice(0, 3).map(([y, by]) => `${Math.abs(by)} px too ${by > 0 ? 'much' : 'little'} at y ${y}`).join(', ')}${r.steps.length > 3 ? ` and ${r.steps.length - 3} more` : ''}`);
  return l.length ? `${slug}: ${l.join('; ')}` : null;
}
/** Does most of the difference go away once the strips may move by a pixel or two? Pure. */
export const isDrift = (px) => !!px && !px.pass && !!px.nudged && px.pct > 0 && px.nudged.pct <= GONE * px.pct;
/** The line for whoever repairs the page. Pure. */
export function sayDrift(px, d) {
  if (!isDrift(px) || !d) return null; const what = `${d.kind === 'image' ? 'picture' : d.kind} "${d.text.slice(0, 50)}"`;
  return `hint: ${r2(px.pct - px.nudged.pct)} of the ${px.pct} % is text and pictures 1 or 2 px too high or low. It begins at y ${d.y}: ${d.room ? `from the top of the ${what} to the top of "${d.next.slice(0, 50)}" it is ${d.live} px on the live page and ${d.ours} here: take the live distance` : `the box of the ${what} is ${d.live} px high on the live page and ${d.ours} here: take the height of the live box${d.more ? `. ${d.more} more further down differ a little as well: look for the one rule behind them` : ''}`}`;
}
/** The hint for a page of ours, or null. `live.exact()` reads the live record. Whatever is wrong with a record, no check ends here: then nothing is said. */
export function driftHint(px, live, read) { try { return isDrift(px) && read.exact ? sayDrift(px, firstDrift(live.exact(), read.exact)) : null; } catch { return null; } }
