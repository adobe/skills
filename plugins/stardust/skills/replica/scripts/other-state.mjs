/* eslint-disable max-len, no-restricted-syntax */
/**
 * skills/replica/scripts/other-state.mjs — a live page that loads in two states, by chance: a share count that is there on some loads only, and
 * moves what stands below it. Each load is a page visitors get.
 *
 * So a load that differs from the frozen one is kept whole beside it (`states/<n>`: picture, record, snapshot; KEPT at most), and ours may be right
 * against either, whole and by the same limits: never parts of one and parts of the other, no mask, no other limit. The one ours is right
 * against changes places with the reference (`swap`), whose baseline.json then names what differs between the two (`other`), for a person to see.
 * One thing holds for all loads: what turns by itself in one of them (timers.turns). A second look does not always try it, and a copy that stands still
 * would be right against the load that shows its slide. Where two loads show another one of several designs in one place, that is named too.
 * Imported by check-once.mjs, which decides when; what is judged here is only judged once more there, with the texts of that load.
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { hasPicture, picture } from './live-pictures.mjs';
import { stacksOf } from './page-file.mjs';

export const KEPT = 2; export const FILES = ['baseline.png', 'baseline.json', 'live-snapshot.json'];
const json = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const home = (dir) => join(dir, 'states');

/** The loads kept beside a reference. → [dir] */
export const statesOf = (dir) => (existsSync(home(dir)) ? readdirSync(home(dir)).filter((n) => /^\d+$/.test(n)).sort().map((n) => join(home(dir), n)).filter((d) => FILES.every((f) => hasPicture(join(d, f)))) : []);

