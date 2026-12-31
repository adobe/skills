#!/usr/bin/env node
/* eslint-disable import/no-extraneous-dependencies, import/extensions, no-await-in-loop, no-restricted-syntax, brace-style, object-curly-newline, max-len, no-console, no-continue, no-nested-ternary, no-plusplus, no-bitwise */
/**
 * skills/diff/scripts/live-snapshot.mjs — the LIVE SIDE of a replica gate round, read from one frozen page load.
 *
 * Why: the gate's pixel reference is frozen once per page × width (reference.mjs), but the element probes
 * (content-diff, visual-diff, content-presence, unit-geometry, chrome-parity) each loaded the live page again on
 * every --full round. On a large site the origin degrades under that load (slow web fonts, missing lazy assets,
 * HTTP/2 resets, 403), live jobs have to run one at a time, and each probe measured ANOTHER load than the frozen
 * pixels: one load in the brand fonts and the next in fallback fonts; a header measured 82 px in one and 155 px in
 * the next. The freeze now also writes live-snapshot.json from the load that becomes baseline.png
 * (live-snapshot-capture.mjs, run by stitch-shot.mjs --snapshot), and every probe given `--live-snapshot <file>`
 * reads its live side from it: no navigation.
 *
 * The snapshot (schema 2, JSON, beside baseline.png):
 *   url, finalUrl, width, vh, capturedAt, status, tier, compat, flags { consent, dismiss, noDismiss, locale,
 *   holdTimers, main[] }, contentHash (sha256 of the settled body text), sourceHash (sha256 of the served HTML's text —
 *   what `drift` compares), page { pageW, docH },
 *   dom        the settled DOM, light tree, as nested arrays [tag, attrs | null, n, ...children] (text as strings;
 *              script / style contents, event handlers and data-sd-* marks dropped; n = the element's row, -1 none) —
 *              `html` prints it as HTML
 *   elements   { cols, rows }: one row per element of the body, shadow trees included, in the probes' walk order:
 *              end (last descendant row), parent, scope (shadow host row, -1 = document), sel, x, y, w, h (page
 *              rect, unrounded), flags (1 rendered, 2 visually hidden (sr-only), 4 inside a collapsed clipper,
 *              8 clipped past 50 %, 16 boxed)
 *   nodes      { <row>: { role, own, vt, ia, aria, alt, fs, lh, fw, ff, color, bg, tt, ta, position, of, nat, boxed } }
 *              for every rendered text, heading, link, button, image, input or boxed element
 *   hands      [{ href, box: [x, w, h] }] pictures in no link over which the page shows the hand, in a card with one address (absent: none, or a
 *              snapshot from before)
 *   landmarks  [{ n, banner }] header / footer landmarks (content-presence's chrome rule)
 *   probes     each probe's own live-side measurement of that load, by the settings that shape it:
 *              contentDiff [{ key { profile, main, chrome }, roots }], visualDiff [{ key { main }, metrics }],
 *              chromeParity [{ key { probe, regions }, data }], contentPresence { inv, clip, textBoxes }
 *   spec       what the freeze was asked to cover (a re-freeze keeps the union, so gate.sh and gate-all.mjs never
 *              take turns re-freezing one reference)
 * content-presence and unit-geometry re-scope offline (another --main, --variable or unit selector): the selector is
 * resolved on the snapshot's DOM, rebuilt in a local page with JavaScript off and every request aborted.
 *
 * Usage:
 *   node skills/diff/scripts/live-snapshot.mjs check <file> [--baseline <baseline.json>] [--url <u>] [--width <px>]
 *        [--max-age <hours>] [--main <sel>] [--profile <p>] [--chrome-region <name=sel[|buildSel]>]…
 *        [--consent <sel>] [--dismiss <sel,…>] [--no-dismiss] [--locale <tag>] [--hold-timers] [--hold-min <ms>]
 *        fresh or stale, one line: `fresh — …` (exit 0) | `stale: <why>` | `missing: <why>` (exit 2). Stale when
 *        the file is unreadable or of another schema, of another URL or width, not the --baseline's load (its
 *        `snapshot` stamp), older than --max-age hours, recorded under other given capture settings (only the
 *        settings given are compared, as reference.mjs settings does), or not covering the --main / --profile /
 *        --chrome-region the round's probes ask for.
 *   node skills/diff/scripts/live-snapshot.mjs info <file> [--json]   one summary line (--json: the record without dom)
 *   node skills/diff/scripts/live-snapshot.mjs html <file>            the frozen DOM as HTML on stdout
 *   node skills/diff/scripts/live-snapshot.mjs drift <file> [--url <u>] [--locale <tag>] [--headed]
 *        the one LIVE check: one navigation (domcontentloaded, through browser.mjs), the served HTML's text hashed
 *        and compared with the snapshot's sourceHash. `drift: same …` exit 0, `drift: CHANGED …` exit 2, 3 bot
 *        challenge, 1 error or no sourceHash recorded.
 * Writes: nothing (every command reads; drift loads the live page once).
 * Exit codes: 0 fresh / same / printed, 1 error, 2 stale / missing / drifted, 3 bot challenge (drift), 125 usage.
 *
 * Library: readSnapshot, staleness, overlayChanged, contentDiffSide, visualDiffSide, chromeParitySide, presenceSide,
 * unitSide, resolveSelectors, treeHtml, specFor, mergeSpec, specMissing, chromeRegionKeys, htmlText, sourceHashOf.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const SNAPSHOT_FILE = 'live-snapshot.json';
export const SNAPSHOT_SCHEMA = 2; // 2: what stands in the closed answer of a <details> is not visible
export const SNAPSHOT_WRITER = 'skills/diff/scripts/live-snapshot-capture.mjs';
export const COLS = ['end', 'parent', 'scope', 'sel', 'x', 'y', 'w', 'h', 'flags'];
export const F = Object.freeze({ RENDERED: 1, SR_ONLY: 2, CLIP_SKIP: 4, CLIP_HIDDEN: 8, BOXED: 16 });
export const DEFAULT_PROFILE = 'generic';
export const DEFAULT_LOCALE = 'en-US';
export const HOLD_MIN_DEFAULT = 2000;

export class SnapshotError extends Error { constructor(msg) { super(msg); this.name = 'SnapshotError'; } }

export const HELP = `live-snapshot — the live side of a replica gate round, read from the frozen reference's load

Usage: node live-snapshot.mjs check <file> [--baseline <baseline.json>] [--url <u>] [--width <px>] [--max-age <hours>]
         [--main <sel>] [--profile <p>] [--chrome-region <name=sel[|buildSel]>]… [--consent <sel>] [--dismiss <sel,…>]
         [--no-dismiss] [--locale <tag>] [--hold-timers] [--hold-min <ms>]
           "fresh — …" (exit 0) | "stale: <why>" | "missing: <why>" (exit 2). Stale: unreadable / other schema, another
           URL or width, not the --baseline's load (its snapshot stamp), older than --max-age hours, other given
           capture settings, or not covering the --main / --profile / --chrome-region asked for
       node live-snapshot.mjs info <file> [--json]     one summary line (--json: the record without its DOM)
       node live-snapshot.mjs html <file>              the frozen DOM as HTML
       node live-snapshot.mjs drift <file> [--url <u>] [--locale <tag>] [--headed]
           ONE live navigation (domcontentloaded): the served HTML's text against the snapshot's sourceHash —
           "drift: same" exit 0, "drift: CHANGED" exit 2, 3 bot challenge, 1 error / no sourceHash
The snapshot is written by the freeze (reference.mjs → stitch-shot.mjs --snapshot, live-snapshot-capture.mjs) beside
baseline.png, from the same settled load; probes read it with --live-snapshot <file> (content-diff, visual-diff,
content-presence, unit-geometry, chrome-parity) and do not navigate the live URL.
Writes: nothing.
Exit codes: 0 fresh / same / printed, 1 error, 2 stale / missing / drifted, 3 bot challenge, 125 usage.`;

// ---- pure: hashes, URLs, text ------------------------------------------------------------------------------------
export const sha256 = (s) => `sha256:${createHash('sha256').update(String(s)).digest('hex')}`;
export const collapse = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
/** The served HTML as text: comments, script / style / noscript / template blocks and tags dropped, whitespace collapsed. */
export function htmlText(html) {
  return collapse(String(html ?? '')
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<[^>]+>/g, ' '));
}
export const sourceHashOf = (html) => (html === null || html === undefined ? null : sha256(htmlText(html)));
/** Two URLs name the same page: scheme, host (case-insensitive), path without trailing slashes, query; the fragment ignored. */
export function sameUrl(a, b) {
  try {
    const k = (u) => { const x = new URL(u); return `${x.protocol}//${x.host.toLowerCase()}${x.pathname.replace(/\/+$/, '') || '/'}${x.search}`; };
    return k(a) === k(b);
  } catch { return String(a) === String(b); }
}

