#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop, no-restricted-syntax */
/**
 * The uses of a page change nothing for its site: what is not pressed for its name, what is pressed and stopped on the network, what the record and the
 * comparison say of it. A real Chrome, and a server that writes down what reaches it.
 *   node test/actions-lock.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { watchScript } from '../actions-in-page.mjs';
import { actionsText, barredOf, useActions } from '../actions-use.mjs';
import { UNUSED, compareActions, nameOf, pressItems, sayAction } from '../actions-compare.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1600)}`); } };
const reached = []; const server = createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' }; if (u.pathname !== '/' && q.method !== 'OPTIONS') reached.push(`${q.method} ${u.pathname}`);
  if (u.pathname !== '/') { r.writeHead(200, { ...cors, 'content-type': 'application/json' }); r.end('{"list":["Boat","Cabin"]}'); return; }
  r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><html lang="en"${u.searchParams.get('f') === 'cookies' ? ' class="show--consent"' : ''}><meta charset="utf-8"><title>t</title>${PAGE(u.searchParams.get('f') || '')}</html>`);
});
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const base = `http://127.0.0.1:${server.address().port}`; const copy = `http://localhost:${server.address().port}`;
// a footer button that says only "Cookies", and others of that name that are the page's own
const COOKIES = `<style>body{margin:0;font:16px/24px sans-serif}main,footer{padding:40px}button{min-width:120px;min-height:30px;display:block;margin:6px}[hidden]{display:none}#cc-main{position:fixed;inset:0;background:#ddd}</style>
  <main><h1>Bakery</h1><button data-o="a">Cookies</button><p id="a" hidden>Baked on the day</p><button data-o="b">Cookies and cream</button><p id="b" hidden>With real cream</p></main>
  <footer><button role="tab" aria-selected="false" data-o="c">Cookies</button><p id="c" hidden>What is kept on your device</p><button aria-expanded="false" data-o="d">Cookies</button><p id="d" hidden>How long it is kept</p>
  <a href="/cookies">Cookies</a><button id="tool">Cookies</button><button data-o="e">Load more</button><p id="e" hidden>Bread and rolls</p></footer><div id="cc-main" hidden><button>Accept</button></div>
  <script>document.querySelectorAll('[data-o]').forEach((b)=>{b.onclick=()=>{const p=document.getElementById(b.dataset.o);p.hidden=!p.hidden}});document.getElementById('tool').onclick=()=>{document.getElementById('cc-main').hidden=false}</script>`;
const PAGE = (f) => (f === 'bare-word' ? COOKIES : `<style>body{margin:0;font:16px/24px sans-serif}header{height:60px;padding:10px 40px}.p{display:none;position:absolute;top:60px;left:0;width:500px;background:#eee}#bk:hover .p{display:block}main{padding:40px}button{min-width:60px;min-height:30px;display:block;margin:6px}[hidden]{display:none}</style>
  <header><div id="bk"><button type="button">Book</button><div class="p"><p>Rooms and cabins</p><p>For a day or a week</p></div></div></header>
  <main><h1>Shop</h1>${f === 'bare' ? '' : '<button id="cart">Add to basket</button>'}<button id="icon"><svg width="24" height="24"><rect width="24" height="24"/></svg></button><button id="more">More about it</button><p id="m" hidden>It is made of wood</p>
  <button id="sea">Only sea</button><ul id="l"><li>Boat</li><li>Hut</li></ul><button id="like">Good one</button><p id="n" hidden>Thank you for that</p><button id="dead">Quiet</button>
  <form method="post" action="/send"><input type="email" placeholder="Your mail"><button>Keep me posted</button></form></main>${/^sub/.test(f) ? `<button id="sub"${f === 'sub' ? ' aria-expanded="false"' : f === 'sub-form' ? ' type="submit" form="sf"' : ''}>Subscribe to our letter</button><form id="sf"></form><div id="w" hidden><p>${f === 'sub-other' ? 'Buy a ticket' : 'Four letters a year'}</p></div>` : ''}${f === 'cookies' ? '<div id="cc-main"><button>Preferences</button></div>' : ''}
  <script>const $=(i)=>document.getElementById(i);const post=(u)=>fetch('${base}'+u,{method:'POST',body:'x=1'});fetch('${base}/count',{method:'POST',body:'load'});const count=()=>{fetch('${base}/count',{method:'POST',body:'press'})};
  document.addEventListener('click',count);if($('cart'))$('cart').onclick=()=>post('/cart');$('icon').onclick=()=>post('/fav');$('more').onclick=()=>{navigator.sendBeacon('${base}/seen','1');$('m').hidden=!$('m').hidden};
  $('sea').onclick=()=>post('/filter').then((r)=>r.json()).then((d)=>{$('l').innerHTML='<li>'+d.list[0]+'</li>'},()=>{$('l').innerHTML='<li>Something went wrong</li>'});
  if($('sub'))$('sub').onclick=(e)=>{e.preventDefault();$('w').hidden=!$('w').hidden;if('${f}'==='sub-post')post('/subscribe')};
  $('like').onclick=()=>post('/vote').then(()=>{$('n').hidden=false})</script>`);
let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch (e) { console.log(`skip  actions-lock (no browser: ${e.message.split('\n')[0]})`); process.exit(0); }
const use = async (origin, f = '', options = {}) => {
  const c = await newContext(browser, { viewport: { width: options.width || 1440, height: 900 } }); await c.addInitScript({ content: watchScript(false) }); const p = await c.newPage(); await p.goto(`${origin}/?f=${f}`, { waitUntil: 'networkidle' }); reached.length = 0;
  const r = await useActions(p, { width: 1440, ...options }); await new Promise((ok) => { setTimeout(ok, 300); }); await c.close(); return { r, got: [...reached], of: (n) => r.controls.find((x) => nameOf(x) === n) };
};
const live = await use(base); const place = (h) => new URL(h, base).pathname; const icon = (r) => r.controls.find((c) => c.kind === 'button' && !nameOf(c));

await check('a whole use of the page sends nothing: neither by a button that says so, nor by one without a name, nor by a beacon', () => assert.deepEqual(live.got, []));
await check('what the name says is not pressed; a menu word of that name is pointed at, and shows its menu', () => {
  assert.equal(live.of('Add to basket').unused, UNUSED.changes); assert.equal(live.of('Book').did.by, 'hover'); assert.ok(live.of('Book').did.appeared.some((x) => x.t === 'Rooms and cabins')); assert.ok(!live.r.requests.some((x) => x.to.endsWith('/cart')));
});
await check('a press whose request was stopped and after which nothing came is not used: which request, is said; what the page sends with every press says nothing', () => {
  assert.equal(icon(live.r).unused, UNUSED.stopped); assert.deepEqual(icon(live.r).stopped, [`POST ${base}/fav`]); assert.equal(live.of('Good one').unused, UNUSED.stopped); assert.equal(live.of('Quiet').did.none, true); assert.ok(!live.of('Quiet').did.stopped);
  assert.ok(live.of('More about it').did.appeared.some((x) => x.t === 'It is made of wood')); assert.ok(!live.of('More about it').did.stopped); assert.deepEqual(live.of('Only sea').did.stopped, [`POST ${base}/filter`]);
});
await check('every such request is in the record, with its method, its address, the control and that it was stopped', () => {
  const r = live.r.requests; for (const [m, to] of [['POST', '/fav'], ['POST', '/seen'], ['POST', '/filter'], ['POST', '/vote'], ['POST', '/count']]) assert.ok(r.some((x) => x.method === m && x.to === base + to && x.after !== null && x.through === false), to);
});
await check('the button of a form is not pressed, and the text says that its answer is not known', () => { const c = live.of('Keep me posted'); assert.equal(c.unused, UNUSED.form); const t = actionsText(live.r); assert.match(t, /\*\*Keep me posted\*\* .*form, not pressed: what the page says to an empty form is not known/); assert.match(t, /\*\*Add to basket\*\* .*not used: would change something/); assert.match(t, /\(stopped: POST [^\n]*\/fav\)/); });
await check('on a copy of ours its own host is free and the live site is not; what could not be tried is neither right nor wrong, and is told', async () => {
  const ours = await use(copy, '', { ours: base }); assert.deepEqual(ours.got, []); const a = compareActions(live.r, ours.r, { place }); assert.equal(a.problems.map(sayAction).join('\n'), ''); const t = pressItems(a.notes).map((x) => x.name); assert.ok(t.includes('Add to basket') && t.includes('Good one'), t.join());
});
await check('what the live page opened is pressed on ours whatever it is called, and nothing leaves: the same window passes, another one is a fault', async () => {
  const there = await use(base, 'sub'); const name = 'Subscribe to our letter'; assert.ok(there.of(name).did.appeared.some((x) => x.t === 'Four letters a year')); assert.deepEqual([...barredOf(there.r)], ['Add to basket']);
  const all = await Promise.all(['sub-ours', 'sub-other', 'sub-form'].map((f) => use(copy, f, { ours: base, barredThere: barredOf(there.r) }))); const said = all.map((o) => compareActions(there.r, o.r, { place }).problems.map(sayAction).join('\n'));
  assert.equal(said[0], ''); assert.ok(all[0].of(name).did.appeared.length); assert.equal(all[0].of('Add to basket').unused, UNUSED.changes, 'the live page left it alone, so ours is not pressed either'); assert.match(said[1], /Subscribe to our letter" words missing: four letters year/); assert.equal(said[2], ''); assert.ok(pressItems(compareActions(there.r, all[2].r, { place }).notes).some((x) => x.name === name), 'a form is never sent: it needs an answer'); all.forEach((o) => assert.deepEqual(o.got, []));
  const post = await use(copy, 'sub-post', { ours: base, barredThere: barredOf(there.r) }); assert.deepEqual(post.got, [], 'nothing reaches the other address'); assert.ok(post.r.requests.some((x) => x.to === `${base}/subscribe` && x.after === name && x.through === false)); assert.ok(post.of(name).did.appeared.some((x) => x.t === 'Four letters a year')); assert.equal(compareActions(there.r, post.r, { place }).problems.length, 0);
});
await check('a record of ours that left a button alone which the live page used: the page does not pass, and it says what to do', async () => {
  const there = await use(base, 'sub'); const ours = JSON.parse(JSON.stringify(there.r)); const c = ours.controls.find((x) => nameOf(x) === 'Subscribe to our letter'); delete c.did; c.unused = UNUSED.changes; assert.match(compareActions(there.r, ours, { place }).problems.map(sayAction).join('\n'), /^action "Subscribe to our letter" cannot be used: .*aria-expanded/);
});
await check('a button that is not on ours is missing all the same', async () => { const ours = await use(copy, 'bare', { ours: base }); assert.match(compareActions(live.r, ours.r, { place }).problems.map(sayAction).join('\n'), /^action "Add to basket" missing$/); });
await check('where nobody points, a word of that name is not used at all', async () => { const phone = await use(base, '', { width: 360 }); assert.equal(phone.of('Book').unused, UNUSED.changes); assert.deepEqual(phone.got, []); });
await check('a cookie tool that writes its state on the page itself does not make the page another company\'s; its own dialog is', async () => {
  const r = (await use(base, 'cookies')).r; const at = (n) => r.controls.find((c) => nameOf(c) === n); assert.equal(at('More about it').foreign, false); assert.ok(at('More about it').did.appeared.length); assert.equal(at('Preferences').unused, UNUSED.foreign);
});
await check('a footer button that says only "Cookies" opens the cookie tool: not pressed, so its window lies over nothing; a link, a tab, an opener and a longer name are the page\'s own', async () => {
  const { r } = await use(base, 'bare-word'); const named = (n) => r.controls.filter((c) => nameOf(c) === n);
  assert.equal(named('Cookies').length, 4, 'the page\'s own button, a tab, an opener and the tool\'s button'); const by = (test) => named('Cookies').filter(test);
  assert.deepEqual(r.controls.filter((c) => c.unused === UNUSED.foreign).map((c) => [nameOf(c), c.at]), [['Cookies', 'footer']]);
  assert.ok(by((c) => c.at === 'footer' && c.did?.appeared.length).length === 2, 'the tab and the opener in the footer are pressed'); assert.ok(by((c) => c.at === 'page').every((c) => c.did?.appeared.length), 'and the button in the page');
  assert.ok(named('Cookies and cream')[0].did.appeared.length); assert.ok(r.links.some((l) => l.t === 'Cookies' && l.href.endsWith('/cookies')), 'the link is an ordinary link'); assert.ok(named('Load more')[0].did, 'what comes after it is within reach');
});
await browser.close(); server.close(); console.log(`\nactions-lock: ${failed ? `${failed} check(s) failed` : 'all checks passed'}`); process.exit(failed ? 1 : 0);
