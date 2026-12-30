#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/actions-time.test.mjs — what a side had no time for is no answer: a picture that comes late on the live page, a long slider of ours.
 *   node test/actions-time.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import * as front from '../../../stardust/scripts/browser.mjs';
import { UNUSED, compareActions, sayAction, tellNotes } from '../actions-compare.mjs';
import { actionsText, joinMissing, lateOf, missingOf, unusedOf, useActions, waysTo } from '../actions-use.mjs';
import { TIME_UP, lostAgain, lostUse, nothingLeft, readInTime, roundsUsed, timesUp, widthResult, withActions } from '../check-once.mjs';

const { newContext, openBrowser } = front;
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1500)}`); } };
const time = { control: ['slider at 800'], what: 'cannot be used', detail: 'no time left for 2 of its 9 dots', time: true }; const fault = { control: ['Menu'], what: 'does nothing', detail: '' };
const width = (...problems) => widthResult({ pass: true, pct: 0.1 }, { overflow: 0, missing: [], actions: { key: 'k', problems, notes: [] } });
await check('nothing but time: no pass, no failed round, named; beside a fault it is said and the fault counts', () => {
  const r = width(time); assert.deepEqual([r.pass, r.owed, r.timeUp, r.reasons], [false, true, 1, [`${TIME_UP} action "slider at 800" cannot be used: no time left for 2 of its 9 dots`]]); assert.equal(roundsUsed({ fails: 1 }, r), 1);
  const two = width(fault, time); assert.deepEqual([two.pass, two.owed, two.reasons.length], [false, undefined, 2]); assert.match(two.reasons[0], /^action "Menu" does nothing/); assert.equal(roundsUsed(null, two), 1); assert.equal(width().pass, true);
  assert.equal(withActions(r, { key: 'k', problems: [], notes: [] }).pass, true); assert.equal(withActions(r, { key: 'k', problems: [], notes: [] }).timeUp, undefined);
});
await check('twice in a row, with nothing changed, is counted; after a change it starts again', () => {
  const page = (...w) => ({ widths: Object.fromEntries(w.map((x, i) => [i, x])) }); const pass = { pass: true }; const once = width(time); const twice = timesUp(once, width(time), true); assert.equal(twice.timeUp, 2); assert.equal(timesUp(once, width(time), false).timeUp, 1); assert.equal(timesUp(once, pass, true), pass);
  assert.equal(nothingLeft([{ slug: 'a', ...page(pass, twice) }]), null, 'no round was used');
  const open = { ...time, what: 'has to be used on the live page once more' }; assert.equal(timesUp(width(open), width(open), true).timeUp, 0, 'as long as the live page was not used once more it does not count');
});

let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch (e) { console.log(`skip  actions-time (no browser: ${e.message.split('\n')[0]})`); process.exit(failed ? 1 : 0); }
const N = 12; const ALL = Array.from({ length: N }, (_, i) => `Story number ${i + 1}`); const PICTURE = '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="200"><rect width="300" height="200" fill="#36c"/></svg>';
const html = (body, code) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/24px Arial}main{padding:20px;height:1600px}#stage{width:300px;height:200px}button{font:14px Arial;width:26px;height:26px;padding:0}.arrow{width:90px}</style><main><h1>Stories</h1>${body}</main><script>${code}</script></html>`;
const arrow = (code) => html('<div id="stage"><img src="/one.svg" width="300" height="200" alt="The harbour"></div><button class="arrow">Previous</button>', `const S=document.querySelector('#stage');document.querySelector('button').onclick=()=>{${code}};`);
const next = (wait) => `S.innerHTML='';const i=new Image(300,200);i.alt='The island';i.onload=()=>S.append(i);i.src='/two.svg?${wait}'`;
/** Dots, the first is the current one; `dead` = its last dot does nothing. Every title stands in a list below as well. */
const dots = (dead) => html(`<h2></h2><div>${ALL.map((_, i) => `<button aria-label="Slide ${i + 1} of ${N}"></button>`).join('')}</div><ul>${ALL.map((t) => `<li>${t}</li>`).join('')}</ul>`, `const H=document.querySelector('h2');const T=${JSON.stringify(ALL)};H.textContent=T[0];document.querySelectorAll('button').forEach((b,n)=>{b.onclick=()=>{if(${dead ? `n!==${N - 1}` : 'true'})H.textContent=T[n];};});`);
const use = async (page, options = {}) => {
  const c = await newContext(browser, { viewport: { width: options.width || 360, height: 700 } }); const p = await c.newPage();
  await p.route('**/*', async (r) => { const u = new URL(r.request().url()); if (/\.m?js$|\.json$/.test(u.pathname)) { await new Promise((ok) => { setTimeout(ok, Number(u.search.slice(1)) || 0); }); await r.fulfill(u.pathname.endsWith('.json') ? { contentType: 'application/json', body: '[]' } : { contentType: 'text/javascript', body: `export default ${JSON.stringify(['Belgium', 'Denmark', 'Norway'])};` }).catch(() => {}); return; } if (!u.pathname.endsWith('.svg')) { await r.fulfill({ contentType: 'text/html', body: page }); return; } await new Promise((ok) => { setTimeout(ok, Number(u.search.slice(1)) || 0); }); await r.fulfill({ contentType: 'image/svg+xml', body: PICTURE }).catch(() => {}); });
  await p.goto('http://a.test/'); const r = await useActions(p, { width: 360, ...options }); await c.close(); return r;
};
const judge = (live, ours) => { const r = compareActions(live, ours, { place: (h) => h }); return { problems: r.problems.map(sayAction), time: r.problems.map((p) => !!p.time), notes: tellNotes(r.notes).join('\n') }; };

