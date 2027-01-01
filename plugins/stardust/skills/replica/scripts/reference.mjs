#!/usr/bin/env node
/**
 * skills/replica/scripts/reference.mjs
 *
 * The frozen origin reference of one page × width, measured before it is trusted: stitch-shot.mjs captures,
 * pixel-compare.mjs compares, this script only orchestrates the two (child processes — it needs no browser and no
 * image library itself) and decides.
 *
 * Why: a live reference captured once can be the session's FIRST-VISIT state (a consent or app banner, a cookie the
 * first visit sets — every later capture differs from it), and a page with rotating or time-driven content differs
 * from ITSELF on every capture, so a pixel bar below that variation cannot be met by any build. Nothing measured
 * either. `freeze` therefore
 *   1. PRIMES: one capture that is discarded — it puts the shared live session (live-session.mjs's per-host jar)
 *      into its steady state; its height and its distance from the first kept capture are recorded (prime);
 *   2. captures the page N times with identical flags (ref-1.png … ref-N.png + stitch-shot's capture records);
 *   3. compares them pairwise: noiseFloor = the largest full-page %, heightSpread = max − min height;
 *   4. derives the VARIABLE REGIONS — the row ranges where the page differs from itself: pixel-compare's bands at
 *      --band rows (default 20; the diff image is not read), every band above --band-min % of its pixels, the
 *      largest value per band over all pairs, each padded by --pad rows, touching ranges merged — and re-compares
 *      each pair with those rows masked: `outside` = the largest % left outside them;
 *   5. decides: STABLE when the heights agree within --height-max px, `outside` is at most --floor-max %, the
 *      variable regions cover at most --variable-max % of the rows and the kept captures agree on their dead font faces (a face dead on the
 *      source is recorded in fontsFailed for the gates' font rule, not a reason to refuse). Then baseline.png =
 *      ref-1 and baseline.json are written (both atomic) in the shape stitch-shot's `baseline <dir>` check accepts,
 *      extended (below). UNSTABLE (two different pages, not one noisy page): exit 2, one line, NO baseline — the
 *      captures and reference-unstable.json stay for inspection — unless --force.
 *
 * Usage:
 *   node skills/replica/scripts/reference.mjs freeze <url> <dir> --width <px> [options]
 *     --consent <sel> | --dismiss <sel,…> | --no-dismiss | --locale <tag> | --vh <px> | --headed |
 *     --hold-timers | --hold-min <ms> | --expect-url <url>
 *                          passed to every stitch-shot capture unchanged (--settle always rides)
 *     --captures <n>       kept captures, 2 or 3; 1 = one load, no priming, nothing compared: for a caller that looks at the
 *                          live page again before it trusts a failure (check-once.mjs)          (default 2)
 *     --floor-max <pct>    largest % allowed outside the variable regions           (default 1)
 *     --height-max <px>    largest height spread                                    (default 8)
 *     --variable-max <pct> largest share of rows the variable regions may cover     (default 50)
 *     --band <px>          row resolution of the regions                            (default 20)
 *     --band-min <pct>     a band varies above this % of its pixels                 (default 0.5)
 *     --pad <px>           rows added on each side of a region                      (default 8)
 *     --timeout <s>        per capture                                              (default 1200)
 *     --force              re-freeze over an existing baseline; freeze an unstable one (stable: false)
 *     --main <sel> | --chrome-region <name=sel[|buildSel]> (repeatable) | --no-snapshot
 *                          LIVE SNAPSHOT (default ON when the diff skill's scripts sit beside this dir): the capture that
 *                          becomes baseline.png (ref-1) also writes the snapshot of that very load (stitch-shot
 *                          --snapshot; ../../diff/scripts/live-snapshot.mjs --help) — the DOM, the element table and
 *                          each gate probe's own live-side measurement, covering content-diff / visual-diff at --main
 *                          (default main) and chrome-parity's regions, plus whatever the previous snapshot in <dir>
 *                          covered (a re-freeze keeps the union). Frozen: renamed to <dir>/live-snapshot.json and
 *                          stamped in baseline.json `snapshot` { file, capturedAt, contentHash }. --no-snapshot: none.
 *   A usable baseline for this URL and width (stitch-shot's `baseline <dir>` check) is reused: no capture, exit 0 —
 *   unless the call asks for the timer hold and the baseline was frozen without it (or with another threshold), or the
 *   call takes a snapshot and <dir>'s is missing, not the baseline's load, or does not cover --main / --chrome-region
 *   (live-snapshot.mjs check): then it is frozen again (stderr names why).
 *   HINT: a freeze WITHOUT the hold whose captures differ — unstable, a variable region masked, or the priming capture
 *   further from the first kept one than --floor-max % / --height-max px — prints one `hint: …` line on stdout BEFORE
 *   the verdict line (which stays the last one) and records it as `hint` in baseline.json / reference-unstable.json;
 *   a reuse of that reference prints it again, gate.sh and gate-all.mjs repeat it. It names --hold-timers; it changes
 *   no verdict and no exit code. Captures that agree, or a freeze under the hold: no hint, no field. The gates hold by
 *   default (this script, called bare, does not), so only a gate run with the hold turned off can carry it.
 *   node skills/replica/scripts/reference.mjs status <dir> [--json] [--url <u>] [--width <px>]
 *   node skills/replica/scripts/reference.mjs mask <dir>      only the --mask argument for pixel-compare ('' = none)
 *   node skills/replica/scripts/reference.mjs settings <dir> [--consent <sel>] [--dismiss <sel,…>] [--no-dismiss] [--locale <tag>] [--hold-timers] [--hold-min <ms>] [--inherit]
 *       (--inherit: instead of the comparison, the settings this call omits and the reference recorded, one argument per line)
 *                          were the given capture settings the ones <dir>/baseline.json was frozen with (`flags`)?
 *                          One line: `same` | `changed: consent, locale` | `not recorded` (a baseline from before
 *                          flags were recorded). Compared: the settings this call GIVES (an omitted one inherits the reference's) — what
 *                          changes the captured page; vh and headed are not. Exit 0; 1 no readable baseline.json
 *                          holdTimers: a call that gives --hold-timers against a reference frozen without it, or with
 *                          another threshold, is `changed: holdTimers` — also when the reference recorded no flags
 *                          (never `not recorded`: a build captured with the hold is not compared with an origin
 *                          captured without it); a call that omits it inherits the reference's (--inherit prints it)
 *   node skills/replica/scripts/reference.mjs assess <a.png> <b.png> [<c.png>] [--json] [threshold flags]
 *                          the same decision over EXISTING captures; writes nothing
 *
 * baseline.json: stitch-shot's fields (writtenBy, schema, capturedAt, url, width, vh, height, settle, chunks,
 * fontsFailed, fixedLayers[, states — what the pointer and the focus change, pointer-focus.mjs][, timers — the first kept capture's, only with the hold]) + { primed: true, prime: { height, pct, heightDelta }, captures, heights, noiseFloor,
 * heightSpread, outside, variable: [{ y, h, pct }], variableShare, maskArg, stable, reason, frozenAt, flags,
 * thresholds[, hint][, snapshot { file, capturedAt, contentHash }] }.
 * Writes (freeze): <dir>/prime.png (deleted after the compare), ref-1.png … ref-N.png + their capture records and
 * diffs, baseline.png + baseline.json, live-snapshot.json (from ref-1's load); unstable: reference-unstable.json and
 * ref-1.snapshot.json stay, nothing is frozen. status / mask / settings / assess write nothing.
 *
 * Exit codes: 0 frozen / reused / usable (status, mask) / stable (assess), 1 error or no usable reference,
 * 2 unstable (not frozen), 3 bot challenge (stitch-shot's), 8 the source changed (stitch-shot's: the verdict line is
 * `reference: not frozen — SOURCE CHANGED: <url> now <final URL | HTTP n>`), 124 a capture exceeded --timeout (no
 * verdict), 125 usage.
 */

