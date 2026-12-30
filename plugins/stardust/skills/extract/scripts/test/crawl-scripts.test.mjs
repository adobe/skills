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
import { dismissConsent } from '../crawl.mjs';

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  crawl-scripts (playwright not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = (n, f) => { try { f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${String(e.message).slice(0, 4000)}`); } };
const add = (src) => `var e=document.createElement('script');e.async=true;e.src='${src}';document.head.append(e);`; let port = 0; const vendor = (f) => `http://localhost:${port}/${f}`;
const page = (title) => `<!doctype html><html><head><title>${title}</title><script>window.dataLayer=[];function gtag(){dataLayer.push(arguments)}gtag('consent','default',{ad_storage:'denied'});dataLayer.push({pageType:'home'});dataLayer.push({event:'gtm.js'});${add('VENDOR/box.js?id=GTM-ABC1234&rnd=77')}</script></head><body><h1>${title}</h1><p>${'Some words of the page. '.repeat(30)}</p>
<div id="bar" class="cookie-banner" role="dialog" aria-label="Cookies" style="position:fixed;bottom:0;background:#fff;padding:20px"><p>We use cookies.</p><button id="y">Accept all cookies</button></div><script>if(localStorage.ok)bar.remove();else y.onclick=function(){localStorage.ok=1;bar.remove();${add('VENDOR/late.js')}}</script></body></html>`;
const plain = (body) => `<!doctype html><html><head><title>x</title></head><body><h1>x</h1><p>${'Some words of the page. '.repeat(30)}</p>${body}</body></html>`; const over = 'style="position:fixed;bottom:0;background:#fff;padding:20px"';
const LONE = { // each opened alone, by a visitor the site does not know
  '/unread': plain(`<div class="cookie-banner" ${over}><p>Wir verwenden Cookies.</p><button>Einstellungen</button><button>Nur notwendige Cookies zulassen, bitte</button></div>`),
  '/note': plain(`<div id="note" ${over}><p>Our newsletter.</p><button onclick="note.remove()">OK</button></div><button>Cookie-Einstellungen</button>`),
  '/blind': plain(`<div class="cookie-banner" ${over}><p>Wir verwenden Cookies.</p></div><script>const own = Element.prototype.checkVisibility; Element.prototype.checkVisibility = function f(o) { if (/consentTracesInPage/.test(new Error().stack)) throw new Error('broken'); return own.call(this, o); };</script>`),
  '/no': plain(`<div id="bar" ${over}><p>We use cookies.</p><a href="#" onclick="bar.remove();${add('VENDOR/late.js').replaceAll("'", '&#39;')}return false">Decline</a></div>`),
  '/late': plain(`<div id="note" ${over}><p>Our newsletter.</p><button onclick="${add('VENDOR/early.js').replaceAll("'", '&#39;')}">Allow all</button></div><div id="bar" style="position:fixed;top:0;background:#fff;padding:20px"><p>We use cookies.</p><button onclick="setTimeout(function(){bar.remove();${add('VENDOR/late.js').replaceAll("'", '&#39;')}},50)">Accept</button></div>`),
};
const server = createServer((q, r) => { const f = q.url.split('?')[0]; const js = { '/box.js': add(vendor('question.js')), '/question.js': '1', '/late.js': '1', '/early.js': '1' }[f]; const html = LONE[f]?.replaceAll('VENDOR/', vendor('')) || (['/', '/two'].includes(f) && page(f === '/' ? 'one' : 'two').replaceAll('VENDOR/', vendor(''))); r.writeHead(js || html ? 200 : 404, { 'content-type': js ? 'text/javascript' : 'text/html' }); r.end(js || html || 'no'); });
await new Promise((ok) => { server.listen(0, ok); }); port = server.address().port; const root = mkdtempSync(join(tmpdir(), 'crawl-scripts-')); const out = join(root, 'current');
const crawl = (pages, to) => new Promise((ok) => { let said = ''; const cwd = mkdtempSync(join(root, 'w-')); const c = spawn(process.execPath, [fileURLToPath(new URL('../crawl.mjs', import.meta.url)), '--url', `http://127.0.0.1:${port}${pages.split(',')[0]}`, '--pages', pages, '--out', to, '--dynamics', '--concurrency', '1'], { cwd, env: { ...process.env, STARDUST_DIRECT: '1' } }); for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { said += d; }); c.once('exit', (code) => ok({ code, said })); });
const r = await crawl('/,/two', out);
const of = (slug) => JSON.parse(readFileSync(join(out, `pages/${slug}.json`), 'utf8')).dynamic.scripts; const here = `127.0.0.1:${port}`; const there = `localhost:${port}`;
check('the page\'s own script, the one it brings along and the one after the answer, each with who asked and when', () => {
  assert.equal(r.code, 0, r.said); const s = of('index'); assert.equal(s.answered, true, JSON.stringify(s)); assert.equal(s.answer.label, 'Accept all cookies'); assert.match(s.answer.in, /cookie-banner/); assert.equal(s.remembered, false);
  assert.deepEqual(s.list.map((x) => [x.src.replace(vendor(''), ''), x.after]), [['box.js?id=GTM-ABC1234', false], ['question.js', false], ['late.js', true]], JSON.stringify(s.list)); assert.deepEqual(s.list[0].by, [here]); assert.ok(s.list[1].by.includes(there), JSON.stringify(s.list[1]));
});
check('what the page told Google\'s consent mode, and the names of what else it told the container', () => { const s = of('index'); assert.deepEqual(s.defaults, [{ ad_storage: 'denied' }]); assert.deepEqual(s.data, ['pageType']); assert.equal(s.layer, 'dataLayer'); });
check('a page of a visitor whose answer was still known says so', () => { const s = of('two'); assert.equal(s.answered, false); assert.equal(s.remembered, true); assert.ok(s.list.every((x) => x.after === null)); });
for (const f of Object.keys(LONE)) { const to = join(root, f.slice(1)); const x = await crawl(f, to); LONE[f] = { said: x.said, s: JSON.parse(readFileSync(join(to, `pages/${f.slice(1)}.json`), 'utf8')).dynamic.scripts, html: readFileSync(join(to, `pages/${f.slice(1)}.html`), 'utf8') }; }
check('a question the capture could not answer is taken out of the saved page and still stands in its record', () => { const { s, html } = LONE['/unread']; assert.equal(s.answered, false); assert.equal(s.looked, true); assert.doesNotMatch(html, /cookie-banner/); assert.ok(s.asks.some((x) => x.kind === 'name' && x.text === '.cookie-banner'), JSON.stringify(s.asks)); assert.ok(s.asks.some((x) => x.kind === 'box' && x.seen && /Wir verwenden Cookies/.test(x.text))); });
check('a look that fails is told apart from a page without a question', () => { const { s, html } = LONE['/blind']; assert.equal(s.looked, false, JSON.stringify(s)); assert.deepEqual(s.asks, []); assert.doesNotMatch(html, /class="cookie-banner/); });
check('a press that only closed a newsletter is no answer', () => { const { s, html, said } = LONE['/note']; assert.doesNotMatch(html, /Our newsletter/, said); assert.equal(s.answered, false, JSON.stringify(s)); assert.ok(s.asks.some((x) => x.kind === 'label' && x.text === 'Cookie-Einstellungen')); });
check('a no is kept as what it was', () => { const { s } = LONE['/no']; assert.equal(s.answered, true, JSON.stringify(s)); assert.equal(s.answer.label, 'Decline'); });
check('two presses, the first one on something else that stays: the time of the answer counts, not of the first press', () => { const { s, said } = LONE['/late']; assert.equal(s.answered, true, `${said}${JSON.stringify(s)}`); assert.equal(s.answer.label, 'Accept', JSON.stringify(s)); assert.deepEqual(s.list.map((x) => [x.src.replace(vendor(''), ''), x.after]), [['early.js', false], ['late.js', true]]); });
{ // a browser that draws nothing: the page's stand-in tells of no frame and gives no picture
  const real = globalThis.setTimeout; const never = () => new Promise(() => {}); const box = { locator: () => box, count: async () => 1, first: () => box }; const error = console.error; console.error = () => {}; globalThis.setTimeout = (f, ms, ...x) => real(f, ms / 100, ...x);
  const p = { evaluate: (f) => (/requestAnimationFrame/.test(String(f)) ? never() : Promise.resolve([])), screenshot: never, locator: () => box, $: async () => null, waitForTimeout: async () => {}, url: () => 'http://localhost/' };
  const got = await dismissConsent(p, { watch: true }).catch((e) => e); globalThis.setTimeout = real; console.error = error;
  check('nothing of the page was drawn: the record says that nobody looked, not that there is no question', () => { assert.equal(got.notDrawn, true, String(got)); assert.equal(got.looked, false); });
}
check('a page that was drawn has no such word', () => assert.equal('consentNotDrawn' in JSON.parse(readFileSync(join(out, 'pages/index.json'), 'utf8')), false));
server.close(); server.closeAllConnections(); rmSync(root, { recursive: true, force: true }); process.exitCode = failed ? 1 : 0;