const dead = await use(arrow('')); const [late, never, empty] = await Promise.all([use(arrow(next(3000))), use(arrow(next(20000))), use(arrow("S.innerHTML=''"))]);
await check('the next picture comes three seconds later on the live page: it is waited for, and a dead arrow of ours fails', () => { const { did } = late.controls[0]; assert.equal(did.settled, undefined); assert.ok(did.appeared.length > 0, JSON.stringify(did)); assert.match(judge(late, dead).problems.join(), /"Previous" does nothing/); });
await check('it had not come when the wait ended: open until the live page was used once more, and open and named after that; never "it leaves an empty place"', () => {
  const { did } = never.controls[0]; assert.ok(did.gone.length > 0 && !did.settled, JSON.stringify(did)); const r = judge(never, dead); assert.match(r.problems.join(), /^action "Previous" has to be used on the live page once more: [^\n]*ours does nothing$/); assert.deepEqual(r.time, [true]); assert.doesNotMatch(r.notes, /bring none/);
  assert.match(judge({ ...never, again: true }, dead).problems.join(), /^action "Previous" not judged: [^\n]*in two looks/); assert.deepEqual(judge(never, late).problems, [], 'ours does something there');
});
await check('nothing is asked for and nothing comes: the place is empty on the live page, a note', () => { assert.equal(empty.controls[0].did.settled, true); const r = judge(empty, dead); assert.deepEqual(r.problems, []); assert.match(r.notes, /1 arrow\(s\) take a picture away on the live page and bring none/); });

/** Buttons that load what they show only when they are pressed, each after so many ms: a script, as a list of countries often is, or data. `null` = it asks for something and shows nothing. */
const wants = (...ways) => html(ways.map(([name], i) => `<p><button class="arrow">${name}</button></p><ul id="l${i}" hidden></ul>`).join(''), `document.querySelectorAll('button').forEach((b,i)=>{const [name,ms,shows]=${JSON.stringify(ways)}[i];const L=document.querySelector('#l'+i);b.onclick=async()=>{if(!L.hidden){L.hidden=true;return}
  if(shows===undefined)return;const l=shows?(await import('/list'+i+'.js?'+ms)).default:(await (await fetch('/ask'+i+'.json?'+ms)).json());if(shows){L.innerHTML=l.map((t)=>'<li>'+t+' '+i+'</li>').join('');L.hidden=false}}});`);