/* eslint-disable no-restricted-syntax, brace-style, object-curly-newline, max-len, no-continue */
import { spawnSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, openSync, readSync, closeSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const HELP = `reference — freeze a page's origin reference after priming the session and measuring its noise floor

Usage: node reference.mjs freeze <url> <dir> --width <px> [options]
  --consent <sel> | --dismiss <sel,…> | --no-dismiss | --locale <tag> | --vh <px> | --headed | --expect-url <url>
                       passed to every stitch-shot capture unchanged (--settle always rides)
  --when-still         stitch-shot --when-still: its long waits end when the page is still; baseline.json says in waits what ended them
  --hold-first <file>  stitch-shot --hold-first: the turns of an earlier capture (its baseline.json)
  --clock <t>@<zone>   the page opened with the clock of an earlier capture (stitch-shot --clock; baseline.json clock)
  --hold-timers | --hold-min <ms>
                       stitch-shot's timer hold (default OFF; --hold-min implies it, default and floor 2000 ms), on every capture
                       of the freeze; recorded as flags.holdTimers (the threshold in ms, null = not held) + timers
  --captures <n>       kept captures, 2 or 3 (default 2); 1 = a single load, no priming and nothing compared (check-once.mjs,
                       which looks at the live page again when a page fails)
  --floor-max <pct>    largest % allowed outside the variable regions (default 1)
  --height-max <px>    largest height spread between captures (default 8)
  --variable-max <pct> largest share of rows the variable regions may cover (default 50)
  --band <px>          row resolution of the variable regions (default 20)
  --band-min <pct>     a band varies above this % of its pixels (default 0.5)
  --pad <px>           rows added on each side of a region (default 8)
  --timeout <s>        per capture (default 1200). A page that stopped advancing is given up long before: 90 s without a new screen
  --force              re-freeze over an existing baseline; freeze an unstable reference too (stable: false)
  --main <sel>         the content root the snapshot's content-diff / visual-diff measurement uses (default main)
  --chrome-region <name=sel[|buildSel]>   a chrome-parity region the snapshot also measures (repeatable; header and
                       footer by landmark always)
  --no-snapshot        no live snapshot (default: one, when the diff scripts sit beside this dir — below)
  --actions            the load that becomes baseline.png also uses everything a visitor can use, when the picture and the
                       snapshot are saved (stitch-shot --actions → <dir>/actions/); --menus <dir> --page <name>, --missing <record.json> as there
       node reference.mjs status <dir> [--json] [--url <u>] [--width <px>]   the stored reference on one line
       node reference.mjs mask <dir>                                         only the pixel-compare --mask argument
       node reference.mjs settings <dir> [--consent <sel>] [--dismiss <sel,…>] [--no-dismiss] [--locale <tag>]
                            [--hold-timers] [--hold-min <ms>] [--inherit]
                            the given capture settings vs the ones the baseline was frozen with (baseline.json flags):
                            "same" | "changed: consent, locale" | "not recorded"; locale none = en-US; exit 1 no baseline.json.
                            --hold-timers against a reference frozen without the hold (or with another threshold, or
                            with no recorded flags) is "changed: holdTimers"; omitted, the reference's hold is inherited
                            (--inherit: the settings this call omits and the reference recorded, one argument per line)
       node reference.mjs assess <a.png> <b.png> [<c.png>] [--json]          the decision over existing captures; writes nothing

freeze: one PRIMING capture is discarded (the shared live session reaches its steady state: cookies set, consent
accepted), then N captures with identical flags (ref-1.png …) are compared pairwise. noiseFloor = the largest
full-page %; variable regions = the rows where the page differs from itself (pixel-compare bands of --band rows above
--band-min %, padded, merged; the diff image is not read); outside = the largest % with those rows masked. Stable
(heights within --height-max, outside ≤ --floor-max, regions ≤ --variable-max % of the rows, the same dead font faces on every capture) →
baseline.png (= ref-1) + baseline.json in <dir>, atomic: stitch-shot's baseline record plus primed, prime { height,
pct, heightDelta }, captures, heights, noiseFloor, heightSpread, outside, variable [{ y, h, pct }], variableShare,
maskArg, stable, reason, frozenAt, flags (holdTimers among them), thresholds[, timers][, hint]. Unstable → nothing frozen; ref-*.png and
reference-unstable.json stay. A usable baseline for this URL and width is reused without a capture.
One verdict line on stdout, the last one; the children's output goes to stderr.
hint: a freeze without --hold-timers whose captures differ (unstable, a variable region masked, or the priming capture
over --floor-max % / --height-max px from the first kept one) prints one "hint: …" line before the verdict line and
records it as "hint" in the JSON: the page changes on its own, and --hold-timers captures a timer-driven page in one
state (the gates hold by default; --no-hold-timers / GATE_HOLD_TIMERS=0 turns that off). It changes no verdict and no
exit code; under the hold there is none.
live snapshot: the kept capture that becomes baseline.png (ref-1) also writes the snapshot of that same load
(stitch-shot --snapshot → <dir>/live-snapshot.json; diff/scripts/live-snapshot.mjs --help): the settled DOM, every
element's rect and role, and each gate probe's own live-side measurement (content-diff and visual-diff at --main,
chrome-parity's regions, content-presence; unit-geometry reads the element table), covering what the previous
snapshot in <dir> covered too. baseline.json records snapshot { file, capturedAt, contentHash }; the gate probes read it
with --live-snapshot and never navigate the live URL. A usable baseline whose snapshot is missing, of another load or
not covering --main / --chrome-region is frozen again. --no-snapshot, or no diff scripts beside this dir: none.
Writes: <dir>/ref-*.png + capture records + ref-diff-*.png, baseline.png, baseline.json, live-snapshot.json
(unstable: reference-unstable.json + ref-1.snapshot.json, nothing frozen); prime.png is deleted after the compare.
Exit codes: 0 frozen / reused / usable / stable, 1 error or no usable reference, 2 unstable (not frozen),
3 bot challenge (stitch-shot's exit 3), 8 the source changed (stitch-shot's exit 8: the verdict line names the
URL and what it is now), 124 a capture exceeded --timeout, 125 usage.`;

if (process.argv.includes('--help') || process.argv.includes('-h')) { console.log(HELP); process.exit(0); }

const HERE = dirname(fileURLToPath(import.meta.url)); // stitch-shot.mjs and pixel-compare.mjs sit beside this file in both layouts
// The live snapshot's library (the diff skill's scripts dir, either layout); without it a freeze takes no snapshot.
const SNAPSHOT_LIB = ['../../diff/scripts/live-snapshot.mjs', '../diff/live-snapshot.mjs'].map((p) => join(HERE, p)).find((p) => existsSync(p)) || null;
const snapLib = SNAPSHOT_LIB ? await import(pathToFileURL(SNAPSHOT_LIB).href) : null;
export const SNAPSHOT_FILE = 'live-snapshot.json';
export const WRITER = 'skills/replica/scripts/reference.mjs freeze';
export const SOURCE_CHANGED_EXIT = 8; // stitch-shot's (live-session.mjs): the source changed
export const DEFAULTS = { captures: 2, floorMax: 1, heightMax: 8, variableMax: 50, band: 20, bandMin: 0.5, pad: 8, timeout: 1200, stuck: Number(process.env.STARDUST_STUCK_S) || 90 };
export class UsageError extends Error {}
const round2 = (n) => Number(Number(n).toFixed(2));

// ── pure ──────────────────────────────────────────────────────────────────────────────────────────────────────────
export const HOLD_MIN_DEFAULT = 2000; // stitch-shot's
const NUM = { '--hold-min': 'holdMin', '--width': 'width', '--vh': 'vh', '--captures': 'captures', '--floor-max': 'floorMax', '--height-max': 'heightMax', '--variable-max': 'variableMax', '--band': 'band', '--band-min': 'bandMin', '--pad': 'pad', '--timeout': 'timeout' };
const STR = { '--consent': 'consent', '--dismiss': 'dismiss', '--locale': 'locale', '--url': 'url', '--main': 'main', '--expect-url': 'expectUrl', '--menus': 'menus', '--page': 'page', '--missing': 'missing', '--clock': 'clock', '--hold-first': 'holdFirst' };
const BOOL = { '--hold-timers': 'holdTimers', '--no-dismiss': 'noDismiss', '--when-still': 'whenStill', '--headed': 'headed', '--force': 'force', '--json': 'json', '--inherit': 'inherit', '--no-snapshot': 'noSnapshot', '--actions': 'actions' };
export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  const o = { cmd, pos: [], width: null, vh: null, consent: null, dismiss: null, noDismiss: false, locale: null, holdTimers: null, holdMin: null, headed: false, force: false, json: false, url: null, main: null, chromeRegions: [], noSnapshot: false, expectUrl: null, ...DEFAULTS };
  if (!['freeze', 'status', 'mask', 'settings', 'assess'].includes(cmd)) throw new UsageError(`unknown command ${cmd ?? '(none)'} — freeze | status | mask | settings | assess`);
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (BOOL[a]) { o[BOOL[a]] = true; continue; }
    if (a === '--chrome-region') {
      const v = rest[i += 1];
      if (!v || !/^[\w-]+=[^|]+(\|.+)?$/.test(v)) throw new UsageError('--chrome-region needs name=<liveSel>[|<buildSel>]');
      o.chromeRegions.push(v); continue;
    }
    if (NUM[a] || STR[a]) {
      const v = rest[i += 1];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
      if (NUM[a] && !(Number.isFinite(Number(v)) && Number(v) >= 0)) throw new UsageError(`${a} needs a number, got ${v}`);
      o[NUM[a] || STR[a]] = NUM[a] ? Number(v) : v;
      continue;
    }
    if (a.startsWith('--')) throw new UsageError(`unknown flag ${a}`);
    o.pos.push(a);
  }
  if (cmd === 'freeze') {
    [o.url, o.dir] = o.pos;
    if (o.pos.length !== 2) throw new UsageError('freeze needs <url> <dir>');
    if (!Number.isInteger(o.width) || o.width < 1) throw new UsageError('freeze needs --width <px>');
    if (![1, 2, 3].includes(o.captures)) throw new UsageError('--captures is 1, 2 or 3');
    if (o.noDismiss && (o.consent || o.dismiss)) throw new UsageError('--no-dismiss contradicts --consent / --dismiss');
  } else if (cmd === 'assess') {
    if (o.pos.length < 2 || o.pos.length > 3) throw new UsageError('assess needs two or three PNGs');
  } else {
    [o.dir] = o.pos;
    if (o.pos.length !== 1) throw new UsageError(`${cmd} needs <dir>`);
  }
  if (!(o.band >= 1)) throw new UsageError('--band needs at least 1 px');
  // one value from here on: the hold's threshold in ms, or null (not held); --hold-min implies --hold-timers
  o.holdTimers = o.holdMin != null ? o.holdMin : o.holdTimers ? HOLD_MIN_DEFAULT : null; delete o.holdMin;
  if (o.holdTimers !== null && o.holdTimers < HOLD_MIN_DEFAULT) throw new UsageError(`--hold-min needs at least ${HOLD_MIN_DEFAULT} ms`);
  return o;
}

