/**
 * skills/replica/scripts/png-fast.mjs — full-page pictures in and out of PNG, for the comparison and the capture.
 *
 * A stitched page is up to 65,000 rows high. pngjs tries five filters on every byte it writes and keeps a picture twice while it reads one: seconds
 * and hundreds of MB for each. Here every row is written as its difference to the one above, compressed lightly: the same pixels, a file
 * about a sixth larger. Pure: pngjs comes in as an argument and does whatever this file does not (other bit depths, interlacing, palettes).
 */
/* eslint-disable max-len, no-restricted-syntax, object-curly-newline, no-bitwise, brace-style */
import * as zlib from 'node:zlib';

const LOW = 0x7f7f7f7f; const HIGH = 0x80808080; // four bytes at once, no carry from one into the next
/** A PNG of 8 bits a channel without interlacing → { width, height, data } as pngjs reads it, in a third of its time and half its memory. Anything else, or anything odd: null, for pngjs to read or to refuse. */
export function readPng(file) {
  if (file.length < 33 || file.readUInt32BE(0) !== 0x89504e47 || file.toString('latin1', 12, 16) !== 'IHDR') return null;
  const width = file.readUInt32BE(16); const height = file.readUInt32BE(20); const n = { 2: 3, 6: 4 }[file[25]]; if (!n || file[24] !== 8 || file[26] || file[27] || file[28] || !width || !height) return null;
  const parts = []; let ended = false;
  for (let p = 8; p + 12 <= file.length && !ended;) { const len = file.readUInt32BE(p); const type = file.toString('latin1', p + 4, p + 8); if (p + 12 + len > file.length || type === 'tRNS') return null; if (type === 'IDAT') parts.push(file.subarray(p + 8, p + 8 + len)); ended = type === 'IEND'; p += 12 + len; }
  if (!ended) return null;
  const stride = width * n; const size = height * (stride + 1); let raw; try { raw = zlib.inflateSync(parts.length === 1 ? parts[0] : Buffer.concat(parts), { chunkSize: size + 64 }); } catch { return null; }
  if (raw.length !== size || raw.byteOffset % 4) return null;
  // each row moves up over the filter bytes before it and is undone there: no second copy of the picture
  const words = stride >> 2;
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (stride + 1)]; const o = y * stride; const up = o - stride; const end = o + stride; raw.copy(raw, o, y * (stride + 1) + 1, (y + 1) * (stride + 1)); if (filter > 4) return null;
    if (filter === 1) { for (let i = o + n; i < end; i += 1) raw[i] += raw[i - n]; } else if (filter === 2 && y) {
      if (stride % 4 === 0) { // four bytes at once
        const row = new Uint32Array(raw.buffer, raw.byteOffset + o, words); const above = new Uint32Array(raw.buffer, raw.byteOffset + up, words);
        for (let i = 0; i < words; i += 1) { const a = row[i]; if (a === 0) row[i] = above[i]; else { const b = above[i]; row[i] = ((a & LOW) + (b & LOW)) ^ ((a ^ b) & HIGH); } }
      } else for (let i = o; i < end; i += 1) raw[i] += raw[i - stride];
    } else if (filter === 3) { for (let i = o; i < end; i += 1) raw[i] += ((i < o + n ? 0 : raw[i - n]) + (y ? raw[i - stride] : 0)) >> 1; } else if (filter === 4) {
      for (let i = o; i < end; i += 1) {
        const a = i < o + n ? 0 : raw[i - n]; const b = y ? raw[i - stride] : 0; const c = y && i >= o + n ? raw[i - stride - n] : 0;
        let pa = b - c; let pb = a - c; let pc = pa + pb; if (pa < 0) pa = -pa; if (pb < 0) pb = -pb; if (pc < 0) pc = -pc;
        raw[i] += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
    }
  }
  if (n === 4) return { width, height, data: raw.subarray(0, height * stride) };
  const data = Buffer.allocUnsafeSlow(width * height * 4); for (let i = 0, k = 0; k < data.length; i += 3, k += 4) { data[k] = raw[i]; data[k + 1] = raw[i + 1]; data[k + 2] = raw[i + 2]; data[k + 3] = 255; }
  return { width, height, data };
}
const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PART = 1 << 22; // filtered and compressed so much at a time: no second copy of the picture
/** { width, height, data: RGBA } → the PNG file. */
export async function writePng(PNG, { width, height, data }) {
  const image = { width, height, data }; const stride = width * 4;
  if (!zlib.crc32 || data.byteOffset % 4 || data.length !== height * stride) return PNG.sync.write(image, { filterType: 2, deflateLevel: 1 }); // older Node
  const px = new Uint32Array(data.buffer, data.byteOffset, width * height); const line = new Uint32Array(width); const bytes = Buffer.from(line.buffer); const n = Math.max(1, Math.floor(PART / (stride + 1))); const part = Buffer.allocUnsafeSlow(n * (stride + 1));
  const z = zlib.createDeflate({ level: 1, strategy: zlib.constants.Z_RLE, chunkSize: 1 << 18 }); const packed = []; z.on('data', (d) => packed.push(d)); const ended = new Promise((ok, no) => { z.on('end', ok); z.on('error', no); });
  for (let y0 = 0; y0 < height; y0 += n) {
    const y1 = Math.min(height, y0 + n);
    for (let y = y0, k = 0; y < y1; y += 1, k += stride + 1) {
      const o = y * width; for (let x = 0; x < width; x += 1) { const a = px[o + x]; const b = y ? px[o + x - width] : 0; line[x] = a === b ? 0 : ((a | HIGH) - (b & LOW)) ^ ((a ^ ~b) & HIGH); }
      part[k] = 2; bytes.copy(part, k + 1);
    }
    await new Promise((ok, no) => { z.write(part.subarray(0, (y1 - y0) * (stride + 1)), (e) => (e ? no(e) : ok())); }); // eslint-disable-line no-await-in-loop
  }
  z.end(); await ended;
  const chunk = (type, body) => { const head = Buffer.alloc(8); head.writeUInt32BE(body.length); head.write(type, 4, 'latin1'); const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(body, zlib.crc32(head.subarray(4)))); return [head, body, crc]; };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([SIGNATURE, ...chunk('IHDR', ihdr), ...chunk('IDAT', Buffer.concat(packed)), ...chunk('IEND', Buffer.alloc(0))]);
}
