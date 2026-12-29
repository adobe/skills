#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop */
/**
 * skills/replica/scripts/test/run-capped-family.test.mjs — a script that is ended at its deadline leaves no browser behind, also when it hears no SIGTERM any more.
 *   node test/run-capped-family.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEADLINE_EXIT, below, endAll, familyOf, runCapped } from '../run-capped.mjs';

const lives = async (pid) => { for (let i = 0; i < 60; i += 1) { try { process.kill(pid, 0); } catch { return false; } await new Promise((r) => { setTimeout(r, 50); }); } return true; };
assert.deepEqual(below(5, [[1, 0], [5, 1], [6, 5], [7, 6], [8, 1], [9, 5], [5, 7]]).sort(), [6, 7, 9]); assert.deepEqual(below(4, [[5, 1]]), []); endAll([undefined, NaN, 0, 1, -3]); console.log('✓ below: children and theirs, nobody else; endAll takes no pid that is none');
try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  playwright not importable from the scripts dir'); process.exit(0); }
const dir = mkdtempSync(join(tmpdir(), 'capped-family-')); const at = join(dir, 'pid'); const script = join(dir, 'opens.mjs');
writeFileSync(script, `const { openBrowser } = await import(${JSON.stringify(new URL('../../../stardust/scripts/browser.mjs', import.meta.url).href)}); const { writeFileSync } = await import('node:fs');
const b = await openBrowser({ mode: 'chrome' }); const p = await (await b.newContext()).newPage(); await p.setContent('<h1>Hello</h1>'); const { processInfo } = await (await b.newBrowserCDPSession()).send('SystemInfo.getProcessInfo');
writeFileSync(${JSON.stringify(at)}, String(processInfo.find((x) => x.type === 'browser').id)); if (process.argv[2] === 'deaf') for (;;); await new Promise(() => { setInterval(() => {}, 1000); });\n`);
for (const how of ['deaf', 'hears']) {
  rmSync(at, { force: true }); const code = await runCapped(process.execPath, [script, how], { timeoutSec: 8, label: how }); assert.equal(code, DEADLINE_EXIT); const pid = Number(readFileSync(at, 'utf8')); assert.ok(pid > 1); assert.ok(!await lives(pid), `${how}: the browser ${pid} still runs`);
  console.log(`✓ ${how === 'deaf' ? 'a script that hears nothing any more' : 'a script that ends at SIGTERM'}: its browser is gone with it`);
}
assert.ok(!familyOf(process.pid).some((p) => p === 1)); rmSync(dir, { recursive: true, force: true }); console.log('run-capped-family: all checks passed'); process.exit(0);
