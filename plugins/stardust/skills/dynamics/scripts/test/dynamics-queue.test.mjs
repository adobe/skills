#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** dynamics-check.mjs takes its browser from the queue of the page checks: it waits while they have all three, holds one place while it runs, and gives it back. Real Chrome.   Run: node <this file> */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { QUEUE, notInMine, withBrowser } from '../../../replica/scripts/run-queue.mjs';

try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  dynamics-queue (playwright not importable from the scripts dir)'); process.exit(0); }
const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'dynamics-check.mjs'); const cwd = mkdtempSync(join(tmpdir(), 'dynamics-queue-')); const dir = join(cwd, QUEUE); const places = () => readdirSync(dir).filter((f) => f.startsWith('place-')).length;
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const seen = []; const srv = createServer((q, r) => { seen.push({ at: Date.now(), places: places(), url: q.url, cookie: q.headers.cookie }); r.setHeader('set-cookie', 'seen=1; Path=/'); r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>t</title><h1>Here</h1>'); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
try {
  mkdirSync(join(cwd, 'stardust/dynamics'), { recursive: true }); mkdirSync(dir, { recursive: true }); writeFileSync(join(cwd, 'stardust/dynamics/parity.json'), JSON.stringify({ features: [{ id: 'a', feature: 'A page', class: 'x', status: 'done', checks: [{ type: 'load', path: '/' }] }] }));
  const run = (env = {}, ...args) => new Promise((ok) => { let out = ''; const c = spawn(process.execPath, [SCRIPT, '--origin', `http://127.0.0.1:${srv.address().port}`, ...args], { cwd, env: { ...process.env, ...notInMine(), STARDUST_MAX_BROWSERS: '', ...env } }); c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
  let free = 0; const held = withBrowser(() => new Promise((ok) => { setTimeout(() => { free = Date.now(); ok(); }, 3000); }), { slots: 3, takes: 3, dir });
  const r = await run(); await held;
  await check('it waits while a page check has every browser, and says so', () => { assert.equal(r.code, 0, r.out); assert.ok(seen.length && seen[0].at >= free, `first request ${seen[0]?.at - free} ms after`); assert.match(r.out, /waited [\d.]+ s for a browser/); });
  await check('it holds one place while it runs, none afterwards', () => { assert.ok(seen.every((x) => x.places === 1), JSON.stringify(seen)); assert.equal(places(), 0); });
  await check('a long one gives its place to a page that waits, after a feature, and goes on with the cookies it had', async () => {
    const one = (id) => ({ id, feature: id, class: 'x', status: 'open', checks: [{ type: 'dom-count', path: `/${id}`, selector: 'h1', min: 1 }] }); const file = join(cwd, 'stardust/dynamics/parity.json'); const was = readFileSync(file, 'utf8'); writeFileSync(file, JSON.stringify({ features: [one('p1'), one('p2')] }));
    seen.length = 0; let mid = 0; const c = run({ STARDUST_MAX_BROWSERS: '1', STARDUST_PART_MS: '1' }); while (!seen.length) await new Promise((ok) => { setTimeout(ok, 20); });
    await withBrowser(async () => { mid = Date.now(); await new Promise((ok) => { setTimeout(ok, 1500); }); }, { slots: 1, dir }); const x = await c; writeFileSync(file, was);
    assert.equal(x.code, 0, x.out); const [first, second] = ['/p1', '/p2'].map((p) => seen.filter((s) => s.url === p)); assert.ok(first[0].at < mid && second[0].at >= mid + 1500, JSON.stringify({ mid, first, second })); assert.match(second[0].cookie || '', /seen=1/);
  });
  await check('a form in the second part gets a browser that knows nobody, as in one part', async () => {
    const form = { id: 'form', feature: 'form', class: 'x', status: 'open', checks: [{ type: 'form-flow', path: '/form', submit: 'button', fill: { mail: 'a@example.com' } }] }; const file = join(cwd, 'stardust/dynamics/parity.json'); const was = readFileSync(file, 'utf8');
    const first = { id: 'p1', feature: 'p1', class: 'x', status: 'open', checks: [{ type: 'dom-count', path: '/p1', selector: 'h1', min: 1 }] }; writeFileSync(file, JSON.stringify({ features: [first, form, { ...first, id: 'p3', feature: 'p3' }] })); seen.length = 0; const c = run({ STARDUST_MAX_BROWSERS: '1', STARDUST_PART_MS: '1' });
    while (!seen.length) await new Promise((ok) => { setTimeout(ok, 20); }); await withBrowser(async () => {}, { slots: 1, dir }); await c; writeFileSync(file, was); const asked = seen.filter((s) => s.url === '/form'); assert.ok(asked.length > 0); assert.ok(!asked[0].cookie, JSON.stringify(asked)); assert.match(seen.filter((s) => s.url === '/p1').pop().cookie || '', /seen=1/);
  });
  await check('--open: the home page goes first, what worked is not used again, what failed is, and no report is written', async () => {
    const home = join(cwd, 'home.json'); writeFileSync(home, JSON.stringify({ pending: '360', by: process.pid })); seen.length = 0; let free1 = 0; setTimeout(() => { free1 = Date.now(); writeFileSync(home, '{}'); }, 2500);
    const file = join(cwd, 'stardust/dynamics/parity.json'); writeFileSync(file, JSON.stringify({ features: [{ id: 'p1', feature: 'p1', class: 'x', status: 'open', checks: [{ type: 'dom-count', path: '/p1', selector: 'h1', min: 1 }] }] }));
    rmSync(join(cwd, 'stardust/qa'), { recursive: true, force: true }); let x = await run({}, '--open', '--home', home); assert.equal(x.code, 0, x.out); assert.ok(seen[0].at >= free1); assert.ok(!existsSync(join(cwd, 'stardust/qa/dynamics-report.json')));
    seen.length = 0; x = await run({}, '--open'); assert.equal(x.code, 0, x.out); assert.equal(seen.length, 0);
    const l = JSON.parse(readFileSync(file, 'utf8')); l.features[0].checks[0].min = 5; writeFileSync(file, JSON.stringify(l)); for (const n of [1, 2, 3]) { seen.length = 0; x = await run({}, '--open'); assert.equal(x.code, n < 3 ? 1 : 0, `${n} ${x.out}`); assert.equal(seen.length > 0, n < 3); } x = await run({}, '--open', '--again'); assert.equal(x.code, 1, x.out); // not a third time on one build, unless asked
    l.features[0].checks[0].min = 1; writeFileSync(file, JSON.stringify(l)); x = await run(); assert.equal(x.code, 0, x.out); assert.equal(Object.values(JSON.parse(readFileSync(join(cwd, 'stardust/qa/features-used.json'), 'utf8')))[0].pass, true); // the full check notes too
  });
  await check('nobody there: it starts at once and says nothing', async () => { const x = await run(); assert.equal(x.code, 0, x.out); assert.doesNotMatch(x.out, /waited/); });
} finally { srv.closeAllConnections(); srv.close(); rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
