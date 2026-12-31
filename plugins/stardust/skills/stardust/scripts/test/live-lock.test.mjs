#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop, no-restricted-syntax */
/**
 * The lock on live presses, on made-up pages in a real Chrome. Two hosts write down what reaches them: the site's own and another company's. Every button is
 * pressed by force here, also one that is called harmlessly or has no name: nothing that acts may arrive, and what only reads must.
 *   node test/live-lock.test.mjs
 */
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { newContext, openBrowser } from '../browser.mjs';
import { isRead, lockChanges, mayPress, sayStopped, waitedFor, wouldChange } from '../live-lock.mjs';

let ok = 0; let bad = 0;
const check = async (name, fn) => { try { await fn(); ok += 1; console.log(`ok   ${name}`); } catch (e) { bad += 1; console.log(`FAIL ${name}\n     ${e.message.split('\n').slice(0, 12).join('\n     ')}`); } };

const reached = []; const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-allow-methods': '*' };
const PAGES = {}; let other = ''; let own = '';
const answer = (who) => (q, r) => {
  const u = new URL(q.url, 'http://x'); if (q.method !== 'OPTIONS') reached.push(`${who} ${q.method} ${u.pathname}${u.search}`);
  if (who === 'own' && PAGES[u.pathname]) { r.writeHead(200, { 'content-type': u.pathname.endsWith('.js') ? 'text/javascript' : 'text/html' }); r.end(PAGES[u.pathname]()); return; }
  if (/\.gif$|\/shown/.test(u.pathname)) { r.writeHead(200, { ...cors, 'content-type': 'image/svg+xml' }); r.end('<svg xmlns="http://www.w3.org/2000/svg" width="60" height="40"><rect width="60" height="40"/></svg>'); return; }
  r.writeHead(200, { ...cors, 'content-type': 'application/json' }); r.end(JSON.stringify({ said: `answer of ${u.pathname}` }));
};
const servers = ['own', 'other'].map((who) => createServer(answer(who))); const ports = []; for (const s of servers) ports.push(await new Promise((r) => { s.listen(0, '127.0.0.1', () => r(s.address().port)); }));
own = `http://127.0.0.1:${ports[0]}`; other = `http://localhost:${ports[1]}`;

// a button without a name, one with a harmless name: `do` = what its press does
const ACTS = {
  'post-own': "fetch('/api/x',{method:'POST',body:'v=1'})", 'post-other': "fetch(O+'/api/x',{method:'POST',body:'v=1'})", 'get-other': "fetch(O+'/v?item=7&dir=up')", beacon: "navigator.sendBeacon(O+'/b','v=1')", 'beacon-own': "navigator.sendBeacon('/b','v=1')",
  picture: "new Image().src=O+'/hit?item=7'", 'picture-gif': "new Image().src=O+'/hit.gif?item=7'", script: "document.body.append(Object.assign(document.createElement('script'),{src:O+'/jsonp?cb=x&v=1'}))", 'get-own': "fetch('/cart/add?id=7')", keepalive: "fetch(O+'/k',{method:'POST',body:'1',keepalive:true})",
  xhr: "const x=new XMLHttpRequest();x.open('PUT','/api/y');x.send('1')", graph: "fetch('/graphql',{method:'POST',body:JSON.stringify({query:'mutation V { vote(id: 7) { n } }'})})", form: "document.forms.f.submit()", worker: "new Worker('/w.js')",
};
const READS = {
  own: "fetch('/api/tab?n=2')", 'same kind': "fetch(O+'/reviews/22?page=2')", 'graph-read': "fetch('/graphql',{method:'POST',body:JSON.stringify({query:'query R { reviews { t } }'})})", search: "fetch(O+'/1/indexes/a/queries',{method:'POST',body:'{}'})", image: "new Image().src=O+'/shown/b?w=200'", file: "new Image().src=O+'/new/place/a.jpg?w=2'",
};
const buttons = (l) => Object.entries(l).map(([k, v]) => `<button data-k="${k}" onclick="${v.replace(/"/g, '&quot;')}"></button>`).join('');
PAGES['/'] = () => `<body><h1>Page</h1><img src="${other}/shown/a?w=100"><form name="f" method="post" action="/send"><input name="a"></form>${buttons(ACTS)}${buttons(READS)}<script>const O='${other}';fetch(O+'/reviews/21?page=1')</script></body>`;
PAGES['/w.js'] = () => "fetch('/from-worker',{method:'POST',body:'1'})";
PAGES['/sw.js'] = () => "addEventListener('install',()=>skipWaiting());addEventListener('activate',(e)=>e.waitUntil(clients.claim()));addEventListener('fetch',(e)=>{if(e.request.url.includes('/api/'))e.respondWith(fetch(e.request))})";
PAGES['/with-worker'] = () => `<body><button data-k="sw" onclick="fetch('/api/sw',{method:'POST',body:'1'})"></button><script>navigator.serviceWorker.register('/sw.js').then(()=>navigator.serviceWorker.ready)</script></body>`;
PAGES['/names'] = () => `<body>${['Add to basket', 'In den Warenkorb', 'Jetzt spenden', 'Next', '1', 'Show prices'].map((t) => `<button type="button">${t}</button>`).join('')}
  <form><input type="search" name="q"><button id="search">Go</button></form><div><p>News by mail</p><input type="email"><button id="mail">OK</button></div><div><p>Was this review helpful?</p><button id="yes">Yes</button> <button id="no" aria-label="No">N</button></div>
  <button id="opens" aria-expanded="false">Book</button><button id="icon" class="icon add-to-cart"><svg width="20" height="20"></svg></button><button id="dead"><svg width="20" height="20"></svg></button></body>`;

