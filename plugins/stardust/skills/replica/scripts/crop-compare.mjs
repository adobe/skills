#!/usr/bin/env node
/**
 * skills/replica/scripts/crop-compare.mjs
 *
 * Per-region crop gate for the stardust:replica source-fidelity loop and
 * deploy Step 10: pixelmatch a y-band of two stitched full-page captures
 * (produced by stitch-shot.mjs). Built for CHROME parity (#115): the
 * full-page bar (≤10%) dilutes the header/footer — they are a small share
 * of page pixels but carry disproportionate visual weight and repeat on
 * every page of a rollout. Two field runs shipped "green" pages whose
 * chrome measured only 93–97% match; cropped, the defects are unmissable.
 *
 * Usage:
 *   node skills/replica/scripts/crop-compare.mjs <a.png> <b.png> [options]
 *     --y <px>        band top in image A                    (default 0)
 *     --height <px>   band height (required; e.g. the nav height, or the
 *                     footer height with --y <docHeight-footerHeight>)
 *     --y-b <px>      band top in image B when the two sides carry a small
 *                     doc-height delta (default: --y). A ±1px offset delta
 *                     otherwise contaminates a footer crop with a false
 *                     full-band diff — align each side to ITS band first.
 *     --out <path>    diff PNG              (default stardust/.work/crop-diff.png — never the project root, which is served)
 *     --threshold <pct>  pass bar; exit 2 above it           (default 2)
 *     --pm-threshold <n> pixelmatch per-pixel color threshold (default 0.1)
 *     --json          machine-readable summary on stdout
 *     --strip <path>  also write the bands side by side (A | B [| C]) — the
 *                     evidence image for an inconsistency-register entry
 *                     (replica target breakpoints: source | before | after)
 *     --box <x,y,w,h> b is a picture FILE (png, webp, jpg, svg) that is to stand in this area of a: it is drawn at that size
 *                     by the browser and compared with the area, one px beside counts as the same. For a drawing kept as a
 *                     picture, before it is uploaded. --background <css> where the picture is see-through (default white)
 *     --c <c.png>     third column for --strip; --y-c <px> its band top
 *                     (default: --y-b). Never part of the diff or the verdict.
 *
 *   Also prints the diff TEXTURE (share of differing pixels with ≥5 differing
 *   neighbours): thin-edge = glyph-antialiasing noise, thick = blocks/bands.
 *   Reported only — it never changes the exit code (see the gate doc, pass bar
 *   item 5, for the glyph-dense alternative pass it supports).
 *
 * Example (header band, then footer band with per-side offsets):
 *   node skills/replica/scripts/crop-compare.mjs live.png proto.png \
 *     --y 0 --height 120 --out gates/home-1440/chrome-header-diff.png
 *   node skills/replica/scripts/crop-compare.mjs live.png proto.png \
 *     --y 8840 --y-b 8846 --height 400 --out gates/home-1440/chrome-footer-diff.png
 *
 *   A drawing's file against the frozen live picture:
 *   node skills/replica/scripts/crop-compare.mjs stardust/replica/gates/all-1440/home/baseline.png card.webp \
 *     --box 117,1181,560,477 --threshold 1
 *
 * Requires: pixelmatch, pngjs (project devDependencies — same as
 * pixel-compare.mjs); playwright with --box. Exit codes: 0 under threshold, 1 error, 2 over
 * threshold (gate FAIL).
 */
import fs from 'node:fs';
import path from 'node:path';
import { PNG } from 'pngjs';
import pixelmatch from 'pixelmatch';
import { readFileSync } from 'node:fs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

// --help prints this file's usage header, so an agent never reads the source to learn the flags.
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
  process.exit(0);
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i !== -1 ? process.argv[i + 1] : fallback;
}