// The flags every capture of one freeze gets (prime and kept alike).
export function captureArgs(o) {
  return ['--width', String(o.width), '--settle', ...(o.whenStill ? ['--when-still'] : []), ...(o.stuck ? ['--stuck', String(o.stuck)] : []), ...(o.clock ? ['--clock', o.clock] : []), ...(o.holdFirst ? ['--hold-first', o.holdFirst] : []), ...(o.vh ? ['--vh', String(o.vh)] : []), ...(o.consent ? ['--consent', o.consent] : []),
    ...(o.dismiss ? ['--dismiss', o.dismiss] : []), ...(o.noDismiss ? ['--no-dismiss'] : []), ...(o.locale ? ['--locale', o.locale] : []), ...(o.headed ? ['--headed'] : []),
    ...(holdOf(o) ? ['--hold-timers', '--hold-min', String(holdOf(o))] : []), ...(o.expectUrl ? ['--expect-url', o.expectUrl] : [])];
}
// The timer hold of a call's options or of a recorded reference: its threshold in ms, or null (not held). A record's
// is flags.holdTimers (this script's freeze) or timers.hold (stitch-shot --freeze-baseline --hold-timers).
export const holdOf = (f) => { const n = Number(f && f.holdTimers === true ? HOLD_MIN_DEFAULT : f && f.holdTimers); return Number.isFinite(n) && n > 0 ? n : null; };
export const recordedHold = (base) => holdOf(base && base.flags) ?? holdOf({ holdTimers: base && base.timers && base.timers.hold });

