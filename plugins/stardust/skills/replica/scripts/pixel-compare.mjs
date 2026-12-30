#!/usr/bin/env node
/**
 * skills/replica/scripts/pixel-compare.mjs
 *
 * Pixel gate for the stardust:replica source-fidelity loop: pixelmatch over
 * two STITCHED full-page PNGs (produced by stitch-shot.mjs — never fullPage
 * captures, see that tool's header). Compares the overlapping region, reports
 * the height delta separately, and emits a per-band breakdown.
 *
 * The band breakdown is the navigation instrument, not decoration: the
 * overall % hides WHERE drift starts. The first hot band points at the
 * section whose height/geometry is wrong; every band below it is contaminated
 * by vertical offset and must be re-read after that section is fixed. Fix
 * top-down, one hot band at a time, re-capture, re-compare.
 *
 * Usage:
 *   node skills/replica/scripts/pixel-compare.mjs <a.png> <b.png> [options]
 *     --out <diff.png>     diff image path            (default diff.png)
 *     --threshold <pct>    pass bar; exit 2 above it  (default 10)
 *     --band <px>          band height for breakdown  (default 500)
 *     --pm-threshold <n>   pixelmatch per-pixel color threshold (default 0.1)
 *     --spots              list the places where one side shows something and the other is empty (JSON `spots`)
 *     --tint <dE>          flat areas whose colours are more than dE apart count too (default off; check-once.mjs: 2)
 *     --mask <yA:h[@yB]>   exclude a row band from the number (repeatable, comma
 *                          list): rows yA..yA+h in A and yB..yB+h in B (yB
 *                          defaults to yA) are neutralised on BOTH sides before
 *                          matching and removed from the denominator. For
 *                          authored-volatile regions — campaign heroes, promo
 *                          slots — whose live content changes between capture and
 *                          gate: they are authored content, not conversion
 *                          fidelity, and they must not consume the fidelity bar.
 *                          Every mask is printed on the verdict line; a masked
 *                          number is never reported as an unmasked one.
 *     --json               emit machine-readable summary on stdout
 *     --text-boxes <json>  AUXILIARY number (#125 D4): a JSON file with the
 *                          ORIGIN's text boxes ({ boxes: [{x,y,w,h}, …] } in A's
 *                          page coordinates — content-presence.mjs --json writes
 *                          one per side under `textBoxes`); the differing-pixel
 *                          share is re-computed over those boxes only and
 *                          reported as `textPct`. Pixelmatch underweights small
 *                          text inside otherwise matching shapes (a recorded page
 *                          read 6.7 % full-page, 16.5 % text-only). Not a verdict
 *                          criterion; summary.md carries it beside the pixel %.
 *     --align              ALIGNED comparison beside the overlap one (opt-in). The
 *                          overlap number lays B on A from the top-left corner, so
 *                          one vertical shift near the top makes every row below it
 *                          differ. --align finds a piecewise-constant vertical offset
 *                          map (see "Aligned mode" below), re-counts with the same
 *                          per-pixel rule and reports it as `aligned` — offset steps,
 *                          inserted / deleted rows, and a per-band aligned % that
 *                          names every band still differing, in one run.
 *     --align-max <px>     largest |offset| the map may reach (default 400, cap 4000)
 *     --verdict <which>    unaligned (default) | aligned — which number the exit
 *                          code and `pass` compare against --threshold. `aligned`
 *                          implies --align.
 *     --offset-max <b>     THE PIXEL CRITERION of the gates (gate.sh, gate-all.mjs —
 *                          its one definition, `pixelVerdict`): implies --verdict
 *                          aligned, and `pass` / the exit code also need the offsets
 *                          to be small — aligned % ≤ --threshold AND
 *                          aligned.totalShift (the sum of |shift| over the steps) ≤
 *                          the bound. <b> = a number of px, or a stage: `prototype`
 *                          = 8 px, `published` = the larger of 8 px and 1 % of A's
 *                          height. A low aligned % with large offsets is a page
 *                          whose sections sit in the wrong place: it fails with
 *                          `offsets: <n> step(s), <px>px total — …` (the fix list:
 *                          every step in one round), never a percentage. Alignment
 *                          not used (`aligned.used` false) → the unaligned rule.
 *                          Adds `offsets { bound, totalShift, pass }` and `reason`
 *                          to the JSON and one `pixel:` line to the text.
 *     --json-out <file>    also write the --json summary to <file> (the text output
 *                          stays on stdout) — gate.sh's pixel-<label>.json
 *     --timeout <s>        hard wall-clock deadline (default 120; 0 disables).
 *                          Enforced from a supervising process (the compare
 *                          itself is synchronous, so an in-process timer could
 *                          never fire). Exit 124 = deadline hit, not a gate
 *                          verdict — re-run; raise the cap only for a
 *                          legitimately huge capture.
 *
 * The hang this guards against (three field migrations, 2026-08/09, "0 % CPU
 * for 10+ minutes after the verdict was printed") was reproduced on
 * 2026-09-18: with stdout redirected to a file or /dev/null — how gate.sh and
 * every agent pipeline runs it — `process.exit()` after the compare could
 * block forever inside Node's platform shutdown (stack: Environment::Exit →
 * DisposePlatform → WorkerThreadsTaskRunner::Shutdown → uv_thread_join), 1 in
 * ~4 runs on Node 25. Letting the process drain (`process.exitCode`) instead
 * of forcing exit did not hang in 10/10 runs. The deadline stays as the
 * belt to that fix's braces.
 *
 * Aligned mode (--align). B's rows are A's rows moved by an integer offset that
 * is constant within a segment; between segments rows were inserted in B
 * (shift > 0) or deleted from it (shift < 0).
 *   1. Each row of both images becomes a signature: mean luminance in up to 48
 *      column buckets plus two colour-difference means in a quarter as many.
 *   2. A banded global sequence alignment (affine gaps, integer costs, offset
 *      within ±--align-max) matches A rows to B rows. A matched pair costs its
 *      signature distance (capped); an unmatched row costs more than half that
 *      cap, so "delete here, insert there" never beats comparing in place; and
 *      opening a gap costs ALIGN.minRun fully mismatching rows — a third of that
 *      where the first unmatched row is uniform (a blank separator).
 *   3. A delete next to an insert is folded: the rows are paired and compared.
 *   4. Each offset change is moved to the last row that splits its stretch best
 *      (so the rows after it are the ones it explains) and re-decided on pixels: it may stay only
 *      when at least ALIGN.minRun rows follow it and those rows differ at most
 *      half as much under the new offset as under the one before, and the set
 *      that stays is the one with the lowest count of step 5.
 *   5. The count: matched rows by pixelmatch (same --pm-threshold); every A row
 *      without a B row (deleted) and every B row without an A row (inserted) as
 *      a fully differing row. Denominator = width × (A rows + inserted B rows −
 *      masked rows). --mask rows are painted flat before step 1 (A's range in A,
 *      B's range in B) and excluded: a matched pair when either row is masked,
 *      an unmatched row when it is masked on its own side.
 *   6. The aligned number is never above the overlap number: when it is not
 *      lower, or the map is implausible (more than ALIGN.maxSteps steps, or
 *      back-and-forth shifts above ALIGN.maxChurn rows), `aligned.used` is false,
 *      `aligned.reason` says why and the aligned figures equal the overlap ones.
 * steps[] = { y, shift, cumulative }: y in A's rows; the shifts sum to
 * B height − A height. What alignment cannot hide: a changed region is either
 * compared in place or counted whole as unmatched rows. Its limit: content
 * that really is a vertical move of the same pixels reads as a move.
 *
 * Example:
 *   node skills/replica/scripts/pixel-compare.mjs \
 *     stardust/replica/gates/home-1440/live.png \
 *     stardust/replica/gates/home-1440/proto.png \
 *     --out stardust/replica/gates/home-1440/diff.png
 *
 * Requires: pixelmatch, pngjs (project devDependencies).
 * Exit codes: 0 under threshold, 1 error, 2 over threshold (gate FAIL; on the
 * overlap number unless --verdict aligned; under --offset-max also offsets over
 * the bound), 124 deadline exceeded (see
 * --timeout; not a measurement).
 * Note: the height delta does NOT affect the exit code — the SKILL gate
 * requires height Δ ≈ 0 separately; a large delta is printed as a warning
 * because the overlap-crop can make the % look artificially healthy.
 */

/* eslint-disable import/no-extraneous-dependencies, import/extensions, no-restricted-syntax, brace-style, object-curly-newline, max-len */
// pngjs and pixelmatch load inside main(): the aligner below is pure and its test imports this module without them.
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync, rmSync } from 'fs';
import { dirname, join } from 'path';
import { fileURLToPath } from 'url';
import { readPng, writePng } from './png-fast.mjs';
import { runCapped, DEADLINE_EXIT } from './run-capped.mjs';
import { FILE as FAILING, dropRows, keepRows } from './failing-rows.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