// ---- pure: the spec (what a freeze covers) -------------------------------------------------------------------------
const text = (v) => (Array.isArray(v) ? v.join(',') : String(v ?? '')).trim() || null;
/** chrome-parity's region list for a set of --region specs, in its own order: header (landmark unless given), the given
 * regions, footer (landmark unless given) — the strings its cache key and the snapshot key use (`name=<liveSel>`). */
export function chromeRegionKeys(specs = [], { noDefaults = false } = {}) {
  const given = (specs || []).map((s) => {
    const m = String(s).match(/^([\w-]+)=([^|]+)(?:\|(.+))?$/);
    if (!m) throw new SnapshotError(`bad chrome region "${s}" — expected name=<liveSel>[|<buildSel>]`);
    return { name: m[1], live: m[2].trim() };
  });
  if (noDefaults) return given.map((r) => `${r.name}=${r.live}`);
  const have = new Set(given.map((r) => r.name));
  const defaults = ['header', 'footer'].filter((n) => !have.has(n)).map((name) => ({ name, live: '@landmark' }));
  return [...defaults.filter((d) => d.name === 'header'), ...given, ...defaults.filter((d) => d.name === 'footer')].map((r) => `${r.name}=${r.live}`);
}
const cdKey = (e) => JSON.stringify([e.profile || DEFAULT_PROFILE, e.main || 'main', e.chrome !== false]);
const vdKey = (e) => JSON.stringify([e.main || 'main']);
const cpKey = (e) => JSON.stringify(e.regions || []);
function normSpec(spec = {}) {
  const uniq = (list, key) => { const m = new Map(); for (const e of list || []) m.set(key(e), e); return [...m.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, e]) => e); };
  return {
    contentDiff: uniq((spec.contentDiff || []).map((e) => ({ profile: e.profile || DEFAULT_PROFILE, main: e.main || 'main', chrome: e.chrome !== false })), cdKey),
    visualDiff: uniq((spec.visualDiff || []).map((e) => ({ main: e.main || 'main' })), vdKey),
    chromeParity: uniq((spec.chromeParity || []).map((e) => ({ regions: [...(e.regions || [])] })), cpKey),
  };
}
/** The spec a gate round asks for: content-diff and visual-diff at --main, chrome-parity's regions. */
export function specFor({ main = 'main', profile = DEFAULT_PROFILE, chromeRegions = [] } = {}) {
  return normSpec({ contentDiff: [{ profile, main, chrome: true }], visualDiff: [{ main }], chromeParity: [{ regions: chromeRegionKeys(chromeRegions) }] });
}
export const mergeSpec = (a = {}, b = {}) => normSpec({ contentDiff: [...(a.contentDiff || []), ...(b.contentDiff || [])], visualDiff: [...(a.visualDiff || []), ...(b.visualDiff || [])], chromeParity: [...(a.chromeParity || []), ...(b.chromeParity || [])] });
/** What `need` asks for and `have` does not cover → one phrase each ([] = covered). */
export function specMissing(have = {}, need = {}) {
  const h = normSpec(have); const n = normSpec(need); const out = [];
  const hasCd = new Set(h.contentDiff.map(cdKey)); const hasVd = new Set(h.visualDiff.map(vdKey)); const hasCp = new Set(h.chromeParity.map(cpKey));
  for (const e of n.contentDiff) if (!hasCd.has(cdKey(e))) out.push(`content-diff --main ${e.main} (${e.profile}${e.chrome ? '' : ', --no-chrome'})`);
  for (const e of n.visualDiff) if (!hasVd.has(vdKey(e))) out.push(`visual-diff --main ${e.main}`);
  for (const e of n.chromeParity) if (!hasCp.has(cpKey(e))) out.push(`chrome-parity regions ${e.regions.join(' ')}`);
  return out;
}