// The settings that change what a capture shows, normalised: '' = null, no locale = en-US (the browser's default and
// gate-all's), --no-dismiss drops the selectors it contradicts. vh and headed do not change the page.
export const DEFAULT_LOCALE = 'en-US';
export function captureSettings(f = {}) {
  const noDismiss = f.noDismiss === true; const text = (v) => (Array.isArray(v) ? v.join(',') : String(v ?? '')).trim() || null;
  return { consent: noDismiss ? null : text(f.consent), dismiss: noDismiss ? null : text(f.dismiss), noDismiss, locale: text(f.locale) || DEFAULT_LOCALE, holdTimers: holdOf(f) };
}
// baseline.json `flags` vs the current call's → the names that differ ([] = same), or null when the baseline recorded
// none (frozen before flags were recorded, or by stitch-shot --freeze-baseline).
export function settingsChanged(recorded, current) {
  // no recorded flags: unknown — except for a call that asks for the timer hold, which such a reference was not
  // frozen with as far as anyone can tell (fail closed: frozen again, never reused against a held build)
  if (!recorded || typeof recorded !== 'object') return holdOf(current) ? ['holdTimers'] : null;
  // Only a setting this call GIVES can differ: a round that omits --consent or --locale inherits the reference's
  // (a recorded pilot froze 8 references again because one call carried the flags and the next did not).
  const a = captureSettings(recorded); const b = captureSettings(current);
  const given = { consent: b.consent !== null, dismiss: b.dismiss !== null, noDismiss: b.noDismiss === true, locale: String(current?.locale ?? '').trim() !== '', holdTimers: b.holdTimers !== null };
  return Object.keys(a).filter((k) => given[k] && a[k] !== b[k]);
}

// A round that omits a setting inherits the reference's — and must then USE it: the build capture and the probes run
// under the settings the reference was frozen with, or the two sides are not the same page. → the round's settings
// with the omitted ones filled from baseline.json `flags`, and `inherited` naming them (a given setting is never replaced).
export function inheritSettings(recorded, current = {}) {
  const out = { consent: current.consent ?? null, dismiss: current.dismiss ?? null, noDismiss: current.noDismiss === true, locale: current.locale ?? null, holdTimers: holdOf(current), inherited: [] };
  if (!recorded || typeof recorded !== 'object') return out;
  const r = captureSettings(recorded); const b = captureSettings(current);
  if (r.noDismiss && !b.noDismiss && b.consent === null && b.dismiss === null) { out.noDismiss = true; out.inherited.push('noDismiss'); }
  if (!b.noDismiss && !out.noDismiss) for (const k of ['consent', 'dismiss']) if (b[k] === null && r[k] !== null) { out[k] = r[k]; out.inherited.push(k); }
  if (String(current.locale ?? '').trim() === '' && r.locale !== DEFAULT_LOCALE) { out.locale = r.locale; out.inherited.push('locale'); }
  if (out.holdTimers === null && r.holdTimers !== null) { out.holdTimers = r.holdTimers; out.inherited.push('holdTimers'); }
  return out;
}
export const inheritedArgs = (s) => s.inherited.flatMap((k) => (k === 'noDismiss' ? ['--no-dismiss'] : k === 'holdTimers' ? ['--hold-min', String(s[k])] : [`--${k}`, String(s[k])]));