const HELP = `pixel-compare — pixelmatch two stitched full-page PNGs with per-band breakdown

Usage: node pixel-compare.mjs <a.png> <b.png> [options]
  --out <diff.png>    diff image path (default diff.png)
  --threshold <pct>   pass bar as percent; exit 2 above it (default 10)
  --band <px>         band height for the breakdown (default 500)
  --pm-threshold <n>  pixelmatch per-pixel color threshold (default 0.1)
  --spots             list the places where one side shows something and the other is empty: a lost icon,
                      cut-off text. Far below 1 % of a page, so the percentage never shows them (JSON: spots)
  --tint <dE>         flat areas whose colours are more than dE apart (CIE76) count too; pixelmatch
                      leaves out a colour that is a little off, however large the area (default off)
  --leave <x:yA:w:h@yB>  a part of the page that counts no difference (gate-all: a picture broken on the live page itself, fine on
                      ours; capture-broken.mjs), at yA in A and yB in B; it stays in the total. Comma list
  --mask <yA:h[@yB]>  exclude a row band (authored-volatile region) on both sides;
                      repeatable / comma list; yB defaults to yA
  --json              machine-readable summary on stdout
  --text-boxes <json> also report the % over the origin's text boxes only — auxiliary (#125 D4)
  --align             also compute the ALIGNED number: a piecewise-constant vertical offset map
                      between A and B (rows inserted / deleted in B), so one shift near the top
                      does not make every row below it differ. Adds \`aligned\` to --json
                      { used, pct, differingPixels, compared, steps: [{ y, shift, cumulative }],
                      maxOffset, totalShift, insertedRows, deletedRows, bands, diff, reason }, one
                      "aligned:" line and a per-band aligned % to the text output, and
                      <out stem>-aligned.png (A's coordinates; unmatched rows solid red).
                      Unmatched rows count as fully differing; denominator = width x (A rows +
                      inserted B rows - masked rows). Never above the unaligned number: when it
                      is not lower or the map is implausible, used is false and it equals it.
  --align-max <px>    largest |offset| the map may reach (default 400)
  --verdict <which>   unaligned (default) | aligned: the number the exit code and \`pass\` use
                      against --threshold; aligned implies --align
  --offset-max <b>    the gates' pixel criterion (implies --verdict aligned): pass = aligned % <= threshold
                      AND aligned.totalShift <= the bound — <b> px, or a stage: prototype = 8,
                      published = the larger of 8 and 1 % of A's height. Over the bound the reason is
                      "offsets: <n> step(s), <px>px total — …" (the fix list), not a percentage; alignment
                      not used → the unaligned rule. JSON: offsets { bound, totalShift, pass }, reason
  --json-out <file>   also write the --json summary to <file> (text stays on stdout)
  --no-pass-picture   write no diff picture where nothing fails: under the bar, no spots, height within 1 %
  --pictures <json>   a live-snapshot.json: where the comparison fails, how much of the difference lies inside the live
                      page's pictures and how much of the page they cover (JSON: pictures { share, area }); no verdict
  --drawings <live json> <our json>   a live-snapshot.json and what was read of our page beside its picture (eds.read.json): which
                      icons, logos and pictures are not the live page's (drawings.mjs; JSON: drawings; recoloured = the same photo in other colours); they do not change the exit
  --failing-rows      where the comparison fails, keep the rows that differ most as one small picture beside the
                      diff: failing.jpg, live | ours | difference (JSON: failing); a pass removes it
  --timeout <s>       hard deadline, exit 124 when hit (default 120; 0 disables)
  --help              this text

Convention: <a.png> = live/source capture, <b.png> = prototype capture.`;

function parseArgs(argv) {
  const rest = argv.slice(2);
  if (rest.includes('--help') || rest.includes('-h')) { console.log(HELP); process.exit(0); }
  const pos = [];
  const opts = { out: 'diff.png', threshold: 10, band: 500, pmThreshold: 0.1, json: false, masks: [], leaves: [], timeout: 120, worker: false, textBoxes: null, align: false, alignMax: 400, verdict: 'unaligned', offsetMax: null, jsonOut: null, tint: 0, spots: false, passPicture: true, failingRows: false, pictures: null, drawings: null };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a === '--out') { opts.out = rest[i += 1]; }
    else if (a === '--threshold') { opts.threshold = Number(rest[i += 1]); }
    else if (a === '--band') { opts.band = Number(rest[i += 1]); }
    else if (a === '--pm-threshold') { opts.pmThreshold = Number(rest[i += 1]); }
    else if (a === '--tint') { opts.tint = Number(rest[i += 1]); if (!(opts.tint > 0)) { console.error(`bad --tint "${rest[i]}" — expected a colour distance above 0\n\n${HELP}`); process.exit(1); } }
    else if (a === '--spots') { opts.spots = true; }
    else if (a === '--no-pass-picture') { opts.passPicture = false; }
    else if (a === '--failing-rows') { opts.failingRows = true; }
    else if (a === '--pictures') { opts.pictures = rest[i += 1]; }
    else if (a === '--drawings') { opts.drawings = [rest[i += 1], rest[i += 1]]; }
    else if (a === '--json') { opts.json = true; }
    else if (a === '--timeout') { opts.timeout = Number(rest[i += 1]); }
    else if (a === '--worker') { opts.worker = true; }
    else if (a === '--text-boxes') { opts.textBoxes = rest[i += 1]; }
    else if (a === '--align') { opts.align = true; }
    else if (a === '--align-max') {
      opts.alignMax = Number(rest[i += 1]);
      if (!Number.isInteger(opts.alignMax) || opts.alignMax < 1 || opts.alignMax > 4000) { console.error(`bad --align-max "${rest[i]}" — expected an integer 1..4000\n\n${HELP}`); process.exit(1); }
    }
    else if (a === '--verdict') {
      opts.verdict = rest[i += 1];
      if (opts.verdict !== 'aligned' && opts.verdict !== 'unaligned') { console.error(`bad --verdict "${opts.verdict}" — expected unaligned or aligned\n\n${HELP}`); process.exit(1); }
    }
    else if (a === '--offset-max') {
      const v = rest[i += 1];
      opts.offsetMax = v === 'prototype' || v === 'published' ? v : Number(v);
      if (typeof opts.offsetMax === 'number' && !(Number.isFinite(opts.offsetMax) && opts.offsetMax >= 0 && v !== '' && v !== undefined)) { console.error(`bad --offset-max "${v}" — expected a number of px, prototype or published\n\n${HELP}`); process.exit(1); }
      opts.verdict = 'aligned';
    }
    else if (a === '--json-out') { opts.jsonOut = rest[i += 1]; }
    else if (a === '--mask') {
      for (const spec of rest[i += 1].split(',').map((s) => s.trim()).filter(Boolean)) {
        const m = spec.match(/^(\d+):(\d+)(?:@(\d+))?$/);
        if (!m) { console.error(`bad --mask "${spec}" — expected yA:h or yA:h@yB\n\n${HELP}`); process.exit(1); }
        opts.masks.push({ yA: Number(m[1]), h: Number(m[2]), yB: m[3] === undefined ? Number(m[1]) : Number(m[3]) });
      }
    }
    else if (a === '--leave') {
      for (const spec of rest[i += 1].split(',').filter(Boolean)) {
        const m = spec.match(/^(\d+):(\d+):(\d+):(\d+)@(\d+)$/); if (!m) { console.error(`bad --leave "${spec}" — expected x:yA:w:h@yB\n\n${HELP}`); process.exit(1); }
        const [x, yA, w, h, yB] = m.slice(1).map(Number); opts.leaves.push({ x, yA, yB, w, h });
      }
    }
    else if (a.startsWith('--')) { console.error(`unknown flag ${a}\n\n${HELP}`); process.exit(1); }
    else pos.push(a);
  }
  if (opts.verdict === 'aligned') opts.align = true;
  const [aPath, bPath] = pos;
  if (!aPath || !bPath) { console.error(`need <a.png> and <b.png>\n\n${HELP}`); process.exit(1); }
  return { aPath, bPath, opts };
}

// ── Aligned mode (--align; header "Aligned mode") ────────────────────────────
// Pure and deterministic: integer arithmetic, fixed tie-breaks, no pngjs / pixelmatch — the per-pixel rule comes in
// as `countDiff(a, b, out|null, w, rows) → differing pixels` (pixelmatch in main(), a stand-in in the test).
export const ALIGN = {
  buckets: 48, // luminance buckets per row (fewer on narrow images)
  tol: 2, // per-bucket difference ignored as rendering noise
  capPerBucket: 4, // row-pair cost cap = capPerBucket × signature length
  minRun: 24, // rows: a gap costs this many fully mismatching rows to open; a step needs this many rows after it
  flatOpenDiv: 3, // opening a gap on a uniform row costs 1/flatOpenDiv of that
  flatRange: 6, // a row is uniform when its luminance spans at most this
  keepRatio: 0.5, // a step stays when its rows differ at most this share of what they differ under the previous offset
  window: 5, // distinct earlier offsets a segment may fall back to
  maxSteps: 40, // more steps than this = implausible map → used: false
  maxChurn: 600, // back-and-forth rows (Σ|shift| − |Σshift|) above this = implausible map → used: false
};
const NONE = -0x40000000;

function cropWidth(img, w) {
  if (img.width === w) return { width: w, height: img.height, data: img.data };
  const data = Buffer.allocUnsafe(w * img.height * 4);
  for (let y = 0; y < img.height; y += 1) img.data.copy(data, y * w * 4, y * img.width * 4, y * img.width * 4 + w * 4);
  return { width: w, height: img.height, data };
}

