// The small copies of the live pictures (live-pictures.mjs): the same pixels after reading back, also of a picture higher than WebP allows
// and of one with see-through pixels; a copy of an older load is none; one that lacks a piece is none; a PNG that is there counts.
// Without the package sharp nothing is taken away. The repository keeps its big packs, and a disk that gets full is said. Run: node plugins/stardust/skills/replica/scripts/test/live-pictures.test.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readPng, writePng } from '../png-fast.mjs';
import { ROOM, ROWS, hasPicture, keepPacks, keepPictures, loose, openPictures, packed, picture, roomLine } from '../live-pictures.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 900)}`); } };
const need = (n) => { try { return createRequire(import.meta.url)(n); } catch { return null; } };
const PNG = need('pngjs')?.PNG; if (!PNG) { console.log('skip  live-pictures (pngjs not importable from the scripts dir)'); process.exit(0); }
const cwd = mkdtempSync(join(tmpdir(), 'live-pictures-')); const dir = join(cwd, 'all-360', 'a-page');
/** Every row is another one, with noise, so that rows that changed places or were lost would show. */
const made = (width, height, alpha = 255) => { const data = Buffer.allocUnsafeSlow(width * height * 4); let s = 7; for (let i = 0; i < data.length; i += 4) { const y = Math.floor(i / 4 / width); s = (s * 1103515245 + 12345) % 2147483648; data[i] = y & 255; data[i + 1] = y >> 8; data[i + 2] = s & 31; data[i + 3] = alpha === 255 ? 255 : (i / 4) % 256; } return { width, height, data }; }; // eslint-disable-line no-bitwise
const put = async (file, img, rec, at) => { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, await writePng(PNG, img)); if (rec) writeFileSync(join(file, '..', rec), JSON.stringify(rec === 'record.json' ? { at } : { capturedAt: at, height: img.height })); };
const read = (f) => { const b = readFileSync(f); return readPng(b) || PNG.sync.read(b); }; const same = (f, img) => { const p = read(f); assert.deepEqual([p.width, p.height], [img.width, img.height]); assert.ok(Buffer.compare(p.data, img.data) === 0, `${f} is another picture`); };

