#!/usr/bin/env node
/* eslint-disable max-len, no-restricted-syntax, no-await-in-loop, object-curly-newline */
/**
 * skills/replica/scripts/live-pictures.mjs — the pictures of the live pages of a large site, small enough to be kept on the project's git server.
 *
 * A captured page is about 6 MB of PNG over five widths, which git does not keep. So a run that is started again on another machine loaded every page
 * once more. Above LARGE pages (stardust/scripts/lib/large.mjs) the freeze writes each of these pictures in a form of its own, a bit more than a third
 * as large and without loss, and takes the PNG away; whoever needs the picture gets the PNG back, pixel for pixel. Up to LARGE pages nothing of this
 * happens. picture-store.mjs sends the copies to the server and takes them from this disk when it gets full; here a picture that was sent counts as
 * there, and is brought back when it is opened. It takes nothing but Node: the colours one after the other, each pixel as it is or as the difference to what its neighbours foretell, then
 * Brotli. The file begins with SDPX1, the name of this form.
 *
 * name.png → name.<load>.px beside it. <load> names the load the picture is of (the time in the record beside it): a copy of an older load is none, nor is one
 * that was cut off. One that is damaged is found when it is opened: it is taken away, and the page counts as not captured. A PNG that is there always
 * counts, and not its copy. Every copy is read back and compared before the PNG may go; what cannot be kept so stays a PNG.
 *
 * Usage (the scripts do this by themselves; `open` is for looking at a picture):
 *   node stardust/scripts/replica/live-pictures.mjs open <slug | folder | picture.png> …          the PNGs are there again
 *   node stardust/scripts/replica/live-pictures.mjs keep [--drop] <folder> …      write the copies; --drop: take the PNGs away
 *   node stardust/scripts/replica/live-pictures.mjs fetch [<slug | folder> …]      bring the copies that were sent and are not on this disk; no name: all
 *   node stardust/scripts/replica/live-pictures.mjs from <repository address> <folder> [<slug> …]      for a reader without the project: all pictures a run has sent, or those of these
 *                                                                                pages, with their records, into a folder; `open` there makes PNGs of them
 * A folder is a page's at one width (stardust/replica/gates/all-<width>/<slug>), with its actions and its other states.
 * Exit 0; 1 = a picture could not be kept or opened (said in one line).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { closeSync, existsSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, realpathSync, renameSync, rmSync, statSync, statfsSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, brotliDecompressSync, constants } from 'node:zlib';
import { fetch, recover, sent, sentIn } from './picture-store.mjs';

export const ROWS = 2000; // of a picture are packed at once: less memory, hardly larger together
const SELF = fileURLToPath(import.meta.url);
const OPENED = new Date('2001-01-01T00:00:00Z'); // the file time of a PNG that was made from its copy: it need not be written again
const GATES = 'stardust/replica/gates';
const json = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const names = (dir) => { try { return readdirSync(dir); } catch { return []; } };

/** Which load a picture is of: the time in the record beside it. Design pictures (<slug>-<hash>-<i>.png) have theirs in <slug>.json. */
function loadOf(file) {
  const dir = dirname(file); const name = basename(file); let at;
  if (name === 'baseline.png') at = (json(join(dir, 'baseline.json')) || {}).capturedAt;
  else if (/^actions/.test(basename(dir))) at = (json(join(dir, 'record.json')) || {}).at;
  else { const m = /^(.+)-[0-9a-f]{8}-\d+\.png$/.exec(name); at = m && ((json(join(dir, `${m[1]}.json`)) || {}).places || []).find((p) => (p.shots || []).includes(name))?.at; }
  return at ? createHash('sha1').update(String(at)).digest('hex').slice(0, 8) : null;
}
const COPY = /^(.+)\.([0-9a-f]{8})\.px$/;
const HEAD = 'SDPX1'; const HEAD_SIZE = HEAD.length + 5 * 4 + 20; // the name of the form; width, height, rows of a strip, planes, length of the file; the sha1 of all strips. Then each strip: its length, its form, its bytes
/** Is the copy there from its first byte to its last? Its bytes are looked at when it is opened. */
function whole(file) {
  let fd; try { fd = openSync(file, 'r'); const b = Buffer.alloc(HEAD_SIZE); return readSync(fd, b, 0, HEAD_SIZE, 0) === HEAD_SIZE && b.toString('latin1', 0, HEAD.length) === HEAD && b.readUInt32LE(HEAD.length + 16) === statSync(file).size; } catch { return false; } finally { if (fd !== undefined) closeSync(fd); }
}
/** The copy of a picture, or null: none, not all of it, or of another load. */
function copyOf(file, there = names(dirname(file))) {
  const stem = basename(file, '.png'); if (!there.some((n) => COPY.exec(n)?.[1] === stem)) return null;
  const name = `${stem}.${loadOf(file)}.px`; return there.includes(name) && whole(join(dirname(file), name)) ? join(dirname(file), name) : null;
}
/** The path of the picture's copy when it was sent to the server and is of the load in the record, else null. */
const sentCopy = (file) => { const dir = dirname(file); const there = sentIn(dir); if (!there.length) return null; const name = `${basename(file, '.png')}.${loadOf(file)}.px`; return there.includes(name) ? join(dir, name) : null; };
/** A path of a copy → is it of the load in the record beside it? */
const current = (px) => { const m = COPY.exec(basename(px)); return m !== null && loadOf(join(dirname(px), `${m[1]}.png`)) === m[2]; };
/** Is the picture here, as a PNG or as its copy, or on the server? */
export const hasPicture = (file) => existsSync(file) || copyOf(file) !== null || sentCopy(file) !== null;
/** The path of a picture, with the PNG there where it can be had. For whoever reads one picture at once; a page is opened as a whole before its check. */
export function picture(file) {
  if (!existsSync(file) && (copyOf(file) || sentCopy(file))) spawnSync(process.execPath, ['--expose-gc', SELF, 'open', file], { stdio: ['ignore', 'ignore', 'inherit'] });
  return file;
}