const positional = [];
for (let i = 2; i < process.argv.length; i += 1) {
  const t = process.argv[i];
  if (t.startsWith('--')) { if (t !== '--json') i += 1; continue; }
  positional.push(t);
}
const [fileA, fileB] = positional;
const box = arg('box', null) ? arg('box').split(',').map((v) => Math.round(Number(v))) : null;
if (box && (box.length !== 4 || !box.every(Number.isFinite) || box[2] < 1 || box[3] < 1)) { console.error('crop-compare error: --box wants x,y,width,height'); process.exit(1); }
const h = box ? box[3] : Number(arg('height', NaN));
const y0 = box ? 0 : Number(arg('y', 0));
const y1 = box ? 0 : Number(arg('y-b', y0));
const out = arg('out', 'stardust/.work/crop-diff.png');
const bar = Number(arg('threshold', 2));
const pmThreshold = Number(arg('pm-threshold', 0.1));
const asJson = process.argv.includes('--json');
const strip = arg('strip', null);
const fileC = arg('c', null);
const y2 = Number(arg('y-c', y1));

if (!fileA || !fileB || (!box && !(h > 0))) {
  console.error('usage: crop-compare.mjs <a.png> <b.png> --height <px> | --box <x,y,w,h> [--y <px>] [--y-b <px>] [--out diff.png] [--threshold pct]');
  process.exit(1);
}