/** Rows that lie together as one. bands = [{ y, h, pct }] or [{ y0, y1, pct }] → [[from, to]]. Pure. */
export function rowsThatDiffer(bands, gap = 40) {
  return (bands || []).filter((b) => b.pct > 0).map((b) => [b.y0 ?? b.y, b.y1 ?? b.y + b.h]).sort((a, b) => a[0] - b[0]).reduce((l, r) => { const p = l[l.length - 1]; if (p && r[0] - p[1] <= gap) p[1] = Math.max(p[1], r[1]); else l.push([...r]); return l; }, []);
}
const texts = (dir) => new Set((json(join(dir, 'live-snapshot.json'))?.probes?.contentPresence?.inv?.items || []).filter((x) => x.state === 'visible' && x.text).map((x) => x.text.replace(/\s+/g, ' ').trim()));
/** Why the load in `from` is less than the page in `dir`, or null: it did not come up properly. */
export function poorer(dir, from) {
  const [was, is] = [texts(dir), texts(from)]; const [a, b] = [dir, from].map((d) => json(join(d, 'baseline.json')) || {}); const lost = [...was].filter((t) => !is.has(t)).length;
  return (b.height || 0) < 0.8 * a.height ? `is ${b.height || 0} px high and not ${a.height}` : lost > 5 && lost > 0.2 * was.size ? `lacks ${lost} of ${was.size} texts` : null;
}
/** Is the load in `from` as whole as the page in `dir`: nothing missing at large, still, and with its fonts? */
export function asWhole(dir, from) {
  const [a, b] = [dir, from].map((d) => json(join(d, 'baseline.json')) || {}); return !poorer(dir, from) && b.stable !== false && ['fontsFailed', 'deadFaces'].every((k) => (b[k] || []).length <= (a[k] || []).length);
}
/** The places in which one of several designs is seen, and another one in the other load. → [{ at, y, n }] */
function designs(a, b) {
  const [p, q] = [a, b].map((d) => { const els = (json(join(d, 'live-snapshot.json'))?.elements?.rows || []).map(([, parent, , sel, x, y, w, h, flags], i) => ({ i, parent, sel, box: [x, y, w, h], flags })); return stacksOf({ els }).map(({ on, off }) => ({ at: els[on.parent]?.sel || on.sel, y: Math.round(on.box[1]), n: off.length + 1, nth: off.filter((e) => e.i < on.i).length })); });
  return p.filter((x) => q.some((o) => o.at === x.at && o.n === x.n && o.nth !== x.nth && Math.abs(o.y - x.y) < 200)).map(({ at, y, n }) => ({ at, y, n })).slice(0, 3);
}
/** What turns in one of the loads turns in all of them. */
function sameTurns(dir) {
  const files = [dir, ...statesOf(dir)].map((d) => join(d, 'baseline.json')); const all = new Map(files.flatMap((f) => json(f)?.timers?.turns || []).reverse().map((t) => [`${t.every} ${t.at}`, t]));
  for (const f of files) { const b = json(f); if (b && (b.timers?.turns || []).length < all.size) writeFileSync(f, `${JSON.stringify({ ...b, timers: { ...b.timers, turns: [...all.values()] } }, null, 2)}\n`); }
}
/** What is different between two loads. compare = reference.mjs's. → { rows, words: [only in a], gone: [only in b], height } or null when nothing is. */
export function between(a, b, compare, out) {
  const c = compare(picture(join(a, 'baseline.png')), picture(join(b, 'baseline.png')), { band: 20, out }); const [x, y] = [texts(a), texts(b)]; const only = (p, q) => [...p].filter((t) => !q.has(t)).slice(0, 5);
  const d = { rows: rowsThatDiffer(c.bands).slice(0, 8), words: only(x, y), gone: only(y, x), height: c.heightDelta || 0 };
  return c.pct > 0 || d.rows.length || d.words.length || d.gone.length || d.height ? d : null;
}
/** Keeps the load in `from` when it differs from the reference and from those kept already. → what differs, or null. */
export function keep(dir, from, compare) {
  if (!FILES.every((f) => existsSync(join(from, f)))) return null; const out = join(from, 'state-diff.png'); const kept = statesOf(dir);
  try {
    const d = between(from, dir, compare, out); if (!d) return null; if (kept.length >= KEPT || kept.some((k) => !between(from, k, compare, out))) return d;
    const to = join(home(dir), String(kept.length + 1)); mkdirSync(to, { recursive: true }); for (const f of FILES) copyFileSync(join(from, f), join(to, f)); sameTurns(dir); return d;
  } finally { rmSync(out, { force: true }); }
}
/** The kept load becomes the reference and the reference is kept in its place; nothing of the two is mixed. */
export function swap(dir, state, compare) {
  const out = join(state, 'state-diff.png'); const d = between(state, dir, compare, out); rmSync(out, { force: true }); const was = json(join(dir, 'baseline.json'));
  for (const f of FILES) { renameSync(join(dir, f), join(dir, `${f}.other`)); renameSync(join(state, f), join(dir, f)); renameSync(join(dir, `${f}.other`), join(state, f)); }
  const base = json(join(dir, 'baseline.json')); const other = { at: base.capturedAt, capturedAt: was && was.capturedAt, ...d, designs: designs(dir, state) }; writeFileSync(join(dir, 'baseline.json'), `${JSON.stringify({ ...base, other }, null, 2)}\n`); sameTurns(dir); return other;
}
export const forget = (dir) => rmSync(home(dir), { recursive: true, force: true });
/** For people: against which state a page is right, and how the two differ. other = baseline.json `other`. Pure. */
export function stateText(other) {
  if (!other) return null; const say = (l) => l.map((t) => `"${t.slice(0, 40)}"`).join(', ');
  const parts = [other.words?.length ? `there ${say(other.words)}` : '', other.gone?.length ? `not there ${say(other.gone)}` : '', other.height ? `${Math.abs(other.height)} px ${other.height > 0 ? 'higher' : 'lower'}` : '', other.rows?.length ? `different rows ${other.rows.map((r) => r.join('-')).join(', ')}` : ''].filter(Boolean);
  const when = (t) => String(t).slice(0, 16).replace('T', ' '); return `compared with a second state of the live page, which loads in two by chance: ${parts.join('; ') || 'a few pixels'}${other.at ? ` (the load of ${when(other.at)} UTC, not the one of ${when(other.capturedAt)})` : ''}`;
}
/** For the builder: two loads show different designs in one place, and nothing says what changes them. → { unsure } or {}. Pure. */
export const changingText = (other) => { const x = other?.designs?.[0]; return x ? { unsure: `${x.at} at y ${x.y} shows another of its ${x.n} designs in the other load of the live page: it changes by itself or at every visit. Look which, and whether ours does` } : {}; };