/** The folders of a page at one width that hold pictures of the live page. */
const foldersOf = (dir) => [dir, ...[...names(dir).filter((n) => /^actions(-2)?$/.test(n)).map((n) => join(dir, n))], ...names(join(dir, 'states')).filter((n) => /^\d+$/.test(n)).map((n) => join(dir, 'states', n))];
/** The pictures of the live page in such a folder, as PNG paths, whether they are there as PNG or as a copy. Of the page's own folder only the page: what else lies there is ours. */
function picturesIn(dir) {
  const there = [...names(dir), ...sentIn(dir).filter((n) => current(join(dir, n)))]; const all = new Set(there.map((n) => (n.endsWith('.png') ? n : COPY.test(n) ? `${COPY.exec(n)[1]}.png` : null)).filter(Boolean));
  return [...all].filter((n) => /^actions/.test(basename(dir)) || n === 'baseline.png').map((n) => join(dir, n));
}
/** All pictures of a page: its folders, or one file, or the designs of a page (<folder>/<slug>.json). */
function allOf(what) {
  if (what.endsWith('.png')) return [what];
  if (what.endsWith('.json')) return ((json(what) || {}).places || []).flatMap((p) => p.shots || []).map((n) => join(dirname(what), n));
  return foldersOf(what).flatMap(picturesIn);
}
/** Is there something in the folder that `keep` would write or take away? So nobody starts a process for nothing. */
export const loose = (what) => allOf(what).some((f) => existsSync(f));
export const packed = (what) => allOf(what).some((f) => !existsSync(f));

const free = () => { if (globalThis.gc) globalThis.gc(); }; // a page at 2560 px is 90 MB and more, several times over: not until the engine finds it is time (node --expose-gc)
/**
 * A large site's repository can hold some GB: git's own clean-up keeps its big packs instead of writing them all a second time beside the old ones.
 * In this repository only, and not where somebody has set it. → true when it was set now. No repository, no git: nothing, and no error.
 */
export function keepPacks(cwd = process.cwd()) {
  const git = (...a) => spawnSync('git', a, { cwd, stdio: 'ignore' }).status; if (git('rev-parse', '--git-dir') !== 0 || git('config', '--get', 'gc.bigPackThreshold') !== 1) return false;
  return git('config', '--local', 'gc.bigPackThreshold', '256m') === 0;
}
export const ROOM = 4e9; // bytes that should be free on a large site: open PNGs, our own pictures, a commit
const freeHere = () => { try { const f = statfsSync('.'); return Number(process.env.STARDUST_FREE_BYTES) || Number(f.bavail) * Number(f.bsize); } catch { return null; } }; // the variable is for tests
/** What to do when the disk gets full, or null: there is room, or nobody knows. It stops nothing. */
export function roomLine(free = freeHere()) {
  return free === null || free >= ROOM ? null : `only ${(free / 1e9).toFixed(1)} GB are free on this disk. Commit and push what is there, end browsers that are still open and no longer used, and delete what this run itself has put into the temporary folder. The captures and the checks go on`;
}

const need = (name) => { try { return createRequire(import.meta.url)(name); } catch { return null; } };
const write = (file, data) => { const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, data); return () => renameSync(tmp, file); };
async function readAny(file) { const { readPng } = await import('./png-fast.mjs'); const b = readFileSync(file); return readPng(b) || need('pngjs').PNG.sync.read(b); }

