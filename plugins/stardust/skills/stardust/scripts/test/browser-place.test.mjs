#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop, no-restricted-syntax */
/**
 * openBrowser takes one of the project's places for the browsers of a process: real Chrome, each script a process of its own in a project folder.
 * Never more than the places there are; who works inside a place asks for no second one and does not wait for itself; a holder that dies blocks nobody and lends nobody its place.
 *   node test/browser-place.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const FRONT = pathToFileURL(fileURLToPath(new URL('../browser.mjs', import.meta.url))).href; const dir = mkdtempSync(join(tmpdir(), 'browser-place-')); let ok = 0; let bad = 0; let files = 0; const kids = new Set();
const QUEUE = join(dir, 'stardust/.work/browsers'); const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const check = async (name, fn) => { try { await fn(); ok += 1; console.log(`ok   ${name}`); } catch (e) { bad += 1; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 12).join('\n     ')}`); } for (const c of kids) c.kill('SIGKILL'); rmSync(QUEUE, { recursive: true, force: true }); };
const places = () => { try { return readdirSync(QUEUE).filter((f) => /^place-\d+$/.test(f)).map((f) => Number(readFileSync(join(QUEUE, f), 'utf8'))); } catch { return []; } };
const until = async (is, what) => { for (let i = 0; i < 300; i += 1) { if (is()) return; await sleep(50); } throw new Error(`it did not come: ${what()}`); };
/** Starts `code` as a script of the run. → { c, out(), end } */
const start = (code, env = {}, cwd = dir) => {
  files += 1; const f = join(dir, `stardust/build/s${files}.mjs`); writeFileSync(f, `import { openBrowser } from ${JSON.stringify(FRONT)}; import { spawn } from 'node:child_process'; import { existsSync } from 'node:fs';
const wait = (ms) => new Promise((r) => { setTimeout(r, ms); }); const open = () => openBrowser({ mode: 'plain' }); ${code}`);
  let out = ''; const c = spawn(process.execPath, [f], { cwd, env: { ...process.env, STARDUST_BROWSER_HOLDERS: '', STARDUST_MAX_BROWSERS: '1', TMPDIR: dir, ...env } }); kids.add(c); for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; });
  const end = new Promise((r) => { c.on('close', (n) => { kids.delete(c); r(n); }); }); return { c, end, out: () => out, file: f };
};
const inTime = (p, what, ms = 40000) => { let t; return Promise.race([p, new Promise((_, no) => { t = setTimeout(() => no(new Error(`it never ended: ${what()}`)), ms); })]).finally(() => clearTimeout(t)); };
mkdirSync(join(dir, 'stardust/build'), { recursive: true }); writeFileSync(join(dir, 'stardust/state.json'), JSON.stringify({ site: { originUrl: 'http://www.source.test/' }, pages: [] }));