// The aligned diff picture beside <out>: <out stem>-aligned.png (diff-report's pickDiff skips it).
export const alignedPathOf = (stem) => `${stem}-aligned.png`;
// A mean colour difference (−255..255) as one signature byte: 128 ± half, clamped — 128 + 128 would wrap to 0.
export const chroma = (mean) => Math.max(0, Math.min(255, 128 + Math.round(mean / 2)));
// Per-row signature of an RGBA buffer: K luminance means, then C (R−G) and C (B−G) means; `flat` marks uniform rows.
export function rowSignatures(data, w, h) {
  const K = Math.max(1, Math.min(ALIGN.buckets, w >> 2)); const C = Math.max(1, K >> 2); const S = K + 2 * C;
  const sig = new Uint8Array(h * S); const flat = new Uint8Array(h);
  const kOf = new Uint8Array(w); const cOf = new Uint8Array(w); const kN = new Int32Array(K); const cN = new Int32Array(C);
  for (let x = 0; x < w; x += 1) { kOf[x] = Math.min(K - 1, Math.floor((x * K) / w)); cOf[x] = Math.min(C - 1, Math.floor((x * C) / w)); kN[kOf[x]] += 1; cN[cOf[x]] += 1; }
  const lum = new Int32Array(K); const cr = new Int32Array(C); const cb = new Int32Array(C);
  for (let y = 0; y < h; y += 1) {
    lum.fill(0); cr.fill(0); cb.fill(0);
    let lo = 255; let hi = 0; let p = y * w * 4;
    for (let x = 0; x < w; x += 1, p += 4) {
      const r = data[p]; const g = data[p + 1]; const b = data[p + 2];
      const l = (77 * r + 150 * g + 29 * b) >> 8;
      if (l < lo) lo = l; if (l > hi) hi = l;
      lum[kOf[x]] += l; cr[cOf[x]] += r - g; cb[cOf[x]] += b - g;
    }
    const o = y * S;
    for (let k = 0; k < K; k += 1) sig[o + k] = Math.round(lum[k] / kN[k]);
    for (let c = 0; c < C; c += 1) { sig[o + K + c] = chroma(cr[c] / cN[c]); sig[o + K + C + c] = chroma(cb[c] / cN[c]); }
    flat[y] = hi - lo <= ALIGN.flatRange ? 1 : 0;
  }
  return { sig, S, flat, rows: h };
}

// Rows with the same signature get the same number, over both sides.
function rowIds(sides) {
  const ids = new Map(); const { S } = sides[0];
  return sides.map(({ sig, rows }) => { const buf = Buffer.from(sig.buffer, sig.byteOffset, sig.length); return Int32Array.from({ length: rows }, (_, y) => { const k = buf.latin1Slice(y * S, (y + 1) * S); let n = ids.get(k); if (n === undefined) { n = ids.size; ids.set(k, n); } return n; }); });
}
// What the alignment costs at most: the same alignment within a narrow band. Costs only grow along a path, so in the
// whole band a cell above this bound is on no best path and need not be looked at: the answer, ties included, is the same.
const NARROW = 24;
export function alignRows(sa, sb, { max = 400 } = {}) {
  const ids = rowIds([sa, sb]); const narrow = Math.abs(sa.rows - sb.rows) + NARROW;
  const bound = narrow < Math.min(max, Math.max(sa.rows, sb.rows)) ? alignBand(sa, sb, { max: narrow, ids }).cost : Infinity;
  return alignBand(sa, sb, { max, ids, bound });
}
// Banded global alignment of A's rows to B's rows, affine gaps. Cell (i, d): i rows of A and i + d rows of B consumed,
// |d| ≤ max. States: 0 = last pair matched, 1 = last A row unmatched (deleted in B), 2 = last B row unmatched
// (inserted in B). Returns, per A row, the offset of the B row it is matched to, or NONE.
export function alignBand(sa, sb, { max = 400, ids = rowIds([sa, sb]), bound = Infinity } = {}) {
  const A = sa.sig; const B = sb.sig; const { S } = sa; const fA = sa.flat; const fB = sb.flat;
  const HA = sa.rows; const HB = sb.rows; const [iA, iB] = ids;
  const M = Math.max(1, Math.min(max, Math.max(HA, HB)));
  const n = Math.min(HA, HB + M); // A rows past HB + M can match nothing: they stay unmatched
  const D = 2 * M + 1; const INF = 0x3fffffff; const { tol } = ALIGN;
  const CAP = ALIGN.capPerBucket * S; const EXT = (CAP >> 1) + 1; const OPEN = ALIGN.minRun * CAP; const OPENF = Math.floor(OPEN / ALIGN.flatOpenDiv);
  let pM = new Int32Array(D); let pX = new Int32Array(D); let pY = new Int32Array(D);
  let cM = new Int32Array(D).fill(INF); let cX = new Int32Array(D).fill(INF); let cY = new Int32Array(D).fill(INF);
  const tb = new Uint8Array((n + 1) * D);
  cM[M] = 0;
  for (let di = M + 1; di < D && di - M <= HB; di += 1) {
    const fromM = cM[di - 1] + (fB[di - M - 1] ? OPENF : OPEN); const fromY = cY[di - 1];
    if (fromM <= fromY) { cY[di] = fromM + EXT; } else { cY[di] = fromY + EXT; tb[di] = 2 << 4; }
  }
  // the cells of the row before that are within the bound: from first to last. Rows still to be inserted or deleted cost EXT each
  const target = n === HA ? HB - HA + M : null; const within = (di) => { const v = Math.min(cM[di], cX[di], cY[di]); return v < INF && v + (target === null ? 0 : EXT * Math.abs(target - di)) <= bound; };
  const ends = (from, to) => { let a = from; let b = to; while (a <= b && !within(a)) a += 1; while (b >= a && !within(b)) b -= 1; return [a, b]; };
  let was = new Int32Array(D + 1); let now = new Int32Array(D + 1); // what row pairs cost: a row that repeats the one above it, on either side, costs the same again
  let [first, last] = bound === Infinity ? [0, D - 1] : ends(M, D - 1);
  for (let i = 1; i <= n; i += 1) {
    let t = pM; pM = cM; cM = t; t = pX; pX = cX; cX = t; t = pY; pY = cY; cY = t;
    cM.fill(INF); cX.fill(INF); cY.fill(INF);
    const lo = Math.max(0, M - i, first - 1); const top = Math.min(D - 1, HB - i + M); let hi = Math.min(top, last);
    const ao = (i - 1) * S; const oA = fA[i - 1] ? OPENF : OPEN; const row = i * D;
    const id = iA[i - 1]; const again = i > 1 && id === iA[i - 2]; const swap = was; was = now; now = swap; now.fill(-1);
    for (let di = lo; di <= hi; di += 1) {
      const j = i + di - M; let bits = 0;
      if (j >= 1) {
        let best = pM[di]; let st = 0;
        if (pX[di] < best) { best = pX[di]; st = 1; }
        if (pY[di] < best) { best = pY[di]; st = 2; }
        if (best < INF) {
          let c = id === iB[j - 1] ? 0 : again ? was[di + 1] : -1; const bo = (j - 1) * S;
          if (c < 0 && j > 1 && di > lo && iB[j - 1] === iB[j - 2]) c = now[di - 1];
          if (c < 0) {
            c = 0; for (let k = 0; k < S; k += 1) {
              let v = A[ao + k] - B[bo + k]; if (v < 0) v = -v;
              if (v > tol) { c += v - tol; if (c >= CAP) { c = CAP; break; } }
            }
          }
          now[di] = c; cM[di] = best + c; bits = st;
        }
      }
      if (di + 1 < D) {
        let best = pM[di + 1] + oA; let st = 0;
        if (pX[di + 1] < best) { best = pX[di + 1]; st = 1; }
        if (pY[di + 1] + oA < best) { best = pY[di + 1] + oA; st = 2; }
        if (best < INF) { cX[di] = best + EXT; bits |= st << 2; }
      }
      if (j >= 1 && di > lo) {
        const oB = fB[j - 1] ? OPENF : OPEN;
        let best = cM[di - 1] + oB; let st = 0;
        if (cX[di - 1] + oB < best) { best = cX[di - 1] + oB; st = 1; }
        if (cY[di - 1] < best) { best = cY[di - 1]; st = 2; }
        if (best < INF) { cY[di] = best + EXT; bits |= st << 4; }
      }
      tb[row + di] = bits;
      if (di === hi && hi < top && bound !== Infinity && within(di)) hi += 1; // inserted rows may go on to the right
    }
    if (bound !== Infinity) [first, last] = ends(lo, hi);
  }
  // end: all n rows of A consumed; B rows left over are one more gap
  let endCost = INF; let di = M; let st = 0;
  const lo = Math.max(0, M - n); const hi = Math.min(D - 1, HB - n + M);
  for (let e = lo; e <= hi; e += 1) {
    const j = n + e - M; const left = HB - j;
    const tailOpen = left > 0 ? (fB[j] ? OPENF : OPEN) + EXT * left : 0;
    const cand = [cM[e] + tailOpen, cX[e] + tailOpen, cY[e] + (left > 0 ? EXT * left : 0)];
    for (let s = 0; s < 3; s += 1) if (cand[s] < endCost) { endCost = cand[s]; di = e; st = s; }
  }
  const dOf = new Int32Array(HA).fill(NONE);
  let i = n;
  while (i > 0 || di !== M) {
    const bits = tb[i * D + di];
    if (st === 0) { dOf[i - 1] = di - M; st = bits & 3; i -= 1; }
    else if (st === 1) { st = (bits >> 2) & 3; i -= 1; di += 1; }
    else { st = (bits >> 4) & 3; di -= 1; }
  }
  return { dOf, cost: endCost };
}