const brotli = (data) => brotliCompressSync(data, { params: { [constants.BROTLI_PARAM_QUALITY]: 7, [constants.BROTLI_PARAM_LGWIN]: 24, [constants.BROTLI_PARAM_SIZE_HINT]: data.length } });
/** A strip of a picture (4 bytes a pixel) → one plane each of green, red - green, blue - green (and alpha), as it is or every byte less what its neighbours left, above and above left foretell: the smaller of both. First byte 1 = foretold. */
export function pack(data, w, h, planes) {
  const n = w * h; const out = Buffer.allocUnsafe(planes * n);
  for (let i = 0, k = 0; k < n; i += 4, k += 1) { const g = data[i + 1]; out[k] = g; out[n + k] = data[i] - g; out[2 * n + k] = data[i + 2] - g; if (planes === 4) out[3 * n + k] = data[i + 3]; }
  const plain = brotli(out);
  for (let p = planes - 1; p >= 0; p -= 1) for (let y = h - 1; y >= 0; y -= 1) for (let x = w - 1, k = p * n + y * w + x; x >= 0; x -= 1, k -= 1) { // from the end: what is foretold from is still whole
    const a = x ? out[k - 1] : 0; const b = y ? out[k - w] : 0; const c = x && y ? out[k - w - 1] : 0; const hi = a > b ? a : b; const lo = a > b ? b : a; out[k] -= c >= hi ? lo : c <= lo ? hi : a + b - c;
  }
  const less = brotli(out); return less.length < plain.length ? Buffer.concat([Buffer.from([1]), less]) : Buffer.concat([Buffer.from([0]), plain]);
}
/** The strip again, written into `to` from byte `at` on. */
function unpack(strip, w, h, planes, to, at = 0) {
  const n = w * h; const out = brotliDecompressSync(strip.subarray(1)); if (out.length !== planes * n) throw new Error('a strip has another size');
  if (strip[0]) for (let p = 0; p < planes; p += 1) for (let y = 0; y < h; y += 1) for (let x = 0, k = p * n + y * w; x < w; x += 1, k += 1) {
    const a = x ? out[k - 1] : 0; const b = y ? out[k - w] : 0; const c = x && y ? out[k - w - 1] : 0; const hi = a > b ? a : b; const lo = a > b ? b : a; out[k] += c >= hi ? lo : c <= lo ? hi : a + b - c;
  }
  for (let i = at, k = 0; k < n; i += 4, k += 1) { const g = out[k]; to[i] = out[n + k] + g; to[i + 1] = g; to[i + 2] = out[2 * n + k] + g; to[i + 3] = planes === 4 ? out[3 * n + k] : 255; }
}
const clear = (data) => { for (let i = 3; i < data.length; i += 4) if (data[i] !== 255) return true; return false; };
const sha1 = (data) => createHash('sha1').update(data).digest();