const [lists, none, forever] = await Promise.all([use(wants(['US', 3000, true], ['UK', 200, true], ['FR', 3500, true], ['DE', 3000, true]), { limitMs: 16000 }), use(wants(['Dead', 0], ['Asks', 3000, null])), use(wants(['Never', 60000, true], ['UK', 200, true]))]);
const shows = (r) => r.controls.map((c) => c.did?.appeared.map((x) => x.t.split(' ')[0]).join() || c.unused || 'nothing'); const COUNTRIES = 'Belgium,Denmark,Norway';
await check('what a press loads only then is waited for, a script too, and takes no time from the other actions', () => { assert.deepEqual(shows(lists), Array(4).fill(COUNTRIES), JSON.stringify(shows(lists))); assert.equal(lists.late, 0); assert.equal(lists.controls[0].did.by, 'press, late'); assert.equal(lists.controls[0].closed, true); });
await check('one that does nothing is still said to do nothing, also where it asks for something; what never comes is waited for no longer than five seconds', () => { assert.ok(none.controls.every((c) => c.did.none), JSON.stringify(shows(none))); assert.deepEqual(shows(forever), ['nothing', COUNTRIES]); assert.ok(forever.ms < 25000, String(forever.ms)); });

const card = html('<button class="arrow">Harbour</button><button class="arrow">Island</button><p id="c"></p>', "const [h,i]=document.querySelectorAll('button');h.onclick=()=>{document.querySelector('#c').textContent='Boats leave at noon'};i.onclick=()=>{document.querySelector('#c').textContent='Goats';if(!window.x){window.x=1;setTimeout(()=>{const b=document.createElement('button');b.textContent='×';b.onclick=()=>{document.querySelector('#c').textContent=''};document.querySelector('main').append(b)},100)}}");
await check('a control that comes only after a press says which one, and another load presses that one first to reach it', async () => {
  const r = await use(card); const x = r.controls.find((c) => c.text === '×'); assert.equal(x?.late, true, JSON.stringify(r.controls.map((c) => c.text))); assert.equal(x.came, 'Island'); assert.ok(x.did); assert.match(actionsText(r), /\*\*×\*\* .*not there at first: it came after "Island" was pressed/);
  delete x.did; x.unused = UNUSED.time; const next = await use(card, { missing: waysTo(r.controls) }); assert.deepEqual(joinMissing(r, next), { joined: 1, why: null }); assert.deepEqual(missingOf(r.controls), []); assert.ok(x.did.gone.length > 0); assert.equal(x.came, 'Island');
});

/** Two logos: a panel slides in behind each, by a script, for so many ms; until then its box is out of its frame. */
const slides = (ms) => html(`<p>${['Harbour', 'Island'].map((t) => `<button class="arrow">${t}</button>`).join('')}</p><div style="position:relative;overflow:hidden;width:300px;height:120px">${[1, 2].map((n) => `<div class="card" style="position:absolute;inset:0;transform:translateX(${(n - 1) * 100}%)"><p>Story of card ${n}</p></div>`).join('')}</div>`,
  `const C=[...document.querySelectorAll('.card')];let at=0;document.querySelectorAll('button').forEach((b,n)=>{b.onclick=()=>{const from=at;at=n;const t=performance.now();const step=()=>{const k=Math.min(1,(performance.now()-t)/${ms});C.forEach((c,i)=>{c.style.transform='translateX('+100*(i-(from+(n-from)*k*k*k))+'%)'});if(k<1)requestAnimationFrame(step)};step()}});`);