// Matched runs → breakpoints { a0: first A row of the run, d: its offset }, in order, d differing from the run before.
export function offsetBreakpoints(dOf) {
  const bps = []; let d = 0;
  for (let i = 0; i < dOf.length; i += 1) {
    if (dOf[i] === NONE || dOf[i] === d) continue;
    d = dOf[i]; bps.push({ a0: i, d });
  }
  return bps;
}

// Where exactly a change takes effect is a tie wherever the rows match under neither offset (a replaced section) or
// under both (a blank band): each breakpoint is moved to the LAST row that splits its stretch best between the
// offset before and its own, so the rows after it are the ones that match under the new offset — the evidence
// chooseOffsets asks for.
export function settleBreakpoints(bps, sa, sb) {
  const { S } = sa; const CAP = ALIGN.capPerBucket * S; const HB = sb.rows;
  const cost = (i, d) => {
    const j = i + d; if (j < 0 || j >= HB) return CAP;
    let c = 0; const ao = i * S; const bo = j * S;
    for (let k = 0; k < S; k += 1) { let v = sa.sig[ao + k] - sb.sig[bo + k]; if (v < 0) v = -v; if (v > ALIGN.tol) { c += v - ALIGN.tol; if (c >= CAP) return CAP; } }
    return c;
  };
  const out = []; let dp = 0;
  bps.forEach(({ a0, d }, k) => {
    const end = k + 1 < bps.length ? bps[k + 1].a0 : sa.rows;
    let own = 0; for (let i = a0; i < end; i += 1) own += cost(i, d);
    let best = own; let at = a0; let run = own;
    for (let r = a0 + 1; r <= end; r += 1) { run += cost(r - 1, dp) - cost(r - 1, d); if (run <= best) { best = run; at = r; } }
    if (at < end) out.push({ a0: at, d });
    dp = d;
  });
  return out;
}

// Step 4 of the header: which offset changes stay, decided on pixels. Segment k = the rows from breakpoint k to the
// next one; it may run at its own offset or at one of the offsets before it (the last ALIGN.window distinct ones,
// and 0). A segment may CHANGE offset only on evidence (ALIGN.minRun rows, differing at most ALIGN.keepRatio of what
// they differ under the offset it would otherwise keep), and the choice minimises the number that is reported:
// differing pixels + width × rows left unmatched by every change and by the height difference at the end.
// evalRows(y0, y1, d) → differing pixels of A rows y0..y1 against B rows y0+d..y1+d.
export function chooseOffsets(bps, HA, HB, w, evalRows) {
  if (!bps.length) return [];
  const segs = [{ y0: 0, y1: bps[0].a0, cands: [0] }];
  const recent = [0];
  bps.forEach(({ a0, d }, k) => {
    const at = recent.indexOf(d); if (at >= 0) recent.splice(at, 1);
    recent.push(d);
    const cands = recent.slice(-ALIGN.window); if (!cands.includes(0)) cands.unshift(0);
    segs.push({ y0: a0, y1: k + 1 < bps.length ? bps[k + 1].a0 : HA, cands });
  });
  let prevCost = new Map([[0, 0]]); const back = [];
  for (const seg of segs) {
    const memo = new Map();
    const ev = (d) => { if (!memo.has(d)) memo.set(d, evalRows(seg.y0, seg.y1, d)); return memo.get(d); };
    const cost = new Map(); const from = new Map();
    for (const c of seg.cands) {
      let best = Infinity; let bestP = null;
      for (const [p, pc] of prevCost) {
        let t;
        if (p === c) t = pc;
        else if (seg.y1 - seg.y0 >= ALIGN.minRun && ev(p) > 0 && ev(c) <= ev(p) * ALIGN.keepRatio) t = pc + Math.abs(c - p) * w;
        else continue;
        if (t < best || (t === best && p === c)) { best = t; bestP = p; }
      }
      if (bestP !== null) { cost.set(c, best + ev(c)); from.set(c, bestP); }
    }
    prevCost = cost; back.push(from);
  }
  let end = 0; let endCost = Infinity;
  for (const [c, cc] of prevCost) { const t = cc + Math.abs(HB - HA - c) * w; if (t < endCost) { endCost = t; end = c; } }
  const chosen = new Array(segs.length);
  for (let k = segs.length - 1, c = end; k >= 0; k -= 1) { chosen[k] = c; c = back[k].get(c); }
  const kept = []; let dp = 0;
  for (let k = 1; k < segs.length; k += 1) if (chosen[k] !== dp) { dp = chosen[k]; kept.push({ a0: segs[k].y0, d: dp }); }
  return kept;
}

// Breakpoints → the row map (B row per A row, −1 = no counterpart). A delete next to an insert is folded here: the
// run before a breakpoint is extended over the rows both sides have, so a boundary is a pure insert or a pure delete.
export function offsetMap(bps, HA, HB) {
  const mapB = new Int32Array(HA).fill(-1);
  let lastJ = -1; let dp = 0; let from = 0;
  const fill = (y0, y1, d) => {
    for (let i = y0; i < y1; i += 1) { const j = i + d; if (j > lastJ && j < HB) { mapB[i] = j; lastJ = j; } }
  };
  for (const { a0, d } of bps) {
    const y = d > dp ? a0 : Math.max(from, a0 - (dp - d));
    fill(from, y, dp);
    from = y + Math.max(0, dp - d); dp = d;
  }
  fill(Math.min(from, HA), HA, dp);
  return mapB;
}

// The row map → steps { y, shift, cumulative } (their shifts sum to HB − HA), the inserts (B rows without an A row,
// attributed to the A row they precede) and the row counts.
export function stepsOf(mapB, HA, HB) {
  const steps = []; const inserts = [];
  let cum = 0; let lastJ = -1; let del = 0; let insertedRows = 0; let deletedRows = 0; let maxOffset = 0; let totalShift = 0;
  const boundary = (i, j) => {
    const ins = j - lastJ - 1;
    if (ins > 0) { inserts.push({ y: i, j0: lastJ + 1, count: ins }); insertedRows += ins; }
    const shift = ins - del;
    if (shift !== 0) {
      cum += shift; steps.push({ y: i - del, shift, cumulative: cum });
      totalShift += Math.abs(shift); if (Math.abs(cum) > maxOffset) maxOffset = Math.abs(cum);
    }
    del = 0;
  };
  for (let i = 0; i < HA; i += 1) {
    const j = mapB[i];
    if (j < 0) { del += 1; deletedRows += 1; continue; }
    boundary(i, j); lastJ = j;
  }
  boundary(HA, HB);
  return { steps, inserts, insertedRows, deletedRows, maxOffset, totalShift };
}

const isRed = (data, i) => data[i] === 255 && data[i + 1] < 100;

// The aligned candidate for two same-width RGBA buffers (masked rows already painted flat by the caller).
// Returns the map's steps and the count of header step 5; the caller decides `used` (never-worse, plausibility).
const toLab = (r, g, b) => {
  const c = [r, g, b].map((v) => { const x = v / 255; return x > 0.04045 ? ((x + 0.055) / 1.055) ** 2.4 : x / 12.92; });
  const f = [[0.4124, 0.3576, 0.1805, 0.9505], [0.2126, 0.7152, 0.0722, 1], [0.0193, 0.1192, 0.9505, 1.089]].map((m) => { const x = (m[0] * c[0] + m[1] * c[1] + m[2] * c[2]) / m[3]; return x > 0.008856 ? Math.cbrt(x) : 7.787 * x + 16 / 116; });
  return [116 * f[1] - 16, 500 * (f[0] - f[1]), 200 * (f[1] - f[2])];
};
/**
 * --tint: pixelmatch ignores a colour that is a little off, however large the area. In every 16 × 16 square that is flat on
 * both sides (no text, no picture) and whose colours are more than `dE` apart (CIE76), the pixels pixelmatch left out count
 * too, painted red in `out`. Returns how many it added. Two captures of one page: 0 in 80 of 80. Pure but for `out`.
 */