// Several comparisons' bands → one list: per band start, the largest % any pair measured there.
export function mergeBands(lists) {
  const by = new Map();
  for (const list of lists) {
    for (const b of list || []) {
      const p = by.get(b.y0);
      by.set(b.y0, p ? { y0: b.y0, y1: Math.max(p.y1, b.y1), pct: Math.max(p.pct, b.pct) } : { ...b });
    }
  }
  return [...by.values()].sort((a, b) => a.y0 - b.y0);
}

// Bands [{ y0, y1, pct }] → the page's self-varying row ranges [{ y, h, pct }]: every band above `min` %, padded by
// `pad` rows on each side (clamped to 0..height), ranges that overlap or lie within `pad` rows of each other merged; pct = the largest band % inside.
export function variableRegions(bands, { min = DEFAULTS.bandMin, pad = DEFAULTS.pad, height = Infinity } = {}) {
  const out = [];
  for (const b of [...(bands || [])].sort((x, y) => x.y0 - y.y0)) {
    if (!(b.pct > min)) continue;
    const y0 = Math.max(0, b.y0 - pad); const y1 = Math.min(height, b.y1 + pad);
    const last = out[out.length - 1];
    if (last && y0 <= last.y1 + pad) { last.y1 = Math.max(last.y1, y1); last.pct = Math.max(last.pct, b.pct); } else out.push({ y0, y1, pct: b.pct });
  }
  return out.filter((r) => r.y1 > r.y0).map((r) => ({ y: r.y0, h: r.y1 - r.y0, pct: r.pct }));
}

// pixel-compare's --mask argument for the regions ('' when there is none).
export const maskArg = (regions) => (regions || []).map((r) => `${r.y}:${r.h}`).join(',');

// The decision. → { stable, reason } — reason is the one-line why when unstable, null otherwise.
export function decide({ heights, outside, variableShare = 0, fontsDiffer = null }, { heightMax = DEFAULTS.heightMax, floorMax = DEFAULTS.floorMax, variableMax = DEFAULTS.variableMax } = {}) {
  const spread = Math.max(...heights) - Math.min(...heights);
  if (spread > heightMax) return { stable: false, reason: `heights ${heights.join(' vs ')}` };
  if (variableShare > variableMax) return { stable: false, reason: `${round2(variableShare)}% of the rows differ between captures (bar ${variableMax}%)` };
  if (outside > floorMax) return { stable: false, reason: `${round2(outside)}% still differs outside the variable regions (bar ${floorMax}%)` };
  // A face dead on the source is what the source serves: it is recorded (fontsFailed) and the gates' font rule reads
  // it. Only captures that DISAGREE on their dead faces are not one page.
  if (fontsDiffer) return { stable: false, reason: `the captures' dead font faces differ (${fontsDiffer})` };
  return { stable: true, reason: null };
}

// Compare the captures pairwise and decide. deps.size(png) → { width, height }; deps.compare(a, b, { band, mask, out })
// → { pct, heightDelta, bands }. Deterministic for the same captures.
export function assess(pngs, o, deps, { diffDir, fontsDiffer = null } = {}) {
  const sizes = pngs.map((p) => deps.size(p));
  if (pngs.length === 1) return { width: sizes[0].width, height: sizes[0].height, captures: 1, heights: [sizes[0].height], noiseFloor: null, heightSpread: 0, outside: null, variable: [], variableShare: 0, maskArg: '', stable: true, reason: null, thresholds: {} };
  const heights = sizes.map((s) => s.height);
  const pairs = [];
  for (let i = 0; i < pngs.length; i += 1) for (let j = i + 1; j < pngs.length; j += 1) pairs.push([i, j]);
  const out = (i, j, tag = '') => join(diffDir, `ref-diff-${i + 1}-${j + 1}${tag}.png`);
  const full = pairs.map(([i, j]) => deps.compare(pngs[i], pngs[j], { band: o.band, out: out(i, j) }));
  const noiseFloor = Math.max(...full.map((r) => r.pct));
  const overlap = Math.min(...heights);
  const variable = variableRegions(mergeBands(full.map((r) => r.bands)), { min: o.bandMin, pad: o.pad, height: overlap });
  const mask = maskArg(variable);
  const outside = mask ? Math.max(...pairs.map(([i, j]) => deps.compare(pngs[i], pngs[j], { band: o.band, mask, out: out(i, j, '-masked') }).pct)) : noiseFloor;
  const variableShare = overlap > 0 ? round2((100 * variable.reduce((n, r) => n + r.h, 0)) / overlap) : 0;
  const verdict = decide({ heights, outside, variableShare, fontsDiffer }, o);
  return { width: sizes[0].width, height: heights[0], captures: pngs.length, heights, noiseFloor, heightSpread: Math.max(...heights) - Math.min(...heights), outside, variable, variableShare, maskArg: mask, ...verdict,
    thresholds: { floorMax: o.floorMax, heightMax: o.heightMax, variableMax: o.variableMax, band: o.band, bandMin: o.bandMin, pad: o.pad } };
}

// The hint (header § HINT): the captures of a freeze WITHOUT the timer hold differ → one sentence naming the hold, else
// null. r = { stable, reason, variable, prime: { pct, heightDelta } }; o = the call's options (hold, thresholds).
// Advice only: nothing reads it to decide.
export function holdHint(r, o = {}) {
  if (holdOf(o) || !r) return null;
  const { floorMax = DEFAULTS.floorMax, heightMax = DEFAULTS.heightMax } = o; const v = Array.isArray(r.variable) ? r.variable : []; const prime = r.prime || {};
  const why = r.stable === false ? `unstable: ${r.reason}`
    : v.length ? `${v.length} self-varying region(s) masked`
      : Number(prime.pct) > floorMax || Math.abs(Number(prime.heightDelta) || 0) > heightMax ? `the priming capture is ${round2(Number(prime.pct) || 0)}% and ${Number(prime.heightDelta) || 0}px in height from the first kept one` : null;
  return why ? `the page changes on its own between captures (${why}) — when a timer drives the change (a carousel that advances by itself), freezing again with --hold-timers (the gates hold by default: drop --no-hold-timers / GATE_HOLD_TIMERS=0) captures it in one state` : null;
}

