#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * form-flow lets no form out: another host gets nothing after the first press, however our page sends (fetch with JSON, a plain post, a post into a
 * frame, a new window, a beacon, a picture address with the values), the check still judges the flow, and our own host gets its post. click-changes
 * does not press a send button. A form without an address: gone through to its end, where a visitor must see a sentence of ours that nothing was sent. Real browser, two local hosts.   node test/dynamics-form-flow.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ownerPart, replay, saidBySource } from '../dynamics-check.mjs';

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  dynamics-form-flow (playwright not importable from the scripts dir)'); process.exit(0); }
const host = (answer) => new Promise((ok) => { const got = []; const s = createServer((q, r) => { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { got.push(`${q.method} ${q.url} ${b}`); answer(q, r); }); }); s.listen(0, '127.0.0.1', () => ok({ s, got, at: `http://127.0.0.1:${s.address().port}` })); });
const theirs = await host((q, r) => { r.setHeader('content-type', q.url === '/lib.js' ? 'text/javascript' : 'text/html'); r.end(q.url === '/lib.js' ? 'window.lib = 1;' : 'x'); });
const JS = (send) => `const f = document.querySelector('form'); const s = document.querySelector('.status'); f.addEventListener('submit', async (e) => { const v = f.mail.value; if (!v) { e.preventDefault(); s.textContent = 'Fill this in'; return; } ${send} });`;
const say = "s.textContent = r.ok && (await r.json()).ok ? 'Thank you' : 'Failed';"; const post = (to) => `e.preventDefault(); const r = await fetch('${to}', { method: 'POST', headers: { 'content-type': 'application/json', 'x-key': '1' }, body: JSON.stringify({ v }) }); ${say}`;
const pages = {
  json: { js: post(`${theirs.at}/in`) }, own: { js: post('/in') }, plain: { form: `action="${theirs.at}/in" method="post"`, js: '' }, frame: { form: `action="${theirs.at}/in" method="post" target="f"`, js: '', more: '<iframe name="f"></iframe>' },
  window: { form: `action="${theirs.at}/in" method="get" target="_blank"`, js: '' }, beacon: { js: `e.preventDefault(); navigator.sendBeacon('${theirs.at}/in', 'mail=' + encodeURIComponent(v));` }, picture: { js: `e.preventDefault(); new Image().src = '${theirs.at}/in.gif?mail=' + encodeURIComponent(v);` },
  open: { js: "e.preventDefault(); s.dataset.notSent = ''; s.textContent = 'This form is not connected yet, nothing was sent.';" },
  // the rest send nothing either. `thanks` shows the source's words, `both` ours and the source's, `unseen` marks a sentence nobody sees, `far` one outside the window
  thanks: { js: "e.preventDefault(); s.textContent = 'Thanks for writing. We will answer you soon.';" }, both: { js: "e.preventDefault(); s.innerHTML = '<span data-not-sent>Nothing was sent.</span> <i>Thanks for writing.</i>';" },
  unseen: { js: "e.preventDefault(); s.innerHTML = 'All is well <span data-not-sent style=\"opacity:0\">Nothing was sent.</span>';" }, far: { js: "e.preventDefault(); s.innerHTML = '<span data-not-sent style=\"position:absolute;left:-9999px\">Nothing was sent.</span>';" }, clipped: { js: "e.preventDefault(); s.innerHTML = '<span style=\"position:absolute;width:1px;height:1px;overflow:hidden\"><b data-not-sent>Nothing was sent.</b></span>';" },
  // the source's small print stood there before, and its words on a button are no sentence
  print: { js: "e.preventDefault(); s.innerHTML = '<span data-not-sent>Nothing was sent, please call us.</span>'; f.querySelector('button').textContent = 'Write to us again';", more: '<p>We never give your address away.</p>' },
  sieve: { form: 'role="search"', js: "e.preventDefault(); s.textContent = 'Filtered';" },
};
// two questions one after the other, then the end; all three stand in the page, only one is seen. `end`: what is said; `send`: what the last button does
const steps = (end, send = '') => `<style>.s{position:absolute;opacity:0;visibility:hidden}.s.on{opacity:1;visibility:visible}</style><form novalidate><div class="s on"><label>Your mail</label><input name="mail"><button type="button">Next</button></div><div class="s"><label>What is the address of your company?</label><input name="site"><button type="button">Send</button></div><div class="s">${end}</div><p class="error" role="alert" style="margin-top:90px"></p></form>
  <script>const S = [...document.querySelectorAll('.s')]; const E = document.querySelector('.error'); S.slice(0, 2).forEach((x, i) => x.querySelector('button').addEventListener('click', async () => { E.textContent = x.querySelector('input').value ? '' : 'Fill this in'; if (E.textContent) return; if (i) { ${send} } S[i].classList.remove('on'); S[i + 1].classList.add('on'); }));</script>`;
