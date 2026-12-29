#!/usr/bin/env node
// skills/stardust/scripts/test/browser-hang.test.mjs — a browser that stops answering ends no script: a real one, held with
// SIGSTOP, once while it closes and once in the middle of a page; a page whose script never ends; and the page check, which reads such a page again.
// Run: node plugins/stardust/skills/stardust/scripts/test/browser-hang.test.mjs
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import * as front from '../browser.mjs';

const { openBrowser } = front;
try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  playwright not importable from the scripts dir'); process.exit(0); }

process.env.STARDUST_BROWSER_PULSE_MS = '500';
const pidOf = async (b) => { const cdp = await b.newBrowserCDPSession(); const { processInfo } = await cdp.send('SystemInfo.getProcessInfo'); await cdp.detach(); return processInfo.find((p) => p.type === 'browser').id; };
const lives = async (pid) => { for (let i = 0; i < 40; i += 1) { try { process.kill(pid, 0); } catch { return false; } await new Promise((r) => setTimeout(r, 50)); } return true; }; // a process takes some ms to end
const hold = (pid) => { try { process.kill(-pid, 'SIGSTOP'); } catch { process.kill(pid, 'SIGSTOP'); } };
const seconds = async (job) => { const t = Date.now(); await job(); return (Date.now() - t) / 1000; };
const guard = setTimeout(() => { console.log('✗ a wait for the browser did not end'); process.exit(1); }, 120000);

for (const mode of ['chrome', 'plain']) {
  let b = await openBrowser({ mode }); let page = await (await b.newContext()).newPage(); await page.setContent('<h1>Hello</h1>'); let pid = await pidOf(b);
  hold(pid); let took = await seconds(() => b.close());
  assert.ok(took < 20, `closing took ${took} s`); assert.ok(!await lives(pid), 'the browser still runs'); console.log(`✓ ${mode}: stopped while closing: gone after ${took.toFixed(1)} s`);

  b = await openBrowser({ mode }); page = await (await b.newContext()).newPage(); await page.setContent('<h1>Hello</h1>'); pid = await pidOf(b);
  await new Promise((r) => setTimeout(r, 3000)); assert.ok(b.isConnected(), 'a browser that answers was stopped');
  const read = page.evaluate(() => new Promise(() => {})).then(() => 'answered', (e) => e.message); hold(pid);
  took = await seconds(async () => assert.match(await read, /closed|crashed/)); assert.ok(took < 10, `the read ended after ${took} s`); assert.ok(!b.isConnected());
  await assert.rejects(b.newContext()); await b.close(); assert.ok(!await lives(pid), 'the browser still runs'); console.log(`✓ ${mode}: stopped in the middle of a page: its read ended after ${took.toFixed(1)} s`);

  b = await openBrowser({ mode }); page = await (await b.newContext()).newPage(); await page.setContent('<h1>Hello</h1>'); pid = await pidOf(b);
  page.evaluate(() => { for (;;); }).catch(() => {}); await new Promise((r) => setTimeout(r, 300));
  const one = await seconds(() => page.close()); const all = await seconds(() => b.close()); assert.ok(one < 12 && all < 20, `${one} s, ${all} s`); assert.ok(!await lives(pid)); console.log(`✓ ${mode}: a script that never ends: page closed in ${one.toFixed(1)} s, browser in ${all.toFixed(1)} s`);
}
// the page check: what its browser did says nothing about the page, so it is read again in another one
const { readInTime } = await import('../../../replica/scripts/check-once.mjs');
const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end('<!doctype html><title>t</title><p>All here</p>'); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); });
const b = await openBrowser({ mode: 'chrome' }); const dead = await pidOf(b); const told = []; hold(dead);
const read = await readInTime(front, b, `http://127.0.0.1:${srv.address().port}/`, 360, null, [], { told: (n, why) => told.push(why) }); await b.close(); srv.closeAllConnections(); srv.close();
assert.ok(!read.error && read.look, read.error); assert.deepEqual(told, ['its browser had stopped']); console.log('✓ the page check reads such a page again, in another browser');
clearTimeout(guard); console.log('browser-hang: all checks passed'); process.exit(0);
