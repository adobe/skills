#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/crop-compare.test.mjs — crop-compare --box: a drawing's file against its area of the live picture, before it is uploaded.
 *   node test/crop-compare.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { openBrowser } from '../../../stardust/scripts/browser.mjs';

try { await import('playwright'); await import('pngjs'); await import('pixelmatch'); } catch { console.log('skip  crop-compare (playwright, pngjs or pixelmatch not importable from the scripts dir)'); process.exit(0); }
const SCRIPT = fileURLToPath(new URL('../crop-compare.mjs', import.meta.url)); const dir = mkdtempSync(join(tmpdir(), 'crop-')); const at = (f) => join(dir, f);
let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const run = (...a) => { const r = spawnSync(process.execPath, [SCRIPT, ...a, '--out', at('diff.png')], { encoding: 'utf8', cwd: dir }); return { code: r.status, out: r.stdout + r.stderr }; };
/** A card, 300 × 200; `sum` = the state it is in. */
const card = (sum = 120) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 200" width="300" height="200"><rect width="300" height="200" rx="12" fill="#9ad"/><rect x="20" y="30" width="${sum}" height="40" fill="#536"/><circle cx="220" cy="130" r="40" fill="#e83"/></svg>`;

const browser = await openBrowser({ mode: 'chrome' });
try {
  const shot = async (html, size, file, scale = 1) => { const p = await (await browser.newContext({ viewport: size, deviceScaleFactor: scale })).newPage(); await p.setContent(`<body style="margin:0">${html}</body>`); await p.screenshot({ path: at(file) }); };
  await shot(`<div style="position:absolute;left:400px;top:300px">${card()}</div>`, { width: 1000, height: 800 }, 'live.png');
  await shot(card(), { width: 300, height: 200 }, 'double.png', 2);
} finally { await browser.close(); }
writeFileSync(at('card.svg'), card()); writeFileSync(at('later.svg'), card(200)); writeFileSync(at('clear.svg'), card().replace('<rect width="300"', '<rect opacity="0" width="300"')); writeFileSync(at('broken.png'), 'no picture');
const BOX = ['--box', '400,300,300,200', '--threshold', '1'];

check('the drawing as an svg and as a picture at double size pass; so does an area named one px beside', () => { for (const [f, box] of [['card.svg', BOX], ['double.png', BOX], ['card.svg', ['--box', '401,300,300,200', '--threshold', '1']]]) { const r = run(at('live.png'), at(f), ...box); assert.equal(r.code, 0, r.out); } });
check('the same drawing in another state fails, and so does one that stands 6 px elsewhere', () => { for (const [f, box] of [['later.svg', BOX], ['card.svg', ['--box', '406,300,300,200', '--threshold', '1']]]) { const r = run(at('live.png'), at(f), ...box); assert.equal(r.code, 2, r.out); assert.match(r.out, /FAIL \(bar 1%\)/); } });
check('a see-through picture is laid on the ground it is given', () => { assert.equal(run(at('live.png'), at('clear.svg'), ...BOX).code, 2); const r = run(at('live.png'), at('clear.svg'), ...BOX, '--background', '#9ad'); assert.equal(r.code, 0, r.out); });
check('a file that is no picture, an area outside the page and a box that is none are errors', () => { for (const [f, box, says] of [['broken.png', '400,300,300,200', /no picture/], ['card.svg', '900,300,300,200', /outside/], ['card.svg', '900,300', /x,y,width,height/]]) { const r = run(at('live.png'), at(f), '--box', box); assert.equal(r.code, 1, r.out); assert.match(r.out, says); } });
check('without --box it compares bands, as before', () => { const r = run(at('live.png'), at('live.png'), '--height', '100', '--json'); assert.equal(r.code, 0, r.out); assert.equal(JSON.parse(r.out).diffPixels, 0); assert.ok(readFileSync(at('diff.png')).length); });
rmSync(dir, { recursive: true, force: true }); if (failed) { console.log(`${failed} failed`); process.exit(1); } console.log('crop-compare: all checks passed');
