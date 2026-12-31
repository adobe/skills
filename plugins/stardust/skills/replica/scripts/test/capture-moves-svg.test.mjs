#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop */
/**
 * stitch-shot.mjs, with a real Chrome: a drawing that SVG's own animation moves without an end (<animate>) stands at one moment in every picture, the live page's
 * and ours: at its start. One that began further on is another drawing, and one that ends is shown at its end. Run: node test/capture-moves-svg.test.mjs
 */
import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, rmSync } from 'node:fs'; import { createServer } from 'node:http';
import { createRequire } from 'node:module'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';

const TOOL = join(dirname(fileURLToPath(import.meta.url)), '..', 'stitch-shot.mjs'); let PNG; try { createRequire(import.meta.url).resolve('playwright/package.json'); ({ PNG } = createRequire(import.meta.url)('pngjs')); } catch { console.log('skip  capture-moves-svg (playwright or pngjs not importable from the scripts dir)'); process.exit(0); }
// a clip that opens in 8 s and closes in 8 s, 3 s into its round when the page begins; `ends` = beside it a bar that grows once
const page = (begin, ends = '') => `<!doctype html><title>A page</title><body style="margin:0"><h1 style="height:60px;margin:0">A page</h1><svg style="position:absolute" width="0" height="0"><clipPath id="c"><rect width="40" height="200"><animate attributeName="width" values="40;340;40" dur="16s" begin="-${begin}s" repeatCount="indefinite"/></rect></clipPath></svg>
  <div style="width:360px;height:200px;background:#c00;clip-path:url(#c)"></div>${ends ? '<svg width="360" height="40"><rect width="360" height="4" fill="#ccc"><animate attributeName="height" values="4;8;4" dur="16s" begin="0s" repeatCount="indefinite"/></rect><rect y="10" width="10" height="20" fill="#00c"><animate attributeName="width" from="10" to="300" dur="1s" begin="0s" fill="freeze"/></rect></svg>' : ''}<div style="height:1500px;background:#eee"></div>`;
const pages = { '/a': page(3), '/further': page(7.2), '/ends': page(3, 'x') }; const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); if (!pages[q.url]) { r.statusCode = 404; r.end(); return; } r.end(pages[q.url]); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
const dir = mkdtempSync(join(tmpdir(), 'moves-svg-')); let failed = 0; const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 600)}`); } };
const shot = (path, name, ...args) => new Promise((ok, no) => { const f = join(dir, `${name}.png`); const c = spawn(process.execPath, [TOOL, `http://127.0.0.1:${srv.address().port}${path}`, f, '--width', '360', '--settle', '--hold-timers', ...args]); let e = ''; c.stderr.on('data', (d) => { e += d; }); c.stdout.on('data', () => {}); c.on('close', (code) => (code ? no(new Error(e)) : ok(PNG.sync.read(readFileSync(f))))); });
const wide = (img, y, of) => { let n = 0; for (let x = 0; x < img.width; x += 1) { const i = (y * img.width + x) * 4; if (img.data[i + of] > 150 && img.data[i + (of ? 0 : 2)] < 60) n += 1; } return n; };
const live = await shot('/a', 'live'); const later = await shot('/a', 'later', '--wait', '5500'); const ends = await shot('/ends', 'ends');

await check('two pictures of the live page, taken seconds apart, show the same moment: where the drawing is when the page begins', () => { assert.ok(Math.abs(wide(live, 160, 0) - (40 + 300 * (3 / 8))) <= 2, `${wide(live, 160, 0)} px`); assert.equal(wide(later, 160, 0), wide(live, 160, 0)); });
await check('one that began further on is another drawing: moving it for the picture\'s sake shows', async () => { const w = wide(await shot('/further', 'further'), 160, 0); assert.ok(Math.abs(w - (40 + 300 * (7.2 / 8))) <= 2, `${w} px`); });
await check('beside one without an end, one that ends is shown at its end', () => assert.equal(wide(ends, 280, 2), 300));
srv.close(); rmSync(dir, { recursive: true, force: true }); console.log(failed ? `\ncapture-moves-svg: ${failed} check(s) failed` : '\ncapture-moves-svg: all checks passed'); process.exit(failed ? 1 : 0);