export function tinted(A, B, out, w, h, dE, size = 16) {
  let added = 0; const n = size * size; const mean = [new Float64Array(3), new Float64Array(3)];
  const flat = (D, x0, y0, m) => {
    let r = 0; let g = 0; let b = 0; let rr = 0; let gg = 0; let bb = 0;
    for (let y = y0; y < y0 + size; y += 1) for (let i = (y * w + x0) * 4, e = i + size * 4; i < e; i += 4) { const u = D[i]; const v = D[i + 1]; const t = D[i + 2]; r += u; g += v; b += t; rr += u * u; gg += v * v; bb += t * t; }
    m[0] = r / n; m[1] = g / n; m[2] = b / n; return rr / n - m[0] * m[0] < 9 && gg / n - m[1] * m[1] < 9 && bb / n - m[2] * m[2] < 9;
  };
  const px = (D) => new Uint32Array(D.buffer, D.byteOffset, w * h); const a32 = px(A); const b32 = px(B);
  const same = (x0, y0) => { for (let y = y0; y < y0 + size; y += 1) for (let i = y * w + x0, e = i + size; i < e; i += 1) if (a32[i] !== b32[i]) return false; return true; };
  for (let y = 0; y + size <= h; y += size) for (let x = 0; x + size <= w; x += size) {
    if (same(x, y) || !flat(A, x, y, mean[0]) || !flat(B, x, y, mean[1])) continue; const [a, b] = mean;
    if (a[0] === b[0] && a[1] === b[1] && a[2] === b[2]) continue;
    const p = toLab(...a); const q = toLab(...b);
    if (Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]) <= dE) continue;
    for (let yy = y; yy < y + size; yy += 1) for (let xx = x; xx < x + size; xx += 1) { const i = (yy * w + xx) * 4; if (!(out[i] === 255 && out[i + 1] < 100)) { out[i] = 255; out[i + 1] = 0; out[i + 2] = 0; out[i + 3] = 255; added += 1; } }
  }
  return added;
}

/** Which rows are the same on both sides, byte by byte: → Uint8Array, 1 = the same. */
export function sameRows(A, B, w, rows) {
  const stride = w * 4; const a = Buffer.from(A.buffer, A.byteOffset, A.length); const b = Buffer.from(B.buffer, B.byteOffset, B.length); const out = new Uint8Array(rows);
  for (let y = 0; y < rows; y += 1) if (a.compare(b, y * stride, (y + 1) * stride, y * stride, (y + 1) * stride) === 0) out[y] = 1;
  return out;
}
const SQUARE = 16; const BLOCK = 128 * SQUARE; // judged at once at most, so that no second picture is needed for it
/**
 * countDiff for alignedCompare and the overlap: pixelmatch and `tinted`, only where the sides differ and a block at a time. Every block begins on
 * `tinted`'s squares and is judged with the square before and after it (pixelmatch's anti-aliasing test reads two rows further), so the count
 * is the one of the whole picture. `reds` = Int32Array: what each row counts. `out`: the picture; rows that are the same stay empty
 * (alpha 0) until finishPicture. `opaque` = no transparent pixel: pixelmatch blends those by their place in the picture, so with one the whole is judged at once.
 */
export function stretchDiff(pixelmatch, { threshold, tint = 0, opaque = true }) {
  let scratch = new Uint8Array(0);
  return (x, y, out, w, rows, reds = null) => {
    const stride = w * 4; const same = opaque ? sameRows(x, y, w, rows) : null; let n = 0;
    const alike = (from) => { if (!same) return false; for (let k = from; k < Math.min(rows, from + SQUARE); k += 1) if (!same[k]) return false; return true; };
    for (let from = 0; from < rows;) {
      if (alike(from)) { from += SQUARE; continue; }
      let to = same ? from + SQUARE : rows; while (to < rows && to - from < BLOCK && !alike(to)) to += SQUARE; to = Math.min(rows, to);
      const y0 = Math.max(0, from - SQUARE); const y1 = Math.min(rows, to + SQUARE); const size = (y1 - y0) * stride; if (scratch.length < size) scratch = new Uint8Array(size); const o = scratch.subarray(0, size).fill(0);
      const a = x.subarray(y0 * stride, y1 * stride); const b = y.subarray(y0 * stride, y1 * stride); pixelmatch(a, b, o, w, y1 - y0, { threshold, diffMask: !out }); if (tint) tinted(a, b, o, w, y1 - y0, tint, SQUARE);
      for (let k = from; k < to; k += 1) { let c = 0; for (let i = (k - y0) * stride, e = i + stride; i < e; i += 4) if (isRed(o, i)) c += 1; n += c; if (reds) reds[k] = c; }
      if (out) out.set(o.subarray((from - y0) * stride, (to - y0) * stride), from * stride); from = to;
    }
    return n;
  };
}
/** The rows of a diff picture that nothing was drawn in: `base` in pale grey, as pixelmatch draws what is alike. */
export function finishPicture(out, base, w, rows) {
  const stride = w * 4;
  for (let y = 0; y < rows; y += 1) { const o = y * stride; if (out[o + stride - 1]) continue; for (let i = o; i < o + stride; i += 4) if (!out[i + 3]) { const v = 255 + ((base[i] * 0.29889531 + base[i + 1] * 0.58662247 + base[i + 2] * 0.11448223 - 255) * 0.1 * base[i + 3]) / 255; out[i] = v; out[i + 1] = v; out[i + 2] = v; out[i + 3] = 255; } }
  return out;
}
const opaqueOf = (data) => { const px = new Uint32Array(data.buffer, data.byteOffset, data.length >> 2); for (let i = 0; i < px.length; i += 1) if (px[i] < 0xff000000) return false; return true; }; // little endian: alpha is the high byte

/**
 * --spots: places where one side shows something and the other is empty, on aligned pictures of the same size. In squares of
 * 8 px: ink (brightness range ≥ 60) on one side while the other is flat (< 12) there and one square around, so text that only
 * moved a little is no spot. Squares that touch are one spot; fewer than SPOT_MIN are noise. skip[y] = a masked row.
 * → [{ kind: 'missing' | 'extra', x, y, w, h, squares }], largest first; missing = the live side (A) has it. Two captures
 * of one page: none in 80 of 80. Pure.
 */
export const SPOT_MIN = 5;
export function spots(A, B, w, h, { skip = null, size = 8, ink = 60, flat = 12, min = SPOT_MIN } = {}) {
  const W = Math.floor(w / size); const H = Math.floor(h / size); const same = sameRows(A, B, w, h);
  // where both sides are the same nothing is missing: only squares with a row that differs are looked at, and those around them
  const differs = Uint8Array.from({ length: H }, (_, r) => { for (let y = r * size; y < (r + 1) * size; y += 1) if (!same[y] && !(skip && skip[y])) return 1; return 0; }); const near = (r) => differs[r] || differs[r - 1] || differs[r + 1];
  const range = (D) => {
    const lo = new Uint8Array(W * H).fill(255); const hi = new Uint8Array(W * H);
    for (let y = 0; y < H * size; y += 1) { if ((skip && skip[y]) || !near(Math.floor(y / size))) continue; for (let x = 0; x < W * size; x += 1) { const i = (y * w + x) * 4; const v = (D[i] * 299 + D[i + 1] * 587 + D[i + 2] * 114) / 1000; const c = Math.floor(y / size) * W + Math.floor(x / size); if (v < lo[c]) lo[c] = v; if (v > hi[c]) hi[c] = v; } }
    return { lo, hi };
  };
  const ra = range(A); const rb = range(B); const out = [];
  const around = ({ lo, hi }, cx, cy) => { let l = 255; let t = 0; for (let y = Math.max(0, cy - 1); y <= Math.min(H - 1, cy + 1); y += 1) for (let x = Math.max(0, cx - 1); x <= Math.min(W - 1, cx + 1); x += 1) { l = Math.min(l, lo[y * W + x]); t = Math.max(t, hi[y * W + x]); } return t - l; };
  for (const [kind, p, q] of [['missing', ra, rb], ['extra', rb, ra]]) {
    const hit = new Uint8Array(W * H);
    for (let y = 0; y < H; y += 1) if (differs[y]) for (let x = 0; x < W; x += 1) if (p.hi[y * W + x] - p.lo[y * W + x] >= ink && around(q, x, y) < flat) hit[y * W + x] = 1;
    for (let c = 0; c < hit.length; c += 1) {
      if (hit[c] !== 1) continue;
      const todo = [c]; hit[c] = 2; let n = 0; let [x0, x1, y0, y1] = [W, 0, H, 0];
      while (todo.length) {
        const k = todo.pop(); const x = k % W; const y = (k - x) / W; n += 1; x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y);
        for (let v = Math.max(0, y - 1); v <= Math.min(H - 1, y + 1); v += 1) for (let u = Math.max(0, x - 1); u <= Math.min(W - 1, x + 1); u += 1) if (hit[v * W + u] === 1) { hit[v * W + u] = 2; todo.push(v * W + u); }
      }
      if (n >= min) out.push({ kind, x: x0 * size, y: y0 * size, w: (x1 - x0 + 1) * size, h: (y1 - y0 + 1) * size, squares: n });
    }
  }
  return out.sort((a, b) => b.squares - a.squares);
}

/**
 * How much of the difference is only a pixel or two of height: each strip of 150 rows of ours may move by up to 2 px, and the best counts. → { pct, strips: how many are better
 * elsewhere }. A hint for a page that fails (drift.mjs), never the verdict. `reds` = what each row counts now. Pure.
 */