/** Buttons with a message below them that stands for so many ms (0 = it stays) and pushes the rest of the page down. */
const says = (...ways) => html(ways.map((_, i) => `<p><button class="arrow">Copy ${i}</button></p><p id="m${i}" hidden>Address ${i} is copied</p>`).join(''), `document.querySelectorAll('button').forEach((b,i)=>{const M=document.querySelector('#m'+i);let t;b.onclick=()=>{M.hidden=false;clearTimeout(t);const ms=${JSON.stringify(ways)}[i];if(ms)t=setTimeout(()=>{M.hidden=true},ms)}});`);
const [slid, quick, said, stay] = await Promise.all([use(slides(2600)), use(slides(200)), use(says(3200, 3200, 3200), { limitMs: 24000 }), use(says(0, 0, 0, 0))]);
await check('a panel that is still sliding in is looked at once it stands: its words are there, as with a quick one', () => { const words = (r) => r.controls.map((c) => c.did?.appeared.map((x) => x.t).join()); assert.equal(words(slid).at(-1), 'Story of card 2', JSON.stringify(words(slid))); assert.deepEqual(words(slid), words(quick)); assert.deepEqual(judge(slid, quick).problems, []); assert.deepEqual(judge(quick, slid).problems, []); });
await check('a message that goes by itself is gone before the next control is used, and takes no time from it; one that stays is waited for twice, not more', () => {
  assert.deepEqual(said.controls.map((c) => c.did.appeared.map((x) => x.t).join()), [0, 1, 2].map((i) => `Address ${i} is copied`)); assert.ok(said.controls.every((c) => c.went || c.closed), JSON.stringify(said.controls.map((c) => [c.went, c.closed]))); assert.equal(said.late, 0);
  const [y0, y1, y2] = said.controls.map((c) => c.y); said.controls.forEach((c, i) => assert.ok(c.did.box.y - [y0, y1, y2][i] < 40, 'nothing above it was still open')); assert.deepEqual(judge(said, said).problems, []); assert.deepEqual(judge({ ...said, controls: said.controls.map((c) => ({ ...c, closed: true, went: undefined })) }, said).problems, [], 'gone by itself is gone');
  assert.ok(stay.controls.every((c) => c.closed === false && !c.went)); assert.equal(stay.late, 0); assert.ok(stay.ms < 32000, String(stay.ms));
});
/** The same buttons, each closes its line when it is pressed again. */
const toggles = html('<p><button class="arrow" aria-expanded="false">Hours</button></p><p id="m" hidden>Open from nine to five</p>', `const M=document.querySelector('#m');document.querySelector('button').onclick=()=>{M.hidden=!M.hidden}`);
const goesAlone = html('<p><button class="arrow" aria-expanded="false">Hours</button></p><p id="m" hidden>Open from nine to five</p>', `const M=document.querySelector('#m');document.querySelector('button').onclick=()=>{if(M.hidden)setTimeout(()=>{M.hidden=true},4600);M.hidden=false}`);
const [shut, alone] = await Promise.all([use(toggles), use(goesAlone)]);
await check('the live page closes it when it is pressed again and ours only goes by itself: it does not close. Where the live record cannot say which it was, a note, never silence', () => {
  const [l] = shut.controls; const [b] = alone.controls; assert.deepEqual([l.closed, l.shut, l.atOnce], [true, 'press', true], JSON.stringify(l)); assert.deepEqual([b.closed, b.went, b.atOnce], [false, true, undefined], JSON.stringify({ ...b, did: 0 }));
  assert.match(judge(shut, alone).problems.join(), /"Hours" does not close/); const open = { ...shut, controls: [{ ...l, atOnce: undefined }] }; const r = judge(open, alone); assert.deepEqual(r.problems, []); assert.match(r.notes, /^1 action\(s\) NOT CHECKED: what they show goes by itself here[^\n]*"Hours"$/);
  assert.deepEqual(judge(alone, alone), { problems: [], time: [], notes: judge(alone, alone).notes }); assert.doesNotMatch(judge(alone, alone).notes, /goes by itself/); assert.ok(said.controls.every((c) => !c.atOnce), 'a message that goes by itself is never one that was closed');
});

