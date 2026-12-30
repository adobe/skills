#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop, no-restricted-syntax */
/**
 * skills/replica/scripts/test/actions-left.test.mjs — a site that changes the page by script: a menu's word that is a link is never pressed to close its panel, the click on a link to
 * another page is stopped in the page, and where a button leaves the page all the same, nothing is used after it and the record says so. What opens something here still does.
 *   node test/actions-left.test.mjs [--pure]      --pure: only what needs no browser
 */
import assert from 'node:assert/strict'; import { mkdtempSync, rmSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { bothSay, compareActions, nameOf, sayAction, withHeader } from '../actions-compare.mjs';
import { ACTIONS_VERSION, actionsText, recordActions, useOwed } from '../actions-use.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1500)}`); } };
const done = () => { console.log(failed ? `\nactions-left: ${failed} check(s) failed` : '\nactions-left: all checks passed'); process.exit(failed ? 1 : 0); };
const place = (h) => new URL(h, 'http://a.test').pathname; const compare = (l, b) => compareActions(l, b, { place });

const opens = { by: 'press', appeared: [{ k: 'text', t: 'More words', x: 0, y: 300, w: 90, h: 20 }], gone: [], dx: 0, dy: 0, scroll: 0, media: [], goes: null, none: false };
const button = (text, y, more) => ({ kind: 'button', at: 'page', text, says: text, x: 300, y, w: 90, h: 40, ...more });
const record = (controls, more = {}) => ({ version: ACTIONS_VERSION, url: 'http://a.test/', width: 1440, height: 3000, header: { key: 'k' }, used: 1, links: [], words: [], forms: [], controls, ...more });
const whole = () => record([button('First', 400, { did: opens }), button('Second', 900, { did: opens })]);
const cut = () => record([button('First', 400, { did: { ...opens, appeared: [], goes: '/other' } }), button('Second', 900, { unused: 'the page was left before' })], { left: { after: 'First', to: '/other', lost: 1 } });
await check('a record that was cut off is neither a fault of the page nor a pass, on either side, and no second look takes that away', () => {
  for (const [l, b] of [[cut(), whole()], [whole(), cut()]]) { const { problems } = compare(l, b); const mine = problems.filter((p) => p.left); assert.ok(mine.length, JSON.stringify(problems)); assert.ok(mine.every((p) => p.time)); assert.ok(!problems.some((p) => !p.time && p.control[0] === 'Second'), JSON.stringify(problems)); assert.equal(bothSay(mine.slice(0, 1), [], whole()).length, 1); }
  assert.match(sayAction(compare(cut(), whole()).problems[0]), /"First" left this page for \/other, by a script that no lock stops: nothing was used after it, and 1 controls are not recorded/); assert.match(actionsText(cut()), /"First" left this page/); assert.ok(!/left this page/.test(actionsText(whole())));
  assert.ok(withHeader(record([], { header: { key: 'k', same: 'home' } }), cut()).left, 'a page that has its menus from such a record is not judged whole either');
});
await check('how a panel was closed is no fault by the way it is pressed; one that stays open with nothing to excuse it is', () => {
  const one = (more) => record([button('Menu', 40, { at: 'header', did: opens, ...more })]);
  assert.deepEqual(compare(one({ closed: true, shut: 'press' }), one({ closed: false, shut: 'link' })).problems, []); assert.equal(compare(one({ closed: true }), one({ closed: false, shut: 'link' })).problems[0].what, 'does not close'); assert.deepEqual(compare(one({ closed: false, shut: 'link' }), one({ closed: true, shut: 'press' })).problems, []);
});
if (process.argv.includes('--pure')) done();

try { await import('playwright'); } catch { console.log('skip  actions-left, in a browser (playwright not importable from the scripts dir)'); done(); }
const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); const root = mkdtempSync(join(tmpdir(), 'left-')); const browser = await openBrowser({ mode: 'chrome' });
// two menu words that are links; their panels open when they are pointed at. `stays`: a panel stays when the mouse is gone
const menu = (stays) => `<header><nav><ul>${['Visit', 'Join'].map((w) => `<li><a href="/${w.toLowerCase()}" data-link aria-expanded="false">${w}</a><div class="panel"><p>${w} us today</p><a href="/${w.toLowerCase()}/one" data-link>${w} one</a><p>All about ${w}</p></div></li>`).join('')}</ul></nav></header>
  <script>document.querySelectorAll('nav li').forEach((l)=>{l.onmouseenter=()=>{document.querySelectorAll('nav li').forEach((o)=>o.classList.remove('on'));l.classList.add('on')};${stays && !(stays > 0) ? '' : `l.onmouseleave=()=>setTimeout(()=>l.classList.remove('on'),${stays || 0})`}});${stays === 'empty' ? "document.addEventListener('click',(e)=>{if(!e.target.closest('nav'))document.querySelectorAll('nav li').forEach((o)=>o.classList.remove('on'))})" : ''}</script>`;
