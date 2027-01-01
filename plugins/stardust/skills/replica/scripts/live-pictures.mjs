#!/usr/bin/env node
/* eslint-disable max-len, no-restricted-syntax, no-await-in-loop, object-curly-newline */
/**
 * skills/replica/scripts/live-pictures.mjs — the pictures of the live pages of a large site, small enough to be kept in the repository.
 *
 * A captured page is about 6 MB of PNG over five widths, which git does not keep. So a run that is started again on another machine loaded every page
 * once more. Above LARGE pages (stardust/scripts/lib/large.mjs) the freeze writes each of these pictures as WebP without loss, a quarter as large, and
 * takes the PNG away; whoever needs the picture gets the PNG back, pixel for pixel. Up to LARGE pages nothing of this happens.
 *
 * name.png → name.<load>.<i>of<n>.webp beside it, n pieces of at most ROWS rows (WebP ends at 16383 px a side). <load> names the load the picture is of
 * (the time in the record beside it): a copy of an older load is none. A PNG that is there always counts, and not its copy. Every copy is read back and
 * compared before the PNG may go; what cannot be kept so stays a PNG.
 *
 * Usage (the scripts do this by themselves; `open` is for looking at a picture):
 *   node stardust/scripts/replica/live-pictures.mjs open <slug | folder | picture.png> …          the PNGs are there again
 *   node stardust/scripts/replica/live-pictures.mjs keep [--drop] <folder> …      write the copies; --drop: take the PNGs away
 * A folder is a page's at one width (stardust/replica/gates/all-<width>/<slug>), with its actions and its other states.
 * keep needs the package sharp. Exit 0; 1 = a picture could not be kept or opened (said in one line).
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, renameSync, rmSync, statSync, statfsSync, utimesSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROWS = 2000; // small pieces: less memory at once, hardly larger together
const SIDE = 16383;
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
const COPY = /^(.+)\.([0-9a-f]{8})\.(\d+)of(\d+)\.webp$/;
/** The pieces of a picture's copy, top first, or null: none, not all of them, or of another load. */
function piecesOf(file, there = names(dirname(file))) {
  const stem = basename(file, '.png'); const all = there.map((n) => COPY.exec(n)).filter((m) => m && m[1] === stem); if (!all.length) return null;
  const load = loadOf(file); const mine = all.filter((m) => m[2] === load).sort((a, b) => a[3] - b[3]);
  return mine.length && mine.length === Number(mine[0][4]) ? mine.map((m) => join(dirname(file), m[0])) : null;
}
/** Is the picture here, as a PNG or as its copy? */
export const hasPicture = (file) => existsSync(file) || piecesOf(file) !== null;
/** The path of a picture, with the PNG there where it can be had. For whoever reads one picture at once; a page is opened as a whole before its check. */
export function picture(file) {
  if (!existsSync(file) && piecesOf(file)) spawnSync(process.execPath, ['--expose-gc', SELF, 'open', file], { stdio: ['ignore', 'ignore', 'inherit'] });
  return file;
}

