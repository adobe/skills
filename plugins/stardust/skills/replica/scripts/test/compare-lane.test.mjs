#!/usr/bin/env node
/**
 * The comparison of two pictures, faster and apart from the browsers: the same numbers and pictures as the plain way (alignment, difference,
 * PNG), and the lane it has in check-once.mjs: no browser place held, never a pass from a comparison that broke or was stopped.
 * Synthetic pictures; the last part with a real Chrome and local servers. Run: node compare-lane.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, renameSync, rmSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alignBand, alignRows, finishPicture, rowSignatures, stretchDiff, tinted } from '../pixel-compare.mjs';
import { readPng, writePng } from '../png-fast.mjs';
import { compareBytes, COMPARE_LARGE, pngSize } from '../gate-all.mjs';
import { withBrowser } from '../run-queue.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

let failed = 0; const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 900)}`); } };
let seed = 7; const rnd = (n) => { seed = (seed * 1103515245 + 12345) % 2147483648; return Math.floor((seed / 2147483648) * n); };
// a page of `w` pixels: flat rows and rows of text-like noise; `edit` = rows cut, put in or changed
const page = (rows, w) => { const d = Buffer.alloc(rows.length * w * 4, 255); rows.forEach((v, y) => { for (let x = 0; x < w; x += 1) { const i = (y * w + x) * 4; const c = v < 3 ? 250 - v : ((v * (x + 3) * 7919) >> 3) & 255; d[i] = c; d[i + 1] = v < 3 ? c : (c * 3) & 255; d[i + 2] = c; } }); return d; };
const rowsOf = (n) => { const out = []; while (out.length < n) { const v = rnd(3); for (let k = rnd(30) + 1; k > 0; k -= 1) out.push(v); for (let k = rnd(20); k > 0; k -= 1) out.push(3 + rnd(500)); } return out.slice(0, n); };
const edit = (rows) => { const out = rows.slice(); for (let k = 0; k < 4; k += 1) { const at = rnd(out.length); const what = rnd(3); if (what === 0) out.splice(at, rnd(60)); else if (what === 1) out.splice(at, 0, ...rowsOf(rnd(60) + 1)); else out[at] = 3 + rnd(500); } return out; };
let mods = null; try { const need = createRequire(import.meta.url); mods = { PNG: need('pngjs').PNG, pixelmatch: (await import(need.resolve('pixelmatch'))).default }; } catch { console.log('skip  pictures (pngjs or pixelmatch not importable from the scripts dir)'); }

await check('the alignment looks at fewer cells and finds the same: every row, 60 pairs', () => {
  for (let k = 0; k < 60; k += 1) { const a = rowsOf(200 + rnd(300)); const b = edit(a); const [sa, sb] = [a, b].map((r) => rowSignatures(page(r, 32), 32, r.length)); const max = [40, 120, 400][k % 3]; const x = alignRows(sa, sb, { max }); const y = alignBand(sa, sb, { max }); assert.equal(x.cost, y.cost, `pair ${k}`); assert.deepEqual([...x.dOf], [...y.dOf], `pair ${k}`); }
});
if (mods) {
  const { PNG, pixelmatch } = mods;
  await check('the difference is counted where rows differ, with the same count and the same picture as over the whole page', () => {
    for (let k = 0; k < 40; k += 1) {
      const w = 48; const h = 150 + rnd(80); const a = page(rowsOf(h), w); const b = Buffer.from(a); for (let n = rnd(6); n > 0; n -= 1) { const y = rnd(h); const x = rnd(w - 8); const big = rnd(2) * 12; for (let q = y; q <= Math.min(h - 1, y + big); q += 1) for (let i = (q * w + x) * 4; i < (q * w + x + 8) * 4; i += 4) b[i] = (b[i] + 4 + rnd(200)) & 255; }
      const opaque = k % 5 > 0; if (!opaque) a[(rnd(h) * w + 3) * 4 + 3] = 120; const tint = k % 2 ? 2 : 0;
      const whole = Buffer.alloc(w * h * 4); let n = pixelmatch(a, b, whole, w, h, { threshold: 0.1 }); if (tint) n += tinted(a, b, whole, w, h, tint); const count = stretchDiff(pixelmatch, { threshold: 0.1, tint, opaque });
      const out = Buffer.alloc(w * h * 4); assert.equal(count(a, b, out, w, h), n, `count, pair ${k}`); const reds = new Int32Array(h); assert.equal(count(a, b, null, w, h, reds), n, `only counted, pair ${k}`); assert.deepEqual([...reds], Array.from(reds, (_, y) => { let c = 0; for (let i = y * w * 4; i < (y + 1) * w * 4; i += 4) if (whole[i] === 255 && whole[i + 1] < 100) c += 1; return c; }), `by rows, pair ${k}`); assert.ok(!Buffer.compare(finishPicture(out, a, w, h), whole), `picture, pair ${k}`);
    }
  });
  await check('PNG: what is written reads back the same, by pngjs too; every filter of pngjs is read; a broken or unusual file is left to pngjs', async () => {
    for (const w of [1, 7, 48]) {
      const h = 40; const data = page(rowsOf(h), w); data[3] = 9; const file = await writePng(PNG, { width: w, height: h, data }); assert.ok(!Buffer.compare(PNG.sync.read(file).data, data)); assert.ok(!Buffer.compare(readPng(file).data, data));
      for (const colorType of [2, 6]) for (const filterType of [0, 1, 2, 3, 4, -1]) { const f = PNG.sync.write({ width: w, height: h, data }, { colorType, filterType }); const r = readPng(f); assert.deepEqual([r.width, r.height], [w, h]); assert.ok(!Buffer.compare(r.data, PNG.sync.read(f).data), `width ${w}, type ${colorType}, filter ${filterType}`); }
      assert.equal(readPng(file.subarray(0, file.length - 20)), null); const bad = Buffer.from(file); bad[45] ^= 255; bad[50] ^= 255; assert.equal(readPng(bad), null); assert.equal(readPng(Buffer.from('no picture')), null); assert.equal(readPng(PNG.sync.write({ width: w, height: h, data }, { colorType: 0 })), null);
    }
  });
}
await check('the queue: a large job takes both places, waits for them, and nobody overtakes it', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'compare-lane-')); let now = 0; const seen = []; const job = (name, takes, ms) => withBrowser(async () => { now += takes; seen.push(`${name}:${now}`); await sleep(ms); now -= takes; }, { dir, slots: 2, takes, pollMs: 10 });
  const a = job('a', 1, 120); await sleep(30); const b = job('B', 2, 40); await sleep(30); const c = job('c', 1, 20); await Promise.all([a, b, c]); assert.deepEqual(seen, ['a:1', 'B:2', 'c:1']); assert.deepEqual(readdirSync(dir), []); rmSync(dir, { recursive: true });
});
await check('the queue: no memory for it = wait while others hold a place, run when nobody does', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'compare-lane-')); const seen = []; const a = withBrowser(async () => { await sleep(150); seen.push('a'); }, { dir, slots: 2, pollMs: 10 }); await sleep(30);
  await Promise.all([a, withBrowser(async () => { seen.push('b'); }, { dir, slots: 2, pollMs: 10, fits: () => false })]); assert.deepEqual(seen, ['a', 'b']); rmSync(dir, { recursive: true });
});
await check('the longest page at the widest screen has the queue for itself, a usual one does not', () => { assert.ok(compareBytes([{ width: 2560, height: 64488 }, null]) > COMPARE_LARGE); assert.ok(compareBytes([{ width: 1440, height: 9000 }, { width: 1440, height: 9100 }]) < COMPARE_LARGE); assert.equal(pngSize('/nowhere.png'), null); });
if (failed) { console.log(`\ncompare-lane: ${failed} check(s) failed`); process.exit(1); }

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:900px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; const slugs = ['one', 'two', 'dies'];
const t = await siteFixture('compare-lane', { slugs, css: CSS, body: (p) => `<main><section><p>The page called ${p}</p></section></main>` }); if (!t) process.exit(0);
const R = join(t.cwd, 'stardust/scripts/replica'); renameSync(join(R, 'pixel-compare.mjs'), join(R, 'pixel-real.mjs'));
// the real comparison after a while; that of "dies" is killed as the system does it when memory runs out
t.put('stardust/scripts/replica/pixel-compare.mjs', `export * from './pixel-real.mjs';
import { existsSync, realpathSync } from 'node:fs'; import { spawnSync } from 'node:child_process'; import { fileURLToPath } from 'node:url';
if (process.argv[1] && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) { const a = process.argv.slice(2); await new Promise((r) => setTimeout(r, 2500)); if (/dies/.test(a.join(' ')) && !existsSync('well')) process.kill(process.pid, 'SIGKILL'); await new Promise((r) => setTimeout(r, 50)); process.exit(spawnSync(process.execPath, [fileURLToPath(new URL('./pixel-real.mjs', import.meta.url)), ...a], { stdio: 'inherit' }).status); }
`);
let r = await t.freeze(); const at = (x) => Date.parse(x.at || x.t || x.time);
await t.check('a check stopped in the middle of a comparison leaves no page as passed', async () => {
  assert.equal(r.code, 0, r.out); const c = spawn(process.execPath, ['stardust/scripts/replica/check-once.mjs', '--eds-host', t.page, '--no-detail', '--widths', '360', '--only', 'one'], { cwd: t.cwd, stdio: 'ignore', env: { ...process.env, STARDUST_SERVED_WAIT_MS: '0' } });
  const lane = join(t.cwd, 'stardust/.work/compares'); for (let i = 0; i < 400 && !(existsSync(lane) && readdirSync(lane).some((f) => /^place/.test(f))); i += 1) await sleep(50); assert.ok(readdirSync(lane).length, 'a comparison has begun'); c.kill('SIGKILL'); await sleep(3500);
  const f = 'stardust/replica/gates/check/pages/one.json'; assert.ok(!existsSync(join(t.cwd, f)) || !((t.file('one').widths || {})[360] || {}).pass, 'no pass');
});
await t.check('one browser, three pages: the next picture is taken while the last is compared; both steps are in the log; the killed comparison is an error of its page', async () => {
  r = await t.run('--max-browsers', '1'); assert.notEqual(r.code, 0, r.out); const compares = t.steps('compare'); assert.deepEqual([...new Set(compares.map((x) => x.slug))].sort(), ['dies', 'one', 'two']); for (const x of compares) assert.ok(x.width === 360 && x.waited >= 0 && x.took >= 2, JSON.stringify(x));
  const pics = t.steps('picture').filter((x) => x.took != null).slice(-3); assert.equal(pics.length, 3); assert.ok(at(pics[1]) < at(compares.at(-3)), `the second picture before the end of the first comparison: ${JSON.stringify([pics, compares])}`);
  assert.deepEqual([t.record('one').pass, t.record('two').pass, t.record('dies').pass], [true, true, false], r.out); assert.ok(t.record('dies').error, JSON.stringify(t.record('dies')));
});
await t.check('the same page passes when its comparison runs', async () => { t.put('well', ''); r = await t.run('--only', 'dies'); assert.equal(t.record('dies').pass, true, r.out); });
t.end();
