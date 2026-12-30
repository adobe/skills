#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop */
/**
 * pointer-focus.mjs: what the pointer and the focus change is read without either, once per frozen page, and leaves the page as it was: it hears nothing, no element
 * changes, and its actions are recorded the same with it and without. The page file says it, `page-file.mjs off` names what is different on ours.
 * Real Chrome, local servers. Run: node pointer-focus.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';
import { recordActions } from '../actions-use.mjs';
import { readStates, stateLines, statesOff } from '../pointer-focus.mjs';
import { applyFreeze, thaw } from '../stitch-shot.mjs';
import { openBrowser } from '../../../stardust/scripts/browser.mjs';

const CSS = `body{margin:0;font:16px/24px sans-serif}main{padding:20px}section{height:700px}a{color:#003366;transition:color .3s}a:hover{color:#cc0000}a:focus-visible{outline:3px solid #ffaa00}
button{cursor:pointer;background:#eeeeee;border:0}button:hover{background:#dddddd}button:focus{outline:none}li:hover>a{background:#ffff00}form{border:2px solid #cccccc;width:300px}form:focus-within{border-color:#ff0000}input{outline:none}
.card{width:200px;transition:box-shadow .5s}.card:hover{box-shadow:0 2px 4px #000000}.card:hover b{color:#00aa00}.play:hover i{animation:in .4s both}.play i{display:inline-block;opacity:0}@keyframes in{from{opacity:0}to{opacity:1}}
.turn{animation:turn 1s infinite alternate}@keyframes turn{from{opacity:1}to{opacity:.5}}.forced{transition:background-color 9s!important}.forced:hover{background:#112233}#menu{display:none}.inner span:hover{color:#00aa00}.inner:focus-visible{outline:3px solid transparent}`;
const SCRIPT = `<script>window.heard=[];for(const k of ['mouseover','mousemove','pointerover','focus','focusin','transitionrun','animationstart'])addEventListener(k,(e)=>{if(!e.animationName||e.animationName!=='turn')heard.push(k)},true);
new MutationObserver((l)=>heard.push(...l.map((x)=>'changed '+(x.attributeName||x.type)))).observe(document,{subtree:true,childList:true,attributes:true});
document.querySelector('#open').onclick=(e)=>{const m=document.querySelector('#menu');m.style.display=m.style.display==='block'?'none':'block'};</script>`;
const body = () => `<main><section><ul><li><a href="/x">In a list</a></li></ul><p><a href="/y" target="_blank">New tab</a></p><div class="card"><a href="/c">Read more</a><b>Bread</b></div><p><a class="play" href="/p">Arrow <i>x</i></a></p><p><a class="turn" href="/t">It turns</a></p><p><a class="forced" href="/f">Slow colour</a></p>
<button id="open">Menu</button><p id="menu">Opened by the menu</p><button disabled>Not now</button><form><input name="mail" placeholder="Your mail"></form><p tabindex="0" style="cursor:help">Help</p><p><a class="inner" href="/i"><b style="position:absolute;left:-900px">On</b><span>Icon</span></a></p></section></main>${SCRIPT}`;
const t = await siteFixture('pointer-focus', { slugs: ['start', 'news'], css: CSS, body, width: 1440 }); if (!t) process.exit(0);
const live = JSON.parse(t.get('stardust/state.json')).site.originUrl; const b = await openBrowser({ mode: 'plain' });
const open = async () => { const c = await b.newContext({ viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); await p.goto(`${live}/start`); return p; };
const of = (r, words) => { const x = r.each.find((e) => e[1] === words); assert.ok(x, `${words} was not read`); return { hover: r.hover[x[5]] ?? '', focus: r.focus[x[6]] ?? '', cursor: x[3], tab: x[4], how: x }; };

const p = await open(); await applyFreeze(p); const r = await readStates(p);
await t.check('a change is said from rest to its end, with its duration, also under the freeze: never a value on the way', () => {
  assert.equal(of(r, 'New tab').hover, 'color #003366 → #cc0000 in 0.3 s'); assert.equal(of(r, 'Slow colour').hover, 'color #003366 → #cc0000, background-color none → #112233 in 9 s'); assert.match(of(r, 'Arrow x').hover, /its i: plays opacity 0 → 1 in 0\.4 s/);
});
await t.check('what sits on an element around the control counts, and what changes around it: a list entry, a card, a form', () => {
  assert.match(of(r, 'On Icon').hover, /its span: color #003366 → #00aa00/, 'the pointer stands on the innermost element'); assert.equal(of(r, 'On Icon').how[6], -1, 'a ring without a colour');
  assert.match(of(r, 'In a list').hover, /background-color none → #ffff00/); assert.match(of(r, 'Read more').hover, /the box around it: box-shadow none → #000000 0 2 4 0 in 0\.5 s; its b: color #000000 → #00aa00$/); assert.match(of(r, 'Your mail').focus, /the box around it: border-color #cccccc → #ff0000/);
});
await t.check(':focus-visible counts as the focus; a control without any sign of it is said; one that cannot have it is left out', () => {
  assert.equal(of(r, 'New tab').focus, 'outline 3px solid #ffaa00, 1px off'); assert.equal(of(r, 'Menu').how[6], -1); assert.equal(of(r, 'Not now').how[6], -2); assert.equal(of(r, 'Help').focus, 'outline the browser\'s own ring');
  const l = stateLines(r).join('\n'); assert.match(l, /2 controls \(button "Menu", a "On Icon"\): nothing is seen/); assert.match(l, /not the usual one:\n- 1 control \(p "Help"\): help/); assert.match(l, /open a new tab: 1 \(a "New tab"\)/);
});
await t.check('what changes by itself is no change of the pointer; the page heard nothing, nothing in it changed', async () => {
  const q = await open(); const x = await readStates(q); assert.ok(!/opacity/.test(of(x, 'It turns').hover), of(x, 'It turns').hover); assert.deepEqual(await q.evaluate(() => [window.heard, document.adoptedStyleSheets.length, getComputedStyle(document.querySelector('li a')).backgroundColor]), [[], 0, 'rgba(0, 0, 0, 0)']); await q.context().close();
});
await t.check('no time: what was not read is counted, never taken for "nothing changes"', async () => { const q = await open(); const x = await readStates(q, { limitMs: 0 }); assert.equal(x.read, x.each.length); assert.ok(x.seen > x.read); assert.match(stateLines(x)[0], new RegExp(`${x.seen - x.read} of ${x.seen} controls were not read`)); await q.context().close(); });
await t.check('where the time ends the menu and the first screen are known, one of each kind, and all that is like it', async () => {
  const q = await open(); await q.evaluate(() => { const m = document.querySelector('main'); m.insertAdjacentHTML('beforeend', `${'<p class="far"><a href="/q">Far down</a></p>'.repeat(300)}${Array.from({ length: 60 }, (_, i) => `<p style="order:${i}"><a href="/k${i}">Kind ${i}</a></p>`).join('')}<header><a href="/m">In the menu</a></header>`); });
  let calls = 0; const all = await readStates(q, { limitMs: 20000 }); const slow = q.context(); const real = slow.newCDPSession.bind(slow); slow.newCDPSession = async (x) => { const s = await real(x); const send = s.send.bind(s); s.send = async (m, a) => { if (/changes/.test(a?.functionDeclaration || '')) { calls += 1; await new Promise((ok) => { setTimeout(ok, 100); }); } return send(m, a); }; return s; };
  const x = await readStates(q, { limitMs: 4000 }); const has = (w) => x.each.filter((e) => e[1] === w).length; assert.equal(has('In the menu'), 1); assert.equal(has('Menu'), 1); assert.ok([0, 300].includes(has('Far down')), String(has('Far down'))); assert.ok(calls < 100, `${calls} readings`); assert.equal(has('Kind 59'), 0); assert.equal(x.read, x.each.length); assert.equal(all.each.filter((e) => e[1] === 'Far down').length, 300); assert.equal(all.each.at(-1)[1], 'In the menu', 'in the order of the page'); await q.context().close();
});
await t.check('hundreds that are built alike, as the markers of a map, are asked once, wherever each is placed; where they differ at rest they are read one by one', async () => {
  const q = await open(); await q.evaluate(() => { document.head.insertAdjacentHTML('beforeend', '<style>.mark{position:absolute;left:0;top:0;width:20px;height:20px;background:#fff}.mark:hover{background:#f00}.odd:nth-child(2n){color:#0a0}.odd:hover{color:#f00}</style>'); document.querySelector('main').insertAdjacentHTML('beforeend', `<div>${Array.from({ length: 500 }, (_, i) => `<div class="mark" role="button" aria-label="Mark ${i}" style="transform:translate(${i}px, ${i * 2}px); z-index: ${i}"><i></i></div>`).join('')}</div><div>${Array.from({ length: 20 }, (_, i) => `<a class="odd" href="/o${i}">Odd ${i}</a>`).join('')}</div>`); });
  const x = await readStates(q, { limitMs: 20000 }); const of = (w) => x.each.filter((e) => e[1].startsWith(w)); assert.equal(of('Mark').length, 500); assert.equal(new Set(of('Mark').map((e) => e[5])).size, 1); assert.match(x.hover[of('Mark')[0][5]], /background-color #ffffff → #ff0000/);
  assert.deepEqual([...new Set(of('Odd').map((e) => x.hover[e[5]]))].map((h) => /color (#\w+)/.exec(h)[1]).sort().length, 2); assert.equal(of('Odd').length, 20); assert.equal(x.read, x.seen); await q.context().close();
});
await t.check('the actions are recorded the same after it and without it', async () => {
  const bare = (rec) => JSON.parse(JSON.stringify(rec, (k, v) => (/^(at|ms|took|file|before|after|png|shot|t0|time)$/.test(k) && typeof v !== 'object' ? undefined : v))); const q = await open(); await applyFreeze(q); await thaw(q); await thaw(p);
  const [x, y] = [await recordActions(p, join(t.cwd, 'with'), { width: 1440 }), await recordActions(q, join(t.cwd, 'without'), { width: 1440 })]; assert.ok(x.controls.some((c) => c.text === 'Menu' && c.did?.appeared?.length)); assert.deepEqual(bare(x), bare(y));
});
await b.close();
await t.check('the freeze keeps it at 1440, the page file says it, and what is different on ours is named and fails nothing', async () => {
  const f = await t.freeze(); assert.equal(f.code, 0, f.out); const rec = (slug) => JSON.parse(t.get(`stardust/replica/gates/all-1440/${slug}/baseline.json`)).states; assert.deepEqual([rec('start').hover, rec('start').focus], [r.hover, r.focus]);
  const file = (...a) => spawnSync(process.execPath, ['stardust/scripts/replica/page-file.mjs', ...a], { cwd: t.cwd, encoding: 'utf8' }); assert.equal(file('start').status, 0); assert.match(t.get('stardust/replica/page-files/start.md'), /\n## Pointer and keyboard focus\nRead at 1440 px on the live page[^\n]*\nUnder the pointer:\n/);
  const go = (...a) => new Promise((ok) => { import('node:child_process').then(({ spawn }) => { const c = spawn(process.execPath, ['stardust/scripts/replica/page-file.mjs', 'off', ...a, '--widths', '1440'], { cwd: t.cwd }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); }); });
  let o = await go('start', `${t.page}/start`); assert.equal(o.code, 0, o.out); assert.match(o.out, /Pointer and keyboard focus at 1440 px, \d+ controls with the same words compared\. It fails nothing: repair it with the block\. Nothing is different\./);
  t.put('styles/styles.css', CSS.replace('a:hover{color:#cc0000}', '').replace('button{cursor:pointer;', 'button{')); o = await go('start', 'news', t.page); assert.equal(o.code, 0, o.out); assert.match(o.out, /^- 6 controls \(.*\): under the pointer, missing here: color #003366 → #cc0000 in 0\.3 s \[start, news\]$/m); assert.equal(o.out.match(/under the pointer/g).length, 3, o.out); assert.match(o.out, /: the pointer's shape: default, source: pointer \[start, news\]$/m);
});
await t.check('ours is built of other elements: the name of a part is no difference, a control the source has not is not compared', () => {
  const one = (hover, words = 'Go') => ({ hover: [hover], focus: [], each: [['a', words, '', 'pointer', 0, 0, -1]] }); assert.deepEqual(statesOff(one('its span: color #000000 → #ffffff'), one('its strong: color #000000 → #ffffff')), { compared: 1, lines: [] });
  assert.deepEqual(statesOff(one('its span: color #000000 → #ffffff, box-shadow none → #000000 0 2 4 0, #111111 0 in 0.3 s'), one('the box around it: color #000000 → #eeeeee, box-shadow none → #000000 0 2 4 0, #111111 0 in 0.2 s')).lines, ['missing here: a part: color #000000 → #ffffff in 0.3 s', 'a part: box-shadow none → #000000 0 2 4 0, #111111 0: in 0.2 s, source: in 0.3 s', 'only here: a part: color #000000 → #eeeeee'].map((x) => `1 control (a "Go"): under the pointer, ${x}`)); assert.deepEqual(statesOff(one('x'), one('y', 'Other')), { compared: 0, lines: [] });
});
await t.end();