/** One PNG → its copy, read back and compared. → null, or why it stays a PNG. */
async function keepOne(file, packer) {
  const load = loadOf(file); if (!load) return 'no record beside it says which load it is of';
  const { width, height, data } = await readAny(file); const planes = clear(data) ? 4 : 3; const all = []; const back = Buffer.allocUnsafe(Math.min(ROWS, height) * width * 4);
  for (let y = 0; y < height; y += ROWS) {
    const h = Math.min(ROWS, height - y); const part = data.subarray(y * width * 4, (y + h) * width * 4); const strip = packer(part, width, h, planes);
    unpack(strip, width, h, planes, back); if (!back.subarray(0, part.length).equals(part)) return 'its copy is not the same picture'; const size = Buffer.alloc(4); size.writeUInt32LE(strip.length); all.push(size, strip); free();
  }
  const body = Buffer.concat(all); const head = Buffer.alloc(HEAD_SIZE); head.write(HEAD); [width, height, ROWS, planes, HEAD_SIZE + body.length].forEach((v, i) => head.writeUInt32LE(v, HEAD.length + i * 4)); sha1(body).copy(head, HEAD_SIZE - 20);
  const name = `${basename(file, '.png')}.${load}.px`; write(join(dirname(file), name), Buffer.concat([head, body]))();
  for (const f of names(dirname(file))) if (f !== name && COPY.exec(f)?.[1] === basename(file, '.png')) rmSync(join(dirname(file), f), { force: true });
  return null;
}
/** A copy → { width, height, data }, or null when it is damaged. */
function read(file) {
  const b = readFileSync(file); if (!sha1(b.subarray(HEAD_SIZE)).equals(b.subarray(HEAD_SIZE - 20, HEAD_SIZE))) return null; const [width, height, rows, planes] = [0, 1, 2, 3].map((i) => b.readUInt32LE(HEAD.length + i * 4));
  try {
    const data = Buffer.allocUnsafeSlow(width * height * 4); let at = HEAD_SIZE; // at an address the writer takes four bytes at once from
    for (let y = 0; y < height; y += rows) { const size = b.readUInt32LE(at); unpack(b.subarray(at + 4, at + 4 + size), width, Math.min(rows, height - y), planes, data, y * width * 4); at += 4 + size; } return { width, height, data };
  } catch { return null; }
}
/** Write the copies of these folders' pictures; `drop` = take the PNGs away. → [{ file, why }] of those that stay PNGs. */
export async function keepPictures(what, { drop = false, packer = pack } = {}) {
  const out = [];
  for (const file of what.flatMap(allOf).filter((f) => existsSync(f))) {
    const same = statSync(file).mtimeMs === OPENED.getTime() && copyOf(file);
    const why = same ? null : await keepOne(file, packer).catch((e) => String(e.message).split('\n')[0]);
    if (why) out.push({ file, why }); else if (drop) rmSync(file); if (!same) free();
  }
  return out;
}
/** The PNGs are there again. → [{ file, why }] of those that could not be opened. */
export async function openPictures(what) {
  const out = []; const { writePng } = await import('./png-fast.mjs');
  for (const file of what.flatMap(allOf).filter((f) => !existsSync(f))) {
    const away = sentCopy(file); let copy = copyOf(file); if (!copy && !away) continue; // none, or of an older load: nobody counts it as there
    try {
      const bring = async () => { await fetch([away], current); copy = away; return read(away); }; let img = null;
      if (copy) try { img = read(copy); } catch (e) { if (e.code !== 'ENOENT' || !away) throw e; } // it left the disk just now: it was sent
      if (!img && away) { rmSync(away, { force: true }); img = await bring().catch((e) => { throw new Error(`it is on the server and did not come: ${String(e.message).split('\n')[0]}`); }); }
      if (!img) { rmSync(copy); throw new Error('its copy is damaged and was taken away. The page counts as not captured: start freeze again'); } const put = write(file, await writePng(need('pngjs')?.PNG, img)); utimesSync(`${file}.${process.pid}.tmp`, OPENED, OPENED); put();
    } catch (e) { out.push({ file, why: String(e.message).split('\n')[0] }); } free();
  }
  return out;
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && SELF === real(process.argv[1])) {
  let [cmd, ...rest] = process.argv.slice(2); let what = rest.filter((a) => !a.startsWith('--')); let address = null; // eslint-disable-line prefer-const
  if (cmd === 'from' && what.length > 1) { let to; [address, to, ...what] = what; mkdirSync(to, { recursive: true }); process.chdir(to); cmd = 'fetch'; await recover({ address, say: console.error }); }
  if (!(cmd === 'fetch' || (['open', 'keep'].includes(cmd) && what.length))) { console.log(readFileSync(SELF, 'utf8').match(/\/\*\*[\s\S]*?\*\//)[0]); process.exit(rest.includes('--help') || cmd === '--help' ? 0 : 1); }
  const folders = what.flatMap((w) => (existsSync(w) || w.includes('/') ? [w] : names(GATES).map((n) => (n.startsWith('all-') ? join(GATES, n, w) : n.replace(/-\d+$/, '') === w ? join(GATES, n) : null)).filter((d) => d && existsSync(d))));
  if (cmd === 'fetch') {
    const dirs = what.length ? folders.flatMap(foldersOf) : [...sent().keys()]; const due = [...new Set(dirs.map((d) => relative(process.cwd(), resolve(d))))].flatMap((d) => sentIn(d).map((n) => join(d, n))).filter((f) => !existsSync(f) && current(f));
    try { const named = new Set(due); await fetch(due, (f) => named.has(f), address); console.log(`live-pictures: ${due.length} picture(s) brought`); process.exit(0); } catch (e) { console.error(`live-pictures: not all of ${due.length} picture(s) came: ${String(e.message).split('\n')[0]}`); process.exit(1); }
  }
  const bad = cmd === 'open' ? await openPictures(folders) : await keepPictures(folders, { drop: rest.includes('--drop') });
  if (bad.length) console.error(`live-pictures: ${bad.length} picture(s) could not be ${cmd === 'open' ? 'opened' : 'kept small and stay PNG'}: ${bad[0].file}: ${bad[0].why}`);
  process.exitCode = bad.length ? 1 : 0;
}