await check('without the package nothing is taken away, and it is said why', async () => {
  const img = made(20, 50); await put(join(dir, 'baseline.png'), img, 'baseline.json', '2027-01-01T01:00:00.000Z'); const bad = await keepPictures([dir], { drop: true, sharp: null });
  assert.match(bad[0].why, /sharp is not there/); same(join(dir, 'baseline.png'), img); assert.equal(packed(dir), false);
});
await check('the repository of the project keeps its big packs: set once, left alone where somebody has set it, and nothing where there is no repository', () => {
  const was = process.env.GIT_CONFIG_GLOBAL; const all = join(cwd, 'of-all'); writeFileSync(all, ''); process.env.GIT_CONFIG_GLOBAL = all; const repo = (n) => { const d = join(cwd, n); mkdirSync(d); execFileSync('git', ['init', '-q'], { cwd: d }); return d; }; const value = (d) => execFileSync('git', ['config', '--local', '--get', 'gc.bigPackThreshold'], { cwd: d, encoding: 'utf8' }).trim();
  const a = repo('repo-a'); assert.equal(keepPacks(a), true); assert.equal(value(a), '256m'); assert.equal(keepPacks(a), false); assert.equal(readFileSync(all, 'utf8'), '', 'this repository only');
  const b = repo('repo-b'); execFileSync('git', ['config', 'gc.bigPackThreshold', '1g'], { cwd: b }); assert.equal(keepPacks(b), false); assert.equal(value(b), '1g');
  const none = join(cwd, 'none'); mkdirSync(none); assert.equal(keepPacks(none), false); assert.deepEqual(readdirSync(none), []); assert.equal(readFileSync(all, 'utf8'), ''); if (was === undefined) delete process.env.GIT_CONFIG_GLOBAL; else process.env.GIT_CONFIG_GLOBAL = was;
});
await check('a disk that gets full: a line with the free space and what to do; none while there is room, or where nobody knows', () => {
  assert.match(roomLine(2.84e9), /^only 2\.8 GB are free.*Commit and push.*browsers.*temporary folder/); assert.equal(roomLine(ROOM), null); assert.equal(roomLine(null), null);
});
const sharp = need('sharp');
if (!sharp) console.log('skip  the copies themselves (sharp not importable from the scripts dir)'); else {
  const tall = made(40, 16383 + 2 * ROWS + 1); const shot = made(30, 90); const glass = made(64, 300, 0); const state = made(20, 70);
  await check('a page with its actions and its other state: copies, no PNG, and the same pixels again', async () => {
    await put(join(dir, 'baseline.png'), tall, 'baseline.json', '2027-01-01T01:00:00.000Z'); await put(join(dir, 'actions', '1-2.png'), shot, 'record.json', '2027-01-01T01:01:00.000Z'); await put(join(dir, 'actions', 'more1-3.png'), glass); await put(join(dir, 'states', '1', 'baseline.png'), state, 'baseline.json', '2027-01-01T01:02:00.000Z');
    writeFileSync(join(dir, 'ours-diff.png'), 'ours'); assert.deepEqual(await keepPictures([dir], { drop: true }), []);
    assert.equal(readdirSync(dir).filter((f) => /^baseline\.[0-9a-f]{8}\.\d+of\d+\.webp$/.test(f)).length, Math.ceil(tall.height / ROWS), readdirSync(dir).join()); assert.equal(existsSync(join(dir, 'baseline.png')), false); assert.equal(loose(dir), false); assert.equal(packed(dir), true); assert.equal(existsSync(join(dir, 'ours-diff.png')), true);
    for (const f of ['baseline.png', 'actions/1-2.png', 'actions/more1-3.png', 'states/1/baseline.png']) assert.ok(hasPicture(join(dir, f)), f);
    assert.deepEqual(await openPictures([dir]), []); same(join(dir, 'baseline.png'), tall); same(join(dir, 'actions/1-2.png'), shot); same(join(dir, 'actions/more1-3.png'), glass); same(join(dir, 'states/1/baseline.png'), state);
  });
  await check('what was only opened is not written again, what was taken again is', async () => {
    const at = (d) => readdirSync(d).filter((f) => f.startsWith('baseline.') && f.endsWith('.webp')).join(); const was = at(dir); await keepPictures([dir], { drop: true }); assert.equal(at(dir), was);
    const next = made(40, 800); await put(join(dir, 'baseline.png'), next, 'baseline.json', '2027-01-01T05:00:00.000Z'); await keepPictures([dir], { drop: true }); assert.match(at(dir), /^baseline\.[0-9a-f]{8}\.1of1\.webp$/); await openPictures([dir]); same(join(dir, 'baseline.png'), next); await keepPictures([dir], { drop: true });
  });
  await check('one reader that needs one picture gets it', async () => { const f = join(dir, 'actions', '1-2.png'); assert.equal(existsSync(f), false); assert.equal(picture(f), f); same(f, shot); assert.equal(picture(join(dir, 'none.png')), join(dir, 'none.png')); });
  await check('a copy of an older load is none', async () => {
    const f = join(dir, 'baseline.png'); assert.ok(hasPicture(f)); const rec = readFileSync(join(dir, 'baseline.json')); writeFileSync(join(dir, 'baseline.json'), JSON.stringify({ capturedAt: '2027-01-02T00:00:00.000Z' }));
    assert.equal(hasPicture(f), false); await openPictures([dir]); assert.equal(existsSync(f), false); writeFileSync(join(dir, 'baseline.json'), rec); assert.ok(hasPicture(f));
  });
  await check('a copy that lacks a piece is none', async () => {
    await put(join(dir, 'baseline.png'), tall, 'baseline.json', '2027-01-01T06:00:00.000Z'); await keepPictures([dir], { drop: true }); const piece = join(dir, readdirSync(dir).find((f) => f.endsWith(`.2of${Math.ceil(tall.height / ROWS)}.webp`))); renameSync(piece, `${piece}.away`); assert.equal(hasPicture(join(dir, 'baseline.png')), false); renameSync(`${piece}.away`, piece); assert.ok(hasPicture(join(dir, 'baseline.png')));
  });
  await check('a copy that is not the same picture is not kept, and the PNG stays', async () => {
    const other = (b, o) => { const s = sharp(b, o); return o ? { webp: () => ({ toBuffer: () => sharp(Buffer.alloc(b.length, 1), o).webp({ lossless: true }).toBuffer() }) } : s; }; other.concurrency = () => {}; other.cache = () => {};
    const f = join(dir, 'baseline.png'); await put(f, shot, 'baseline.json', '2027-01-01T07:00:00.000Z'); const bad = await keepPictures([dir], { drop: true, sharp: other }); assert.match(bad.find((x) => x.file === f).why, /not the same picture/); same(f, shot); assert.equal(readdirSync(dir).some((n) => n.endsWith('.tmp')), false); await keepPictures([dir], { drop: true });
  });
  await check('the designs of a place that changes, by the list beside them', async () => {
    const seen = join(cwd, 'check', 'seen'); const list = join(seen, 'a-page.json'); const name = 'a-page-0123abcd-1.png'; await put(join(seen, name), shot); writeFileSync(list, JSON.stringify({ places: [{ shots: [name], at: '2027-01-01T01:00:00.000Z' }, { lost: true }] }));
    assert.deepEqual(await keepPictures([list], { drop: true }), []); assert.equal(existsSync(join(seen, name)), false); assert.ok(hasPicture(join(seen, name))); same(picture(join(seen, name)), shot);
  });
  await check('by hand, with the name of a page', () => {
    const gates = join(cwd, 'stardust/replica/gates'); mkdirSync(gates, { recursive: true }); renameSync(join(cwd, 'all-360'), join(gates, 'all-360')); const f = join(gates, 'all-360/a-page/baseline.png'); rmSync(f, { force: true });
    execFileSync(process.execPath, [fileURLToPath(new URL('../live-pictures.mjs', import.meta.url)), 'open', 'a-page'], { cwd, stdio: 'pipe' }); same(f, shot);
  });
}
rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\nlive-pictures: ${failed} check(s) failed` : '\nlive-pictures: all checks passed'); process.exit(failed ? 1 : 0);