export function nudged(A, B, w, h, { countDiff, reds, skip = null, strip = 150, by = 2 }) {
  const row = w * 4; let n = 0; let strips = 0;
  for (let y = 0; y < h; y += strip) {
    const end = Math.min(h, y + strip); let now = 0; for (let k = y; k < end; k += 1) now += reds[k]; let best = now;
    if (now > 0.001 * w * (end - y)) for (let d = -by; d <= by; d += 1) { if (!d || y + d < 0 || end + d > h || (skip && skip.subarray(Math.max(0, y - by), end + by).some(Boolean))) continue; best = Math.min(best, countDiff(A.subarray(y * row, end * row), B.subarray((y + d) * row, (end + d) * row), null, w, end - y)); }
    n += best; if (best < now) strips += 1;
  }
  return { pct: Number(((100 * n) / (w * h)).toFixed(2)), strips };
}
/** How much of the difference, drawn red in `diff` (n pixels), lies inside these boxes of the live page, and how much of the page they cover. One that lies over a larger one counts with that. A hint, never the verdict. Pure. */
export function insideOf(diff, w, h, n, boxes, least = 40) {
  const own = []; let red = 0; let area = 0;
  for (const [x, y, bw, bh] of [...boxes].sort((p, q) => q[2] * q[3] - p[2] * p[3])) {
    const [x0, x1, y0, y1] = [Math.max(0, Math.floor(x)), Math.min(w, Math.ceil(x + bw)), Math.max(0, Math.floor(y)), Math.min(h, Math.ceil(y + bh))];
    if (bw < least || bh < least || x1 <= x0 || y1 <= y0 || own.some((o) => x0 < o[1] && o[0] < x1 && y0 < o[3] && o[2] < y1)) continue;
    own.push([x0, x1, y0, y1]); area += (x1 - x0) * (y1 - y0); for (let r = y0; r < y1; r += 1) for (let k = (r * w + x0) * 4, end = k + (x1 - x0) * 4; k < end; k += 4) if (diff[k] === 255 && !diff[k + 1] && !diff[k + 2] && diff[k + 3]) red += 1;
  }
  return n > 0 && own.length ? { share: Number((red / n).toFixed(2)), area: Number((area / (w * h)).toFixed(2)) } : null;
}
export function alignedCompare(A, B, w, HA, HB, { alignMax = 400, band = 500, maskA = null, maskB = null, countDiff }) {
  const stride = w * 4;
  const evalRows = (y0, y1, d) => {
    const s = Math.max(y0, -d); const e = Math.min(y1, HB - d); // rows whose B row exists
    if (e <= s) return (y1 - y0) * w;
    return ((s - y0) + (y1 - e)) * w + countDiff(A.subarray(s * stride, e * stride), B.subarray((s + d) * stride, (e + d) * stride), null, w, e - s);
  };
  const sa = rowSignatures(A, w, HA); const sb = rowSignatures(B, w, HB);
  const { dOf } = alignRows(sa, sb, { max: alignMax });
  const mapB = offsetMap(chooseOffsets(settleBreakpoints(offsetBreakpoints(dOf), sa, sb), HA, HB, w, evalRows), HA, HB);
  const shape = stepsOf(mapB, HA, HB);
  // B in A's coordinates; an unmatched A row is compared with itself and counted whole below
  const still = HA <= HB && mapB.every((j, i) => j === i); const moved = still ? B.subarray(0, HA * stride) : Buffer.allocUnsafe(HA * stride);
  for (let i = 0; i < HA && !still;) {
    let e = i + 1; const j = mapB[i];
    while (e < HA && (j < 0 ? mapB[e] < 0 : mapB[e] === j + (e - i))) e += 1;
    (j < 0 ? A : B).copy(moved, i * stride, (j < 0 ? i : j) * stride, (j < 0 ? e : j + (e - i)) * stride);
    i = e;
  }
  const reds = new Int32Array(HA); const all = HA > 0 ? countDiff(A, moved, null, w, HA, reds) : 0; if (reds.reduce((n, c) => n + c, 0) !== all) throw new Error('the rows do not add up to the count');
  const skip = Uint8Array.from({ length: HA }, (_, i) => ((maskA && maskA[i]) || (mapB[i] >= 0 && maskB && maskB[mapB[i]]) ? 1 : 0));
  const rowDiff = new Int32Array(HA); const rowDen = new Uint8Array(HA);
  let differing = 0; let rows = 0;
  for (let i = 0; i < HA; i += 1) {
    if (skip[i]) continue;
    const c = mapB[i] < 0 ? w : reds[i];
    rowDiff[i] = c; rowDen[i] = 1; differing += c; rows += 1;
  }
  const insAt = new Int32Array(HA + 1); // counted inserted rows per A row they precede
  for (const ins of shape.inserts) {
    let c = 0;
    for (let j = ins.j0; j < ins.j0 + ins.count; j += 1) if (!(maskB && maskB[j])) c += 1;
    insAt[ins.y] += c; differing += c * w; rows += c;
  }
  // the picture, drawn when asked for: grey = masked, red = only A has the row, a blue flag on the left edge where B has rows A lacks
  const draw = () => {
    const diff = Buffer.alloc(HA * stride); if (HA > 0) countDiff(A, moved, diff, w, HA);
    for (let i = 0; i < HA; i += 1) { const o = i * stride; if (skip[i]) diff.fill(128, o, o + stride); if (skip[i]) for (let x = 3; x < stride; x += 4) diff[o + x] = 255; else if (mapB[i] < 0) for (let x = 0; x < stride; x += 4) { diff[o + x] = 255; diff[o + x + 1] = 0; diff[o + x + 2] = 0; diff[o + x + 3] = 255; } }
    for (const ins of shape.inserts) {
      let c = 0; for (let j = ins.j0; j < ins.j0 + ins.count; j += 1) if (!(maskB && maskB[j])) c += 1;
      for (let y = ins.y; y < Math.min(HA, ins.y + Math.max(2, Math.min(c, 24))); y += 1) for (let x = 0; x < Math.min(w, 12); x += 1) { const p = y * stride + x * 4; diff[p] = 0; diff[p + 1] = 90; diff[p + 2] = 255; diff[p + 3] = 255; }
    }
    return diff;
  };
  const bands = [];
  for (let y0 = 0; y0 < HA; y0 += band) {
    const y1 = Math.min(HA, y0 + band); let num = 0; let den = 0;
    for (let y = y0; y < y1; y += 1) { num += rowDiff[y] + insAt[y] * w; den += (rowDen[y] + insAt[y]) * w; }
    if (y1 === HA) { num += insAt[HA] * w; den += insAt[HA] * w; }
    bands.push({ y0, y1, pct: den ? (100 * num) / den : 0 });
  }
  const { steps, insertedRows, deletedRows, maxOffset, totalShift } = shape;
  return { differing, rows, pct: rows ? (100 * differing) / (rows * w) : 0, steps, insertedRows, deletedRows, maxOffset, totalShift, bands, draw, moved, skip };
}

// Header step 6: the reason a candidate map is not used, or null.
export function alignVerdict(cand, unalignedPct, heightDiff) {
  if (cand.steps.length > ALIGN.maxSteps) return `implausible map: ${cand.steps.length} offset steps (limit ${ALIGN.maxSteps})`;
  const churn = cand.totalShift - Math.abs(heightDiff);
  if (churn > ALIGN.maxChurn) return `implausible map: ${churn} rows of back-and-forth shift (limit ${ALIGN.maxChurn})`;
  if (!(cand.pct < unalignedPct)) return cand.steps.length ? 'aligned number not lower than the unaligned one' : 'no offset step found';
  return null;
}

const signed = (n) => `${n < 0 ? '−' : '+'}${Math.abs(n)}`;
export function alignedLine(al, pct) {
  if (!al.used) return `aligned: ${al.pct.toFixed(2)}% = unaligned — alignment not used (${al.reason}${al.candidate ? `; candidate ${al.candidate.pct.toFixed(2)}% with ${al.candidate.steps} steps` : ''})`;
  const shown = al.steps.slice(0, 8).map((s) => `${signed(s.shift)}px at y=${s.y}`).join(', ');
  return `aligned: ${al.pct.toFixed(2)}% (unaligned ${pct.toFixed(2)}%) — ${al.steps.length} offset step${al.steps.length === 1 ? '' : 's'}: ${shown}${al.steps.length > 8 ? ', …' : ''}${al.insertedRows || al.deletedRows ? `  [${al.insertedRows} rows only in B, ${al.deletedRows} only in A — counted as differing]` : ''}`;
}

// ── The gates' pixel criterion (--offset-max; header) — its one definition, read by gate.sh through this CLI and by
// gate-all.mjs through the import. Pure: `px` is this script's --json summary (an older one without `aligned` reads
// as alignment not used).
export const OFFSETS = { px: 8, share: 0.01, shown: 6, kept: 12 };
/** The bound in px: a number as given; 'prototype' → 8; 'published' → the larger of 8 and 1 % of the origin height; null → no bound. */
export function offsetBound(spec, originHeight = 0) {
  if (spec === null || spec === undefined || spec === '') return null;
  if (spec === 'prototype') return OFFSETS.px;
  if (spec === 'published') return Math.max(OFFSETS.px, Math.round(OFFSETS.share * (Number(originHeight) || 0)));
  return Number(spec);
}
/** `−5px at y=103, −20px at y=2125, … 2 more` — at most `max` steps. */
export function offsetsText(steps, max = OFFSETS.shown) {
  const list = steps || [];
  return `${list.slice(0, max).map((s) => `${signed(s.shift)}px at y=${s.y}`).join(', ')}${list.length > max ? `, … ${list.length - max} more` : ''}`;
}
/**
 * pixelVerdict(px, { threshold, offsetMax }) → { pass, used, pct, alignedPct, totalShift, steps (≤ 12), stepCount,
 * bound, offsetsPass, offsets, reason, line }. Used: aligned % ≤ threshold AND totalShift ≤ bound (offsetMax: px |
 * 'prototype' | 'published' | null = no bound). Not used: unaligned % ≤ threshold. `reason` (null on a pass) names the
 * offsets when they alone fail, else the percentage; `offsets` is the step list as text ('' when none).
 */
