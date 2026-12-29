#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * live-session keepIn: what a page of ours asks of a measuring or advertising service never leaves the browser, and the page neither fails nor waits
 * for it. With a real Chrome, whose names for those services lead to a server here: it has to stay without a request.   node test/measuring.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { goto, isOurs, keepIn, keptIn, measures, newContext, openBrowser } from '../browser.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
const vendors = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'dynamics', 'scripts', 'vendors.json'), 'utf8')).vendors.map((v) => ({ ...v, re: new RegExp(v.match, 'i') }));

await check('only what measures: tag managers, analytics, recorders, ad pixels; never what a visitor sees, nor what changes the page', () => {
  for (const u of ['https://www.googletagmanager.com/gtm.js?id=GTM-X', 'https://region1.google-analytics.com/g/collect?v=2', 'https://www.google.com/ccm/collect?a=1', 'https://assets.adobedtm.com/a/launch-1.min.js', 'https://x.sc.omtrdc.net/b/ss/a/1', 'https://metrics.example.com/b/ss/a/1',
    'https://sst.example.com/gtm.js?id=GTM-X', 'https://connect.facebook.net/en_US/fbevents.js', 'https://www.facebook.com/tr/?id=1', 'https://px.ads.linkedin.com/collect', 'https://munchkin.marketo.net/munchkin.js', 'www.googletagmanager.com']) assert.ok(measures(u), u);
  for (const u of ['https://apps.bazaarvoice.com/a.js', 'https://widget.trustpilot.com/a', 'https://cdn.cookielaw.org/otSDKStub.js', 'https://js.hsforms.net/forms/v2.js', 'https://js.hs-scripts.com/1.js', 'https://app-ab1.marketo.com/js/forms2/js/forms2.min.js', 'https://www.google.com/maps/embed',
    'https://www.youtube.com/embed/x', 'https://connect.facebook.net/en_US/sdk.js', 'https://www.googleoptimize.com/a.js', 'https://a.tt.omtrdc.net/rest', 'https://cdn.example.com/scripts/alloy.min.js', 'https://metrics.example.com/chart.json', 'https://notgoogle-analytics.com/a', 'not an address']) assert.ok(!measures(u), u);
});
await check('every host of the list is a measuring one in the vendor table too', () => {
  const list = readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'live-session.mjs'), 'utf8').match(/MEASURING_HOSTS = `([^`]+)`/)[1].split(/\s+/);
  const odd = list.filter((h) => { const v = vendors.find((x) => x.re.test(`https://${h}/x`)); return !v || v.class !== 'T' || !/^(tag manager|analytics|marketing|RUM)/.test(v.role); }); assert.deepEqual(odd, []);
});
await check('ours: this machine and the platform\'s preview addresses, never the source, wherever it is hosted', () => {
  const was = process.cwd(); const dir = mkdtempSync(join(tmpdir(), 'measuring-')); mkdirSync(join(dir, 'stardust')); process.chdir(dir);
  try {
    writeFileSync('stardust/state.json', JSON.stringify({ site: { originUrl: 'https://main--old--org.aem.live' } }));
    for (const u of ['http://localhost:3000/a', 'https://main--new--org.aem.page/', 'https://b--new--org.aem.live/']) assert.ok(isOurs(u), u);
    for (const u of ['https://www.example.com/', 'https://main--old--org.aem.live/a', 'file:///a.html']) assert.ok(!isOurs(u), u);
  } finally { process.chdir(was); rmSync(dir, { recursive: true, force: true }); }
});

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  the browser (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }
const listen = (answer) => new Promise((ok) => { const s = createServer(answer); s.listen(0, '127.0.0.1', () => ok({ s, port: s.address().port })); }); let hits = [];
const outside = await listen((q, r) => { hits.push(q.url); r.writeHead(200, { 'content-type': 'text/javascript', 'access-control-allow-origin': '*' }); r.end('window.tagRan = true;'); });
const T = `http://www.googletagmanager.com:${outside.port}`; const A = `http://www.google-analytics.com:${outside.port}`; const C = `http://widget.trustpilot.com:${outside.port}`;
// the container after "Accept", and all the ways a page sends a hit; the reviews are a service a visitor sees
const html = `<!doctype html><title>x</title><button id="ok">Accept</button><script>window.said = [];
 const ways = () => { new Image().src = '${A}/collect?v=1'; navigator.sendBeacon('${A}/g/collect?v=2', 'a'); fetch('${A}/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{}' }).then((r) => r.json()).then(() => said.push('fetch'), () => said.push('fetch failed'));
  const f = document.createElement('iframe'); f.src = '${T}/ns.html?id=GTM-X'; document.body.append(f); };
 ok.onclick = () => { const s = document.createElement('script'); s.src = '${T}/gtm.js?id=GTM-X'; s.onload = () => { said.push('loaded'); ways(); }; s.onerror = () => said.push('failed'); document.head.append(s); };
 const w = document.createElement('script'); w.src = '${C}/reviews.js'; document.head.append(w);</script>`;
const site = await listen((q, r) => { r.writeHead(200, { 'content-type': 'text/html' }); r.end(html); }); const url = `http://127.0.0.1:${site.port}/`;
const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: true, args: ['--host-resolver-rules=MAP *.googletagmanager.com 127.0.0.1,MAP *.google-analytics.com 127.0.0.1,MAP *.trustpilot.com 127.0.0.1'] } });
const visit = async (go) => {
  hits = []; const ctx = await newContext(browser); const page = await ctx.newPage(); const asked = []; const wrong = [];
  page.on('request', (q) => asked.push(q.url())); page.on('requestfailed', (q) => wrong.push(`failed ${q.url()}`)); page.on('pageerror', (e) => wrong.push(e.message)); page.on('console', (m) => { if (m.type() === 'error') wrong.push(m.text()); });
  await go(ctx, page); const before = asked.filter(measures).length; await page.click('#ok'); await page.waitForFunction(() => window.said.length > 1, null, { timeout: 5000 }).catch(() => {}); await page.waitForTimeout(500);
  const state = await page.evaluate(() => ({ said: window.said, ran: !!window.tagRan })); const kept = keptIn(ctx); await ctx.close(); return { ...state, asked, wrong, kept, before, out: hits.filter((u) => u !== '/reviews.js'), seen: hits.includes('/reviews.js') };
};
await check('without it the services get the hits (so this test would see one)', async () => { const v = await visit((ctx, page) => page.goto(url)); assert.ok(v.out.length >= 4, JSON.stringify(v.out)); assert.deepEqual(v.kept, {}); });
await check('through the front door nothing reaches them: the page asks after "Accept" and only then, gets an answer, and has no error', async () => {
  const v = await visit((ctx, page) => goto(page, url)); assert.deepEqual(v.out, []); assert.ok(v.seen, 'the reviews are asked for as before'); assert.equal(v.before, 0); assert.ok(v.asked.some((u) => u.includes('/gtm.js?id=GTM-X')));
  assert.deepEqual(v.said, ['loaded', 'fetch']); assert.deepEqual(v.wrong, []); assert.equal(v.kept[`www.googletagmanager.com:${outside.port}`], 2); assert.equal(v.kept[`www.google-analytics.com:${outside.port}`], 3);
});
await check('a build at an address the front door does not know: the tool says so', async () => { const v = await visit(async (ctx, page) => { await keepIn(ctx, url); await page.goto(url); }); assert.deepEqual(v.out, []); });
await browser.close(); outside.s.close(); site.s.close();
console.log(failed ? `\n${failed} failing` : '\nmeasuring: all checks passed'); process.exit(failed ? 1 : 0);