// The one line. `how` = 'frozen' | 'reused' | 'stable' (assess) …
export function verdictLine(r, how = 'frozen') {
  if (!r.stable && !r.forced) return `reference: UNSTABLE — ${r.reason}${r.primed ? ' after priming' : ''}; not frozen`;
  const size = `${r.width}×${r.height}`;
  const primed = r.primed ? ', primed' : '';
  const fonts = Array.isArray(r.fontsFailed) && r.fontsFailed.length ? `; dead on the source: ${r.fontsFailed.join(', ')}` : r.fontsFailed === null ? '; fonts not checked' : '';
  const held = r.timers && Number.isInteger(r.timers.held) ? `; timers held: ${r.timers.held}` : '';
  const forced = `${fonts}${held}${r.stable ? '' : ` (FORCED, unstable: ${r.reason})`}`;
  if (r.captures === 1) return `reference: ${how} ${size}, one capture, not compared${fonts}${held}`;
  if (typeof r.noiseFloor !== 'number') return `reference: ${how} ${size}${primed}, noise floor not measured (frozen by stitch-shot --freeze-baseline; freeze --force measures it)`;
  const floor = `noise floor ${r.noiseFloor.toFixed(2)}%`;
  if (!r.variable.length) return `reference: ${how} ${size}${primed}, ${floor}, no variable region${forced}`;
  return `reference: ${how} ${size}${primed}, ${floor} in ${r.variable.length} variable region(s) (rows ${r.variable.map((v) => `${v.y}–${v.y + v.h}`).join(', ')}) → mask ${r.maskArg}; outside them ${r.outside.toFixed(2)}%${forced}`;
}

// ── the freeze (every side effect through deps, so the tests run it on stubs) ─────────────────────────────────────
const recordOf = (png) => `${png.replace(/\.png$/i, '')}.capture.json`;
function writeJsonAtomic(file, obj) { const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, `${JSON.stringify(obj, null, 2)}\n`); renameSync(tmp, file); }
const OURS = /^(prime|ref-\d|ref-diff-.*)\.(png|capture\.json)$|^reference-unstable\.json$|^ref-\d\.snapshot\.json$/;