/** A picture of the live page that only its small copy is there of (live-pictures.mjs, large sites) is there again. */
const livePicture = async (f) => (fs.existsSync(f) ? f : (await import('./live-pictures.mjs')).picture(f));
/** The picture file as the page would show it: at the area's size. */
async function drawn(file, [, , bw, bh]) {
  const { newContext, openBrowser } = await import(['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => fs.existsSync(u)).href);
  const type = { '.svg': 'image/svg+xml', '.jpg': 'image/jpeg' }[path.extname(file).toLowerCase()] || `image/${path.extname(file).slice(1).toLowerCase()}`;
  const src = `data:${type};base64,${fs.readFileSync(file).toString('base64')}`; const browser = await openBrowser({ mode: 'chrome' });
  try {
    const page = await (await newContext(browser, { viewport: { width: bw, height: bh } })).newPage(); await page.setContent(`<body style="margin:0;background:${arg('background', '#fff')}"><img style="display:block;width:${bw}px;height:${bh}px"></body>`);
    const ok = await page.evaluate((u) => { const i = document.images[0]; i.src = u; return i.decode().then(() => true, () => false); }, src); if (!ok) throw new Error(`${file} is no picture the browser can draw`);
    return PNG.sync.read(await page.screenshot());
  } finally { await browser.close(); }
}
/** The area of the live picture, at the place (it may begin one px beside) where it is nearest to the drawing. */
function nearest(live, own, [x, y, bw, bh]) {
  let best = null;
  for (const [dx, dy] of [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]) {
    if (x + dx < 0 || y + dy < 0 || x + dx + bw > live.width || y + dy + bh > live.height) continue;
    const c = new PNG({ width: bw, height: bh }); PNG.bitblt(live, c, x + dx, y + dy, bw, bh, 0, 0); const off = pixelmatch(c.data, own.data, null, bw, bh, { threshold: pmThreshold }); if (!best || off < best.off) best = { off, c };
  }
  if (!best) throw new Error(`the area ${x},${y},${bw},${bh} is outside ${fileA} (${live.width} × ${live.height})`);
  return best.c;
}

let A;
let B;
let C = null;
try {
  A = PNG.sync.read(fs.readFileSync(await livePicture(fileA)));
  if (box) { B = await drawn(fileB, box); A = nearest(A, B, box); } else B = PNG.sync.read(fs.readFileSync(fileB));
  if (strip && fileC) C = PNG.sync.read(fs.readFileSync(fileC));
} catch (e) {
  console.error(`crop-compare error: ${e.message}`);
  process.exit(1);
}
const w = Math.min(A.width, B.width, C ? C.width : Infinity);
for (const [img, y, name] of [[A, y0, fileA], [B, y1, fileB], ...(C ? [[C, y2, fileC]] : [])]) {
  if (y + h > img.height) {
    console.error(`crop-compare error: band y ${y}+${h} exceeds ${name} height ${img.height}`);
    process.exit(1);
  }
}

const crop = (img, y) => {
  const c = new PNG({ width: w, height: h });
  PNG.bitblt(img, c, 0, y, w, h, 0, 0);
  return c;
};
const ca = crop(A, y0);
const cb = crop(B, y1);
const diff = new PNG({ width: w, height: h });
const n = pixelmatch(ca.data, cb.data, diff.data, w, h, { threshold: pmThreshold });
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, PNG.sync.write(diff));
if (strip) {
  const cols = C ? [ca, cb, crop(C, y2)] : [ca, cb];
  const GAP = 16;
  const s = new PNG({ width: cols.length * w + (cols.length - 1) * GAP, height: h });
  s.data.fill(255);
  cols.forEach((c, k) => PNG.bitblt(c, s, 0, 0, w, h, k * (w + GAP), 0));
  fs.writeFileSync(strip, PNG.sync.write(s));
}

// Diff TEXTURE — separates glyph-antialiasing noise from real misalignment.
// A differing pixel is "thick" when ≥5 of its 8 neighbours also differ: blocks,
// bands and shifted shapes are thick; per-glyph antialiasing between two font
// rasterisations (a hinted licensed face vs a self-hosted webfont) is thin —
// numerically identical family/size/weight/colour/pitch/position can still
// bottom out at ~5% pixel diff on a ~50-link footer. The share is REPORTED,
// never used to pass: the alternative pass (source-fidelity-gate.md § Pass bar,
// item 5 — glyph-dense regions) also needs chrome-parity.mjs quiet for the
// region and a logged residual carrying both artifacts.
const isRed = (x, y) => { if (x < 0 || y < 0 || x >= w || y >= h) return false; const i = (y * w + x) * 4; return diff.data[i] === 255 && diff.data[i + 1] < 100; };
let thick = 0;
for (let y = 0; y < h; y += 1) {
  for (let x = 0; x < w; x += 1) {
    if (!isRed(x, y)) continue;
    let k = 0;
    for (let dy = -1; dy <= 1; dy += 1) for (let dx = -1; dx <= 1; dx += 1) if ((dx || dy) && isRed(x + dx, y + dy)) k += 1;
    if (k >= 5) thick += 1;
  }
}
const thickPct = n ? (thick / n) * 100 : 0;
const texture = n === 0 ? 'none' : thickPct <= 15 ? 'thin-edge (glyph-antialiasing texture)' : thickPct >= 40 ? 'thick (blocks/bands — misalignment or missing paint)' : 'mixed';

const pct = (n / (w * h)) * 100;
const pass = pct <= bar;
if (asJson) {
  console.log(JSON.stringify({
    a: fileA, b: fileB, y: y0, yB: y1, height: h, width: w,
    diffPixels: n, diffPct: +pct.toFixed(2), matchPct: +(100 - pct).toFixed(2),
    threshold: bar, pass, diffImage: out, ...(strip ? { strip } : {}),
    texture: { thickPct: +thickPct.toFixed(1), label: texture },
  }));
} else {
  console.log(`crop y${y0}${y1 !== y0 ? `/y${y1}` : ''}+${h}: ${n} px = ${pct.toFixed(2)}% diff → match ${(100 - pct).toFixed(2)}% — ${pass ? 'PASS' : `FAIL (bar ${bar}%)`}`);
  if (n) console.log(`  texture: ${thickPct.toFixed(1)}% thick → ${texture}${!pass && thickPct <= 15 ? ' — glyph-dense region? run chrome-parity.mjs; if it is quiet, log as a justified residual (gate doc § Pass bar, item 5)' : ''}`);
}
process.exit(pass ? 0 : 2);