/** A demo that plays by itself, an animation without a timer: a new word every 1.6 s and a box that slides in with it. Beside it buttons that open a line of their own, and one that does nothing. */
const demo = html(`<div style="overflow:hidden;width:300px;height:60px"><p id="d" style="animation:in 1.6s infinite">Step 0</p></div><style>@keyframes in{0%{transform:translateX(200px)}60%,100%{transform:none}}</style>${['One', 'Two', 'Dead'].map((t, i) => `<p><button class="arrow">${t}</button></p><p id="o${i}" hidden>Opened by ${t}</p>`).join('')}`, `const D=document.querySelector('#d');let n=0;D.addEventListener('animationiteration',()=>{n+=1;D.textContent='Step '+n});document.querySelectorAll('button').forEach((b,i)=>{b.onclick=()=>{if(i<2){const o=document.querySelector('#o'+i);o.hidden=!o.hidden}}});`);
const played = await use(demo); console.log(`  beside a demo: ${played.ms} ms, ${JSON.stringify(played.controls.map((c) => [c.text, c.did?.none, c.did?.appeared.map((x) => x.t)]))}`);
// the look at what plays by itself (`studied`) is taken for the page, once here and three times at most, and no press waits for it: it is counted apart, with an upper end of its own
await check('beside something that plays without end no press waits for it', () => { const once = played.studied || 0; assert.ok(once <= 20000, String(once)); assert.ok(played.ms - once < 16000, `${played.ms} - ${once}`); assert.deepEqual(played.controls.slice(0, 2).map((c) => c.did.appeared.some((x) => x.t.startsWith('Opened by'))), [true, true]); });

const live = await use(dots(false)); const [good, bad, slow] = await Promise.all([use(dots(false), { limitMs: 2500, extraMs: 60000 }), use(dots(true), { limitMs: 2500, extraMs: 60000 }), use(dots(false), { limitMs: 2500, extraMs: 4500 })]);
await check('the live page\'s first dot was the current one: pressed again after another one it shows its story', () => { assert.equal(live.late, 0); assert.ok(live.controls.every((c) => c.did && !c.did.none), JSON.stringify(live.controls.map((c) => c.did))); });
await check('dots the time did not suffice for are used after all: a good copy passes', () => { assert.equal(good.late, 0); assert.deepEqual(judge(live, good).problems, []); });
await check('the last dot is dead, though every word is in the page: found', () => { assert.equal(bad.controls.at(-1).did.sure, true); const r = judge(live, bad); assert.deepEqual(r.problems, [`action "slider at ${live.controls[0].y}" does nothing: 1 of its ${N} dots`]); assert.deepEqual(r.time, [false]); });
await check('the time was not enough twice: only that is said', () => { assert.ok(unusedOf(slow.controls, UNUSED.time) > 0); const r = judge(live, slow); assert.equal(r.problems.length, 1); assert.match(r.problems[0], /no time left for \d+ of its 12 dots/); assert.deepEqual(r.time, [true]); });
/** Four logos, each brings its story, the first stands there already. `dead` = the logo that does nothing; `nudge` = a press on the current one moves something, as on a live page that starts its picture again. */
const logos = (dead, nudge) => html(`<div>${['North', 'East', 'South', 'West'].map((n) => `<button class="arrow" aria-label="${n} logo">${n[0]}</button>`).join('')}</div><h2></h2><p id="t"></p><p id="m" style="position:relative">A map</p>`, `const T=['The harbour in the north','A market in the east','Boats of the south','Walks in the west'];const q=(s)=>document.querySelector(s);let at=0;const set=(n)=>{at=n;q('h2').textContent=T[n];q('#t').textContent='More about '+T[n].toLowerCase()};set(0);document.querySelectorAll('button').forEach((b,n)=>{b.onclick=()=>{if(n===${dead})return;if(n===at){${nudge ? "q('#m').style.left=(q('#m').style.left?'':'150px')" : ''};return}set(n)}})`);
const [moves, calm, deadOne, deadOther] = await Promise.all([use(logos(-1, true)), use(logos(-1)), use(logos(0)), use(logos(2))]);
await check('the first logo is the current one: on the live page its press moves something, ours does nothing then and brings its story after another one: no fault', () => {
  const [a, b] = [moves, calm].map((r) => r.controls[0].did); assert.ok(a.dx && !a.appeared.length && !a.second, JSON.stringify(a)); assert.equal(b.second, true); assert.ok(b.appeared.length); assert.deepEqual(judge(moves, calm).problems, []); assert.deepEqual(judge(calm, calm).problems, []); assert.deepEqual(judge(calm, moves).problems, []);
});
await check('a logo that is dead is found, the first one too', () => {
  assert.equal(deadOne.controls[0].did.sure, true); for (const l of [moves, calm]) assert.match(judge(l, deadOne).problems.join('\n'), /^action "(N|North logo)" does nothing[^\n]*$/); assert.match(judge(calm, deadOther).problems.join('\n'), /^action "(S|South logo)" does nothing[^\n]*$/);
});
await check('a logo that could not be pressed again after another one, for want of time: not judged, neither a fault nor a pass, and the next check uses the page once more', () => {
  const short = structuredClone(calm); short.controls[0].did = { ...deadOne.controls[0].did, sure: undefined, untold: true }; const { problems: p, time } = judge(calm, short);
  assert.equal(p.length, 1, p.join('\n')); assert.match(p[0], /not judged/); assert.deepEqual(time, [true]); assert.deepEqual([lateOf(short.controls), lateOf(calm.controls)], [1, 0]); assert.equal(calm.late, 0);
});
/** A menu whose entries are a link and a text below it, the text leads there by its own code; that of the entry `wrong` leads elsewhere. A search button after it. */
const PARTS = ['North', 'East', 'South', 'West', 'Coast', 'Hills', 'Lakes', 'Woods', 'Towns', 'Parks', 'Farms', 'Caves', 'Ports', 'Roads'];
const entries = (wrong) => html(`<button class="arrow" id="m">Guides</button><button class="arrow" id="s">Find</button><ul id="p" hidden>${PARTS.map((n, i) => `<li style="width:300px"><a href="/${n}">${n}</a><p style="margin:0;cursor:pointer" data-to="/${i === wrong ? 'other' : n}">What to see in the ${n}</p></li>`).join('')}</ul><div id="q" hidden><input aria-label="Words"><p>Type what you look for</p></div>`,
  "const q=(s)=>document.querySelector(s);q('#m').onclick=()=>{q('#p').hidden=!q('#p').hidden};q('#s').onclick=()=>{q('#q').hidden=!q('#q').hidden};document.querySelectorAll('li p').forEach((l)=>{l.onclick=()=>{location.href=l.dataset.to}});");