// The font check of the first kept capture, as its record has it: the dead faces (families, and the faces themselves
// when recorded), or null + fontCheck when the check could not run — never [] for a check that did not run.
export function fontsOfRecord(rec) {
  if (rec && Array.isArray(rec.fontsFailed)) return { fontsFailed: rec.fontsFailed, ...(Array.isArray(rec.deadFaces) ? { deadFaces: rec.deadFaces } : {}) };
  return { fontsFailed: null, fontCheck: rec && typeof rec.fontCheck === 'string' ? rec.fontCheck : 'failed: the capture record has no font check' };
}
// → null when every kept capture reports the same dead faces (or none could be checked), else "a vs b".
export function fontsDiffer(records) {
  const keys = records.map((r) => (r && Array.isArray(r.fontsFailed) ? [...r.fontsFailed].sort().join(', ') || 'none' : 'not checked'));
  return new Set(keys).size > 1 ? keys.join(' vs ') : null;
}
// The live snapshot this freeze takes (null: none — --no-snapshot, or no snapshot library beside this dir): the spec it
// covers = this call's (--main, --chrome-region) merged with the previous snapshot's in <dir> (same URL and width), so a
// re-freeze never drops what another caller asked for.
export function snapshotPlan(o, deps) {
  if (o.noSnapshot || !deps.snapshot) return null;
  const prev = deps.readJson(join(o.dir, SNAPSHOT_FILE));
  const same = prev && prev.spec && prev.width === o.width && deps.snapshot.sameUrl(prev.url, o.url);
  const want = deps.snapshot.specFor({ main: o.main || 'main', chromeRegions: o.chromeRegions || [] });
  return { spec: same ? deps.snapshot.mergeSpec(prev.spec, want) : want, want };
}
// Is what lies in <dir> the reference this call asks for? → { kept: the answer of a freeze that reuses it, or null; plan }.
// check-once.mjs asks the same for hundreds of pages in its own process, with a baselineCheck that starts none.
export function reuse(o, deps) {
  const have = deps.baselineCheck(o.dir, { url: o.url, width: o.width });
  const b = have.ok ? deps.readJson(join(o.dir, 'baseline.json')) || {} : null;
  const plan = snapshotPlan(o, deps);
  // a freeze that takes a snapshot never reuses a reference whose snapshot is missing, of another load or short of
  // what this call asks for: the snapshot and baseline.png are one load
  const snapWhy = b && plan ? deps.snapshot.staleness(deps.readJson(join(o.dir, SNAPSHOT_FILE)), { url: o.url, width: o.width, baseline: b, need: plan.want }) : null;
  if (snapWhy) deps.note(`reference: frozen again — the live snapshot is ${snapWhy === 'missing' ? 'missing' : `stale: ${snapWhy}`}`);
  // a freeze that asks for the timer hold never reuses a reference frozen without it (or with another threshold)
  const turned = holdOf(o) && !!b && !!b.timers && b.timers.chains > 0 && !b.timers.turns; // capture-clock.mjs untried: this file runs without its neighbours too
  if (turned) deps.note('reference: frozen again — a chain of timers ran once in it and nobody looked what it moved');
  if (!b || o.force || snapWhy || turned || (holdOf(o) && recordedHold(b) !== holdOf(o))) return { kept: null, plan };
  const hint = typeof b.hint === 'string' && b.hint && !holdOf(o) && !recordedHold(b) ? b.hint : null;
  return { kept: { code: 0, line: verdictLine({ ...b, stable: b.stable !== false, forced: true }, 'reused'), result: b, reused: true, ...(hint ? { hint } : {}) }, plan };
}
// → { code, line, result[, hint] }.
export function freeze(o, deps) {
  const { kept, plan } = reuse(o, deps); if (kept) return kept;
  mkdirSync(o.dir, { recursive: true });
  for (const f of readdirSync(o.dir)) if (OURS.test(f)) rmSync(join(o.dir, f), { force: true });
  const names = [...(o.captures > 1 ? ['prime'] : []), ...Array.from({ length: o.captures }, (_, i) => `ref-${i + 1}`)].map((n) => join(o.dir, `${n}.png`));
  const snapAt = join(o.dir, 'ref-1.snapshot.json');
  for (const png of names) {
    // ref-1 becomes baseline.png: its load is the one the snapshot is taken from
    const { code, why } = deps.capture(o.url, png, o, /ref-1\.png$/.test(png) ? [...(plan ? ['--snapshot', snapAt, '--snapshot-spec', JSON.stringify(plan.spec), ...(existsSync('stardust/current') ? ['--sheets'] : [])] : []), ...(o.actions ? ['--actions', join(o.dir, 'actions'), ...(o.menus ? ['--menus', o.menus, '--page', o.page || ''] : []), ...(o.missing ? ['--missing', o.missing] : [])] : [])] : []);
    if (code === SOURCE_CHANGED_EXIT) return { code, line: `reference: not frozen — ${why || `SOURCE CHANGED: ${o.url} (stitch-shot exit ${code})`}` };
    if (code !== 0) return { code: code === 3 || code === 124 ? code : 1, line: `reference: not frozen — the ${o.captures > 1 && png === names[0] ? 'priming ' : ''}capture ${code === 3 ? 'met a bot challenge (stitch-shot exit 3)' : code === 124 ? (why ? `was given up: ${why} (exit 124 — no verdict, re-run)` : `exceeded its ${o.timeout}s deadline (exit 124 — no verdict, re-run)`) : `failed (stitch-shot exit ${code})`}` };
  }
  const refs = names.filter((n) => !/prime\.png$/.test(n)); const primePng = join(o.dir, 'prime.png');
  const first = o.captures > 1 ? deps.compare(primePng, refs[0], { band: o.band, out: join(o.dir, 'ref-diff-prime.png') }) : null;
  const prime = first && { height: deps.size(primePng).height, pct: first.pct, heightDelta: first.heightDelta };
  for (const f of [primePng, recordOf(primePng), join(o.dir, 'ref-diff-prime.png')]) rmSync(f, { force: true });
  const rec = deps.readJson(recordOf(refs[0])) || {};
  const a = assess(refs, o, deps, { diffDir: o.dir, fontsDiffer: fontsDiffer(refs.map((p) => deps.readJson(recordOf(p)))) });
  const frozenAt = deps.now();
  const result = {
    writtenBy: WRITER, schema: 1, capturedAt: rec.at ?? frozenAt, url: o.url, width: o.width, vh: rec.vh ?? o.vh ?? null, height: a.height, settle: true,
    chunks: rec.chunks ?? null, ...fontsOfRecord(rec), fixedLayers: rec.fixedLayers ?? null, ...(rec.embeds ? { embeds: rec.embeds } : {}), ...(rec.films ? { films: rec.films } : {}), ...(rec.sheets ? { sheets: rec.sheets } : {}), ...(rec.fontFiles ? { fontFiles: rec.fontFiles } : {}), ...(rec.states ? { states: rec.states } : {}), ...(rec.entrances >= 0 ? { entrances: rec.entrances } : {}), ...(rec.timers ? { timers: rec.timers } : {}), ...(rec.drawn ? { drawn: rec.drawn } : {}), ...(rec.shaders ? { shaders: rec.shaders } : {}), ...(rec.clock ? { clock: rec.clock } : {}), ...(rec.servedFrom ? { servedFrom: rec.servedFrom } : {}), ...(rec.closedNotes ? { closedNotes: rec.closedNotes } : {}), ...(rec.popups ? { popups: rec.popups } : {}), ...(rec.feedback ? { feedback: rec.feedback } : {}), ...(rec.overlays ? { overlays: rec.overlays } : {}), ...(rec.waits ? { waits: rec.waits } : {}), ...(rec.follows ? { follows: rec.follows } : {}), ...(rec.broken ? { broken: rec.broken } : {}), ...(rec.moves ? { moves: rec.moves } : {}), ...(rec.empty ? { empty: rec.empty } : {}), ...(rec.photos ? { photos: rec.photos } : {}),
    primed: !!prime, prime, captures: a.captures, heights: a.heights, noiseFloor: a.noiseFloor, heightSpread: a.heightSpread, outside: a.outside,
    variable: a.variable, variableShare: a.variableShare, maskArg: a.maskArg, stable: a.stable, reason: a.reason, frozenAt,
    flags: { consent: o.consent, dismiss: o.dismiss, noDismiss: o.noDismiss, locale: o.locale, vh: o.vh, headed: o.headed, ...(holdOf(o) ? { holdTimers: holdOf(o) } : {}) }, thresholds: a.thresholds,
  };
  const hint = holdHint({ ...a, prime }, o);
  if (hint) result.hint = hint;
  if (!a.stable && !o.force) {
    writeJsonAtomic(join(o.dir, 'reference-unstable.json'), result);
    return { code: 2, line: verdictLine({ ...result, width: a.width }), result, ...(hint ? { hint } : {}) };
  }
  if (plan) {
    // the snapshot of ref-1's load goes beside baseline.png, and baseline.json names it (the gates check the pair)
    if (!rec.snapshot || !deps.exists(snapAt)) return { code: 1, line: `reference: not frozen — the capture that becomes baseline.png wrote no live snapshot (${snapAt}); re-run, or --no-snapshot` };
    renameSync(snapAt, join(o.dir, SNAPSHOT_FILE));
    result.snapshot = { file: SNAPSHOT_FILE, capturedAt: rec.snapshot.capturedAt, contentHash: rec.snapshot.contentHash };
  }
  const tmp = join(o.dir, `baseline.png.${process.pid}.tmp`);
  copyFileSync(refs[0], tmp); renameSync(tmp, join(o.dir, 'baseline.png'));
  writeJsonAtomic(join(o.dir, 'baseline.json'), result);
  return { code: 0, line: verdictLine({ ...result, width: a.width, forced: !a.stable }), result, ...(hint ? { hint } : {}) };
}

