#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/failing-rows.test.mjs — failing-rows.mjs, and pixel-compare --failing-rows. A browser reads the JPEG back.
 *   node test/failing-rows.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser } from '../../../stardust/scripts/browser.mjs';
import { FILE, sheet, trimRows, worstRows, writeJpeg } from '../failing-rows.mjs';

let PNG = null; try { await import('playwright'); await import('pixelmatch'); ({ PNG } = await import('pngjs')); } catch { console.log('skip  failing-rows (playwright, pngjs or pixelmatch not importable from the scripts dir)'); process.exit(0); }
const COMPARE = fileURLToPath(new URL('../pixel-compare.mjs', import.meta.url)); const dir = mkdtempSync(join(tmpdir(), 'failing-rows-'));
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
/** A page of `w` px, 1500 rows, coloured by `at(x, y)`. */
const picture = (w, at, h = 1500) => { const data = Buffer.alloc(w * h * 4, 255); for (let y = 0; y < h; y += 1) for (let x = 0; x < w; x += 1) { const [r, g, b] = at(x, y); const i = (y * w + x) * 4; data[i] = r; data[i + 1] = g; data[i + 2] = b; } return { width: w, height: h, data }; };
const save = (name, p) => { const f = join(dir, name); writeFileSync(f, PNG.sync.write(p)); return f; };
const near = (got, want, by = 12) => assert.ok(got.every((v, i) => Math.abs(v - want[i]) <= by), `${got} is not ${want}`);

await check('the worst rows, in page order, and never one within the limit', () => {
  const b = [3, 0.9, 40, 7, 1].map((pct, i) => ({ y0: i * 500, y1: (i + 1) * 500, pct }));
  assert.deepEqual(worstRows(b, 1, 2).map((r) => r.y0), [1000, 1500]); assert.deepEqual(worstRows(b, 1).map((r) => r.y0), [0, 1000, 1500]); assert.deepEqual(worstRows(null, 1), []);
});
await check('a red line one pixel high is still there when the picture is reduced', () => {
  const white = picture(1440, () => [255, 255, 255], 8).data; const diff = picture(1440, (x, y) => (y === 3 ? [255, 0, 0] : [250, 250, 250]), 8).data;
  const s = sheet({ live: white, ours: white, diff, w: 1440, rows: [{ y0: 0, y1: 8 }] }); assert.deepEqual([s.scale, s.column, s.width, s.height], [2, 720, 2176, 4]);
  const at = (y) => [...s.data.subarray((y * s.width + 2 * 728 + 5) * 3, (y * s.width + 2 * 728 + 5) * 3 + 3)]; assert.deepEqual(at(1), [255, 0, 0]); assert.deepEqual(at(0), [250, 250, 250]);
});
const browser = await openBrowser(); const page = await browser.newPage();
/** The colours a browser shows at these places of a JPEG. */
const seen = (file, places) => page.evaluate(async ([b64, at]) => { const i = new Image(); i.src = `data:image/jpeg;base64,${b64}`; await i.decode(); const c = document.createElement('canvas'); c.width = i.width; c.height = i.height; const g = c.getContext('2d'); g.drawImage(i, 0, 0); return { size: [i.width, i.height], colours: at.map(([x, y]) => [...g.getImageData(x, y, 1, 1).data].slice(0, 3)) }; }, [file.toString('base64'), places]);
await check('a browser reads the JPEG: size, flat colours, a slope, noise, sides that are no multiple of 8', async () => {
  const p = picture(203, (x, y) => { if (y < 40) return [[255, 0, 0], [0, 128, 0], [20, 30, 75], [255, 255, 255]][Math.floor(x / 51)] || [0, 0, 0]; return y < 80 ? [x, x, x] : [(x * 97 + y * 31) % 256, (x * 13 + y * 57) % 256, (x * y) % 256]; }, 101);
  const rgb = Buffer.alloc(203 * 101 * 3); for (let i = 0; i < 203 * 101; i += 1) p.data.copy(rgb, i * 3, i * 4, i * 4 + 3);
  const r = await seen(writeJpeg({ width: 203, height: 101, data: rgb }), [[20, 20], [75, 20], [125, 20], [180, 20], [100, 60], [180, 60]]); assert.deepEqual(r.size, [203, 101]);
  [[255, 0, 0], [0, 128, 0], [20, 30, 75], [255, 255, 255], [100, 100, 100], [180, 180, 180]].forEach((want, i) => near(r.colours[i], want));
});
const live = save('live.png', picture(400, (x, y) => (y >= 500 && y < 1000 ? [0, 90, 200] : [240, 240, 240]))); const wrong = save('wrong.png', picture(400, (x, y) => (y >= 500 && y < 1000 ? [200, 90, 0] : [240, 240, 240])));
const out = join(dir, 'gate'); mkdirSync(out); const run = (ours) => { const r = spawnSync(process.execPath, [COMPARE, live, ours, '--out', join(out, 'diff.png'), '--json-out', join(out, 'pixel.json'), '--threshold', '1', '--failing-rows'], { encoding: 'utf8' }); return { ...r, px: JSON.parse(readFileSync(join(out, 'pixel.json'), 'utf8')) }; };
await check('a comparison that fails keeps its rows: live, ours, difference; pixel.json names them', async () => {
  const r = run(wrong); assert.equal(r.status, 2, r.stderr); assert.deepEqual(r.px.failing, { file: FILE, columns: 'live | ours | difference', rows: [[500, 1000]], of: 1, scale: 1, column: 400 });
  const s = await seen(readFileSync(join(out, FILE)), [[200, 250], [608, 250], [1016, 250]]); assert.deepEqual(s.size, [1216, 500]); [[0, 90, 200], [200, 90, 0], [255, 0, 0]].forEach((want, i) => near(s.colours[i], want));
});
await check('the next check that passes removes them', () => { const r = run(live); assert.equal(r.status, 0, r.stderr); assert.equal(existsSync(join(out, FILE)), false); assert.equal(r.px.failing, undefined); });
await check('a picture that cannot be written changes nothing of the verdict', () => {
  mkdirSync(join(out, FILE, 'in the way'), { recursive: true }); const r = run(wrong); assert.equal(r.status, 2); assert.match(r.stderr, /not kept as a picture/); assert.equal(r.px.failing, undefined); assert.equal(r.px.pass, false);
  const ok = run(live); assert.equal(ok.status, 0, ok.stderr); rmSync(join(out, FILE), { recursive: true });
});
await check('all together stay within the limit: the oldest go, other files stay', () => {
  const root = join(dir, 'gates'); [1, 2, 3].forEach((n) => { const d = join(root, 'all-360', `p${n}`); mkdirSync(d, { recursive: true }); writeFileSync(join(d, FILE), Buffer.alloc(100)); writeFileSync(join(d, 'pixel.json'), '{}'); utimesSync(join(d, FILE), n, n); }); writeFileSync(join(root, 'notes.md'), 'x');
  assert.equal(trimRows(root, 300), 0); assert.equal(trimRows(root, 250), 1); assert.deepEqual([1, 2, 3].map((n) => existsSync(join(root, 'all-360', `p${n}`, FILE))), [false, true, true]); assert.equal(statSync(join(root, 'all-360', 'p1', 'pixel.json')).size, 2); assert.equal(trimRows(join(dir, 'none')), 0);
});
await browser.close(); rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\nfailing-rows: ${failed} check(s) failed` : '\nfailing-rows: all checks passed'); process.exit(failed ? 1 : 0);