const [menu, wrong] = [await use(entries(-1), { width: 1440 }), await use(entries(4), { width: 1440 })]; const [hurried] = [await use(entries(-1), { width: 1440, limitMs: 5500 })];
await check('texts that only lead where their entry leads come after every button: short of time a button is used, and with time each of them is, one that leads elsewhere is seen', () => {
  const inside = (r) => r.controls.find((c) => c.text === 'Guides').inside; const to = (r) => inside(r).map((c) => (c.did ? c.did.goes?.replace('http://a.test/', '') : c.unused)); const find = (r) => r.controls.find((c) => c.text === 'Find').did;
  assert.deepEqual(to(menu), PARTS); assert.deepEqual(to(wrong), PARTS.map((n, i) => (i === 4 ? 'other' : n))); assert.ok(judge(menu, wrong).problems.length); assert.deepEqual(judge(menu, menu).problems, []);
  assert.ok(find(hurried)?.appeared.length, JSON.stringify(hurried.controls.map((c) => c.unused))); assert.ok(to(hurried).includes(UNUSED.time) && !to(hurried).includes('later'), to(hurried).join()); assert.ok(hurried.late > 0);
});
/** A menu of two groups, one shown at a time, whose entries lead away by their own code; with `shuts` it closes when one of them is chosen, and stands at the same group when it is opened again. The entry `dead` closes it and leads nowhere; `again` = what else happens each time it is opened (n = the how manieth time). */
const grouped = (shuts, dead = '', again = '') => html(`<button class="arrow" id="m">Guides</button><div id="p" hidden>${['First', 'Second'].map((g, k) => `<button class="arrow" data-g="${k}">${g}</button>`).join('')}${[0, 1].map((k) => `<ul hidden>${PARTS.slice(k * 7, k * 7 + 7).map((n) => `<li style="width:300px;cursor:pointer" data-to="/${n}">What to see in the ${n}</li>`).join('')}</ul>`).join('')}</div>`,
  `const q=(s)=>document.querySelector(s);const l=document.querySelectorAll('ul');let n=0;q('#m').onclick=()=>{q('#p').hidden=!q('#p').hidden;if(!q('#p').hidden){n+=1;${again}}};document.querySelectorAll('[data-g]').forEach((b)=>{b.onclick=()=>l.forEach((u,k)=>{u.hidden=k!==Number(b.dataset.g)})});document.querySelectorAll('li').forEach((e)=>{e.onclick=()=>{if(e.dataset.to!=='/${dead}')location.href=e.dataset.to;if(${shuts})q('#p').hidden=true}});`);
