#!/usr/bin/env node
// Embeds (a form, a player, a map) that draw late: they must be in the picture, and one that never draws is named.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const STITCH = join(dirname(fileURLToPath(import.meta.url)), '..', 'stitch-shot.mjs');
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').join('\n  ')}`); } };
let PNG = null;
try { await import('playwright'); ({ PNG } = await import('pngjs')); } catch { console.log('skip  stitch-shot embed checks (playwright or pngjs not importable here)'); }

if (PNG) {
  const scratch = mkdtempSync(join(tmpdir(), 'stitch-shot-embed-'));
  const shell = (frame) => `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px sans-serif}iframe{display:block;width:300px;height:200px;border:0}</style><h1>Page</h1><div style="height:900px">Text</div>${frame}<p>End</p>`;
  const pages = {
    '/late': shell('<iframe loading="lazy" src="/form"></iframe>'),
    '/form': '<!doctype html><body style="margin:0"><script>setTimeout(()=>{document.body.style.background="#f00";document.body.innerHTML="<input value=Name>";},6000)</script>',
    '/dead': shell('<iframe src="/empty"></iframe>'),
    '/empty': '<!doctype html><body>',
  };
  const server = createServer((q, r) => { r.writeHead(pages[q.url] ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); r.end(pages[q.url] ?? ''); });
  await new Promise((done) => { server.listen(0, '127.0.0.1', done); });
  const shoot = async (name) => { const file = join(scratch, `${name}.png`); const r = await promisify(execFile)(process.execPath, [STITCH, `http://127.0.0.1:${server.address().port}/${name}`, file, '--width', '360', '--settle']); return { ...r, png: PNG.sync.read(readFileSync(file)) }; };
  const [late, dead] = await Promise.all(['late', 'dead'].map(shoot));
  await check('a lazy embed that draws six seconds late is in the picture', () => {
    const { width, height, data } = late.png; let red = 0;
    for (let i = 0; i < width * height * 4; i += 4) if (data[i] > 240 && data[i + 1] < 20 && data[i + 2] < 20) red += 1;
    assert.ok(red > 50000, `${red} red pixels`); assert.doesNotMatch(late.stderr, /still empty/);
  });
  await check('an embed that never draws does not hold the capture, and is named', () => assert.match(dead.stderr, /embed\(s\) still empty when captured: 127\.0\.0\.1/));
  server.close(); rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
