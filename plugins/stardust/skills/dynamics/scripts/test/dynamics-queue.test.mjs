#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** dynamics-check.mjs takes its browser from the queue of the page checks: it waits while they have all three, holds one place while it runs, and gives it back. Real Chrome.   Run: node <this file> */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUEUE, withBrowser } from '../../../replica/scripts/run-queue.mjs';

try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  dynamics-queue (playwright not importable from the scripts dir)'); process.exit(0); }
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dynamics-check.mjs'); const cwd = mkdtempSync(join(tmpdir(), 'dynamics-queue-')); const dir = join(cwd, QUEUE); const places = () => readdirSync(dir).filter((f) => f.startsWith('place-')).length;
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const seen = []; const srv = createServer((q, r) => { seen.push({ at: Date.now(), places: places() }); r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>t</title><h1>Here</h1>'); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
try {
  mkdirSync(join(cwd, 'stardust/dynamics'), { recursive: true }); mkdirSync(dir, { recursive: true }); writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: [{ id: 'a', feature: 'A page', class: 'x', status: 'done', checks: [{ type: 'load', path: '/' }] }] }));
  const run = () => new Promise((ok) => { let out = ''; const c = spawn(process.execPath, [SCRIPT, '--origin', `http://127.0.0.1:${srv.address().port}`], { cwd, env: { ...process.env, STARDUST_MAX_BROWSERS: '' } }); c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
  let free = 0; const held = withBrowser(() => new Promise((ok) => { setTimeout(() => { free = Date.now(); ok(); }, 3000); }), { slots: 3, takes: 3, dir });
  const r = await run(); await held;
  await check('it waits while a page check has every browser, and says so', () => { assert.equal(r.code, 0, r.out); assert.ok(seen.length && seen[0].at >= free, `first request ${seen[0]?.at - free} ms after`); assert.match(r.out, /waited [\d.]+ s for a browser/); });
  await check('it holds one place while it runs, none afterwards', () => { assert.ok(seen.every((x) => x.places === 1), JSON.stringify(seen)); assert.equal(places(), 0); });
  await check('nobody there: it starts at once and says nothing', async () => { const x = await run(); assert.equal(x.code, 0, x.out); assert.doesNotMatch(x.out, /waited/); });
} finally { srv.closeAllConnections(); srv.close(); rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
