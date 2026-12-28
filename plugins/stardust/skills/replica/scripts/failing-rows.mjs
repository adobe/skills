/* eslint-disable max-len, no-bitwise, object-curly-newline, no-restricted-syntax */
/**
 * skills/replica/scripts/failing-rows.mjs — the rows of a page that fail, as one small picture that stays: live | ours | difference.
 *
 * The pictures of a check are large and stay on the machine that took them; who looks for a cause later has only numbers. So a comparison that
 * fails also writes `failing.jpg` beside its pixel.json: the ROWS rows that differ most, in the order of the page, reduced to at most COLUMN px a side.
 * pixel.json names them (`failing`: rows [y0, y1], each side's width and the factor). The last check of a page and width only: the next one replaces
 * it, a pass removes it. All of a project together stay within KEPT bytes, the oldest go first. It decides nothing: whatever goes wrong here is
 * said on stderr, never by an exit code. JPEG: half the size of the smallest PNG of the same rows, and the rule that keeps gate PNGs out of a
 * repository lets it in.
 */
import { existsSync, readdirSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const FILE = 'failing.jpg'; export const ROWS = 8; export const COLUMN = 720; export const KEPT = 8e6; const GAP = 8; const QUALITY = 60;

/** The rows to keep: over the limit, the worst first, given back in page order. Pure. */
export const worstRows = (bands, limit, most = ROWS) => (bands || []).filter((b) => b.pct > limit).sort((a, b) => b.pct - a.pct).slice(0, most).sort((a, b) => a.y0 - b.y0);

/** RGBA sides of the same width and at least the rows' height, and the drawn difference (red = differs) → { width, height, data: RGB, scale, column }. Pure. */
export function sheet({ live, ours, diff, w, rows }) {
  const k = Math.ceil(w / COLUMN); const cw = Math.floor(w / k); const width = 3 * cw + 2 * GAP; const high = rows.map((r) => Math.floor((r.y1 - r.y0) / k)); const height = high.reduce((n, x) => n + x + GAP, -GAP); const data = Buffer.alloc(width * height * 3, 255); let at = 0;
  rows.forEach((r, i) => {
    for (let y = 0; y < high[i]; y += 1) for (let x = 0; x < cw; x += 1) [live, ours, diff].forEach((from, side) => {
      let R = 0; let G = 0; let B = 0; let red = false; const o = ((at + y) * width + side * (cw + GAP) + x) * 3;
      for (let j = 0; j < k; j += 1) for (let l = 0, p = ((r.y0 + y * k + j) * w + x * k) * 4; l < k; l += 1, p += 4) { R += from[p]; G += from[p + 1]; B += from[p + 2]; red = red || (side === 2 && from[p] === 255 && from[p + 1] < 100 && from[p + 2] < 100); }
      if (red) { data[o] = 255; data[o + 1] = 0; data[o + 2] = 0; } else { data[o] = R / (k * k); data[o + 1] = G / (k * k); data[o + 2] = B / (k * k); } // a thin line of the difference stays visible
    });
    at += high[i] + GAP;
  });
  return { width, height, data, scale: k, column: cw };
}

// ── JPEG (baseline, no subsampling, the standard's example tables) ───────────────────────────────────────────────────
const ZIG = [0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21, 28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61, 54, 47, 55, 62, 63];
const LUMA = [16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29, 51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121, 120, 101, 72, 92, 95, 98, 112, 100, 103, 99];
const CHROMA = LUMA.map((_, i) => [[17, 18, 24, 47], [18, 21, 26, 66], [24, 26, 56, 99], [47, 66, 99, 99]][i >> 3]?.[i & 7] ?? 99);
const DC = [[0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0], [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]];
const AC = [[0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 125], [...Buffer.from('01020300041105122131410613516107227114328191a1082342b1c11552d1f02433627282090a161718191a25262728292a3435363738393a434445464748494a535455565758595a636465666768696a737475767778797a838485868788898a92939495969798999aa2a3a4a5a6a7a8a9aab2b3b4b5b6b7b8b9bac2c3c4c5c6c7c8c9cad2d3d4d5d6d7d8d9dae1e2e3e4e5e6e7e8e9eaf1f2f3f4f5f6f7f8f9fa', 'hex')]];
const codes = ([bits, vals]) => { const out = []; let code = 0; let k = 0; bits.forEach((n, i) => { for (let j = 0; j < n; j += 1) { out[vals[k]] = [code, i + 1]; code += 1; k += 1; } code <<= 1; }); return out; };
const COS = Array.from({ length: 64 }, (_, i) => (i >> 3 ? 0.5 : Math.SQRT1_2 / 2) * Math.cos((((i & 7) * 2 + 1) * (i >> 3) * Math.PI) / 16)); // [frequency][place]
/** { width, height, data: RGB } → the JPEG file. Pure. */
export function writeJpeg({ width, height, data }, quality = QUALITY) {
  const f = quality < 50 ? 5000 / quality : 200 - 2 * quality; const [qy, qc] = [LUMA, CHROMA].map((t) => t.map((v) => Math.min(255, Math.max(1, Math.floor((v * f + 50) / 100))))); const dc = codes(DC); const ac = codes(AC);
  const part = (mark, body) => { const head = Buffer.from([0xff, mark, 0, 0]); head.writeUInt16BE(body.length + 2, 2); return Buffer.concat([head, Buffer.from(body)]); };
  const head = [Buffer.from([0xff, 0xd8]), part(0xe0, [74, 70, 73, 70, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]), part(0xdb, [0, ...ZIG.map((z) => qy[z]), 1, ...ZIG.map((z) => qc[z])]),
    part(0xc0, [8, height >> 8, height & 255, width >> 8, width & 255, 3, 1, 0x11, 0, 2, 0x11, 1, 3, 0x11, 1]), part(0xc4, [0, ...DC.flat(), 0x10, ...AC.flat()]), part(0xda, [3, 1, 0, 2, 0, 3, 0, 0, 63, 0])];
  let out = Buffer.alloc(1 << 20); let n = 0; let acc = 0; let have = 0; const last = [0, 0, 0]; const block = new Float32Array(64); const half = new Float32Array(64);
  const put = (code, bits) => { acc = (acc << bits) | code; have += bits; while (have >= 8) { const b = (acc >> (have - 8)) & 255; out[n] = b; n += 1; if (b === 255) { out[n] = 0; n += 1; } have -= 8; } acc &= (1 << have) - 1; };
  const number = (v, table, run) => { const a = Math.abs(v); const size = 32 - Math.clz32(a); put(...table[(run << 4) | size]); if (size) put(v < 0 ? v + (1 << size) - 1 : v, size); };
  for (let y = 0; y < height; y += 8) for (let x = 0; x < width; x += 8) {
    if (out.length - n < 4096) { const more = Buffer.alloc(out.length * 2); out.copy(more); out = more; }
    for (let c = 0; c < 3; c += 1) {
      for (let i = 0; i < 64; i += 1) { const p = (Math.min(height - 1, y + (i >> 3)) * width + Math.min(width - 1, x + (i & 7))) * 3; const r = data[p]; const g = data[p + 1]; const b = data[p + 2]; block[i] = c === 0 ? 0.299 * r + 0.587 * g + 0.114 * b - 128 : c === 1 ? -0.168736 * r - 0.331264 * g + 0.5 * b : 0.5 * r - 0.418688 * g - 0.081312 * b; } // eslint-disable-line no-nested-ternary
      for (let i = 0; i < 64; i += 1) { let s = 0; for (let j = 0; j < 8; j += 1) s += block[(i & 56) + j] * COS[(i & 7) * 8 + j]; half[i] = s; }
      const q = c ? qc : qy; let run = 0;
      for (let k = 0; k < 64; k += 1) {
        const z = ZIG[k]; let s = 0; for (let j = 0; j < 8; j += 1) s += half[j * 8 + (z & 7)] * COS[(z & 56) + j]; const v = Math.round(s / q[z]);
        if (!k) { number(v - last[c], dc, 0); last[c] = v; } else if (!v) run += 1; else { for (; run > 15; run -= 16) put(...ac[0xf0]); number(v, ac, run); run = 0; }
      }
      if (run) put(...ac[0]);
    }
  }
  if (have) put((1 << (8 - have)) - 1, 8 - have);
  return Buffer.concat([...head, out.subarray(0, n), Buffer.from([0xff, 0xd9])]);
}

/** No picture any more, or it stays: never an error. */
export const dropRows = (file) => { try { rmSync(file, { force: true }); } catch { /* it stays */ } };
/** Writes `file` and → what pixel.json says about it; without failing rows, or when it goes wrong: null, and no file. */
export function keepRows(file, { live, ours, diff, w, bands, limit }) {
  try {
    const rows = worstRows(bands, limit); if (!rows.length) { dropRows(file); return null; }
    const s = sheet({ live, ours, diff, w, rows }); const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, writeJpeg(s)); renameSync(tmp, file);
    return { file: FILE, columns: 'live | ours | difference', rows: rows.map((r) => [r.y0, r.y1]), of: worstRows(bands, limit, Infinity).length, scale: s.scale, column: s.column };
  } catch (e) { dropRows(file); console.error(`the failing rows were not kept as a picture: ${e.message}`); return null; }
}

/** All of a project within `most` bytes: `root` is the gates folder (<table>/<page>/failing.jpg). The oldest go. → how many went. */
export function trimRows(root, most = KEPT) {
  try {
    const all = readdirSync(root).flatMap((t) => { try { return readdirSync(join(root, t)).map((s) => join(root, t, s, FILE)).filter((f) => existsSync(f)); } catch { return []; } }).map((f) => { const s = statSync(f); return { f, size: s.size, at: s.mtimeMs }; }).sort((a, b) => b.at - a.at);
    let sum = 0; let gone = 0; for (const x of all) { sum += x.size; if (sum > most) { rmSync(x.f, { force: true }); gone += 1; } } return gone;
  } catch { return 0; } // another check is at the same files, or there are none
}
