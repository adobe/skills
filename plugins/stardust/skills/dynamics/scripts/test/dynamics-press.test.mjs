#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * What lies over a button of ours: the cookie question is answered and the check goes on, saying so; anything else is named and the check fails, as a dead button does.
 * A form's button and fields are found whether their selectors are written in full or not. A film nobody pressed: the answer names what the entry lacks. Real
 * browser, one local host.   node test/dynamics-press.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { replay } from '../dynamics-check.mjs';
import { asksItself, coverOf } from '../press.mjs';

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  dynamics-press (playwright not importable from the scripts dir)'); process.exit(0); }
const cover = (inner, name) => `<div class="${name}" style="position:fixed;inset:0;background:#fffd;padding:40px">${inner}</div>`; const TEXT = '<p id="t">Closed</p>'; const OPEN = '<button id="b" onclick="document.querySelector(\'#t\').textContent=\'Open now\'">More</button>';
// `kept`: a page that remembers the answer; the others ask each time
const ASK = `${cover('<p>We use cookies to measure visits.</p><button id="yes">Accept all</button> <button id="no">Reject all</button>', 'cookie-banner')}<script>const B=document.querySelector('.cookie-banner');if(location.pathname==='/kept'&&localStorage.answer)B.remove();for(const b of B.querySelectorAll('button'))b.onclick=()=>{localStorage.answer=b.id;B.remove()}</script>`;
const FORM = (more = '') => `<div class="box"><form novalidate><input id="mail" name="address"><p class="status"></p><button type="submit">Send</button>${more}</form></div><script>const f=document.querySelector('form');f.onsubmit=(e)=>{e.preventDefault();const s=document.querySelector('.status');if(!f.address.value){s.textContent='Fill this in';return}fetch('/in',{method:'POST',body:f.address.value}).then(()=>{s.textContent='Thank you'})}</script>`;
const pages = { kept: TEXT + OPEN + ASK, welcome: TEXT + OPEN + cover('<p>Welcome to our spring sale</p>', 'welcome'), dead: `${TEXT}<button id="b">More</button>${ASK}`, form: FORM() + ASK, two: FORM('<button type="submit">Send</button>'), film: '<iframe class="player" src="/still"></iframe>', still: '<p>A film that waits</p>' };
// a player that is loaded when a visitor comes near and answers late: what is pressed before it is there is lost
const player = createServer((q, r) => { r.setHeader('content-type', 'text/html'); if (q.url === '/film') r.end('x'); else setTimeout(() => r.end(`<!doctype html><body style="height:300px" onclick="new Image().src='http://playback.localhost:${player.address().port}/film'">Play`), 1500); });
await new Promise((ok) => { player.listen(0, () => ok()); });
pages.late = `<div style="height:3000px"></div><div class="film" style="width:640px;height:360px"><iframe width="640" height="360"></iframe></div><script>new IntersectionObserver((l,o)=>{if(!l.some((e)=>e.isIntersecting))return;o.disconnect();document.querySelector('iframe').src='http://localhost:${player.address().port}/player'},{rootMargin:'100px'}).observe(document.querySelector('.film'))</script>`;
const posts = []; const server = createServer((q, r) => { const name = q.url.slice(1).split('?')[0]; let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { if (q.method === 'POST') posts.push(b); r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><title>x</title>${pages[name] || ''}`); }); });
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const origin = `http://127.0.0.1:${server.address().port}`;
const more = (path, over = {}) => ({ type: 'click-changes', path: `/${path}`, trigger: '#b', watch: '#t', expectIncludes: 'Open now', ...over }); const flow = (path, over = {}) => ({ type: 'form-flow', path: `/${path}`, form: '.box form', submit: '.box button', fill: { address: 'a@example.com' }, endpointPattern: '/in', successIncludes: 'thank you', ...over });
const list = { first: more('kept'), again: more('kept'), welcome: more('welcome'), dead: more('dead', { expectIncludes: undefined }), named: more('dead', { trigger: '#b', watch: '.cookie-banner' }), full: flow('form'), short: flow('form', { submit: 'button' }), byId: flow('form', { fill: { '#mail': 'b@example.com' } }), nofield: flow('form', { fill: { '#post': 'x', '#mail': 'c@example.com' } }), two: flow('two'), late: { type: 'video-plays', path: '/late', trigger: '.film', iframeSelector: '.film iframe', playbackHost: '^playback[.]localhost' }, film: { type: 'video-plays', path: '/film', iframeSelector: '.player', playbackHost: 'video.example' } };
const rows = await replay({ origin, parity: { features: Object.entries(list).map(([id, c]) => ({ id, feature: id, status: 'done', checks: [c] })) } }); server.close(); player.closeAllConnections(); player.close(); const r = Object.fromEntries(rows.map((x) => [x.id, x])); let failed = 0;
const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } }; const SAID = /cookie question answered first/;
check('the cookie question over the button: answered, pressed, said once; the next check of the same session meets none and says nothing', () => { assert.equal(r.first.pass, true, r.first.detail); assert.match(r.first.detail, SAID); assert.equal(r.again.pass, true, r.again.detail); assert.doesNotMatch(r.again.detail, SAID); });
check('something else over the button: fails, and its box is named', () => { assert.equal(r.welcome.pass, false); assert.match(r.welcome.detail, /could not be pressed, <div class="welcome"[^>]*> lies over it/); assert.doesNotMatch(r.welcome.detail, SAID); });
check('a dead button under the question: answered, and still a fault', () => { assert.equal(r.dead.pass, false); assert.match(r.dead.detail, /nothing changed/); assert.match(r.dead.detail, SAID); });
check('a check that names the question: nobody answers it before', () => { assert.equal(r.named.pass, false); assert.match(r.named.detail, /<div class="cookie-banner"[^>]*> lies over it/); assert.doesNotMatch(r.named.detail, SAID); });
check('the button and the fields of a form, written in full or not, under the question too', () => { for (const x of [r.full, r.short, r.byId]) assert.equal(x.pass, true, `${x.id}: ${x.detail}`); assert.match(r.full.detail, SAID); assert.deepEqual(posts, ['a@example.com', 'a@example.com', 'b@example.com', 'c@example.com']); });
check('a field that is not there is named; a full selector that fits two buttons is not guessed at', () => { assert.match(r.nofield.detail, /no such field in the form: #post$|no such field in the form: #post ·/); assert.equal(r.two.pass, false, r.two.detail); });
check('a film that did not start and that nobody pressed: fails, and the answer says what the entry lacks', () => { assert.equal(r.film.pass, false); assert.match(r.film.detail, /nothing was pressed: .* lacks "trigger"/); });
check('a player that loads when a visitor comes near: pressed once it is there', () => { assert.equal(r.late.pass, true, r.late.detail); assert.match(r.late.detail, /playback requests 1 \(ok\)/); });
check('pure: the box that catches the press, not its inner part; which checks are about the question', () => {
  assert.equal(coverOf('x\n    - <p>We use</p> from <div class="note">…</div> subtree intercepts pointer events\n - retrying'), '<div class="note">'); assert.equal(coverOf('    - <div id="over"></div> intercepts pointer events'), '<div id="over">'); assert.equal(coverOf('Timeout 8000ms exceeded'), ''); assert.equal(coverOf(undefined), '');
  assert.equal(asksItself({ type: 'click-changes', trigger: '.x' }, { id: 'menu' }), false); assert.equal(asksItself({ type: 'consent-gate' }), true); assert.equal(asksItself({ type: 'click-changes', trigger: '.x', path: '/?consent=decline' }), true); assert.equal(asksItself({ type: 'click-changes', trigger: '.x' }, { id: 'cookie-settings' }), true);
});
console.log(failed ? `\ndynamics-press: ${failed} check(s) failed` : '\ndynamics-press: all checks passed'); process.exit(failed ? 1 : 0);
