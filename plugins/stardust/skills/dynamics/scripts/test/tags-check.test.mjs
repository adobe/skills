#!/usr/bin/env node
/* eslint-disable no-console, no-await-in-loop, no-restricted-syntax, max-len, object-curly-newline */
/** tags-check.mjs in a real browser: its lock lets nothing out, and our page under the customer's address starts the live tags or fails. Local servers only.   Run: node <this file> */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeOf, hostsOf, tagsOf } from '../live-tags.mjs';
import { goto, openBrowser } from '../lib.mjs';
import { LOCK, checkTags, visitor } from '../tags-check.mjs';

try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  tags-check (playwright not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const listen = (s, host) => new Promise((ok) => { s.listen(0, host, () => ok(s.address().port)); });
let files = {}; const own = createServer((q, r) => { const f = files[q.url.split('?')[0]]; r.statusCode = f === undefined ? 404 : 200; r.setHeader('content-type', q.url.includes('.js') ? 'text/javascript' : 'text/html'); r.end(f ?? ''); }); const origin = `http://127.0.0.1:${await listen(own, '127.0.0.1')}`;
const hits = new Set(); const sink = createServer((q, r) => { hits.add(q.url); r.setHeader('access-control-allow-origin', '*'); r.end('x'); }); sink.on('upgrade', (q, s) => { hits.add(q.url); s.destroy(); }); const port = await listen(sink, '0.0.0.0');

const HERE = 'www.example.com'; const source = `https://${HERE}/`; const hosts = hostsOf(source); const GTM = 'https://www.googletagmanager.com/gtm.js?id=GTM-ABC1234'; const OT = 'https://cdn.cookielaw.org/scripttemplates/otSDKStub.js';
const rec = (list, more = {}) => tagsOf([{ url: source, html: '<script data-domain-script="b5"></script>', dynamic: { scripts: { answered: true, answer: { label: 'Accept all', in: '#onetrust-banner-sdk' }, asks: [], looked: true, defaults: [], ...more, list: list.map(([src, after]) => ({ src, by: [HERE], after })) } } }]);
const PANEL = `<div class="cookie-banner" role="dialog" aria-label="Cookies" style="position:fixed;bottom:0;background:#fff;padding:20px"><p>We use cookies to measure visits.</p><button id="y">Accept all cookies</button> <button id="n">Reject all</button></div>
<script type="module">import { allowTags } from '/scripts/martech.js'; const b = document.querySelector('.cookie-banner'); const say = (v) => { localStorage.setItem('ok', v); b.remove(); if (v === '1') allowTags(); }; if (localStorage.getItem('ok') !== null) say(localStorage.getItem('ok')); else { y.onclick = () => say('1'); n.onclick = () => say(NO); }</script>`;
const page = (body) => `<!doctype html><html><head><title>x</title></head><body><main><h1>Hello</h1><p>Some text.</p></main>${body}</body></html>`; const START = '<script type="module">import "/scripts/martech.js";</script>';
const run = (live, body, martech = codeOf(live, hosts)) => { files = { '/': page(body), '/scripts/martech.js': martech }; return checkTags({ origin, source, live, code: { 'scripts/martech.js': martech }, wait: 1500 }); };
try {
  await check('the lock: beacon, socket, worker, image and a beacon on leaving reach nobody, by name and by address; without it they all arrive', async () => {
    const leak = (h) => `<script>const o='${h}:${port}';navigator.sendBeacon('http://'+o+'/beacon','x');try{new WebSocket('ws://'+o+'/socket')}catch{};new Image().src='http://'+o+'/img';new Worker(URL.createObjectURL(new Blob(["fetch('http://"+o+"/worker').catch(()=>{});new WebSocket('ws://"+o+"/worker-socket')"])));addEventListener('pagehide',()=>navigator.sendBeacon('http://'+o+'/bye','x'))</script>`;
    const local = '--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebRTC,BlockInsecurePrivateNetworkRequests,PrivateNetworkAccessSendPreflights'; // else the browser itself keeps a page from this machine
    for (const args of [LOCK, []]) {
      const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: true, args: [...args, local] } }); hits.clear();
      for (const h of ['localhost', '127.0.0.1']) { const ctx = await browser.newContext(); await ctx.route('http://127.0.0.1:9/**', (r) => r.fulfill({ contentType: 'text/html', body: page(leak(h)) })); const p = await ctx.newPage(); await p.goto('http://127.0.0.1:9/'); assert.equal(await p.locator('h1').innerText(), 'Hello'); await p.waitForTimeout(1000); await p.goto('about:blank'); await p.waitForTimeout(300); await ctx.close(); }
      await browser.close(); if (args.length) assert.deepEqual([...hits], []); else assert.deepEqual([...hits].sort(), ['/beacon', '/bye', '/img', '/socket', '/worker', '/worker-socket']);
    }
  });
  await check('a visitor of the customer\'s address gets our files, and what the page asks elsewhere is noted and stays here', async () => {
    files = { '/': page(`<script src="/a.js"></script><script src="${GTM}"></script><img src="http://localhost:${port}/pixel">`), '/a.js': 'document.title = location.hostname;' }; hits.clear(); const browser = await openBrowser({ mode: 'plain', launchOptions: { headless: true, args: LOCK } });
    const v = await visitor(browser, { origin, as: `https://${HERE}` }); const p = await v.ctx.newPage(); await goto(p, source); assert.equal(await p.title(), HERE); assert.ok(v.asked.some((a) => a.url === GTM)); assert.ok(v.asked.some((a) => a.url.endsWith('/pixel'))); assert.equal(hits.size, 0); await browser.close();
  });
  const once = rec([[GTM, false]], { answered: false }); const yes = rec([[GTM, true]]); const both = rec([[OT, false], [GTM, false]], { defaults: [{ ad_storage: 'denied' }] }); const unknown = tagsOf([{ url: source, html: `<script src="${GTM}"></script>` }]);
  assert.deepEqual([once.how, yes.how, both.how, unknown.how], ['no-question', 'after-yes', 'service', 'unknown']);
  const ok = (r, re) => { assert.equal(r.pass, true, r.detail); assert.match(r.detail, re); }; const no = (r, re) => { assert.equal(r.pass, false, r.detail); assert.match(r.detail, re); };
  await check('at once: right as written, wrong when nobody starts it', async () => { ok(await run(once, START), /GTM-ABC1234.*at once/); no(await run(once, ''), /does not load/); });
  await check('service, container and the default for consent in the live order; the other way round fails', async () => { ok(await run(both, START), /OneTrust \(b5\).*GTM-ABC1234/); no(await run(both, START, codeOf({ ...both, first: 'container' }, hosts)), /other way round/); });
  await check('our own panel: nothing before the yes, all after, again for who comes back, nothing after a no', async () => ok(await run(yes, PANEL.replace('NO', "'0'")), /nothing before the visitor's yes.*nothing after a no/));
  await check('a panel that loads them after a no as well fails, one that does not ask fails, one that loads before fails', async () => { no(await run(yes, PANEL.replace('NO', "'1'")), /after the visitor's no/); no(await run(yes, START), /shows no cookie question/); no(await run(yes, START, codeOf(once, hosts)), /before the visitor's answer/); });
  await check('unknown: off passes and is the owner\'s; on without a question fails; on and waiting for our panel passes', async () => {
    const off = await run(unknown, START); ok(off, /switched off/); assert.equal(off.off, true); const on = codeOf(unknown, hosts).replace('const ON = false', 'const ON = true').replace(/$/, '\n'); assert.match(on, /const ON = true/); no(await run(unknown, START, `${on}\nallowTags();\n`), /nobody can show/); ok(await run(unknown, PANEL.replace('NO', "'0'"), on.replace(/\nallowTags\(\);\s*$/, '\n')), /nothing before/);
  });
  await check('tags on our own address fail', async () => no(await run(once, START, codeOf(once, [...hosts, '127.0.0.1'])), /on our own address/));
  await check('a page that does not answer fails', async () => { files = {}; no(await checkTags({ origin, source, live: once, code: {}, wait: 100 }), /could not be opened as www\.example\.com: \/ answers 404/); });
  await check('dynamics-check --require-operated runs it for a same-design move, writes the owner\'s line first and fails without the tags; not for another flow', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'tags-check-')); const put = (f, t) => { mkdirSync(join(cwd, f, '..'), { recursive: true }); writeFileSync(join(cwd, f), typeof t === 'string' ? t : JSON.stringify(t)); };
    put('stardust/dynamics/parity.json', { features: [] }); put('stardust/current/pages/index.json', { slug: 'index', url: source, dynamic: { scripts: { answered: false, asks: [], looked: true, defaults: [], list: [{ src: GTM, by: [HERE], after: null }] } } });
    const go = (flow, martech) => new Promise((done) => { put('stardust/state.json', { flow, site: { originUrl: source }, pages: [{ slug: 'index', url: source }] }); put('scripts/martech.js', martech); files = { '/': page(START), '/scripts/martech.js': martech }; const c = spawn(process.execPath, [fileURLToPath(new URL('../dynamics-check.mjs', import.meta.url)), '--origin', origin, '--require-operated'], { cwd, env: { ...process.env, STARDUST_DIRECT: '1' } }); let said = ''; c.stderr.on('data', (d) => { said += d; }); c.on('exit', () => done({ said, rows: JSON.parse(readFileSync(join(cwd, 'stardust/qa/dynamics-report.json'), 'utf8')).results.filter((x) => x.type === 'tags'), md: readFileSync(join(cwd, 'stardust/qa/dynamics-report.md'), 'utf8') })); });
    try {
      const good = await go('replica', codeOf(once, hosts)); assert.equal(good.rows[0]?.pass, true, good.said); assert.match(good.md, /## For the owner\n\n- \*\*These start by themselves on www\.example\.com\*\*.*GTM-ABC1234/);
      const bad = await go('replica', 'export {};'); assert.equal(bad.rows[0]?.pass, false); assert.match(bad.said, /FAIL tags of the live site/); assert.deepEqual((await go('redesign', 'export {};')).rows, []);
    } finally { rmSync(cwd, { recursive: true, force: true }); }
  });
} finally { own.close(); sink.close(); own.closeAllConnections(); sink.closeAllConnections(); }
console.log(failed ? `${failed} failed` : 'tags-check: all passed'); process.exitCode = failed ? 1 : 0;