export function pixelVerdict(px, { threshold = 10, offsetMax = null } = {}) {
  const al = px && px.aligned && px.aligned.used ? px.aligned : null;
  const pct = px.pct; const alignedPct = al ? al.pct : pct;
  const all = al ? al.steps || [] : []; const totalShift = al ? al.totalShift || 0 : 0;
  const originH = px.compared && Number.isFinite(px.heightDelta) ? px.compared.height + Math.max(0, px.heightDelta) : 0;
  const bound = al ? offsetBound(offsetMax, originH) : null;
  const pctPass = alignedPct <= threshold; const offsetsPass = bound === null || totalShift <= bound;
  const offsets = all.length ? `offsets: ${all.length} step(s), ${totalShift}px total — ${offsetsText(all)}${bound === null ? '' : ` (bound ${bound}px)`}` : '';
  const shown = al ? `aligned ${alignedPct}% (unaligned ${pct}%)` : `${pct}%`;
  const reason = !pctPass ? `pixel ${shown} > ${threshold}%` : !offsetsPass ? offsets : null;
  const pass = pctPass && offsetsPass;
  const head = al ? `pixel: aligned ${alignedPct.toFixed(2)}% (unaligned ${pct.toFixed(2)}%)` : `pixel: ${pct.toFixed(2)}% (alignment not used — the unaligned number rules)`;
  const line = `${head}${pctPass ? '' : ` > ${threshold}%`} → ${pass ? 'PASS' : 'FAIL'}${offsets ? ` — ${offsets}` : ''}`;
  return { pass, used: !!al, pct, alignedPct, totalShift, steps: all.slice(0, OFFSETS.kept), stepCount: all.length, bound, offsetsPass, offsets, reason, line };
}

// --text-boxes: the share of differing pixels inside the origin's text boxes
// (A's page coordinates), read off the diff image already computed over the
// overlap crop. Masked rows are skipped like everywhere else. Exported for the test.
export function textBoxPct(diff, boxes, w, h, masked) {
  let total = 0; let differing = 0;
  for (const bx of boxes) {
    const x0 = Math.max(0, Math.floor(bx.x)); const x1 = Math.min(w, Math.ceil(bx.x + bx.w));
    const y0 = Math.max(0, Math.floor(bx.y)); const y1 = Math.min(h, Math.ceil(bx.y + bx.h));
    for (let y = y0; y < y1; y += 1) {
      if (masked && masked[y]) continue;
      for (let x = x0; x < x1; x += 1) {
        total += 1;
        const i = (y * w + x) * 4;
        if (diff.data[i] === 255 && diff.data[i + 1] < 100) differing += 1;
      }
    }
  }
  return { boxes: boxes.length, pixels: total, pct: total ? (100 * differing) / total : 0 };
}

function readTextBoxes(path) {
  const raw = JSON.parse(readFileSync(path, 'utf8'));
  const list = Array.isArray(raw) ? raw : (raw.textBoxes || raw.boxes || []);
  return list.filter((b) => b && Number.isFinite(b.x) && Number.isFinite(b.y) && b.w > 0 && b.h > 0);
}

// --timeout: the compare is synchronous end to end, so the deadline lives in a
// supervising copy of this process: the parent re-spawns itself with --worker
// under run-capped and mirrors the worker's exit code (124 on the deadline).
async function supervise(timeoutSec) {
  const args = [fileURLToPath(import.meta.url), '--worker', ...process.argv.slice(2).filter((x, i, arr) => !(x === '--timeout' || arr[i - 1] === '--timeout'))];
  const code = await runCapped(process.execPath, args, { timeoutSec, label: 'pixel-compare' });
  if (code === DEADLINE_EXIT) console.error(`pixel-compare: no verdict — deadline ${timeoutSec}s exceeded (exit ${DEADLINE_EXIT}). Not a gate FAIL: re-run, or pass --timeout <s> above ${timeoutSec} for a legitimately huge capture.`);
  process.exitCode = code;
}

/** The masked rows of the live side. */
const rowsOf = (height, masks) => { const r = new Uint8Array(height); for (const m of masks) r.fill(1, Math.max(0, m.yA), Math.max(0, Math.min(height, m.yA + m.h))); return r; };

