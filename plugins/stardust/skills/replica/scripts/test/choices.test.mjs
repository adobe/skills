#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/choices.test.mjs — a filter, day choice or tab of ours that finds nothing whatever is chosen: named, and a working one is not.
 *   node test/choices.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { tellNotes } from '../actions-compare.mjs';
import { useActions } from '../actions-use.mjs';
import { dayOnLive, judgeChoices, noneOnLive, tryChoices, whereChoices, worthALoad } from '../choices.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1500)}`); } };
const group = (more) => ({ groups: [{ group: 'By type', by: 'Filters', kind: 'box', choices: 3, tried: 3, none: 3, left: 'none', says: 'No match', ...more }], tabs: [] });
await check('a fault only when every choice was tried and none left anything', () => {
  const [p] = judgeChoices(group()).problems; assert.deepEqual([p.control, p.what], [['Filters', 'By type'], 'finds nothing']); assert.match(p.detail, /none of its 3 choices leaves anything of the list; it says "No match"\. Does the data have the column/);
  for (const more of [{ left: 'some' }, { left: 'open', why: 'the time did not suffice' }]) assert.equal(judgeChoices(group(more)).problems.length, 0); assert.match(judgeChoices(group({ left: 'open', why: 'the time did not suffice' })).notes[0].detail, /the time did not suffice/);
});
await check('no fault where the live record shows the same: each of these choices emptied the list there too', () => {
  const did = (appeared) => ({ gone: [{ k: 'text', t: 'Row' }], appeared }); const live = (a, b) => ({ controls: [{ text: 'A', did: a }, { text: 'B', did: b }] }); const g = { ...group().groups[0], names: ['A', 'B'] }; const empty = did([{ k: 'text', t: 'No match' }]);
  assert.equal(noneOnLive(live(empty, empty), g), true); assert.equal(noneOnLive(live(empty, did([{ k: 'text', t: 'Row 2', href: '/2' }])), g), false); assert.equal(noneOnLive(live(empty, undefined), g), false); assert.equal(noneOnLive(null, g), false);
  assert.equal(judgeChoices({ groups: [g], tabs: [] }, live(empty, empty)).problems.length, 0);
});
await check('a calendar in which no day finds anything: a fault only where a day of the live page showed something, else a note that says so', () => {
  const day = (i, appeared) => ({ text: String(i + 1), says: `Friday, ${i + 1} January 2027`, kind: 'button', did: { gone: [], appeared } }); const month = (of) => ({ controls: [{ text: 'Choose a day', kind: 'button', inside: [{ text: 'Next month', kind: 'button', inside: Array.from({ length: 31 }, (_, i) => day(i, i === 14 ? of : [])) }] }] });
  const g = group({ group: 'the days', by: 'Choose a day', kind: 'day', choices: 31, tried: 28, none: 28 }); const icon = { k: 'img', t: '', w: 16, h: 16 };
  for (const live of [null, month([]), month([{ k: 'text', t: 'No match' }, icon])]) { const r = judgeChoices(g, live); assert.equal(r.problems.length, 0); assert.match(r.notes[0].what, /NOT JUDGED/); assert.match(r.notes[0].detail, /none of 28 days .* may have nothing in these days/); assert.match(tellNotes(r.notes)[0], /"Choose a day › the days" finds nothing, NOT JUDGED: /); }
  for (const live of [month([{ k: 'text', t: 'A walk', href: '/w' }]), month([{ k: 'img', t: '', w: 300, h: 200 }])]) { const r = judgeChoices(g, live); assert.deepEqual([r.problems.map((p) => p.what), r.notes.length], [['finds nothing'], 0]); assert.match(r.problems[0].detail, /none of its 28 days/); }
  const pages = { controls: ['1', '2', '3'].map((text) => ({ text, kind: 'button', did: { appeared: [{ k: 'text', t: 'Row', href: '/r' }] } })) }; assert.equal(dayOnLive(pages), false); // the numbers of a list's pages are no days
});
await check('which panels are looked into: those that held choices, not a menu nor a form', () => { const c = (text, inside, more) => ({ text, kind: 'button', inside, ...more }); assert.deepEqual(whereChoices({ controls: [c('Filters', [{ kind: 'choice', text: '' }]), c('Send', [{ kind: 'field' }]), c('Menu', [{ kind: 'choice' }], { at: 'header' }), c('Later', undefined, { unused: 'no time left' })] }), { openers: ['Filters'], late: ['Later'] }); });

