#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** crawl.mjs --dynamics: which script of the page asked for which, and whether before or after the cookie question was answered. Real browser, a made-up local site.   node test/crawl-scripts.test.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  crawl-scripts (playwright not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = (n, f) => { try { f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${String(e.message).slice(0, 1500)}`); } };
const add = (src) => `var e=document.createElement('script');e.async=true;e.src='${src}';document.head.append(e);`; let port = 0; const vendor = (f) => `http://localhost:${port}/${f}`;
const page = (title) => `<!doctype html><html><head><title>${title}</title><script>window.dataLayer=[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{ad_storage:'denied'});dataLayer.push({pageType:'home'});dataLayer.push({event:'gtm.js'});${add('VENDOR/box.js?id=GTM-ABC1234&rnd=77')}</script></head><body><h1>${title}</h1><p>${'Some words of the page. '.repeat(30)}</p>
<div id="bar" class="cookie-banner" role="dialog" aria-label="Cookies" style="position:fixed;bottom:0;background:#fff;padding:20px"><p>We use cookies.</p><button id="y">Accept all cookies</button></div><script>if(localStorage.ok)bar.remove();else y.onclick=function(){localStorage.ok=1;bar.remove();${add('VENDOR/late.js')}}</script></body></html>`;
const server = createServer((q, r) => { const f = q.url.split('?')[0]; const js = { '/box.js': add(vendor('question.js')), '/question.js': '1', '/late.js': '1' }[f]; const html = ['/', '/two'].includes(f) && page(f === '/' ? 'one' : 'two').replaceAll('VENDOR/', vendor('')); r.writeHead(js || html ? 200 : 404, { 'content-type': js ? 'text/javascript' : 'text/html' }); r.end(js || html || 'no'); });
await new Promise((ok) => { server.listen(0, ok); }); port = server.address().port; const root = mkdtempSync(join(tmpdir(), 'crawl-scripts-')); const out = join(root, 'current');
const r = await new Promise((ok) => { let said = ''; const c = spawn(process.execPath, [fileURLToPath(new URL('../crawl.mjs', import.meta.url)), '--url', `http://127.0.0.1:${port}/`, '--pages', '/,/two', '--out', out, '--dynamics', '--concurrency', '1'], { cwd: root, env: { ...process.env, STARDUST_DIRECT: '1' } }); for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { said += d; }); c.once('exit', (code) => ok({ code, said })); });
const of = (slug) => JSON.parse(readFileSync(join(out, `pages/${slug}.json`), 'utf8')).dynamic.scripts; const here = `127.0.0.1:${port}`; const there = `localhost:${port}`;
check('the page\'s own script, the one it brings along and the one after the answer, each with who asked and when', () => {
  assert.equal(r.code, 0, r.said); const s = of('index'); assert.equal(s.answered, true, JSON.stringify(s)); assert.equal(s.remembered, false);
  assert.deepEqual(s.list.map((x) => [x.src.replace(vendor(''), ''), x.after]), [['box.js?id=GTM-ABC1234', false], ['question.js', false], ['late.js', true]], JSON.stringify(s.list)); assert.deepEqual(s.list[0].by, [here]); assert.ok(s.list[1].by.includes(there), JSON.stringify(s.list[1]));
});
check('what the page told Google\'s consent mode, and the names of what else it told the container', () => { const s = of('index'); assert.deepEqual(s.defaults, [{ ad_storage: 'denied' }]); assert.deepEqual(s.data, ['pageType']); assert.equal(s.layer, 'dataLayer'); });
check('a page of a visitor whose answer was still known says so', () => { const s = of('two'); assert.equal(s.answered, false); assert.equal(s.remembered, true); assert.ok(s.list.every((x) => x.after === null)); });
server.close(); server.closeAllConnections(); rmSync(root, { recursive: true, force: true }); process.exitCode = failed ? 1 : 0;
