#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop, no-restricted-syntax */
/**
 * The action check on small made-up pages, in a real Chrome: every kind of action is used, a page that does the same has no problem,
 * and each fault is found by its name and nothing else is. No form leaves. Then the pure parts.
 *   node test/actions.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openBrowser, newContext } from '../../../stardust/scripts/browser.mjs';
import { watchScript } from '../actions-in-page.mjs';
import { actionsText, changes, useActions } from '../actions-use.mjs';
import { bothSay, compareActions, headerOnce, nameOf, pairs, sayAction, withHeader, withoutHeader, UNUSED } from '../actions-compare.mjs';

const CSS = `body{margin:0;font:16px/24px sans-serif} header{height:80px;background:#eee;display:flex;gap:40px;padding-left:40px;align-items:center} ul{list-style:none;margin:0;padding:0}
  .panel{display:none;position:absolute;top:80px;left:0;width:600px;background:#fff;padding:20px;border:1px solid #333} .open>.panel,.hov:hover>.panel{display:block} main{padding:40px} .row{display:flex;gap:20px} .hide{display:none}
  .slides{width:400px;overflow:hidden} .track{display:flex;width:1200px} .track p{width:400px;margin:0} .drawer{position:fixed;inset:60px 0 0;background:#fff;overflow:auto} .drawer li{height:60px}`;
const links = (n, l) => l.map((t) => `<li><a href="/${n}/${t.toLowerCase().replace(/ /g, '-')}">${t}</a></li>`).join('');
const toggle = "const flip=(b,p,on)=>b.addEventListener('click',()=>{const o=b.getAttribute('aria-expanded')!=='true';b.setAttribute('aria-expanded',o);on(o)});";
// one page per area; `f` = the fault built into it, or ''
const PAGES = {
  menu: (f) => `<header><a href="/">Home</a><div class="hov"><a href="/tours">Tours</a><ul class="panel" ${f === 'elsewhere' ? 'style="left:30px"' : ''}>${links('tours', f === 'link-missing' ? ['City walks', 'Boat trips'] : f === 'other' ? ['Opening hours', 'How to get here', 'Parking'] : ['City walks', 'Boat trips', 'Night tours'])}</ul></div>
    <div id="s"><button aria-expanded="false">Visit us</button><ul class="panel">${links('visit', ['Tickets', 'Opening hours'])}</ul></div><button id="lang">Language</button></header><main><h1>Menus</h1></main>
    <script>${toggle}const b=document.querySelector('#s button');flip(b,0,(o)=>document.querySelector('#s').classList.toggle('open',o));addEventListener('keydown',(e)=>{if(e.key==='Escape'){b.setAttribute('aria-expanded',false);document.querySelector('#s').classList.remove('open')}});
    const L=document.querySelector('#lang');const show=()=>{const d=document.createElement('div');d.className='panel';d.style.display='block';d.innerHTML='<p>Choose a language</p><a href="/de">German</a> <a href="/fr">French</a>';document.body.append(d);const off=()=>d.remove();${f === 'late-stays' ? '' : "addEventListener('keydown',(e)=>{if(e.key==='Escape')off()},{once:true});"}};
    L.addEventListener('click',()=>setTimeout(show,${f === 'late-stays' ? 1200 : 0}));</script>`,
  page: (f) => `<header><a href="/">Home</a></header><main><div class="row" role="tablist"><button role="tab">Summer</button><button role="tab">Winter</button></div><p id="t0">Warm days at the lake.</p><p id="t1" class="hide">Snow and a sauna.</p>
    <details><summary>When is it open?</summary><p>${f === 'answer' ? 'A family ticket costs forty euros.' : 'Every day from nine to five.'}</p></details><details><summary>What does it cost?</summary><p>A family ticket costs forty euros.</p></details>
    <div class="slides"><div class="track"><p>First picture</p><p>Second picture</p><p>Third picture</p></div></div><button aria-label="Next">&gt;</button>
    <div class="row"><button class="f" data-k="sea">Only sea</button><button class="f" data-k="hill">Only hills</button></div><ul id="list"><li class="sea">Beach house</li><li class="hill">Mountain hut</li><li class="sea">Harbour flat</li><li class="hill">Forest lodge</li></ul>
    <button id="slow">Show prices</button><div id="prices"></div></main>
    <script>const q=(s)=>document.querySelector(s);const T=[...document.querySelectorAll('[role=tab]')];T.forEach((t,i)=>t.addEventListener('click',()=>{if(${f === 'tab'})return;q('#t0').classList.toggle('hide',i===1);q('#t1').classList.toggle('hide',i===0)}));
    if(${f === 'accordion'})document.querySelectorAll('summary')[1].addEventListener('click',(e)=>e.preventDefault());
    let n=0;q('[aria-label=Next]').addEventListener('click',()=>{if(${f === 'arrow'})return;n=(n+1)%3;q('.track').style.transform='translateX('+(-400*n)+'px)'});
    document.querySelectorAll('.f').forEach((b)=>b.addEventListener('click',()=>{if(${f === 'filter-dead'})return;const k=${f === 'filter-wrong'}?(b.dataset.k==='sea'?'hill':'sea'):b.dataset.k;document.querySelectorAll('#list li').forEach((l)=>{l.style.display=l.className===k?'':'none'})}));
    q('#slow').addEventListener('click',()=>setTimeout(()=>{q('#prices').innerHTML='<p>Adults twelve euros</p><p>Children free</p>'},1100));</script>`,
  phone: (f) => `<header><button aria-label="Menu" aria-expanded="false">=</button></header><main><h1>Phone</h1></main><nav class="drawer hide"></nav>
    <script>const D=document.querySelector('.drawer');const M={'':['Stay','Eat','See','Shop','News','Jobs','Help','Press','Shows','Kids','Maps','Travel'],Travel:['By train','By car'],'By car':['Car parks','Charging']};const P={Travel:'','By car':'Travel'};
    const draw=(k)=>{D.innerHTML='<ul>'+(k?'<li><button data-b>Back</button></li>':'')+M[k].map((x)=>'<li>'+(M[x]?'<button data-k="'+x+'">'+x+'</button>':'<a href="/'+(x==='Charging'&&${f === 'deep-link'}?'elsewhere':x.toLowerCase().replace(' ','-'))+'">'+x+'</a>')+'</li>').join('')+'</ul>';D.scrollTop=0;
      D.querySelectorAll('[data-k]').forEach((b)=>b.addEventListener('click',()=>{if(${f === 'level-dead'}&&b.dataset.k==='By car')return;draw(b.dataset.k)}));const b=D.querySelector('[data-b]');if(b)b.addEventListener('click',()=>draw(P[k]))};
    const B=document.querySelector('[aria-label=Menu]');B.addEventListener('click',()=>{const o=B.getAttribute('aria-expanded')!=='true';B.setAttribute('aria-expanded',o);D.classList.toggle('hide',!o);draw('')});</script>`,
  // a box whose sign is made again each time and that closes when an entry is chosen; a form with a list of its own to choose from
  box: () => `<header><a href="/">Home</a></header><main><h1>Box</h1><div id="box" style="position:fixed;left:20px;bottom:20px;width:300px;background:#fff"><ul class="hide">${[1, 2, 3].map((n) => `<li><a href="#p${n}">Part ${n}</a></li>`).join('')}</ul><button>On this page</button></div>
    <form action="/send?list"><button type="button" id="land">Country</button><div id="lands" class="hide">${Array.from({ length: 60 }, (_, n) => `<div style="cursor:pointer">Land ${n}</div>`).join('')}</div></form>${[1, 2, 3].map((n) => `<h2 id="p${n}" style="margin-top:900px">Text ${n}</h2>`).join('')}</main>
    <script>const U=document.querySelector('#box ul');const B=document.querySelector('#box button');const set=(o)=>{U.classList.toggle('hide',!o);const old=B.querySelector('svg');if(old)old.remove();B.insertAdjacentHTML('beforeend','<svg height="16" width="'+(o?12:16)+'"></svg>')};set(false);
    B.addEventListener('click',()=>set(U.classList.contains('hide')));U.addEventListener('click',(e)=>{e.preventDefault();set(false);const h=e.target.getAttribute('href');document.querySelector(h).scrollIntoView();history.replaceState(null,'',h)});document.querySelector('#land').addEventListener('click',()=>document.querySelector('#lands').classList.toggle('hide'));</script>`,
  // a box that shows only while a visitor is at one part of the page
  part: (f) => `<header><a href="/">Home</a></header><main><h1>Part</h1><div style="height:5000px"></div></main><div id="box" style="position:fixed;right:20px;bottom:20px;width:300px;background:#fff;visibility:hidden"><ul class="hide"><li>First part</li><li>Second part</li></ul><button>On this page</button></div>${f === 'covered' ? '<div style="position:fixed;right:0;bottom:0;width:400px;height:300px;z-index:9"></div>' : ''}
    <script>const X=document.querySelector('#box');const at=()=>{X.style.visibility=scrollY>1000&&scrollY<3000?'visible':'hidden'};addEventListener('scroll',at);X.querySelector('button').addEventListener('click',()=>X.querySelector('ul').classList.toggle('hide'))</script>`,
  toc: (f) => `<header><a href="/">Home</a></header><main><ul>${Array.from({ length: 14 }, (_, n) => `<li><a href="#${f && n === 4 ? 'nowhere' : `c${f && n === 9 ? 2 : n}`}">Chapter ${n}</a></li>`).join('')}</ul>${Array.from({ length: 14 }, (_, n) => `<section id="c${n}" style="height:700px"><h2>About subject ${n}</h2><p>What there is to say about it.</p></section>`).join('')}</main>`,
  // scrolls in steps with short stops, as a smooth scroll looks on a busy machine
  roll: () => `<header><a href="/">Home</a></header><main><button>Down to the prices</button><div style="height:6000px"></div></main><script>document.querySelector('button').addEventListener('click',()=>{let n=0;const t=setInterval(()=>{scrollBy({top:100,behavior:'instant'});n+=1;if(n===10)clearInterval(t)},95)})</script>`,
  form: () => `<header><a href="/">Home</a></header><main><iframe name="f" title="f"></iframe><form method="post" action="/send?form" target="f"><input name="mail" placeholder="Your mail"><button>Send</button></form><button id="a">Order now</button><button id="b">Sign up</button><button id="c">Join</button><button id="d">Subscribe</button></main>
    <script>const F=document.querySelector('form');const on=(i,fn)=>document.querySelector(i).addEventListener('click',fn);on('#a',()=>F.submit());on('#b',()=>F.requestSubmit());
    const frame=()=>{const x=document.createElement('iframe');document.body.append(x);return x};on('#c',()=>{const d=frame().contentDocument;d.body.innerHTML='<form method="post" action="/send?frame"></form>';d.querySelector('form').submit()});on('#d',()=>frame().contentWindow.HTMLFormElement.prototype.submit.call(F));</script>`,
};
const arrived = []; const server = createServer((q, r) => {
  const u = new URL(q.url, 'http://x'); if (u.pathname === '/send') { arrived.push(q.url); r.end('ok'); return; } const body = PAGES[u.pathname.slice(1)]; r.setHeader('content-type', 'text/html');
  r.end(body ? `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>t</title><style>${CSS}</style></head><body>${body(u.searchParams.get('f') || '')}</body></html>` : 'none');
});
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const base = `http://127.0.0.1:${server.address().port}`;
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1600)}`); } };
const place = (href) => new URL(href, base).pathname;
let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch (e) { console.log(`skip  actions (no browser: ${e.message.split('\n')[0]})`); process.exit(0); }
const use = async (page, width, fault = '', options = {}) => {
  const c = await newContext(browser, { viewport: { width, height: 900 } }); await c.addInitScript({ content: watchScript(false) }); const p = await c.newPage(); await p.goto(`${base}/${page}?f=${fault}`); const r = await useActions(p, { width, ...options }); await c.close(); return r;
};
const all = (jobs) => { const q = jobs.map((j, i) => [j, i]); const out = []; return Promise.all(Array.from({ length: 6 }, async () => { while (q.length) { const [j, i] = q.shift(); out[i] = await j(); } })).then(() => out); }; // pages of one browser

const FAULTS = [ // page, width, fault → the only control that is named, and what is said of it
  ['menu', 1440, 'link-missing', /^action "Tours" words missing: night tours\naction "Tours" links missing: \/tours\/night-tours$/],
  ['menu', 1440, 'elsewhere', /^action "Tours" another place: left \+30 px/],
  ['menu', 1440, 'other', /^action "Tours" words missing/],
  ['menu', 1440, 'late-stays', /^action "Language" does not close$/],
  ['page', 1440, 'tab', /^action "Winter" does nothing: on the live page it shows Snow and a sauna/],
  ['page', 1440, 'accordion', /^action "What does it cost\?" does nothing/],
  ['page', 1440, 'answer', /^action "When is it open\?" words missing: every day from nine to five/],
  ['page', 1440, 'arrow', /^action "Next" does nothing/],
  ['page', 1440, 'filter-dead', /^action "Only sea" does nothing[^\n]*\naction "Only hills" does nothing/],
  ['page', 1440, 'filter-wrong', /^action "Only sea" (hides something else|words)/],
  ['phone', 360, 'level-dead', /^action "Menu › Travel › By car" does nothing/],
  ['phone', 360, 'deep-link', /^action "Menu › Travel › By car" links missing: \/charging$/],
  ['part', 1440, 'covered', /^action "On this page" cannot be used: out of reach$/],
];
const kinds = [['menu', 1440], ['page', 1440], ['page', 360], ['phone', 360], ['part', 1440]]; const t0 = Date.now();
const runs = await all([...kinds.map(([p, w]) => () => use(p, w)), ...kinds.map(([p, w]) => () => use(p, w)), ...FAULTS.map(([p, w, f]) => () => use(p, w, f)), () => use('form', 1440), () => use('menu', 1440, '', { earlier: () => 'home' }), () => use('page', 1440, '', { limitMs: 3200 }), () => use('box', 360), () => use('toc', 1440), () => use('toc', 1440, 'two'), () => use('roll', 1440)]);
const live = new Map(kinds.map(([p, w], i) => [`${p} ${w}`, runs[i]])); const say = (l, b) => compareActions(l, b, { place }).problems.map(sayAction).join('\n');

for (const [i, [p, w]] of kinds.entries()) await check(`${p} at ${w} px, the same on both sides: no problem`, () => assert.equal(say(runs[i], runs[kinds.length + i]), ''));
await check('what is used: menus by pointing, a third level on the phone, what lies further down in a panel that scrolls, an answer after a second', () => {
  const at = (p, name) => live.get(p).controls.find((c) => nameOf(c) === name);
  assert.equal(at('menu 1440', 'Tours').did.by, 'hover'); assert.equal(at('menu 1440', 'Visit us').did.by, 'press'); assert.equal(at('menu 1440', 'Visit us').closed, true);
  const menu = at('phone 360', 'Menu'); const travel = menu.inside.find((c) => c.text === 'Travel'); assert.ok(menu.did.appeared.some((r) => r.t === 'Travel' && r.y > 700)); assert.ok(travel.inside.find((c) => c.text === 'By car').did.appeared.some((r) => r.t === 'Charging'));
  assert.deepEqual(at('part 1440', 'On this page').did.appeared.map((r) => r.t), ['First part', 'Second part'], 'where it was seen');
  assert.equal(at('page 1440', 'Show prices').did.by, 'press, late'); assert.deepEqual(at('page 1440', 'Only sea').did.gone.map((g) => g.t), ['Mountain hut', 'Forest lodge']);
});
for (const [i, [p, w, f, want]] of FAULTS.entries()) await check(`fault ${f}: found, and nothing else`, () => { const s = say(live.get(`${p} ${w}`), runs[2 * kinds.length + i]); assert.match(s, want); const names = new Set(s.split('\n').map((l) => l.match(/^action "([^"]+)"/)[1])); assert.ok(names.size <= (f.startsWith('filter') ? 2 : 1), s); });
const [form, menus, short, box, toc, wrong, roll] = runs.slice(-7);
await check('no form leaves, in four ways; each attempt is counted with its address', () => { assert.deepEqual(arrived, []); assert.ok(form.forms.length >= 4, JSON.stringify(form.forms)); assert.deepEqual([...new Set(form.forms.map((x) => x.to))].sort(), [`${base}/send?form`, `${base}/send?frame`]); assert.equal(form.controls.find((c) => c.text === 'Send').unused, UNUSED.form); });
await check('the lock on the network alone stops them too', async () => {
  const c = await newContext(browser); const p = await c.newPage(); await p.goto(`${base}/form`); await use('form', 1440); const r = await useActions(p, { width: 1440 }); await c.close(); assert.deepEqual(arrived, []); assert.ok(r.forms.some((x) => x.how === 'request'), JSON.stringify(r.forms));
});
await check('a box that closes when an entry is chosen is opened again for the next one, also when its sign is made anew; what a form offers to choose from is not used', () => {
  const at = (name) => box.controls.find((c) => nameOf(c) === name); const parts = at('On this page'); assert.equal(parts.closed, true); assert.equal(parts.inside.length, 3); assert.ok(parts.inside.slice(0, 2).every((c) => c.did && c.did.scroll > 0), JSON.stringify(parts.inside.map((c) => c.unused || c.did.scroll))); assert.equal(parts.inside[2].unused, UNUSED.link);
  assert.ok(at('Country').did.appeared.length > 50); assert.ok(at('Country').inside.length && at('Country').inside.every((c) => c.unused === UNUSED.form));
});
await check('a contents list of 14: two are pressed, each is judged by what stands at its place; one that leads nowhere and one to the wrong chapter are named, and no other', () => {
  assert.equal(toc.used, 2); assert.ok(toc.controls.every((c) => c.to && /^About subject \d+ What/.test(c.there)), JSON.stringify(toc.controls[3])); assert.equal(say(toc, toc), ''); assert.equal(compareActions(toc, toc, { place }).compared, 14);
  assert.equal(say(toc, wrong), 'action "Chapter 4" leads nowhere: there is no #nowhere on the page\naction "Chapter 9" leads to another place: "About subject 2 What there is to say abo", on the live page "About subject 9 What there is to say abo"'); assert.ok(toc.ms < 25000, `${toc.ms} ms`);
});
await check('how far a page scrolls is measured when it has stopped', () => assert.equal(roll.controls.find((c) => c.text === 'Down to the prices').did.scroll, 1000));
await check('a header that was used on an earlier page: listed, not used again', () => { const h = menus.controls.filter((c) => c.at === 'header'); assert.equal(menus.header.same, 'home'); assert.ok(h.length > 2 && h.every((c) => c.unused === UNUSED.header && !c.did)); assert.equal(menus.header.key, live.get('menu 1440').header.key); });
await check('out of time: listed as not used, and that fails our page', () => { assert.ok(short.late > 0); assert.match(say(live.get('page 1440'), short), /cannot be used: no time left/); const n = compareActions(short, live.get('page 1440'), { place }); assert.deepEqual(n.problems, []); assert.ok(n.notes.some((x) => /no time left/.test(x.detail))); });
await check('the record in words names what opens, its links and its place', () => { const t = actionsText(live.get('menu 1440')); assert.match(t, /\*\*Tours\*\* \(header.*pointed at; shows 4 things in 0, 80, 642 × /); assert.match(t, /- Night tours → http.*\/tours\/night-tours/); });

// ---- pure
const c = (text, more = {}) => ({ kind: 'button', text, says: text, at: 'page', x: 100, y: 100, w: 80, h: 20, ...more }); const row = (t, more = {}) => ({ k: 'text', t, x: 100, y: 140, w: 90, h: 20, ...more });
const did = (more = {}) => ({ by: 'press', appeared: [], box: null, gone: [], dx: 0, dy: 0, scroll: 0, media: [], goes: null, none: false, ...more }); const rec = (controls, more = {}) => ({ header: { key: 'k' }, controls, links: [], words: [], ...more });
const said = (l, b) => { const r = compareActions(rec(l), rec(b), { place }); return [r.problems.map(sayAction), r.notes.map((n) => `${n.what}: ${n.detail}`)]; };
await check('changes: a row that was rebuilt and looks the same did not change; one that moves by itself says nothing', () => {
  const look = (rows, more = {}) => ({ rows: Object.fromEntries(rows.map((r) => [r.id, r])), state: { scroll: 0, path: '/', media: [], ...more } }); const r = (id, t, x = 0) => ({ id, k: 'text', t, x, y: 0 });
  assert.deepEqual(changes(look([r(1, 'a')]), look([r(2, 'a')])).appeared, []); assert.deepEqual(changes(look([r(1, 'a')]), look([r(1, 'b')]), new Set([1])).appeared, []); assert.equal(changes(look([r(1, 'a')]), look([r(1, 'a', 50)])).moved[0].dx, 50);
});
await check('pairs: by words wherever they are, without words by place', () => { const { got } = pairs([c('Open'), c('', { x: 500 })], [c('', { x: 505 }), c('Open', { x: 900, y: 900 })]); assert.deepEqual([...got].sort(), [[0, 1], [1, 0]]); });
await check('an action the live page listed but could not use, and another company\'s, are notes', () => {
  assert.deepEqual(said([c('More', { unused: UNUSED.reach })], []), [[], ['not found here: not used on the live page: out of reach']]); assert.deepEqual(said([c('Chat', { foreign: true, unused: UNUSED.foreign })], [])[0], []); assert.deepEqual(said([c('Name', { kind: 'field', unused: UNUSED.form })], [])[0], ['action "Name" missing']);
});
await check('a control that leads back: taking away more than on the live page is no fault, what stays is one; for any other control both are', () => {
  const press = (name, ...gone) => [c(name, { at: 'header', did: did({ gone: gone.map((t) => row(t)) }) })]; const [few, many] = [['Guides', 'News'], ['Guides', 'News', 'Popular', 'Building links']];
  assert.deepEqual(said(press('Back', ...few), press('Back', ...many))[0], []); assert.match(said(press('Back', ...many), press('Back', ...few))[0].join(), /^action "Back" hides something else: stays: popular building links$/); assert.match(said(press('Only sea', ...few), press('Only sea', ...many))[0].join(), /is gone: popular building links$/);
});
await check('back inside a panel: its own level has to go, how much of the levels below was open does not count', () => {
  const level = ['Guides', 'News']; const deep = ['Popular', 'Building links']; const menu = (back) => [c('Tools', { did: did({ appeared: level.map((t) => row(t)) }), inside: [c('Back', { did: did(back) })] })]; const gone = (...l) => ({ gone: l.map((t) => row(t)) });
  assert.deepEqual(said(menu(gone(...level, ...deep)), menu(gone(...level)))[0], []); assert.deepEqual(said(menu(gone(...level)), menu(gone(...level, ...deep)))[0], []);
  assert.match(said(menu(gone(...level, ...deep)), menu(gone(...deep)))[0].join(), /^action "Tools › Back" hides something else: stays: guides news$/); assert.match(said(menu(gone(...level, ...deep)), menu({ none: true }))[0].join(), /^action "Tools › Back" does nothing/);
});
await check('the faults of a header that is judged on another page: one line, and none where that page has none', () => {
  const p = compareActions({ controls: [c('Menu', { at: 'header', did: did({ appeared: [row('Tours')] }) }), c('More', { y: 900, did: did({ appeared: [row('Text')] }) })] }, { controls: [], links: [] }, { place }).problems; assert.deepEqual(p.map((x) => !!x.header), [true, false]);
  assert.deepEqual(headerOnce(p, 'blog').map(sayAction), ['action "header" see blog: 1 fault of the header they share']); assert.deepEqual(headerOnce(p.slice(1), 'blog'), []);
});
await check('a control without a name that stood elsewhere: found by the address it leads to, and only then', () => {
  const go = (name, x, to) => [c(name, { x, did: did({ goes: `http://other/${to}` }) })]; assert.deepEqual(said(go('', 100, 'find?q='), go('Search', 300, 'find?q='))[0], []); assert.equal(said(go('', 100, 'find?q='), go('Search', 300, 'buy'))[0].length, 1);
});
await check('how far it scrolls: not asked of a chapter link whose place is the right one, nor of a button that closes; asked of any other', () => {
  const go = (name, scroll, more = {}) => [c(name, { did: did({ scroll }), ...more })]; const at = { to: 'a', there: 'About prices' };
  assert.deepEqual(said(go('Prices', 3251, at), go('Prices', 2666, at))[0], []); assert.deepEqual(said(go('Close', -62), go('Close', 0, { did: did({ gone: [row('An offer')] }) }))[0], []);
  assert.match(said(go('Close', -62), go('Close', 0, { did: did({ none: true }) }))[0].join(), /does nothing/); assert.match(said(go('Prices', 3251), go('Prices', 2666))[0].join(), /scrolls elsewhere/);
});
await check('a field without a name that stands higher here: the only one of its size in its column is the same one; a missing one, or one of two, fails', () => {
  const f = (y, says = '', more = {}) => c('', { kind: 'field', says, x: 1241, y, w: 223, h: 56, did: undefined, unused: UNUSED.form, ...more });
  assert.deepEqual(said([f(13420)], [f(12954, 'Enter keyword')])[0], []); assert.match(said([f(13420)], [])[0].join(), /missing/); assert.match(said([f(13420)], [f(12954, 'Enter keyword', { w: 400 })])[0].join(), /missing/); assert.match(said([f(13420)], [f(4000, 'Enter keyword')])[0].join(), /missing/);
  assert.equal(said([f(13420), f(14400)], [f(12954, 'Enter keyword')])[0].length, 2);
});
await check('page links: another page number fails; one side that counts from 0 is no fault', () => {
  const list = (...n) => n.map((x, i) => c(`${['2', '3', 'Last'][i]}`, { kind: 'page', x: 100 * (i + 1), href: `http://a/news${typeof x === 'number' ? `?page=${x}` : x}` }));
  assert.deepEqual(said(list(2, 3, 3), list(2, 3, 2))[0], ['action "Last" goes elsewhere: to page 2, on the live page to page 3']); assert.deepEqual(said(list(2, 3, 3), list('/page/2', '/page/3', '/page/3'))[0], []); assert.deepEqual(said(list(1, 2, 2), list(2, 3, 3))[0], []);
  const [p, n] = said(list(1), list(2)); assert.deepEqual(p, []); assert.ok(n.some((x) => /count from 0/.test(x)), n.join());
});
await check('goes elsewhere; 8 px is no other place, 9 px is', () => {
  assert.deepEqual(said([c('Go', { did: did({ goes: 'http://a/x' }) })], [c('Go', { did: did({ goes: 'http://b/y' }) })])[0], ['action "Go" goes elsewhere: to /y, on the live page to /x']);
  const at = (x) => [c('Go', { did: did({ appeared: [row('hello', { x })] }) })]; assert.deepEqual(said(at(100), at(108))[0], []); assert.match(said(at(100), at(109))[0][0], /another place: left \+9 px/);
});
await check('a picture that differs is a note; a link the live page shows as a button is no fault', () => {
  const one = (x) => c('Go', { did: did({ appeared: [row('hello')], box: { x: 100, y: 140, r: 190, b: 160 }, picture: { f: 'a.png', y: 0 } }), x }); const img = { width: 400, height: 300, data: Buffer.alloc(400 * 300 * 4) };
  const r = compareActions(rec([one(100)]), rec([one(100)]), { place, eyes: { read: () => img, match: (a, b, d, w, h) => w * h } }); assert.deepEqual(r.problems, []); assert.equal(r.notes[0].what, 'looks different');
  assert.deepEqual(compareActions(rec([c('Book', { did: did({ goes: 'http://a/book' }) })]), rec([], { links: [{ t: 'Book', href: 'http://b/book' }] }), { place }).problems, []);
});
await check('a second look at the live page: what both looks say stands; what it could not use excuses nothing', () => {
  const p = (...control) => ({ control, what: 'missing' }); assert.deepEqual(bothSay([p('A'), p('B')], [p('A')], rec([c('A')])), [p('A')]); assert.deepEqual(bothSay([p('A', 'x')], [], rec([c('A', { unused: UNUSED.time })])), [p('A', 'x')]);
});
await check('withHeader / withoutHeader: the menus of the page they were used on, or none', () => {
  const page = { header: { key: 'k', same: 'home' }, controls: [c('Menu', { at: 'header', unused: UNUSED.header }), c('Tab')] }; const home = rec([c('Menu', { at: 'header', did: did() }), c('Other')]);
  assert.deepEqual(withHeader(page, home).controls.map((x) => [x.text, !!x.did]), [['Menu', true], ['Tab', false]]); assert.deepEqual(withoutHeader(page).controls.map((x) => x.text), ['Tab']);
});
console.log(failed ? `\nactions: ${failed} check(s) failed` : `\nactions: all checks passed (${Math.round((Date.now() - t0) / 1000)} s)`); process.exit(failed ? 1 : 0);