// ---- pure: capture settings --------------------------------------------------------------------------------------
const holdOf = (v) => { const n = Number(v === true ? HOLD_MIN_DEFAULT : v); return Number.isFinite(n) && n > 0 ? n : null; };
/** A freeze's capture settings, normalised as reference.mjs normalises them (no locale = en-US, --no-dismiss drops the selectors). */
export function flagsOf(f = {}) {
  const noDismiss = f.noDismiss === true;
  return { consent: noDismiss ? null : text(f.consent), dismiss: noDismiss ? null : text(f.dismiss), noDismiss, locale: text(f.locale) || DEFAULT_LOCALE, holdTimers: holdOf(f.holdTimers) };
}
/** The settings a call GIVES that differ from the recorded ones → names ([] = same). An omitted setting is not compared. */
export function flagsChanged(recorded = {}, given = {}) {
  const a = flagsOf(recorded); const b = flagsOf(given);
  const gave = { consent: b.consent !== null, dismiss: b.dismiss !== null, noDismiss: b.noDismiss, locale: text(given.locale) !== null, holdTimers: b.holdTimers !== null };
  return Object.keys(a).filter((k) => gave[k] && a[k] !== b[k]);
}
/** A probe's own overlay / locale arguments against the snapshot's → the names that differ ([] = the snapshot is the
 * page this call would have measured). dismissed: the call dismisses overlays; extras: its site selectors (consent and
 * dismiss together, as the diff probes take them); locale: null = not given. */