let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch (e) { console.log(`skip  live-lock (no browser: ${e.message.split('\n')[0]})`); process.exit(0); }
const pages = [];
const openPage = async (path, before = async () => {}) => { const ctx = await newContext(browser, { viewport: { width: 1000, height: 800 } }); const p = await ctx.newPage(); pages.push(ctx); await before(p); await p.goto(own + path, { waitUntil: 'networkidle' }); return p; };
const pause = (ms) => new Promise((r) => { setTimeout(r, ms); });
const pressAll = async (p, lock, list) => { const got = {}; for (const k of Object.keys(list)) { if (lock) lock.begin(k); await p.evaluate((x) => document.querySelector(`[data-k="${x}"]`).click(), k); await pause(k === 'worker' ? 900 : 180); if (lock) got[k] = lock.end(); } return got; };

await check('without the lock every one of these presses reaches a host: the pages of this test do what they say', async () => {
  const p = await openPage('/'); reached.length = 0; const { form, ...rest } = ACTS; await pressAll(p, null, rest); await pressAll(p, null, { form }); await pause(300); const l = reached.filter((x) => !/w\.js|favicon|GET \/$/.test(x)); assert.equal(l.length, Object.keys(ACTS).length, l.join(' | '));
});
await check('with it nothing that acts arrives: POST, PUT, a beacon, a vote by GET, by a picture or a script at another host, a mutation, a form, a worker', async () => {
  const p = await openPage('/'); const lock = await lockChanges(p); reached.length = 0; const got = await pressAll(p, lock, ACTS); await pause(300);
  assert.deepEqual(reached.filter((x) => !x.endsWith('/w.js')), []); for (const [k, l] of Object.entries(got)) assert.ok(l.length === 1 && !l[0].through && l[0].after === k, `${k}: ${JSON.stringify(l)}`);
  assert.deepEqual(lock.forms, [`${own}/send`]); assert.match(sayStopped(lock), /^14 request\(s\) stopped, none reached anyone: POST /); assert.ok(!JSON.stringify(lock.requests).includes('item=7'), 'no contents in the list');
  assert.equal(waitedFor(got.beacon).length, 0); assert.equal(waitedFor(got['post-own']).length, 1);
});
await check('what only reads passes: the site\'s own data, more of what the page had loaded, a GraphQL query, a search service, pictures', async () => {
  const p = await openPage('/'); const lock = await lockChanges(p); reached.length = 0; await pressAll(p, lock, READS); await pause(200); assert.equal(reached.length, Object.keys(READS).length, reached.join('\n')); assert.equal(sayStopped(lock), ''); assert.deepEqual(lock.requests.map((r) => [r.method, r.through]), [['POST', true], ['POST', true]]);
});
await check('a request that would go through the page\'s service worker is stopped as well', async () => {
  const p = await openPage('/with-worker'); await p.waitForFunction(() => navigator.serviceWorker.controller); reached.length = 0; await pressAll(p, null, { sw: 1 }); assert.deepEqual(reached, ['own POST /api/sw']); const lock = await lockChanges(p); reached.length = 0; await pressAll(p, lock, { sw: 1 }); await pause(200); assert.deepEqual(reached, []); assert.equal(lock.requests.length, 1);
});
await check('on a copy of ours its own host is free, the live site is read only, and other hosts are locked', async () => {
  const p = await openPage('/'); const lock = await lockChanges(p, { ours: other }); reached.length = 0; await pressAll(p, lock, { 'post-own': 1, 'post-other': 1, 'get-other': 1 }); await pause(200); assert.deepEqual(reached, ['own POST /api/x', 'other GET /v?item=7&dir=up']);
});
await check('free lets a host pass, release takes the stop off, and the next lock is a new one', async () => {
  const p = await openPage('/'); const lock = await lockChanges(p, { free: ['localhost'] }); reached.length = 0; await pressAll(p, lock, { 'post-own': 1, 'post-other': 1 }); assert.deepEqual(reached, ['other POST /api/x']); assert.equal(await lockChanges(p), lock);
  await lock.release(); reached.length = 0; await pressAll(p, null, { 'post-own': 1 }); assert.deepEqual(reached, ['own POST /api/x']); const again = await lockChanges(p); assert.notEqual(again, lock); reached.length = 0; await pressAll(p, again, { 'post-own': 1, 'post-other': 1 }); assert.deepEqual(reached, []);
});
await check('mayPress: names, classes, forms, a newsletter without a form, an answer to a question', async () => {
  const p = await openPage('/names'); const say = async (s) => (await mayPress(p.locator(s))).ok; const named = (t) => `button:text-is("${t}")`;
  for (const s of ['Add to basket', 'In den Warenkorb', 'Jetzt spenden'].map(named).concat('#search', '#mail', '#yes', '#no', '#icon')) assert.equal(await say(s), false, s);
  for (const s of ['Next', '1', 'Show prices'].map(named).concat('#opens', '#dead')) assert.equal(await say(s), true, s); assert.match((await mayPress(p.locator('#yes'))).why, /answers "Was this review helpful/); assert.deepEqual(await mayPress(p.locator('#none')), { ok: false, why: 'it is not there', name: '' });
});
await check('the names, in both directions', () => {
  for (const n of ['Add to cart', 'Add Bundle to Cart', 'BUY NOW', 'Buy tickets', 'Donate', 'Book now', 'Subscribe', 'Submit', 'Remove', 'Like', 'Follow us', 'Vote', 'Helpful (3)', 'Report', 'Notify me', 'Apply now', 'Rate this recipe', '3 stars', '+1', 'Tickets kaufen', 'Zur Kasse', 'Newsletter abonnieren', 'Gefällt mir', 'Folgen', 'Abstimmen', 'Hilfreich', 'Melden', 'Bewerten', 'Benachrichtigen', 'Warenkorb', 'Jetzt anmelden', 'Absenden']) assert.ok(wouldChange(n), n);
  for (const n of ['1', '2', 'Next', 'Previous slide', 'Menu', 'Search', 'Books', 'Book club', 'Order by price', 'Can I book a break?', 'Wie kann ich buchen?', 'Remove filter', 'Only sea', 'Annual report 2025', 'Load more', 'Share', 'Prices', 'Like new', 'Show all reviews', 'Kaufberatung', 'Alle anzeigen', 'Follow the river', 'Close', 'Apply', 'Apply filters', '']) assert.ok(!wouldChange(n), n);
  assert.ok(wouldChange('', 'btn addToCart')); assert.ok(!wouldChange('', 'card cart-icon'));
});
await check('what counts as a read', () => {
  const post = (url, body) => isRead({ method: 'POST', url, body }); assert.ok(post('https://a.test/graphql', '{"query":"{ a }"}')); assert.ok(!post('https://a.test/graphql', '{"query":"query A { a } mutation B { b }"}')); assert.ok(!post('https://a.test/graphql', '{"operationName":"A"}')); assert.ok(!post('https://a.test/filter', '{}'));
  assert.ok(post('https://a.test/graphql', '{"query":"query A { a(t: \\"mutation x {\\") }"}')); assert.ok(isRead({ url: 'https://a.test/js/add-to-cart.js?v=2' })); assert.ok(!isRead({ url: 'https://a.test/?add-to-cart=12' })); assert.ok(!isRead({ url: 'https://a.test/data/submitfeedback.json?v=1' })); assert.ok(isRead({ url: 'https://a.test/cart.js' })); assert.ok(!isRead({ method: 'DELETE', url: 'https://a.test/x' }));
});
await check('no tool takes all routes of a page away: what is under way would leave past the lock', () => {
  const skills = new URL('../../../', import.meta.url); const files = readdirSync(skills, { recursive: true }).filter((f) => /(^|\/)scripts\/.*\.mjs$/.test(f) && !/(^|\/)(test|node_modules)\//.test(f)); assert.ok(files.length > 100);
  assert.deepEqual(files.filter((f) => /\.unrouteAll\(|\.unroute\((?:'[^']*'|[^,()]*)\)/.test(readFileSync(new URL(f, skills), 'utf8'))), []);
});
for (const c of pages) await c.close(); await browser.close(); for (const s of servers) s.close();
console.log(`${ok} ok, ${bad} failed`); process.exit(bad ? 1 : 0);
