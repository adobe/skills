#!/usr/bin/env node
/** run-queue.mjs: one queue for all processes, first come first served; a stopped holder's place is taken over. Run: node run-queue.test.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { lanes, machine, machineLog, notInMine, withBrowser } from '../run-queue.mjs';

const LIB = pathToFileURL(new URL('../run-queue.mjs', import.meta.url).pathname).href;
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); }); let failed = 0;
const check = async (name, fn) => { const dir = mkdtempSync(join(tmpdir(), 'run-queue-')); try { await fn(dir); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 900)}`); } finally { rmSync(dir, { recursive: true, force: true }); } };
const child = (dir, code) => spawn(process.execPath, ['--input-type=module', '-e', `import { withBrowser } from ${JSON.stringify(LIB)}; import { appendFileSync } from 'node:fs'; const dir = ${JSON.stringify(dir)}; const sleep = (ms) => new Promise((r) => setTimeout(r, ms)); const note = (s) => appendFileSync(${JSON.stringify(`${dir}.log`)}, s + '\\n'); ${code}`], { stdio: 'inherit' });
const ended = (c) => new Promise((r) => { c.on('exit', r); });

await check('three processes with three jobs each never hold more than three places, and every job runs', async (dir) => {
  const kids = [1, 2, 3].map(() => child(dir, 'await Promise.all([1, 2, 3].map(() => withBrowser(async () => { note("+"); await sleep(150); note("-"); }, { dir, pollMs: 20 })));')); await Promise.all(kids.map(ended));
  const l = readFileSync(`${dir}.log`, 'utf8').trim().split('\n'); rmSync(`${dir}.log`); let n = 0; let most = 0; for (const x of l) { n += x === '+' ? 1 : -1; most = Math.max(most, n); }
  assert.equal(l.length, 18); assert.equal(most, 3); assert.deepEqual(readdirSync(dir), []);
});
await check('first come, first served: who asks again does not overtake who waits', async (dir) => {
  const order = []; const job = (n, ms = 30) => withBrowser(async () => { order.push(n); await sleep(ms); }, { slots: 1, dir, pollMs: 15 });
  const a = job('a', 80).then(() => job('a again')); await sleep(20); const b = job('b'); await sleep(10); await Promise.all([a, b]); assert.deepEqual(order, ['a', 'b', 'a again']);
});
await check('a killed holder and a killed waiter block nobody', async (dir) => {
  const k = child(dir, 'await Promise.all([1, 2].map(() => withBrowser(async () => { note("in"); await sleep(60000); }, { slots: 1, dir })));');
  for (let i = 0; i < 100 && readdirSync(dir).length < 2; i += 1) await sleep(50); await sleep(100); k.kill('SIGKILL'); await ended(k); rmSync(`${dir}.log`, { force: true }); assert.equal(readdirSync(dir).length, 2, 'a place and a ticket are left');
  let t = null; await withBrowser(async () => {}, { slots: 1, dir, pollMs: 20, told: (x) => { t = x; } }); assert.ok(t.waited < 3, JSON.stringify(t)); assert.deepEqual(readdirSync(dir), []);
});
await check('a process that holds the only place starts another: its jobs run in that place one after the other, and wait like all once it is given back', async (base) => {
  const dir = join(base, 'browsers'); const was = process.env.STARDUST_BROWSER_HOLDERS; const run = 'const one = () => withBrowser(async () => { note("+"); await sleep(150); note("-"); }, { slots: 1, dir, pollMs: 20 }); await Promise.all([one(), one(), one()]);';
  await withBrowser(async () => { const k = child(dir, run); assert.equal(await Promise.race([ended(k).then(() => 'ended'), sleep(8000).then(() => { k.kill('SIGKILL'); return 'it waits for the process that waits for it'; })]), 'ended'); }, { slots: 1, dir }); assert.equal(readFileSync(`${dir}.log`, 'utf8').trim().split('\n').join(''), '+-+-+-');
  let other = null; const k = child(dir, `await sleep(300); ${run}`); process.env.STARDUST_BROWSER_HOLDERS = ''; const k2 = child(dir, 'await withBrowser(async () => { note("2+"); await sleep(900); note("2-"); }, { slots: 1, dir, pollMs: 20 });'); process.env.STARDUST_BROWSER_HOLDERS = was || ''; other = await Promise.all([ended(k), ended(k2)]); assert.ok(other);
  assert.match(readFileSync(`${dir}.log`, 'utf8').trim().split('\n').slice(6).join(''), /^2\+2-\+-\+-\+-$/); assert.deepEqual(readdirSync(dir), []);
});
await check('two processes started by the holder of the only place share it, one job at a time; one started beside its work, not to be waited for, asks for its own', async (base) => {
  const dir = join(base, 'browsers'); const run = 'await Promise.all([1, 2].map(() => withBrowser(async () => { note("+"); await sleep(200); note("-"); }, { slots: 1, dir, pollMs: 20 })));'; const log = () => { try { return readFileSync(`${dir}.log`, 'utf8').trim().split('\n').join(''); } catch { return ''; } };
  await withBrowser(() => Promise.all([child(dir, run), child(dir, run)].map(ended)), { slots: 1, dir }); assert.equal(log(), '+-+-+-+-'); let k = null;
  await withBrowser(async () => { const was = process.env.STARDUST_BROWSER_HOLDERS; Object.assign(process.env, notInMine()); k = child(dir, run.replaceAll('"+"', '"b"')); process.env.STARDUST_BROWSER_HOLDERS = was; await sleep(1200); assert.equal(log(), '+-+-+-+-', 'it works while the only place is in use'); }, { slots: 1, dir }); await ended(k); assert.equal(log(), '+-+-+-+-b-b-'); assert.deepEqual(readdirSync(dir), []);
});
await check('a job that throws gives its place back; its time is told', async (dir) => {
  let t = null; await assert.rejects(withBrowser(async () => { await sleep(120); throw new Error('no'); }, { slots: 1, dir, told: (x) => { t = x; } }), /no/); assert.ok(t.took >= 0.1 && t.waited < 1); assert.deepEqual(readdirSync(dir), []);
});
await check('lanes: at most n at once, an urgent one goes before those that wait', async () => {
  const lane = lanes(1); const order = []; await Promise.all([lane(async () => { order.push(1); await sleep(20); }), lane(async () => order.push(2)), lane(async () => order.push(3), true)]); assert.deepEqual(order, [1, 3, 2]);
});
await check('the machine is measured once for all processes', async (dir) => {
  writeFileSync(join(dir, 'place-0'), String(process.pid)); const m = machine({ all: 0, busy: 0 }, dir).line; assert.ok(m.cpus > 0 && m.busyPct >= 0 && m.busyPct <= 100 && m.usedMB > 0 && m.usedMB <= m.totalMB, JSON.stringify(m)); assert.equal(m.browsers, 1);
  const lines = []; const stops = [1, 2, 3].map(() => machineLog((l) => lines.push(l), { dir, everyMs: 200 })); await Promise.all([sleep(700)]); stops.forEach((s) => s()); assert.ok(lines.length >= 2 && lines.length <= 4, `${lines.length} lines`);
});
console.log(failed ? `\nrun-queue: ${failed} check(s) failed` : '\nrun-queue: all checks passed'); process.exitCode = failed ? 1 : 0;