// ── the real children ─────────────────────────────────────────────────────────────────────────────────────────────
function pngSize(file) { // the IHDR chunk: width and height at bytes 16..24
  const fd = openSync(file, 'r'); const b = Buffer.alloc(24);
  try { if (readSync(fd, b, 0, 24, 0) < 24 || b.toString('latin1', 1, 4) !== 'PNG') throw new Error(`${file} is not a PNG`); } finally { closeSync(fd); }
  return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
}
function compare(a, b, { band, mask, out }) {
  const r = spawnSync(process.execPath, [join(HERE, 'pixel-compare.mjs'), a, b, '--json', '--threshold', '100', '--band', String(band), '--out', out, ...(mask ? ['--mask', mask] : [])], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  let j = null;
  try { j = JSON.parse(r.stdout); } catch { /* reported below */ }
  if (!j || typeof j.pct !== 'number' || !Array.isArray(j.bands)) throw new Error(`pixel-compare gave no measurement for ${a} vs ${b} (exit ${r.status}): ${String(r.stderr || r.stdout || r.error?.message || '').trim().split('\n').pop()}`);
  return { pct: j.pct, heightDelta: j.heightDelta, bands: j.bands };
}
const readJson = (f) => { try { const j = JSON.parse(readFileSync(f, 'utf8')); return j && typeof j === 'object' ? j : null; } catch { return null; } };
export const realDeps = {
  size: pngSize,
  compare,
  readJson,
  exists: existsSync,
  note: (line) => console.error(line),
  // the live snapshot's rules (diff/scripts/live-snapshot.mjs), or null when the diff scripts are not beside this dir
  snapshot: snapLib ? { specFor: snapLib.specFor, mergeSpec: snapLib.mergeSpec, staleness: snapLib.staleness, sameUrl: snapLib.sameUrl } : null,
  now: () => new Date().toISOString(),
  // stitch-shot's own pacing, jar and exit codes; its output goes to stderr so stdout stays the verdict line. → { code,
  // why }: why = its `SOURCE CHANGED: …` line on exit 8 (read from its stderr, which is passed on).
  capture(url, png, o, extra = []) {
    // maxBuffer: a long capture's stderr (a line per chunk, per dismissal) passes the 1 MB default (ENOBUFS kills it)
    const r = spawnSync(process.execPath, [join(HERE, 'stitch-shot.mjs'), url, png, ...captureArgs(o), ...extra], { stdio: ['ignore', 2, 'pipe'], encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, timeout: o.timeout > 0 ? o.timeout * 1000 : undefined });
    process.stderr.write(r.stderr || '');
    if (r.error) console.error(`reference: stitch-shot ${r.error.code === 'ETIMEDOUT' ? `exceeded ${o.timeout}s` : r.error.message}`);
    const why = (String(r.stderr || '').match(/(?:SOURCE CHANGED|STUCK): .*/g) || []).pop() || null;
    return { code: r.error && r.error.code === 'ETIMEDOUT' ? 124 : r.status ?? 1, why };
  },
  // stitch-shot's `baseline <dir>` — the one definition of a usable frozen baseline
  baselineCheck(dir, { url = null, width = null } = {}) {
    const r = spawnSync(process.execPath, [join(HERE, 'stitch-shot.mjs'), 'baseline', dir, ...(url ? ['--url', url] : []), ...(width ? ['--width', String(width)] : [])], { encoding: 'utf8' });
    return { ok: r.status === 0, line: String(r.stdout || r.stderr || '').trim().split('\n')[0] };
  },
};

export function main(argv, deps = realDeps) {
  let o;
  try { o = parseArgs(argv); } catch (e) {
    if (!(e instanceof UsageError)) throw e;
    console.error(`reference: ${e.message} (--help)`); return 125;
  }
  if (o.cmd === 'freeze') { const r = freeze(o, deps); if (r.hint) console.log(`hint: ${r.hint}`); console.log(r.line); return r.code; }
  if (o.cmd === 'assess') {
    const diffDir = mkdtempSync(join(tmpdir(), 'reference-assess-'));
    try {
      const r = assess(o.pos, o, deps, { diffDir });
      console.log(o.json ? JSON.stringify(r) : verdictLine({ ...r, forced: false }, 'stable'));
      return r.stable ? 0 : 2;
    } finally { rmSync(diffDir, { recursive: true, force: true }); }
  }
  if (o.cmd === 'settings') {
    const base = deps.readJson(join(o.dir, 'baseline.json'));
    if (!base) { console.log(`reference: none — no readable ${join(o.dir, 'baseline.json')}`); return 1; }
    const recorded = recordedHold(base) && !holdOf(base.flags) ? { ...(base.flags || {}), holdTimers: recordedHold(base) } : base.flags; // a stitch-shot freeze records the hold in `timers` only
    if (o.inherit) { const args = inheritedArgs(inheritSettings(recorded, o)); if (args.length) console.log(args.join('\n')); return 0; } // one argument per line
    const changed = settingsChanged(recorded, o);
    console.log(changed === null ? 'not recorded' : changed.length ? `changed: ${changed.join(', ')}` : 'same');
    return 0;
  }
  const have = deps.baselineCheck(o.dir, { url: o.url, width: o.width });
  const b = have.ok ? deps.readJson(join(o.dir, 'baseline.json')) || {} : null;
  if (o.cmd === 'mask') { console.log(b?.maskArg || ''); return b ? 0 : 1; }
  if (o.json) console.log(JSON.stringify(b ? { usable: true, ...b } : { usable: false, why: have.line }));
  else console.log(b ? verdictLine({ ...b, stable: b.stable !== false, forced: true }, 'frozen') : `reference: none — ${have.line}`);
  return b ? 0 : 1;
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) { console.error(`reference error: ${e.message}`); process.exitCode = 1; }
}