// the router of such a site: it asks whether the click was stopped, then changes the page after `ms`
const router = (ms) => `<script>const go=(to)=>setTimeout(()=>{history.pushState({},'',to);document.querySelector('main').innerHTML='<h1>Another page</h1><p>'+to+'</p><button>Other button</button>'},${ms});document.addEventListener('click',(e)=>{const a=e.target.closest('a[data-link]');if(!a||e.defaultPrevented)return;e.preventDefault();window.gone=a.pathname;go(a.pathname)})</script>`;
const more = '<button id="m">More</button><p id="w" hidden>These are more words</p><script>m.onclick=()=>{w.hidden=!w.hidden}</script>';
const sites = {
  slowly: (ms) => `${menu(ms)}<main><h1>Home</h1><p>Words of the page</p>${more}</main>${router(300)}`,
  menu: () => `${menu('stays')}<main><h1>Home</h1><p>Words of the page</p>${more}</main>${router(300)}`, empty: () => `${menu('empty')}<main><h1>Home</h1><p>Words of the page</p>${more}</main>${router(300)}`,
  button: () => `<main><h1>Home</h1><p>Words of the page</p><p>And others</p>${more}<button id="g">Find</button><button id="z">Later</button><p id="y" hidden>Later words</p></main>${router(300)}<script>g.onclick=()=>go('/found');z.onclick=()=>{y.hidden=!y.hidden}</script>`,
  // two of them, before everything else in the page
  two: () => `<main><h1>Home</h1><p>Words of the page</p><button id="g">Find</button><button id="f">Look up</button>${more}</main>${router(300)}<script>g.onclick=()=>go('/found');f.onclick=()=>go('/looked')</script>`,
  // one of the two stands in a panel, which is opened again for it; a second one of the same name does something else
  deep: (first) => { const m = '<button id="pm">Our places</button><div id="pn" hidden><p>Where we are</p><p>Come and see</p><button id="p1">Living places</button><button id="p2">Living places</button></div>'; const g = '<button id="g">Find</button>'; return `<main><h1>Home</h1><p>Words of the page</p>${first ? g + m : m + g}${more}</main>${router(300)}<script>pm.onclick=()=>{pn.hidden=!pn.hidden};g.onclick=()=>go('/found');p1.onclick=()=>go('/far');p2.onclick=()=>go('/farther')</script>`; },
  slow: () => `<main><h1>Home</h1><p>Words of the page</p><p>And others</p><button id="g">Find</button>${more}<button id="z">Later</button><p id="y" hidden>Later words</p></main>${router(2600)}<script>g.onclick=()=>go('/found');z.onclick=()=>{y.hidden=!y.hidden}</script>`,
  dialog: (asks) => `<main><h1>Home</h1><p>Words of the page</p><a id="d" href="/login" aria-haspopup="dialog" aria-expanded="false">Sign in</a>${more}<a href="#far" aria-expanded="false">Further down</a><div id="b" hidden style="position:fixed;inset:200px;background:#fff"><p>Welcome back here</p><p>Your name please</p><button id="c">Close</button></div><h2 id="far" style="margin-top:2000px">Far down</h2><div style="height:1500px"></div></main>${router(300)}<script>d.onclick=(e)=>{if(${asks}&&e.defaultPrevented)return;e.preventDefault();b.hidden=false};c.onclick=()=>{b.hidden=true}</script>`,
  own: () => `<main><h1>Home</h1><p>Words of the page</p><p>And others</p><button id="q">Quick look</button><div id="b" hidden style="position:fixed;inset:200px;background:#fff"><p>A closer look</p><button id="c">Close</button></div>${more}</main><script>q.onclick=()=>{history.pushState({},'','/look');b.hidden=false};c.onclick=()=>{b.hidden=true};addEventListener('popstate',()=>{b.hidden=true})</script>`,
  // a menu of languages whose entries change the page by script, before everything else in the page; how = one: a single button in the header does it
  tongues: (how) => `<header>${how === 'one' ? '<button class="t">EN</button>' : '<button id="l" aria-label="Choose a language"></button><div id="lm" hidden style="position:absolute;top:40px;left:0;width:300px;background:#eee"><button disabled>de</button> <button class="t">en</button> <button class="t">fr</button></div>'}</header>
    <main><h1>Home</h1><p>Words of the page</p><button id="a">Tell more</button><p id="b" hidden>These are more words</p></main><script>const q=(s)=>[...document.querySelectorAll(s)];q('#l').forEach((e)=>{e.style.cssText='width:40px;height:20px';e.onclick=()=>{lm.hidden=!lm.hidden}});q('#a')[0].onclick=()=>{b.hidden=!b.hidden};
    q('.t').forEach((e)=>{e.onclick=()=>{history.pushState({},'','/'+e.textContent.toLowerCase());document.querySelector('main').innerHTML='<h1>Another page</h1><p>In another language</p>'}})</script>`,
  // a calendar that every chosen day opens anew, with the day's own words
  days: () => `<main><h1>Home</h1><button id="dt">When to come</button><div id="dc" hidden style="width:420px;background:#eee"></div><button id="dm">Tell more</button><p id="dw" hidden>These are more words</p></main><script>
    let n=0;const draw=(d)=>{n+=1;dc.innerHTML='<p>'+(d?'You come on day '+d:'When do you come?')+'</p>'+Array.from({length:31},(_,i)=>'<button style="width:50px"'+(i<9?' disabled':'')+'>'+(i+1)+'</button>').join('')};dt.onclick=()=>{dc.hidden=!dc.hidden;draw(0)};dc.onclick=(e)=>{const b=e.target.closest('button');if(b)draw(b.textContent)};dm.onclick=()=>{dw.hidden=!dw.hidden}</script>`,
  brief: () => `<main><h1>Home</h1><p>Words of the page</p><button id="k">Blink</button></main><script>k.onclick=()=>{setTimeout(()=>history.pushState({},'','/brief'),100);setTimeout(()=>history.replaceState({},'','/'),400)}</script>`,
  plain: () => `${menu()}<main><h1>Home</h1><p>Words of the page</p><a href="/login" aria-haspopup="true">Sign in</a>${more}</main>`,
};
let n = 0; const use = async (site, arg, width = 1440, how = {}, owed = null) => {
  const c = await newContext(browser, { viewport: { width, height: 900 } }); const p = await c.newPage(); const asked = [];
  await p.route('**/*', (r) => { asked.push(new URL(r.request().url()).pathname); return r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/20px Arial}ul{display:flex;gap:40px;margin:0;padding:10px}li{list-style:none}.panel{display:none;position:absolute;top:40px;left:0;width:500px;background:#eee}li.on .panel{display:block}main{padding:260px 20px 0}[hidden]{display:none!important}</style>${sites[site](arg)}</html>` }); }); await p.goto('http://a.test/');
  const pressed = []; const click = p.mouse.click.bind(p.mouse); p.mouse.click = async (x, y, o) => { pressed.push(await p.evaluate(([a, b]) => document.elementFromPoint(a, b)?.closest('a,button')?.textContent || '', [x, y])); return click(x, y, o); };
  if (!owed) n += 1; const r = await (owed ? useOwed(p, join(root, String(n)), owed, { width, ...how }) : recordActions(p, join(root, String(n)), { width, ...how })); const now = await p.evaluate(() => ({ h1: document.querySelector('h1').textContent, gone: window.gone || null })); await c.close(); return { r, asked, pressed, now, of: (name) => r.controls.find((x) => nameOf(x) === name) };
};
const shows = (c) => (c.did?.appeared || []).map((r) => r.t).filter(Boolean);
await check('menu words that are links are never pressed to close their panel: it says that it does not close, and the next menu and the page are recorded', async () => {
  const { r, of, pressed, now } = await use('menu'); assert.deepEqual(now, { h1: 'Home', gone: null }); assert.ok(!pressed.includes('Visit') && !pressed.includes('Join'), pressed.join()); assert.equal(r.left, undefined);
  for (const w of ['Visit', 'Join']) { assert.ok(shows(of(w)).includes(`${w} us today`), JSON.stringify(of(w))); assert.deepEqual([of(w).did.by, of(w).did.goes], ['hover', null]); } assert.deepEqual([of('Visit').closed, of('Visit').shut, r.addresses], [false, 'link', undefined]); assert.deepEqual(shows(of('More')), ['These are more words']);
});
await check('one that goes a moment after the mouse has left is closed; one that takes seconds stays open', async () => {
  const live = (await use('slowly', 300)).r; const said = (r) => compareActions(live, r, { place: (h) => new URL(h, 'http://a.test/').pathname }).problems.map(sayAction).join('\n'); for (const ms of [150, 300, 700]) { const { of } = await use('slowly', ms); for (const w of ['Visit', 'Join']) assert.deepEqual([of(w).did.by, of(w).closed, of(w).shut], ['hover', true, undefined], `${w}, ${ms} ms`); }
  for (const how of [2600, 'stays']) { const { r, of } = await use('slowly', how); assert.deepEqual([of('Visit').closed, of('Visit').shut], [false, 'link'], String(how)); assert.match(said(r), /^action "Visit" does not close: it still stands 1.2 s after the mouse has left it/); assert.equal(compareActions(r, live, { place: (h) => h }).problems.map(sayAction).join('\n'), ''); }
});
await check('one that a press in an empty place closes is closed', async () => { const { of, now } = await use('empty'); assert.equal(now.h1, 'Home'); for (const w of ['Visit', 'Join']) assert.deepEqual([of(w).closed, of(w).shut], [true, undefined]); });
await check('a button that leaves the page by script: where it leads is recorded, nothing is used after it, on the page that came either', async () => {
  const { r, of, pressed } = await use('button'); assert.equal(of('Find').did.goes, '/found'); assert.deepEqual([shows(of('Find')), of('Later').unused, r.left], [[], 'the page was left before', { after: 'Find', to: '/found', lost: 1 }]); assert.equal(r.url, 'http://a.test/'); assert.deepEqual(shows(of('More')), ['These are more words']); assert.equal(pressed.at(-1), 'Find'); assert.ok(!of('Other button'));
});
await check('one that is known to leave the page is used last: everything else is used before it, and nothing is lost', async () => {
  const first = (await use('two')).r; assert.deepEqual([first.left.after, first.leavers], ['Find', [{ way: 'Find', to: '/found' }]]); assert.ok(first.left.lost > 0);
  const { r, of, pressed } = await use('two', undefined, 1440, { leavers: [...first.leavers, { way: 'Not here', to: '/x' }] }); assert.deepEqual(shows(of('More')), []); assert.deepEqual([r.left.after, r.leavers.map((x) => x.way)], ['Look up', ['Find', 'Look up']]); assert.equal(of('Find').did.goes, '/found'); assert.ok(!pressed.includes('Find'), 'pressed on the page that came');
  const whole = await use('two', undefined, 1440, { leavers: r.leavers }); assert.equal(whole.r.left, undefined); assert.deepEqual(shows(whole.of('More')), ['These are more words']); assert.deepEqual([whole.of('Find').did.goes, whole.of('Look up').did.goes], ['/found', '/looked']); assert.equal(whole.pressed.at(-1), 'Find'); assert.equal(compareActions(whole.r, whole.r, { place }).problems.length, 0);
});
await check('ours is not told where a leaver leads: one that was not pressed is owed, and says it does nothing until it was used in a load of its own', async () => {
  const known = [{ way: 'Find' }, { way: 'Look up' }]; const { r, of, pressed } = await use('two', undefined, 1440, { leavers: known }); assert.equal(pressed.at(-1), 'Find'); assert.equal(of('Find').did.goes, '/found'); assert.deepEqual([of('Look up').did, of('Look up').unused, r.owed], [undefined, 'the page was left before', [{ way: 'Look up', nth: 0 }]]); assert.ok(r.left);
  const after = await use('two', undefined, 1440, {}, r.owed[0]); assert.deepEqual(after.pressed, ['Look up']); assert.deepEqual([after.of('Look up').did.goes, after.of('Look up').unused, after.r.owed, after.r.left], ['/looked', undefined, undefined, undefined]); assert.deepEqual(shows(after.of('More')), ['These are more words']);
});
for (const first of [true, false]) await check(`the same where they stand in a panel, two of one name, ${first ? 'after' : 'before'} the one in the page: each is owed and used alone`, async () => {
  let { r, of } = await use('deep', first, 1440, { leavers: [{ way: 'Find' }, { way: 'Our places › Living places' }] }); assert.equal(r.owed.length, 2, JSON.stringify(r.owed)); for (let i = 0; r.owed; i += 1) { assert.ok(i < 2, JSON.stringify(r.owed)); ({ r, of } = await use('deep', first, 1440, {}, r.owed[0])); } // eslint-disable-line no-await-in-loop
  assert.deepEqual([of('Find').did.goes, ...of('Our places').inside.map((c) => c.did?.goes)], ['/found', '/far', '/farther']); assert.equal(r.left, undefined, JSON.stringify(r.left));
});
for (const how of ['menu', 'one']) await check(`a language is chosen after everything else (${how}): the page's own buttons are used, and nothing is lost by leaving`, async () => {
  const { r, of, pressed } = await use('tongues', how); assert.equal(r.left, undefined, JSON.stringify(r.left)); assert.deepEqual(shows(of('Tell more')), ['These are more words']); assert.equal(pressed.at(-1).toLowerCase(), 'en'); if (how === 'one') { assert.equal(of('EN').did.goes, '/en'); return; }
  assert.deepEqual(of('Choose a language').inside.map((x) => [x.text, x.unused || x.did.goes]), [['de', 'switched off'], ['en', '/en'], ['fr', 'like its neighbours']]); assert.equal(compareActions(r, r, { place: (h) => h }).problems.length, 0);
});
await check('of a calendar two days are used, what a day opens is the same calendar and is not used again; the rest of the page is', async () => {
  const { r, of, pressed } = await use('days'); const days = pressed.filter((x) => /^\d+$/.test(x)); assert.deepEqual([...new Set(days)], ['10', '11'], pressed.join()); const inside = of('When to come').inside; assert.deepEqual(inside.filter((x) => x.did).map((x) => [x.text, shows(x)[0]]), [['10', 'You come on day 10'], ['11', 'You come on day 11']]);
  assert.equal(inside.filter((x) => x.unused === 'like its neighbours').length, 20); assert.deepEqual(shows(of('Tell more')), ['These are more words']); assert.ok(!JSON.stringify(r).includes('"day"'));
});
await check('the page comes seconds later: nothing of it is booked on another control', async () => { const { r, of } = await use('slow'); assert.ok(r.left, JSON.stringify(r.controls)); for (const c of r.controls) assert.ok(!shows(c).includes('Another page'), JSON.stringify(c)); assert.ok(!of('Other button')); assert.equal(r.left.to, '/found'); assert.deepEqual(r.addresses.map((a) => a.to), ['/found']); assert.ok(r.addresses[0].ms > 2600 && r.addresses[0].after, JSON.stringify(r.addresses)); });
await check('an address that changes and comes back is in the record, with its moment and the control before it', async () => { const { r } = await use('brief'); assert.equal(r.left, undefined); assert.deepEqual(r.addresses.map((a) => [a.to, a.after]), [['/brief', 'Blink'], ['/', 'Blink']]); assert.ok(r.addresses[1].ms >= r.addresses[0].ms); });
for (const asks of [false, true]) await check(`a link that opens a dialog still does${asks ? ', where its code asks whether the click was stopped' : ''}; a link to a place in the page still scrolls`, async () => { const { r, of, now } = await use('dialog', asks); assert.ok(shows(of('Sign in')).includes('Welcome back here'), JSON.stringify(of('Sign in'))); assert.equal(of('Sign in').closed, true); assert.equal(now.h1, 'Home'); assert.equal(r.left, undefined); assert.ok(of('Further down').did.scroll > 1000, JSON.stringify(of('Further down').did)); });
await check('a panel with an address of its own is a panel: the page is not left', async () => { const { r, of } = await use('own'); assert.equal(r.left, undefined); assert.ok(shows(of('Quick look')).includes('A closer look')); assert.deepEqual(shows(of('More')), ['These are more words']); });
await check('a page without a router: its links lead where they led, its panels close, and no other page is asked for', async () => { const { r, of, asked, now } = await use('plain'); assert.equal(now.h1, 'Home'); assert.deepEqual([of('Sign in').did.goes, of('Sign in').did.none, of('Sign in').did.appeared.length], ['http://a.test/login', false, 0]); assert.deepEqual([of('Visit').closed, of('Visit').shut], [true, undefined]); assert.equal(r.left, undefined); assert.deepEqual(asked.filter((x) => x !== '/' && x !== '/favicon.ico' && x !== '/login'), []); });
await browser.close(); rmSync(root, { recursive: true, force: true }); done();