export function overlayChanged(flags = {}, { dismissed = true, extras = null, locale = null } = {}) {
  const f = flagsOf(flags); const out = [];
  if (dismissed !== !f.noDismiss) out.push(dismissed ? 'dismiss (the snapshot was frozen with --no-dismiss)' : 'no-dismiss (the snapshot was frozen dismissing overlays)');
  else if (dismissed && extras !== null) {
    const split = (v) => (v || []).flatMap((x) => String(x || '').split(',')).map((x) => x.trim()).filter(Boolean).sort().join(',');
    if (split(extras) !== split([f.consent, f.dismiss])) out.push(`overlay selectors (${split(extras) || 'none'} vs the snapshot's ${split([f.consent, f.dismiss]) || 'none'})`);
  }
  if (text(locale) && text(locale) !== f.locale) out.push(`locale (${locale} vs the snapshot's ${f.locale})`);
  return out;
}

// ---- reading ------------------------------------------------------------------------------------------------------
export function readSnapshot(file) {
  if (!file || !existsSync(file)) throw new SnapshotError(`no snapshot at ${file}`);
  let s;
  try { s = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new SnapshotError(`${file} is not readable JSON (${e.message})`); }
  if (!s || typeof s !== 'object' || s.schema !== SNAPSHOT_SCHEMA) throw new SnapshotError(`${file} is schema ${s && s.schema}, this probe reads ${SNAPSHOT_SCHEMA} — freeze the reference again`);
  if (!s.elements || !Array.isArray(s.elements.rows) || !s.probes || !s.dom) throw new SnapshotError(`${file} has no elements / probes / dom — freeze the reference again`);
  return s;
}

/**
 * Why the snapshot cannot stand in for the live side of this round, or null (fresh). `baseline` = the frozen
 * reference's baseline.json (its `snapshot` stamp names the load it came from); `need` = specFor(...) of the round;
 * `given` = the round's capture settings; maxAgeHours 0 / null = no age limit.
 */
export function staleness(snap, { url = null, width = null, baseline = null, maxAgeHours = null, now = Date.now(), need = null, given = null } = {}) {
  if (!snap) return 'missing';
  if (snap.schema !== SNAPSHOT_SCHEMA) return `schema ${snap.schema}, this version reads ${SNAPSHOT_SCHEMA}`;
  if (url && !sameUrl(snap.url, url)) return `frozen from ${snap.url}, not ${url}`;
  if (width && Number(snap.width) !== Number(width)) return `frozen at ${snap.width}px, not ${width}px`;
  if (baseline) {
    const st = baseline.snapshot;
    if (!st || typeof st !== 'object') return 'the frozen reference records no snapshot (frozen before snapshots, or with --no-snapshot)';
    if (st.contentHash !== snap.contentHash || st.capturedAt !== snap.capturedAt) return `not the frozen reference's load (baseline.json names ${st.capturedAt}, the snapshot is ${snap.capturedAt})`;
  }
  const age = (now - Date.parse(snap.capturedAt)) / 3600000;
  if (Number(maxAgeHours) > 0 && !(age <= Number(maxAgeHours))) return `${Number.isFinite(age) ? `${age.toFixed(1)} h` : 'of unknown age'} old (limit ${maxAgeHours} h)`;
  if (given) { const ch = flagsChanged(snap.flags || {}, given); if (ch.length) return `capture settings changed (${ch.join(', ')})`; }
  if (need) { const miss = specMissing(snap.spec || {}, need); if (miss.length) return `does not cover ${miss.join('; ')}`; }
  return null;
}

const notCovered = (what, snap, hint) => new SnapshotError(`the live snapshot (${snap.url} @ ${snap.width}px, frozen ${snap.capturedAt}) does not cover ${what} — ${hint || 'freeze the reference again with it (gate.sh does when a round asks), or drop --live-snapshot'}`);
const clone = (v) => (v === undefined ? v : JSON.parse(JSON.stringify(v)));