async function main() {
  const { aPath, bPath, opts } = parseArgs(process.argv);
  if (!opts.worker && opts.timeout > 0) { await supervise(opts.timeout); return; }
  const { PNG } = await import('pngjs');
  const { default: pixelmatch } = await import('pixelmatch');
  const read = (f) => { const file = readFileSync(f); return readPng(file) || PNG.sync.read(file); };
  const a = read(aPath);
  const b = read(bPath);
  const w = Math.min(a.width, b.width);
  const h = Math.min(a.height, b.height);
  const heightDelta = a.height - b.height;
  const stem = opts.out.replace(/\.png$/i, '');
  mkdirSync(dirname(opts.out), { recursive: true });

  // Full-height, width-cropped sides; the overlap compare reads their first h rows.
  const fa = cropWidth(a, w); const fb = cropWidth(b, w);
  const countDiff = stretchDiff(pixelmatch, { threshold: opts.pmThreshold, tint: opts.tint, opaque: opaqueOf(fa.data) && opaqueOf(fb.data) });
  // --leave: one flat colour at its own place on each side; the total stays the whole page's, so nothing else weighs more or less
  const leave = (img, height, l, y0, saved) => { const x0 = Math.min(w, l.x); const x1 = Math.min(w, l.x + l.w); for (let y = y0; y < Math.min(height, y0 + l.h); y += 1) { const at = (y * w + x0) * 4; const to = (y * w + x1) * 4; if (saved) saved.push([img, at, Buffer.from(img.subarray(at, to))]); img.fill(128, at, to); } };
  for (const l of opts.leaves) { leave(fa.data, a.height, l, l.yA); leave(fb.data, b.height, l, l.yB); }
  // --align runs first: it needs each side masked at its OWN rows, and the union painted below is a superset.
  let cand = null;
  if (opts.align) {
    const maskA = new Uint8Array(a.height); const maskB = new Uint8Array(b.height);
    for (const mk of opts.masks) {
      for (let y = Math.max(0, mk.yA); y < Math.min(a.height, mk.yA + mk.h); y += 1) { maskA[y] = 1; fa.data.fill(128, y * w * 4, (y + 1) * w * 4); }
      for (let y = Math.max(0, mk.yB); y < Math.min(b.height, mk.yB + mk.h); y += 1) { maskB[y] = 1; fb.data.fill(128, y * w * 4, (y + 1) * w * 4); }
    }
    cand = alignedCompare(fa.data, fb.data, w, a.height, b.height, { alignMax: opts.alignMax, band: opts.band, maskA, maskB, countDiff });
  }

  const ca = { data: fa.data.subarray(0, h * w * 4) };
  const cb = { data: fb.data.subarray(0, h * w * 4) };
  // --mask: neutralise authored-volatile row bands. The masked rows are painted
  // one flat colour on BOTH sides (so they can never differ) and removed from the
  // denominator. When yA ≠ yB the UNION of both row ranges is masked on both
  // sides — masking each side at its own offset would compare grey against real
  // content on the other side and manufacture a false diff.
  const masked = new Uint8Array(h); const under = []; // rows painted for the overlap only: the aligned picture is drawn without
  for (const mk of opts.masks) {
    for (const y0 of [mk.yA, mk.yB]) for (let y = Math.max(0, y0); y < Math.min(h, y0 + mk.h); y += 1) masked[y] = 1;
  }
  let maskedRows = 0;
  for (let y = 0; y < h; y += 1) {
    if (!masked[y]) continue;
    maskedRows += 1;
    for (const img of [ca, cb]) { if (cand) under.push([img.data, y * w * 4, Buffer.from(img.data.subarray(y * w * 4, (y + 1) * w * 4))]); img.data.fill(128, y * w * 4, (y + 1) * w * 4); }
  }
  for (const l of opts.leaves) if (l.yA !== l.yB) { leave(ca.data, h, l, l.yB, cand && under); leave(cb.data, h, l, l.yA, cand && under); }
  const reds = new Int32Array(h); const n = countDiff(ca.data, cb.data, null, w, h, reds);
  const draw = () => { const diff = { width: w, height: h, data: Buffer.alloc(w * h * 4) }; countDiff(ca.data, cb.data, diff.data, w, h); return diff; };
  const denom = w * (h - maskedRows);
  const pct = denom > 0 ? (100 * n) / denom : 0;

  // Per-band breakdown: count pixelmatch's red diff pixels (anti-aliased
  // pixels are drawn yellow and are NOT counted — matches pixelmatch's own count).
  const bands = [];
  for (let y0 = 0; y0 < h; y0 += opts.band) {
    const hh = Math.min(opts.band, h - y0);
    let count = 0;
    for (let y = y0; y < y0 + hh; y += 1) count += reds[y];
    bands.push({ y0, y1: y0 + hh, pct: (100 * count) / (w * hh) });
  }

  // --align: the candidate is used only when it is plausible and LOWER; otherwise the aligned figures are the overlap ones.
  let aligned = null;
  if (cand) {
    const reason = alignVerdict(cand, pct, b.height - a.height);
    const r1 = (x) => Number(x.toFixed(1));
    if (reason) {
      rmSync(alignedPathOf(stem), { force: true }); // an earlier run's aligned picture is not this run's
      aligned = { used: false, pct: Number(pct.toFixed(2)), differingPixels: n, compared: { width: w, height: h, mode: 'overlap' }, steps: [], maxOffset: 0, totalShift: 0, insertedRows: 0, deletedRows: 0, bands: bands.map((x) => ({ y0: x.y0, y1: x.y1, pct: r1(x.pct), unaligned: r1(x.pct) })), diff: null, reason, candidate: { pct: Number(cand.pct.toFixed(2)), steps: cand.steps.length, totalShift: cand.totalShift } };
    } else {
      const alignedOut = alignedPathOf(stem);
      aligned = { used: true, pct: Number(cand.pct.toFixed(2)), differingPixels: cand.differing, compared: { width: w, height: cand.rows, mode: 'aligned' }, steps: cand.steps, maxOffset: cand.maxOffset, totalShift: cand.totalShift, insertedRows: cand.insertedRows, deletedRows: cand.deletedRows, bands: cand.bands.map((x, i) => ({ y0: x.y0, y1: x.y1, pct: r1(x.pct), unaligned: bands[i] && bands[i].y1 === x.y1 ? r1(bands[i].pct) : null })), diff: alignedOut, reason: null };
    }
  }

  // --offset-max: the gates' criterion (pixelVerdict) decides; else the chosen number against the threshold.
  const round2 = (x) => Number(x.toFixed(2));
  const crit = opts.offsetMax === null ? null : pixelVerdict({ pct: round2(pct), heightDelta, compared: { width: w, height: h }, aligned }, { threshold: opts.threshold, offsetMax: opts.offsetMax });
  const pass = crit ? crit.pass : (opts.verdict === 'aligned' ? aligned.pct : pct) <= opts.threshold;
  // Auxiliary number (never the verdict — header): --text-boxes text-only %.
  const text = opts.textBoxes ? textBoxPct(draw(), readTextBoxes(opts.textBoxes), w, h, masked) : null;
  const inked = !opts.spots ? null : aligned && aligned.used ? spots(fa.data, cand.moved, w, a.height, { skip: cand.skip }) : spots(ca.data, cb.data, w, h, { skip: masked });
  const moved = opts.spots && !pass && !(aligned && aligned.used) ? (() => { try { return nudged(ca.data, cb.data, w, h, { countDiff, reds, skip: masked }); } catch { return null; } })() : null; // a hint ends no comparison
  let drawings = null; let recoloured = []; if (opts.drawings) try {
    const [there, here] = opts.drawings.map((f) => JSON.parse(readFileSync(f, 'utf8'))); const base = join(dirname(opts.drawings[0]), 'baseline.json'); const m = await import('./drawings.mjs');
    if (here.drawings) drawings = m.otherDrawings({ data: fa.data, width: w, height: a.height }, { data: fb.data, width: w, height: b.height }, m.liveDrawings(there, existsSync(base) ? JSON.parse(readFileSync(base, 'utf8')).moves || [] : []), here.drawings, { steps: aligned && aligned.used ? aligned.steps : [], skip: rowsOf(a.height, opts.masks) });
    if (drawings) { recoloured = drawings.filter((d) => d.recoloured); drawings = drawings.filter((d) => !d.recoloured); }
  } catch (e) { console.error(`the drawings were not compared: ${e.message.split('\n')[0]}`); }
  let failing = null; let pictures = null; const summary = () => JSON.stringify({ a: aPath, b: bPath, compared: { width: w, height: h, mode: 'overlap' }, heightDelta, differingPixels: n, pct: Number(pct.toFixed(2)), threshold: opts.threshold, pass, diff: opts.out, masks: opts.masks, maskedRows, ...(opts.leaves.length ? { leaves: opts.leaves } : {}), textPct: text ? Number(text.pct.toFixed(2)) : null, textBoxes: text ? text.boxes : null, textPixels: text ? text.pixels : null, bands: bands.map((x) => ({ ...x, pct: Number(x.pct.toFixed(1)) })), ...(moved ? { nudged: moved } : {}), ...(inked ? { spots: inked.slice(0, 12), spotCount: inked.length } : {}), ...(failing ? { failing } : {}), ...(pictures ? { pictures } : {}), ...(drawings && drawings.length ? { drawings } : {}), ...(recoloured.length ? { recoloured } : {}), ...(aligned ? { verdict: opts.verdict, aligned } : {}), ...(crit ? { offsets: { bound: crit.bound, totalShift: crit.totalShift, pass: crit.offsetsPass }, reason: crit.reason } : {}) }, null, 2);
  // the pictures, for whoever looks for the cause. --no-pass-picture: gate-all deletes those of a page that passes, so they are not drawn
  if (opts.passPicture || !pass || (inked && inked.length) || (drawings && drawings.length) || Math.abs(heightDelta) > 0.01 * a.height) {
    const save = async (file, height, data, base) => writeFileSync(file, await writePng(PNG, { width: w, height, data: finishPicture(data, base, w, height) }));
    const plain = draw().data; await save(opts.out, h, plain, ca.data); let shown = plain;
    if (aligned && aligned.used) { for (const [to, at, bytes] of under.reverse()) bytes.copy(to, at); shown = cand.draw(); await save(aligned.diff, a.height, shown, fa.data); }
    if (opts.pictures && !pass) try { const { livePictures } = await import('./picture-size.mjs'); const lined = !!(aligned && aligned.used); pictures = insideOf(shown, w, lined ? a.height : h, lined ? cand.differing : n, livePictures(JSON.parse(readFileSync(opts.pictures, 'utf8'))).map((p) => p.box)); } catch { pictures = null; } // a hint ends no comparison
    if (opts.failingRows && !pass) failing = keepRows(join(dirname(opts.out), FAILING), { live: fa.data, ours: aligned && aligned.used ? cand.moved : fb.data, diff: shown, w, bands: aligned && aligned.used ? cand.bands : bands, limit: opts.threshold });
  } else for (const f of [opts.out, alignedPathOf(stem)]) rmSync(f, { force: true });
  if (opts.failingRows && pass) dropRows(join(dirname(opts.out), FAILING));
  if (opts.jsonOut) writeFileSync(opts.jsonOut, `${summary()}\n`);
  if (opts.json) {
    console.log(summary());
  } else {
    console.log(`A ${a.width}x${a.height}  B ${b.width}x${b.height}  → compare ${w}x${h}, height delta ${heightDelta}px`);
    if (Math.abs(heightDelta) > 8) console.log(`  ⚠ height delta ${heightDelta}px — overlap-crop hides the tail; fix heights before trusting the %`);
    console.log(`differing pixels: ${n} / ${denom} = ${pct.toFixed(2)}%  (threshold ${opts.threshold}%) → ${pass ? 'PASS' : 'FAIL'}${maskedRows ? `  [MASKED ${maskedRows} rows: ${opts.masks.map((m) => `${m.yA}:${m.h}${m.yB !== m.yA ? `@${m.yB}` : ''}`).join(', ')} — authored-volatile, excluded]` : ''}`);
    if (aligned) console.log(`${alignedLine(aligned, pct)}${opts.verdict === 'aligned' ? '  [verdict on the aligned number]' : ''}`);
    if (crit) console.log(crit.line);
    if (text) console.log(`  text-boxes only: ${text.pct.toFixed(2)}% over ${text.boxes} boxes / ${text.pixels} px — auxiliary (#125 D4)`);
    console.log(`diff image: ${opts.out}${aligned && aligned.used ? `  aligned: ${aligned.diff}` : ''}`);
    const ab = aligned && aligned.used ? aligned.bands : null;
    for (let i = 0; i < Math.max(bands.length, ab ? ab.length : 0); i += 1) {
      const bd = bands[i]; const al = ab && ab[i];
      const y0 = bd ? bd.y0 : al.y0; const y1 = al && (!bd || al.y1 > bd.y1) ? al.y1 : bd.y1;
      console.log(`  y ${String(y0).padStart(6)}–${y1}: ${bd ? `${bd.pct.toFixed(1)}%` : '—'}${bd && bd.pct > 15 ? '  ◄◄ hot band' : ''}${al ? `  aligned ${al.pct.toFixed(1)}%${al.pct > 15 ? '  ◄◄ still differs' : ''}` : ''}`);
    }
  }
  // Never process.exit() here — see the header: forcing exit after the compare
  // hung Node's platform shutdown; the loop has nothing left and drains at once.
  process.exitCode = pass ? 0 : 2;
}

// Main-module guard by real path: the contract test imports textBoxPct without running a compare.
function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && fileURLToPath(import.meta.url) === safeRealpath(process.argv[1])) {
  main().catch((e) => { console.error(`pixel-compare error: ${e.message}`); process.exit(1); });
}
