#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** measure-live.mjs visit: our page is measured when it is loaded and its blocks are there, also when something on it never stops asking for more. Real Chrome, our host made up.   node test/measure-live.test.mjs */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { QUIET_MS, openBrowser, openPage, visit } from '../measure-live.mjs';

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  measure-live (playwright not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (n, f) => { try { await f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${String(e.message).slice(0, 1500)}`); } };
const browser = await openBrowser({ mode: 'chrome' }); const URL_ = `https://main--made-up-${process.pid}--here.aem.page/a`;
const open = async (script, answer = async () => 'ok') => {
  const { ctx, page } = await openPage(browser, { width: 800, stateUrl: URL_ });
  await page.route('**/*', async (r) => (r.request().url() === URL_ ? r.fulfill({ contentType: 'text/html', body: `<!doctype html><title>t</title><h1>Ours</h1><script>${script}</script>` }) : r.fulfill({ contentType: 'text/plain', body: await answer() })));
  const t = Date.now(); try { const v = await visit(page, URL_, { timeoutMs: 20000, settle: { passes: 1, quietMs: 50 } }); return { ...v, ms: Date.now() - t, text: await page.evaluate(() => document.body.innerText) }; } finally { await ctx.close(); }
};
try {
  await check('something asks every 200 ms for ever: measured all the same, after the wait for quiet', async () => { const v = await open("setInterval(()=>fetch('/more').catch(()=>{}),200)"); assert.equal(v.status, 200); assert.ok(v.ms < QUIET_MS + 9500, `${v.ms} ms`); });
  await check('what a block asks for after the load is waited for', async () => { const v = await open("addEventListener('load',()=>fetch('/part').then((r)=>r.text()).then((t)=>{document.body.append(t)}))", async () => { await new Promise((ok) => { setTimeout(ok, 3500); }); return 'It came late'; }); assert.match(v.text, /It came late/); });
} finally { await browser.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