const flat = (l) => l.flatMap((c) => [c, ...flat(c.inside || [])]); const [stays, shuts, deaf] = await Promise.all([use(grouped(false), { width: 1440 }), use(grouped(true), { width: 1440, limitMs: 30000 }), use(grouped(true, 'Towns'), { width: 1440 })]);
await check('a menu that closes when an entry is chosen is opened again at once: every entry is used, in about the time of one that stays open, and one that leads nowhere is seen', () => {
  const to = (r) => new Map(flat(r.controls).filter((c) => /^What to see/.test(c.text)).map((c) => [c.text.split(' ').pop(), c.did ? c.did.goes?.replace('http://a.test/', '') || 'nowhere' : c.unused]));
  const said = `${stays.ms} ms for ${stays.used} uses, ${shuts.ms} ms for ${shuts.used}`; assert.deepEqual([...to(shuts)].filter(([n, x]) => n !== x), [], said); assert.equal(to(shuts).size, PARTS.length); assert.equal(shuts.late, 0, said); assert.ok(shuts.ms < 2 * stays.ms, said); assert.equal(to(deaf).get('Towns'), 'nowhere');
});
// opened a second time it stays shut, or shows other words: that is what a visitor finds too, and opening it again must not hide it
const once = await Promise.all(["if(n>1)q('#p').hidden=true", "if(n>1)q('#p').innerHTML='<p>Nothing to see here</p><p>Come back later</p>'"].map((again) => use(grouped(true, '', again), { width: 1440 })));
await check('a menu that opens once only, or shows something else the second time: its other entries are out of reach, and that is a fault beside a live menu that opens every time', () => {
  for (const r of once) { const entry = flat(r.controls).filter((c) => /^What to see/.test(c.text)); assert.equal(entry.filter((c) => c.did).length, 1, JSON.stringify(entry.map((c) => c.unused || c.did.goes))); assert.ok(entry.filter((c) => !c.did).every((c) => c.unused === UNUSED.reach)); assert.ok(entry.length > 1); assert.ok(judge(shuts, r).problems.length, 'a fault'); }
});
// a film whose service never answers: its frame has no document and says nothing to whoever asks. The document of `late` comes after four seconds and sends a form
const sent = []; const server = createServer((q, r) => {
  if (q.url.startsWith('/never')) return; r.setHeader('content-type', 'text/html'); if (q.method !== 'GET') { sent.push(q.url); r.end(); return; } if (q.url === '/late') { setTimeout(() => r.end('<form method="post" action="/order"><input name="a"></form><script>document.forms[0].submit()</script>'), 4000); return; }
  r.end(html('<button class="arrow">Open</button><p id="t" hidden>What the film shows</p><button class="arrow">Wait</button><p id="w" hidden>A moment later</p>', `const q=(s)=>document.querySelector(s);const [a,b]=document.querySelectorAll('button');a.onclick=()=>{q('#t').hidden=false};b.onclick=()=>setTimeout(()=>{q('#w').hidden=false},1500);addEventListener('load',()=>{for(const s of ['/never','/late']){const f=document.createElement('iframe');f.src=s;document.body.append(f)}})`));
}); await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const film = `http://127.0.0.1:${server.address().port}/film`;
await check('a frame whose document never comes holds nothing up: the actions are used; one that comes late sends no form', async () => {
  const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); await p.goto(film, { waitUntil: 'domcontentloaded' }); await p.waitForTimeout(300); assert.equal(p.frames().length, 3); const from = Date.now(); const r = await useActions(p, { width: 1440 });
  assert.ok(Date.now() - from < 25000, String(Date.now() - from)); assert.deepEqual(r.controls.map((x) => x.did.appeared.map((a) => a.t).join()), ['What the film shows', 'A moment later']); await p.waitForTimeout(3000); assert.deepEqual(sent, []); await c.close();
});
const LOST = { error: 'its actions could not be used: page.route: Target page, context or browser has been closed', lost: lostUse('page.route: Target page, context or browser has been closed') };
await check('a page that is closed while its actions are used: once more in a browser of its own; the second time is said', async () => {
  const read = (use) => { let n = 0; const told = []; return readInTime(front, browser, film.replace('film', 'plain'), 1440, { inventory: '({ items: [], cuts: [] })', smoothing: () => 0 }, [], { told: (k, why) => told.push(why), use: (p) => { n += 1; return use(p, n); } }).then((r) => ({ used: r.used, n, told })); };
  const shut = async (p) => { await p.context().close(); return p.route('**/*', () => {}).then(() => ({ ok: true }), (e) => ({ error: e.message.split('\n')[0] })); };
  assert.deepEqual(await read((p, n) => (n === 1 ? shut(p) : { ok: true })), { used: { ok: true }, n: 2, told: ['its browser had stopped'] }); const twice = await read(shut); assert.equal(twice.n, 2); assert.ok(lostUse(twice.used.error), twice.used.error);
});
await check('actions that were lost twice: not judged, no failed round; with nothing changed the next check counts it; beside a fault the fault counts', () => {
  const row = (extra = {}) => widthResult({ pass: true, pct: 0.1 }, { overflow: 0, missing: [], actions: LOST, ...extra }); const r = lostAgain(null, row(), false); assert.equal(r.pass, false); assert.match(r.error, /^not judged: its actions were not done, its browser died, twice/); assert.ok(r.lost); assert.equal(roundsUsed({ fails: 1 }, r), 1);
  const again = lostAgain(r, row(), true); assert.equal(again.lost, undefined); assert.equal(roundsUsed(r, again), 1); assert.ok(lostAgain(r, row(), false).lost); const both = row({ missing: [{ text: 'a line that is not there' }] }); assert.equal(both.lost, undefined); assert.equal(both.pass, false);
  assert.ok(withActions({ ...row(), reasons: [] }, LOST).lost); assert.ok(lostUse('the page stopped answering')); assert.equal(lostUse('locator.click: something else'), null);
});
await check('a button that shows only at some heights is found also where frames come late: the page learns of a scroll with its next frame', async () => {
  const slow = html('<h2>Long</h2><div style="height:4000px"></div><button id="k" style="position:fixed;right:20px;bottom:20px;width:120px;visibility:hidden">On this page</button><ul id="u" style="position:fixed;right:20px;bottom:60px" hidden><li>First part</li></ul>', `const draw=requestAnimationFrame.bind(window);window.requestAnimationFrame=(f)=>setTimeout(()=>draw(f),300);
    addEventListener('scroll',()=>setTimeout(()=>{k.style.visibility=scrollY>500&&scrollY<1900?'visible':'hidden'},500));k.onclick=()=>{u.hidden=!u.hidden}`);
  const r = await use(slow); const c = r.controls.find((x) => x.text === 'On this page'); assert.ok(c, JSON.stringify(r.controls.map((x) => x.text))); assert.ok(c.did?.appeared.some((x) => x.t === 'First part'), JSON.stringify(c));
});
server.closeAllConnections(); server.close();
await browser.close(); console.log(failed ? `\nactions-time: ${failed} check(s) failed` : '\nactions-time: all checks passed'); process.exit(failed ? 1 : 0);