/** content-diff's live side: { roots } — inventories by `P:<sel>` (the primary root, with its fallback) / `R:<sel>`. */
export function contentDiffSide(snap, { profile = DEFAULT_PROFILE, main = 'main', chrome = true } = {}) {
  const k = cdKey({ profile, main, chrome });
  const e = (snap.probes.contentDiff || []).find((x) => cdKey(x.key) === k);
  if (!e) throw notCovered(`content-diff --main ${main} (profile ${profile}${chrome ? '' : ', --no-chrome'})`, snap);
  return clone(e.roots);
}
/** visual-diff's live-side metrics (its analyse()) for --main. */
export function visualDiffSide(snap, { main = null } = {}) {
  const k = vdKey({ main: main || 'main' });
  const e = (snap.probes.visualDiff || []).find((x) => vdKey(x.key) === k);
  if (!e) throw notCovered(`visual-diff --main ${main || 'main'}`, snap);
  return clone(e.metrics);
}
/** chrome-parity's live-side data for its region list (chromeRegionKeys order) and probe version. */
export function chromeParitySide(snap, { regions, probe }) {
  const e = (snap.probes.chromeParity || []).find((x) => cpKey(x.key) === cpKey({ regions }) && x.key.probe === probe);
  if (!e) throw notCovered(`chrome-parity regions ${regions.join(' ')} (probe version ${probe})`, snap);
  return clone(e.data);
}

