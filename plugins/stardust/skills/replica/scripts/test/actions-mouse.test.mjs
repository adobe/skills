#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop, no-restricted-syntax */
/**
 * skills/replica/scripts/test/actions-mouse.test.mjs — on a phone an opened panel is measured and pictured with no mouse on it, on each side by itself; a panel that
 * does not stay without the mouse is recorded with it, and that is said. With a mouse nothing changes. In a browser.
 *   node test/actions-mouse.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { compareActions, nameOf, sayAction } from '../actions-compare.mjs';
import { heldOf, recordActions, stillShows } from '../actions-use.mjs';

let PNG = null; let pixelmatch = null; try { await import('playwright'); ({ PNG } = await import('pngjs')); pixelmatch = (await import('pixelmatch')).default; } catch { console.log('skip  actions-mouse (playwright, pngjs or pixelmatch not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const root = mkdtempSync(join(tmpdir(), 'mouse-')); const browser = await openBrowser({ mode: 'chrome' });
const LISTS = { Recipes: ['Baking', 'Drinks', 'Sweets'], Inspiration: ['Holiday', 'Birthday', 'Picnic'] };
/** A phone's menu that fills the window. The second entry folds the first one up, and an entry of its own list comes to stand under the mouse. Each has a sign that `grows` under it. `row`: the words' box is the whole row. */
const phone = ({ grows = false, row = false, sign = 40, without = '', down = 0 }) => `<style>*{box-sizing:border-box}body{margin:0;font:16px/20px Arial}main{height:3000px;padding-top:80px}#n{position:fixed;inset:50px 0 0;background:#fff;display:none}#n.on{display:block}
  #n>button{display:block;width:320px;height:40px;margin-left:16px;text-align:left}ul{list-style:none;margin:0;padding:0 16px}li{height:60px}a{color:#401;text-decoration:none;display:inline-block;line-height:20px;margin-top:20px;height:20px;width:200px;position:relative}u{position:absolute;inset:-30px 0}
  a i{position:absolute;right:20px;top:10px;margin-top:-${sign / 2}px;width:${sign}px;height:${sign}px;background:#a03;transition:transform .2s}${grows ? 'a:hover i{transform:scale(1.6)}' : ''}</style>
  <header><button id="b" aria-expanded="false">Menu</button><nav id="n">${Object.entries(LISTS).map(([k, l], i) => `<button data-k="${i}">${k}</button><ul id="l${i}" hidden style="${i && down ? `position:relative;top:${down}px` : ''}">${l.filter((t) => t !== without).map((t) => `<li><a href="/${t}">${t}<i></i>${row ? '<u></u>' : ''}</a></li>`).join('')}</ul>`).join('')}</nav></header><main><h1>Phone</h1></main>
  <script>const $=(s)=>document.querySelector(s);$('#b').onclick=()=>$('#b').setAttribute('aria-expanded',$('#n').classList.toggle('on'));document.querySelectorAll('[data-k]').forEach((b)=>{b.onclick=()=>[0,1].forEach((i)=>{$('#l'+i).hidden=i!=b.dataset.k||!$('#l'+i).hidden})})</script>`;
/** A panel that comes to lie over its button and does not stay when the mouse leaves: held open by the style, by the page's code, by its code after a moment. With a mouse, `style` is a menu that opens under it. */
const leaves = (how) => `<style>body{margin:0;font:16px/20px Arial}main{height:900px;padding:300px 20px}#w{width:300px;position:relative}#p{display:none;position:absolute;top:0;left:0;width:300px;background:#fff}#p.on${how === 'style' ? ',#w:hover #p' : ''}{display:block}</style><header><div id="w"><button id="b">Visit</button><div id="p"><p>When you come</p><button id="t">Prices</button><p id="q" hidden>Twelve euros</p></div></div></header><main><h1>Leaves</h1></main>
  <script>const $=(s)=>document.querySelector(s);const w=$('#w');${how === 'style' ? '' : `$('#b').onclick=()=>$('#p').classList.add('on');w.onmouseleave=()=>${how === 'later' ? "setTimeout(()=>$('#p').classList.remove('on'),300)" : "$('#p').classList.remove('on')"};`}$('#t').onclick=()=>{$('#q').hidden=false}</script>`;
