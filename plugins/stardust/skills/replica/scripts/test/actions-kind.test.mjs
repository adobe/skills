#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * Lists, cards and pins that are made alike: the first, the second and the last are used at their place, the others after everything else and as long as there is time; those the time does not reach
 * are left to the ones that were used, where all of these did the same. Ours leaves the same ones. Real Chrome, no server.   node test/actions-kind.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { UNUSED, compareActions, nameOf, sayAction } from '../actions-compare.mjs';
import { didTheSame, kindsOf, recordActions, sortOfUse } from '../actions-use.mjs';

const card = (n, more = {}) => ({ id: n, kind: 'button', made: 'button(b,i) ', at: 'page', w: 200, text: `Place ${n}`, says: '', y: n * 40, ...more }); const cards = (n, more) => Array.from({ length: n }, (_, i) => card(i + 1, typeof more === 'function' ? more(i) : more));
assert.equal(kindsOf(cards(8))[0].length, 8); assert.deepEqual(kindsOf(cards(7)), [], 'seven are too few');
for (const [what, more] of [['made in another way', (i) => ({ made: `button(${'b'.repeat(1 + (i % 2))}) ` })], ['chooses among others', { made: undefined }], ['in the header', { at: 'header' }], ['a link', { href: 'http://a.test/x' }], ['switched off', { off: true }], ['a slider\'s arrow', { text: 'Next' }], ['of another company', { foreign: true }]]) assert.deepEqual(kindsOf(cards(9, more)), [], what);
assert.deepEqual(kindsOf(Array.from({ length: 31 }, (_, i) => card(i, { text: String(i + 1) }))), [], 'the days of a calendar have a rule of their own');
const did = (o) => ({ appeared: [], gone: [], media: [], ...o }); const t = { k: 'text', t: 'x' };
assert.deepEqual([{ did: did({ none: true }) }, { did: did({ appeared: [t] }), closed: true }, { did: did({ appeared: [t] }), closed: false }, { did: did({ gone: [t] }) }, { did: did({ appeared: [t], gone: [t] }), text: 'All', made: 'button ' }, { did: did({ appeared: [t], gone: [t] }), text: 'A card', made: 'button(b,i) ' }, { did: did({ unclear: [t], none: true }) }, {}].map(sortOfUse), ['nothing', 'shows', 'shows, stays', null, null, 'shows', null, null]);
const shows = (o) => ({ did: did({ appeared: [t] }), ...o }); const rest = { inside: [{ unused: UNUSED.time }] };
for (const [what, l, is] of [['three alike', [shows(), shows(), shows()], true], ['one stays open, of the others nobody knows', [shows({ closed: false }), shows(), shows()], true], ['one stays open, one closes', [shows({ closed: false }), shows({ closed: true }), shows()], false],
  ['the time ran out in the last one', [shows(), shows(), shows(), shows(rest)], true], ['the time ran out in the last one, and its words went away', [shows(), shows(), shows(), { did: did({ gone: [t] }), ...rest }], false], ['the time ran out in the last one, and it closes beside one that stays', [shows({ closed: false }), shows(), shows(), shows({ closed: true, ...rest })], false], ['the time ran out in the last one, for pins of the page\'s own map', [shows(), shows(), shows({ inside: [{ unused: UNUSED.time, ofPage: true }] })], true], ['two, and one in which the time ran out', [shows(), shows(), shows(rest)], false], ['one does nothing', [shows(), shows(), shows(), { did: did({ none: true }) }], false],
  ['one of which nobody can tell', [shows(), shows(), shows(), { did: did({ gone: [t] }) }], false], ['none can be told', [1, 2, 3].map(() => ({ did: did({ gone: [t] }) })), false]]) assert.equal(didTheSame(l), is, what);
console.log('✓ which controls are of a kind, and what three of them did');

const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch { console.log('skip  actions-kind (playwright not importable from the scripts dir)'); process.exit(0); }
const root = mkdtempSync(join(tmpdir(), 'actions-kind-')); let k = 0;
// of = so many cards; dead = these do nothing; without = these are not there; as: how the box around them is called
const site = ({ of = 24, dead = [], without = [], as = 'places' }) => `<main><h1>Places</h1><p>Words of the page</p><div class="${as}" id="l"></div><button id="z">About these places</button><p id="za" hidden>Told by the people who live there</p></main><script>
  for(let i=1;i<=${of};i+=1){if(${JSON.stringify(without)}.includes(i))continue;const d=document.createElement('div');d.innerHTML='<button class="c"><b>Place '+i+'</b> <i>open today</i></button><p hidden>What there is to eat at number '+i+'</p>';const p=d.lastChild;if(!${JSON.stringify(dead)}.includes(i))d.firstChild.onclick=()=>{p.hidden=!p.hidden};l.append(d)}
  z.onclick=()=>{za.hidden=!za.hidden}</script>`;
// a list beside a map: what is chosen, in the list or on the map, gets a card, and the map draws its pins anew: many more of them after the last place. deadPin = this pin does nothing
const map = ({ deadPin = 0 }) => `<main><h1>Places</h1><div id="map" style="position:relative;width:900px;height:300px;overflow:hidden"></div><p id="card" hidden></p><div id="l"></div></main><script>
  let step=0,many=12;const go=(i,n=12)=>{card.hidden=false;card.textContent='What there is to eat at number '+i;step+=1;many=n;draw()};
  const draw=()=>{map.replaceChildren(...Array.from({length:many},(_,i)=>{const b=document.createElement('button');b.setAttribute('aria-label','Pin '+(i+1));b.innerHTML='<svg width="20" height="20"><circle cx="10" cy="10" r="9"/></svg>';b.style='position:absolute;padding:0;border:0;width:24px;height:24px;top:'+(20+(i%4)*60)+'px;left:'+(20+i*28+(step%7)*4)+'px';if(i+1!==${deadPin})b.onclick=()=>go(i+1);return b}))};draw();
  for(let i=1;i<=12;i+=1){const b=document.createElement('button');b.className='c';b.innerHTML='<b>Place '+i+'</b> <i>open today</i>';b.onclick=()=>go(i,i===12?30:12);l.append(b)}</script>`;
