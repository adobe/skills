#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** dynamics-check.mjs ends a check that never ends: a page whose button starts a loop answers nothing any more. It fails by name, and the checks after it are made as ever. Real Chrome.   Run: node <this file> */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  dynamics-limit (playwright not importable from the scripts dir)'); process.exit(0); }
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dynamics-check.mjs'); const cwd = mkdtempSync(join(tmpdir(), 'dynamics-limit-'));
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const page = (code) => `<!doctype html><title>t</title><button>Open</button><p id="said"></p><script>document.querySelector('button').addEventListener('click', () => { ${code} });</script>`;
const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(page(q.url === '/loop' ? 'setTimeout(() => { for (;;); }, 50);' : "document.querySelector('#said').textContent = 'Opened';")); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
try {
  const uses = (path) => ({ type: 'click-changes', path, trigger: 'button', watch: '#said' }); const feature = (id, path) => ({ id, feature: id, class: 'x', status: 'done', checks: [uses(path)] });
  mkdirSync(join(cwd, 'stardust/dynamics'), { recursive: true }); writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: [feature('before', '/a'), feature('loop', '/loop'), feature('after', '/a')] }));
  const at = Date.now(); const r = await new Promise((ok) => { let out = ''; const c = spawn(process.execPath, [SCRIPT, '--origin', `http://127.0.0.1:${srv.address().port}`], { cwd, env: { ...process.env, STARDUST_CHECK_MS: '15000' } }); c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); }); const took = Date.now() - at;
  const { results } = JSON.parse(readFileSync(join(cwd, 'stardust/qa/dynamics-report.json'), 'utf8')); const of = (id) => results.find((x) => x.id === id);
  await check('a page that stopped answering fails its check, and is named', () => { assert.equal(r.code, 1, r.out); assert.equal(of('loop').pass, false); assert.match(of('loop').detail, /no end after 15 s: the page stopped answering/); assert.ok(took < 60000, `${took} ms`); });
  await check('the checks before and after it are made as ever', () => { assert.ok(of('before').pass, r.out); assert.ok(of('after').pass, r.out); });
} finally { srv.closeAllConnections(); srv.close(); rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
