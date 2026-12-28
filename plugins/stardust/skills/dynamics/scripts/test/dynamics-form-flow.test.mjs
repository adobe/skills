#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * form-flow lets no form out: another host gets nothing after the first press, however our page sends (fetch with JSON, a plain post, a post into a
 * frame, a new window, a beacon, a picture address with the values), the check still judges the flow, and our own host gets its post. click-changes
 * does not press a send button. Real browser, two local hosts.   node test/dynamics-form-flow.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { replay } from '../dynamics-check.mjs';

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  dynamics-form-flow (playwright not importable from the scripts dir)'); process.exit(0); }
const host = (answer) => new Promise((ok) => { const got = []; const s = createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { got.push(`${q.method} ${q.url} ${b}`); answer(q, r); }); }); s.listen(0, '127.0.0.1', () => ok({ s, got, at: `http://127.0.0.1:${s.address().port}` })); });
const theirs = await host((q, r) => { r.setHeader('content-type', q.url === '/lib.js' ? 'text/javascript' : 'text/html'); r.end(q.url === '/lib.js' ? 'window.lib = 1;' : 'x'); });
const JS = (send) => `const f = document.querySelector('form'); const s = document.querySelector('.status'); f.addEventListener('submit', async (e) => { const v = f.mail.value; if (!v) { e.preventDefault(); s.textContent = 'Fill this in'; return; } ${send} });`;
const say = "s.textContent = r.ok && (await r.json()).ok ? 'Thank you' : 'Failed';"; const post = (to) => `e.preventDefault(); const r = await fetch('${to}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': '1' }, body: JSON.stringify({ v }) }); ${say}`;
const pages = {
  json: { js: post(`${theirs.at}/in`) }, own: { js: post('/in') }, plain: { form: `action="${theirs.at}/in" method="post"`, js: '' }, frame: { form: `action="${theirs.at}/in" method="post" target="f"`, js: '', more: '<iframe name="f"></iframe>' },
  window: { form: `action="${theirs.at}/in" method="get" target="_blank"`, js: '' }, beacon: { js: `e.preventDefault(); navigator.sendBeacon('${theirs.at}/in', 'mail=' + encodeURIComponent(v));` }, picture: { js: `e.preventDefault(); new Image().src = '${theirs.at}/in.gif?mail=' + encodeURIComponent(v);` },
  open: { js: "e.preventDefault(); s.textContent = 'Not connected yet';" }, sieve: { form: 'role="search"', js: "e.preventDefault(); s.textContent = 'Filtered';" },
};
const ours = await host((q, r) => {
  const p = pages[q.url.slice(1).split('?')[0]]; if (!p) { r.setHeader('content-type', 'application/json'); r.end('{"ok":true}'); return; }
  r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><title>x</title><script src="${theirs.at}/lib.js"></script><form novalidate ${p.form || ''}><input name="mail"><p class="status"></p><button>Send</button></form>${p.more || ''}<script>${JS(p.js)}</script>`);
});
const flow = (path, more = {}) => ({ type: 'form-flow', path: `/${path}`, submit: 'button', fill: { mail: 'some one@example.com' }, endpointPattern: '/in', answer: { ok: true }, ...more });
const press = (path) => ({ type: 'click-changes', path: `/${path}`, trigger: 'form button', watch: 'form' }); const thanks = { successIncludes: 'thank you' };
const checks = [flow('json', thanks), flow('own', thanks), flow('plain'), flow('frame'), flow('window'), flow('beacon'), flow('picture'), flow('open', { sends: false, successIncludes: 'not connected' }), press('json'), press('sieve')];
const out = await replay({ origin: ours.at, parity: { features: [{ id: 'f', feature: 'form', status: 'done', checks }] } }); let failed = 0;
const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } }; const [json, own, plain, frame, win, beacon, picture, open, send, sieve] = out;
check('the other host got nothing but the script our pages load', () => { assert.ok(theirs.got.length > 0); assert.deepEqual(theirs.got.filter((x) => !x.startsWith('GET /lib.js')), []); });
check('JSON post: the browser\'s question before it is answered too, the success text shows, the detail says the answer was made up', () => { assert.equal(json.pass, true, json.detail); assert.match(json.detail, /CAUGHT, NOT SENT: http:\/\/127\.0\.0\.1:\d+\/in\. Its answer was made up/); });
check('a post to our own host arrives and nothing is made up', () => { assert.equal(own.pass, true, own.detail); assert.equal(ours.got.filter((x) => x.startsWith('POST /in') && x.includes('some one@')).length, 1); assert.doesNotMatch(own.detail, /made up/); });
for (const [n, r] of Object.entries({ plain, frame, window: win, beacon, picture })) check(`${n}: caught, and it counts as sent`, () => { assert.equal(r.pass, true, r.detail); assert.match(r.detail, /CAUGHT, NOT SENT/); });
check('a form without an address: sends nothing and says so', () => assert.equal(open.pass, true, open.detail));
check('click-changes refuses a send button and names form-flow; a search or filter button it presses', () => { assert.equal(send.pass, false); assert.match(send.detail, /only form-flow presses it/); assert.equal(sieve.pass, true, sieve.detail); });
for (const h of [theirs, ours]) { h.s.closeAllConnections(); h.s.close(); } console.log(failed ? `\ndynamics-form-flow: ${failed} check(s) failed` : '\ndynamics-form-flow: all checks passed'); process.exit(failed ? 1 : 0);