const whole = { two: steps('<p data-not-sent>We could not send this: the form is not connected yet.</p>'), twothanks: steps('<p>Thanks for writing. We will answer you soon.</p>'), twosend: steps('<p>Thanks for writing. We will answer you soon.</p>', `await fetch('${theirs.at}/in', { method: 'POST', body: 'x' });`) };
const ours = await host((q, r) => {
  const name = q.url.slice(1).split('?')[0]; if (whole[name]) { r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><title>x</title><script src="${theirs.at}/lib.js"></script>${whole[name]}`); return; }
  const p = pages[name]; if (!p) { r.setHeader('content-type', 'application/json'); r.end('{"ok":true}'); return; }
  r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><title>x</title><script src="${theirs.at}/lib.js"></script><form novalidate ${p.form || ''}><input name="mail"><p class="status"></p><button>Send</button></form>${p.more || ''}<script>${JS(p.js)}</script>`);
});
const flow = (path, more = {}) => ({ type: 'form-flow', path: `/${path}`, submit: 'button', fill: { mail: 'some one@example.com' }, endpointPattern: '/in', answer: { ok: true }, ...more });
const press = (path) => ({ type: 'click-changes', path: `/${path}`, trigger: 'form button', watch: 'form' }); const thanks = { successIncludes: 'thank you' };
const checks = [flow('json', thanks), flow('own', thanks), flow('plain'), flow('frame'), flow('window'), flow('beacon'), flow('picture'), flow('open', { sends: false, successIncludes: 'not connected' }), press('json'), press('sieve')];
const silent = (path, more = {}) => flow(path, { sends: false, endpointPattern: undefined, ...more }); const both = { mail: 'a@example.com', site: 'example.com' };
const more = [...['thanks', 'both', 'unseen', 'far', 'clipped', 'print'].map((n) => silent(n)), silent('two', { fill: both }), silent('twothanks', { fill: both }), silent('two', { fill: { mail: 'a@example.com' } }), flow('twosend', { fill: both, successIncludes: 'thanks for writing' }), silent('two', { fill: both, submit: '.s:first-of-type button' })];
const source = mkdtempSync(join(tmpdir(), 'source-')); writeFileSync(join(source, 'a.html'), '<script>"never read this script"</script><p hidden>Thanks for <b>writing</b>.\n We will answer&nbsp;you soon.</p><p>We never give your address away.</p><a>Write to us again</a>'); const said = saidBySource(source);
const out = await replay({ origin: ours.at, parity: { features: [{ id: 'f', feature: 'form', status: 'done', checks: [...checks, ...more] }] }, said }); rmSync(source, { recursive: true, force: true }); let failed = 0;
const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } }; const [json, own, plain, frame, win, beacon, picture, open, send, sieve] = out;
check('the other host got nothing but the script our pages load', () => { assert.ok(theirs.got.length > 0); assert.deepEqual(theirs.got.filter((x) => !x.startsWith('GET /lib.js')), []); });
check('JSON post: the browser\'s question before it is answered too, the success text shows, the detail says the answer was made up', () => { assert.equal(json.pass, true, json.detail); assert.match(json.detail, /CAUGHT, NOT SENT: http:\/\/127\.0\.0\.1:\d+\/in\. Its answer was made up/); });
check('a post to our own host arrives and nothing is made up', () => { assert.equal(own.pass, true, own.detail); assert.equal(ours.got.filter((x) => x.startsWith('POST /in') && x.includes('some one@')).length, 1); assert.doesNotMatch(own.detail, /made up/); });
for (const [n, r] of Object.entries({ plain, frame, window: win, beacon, picture })) check(`${n}: caught, and it counts as sent`, () => { assert.equal(r.pass, true, r.detail); assert.match(r.detail, /CAUGHT, NOT SENT/); });
check('a form without an address: sends nothing and says so, where a visitor sees it; the sentence is handed to the owner', () => { assert.equal(open.pass, true, open.detail); assert.match(ownerPart([open]).join('\n'), /\*\*form\*\*: sends nothing until it gets an address\. At its end the visitor reads: "This form is not connected yet, nothing was sent\."/); });
const [thank, ours2, unseen, far, clipped, print, two, twothanks, short, twosend, first] = out.slice(checks.length);
check('the source\'s thanks where nothing was sent: named, also beside an honest sentence, and also at the end of two steps', () => {
  assert.equal(thank.pass, false); assert.match(thank.detail, /NOBODY IS TOLD/); assert.match(thank.detail, /the source's own words, and there it was sent: "thanks for writing"/); assert.match(ownerPart([thank]).join(), /It does NOT tell the visitor so/);
  assert.equal(ours2.pass, false); assert.doesNotMatch(ours2.detail, /NOBODY/); assert.match(ours2.detail, /own words/); assert.equal(twothanks.pass, false); assert.match(twothanks.detail, /2 steps · NOBODY IS TOLD[^\n]*own words/);
});
check('an honest sentence nobody sees does not count: see-through, beside the window, cut to one pixel', () => { for (const r of [unseen, far, clipped]) { assert.equal(r.pass, false, r.detail); assert.match(r.detail, /NOBODY IS TOLD/); } });
check('the source\'s small print that stood there before and a word on a button are no thanks', () => assert.equal(print.pass, true, print.detail));
check('two steps are gone through, also when the check names only the first button; a field that `fill` leaves out is named', () => { for (const r of [two, first]) { assert.equal(r.pass, true, r.detail); assert.match(r.detail, /2 steps · says at the end: "We could not send this/); } assert.equal(short.pass, false); assert.match(short.detail, /left empty, `fill` does not name: site/); });
check('a form that really sends may use the source\'s thanks, after two steps too', () => { assert.equal(twosend.pass, true, twosend.detail); assert.match(twosend.detail, /filled sent: true[^\n]*2 steps · success copy: true/); assert.equal(twosend.told, undefined); });
check('click-changes refuses a send button and names form-flow; a search or filter button it presses', () => { assert.equal(send.pass, false); assert.match(send.detail, /only form-flow presses it/); assert.equal(sieve.pass, true, sieve.detail); });
for (const h of [theirs, ours]) { h.s.closeAllConnections(); h.s.close(); } console.log(failed ? `\ndynamics-form-flow: ${failed} check(s) failed` : '\ndynamics-form-flow: all checks passed'); process.exit(failed ? 1 : 0);