let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch (e) { console.log(`skip  choices (no browser: ${e.message.split('\n')[0]})`); process.exit(failed ? 1 : 0); }
const now = new Date(2026, 11, 20); // a fixed day, here and in the page: early in a month the 15th of the next one is further away than the days that are tried
const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; const later = key(new Date(now.getFullYear(), now.getMonth() + 1, 15));
const ROWS = Array.from({ length: 9 }, (_, i) => ({ name: `Place ${i + 1}`, Type: ['house', 'garden', 'coast'][i % 3], Day: later }));
/** One page: a list and one way to narrow it. `column`: what the filter asks the data for; the data has Type and Day only. */
const html = (way, column) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/24px Arial}main{padding:20px}li{list-style:none}dialog{width:500px}td button{width:30px}</style><header><a href="/other">Home</a></header><main><h1>Places</h1><section id="s"><div id="bar"></div><p id="no" hidden>We found no match.</p><ol id="list"></ol><button id="more" hidden>See more</button></section><section><h2>About</h2><p>Words <a href="/x">and a link</a></p></section></main><script>
const ROWS=${JSON.stringify(ROWS)};const way=${JSON.stringify(way)};const C=${JSON.stringify(column)};const T=['house','garden','coast'];const $=(s)=>document.querySelector(s);const bar=$('#bar'),list=$('#list');let shown=3,found=ROWS,day='';
const draw=()=>{list.innerHTML=found.slice(0,shown).map((r)=>'<li><a href="/p/'+r.name+'">'+r.name+'</a></li>').join('');list.hidden=!found.length;$('#no').hidden=found.length>0;$('#more').hidden=shown>=found.length;};$('#more').onclick=()=>{shown+=3;draw();};
const by=(l,c=C)=>{shown=3;found=ROWS.filter((r)=>!l.length||l.includes(r[c]));draw();};const boxes=(on)=>'<fieldset><legend>By type</legend>'+T.map((t)=>'<label><input type="checkbox" name="type" value="'+t+'">'+t+'</label>').join('')+'</fieldset>'+(on||'');const ticked=()=>[...document.querySelectorAll('input:checked')].map((e)=>e.value);
const dialog=(name,body,apply)=>{bar.innerHTML='<button aria-haspopup="dialog">'+name+'</button>';bar.firstChild.onclick=()=>{const d=document.createElement('dialog');d.innerHTML='<h2>'+name+'</h2>'+body+'<button class="clear">Clear</button><button class="go">Apply</button>';document.body.append(d);d.showModal();if(d.setup)d.setup();d.querySelector('.clear').onclick=()=>d.querySelectorAll('input:checked').forEach((e)=>{e.checked=false;});d.querySelector('.go').onclick=()=>{apply(d);if(document.querySelector('.cal'))bar.firstChild.textContent='Open: '+(day||'any day');d.close();d.remove();};d.oncancel=()=>d.remove();open(d);};};let open=()=>{};
if(way==='dialog')dialog('Filters',boxes(),()=>by(ticked()));
if(way==='field')dialog('Filters',boxes()+'<input type="text" aria-label="Your name">',()=>by(ticked()));
if(way==='once'){bar.innerHTML=boxes();bar.onchange=()=>by(ticked());}
if(way==='fetch'){bar.innerHTML=boxes();bar.onchange=async()=>{list.innerHTML='';const r=await fetch('/rows?'+C+'='+ticked().join());found=await r.json();shown=3;draw();};}
if(way==='other'){bar.innerHTML=boxes();bar.onchange=async()=>{found=[];draw();try{found=await(await fetch('https://api.other.test/rows')).json();draw();}catch{}};}
if(way==='select'){bar.innerHTML='<label>Type <select name="type"><option value="">All</option>'+T.map((t)=>'<option>'+t+'</option>').join('')+'</select></label>';bar.onchange=(e)=>by(e.target.value?[e.target.value]:[]);}
if(way==='row'){bar.innerHTML='<div class="filters">'+['all',...T].map((t,i)=>'<button aria-pressed="'+!i+'">'+t+'</button>').join('')+'</div>';bar.onclick=(e)=>{if(e.target.tagName!=='BUTTON')return;bar.querySelectorAll('button').forEach((b)=>b.setAttribute('aria-pressed',b===e.target));by(e.target.textContent==='all'?[]:[e.target.textContent]);};}
if(way==='address'){bar.innerHTML='<ul>'+T.map((t)=>'<li><a href="?type='+t+'">'+t+'</a></li>').join('')+'</ul>';const t=new URLSearchParams(location.search).get('type');if(t)by([t]);}
if(way==='days'||way==='days-short'){let m=new Date(2026,11,20);m=new Date(m.getFullYear(),m.getMonth(),1);dialog('Choose a day','<div class="cal"></div>',()=>by(day?[day]:[]));open=(d)=>{const show=()=>{const n=new Date(m.getFullYear(),m.getMonth()+1,0).getDate();const name=m.toLocaleString('en',{month:'long',year:'numeric'});const k=(i)=>m.getFullYear()+'-'+String(m.getMonth()+1).padStart(2,'0')+'-'+String(i).padStart(2,'0');const t=new Date(2026,11,20);const today=t.getFullYear()+'-'+String(t.getMonth()+1).padStart(2,'0')+'-'+String(t.getDate()).padStart(2,'0');
d.querySelector('.cal').innerHTML='<button class="back" aria-label="Earlier">‹</button><b>'+name+'</b>'+(way==='days'?'<button class="next" aria-label="Later">›</button>':'')+'<table aria-label="'+name+'"><tr>'+Array.from({length:n},(_,i)=>'<td><button data-k="'+k(i+1)+'" aria-label="'+(i+1)+' '+name+'" aria-pressed="'+(day===k(i+1))+'"'+(k(i+1)<today||(way==='days-short'&&i+1<n)?' disabled':'')+'>'+(i+1)+'</button></td>'+(i%7===6?'</tr><tr>':'')).join('')+'</tr></table>';
d.querySelector('.back').onclick=()=>{m=new Date(m.getFullYear(),m.getMonth()-1,1);show();};if(d.querySelector('.next'))d.querySelector('.next').onclick=()=>{m=new Date(m.getFullYear(),m.getMonth()+1,1);show();};d.querySelectorAll('td button').forEach((b)=>{b.onclick=()=>{day=day===b.dataset.k?'':b.dataset.k;show();};});};show();};}
if(way==='tabs'){bar.innerHTML='<div role="tablist"><button role="tab" aria-controls="t0">Articles</button><button role="tab" aria-controls="t1">Walks</button></div><div id="t0"><a href="/a">An article</a></div><div id="t1" hidden>'+(C==='Type'?'<a href="/w">A walk</a>':'We found no match.')+'</div>';bar.querySelectorAll('[role=tab]').forEach((b,i)=>{b.onclick=()=>{$('#t0').hidden=i===1;$('#t1').hidden=i===0;};});}
draw();</script>`;
const sent = []; const server = createServer((q, a) => { const u = new URL(q.url, 'http://x'); if (q.method !== 'GET') sent.push(`${q.method} ${q.url}`); if (u.pathname === '/rows') { const [[c, v]] = [...u.searchParams]; setTimeout(() => { a.setHeader('content-type', 'application/json'); a.end(JSON.stringify(ROWS.filter((r) => !v || r[c] === v))); }, 700); return; } const [, way, column] = u.pathname.split('/'); a.setHeader('content-type', 'text/html'); a.end(html(way, column)); });
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const base = `http://127.0.0.1:${server.address().port}`;
const load = async (path) => { const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); await p.goto(base + path); return p; };
const tried = async (way, column, options) => { const p = await load(`/${way}/${column}`); const record = await useActions(p, { width: 1440, limitMs: 20000 }); const where = await worthALoad(p, record); await p.context().close(); return tryChoices(() => load(`/${way}/${column}`), where, { go: (page, to) => page.goto(to), ...options }); };
const says = (r) => r.groups.map((g) => [g.left, g.tried, g.choices, g.found || g.why || '']); const only = process.argv[2]; const cases = [];
const test = (what, fn) => cases.push([what, fn]);
for (const way of ['dialog', 'once', 'fetch', 'select', 'row', 'address']) {
  test(`${way}: a working filter ends with its first choice`, async () => { const r = await tried(way, 'Type'); assert.deepEqual(says(r), [['some', 1, 3, 'house']]); assert.equal(judgeChoices(r).problems.length + judgeChoices(r).notes.length, 0); });
  test(`${way}: a filter whose column the data lacks finds nothing in any of its three`, async () => { const r = await tried(way, 'Kind'); assert.deepEqual(says(r), [['none', 3, 3, '']]); assert.equal(judgeChoices(r).problems.length, 1); assert.match(r.groups[0].says, /found no match/); });
}
test('days: the one day with a result lies in the next month, and is found', async () => { const r = await tried('days', 'Day'); assert.equal(r.groups[0].left, 'some'); assert.match(r.groups[0].found, /^15 /); });
test('days: none in what is left of this month nor in the next', async () => { const r = await tried('days', 'Date'); assert.equal(r.groups[0].left, 'none'); assert.equal(r.groups[0].tried, 28); });
test('days: a calendar with one day and no other month says nothing about the others', async () => { const r = await tried('days-short', 'Date'); assert.deepEqual(says(r), [['open', 1, 1, 'only 1 days could be chosen']]); assert.equal(judgeChoices(r).problems.length, 0); });
test('a page without choices gets no load of its own', async () => { const r = await tried('none', 'Type'); assert.deepEqual([r.groups, r.tabs, r.ms], [[], [], 0]); });
test('a button nobody had time for is looked into, though it does not say that it opens something; one of many alike is not', async () => {
  const p = await load('/dialog/Kind'); await p.evaluate(() => { document.querySelector('#bar button').removeAttribute('aria-haspopup'); document.querySelector('#s').insertAdjacentHTML('beforeend', '<button class="place">Details</button>'.repeat(9)); });
  const late = (text) => ({ text, kind: 'button', unused: 'no time left' }); assert.deepEqual((await worthALoad(p, { controls: [late('Filters'), late('Details')] })).openers, ['Filters']); await p.context().close();
});
test('a panel with a field to write in is left alone, and said', async () => { const r = await tried('field', 'Kind'); assert.deepEqual(says(r), [['open', 0, 3, 'it has a field to write in']]); });
test('a filter that asks another host is not judged, and that host hears nothing', async () => { const r = await tried('other', 'Type'); assert.deepEqual(says(r), [['open', 1, 3, 'it asks api.other.test, which is not asked here']]); });
test('with its limit reached it is no fault', async () => { const r = await tried('once', 'Kind', { max: 2 }); assert.deepEqual(says(r), [['open', 2, 3, 'only 2 choices of a page are tried']]); assert.equal(judgeChoices(r).problems.length, 0); });
test('a tab with nothing beside one with something: a note', async () => { const r = await tried('tabs', 'Kind'); assert.deepEqual(r.tabs.map((t) => t.tab), ['Walks']); assert.equal(judgeChoices(r).notes[0].what, 'is empty'); assert.equal((await tried('tabs', 'Type')).tabs.length, 0); });
const run = cases.filter(([what]) => !only || what.includes(only)); const times = []; await Promise.all([0, 1].map(async () => { while (run.length) { const [what, fn] = run.shift(); const t = Date.now(); await check(what, fn); times.push(`${((Date.now() - t) / 1000).toFixed(1)} s ${what.slice(0, 40)}`); } }));
await check('nothing was sent', () => assert.deepEqual(sent, [])); await browser.close(); server.close(); if (only) console.log(times.join('\n')); process.exit(failed ? 1 : 0);