let n = 0; const use = async (body, options = {}, width = 360) => {
  const c = await newContext(browser, { viewport: { width, height: 900 } }); const p = await c.newPage(); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title>${body}</html>` })); await p.goto('http://a.test/');
  n += 1; const dir = join(root, String(n)); const r = await recordActions(p, dir, { width, ...options }); await c.close(); const at = (x) => { x.dir = dir; (x.inside || []).forEach(at); }; r.controls.forEach(at); return r;
};
const eyes = { match: pixelmatch, read: (_, c) => { try { return PNG.sync.read(readFileSync(join(c.dir, c.did.picture.f))); } catch { return null; } } };
const said = (l, b, with_ = eyes) => compareActions(l, b, { place: (h) => new URL(h, 'http://a.test').pathname, eyes: with_ }).problems.map(sayAction).join('\n');
const entry = (r, ...way) => way.reduce((x, name) => (x.inside || x.controls).find((c) => nameOf(c) === name), r);

const live = await use(phone({ grows: true })); const plain = await use(phone({}));
await check('a panel with an entry under the mouse is recorded without it, and says so', () => { assert.equal(entry(live, 'Menu', 'Inspiration').did.mouse, 'away'); assert.equal(entry(live, 'Menu').did.mouse, undefined, 'it is still on the button it pressed'); assert.deepEqual(heldOf(live), []); });
await check('an entry whose sign grows under the mouse, on the live page only: no fault, though the boxes of the words are others', async () => {
  const ours = await use(phone({ row: true })); assert.match(said(live, ours, null), /action "Menu › Inspiration" another place: .*top/, 'the boxes alone would say it'); assert.equal(said(live, ours), '');
});
await check('the same on our page only, and on both', async () => { const ours = await use(phone({ row: true, grows: true })); assert.equal(said(plain, ours), ''); assert.equal(said(live, ours), ''); });
await check('a sign that is a fifth larger, an entry that is missing, a panel 20 px further down: each is a fault still', async () => {
  assert.match(said(live, await use(phone({ row: true, sign: 48 }))), /action "Menu › Inspiration" another place/); assert.match(said(live, await use(phone({ row: true, without: 'Holiday' }))), /action "Menu › Inspiration" words missing: holiday/);
  const moved = said(live, await use(phone({ down: 20 }))); assert.match(moved, /^action "Menu › Inspiration" another place: top \+20 px, bottom \+20 px$/);
});
await check('the line says the smaller distance, from the control where that is less', async () => {
  const at = (r, dy) => ({ ...r, controls: r.controls.map(function low(c) { return { ...c, y: c.y + dy, after: { ...c.after, y: c.after.y + dy }, did: { ...c.did, ...(c.did.appeared ? { appeared: c.did.appeared.map((x) => ({ ...x, y: x.y + dy })) } : {}) }, ...(c.inside ? { inside: c.inside.map(low) } : {}) }; }) });
  const far = said(at(live, 30000), await use(phone({ down: 20 })), null); assert.match(far, /action "Menu › Inspiration" another place: top \+20 px from its control, bottom \+20 px from its control/); assert.doesNotMatch(far, /-\d{4}/);
});
for (const how of ['style', 'code']) await check(`a panel that goes when the mouse leaves (${how}): recorded with the mouse on it, what it holds is used; ours is then taken the same way`, async () => {
  const one = await use(leaves(how)); const v = entry(one, 'Visit'); assert.equal(v.did.mouse, 'on'); assert.deepEqual(v.did.appeared.map((r) => r.t).filter(Boolean), ['When you come', 'Prices']); assert.ok(v.did.picture.f); assert.deepEqual(entry(one, 'Visit', 'Prices').did.appeared.map((r) => r.t), ['Twelve euros']); assert.ok(heldOf(one).includes('Visit'));
  const two = await use(leaves(how), { held: new Set(heldOf(one)) }); assert.equal(entry(two, 'Visit').did.mouse, 'on'); assert.equal(said(one, two), ''); const stays = await use(leaves(how).replace('#p.on', '#p.on,#w.k #p').replace('w.onmouseleave=', "$('#b').addEventListener('click',()=>w.classList.add('k'));w.onmouseleave="), { held: new Set(heldOf(one)) }); assert.equal(entry(stays, 'Visit').did.mouse, 'on', 'one that would stay, too');
});
await check('the time without the mouse is given back, up to a quarter: the actions go on for that much longer', async () => { // 30 entries, each opens a panel over itself, and the time does not suffice. Filters: of a list made alike three would speak for the others
  const r = await use(`<style>body{margin:0;font:16px/20px Arial}button{display:block;height:28px;width:200px}p{position:absolute;margin:0;left:0;width:300px;height:28px;background:#fff}</style><main class="filters">${Array.from({ length: 30 }, (_, i) => `<button>Entry ${String.fromCharCode(97 + i)}</button>`).join('')}</main>
    <script>document.querySelectorAll('button').forEach((b,i)=>{b.onclick=()=>{const p=document.createElement('p');p.textContent='About '+i;p.style.top=b.offsetTop+'px';document.body.append(p);p.onclick=()=>p.remove()}})</script>`, { limitMs: 6000 });
  assert.ok(r.late > 0 && r.away > 1500, `${r.late} ${r.away}`); assert.ok(r.ms >= 2 * 6000 - 4000 + 1500, String(r.ms)); // no action begins in the last 4 s
});
await check('one that goes a moment later: no action of it is lost', async () => { const one = await use(leaves('later')); assert.deepEqual(entry(one, 'Visit').did.appeared.map((r) => r.t).filter(Boolean), ['When you come', 'Prices']); assert.deepEqual(entry(one, 'Visit', 'Prices').did.appeared.map((r) => r.t), ['Twelve euros']); assert.equal(said(one, await use(leaves('later'), { held: new Set(heldOf(one)) })), ''); });
await check('where there is a mouse the menu opens under it as before, and nothing is said of the mouse', async () => { const one = await use(leaves('style'), {}, 1440); const v = entry(one, 'Visit'); assert.equal(v.did.by, 'hover'); assert.equal(v.did.mouse, undefined); assert.deepEqual(v.did.appeared.map((r) => r.t).filter(Boolean), ['When you come', 'Prices']); assert.equal(said(one, await use(leaves('style'), {}, 1440)), ''); });
await check('stillShows: words, or pictures where there are none; what came on top says nothing', () => { const d = (...l) => ({ appeared: l.map(([k, t]) => ({ k, t })) }); assert.ok(stillShows(d(['text', 'a'], ['img', 'x']), d(['text', 'a'], ['text', 'b']))); assert.ok(!stillShows(d(['text', 'a']), d())); assert.ok(!stillShows(d(['img', 'x']), d(['img', 'y']))); });
await browser.close(); rmSync(root, { recursive: true, force: true });
console.log(failed ? `\nactions-mouse: ${failed} check(s) failed` : '\nactions-mouse: all checks passed'); process.exit(failed ? 1 : 0);