await check('five scripts, two places: never more than two browsers, and all five get one; nothing is left', async () => {
  let most = 0; const t = setInterval(() => { most = Math.max(most, places().length); }, 20); const l = [1, 2, 3, 4, 5].map(() => start("const b = await open(); console.log('+', Date.now()); await wait(400); console.log('-', Date.now()); await b.close();", { STARDUST_MAX_BROWSERS: '2' }));
  await inTime(Promise.all(l.map((s) => s.end)), () => l.map((s) => s.out()).join('|')); clearInterval(t); const turns = l.flatMap((s) => [...s.out().matchAll(/([+-]) (\d+)/g)].map((m) => [Number(m[2]), m[1] === '+' ? 1 : -1])).sort((a, b) => a[0] - b[0] || a[1] - b[1]); assert.equal(turns.length, 10, l.map((s) => s.out()).join('|'));
  let n = 0; let top = 0; for (const [, d] of turns) { n += d; top = Math.max(top, n); } assert.equal(top, 2); assert.equal(most, 2); assert.deepEqual(readdirSync(QUEUE), []);
});
await check('one place: two browsers of one process, and one of a process it starts, wait for nobody', async () => {
  const child = start("const b = await open(); console.log('child open'); await b.close();"); await child.end; // only its file is needed
  const s = start(`const l = await Promise.all([open(), open()]); console.log('two'); await l[0].close(); const c = spawn(process.execPath, [${JSON.stringify(child.file)}], { stdio: 'inherit' }); await new Promise((r) => { c.on('close', r); }); await l[1].close(); await wait(200); console.log('done');`);
  await inTime(s.end, s.out); assert.match(s.out(), /two[\s\S]*child open[\s\S]*done/); assert.deepEqual(readdirSync(QUEUE), []);
});
await check('a script that starts its browser itself, with the playwright of browser.mjs, waits for a place as well', async () => {
  const l = ['(await F.loadPlaywright()).chromium.launch()', `(await F.loadPlaywright()).chromium.launchPersistentContext(${JSON.stringify(join(dir, 'profile'))})`].map((way) => start(`const F = await import(${JSON.stringify(FRONT)}); const b = await ${way}; console.log('+', Date.now()); await wait(500); console.log('-', Date.now()); await b.close();`));
  await inTime(Promise.all(l.map((s) => s.end)), () => l.map((s) => s.out()).join('|')); const [a, b] = l.map((s) => [...s.out().matchAll(/[+-] (\d+)/g)].map((m) => Number(m[1]))).sort((x, y) => x[0] - y[0]); assert.ok(a.length === 2 && b.length === 2 && a[1] <= b[0], l.map((s) => s.out()).join('|')); assert.deepEqual(readdirSync(QUEUE), []);
});
await check('a process started by a holder asks for its own place once the holder has given it back, and once it was killed', async () => {
  for (const [how, kill] of [["await b.close(); await wait(300); console.log('gave it back'); await wait(60000);", false], ['await wait(60000);', true]]) {
    const go = join(dir, `go-${kill}`); const child = start('process.exit(0)'); await child.end; writeFileSync(child.file, `import { openBrowser } from ${JSON.stringify(FRONT)}; import { existsSync } from 'node:fs'; console.log('child', process.pid); while (!existsSync(${JSON.stringify(go)})) await new Promise((r) => { setTimeout(r, 30); }); const b = await openBrowser({ mode: 'plain' }); console.log('child open'); await new Promise((r) => { setTimeout(r, 1500); }); await b.close();`);
    const s = start(`const b = await open(); const c = spawn(process.execPath, [${JSON.stringify(child.file)}], { stdio: 'inherit' }); ${how}`); await until(() => /child \d+/.test(s.out()) && (kill || /gave it back/.test(s.out())), s.out);
    const pid = Number(/child (\d+)/.exec(s.out())[1]); if (kill) s.c.kill('SIGKILL'); else assert.deepEqual(places(), []); await sleep(100); writeFileSync(go, ''); await until(() => /child open/.test(s.out()), s.out); assert.deepEqual(places(), [pid], 'the place is in its own name'); await until(() => !places().length, s.out); s.c.kill('SIGKILL');
  }
});
await check('a holder that was killed blocks nobody', async () => {
  const s = start("const b = await open(); console.log('has it'); await wait(60000);"); await until(() => /has it/.test(s.out()), s.out); s.c.kill('SIGKILL'); await s.end; assert.equal(places().length, 1, 'its place is left'); const n = start("const b = await open(); console.log('open'); await b.close();"); await inTime(n.end, n.out); assert.match(n.out(), /open/); assert.deepEqual(readdirSync(QUEUE), []);
});
await check('a browser that does not start gives its place back; so does a forgotten script after its time, with a line, and one that waits says why', async () => {
  const f = start("await openBrowser({ mode: 'plain', launchOptions: { executablePath: '/nowhere/chrome' } }).catch(() => console.log('failed')); await wait(200); const b = await open(); console.log('open'); await b.close();"); await inTime(f.end, f.out); assert.match(f.out(), /failed[\s\S]*open/);
  const s = start("const b = await open(); console.log('has it'); await wait(60000);", { STARDUST_OWN_BROWSER_MS: '7000' }); await until(() => /has it/.test(s.out()), s.out); const n = start("const b = await open(); console.log('open'); await b.close();"); await inTime(n.end, n.out); assert.match(n.out(), /all 1 browsers of this project are in use[\s\S]*open/); assert.match(s.out(), /its place goes to the next one/);
});
await check('outside a project nothing waits and nothing is written', async () => { const other = mkdtempSync(join(tmpdir(), 'no-project-')); const f = join(other, 'x.mjs'); writeFileSync(f, `import { openBrowser } from ${JSON.stringify(FRONT)}; const b = await openBrowser({ mode: 'plain' }); await b.close(); console.log('open');`); let out = ''; const c = spawn(process.execPath, [f], { cwd: other }); c.stdout.on('data', (d) => { out += d; }); await new Promise((r) => { c.on('close', r); }); assert.match(out, /open/); assert.ok(!existsSync(join(other, 'stardust'))); rmSync(other, { recursive: true }); });
rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); console.log(`${ok} ok, ${bad} failed`); process.exitCode = bad ? 1 : 0;