// ---- the element table ---------------------------------------------------------------------------------------------
const rowOf = (snap, n) => (Number.isInteger(n) && n >= 0 ? snap.elements.rows[n] || null : null);
const rectOf = (r) => ({ l: r[4], t: r[5], w: r[6], h: r[7], r: r[4] + r[6], b: r[5] + r[7] });
/** Node.contains over the table: b is a, or a descendant of a in the same tree (never across a shadow boundary). */
export function contains(snap, a, b) {
  if (a === b) return Number.isInteger(a) && a >= 0;
  const ra = rowOf(snap, a); const rb = rowOf(snap, b);
  return Boolean(ra && rb && b > a && b <= ra[0] && rb[2] === ra[2]);
}
const tagOf = (sel) => String(sel || '').split(/[#.]/)[0];

/** content-presence's origin side, as inventorySide returns it. rootSel / variableSels re-scope the frozen inventory
 * (computed for the whole body, root = <main>) — `resolved` maps each selector to its rows (resolveSelectors). */
export function presenceSide(snap, { rootSel = null, variableSels = [], minCut = 2, countWords = null, moreWords = null } = {}, resolved = new Map()) {
  const p = snap.probes.contentPresence;
  if (!p) throw notCovered('content-presence', snap);
  const k = p.key || {};
  if ((k.minCut ?? 2) !== minCut || (k.countWords || null) !== (countWords || null) || (k.moreWords || null) !== (moreWords || null)) throw notCovered(`content-presence --min-cut ${minCut}${countWords ? ` --count-words ${countWords}` : ''}${moreWords ? ` --more-words ${moreWords}` : ''}`, snap, 'the snapshot holds the defaults (--min-cut 2, the English word lists); drop --live-snapshot for other settings');
  const base = { url: snap.url, at: snap.capturedAt, status: snap.status ?? null, settlePasses: null, clip: clone(p.clip), textBoxes: clone(p.textBoxes) };
  if (!rootSel && !(variableSels || []).length) return { ...base, ...clone(p.inv) };
  const rows = (sel) => { const r = resolved.get(sel); return Array.isArray(r) ? r : []; };
  const inv = clone(p.inv);
  // the root: the first match of --main (none: no root), else the first <main> — as presenceInventoryInPage picks it
  const rootN = rootSel ? (rows(rootSel)[0] ?? null) : (p.mainN ?? null);
  const chromeEls = (snap.landmarks || []).filter((c) => rootN === null || !contains(snap, rootN, c.n));
  const rectsOf = (banner) => chromeEls.filter((c) => c.banner === banner).map((c) => rowOf(snap, c.n)).filter(Boolean).map(rectOf).filter((r) => r.h > 0);
  const banner = rectsOf(true); const info = rectsOf(false);
  const chromeTop = banner.length ? Math.max(...banner.map((r) => r.b)) : 0;
  const chromeBottom = info.length ? Math.min(...info.map((r) => r.t)) : Infinity;
  const variableNs = (variableSels || []).flatMap((s) => rows(s)).filter((n) => Number.isInteger(n) && n >= 0);
  for (const it of inv.items) {
    const row = rowOf(snap, it.n);
    if (!row) throw new SnapshotError(`content-presence item without a table row (${it.kind} "${it.text || ''}") — freeze the reference again`);
    const r = rectOf(row);
    it.variable = variableNs.some((v) => contains(snap, v, it.n));
    it.inRoot = rootN === null ? null : contains(snap, rootN, it.n);
    it.inChrome = chromeEls.some((c) => contains(snap, c.n, it.n)) || r.b <= chromeTop || r.t >= chromeBottom;
  }
  inv.root = rootN === null ? null : (rowOf(snap, rootN) || [])[3] || null;
  return { ...base, ...inv };
}

/** unit-geometry's unitInventoryInPage over the table: `matches` = the rows of every element `sel` matches, in document
 * order (null for an element outside the table). Same filters, order, keys and rounding as the in-page function. */
export function unitSide(snap, sel, n = 1, matches = null) {
  if (matches === null) return { sel, error: 'bad selector', matches: 0, units: [] };
  const pageW = snap.page.pageW;
  const onPage = (i) => {
    const row = rowOf(snap, i); if (!row) return false;
    if (!(row[8] & F.RENDERED) || (row[8] & F.SR_ONLY)) return false;
    const r = rectOf(row); return r.w > 0 && r.h > 0 && r.r > 0 && r.l < pageW;
  };
  const visibleAll = matches.filter(onPage);
  const pathOf = (i) => {
    const parts = [];
    for (let a = i, d = 0; a !== null && a >= 0 && d < 3; d += 1) { const row = rowOf(snap, a); if (!row || tagOf(row[3]) === 'body') break; parts.unshift(row[3]); a = row[1]; }
    return parts.join(' > ');
  };
  const units = visibleAll.slice(0, n).map((u, index) => {
    const ur = rectOf(rowOf(snap, u)); const end = rowOf(snap, u)[0];
    const elements = []; const seenText = new Set();
    for (let j = u + 1; j <= end; j += 1) {
      const row = rowOf(snap, j);
      if (!(row[8] & F.RENDERED) || (row[8] & F.SR_ONLY)) continue;
      if (row[6] <= 0 || row[7] <= 0) continue;
      const d = snap.nodes[j];
      if (!d) continue; // no role, no own text, no box: unitInventoryInPage skips it too
      const boxed = Boolean(row[8] & F.BOXED);
      let { role } = d;
      if (!role) { if (d.own) role = 'text'; else if (boxed) role = 'box'; else continue; }
      const txt = role === 'link' || role === 'button' || role === 'heading' ? (d.vt || '') : role === 'image' ? (d.ia || '') : (d.own || '');
      if (role === 'text' && seenText.has(txt) && !boxed) continue;
      if (txt) seenText.add(txt);
      if (row[8] & F.CLIP_SKIP) continue;
      const r = rectOf(row);
      elements.push({
        role, tag: tagOf(row[3]), sel: row[3], text: txt, boxed,
        x: Math.round(r.l - ur.l), y: Math.round(r.t - ur.t), w: Math.round(r.w), h: Math.round(r.h), absY: Math.round(r.t), hidden: Boolean(row[8] & F.CLIP_HIDDEN),
        fs: d.fs, lh: d.lh, fw: d.fw, color: d.color, bg: d.bg ?? null, position: d.position,
      });
    }
    return { index, path: pathOf(u), rect: { x: Math.round(ur.l), y: Math.round(ur.t), w: Math.round(ur.w), h: Math.round(ur.h) }, elements };
  });
  return { sel, matches: matches.length, visibleMatches: visibleAll.length, units };
}

// ---- the frozen DOM --------------------------------------------------------------------------------------------------
const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
/** The frozen DOM (nested arrays) as HTML, data-sd-n on every element with a row. */
export function treeHtml(tree) {
  const out = [];
  const walk = (node) => {
    if (typeof node === 'string') { out.push(esc(node)); return; }
    const [tag, attrs, n, ...kids] = node;
    const a = Object.entries(attrs || {}).map(([k, v]) => ` ${k}="${esc(v)}"`).join('') + (n >= 0 ? ` data-sd-n="${n}"` : '');
    out.push(`<${tag}${a}>`);
    if (VOID.has(tag)) return;
    kids.forEach(walk);
    out.push(`</${tag}>`);
  };
  walk(tree);
  return out.join('');
}

// In the static page (one argument, no closure): rebuild the frozen DOM with DOM calls — never the HTML parser, which
// would restructure what a script built (a <div> in a <p>, an <a> in an <a>) — then answer each selector with the rows
// it matches, in document order (null for an element without a row), or { error } for a selector the browser rejects.
/* eslint-disable no-undef */
export function rebuildAndMatch([tree, sels]) {
  const SVG = 'http://www.w3.org/2000/svg';
  const build = (node, svg) => {
    if (typeof node === 'string') return document.createTextNode(node);
    const [tag, attrs, n, ...kids] = node;
    const inSvg = svg || tag === 'svg';
    const el = inSvg && tag !== 'foreignObject' ? document.createElementNS(SVG, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { try { el.setAttribute(k, v); } catch { /* a name the DOM refuses (@click, :class) */ } }
    if (n >= 0) el.setAttribute('data-sd-n', String(n));
    const holder = tag === 'template' ? el.content : el;
    for (const k of kids) holder.appendChild(build(k, inSvg && tag !== 'foreignObject'));
    return el;
  };
  const root = build(tree, false);
  if (root.tagName === 'HTML') document.replaceChild(root, document.documentElement);
  else { document.body.innerHTML = ''; document.body.appendChild(root); }
  return sels.map((s) => {
    try { return [...document.querySelectorAll(s)].map((el) => (el.hasAttribute('data-sd-n') ? Number(el.getAttribute('data-sd-n')) : null)); }
    catch (e) { return { error: String(e && e.message ? e.message : e).split('\n')[0] }; }
  });
}
/* eslint-enable no-undef */

// browser.mjs (live-session.mjs beside it): the plugin tree (skills/diff/scripts ↔ skills/stardust/scripts) or the
// project copy (scripts/diff ↔ scripts/stardust). Loaded only when a browser is needed (resolve, drift).
async function frontDoor() {
  const url = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
  if (!url) throw new Error('live-snapshot: browser.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
  return import(url.href);
}

/**
 * Resolve selectors on the frozen DOM → Map(sel → rows[] | null for a selector the browser rejects). A local page in
 * its own context: JavaScript off, every request aborted, nothing navigated — the live site is never asked.
 */
export async function resolveSelectors(browser, snap, sels) {
  const list = [...new Set((sels || []).filter(Boolean))];
  const out = new Map();
  if (!list.length) return out;
  const { newContext } = await frontDoor();
  const ctx = await newContext(browser, { javaScriptEnabled: false, viewport: { width: Number(snap.width) || 1440, height: 900 } });
  try {
    await ctx.route('**/*', (route) => route.abort());
    const page = await ctx.newPage();
    await page.setContent(snap.compat === 'BackCompat' ? '<html><head></head><body></body></html>' : '<!doctype html><html><head></head><body></body></html>');
    const res = await page.evaluate(rebuildAndMatch, [snap.dom, list]);
    list.forEach((s, i) => out.set(s, Array.isArray(res[i]) ? res[i] : null));
  } finally { await ctx.close(); }
  return out;
}

// ---- CLI -------------------------------------------------------------------------------------------------------------
export class UsageError extends Error {}
export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (!['check', 'info', 'html', 'drift'].includes(cmd)) throw new UsageError(`unknown command ${cmd ?? '(none)'} — check | info | html | drift`);
  const o = { cmd, file: null, baseline: null, url: null, width: null, maxAge: null, main: null, profile: null, chromeRegions: [], consent: null, dismiss: null, noDismiss: false, locale: null, holdTimers: null, json: false, headed: false };
  const VAL = { '--baseline': 'baseline', '--url': 'url', '--width': 'width', '--max-age': 'maxAge', '--main': 'main', '--profile': 'profile', '--consent': 'consent', '--dismiss': 'dismiss', '--locale': 'locale', '--hold-min': 'holdTimers' };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a === '--json') o.json = true;
    else if (a === '--headed') o.headed = true;
    else if (a === '--no-dismiss') o.noDismiss = true;
    else if (a === '--hold-timers') o.holdTimers = o.holdTimers ?? HOLD_MIN_DEFAULT;
    else if (a === '--chrome-region') { const v = rest[i += 1]; if (!v) throw new UsageError('--chrome-region needs name=<sel>[|<buildSel>]'); o.chromeRegions.push(v); }
    else if (VAL[a]) { const v = rest[i += 1]; if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`); o[VAL[a]] = v; }
    else if (a.startsWith('--')) throw new UsageError(`unknown flag ${a}`);
    else if (!o.file) o.file = a;
    else throw new UsageError(`unexpected argument ${a}`);
  }
  if (!o.file) throw new UsageError(`${cmd} needs <file>`);
  for (const k of ['width', 'maxAge', 'holdTimers']) if (o[k] !== null) { const n = Number(o[k]); if (!Number.isFinite(n) || n < 0) throw new UsageError(`--${k === 'maxAge' ? 'max-age' : k === 'holdTimers' ? 'hold-min' : k} needs a number`); o[k] = n; }
  return o;
}

export function summaryLine(s) {
  const cd = (s.probes.contentDiff || []).map((e) => e.key.main); const cp = (s.probes.chromeParity || []).length;
  return `${s.url} @ ${s.width}px, frozen ${s.capturedAt}: ${s.elements.rows.length} elements, ${Object.keys(s.nodes || {}).length} content nodes; covers content-diff/visual-diff --main ${[...new Set(cd)].join(' | ') || 'none'}, chrome-parity ${cp} region set(s), content-presence, unit-geometry; ${s.contentHash}`;
}

export async function main(argv) {
  let o;
  try { o = parseArgs(argv); } catch (e) { if (e instanceof UsageError || e instanceof SnapshotError) { console.error(`live-snapshot: ${e.message} (--help)`); return 125; } throw e; }
  if (o.cmd === 'check') {
    if (!existsSync(o.file)) { console.log(`missing: no snapshot at ${o.file}`); return 2; }
    let snap;
    try { snap = readSnapshot(o.file); } catch (e) { console.log(`stale: ${e.message}`); return 2; }
    let baseline = null;
    if (o.baseline) { try { baseline = JSON.parse(readFileSync(o.baseline, 'utf8')); } catch (e) { console.log(`stale: the frozen reference ${o.baseline} is not readable (${e.message})`); return 2; } }
    let need;
    try { need = specFor({ main: o.main || 'main', profile: o.profile || DEFAULT_PROFILE, chromeRegions: o.chromeRegions }); } catch (e) { console.error(`live-snapshot: ${e.message}`); return 125; }
    const why = staleness(snap, { url: o.url, width: o.width, baseline, maxAgeHours: o.maxAge, need, given: { consent: o.consent, dismiss: o.dismiss, noDismiss: o.noDismiss, locale: o.locale, holdTimers: o.holdTimers } });
    console.log(why ? `stale: ${why}` : `fresh — ${summaryLine(snap)}`);
    return why ? 2 : 0;
  }
  let snap;
  try { snap = readSnapshot(o.file); } catch (e) { console.error(`live-snapshot: ${e.message}`); return 1; }
  if (o.cmd === 'info') { if (o.json) { const { dom, elements, nodes, ...rest } = snap; console.log(JSON.stringify({ ...rest, elements: elements.rows.length, nodes: Object.keys(nodes || {}).length }, null, 1)); } else console.log(summaryLine(snap)); return 0; }
  if (o.cmd === 'html') { process.stdout.write(`${snap.compat === 'BackCompat' ? '' : '<!doctype html>\n'}${treeHtml(snap.dom)}\n`); return 0; }
  // drift: the one live navigation
  if (!snap.sourceHash) { console.log('drift: NOT CHECKED — the snapshot records no sourceHash (the served HTML could not be read at the freeze)'); return 1; }
  const url = o.url || snap.url;
  const { openBrowser, newLiveContext, gotoLive } = await frontDoor();
  const browser = await openBrowser({ mode: o.headed ? 'headed' : 'chrome' });
  try {
    const ctx = await newLiveContext(browser, { locale: o.locale || (snap.flags && snap.flags.locale) || undefined, viewport: { width: Number(snap.width) || 1440, height: 900 }, stateUrl: url });
    const page = await ctx.newPage();
    const resp = await gotoLive(page, url, { waitUntil: 'domcontentloaded', timeoutMs: 60000, settleMs: 0, httpError: 'measure', solveWindow: o.headed });
    const html = await resp.text().catch(() => null);
    const now = sourceHashOf(html);
    if (!now) { console.log(`drift: NOT CHECKED — the served HTML of ${url} could not be read (HTTP ${resp.status()})`); return 1; }
    if (now === snap.sourceHash) { console.log(`drift: same — the served text of ${url} is the one frozen ${snap.capturedAt} (HTTP ${resp.status()})`); return 0; }
    console.log(`drift: CHANGED — the served text of ${url} differs from the one frozen ${snap.capturedAt} (HTTP ${resp.status()}): freeze the reference again`);
    return 2;
  } finally { await browser.close(); }
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) {
  if (process.argv.includes('--help') || process.argv.includes('-h')) { console.log(HELP); process.exit(0); }
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(`live-snapshot error: ${String(e && e.message ? e.message : e).split('\n')[0]}`); process.exitCode = e && e.name === 'BotChallengeError' ? 3 : 1; });
}