/** The folders of a page at one width that hold pictures of the live page. */
const foldersOf = (dir) => [dir, ...[...names(dir).filter((n) => /^actions(-2)?$/.test(n)).map((n) => join(dir, n))], ...names(join(dir, 'states')).filter((n) => /^\d+$/.test(n)).map((n) => join(dir, 'states', n))];
/** The pictures of the live page in such a folder, as PNG paths, whether they are there as PNG or as a copy. Of the page's own folder only the page: what else lies there is ours. */
function picturesIn(dir) {
  const there = names(dir); const all = new Set(there.map((n) => (n.endsWith('.png') ? n : COPY.test(n) ? `${COPY.exec(n)[1]}.png` : null)).filter(Boolean));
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
 * The project's repository will hold some GB: git's own clean-up keeps its big packs instead of writing them all a second time beside the old ones.
 * In this repository only, and not where somebody has set it. → true when it was set now. No repository, no git: nothing, and no error.
 */
export function keepPacks(cwd = process.cwd()) {
  const git = (...a) => spawnSync('git', a, { cwd, stdio: 'ignore' }).status; if (git('rev-parse', '--git-dir') !== 0 || git('config', '--get', 'gc.bigPackThreshold') !== 1) return false;
  return git('config', '--local', 'gc.bigPackThreshold', '256m') === 0;
}
export const ROOM = 3e9; // bytes that should be free on a large site: open PNGs, our own pictures, a commit
const freeHere = () => { try { const f = statfsSync('.'); return Number(process.env.STARDUST_FREE_BYTES) || Number(f.bavail) * Number(f.bsize); } catch { return null; } }; // the variable is for tests
/** What to do when the disk gets full, or null: there is room, or nobody knows. It stops nothing. */
export function roomLine(free = freeHere()) {
  return free === null || free >= ROOM ? null : `only ${(free / 1e9).toFixed(1)} GB are free on this disk. Commit and push what is there, end browsers that are still open and no longer used, and delete what this run itself has put into the temporary folder. The captures and the checks go on`;
}

const need = (name) => { try { return createRequire(import.meta.url)(name); } catch { return null; } };
const write = (file, data) => { const tmp = `${file}.${process.pid}.tmp`; writeFileSync(tmp, data); return () => renameSync(tmp, file); };
async function readAny(file) { const { readPng } = await import('./png-fast.mjs'); const b = readFileSync(file); return readPng(b) || need('pngjs').PNG.sync.read(b); }

/** One PNG → its copy, read back and compared. → null, or why it stays a PNG. */
async function keepOne(file, sharp, rows) {
  const load = loadOf(file); if (!load) return 'no record beside it says which load it is of';
  const { width, height, data } = await readAny(file); if (width > SIDE) return `${width} px wide, WebP ends at ${SIDE}`;
  const n = Math.ceil(height / rows); const stem = basename(file, '.png'); const done = [];
  for (let i = 0; i < n; i += 1) {
    const h = Math.min(rows, height - i * rows); const part = data.subarray(i * rows * width * 4, (i * rows + h) * width * 4);
    if (i) free(); const webp = await sharp(part, { raw: { width, height: h, channels: 4 } }).webp({ lossless: true, quality: 60, effort: 3, exact: true }).toBuffer();
    const back = await sharp(webp).ensureAlpha().raw().toBuffer(); if (!back.equals(part)) { for (const d of done) rmSync(d.tmp, { force: true }); return 'its copy is not the same picture'; }
    const to = join(dirname(file), `${stem}.${load}.${i + 1}of${n}.webp`); const put = write(to, webp); done.push({ to, put, tmp: `${to}.${process.pid}.tmp` });
  }
  const mine = new Set(done.map((d) => basename(d.to))); for (const d of done) d.put();
  for (const f of names(dirname(file))) { const m = COPY.exec(f); if (m && m[1] === stem && !mine.has(f)) rmSync(join(dirname(file), f), { force: true }); }
  return null;
}
/** Write the copies of these folders' pictures; `drop` = take the PNGs away. → [{ file, why }] of those that stay PNGs. */
export async function keepPictures(what, { drop = false, sharp = need('sharp'), rows = ROWS } = {}) {
  const out = []; if (sharp) { sharp.concurrency(1); sharp.cache(false); }
  for (const file of what.flatMap(allOf).filter((f) => existsSync(f))) {
    const same = statSync(file).mtimeMs === OPENED.getTime() && piecesOf(file);
    const why = same ? null : !sharp ? 'the package sharp is not there (npm install sharp)' : await keepOne(file, sharp, rows).catch((e) => String(e.message).split('\n')[0]);
    if (why) out.push({ file, why }); else if (drop) rmSync(file); if (!same) free();
  }
  return out;
}
/** The PNGs are there again. → [{ file, why }] of those that could not be opened. */
export async function openPictures(what, { sharp = need('sharp') } = {}) {
  const out = []; if (sharp) { sharp.concurrency(1); sharp.cache(false); } const { writePng } = await import('./png-fast.mjs');
  for (const file of what.flatMap(allOf).filter((f) => !existsSync(f))) {
    const pieces = piecesOf(file); if (!pieces) continue; // none, or of an older load: nobody counts it as there
    try {
      if (!sharp) throw new Error('the package sharp is not there (npm install sharp)');
      const parts = []; for (const p of pieces) parts.push(await sharp(readFileSync(p)).ensureAlpha().raw().toBuffer({ resolveWithObject: true }));
      const { width } = parts[0].info; const height = parts.reduce((n, p) => n + p.info.height, 0); const all = parts.length === 1 ? parts[0].data : Buffer.concat(parts.map((p) => p.data));
      const own = Buffer.allocUnsafeSlow(all.length); all.copy(own); // at an address the writer takes four bytes at once from
      const put = write(file, await writePng(need('pngjs')?.PNG, { width, height, data: own })); utimesSync(`${file}.${process.pid}.tmp`, OPENED, OPENED); put();
    } catch (e) { out.push({ file, why: String(e.message).split('\n')[0] }); } free();
  }
  return out;
}

const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && SELF === real(process.argv[1])) {
  const [cmd, ...rest] = process.argv.slice(2); const what = rest.filter((a) => !a.startsWith('--'));
  if (!['open', 'keep'].includes(cmd) || !what.length) { console.log(readFileSync(SELF, 'utf8').match(/\/\*\*[\s\S]*?\*\//)[0]); process.exit(rest.includes('--help') || cmd === '--help' ? 0 : 1); }
  const folders = what.flatMap((w) => (existsSync(w) || w.includes('/') ? [w] : names(GATES).map((n) => (n.startsWith('all-') ? join(GATES, n, w) : n.replace(/-\d+$/, '') === w ? join(GATES, n) : null)).filter((d) => d && existsSync(d))));
  const bad = cmd === 'open' ? await openPictures(folders) : await keepPictures(folders, { drop: rest.includes('--drop') });
  if (bad.length) console.error(`live-pictures: ${bad.length} picture(s) could not be ${cmd === 'open' ? 'opened' : 'kept small and stay PNG'}: ${bad[0].file}: ${bad[0].why}`);
  process.exitCode = bad.length ? 1 : 0;
}
