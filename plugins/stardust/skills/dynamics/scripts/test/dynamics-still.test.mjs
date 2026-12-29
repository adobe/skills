#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * What a feature check waits for when it opens a page (lib.mjs openStill): the page's own requests and those of the services the feature names, not a
 * frame of another host that never gets quiet. Real browser, two local servers.   node test/dynamics-still.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { hostsNamed, replay } from '../dynamics-check.mjs';
import { newContext, openBrowser, openStill } from '../lib.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
await check('the services a feature names', () => assert.deepEqual(hostsNamed({ outside: [{ host: 'a.test' }] }, { playbackHost: 'b.test', forbiddenHosts: ['c.test'] }), ['a.test', 'b.test', 'c.test']));
try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  the browser part (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }

const serve = (answer) => new Promise((ok) => { const s = createServer(answer); s.listen(0, () => ok({ s, port: s.address().port })); }); const html = (r, t) => { r.setHeader('content-type', 'text/html; charset=utf-8'); r.end(`<!doctype html><title>t</title><body>${t}`); };
const loads = {}; const later = (r, ms) => setTimeout(() => r.end('[{"title":"One","path":"/one"}]'), ms);
const film = await serve((q, r) => {
  if (q.url === '/poll') r.end('x'); else if (q.url === '/hangs') { /* never answered */ } else if (q.url === '/slow') setTimeout(() => r.end('x'), 5000);
  else if (q.url === '/service') html(r, "<script>onload = () => fetch('/slow').then(() => parent.postMessage('ready', '*'));</script>");
  else html(r, "<script>setInterval(() => fetch('/poll'), 100); fetch('/hangs');</script>");
});
const frame = (p) => `<iframe src="http://localhost:${film.port}${p}"></iframe>`; const list = (u) => `<ul></ul><button onclick="this.after('more')">More</button><script>fetch('${u}').then((r) => r.json()).then((l) => { document.querySelector('ul').innerHTML = l.map((x) => '<li><a href="' + (x.path || '') + '">' + x.title + '</a></li>').join(''); });</script>`;
const PAGES = { '/noisy': frame('/film') + list('/now.json'), '/late': frame('/film') + list('/late.json'), '/never': frame('/film') + list('/never.json'), '/broken': frame('/film') + list('/broken.json'), '/service': `${frame('/service')}<script>onmessage = () => document.body.append(Object.assign(document.createElement('b'), { textContent: 'ready' }));</script>` };
const ours = await serve((q, r) => {
  const p = q.url.split('?')[0]; loads[p] = (loads[p] || 0) + 1; if (PAGES[p]) { html(r, PAGES[p]); return; } r.setHeader('content-type', 'application/json');
  if (p === '/now.json') later(r, 0); else if (p === '/late.json') later(r, 5000); else if (p === '/broken.json') q.socket.destroy(); else if (p !== '/never.json') { r.statusCode = 404; r.end(); }
});
const origin = `http://127.0.0.1:${ours.port}`; const use = async (checks, more = {}) => replay({ origin, parity: { features: [{ id: 'f', feature: 'f', status: 'done', checks, ...more }] } }); const li = (path) => ({ type: 'dom-count', path, selector: 'li', min: 1 });
try {
  const quick = await use([li('/noisy'), { type: 'click-changes', path: '/noisy', trigger: 'button', watch: 'body' }, { type: 'new-entry', path: '/noisy', index: '/now.json', within: 'ul' }, { type: 'by-date', path: '/noisy', at: '2030-01-01', watch: 'ul' }]);
  await check('a frame of another host that never gets quiet: judged in seconds, by every kind of check, and loaded once', () => { for (const r of quick) assert.ok(r.ms < 12000, `${r.type} ${r.ms} ms`); assert.deepEqual(quick.slice(0, 3).map((r) => r.pass), [true, true, true], JSON.stringify(quick.map((r) => r.detail))); });
  const [late, broken] = await use([li('/late'), li('/broken')]);
  await check("the feature's own data after 5 s: still waited for, and it passes; one load", () => { assert.equal(late.pass, true, late.detail); assert.ok(late.ms >= 5000); assert.equal(loads['/late'], 1); });
  await check('data that never come: still failed', () => assert.equal(broken.pass, false));
  const b = { type: 'dom-count', path: '/service', selector: 'b', min: 1 }; const [named] = await use([b], { outside: [{ host: 'localhost', kind: 'embedded' }] });
  await check('a frame of a service the feature names is waited for as before', () => { assert.equal(named.pass, true, named.detail); assert.ok(named.ms >= 5000); });
  const browser = await openBrowser({ mode: 'plain' }); const page = await (await newContext(browser)).newPage(); const t0 = Date.now(); await openStill(page, `${origin}/never`, { limit: 3000 }); const took = Date.now() - t0; const n = await page.locator('li').count(); await browser.close();
  await check('a request of our own page that is never answered: waited for up to the limit, then judged as it is, without a second load', () => { assert.ok(took >= 3000 && took < 9000, `${took} ms`); assert.equal(n, 0); assert.equal(loads['/never'], 1); });
} finally { for (const x of [film, ours]) { x.s.closeAllConnections(); x.s.close(); } }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