const use = async (how, options = {}) => {
  const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage();
  await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/20px Arial}main{padding:200px 20px}.c{display:block;width:300px;height:40px}p{margin:0}[hidden]{display:none}</style>${how.map ? map(how) : site(how)}</html>` }));
  await p.goto('http://a.test/'); k += 1; const r = await recordActions(p, join(root, String(k)), { width: 1440, ...options }); await c.close(); return r;
};
const say = (l, b) => { const { problems, notes } = compareActions(l, b, { place: (h) => new URL(h, 'http://a.test/').pathname }); return { problems: problems.map(sayAction), alike: notes.filter((n) => n.detail.endsWith(UNUSED.kind)).length }; };
const why = (r) => { const m = {}; for (const c of r.controls) { const w = c.did ? 'used' : c.unused; (m[w] ||= []).push(Number(/Place (\d+)/.exec(nameOf(c))?.[1] || 0)); } return m; }; const short = { limitMs: 15000 };
try {
  const [all, live, tabs, odd, end] = await Promise.all([use({ of: 9 }), use({ of: 60 }, short), use({ of: 60, as: 'filters' }, short), use({ of: 60, dead: [2] }, short), use({ of: 60, dead: [60] }, short)]);
  assert.deepEqual([why(all), all.late], [{ used: [1, 2, 3, 4, 5, 6, 7, 8, 9, 0] }, 0], 'with time enough every one is used'); console.log('✓ with time enough all are used');
  const w = why(live); assert.ok([1, 2, 60, 0].every((n) => w.used.includes(n)), `the three, and what stands below them: ${w.used}`); assert.ok(w[UNUSED.kind].length > 20 && !w[UNUSED.time] && live.late === 0 && w.used.length + w[UNUSED.kind].length === 61, JSON.stringify(w)); assert.ok(live.controls.every((c) => c.made === undefined));
  console.log(`✓ the time was up: ${w.used.length} used, ${w[UNUSED.kind].length} left to them`);
  assert.ok(!why(tabs)[UNUSED.kind] && why(tabs)[UNUSED.time].length > 20 && !why(tabs).used.includes(60) && tabs.late > 20, 'filters are used one after the other, as ever'); for (const [r, which] of [[odd, 'second'], [end, 'last']]) assert.ok(!why(r)[UNUSED.kind] && why(r)[UNUSED.time].length > 20 && r.late > 20, `the ${which} one did something else: nobody speaks for the others`); console.log('✓ filters, and a list in which one does something else, are left to nobody');
  const how = { tries: live.controls.length, extraMs: 15000, live: live.controls, limitMs: 40000 }; const last = w[UNUSED.kind].at(-1);
  const [ours, dead, gone] = await Promise.all([use({ of: 60 }, how), use({ of: 60, dead: [2, last] }, how), use({ of: 60, without: [last] }, how)]);
  assert.deepEqual([why(ours)[UNUSED.kind], why(ours).used.length], [w[UNUSED.kind], w.used.length], 'the same ones on both sides'); assert.deepEqual(say(live, ours), { problems: [], alike: w[UNUSED.kind].length }); console.log('✓ ours leaves the same ones, and passes');
  const d = say(live, dead); assert.equal(d.problems.length, 1); assert.match(d.problems[0], /Place 2 .*does nothing/); assert.deepEqual(say(live, gone), { problems: [], alike: w[UNUSED.kind].length }); console.log('✓ one of the three that does nothing here is told; one that is not here is a note, as before');
  const m = await use({ map: true }, short); const inner = (cs) => cs.flatMap((c) => (c.inside || []).flatMap((x) => [x, ...inner([x])])); const pins = (r) => [...r.controls, ...inner(r.controls)].filter((c) => /^Pin /.test(nameOf(c)));
  assert.ok(m.controls.filter((c) => c.did).length >= 6 && inner(m.controls).filter((c) => /^Pin /.test(nameOf(c)) && c.did).length <= 4, JSON.stringify(m.controls.map((c) => [nameOf(c), c.unused || inner([c]).filter((x) => x.did).map(nameOf)]))); assert.equal(m.late, 0, 'no list and no map is left to nobody');
  console.log(`✓ pins drawn anew are those of the page, not what stands in a card: ${pins(m).filter((c) => c.did).length} used, ${pins(m).filter((c) => c.unused === UNUSED.kind).length} left to them`);
  const same = { tries: m.controls.length, extraMs: 10000, live: m.controls, limitMs: 20000 }; const [two, bad] = await Promise.all([use({ map: true }, same), use({ map: true, deadPin: Number(/\d+/.exec(nameOf(pins(m).find((c) => c.did)))[0]) }, same)]);
  assert.deepEqual(say(m, two).problems, []); assert.ok(say(m, bad).problems.some((x) => /Pin \d+.*does nothing/.test(x)), say(m, bad).problems.join('\n')); console.log('✓ ours passes with the same map, and a dead pin is told');
} catch (e) { console.log(`✗ ${e.stack.slice(0, 1800)}`); process.exitCode = 1; } finally { await browser.close(); rmSync(root, { recursive: true, force: true }); }
console.log(process.exitCode ? 'actions-kind: failed' : 'actions-kind: all checks passed');
