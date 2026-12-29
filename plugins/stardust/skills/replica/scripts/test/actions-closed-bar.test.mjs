#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop, no-restricted-syntax */
/**
 * skills/replica/scripts/test/actions-closed-bar.test.mjs — a bar fixed to the window that slides out of it is gone, wherever the page stands; one whose button does
 * nothing is a fault there too. What goes and comes with the scroll, and what stood outside the window before, is not what the press did. In a browser.
 *   node test/actions-closed-bar.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { compareActions, nameOf, sayAction } from '../actions-compare.mjs';
import { recordActions } from '../actions-use.mjs';

try { await import('playwright'); } catch { console.log('skip  actions-closed-bar (playwright not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const root = mkdtempSync(join(tmpdir(), 'bar-')); const browser = await openBrowser({ mode: 'chrome' });
/** A bar with a Close button. `far`: it comes only from 2300 px on. `does`: what the button does. `edge`: where it stands. `spare`: a second one that waits above the window. `head`: a header that goes with the scroll. */
const site = ({ far = false, does = 'slide', edge = 'top', spare = false, head = false } = {}) => `<style>body{margin:0;font:16px/20px Arial;padding-top:60px}body.no{padding-top:0}main{height:6000px}header{position:fixed;top:0;left:0;right:0;height:50px;background:#ddd;transition:transform .2s}header.up{transform:translateY(-100%)}
  #bar,#spare{position:fixed;left:0;right:0;height:60px;background:#def;z-index:2;transition:transform .2s}#bar{${edge}:0}#spare{top:0;transform:translateY(-100%)}#bar.out{transform:translateY(${edge === 'top' ? '-' : ''}100%)}#bar.off{display:none}main button{position:absolute;top:2600px;left:20px}</style>
  ${head ? '<header><p>Our house</p></header>' : ''}${spare ? '<div id="spare"><p>Another word</p></div>' : ''}<div id="bar"><p>Six steps to read<button id="x">Close</button></p></div><main><p>Words</p>${head ? '<button id="m">Further up</button>' : ''}</main>
  <script>const $=(s)=>document.querySelector(s);const b=$('#bar');${far ? "const at=()=>b.classList.toggle('off',scrollY<2300);at();addEventListener('scroll',at);" : ''}$('#x').onclick=()=>{${{ slide: "b.classList.add('out')", shorter: "b.classList.add('out');document.body.classList.add('no')", nothing: '', adds: "document.querySelector('main p').after('Other words')" }[does]}};
  ${head ? "let l=0;addEventListener('scroll',()=>{$('header').classList.toggle('up',scrollY>l);l=scrollY});$('#m').onclick=()=>scrollBy({top:-100,behavior:'instant'})" : ''}</script>`;
let n = 0; const use = async (o) => {
  const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title>${site(o)}</html>` })); await p.goto('http://a.test/');
  n += 1; const r = await recordActions(p, join(root, String(n)), { width: 1440 }); await c.close(); return r;
};
const did = (r, name = 'Close') => r.controls.find((c) => nameOf(c) === name).did; const words = (l) => l.map((r) => r.t).filter(Boolean).sort();
const said = (l, b) => compareActions(l, b, { place: (h) => new URL(h, 'http://a.test').pathname }).problems.map(sayAction).join('\n');

for (const far of [false, true]) await check(`${far ? '2300 px down' : 'at the top'}: a bar that slides out is gone, on both sides; a button that does nothing, or something else, is a fault`, async () => {
  const live = await use({ far }); const d = did(live); assert.ok(far ? d.stands >= 2300 : d.stands === 0, `pressed at ${d.stands}`); assert.deepEqual(words(d.gone), ['Close', 'Six steps to read']); assert.deepEqual([d.appeared, d.none], [[], false]);
  assert.equal(said(live, await use({ far })), ''); assert.match(said(live, await use({ far, does: 'nothing' })), /^action "Close" does nothing: .*hides (Close|Six steps to read)/); assert.match(said(live, await use({ far, does: 'adds' })), /action "Close" hides nothing/);
  const dead = did(await use({ far, does: 'nothing' })); assert.deepEqual([dead.gone, dead.none], [[], true]);
});
await check('the page gets shorter as the bar goes, so it scrolls: the bar is gone all the same', async () => { const d = did(await use({ far: true, does: 'shorter' })); assert.ok(words(d.gone).includes('Six steps to read'), JSON.stringify(d)); });
await check('a bar at the lower edge that sinks out of the window is gone', async () => { for (const far of [false, true]) assert.deepEqual(words(did(await use({ far, edge: 'bottom' })).gone), ['Close', 'Six steps to read']); });
await check('what waits above the window before the press neither goes nor comes', async () => { for (const far of [false, true]) { const d = did(await use({ far, spare: true })); assert.deepEqual(words([...d.gone, ...d.appeared]), ['Close', 'Six steps to read']); } });
await check('a header that goes and comes with the scroll is not what a press shows or hides', async () => { const r = await use({ head: true }); const d = did(r, 'Further up'); assert.ok(Math.abs(d.scroll) > 2, JSON.stringify(d)); assert.deepEqual([d.gone, d.appeared], [[], []]); });
await browser.close(); rmSync(root, { recursive: true, force: true }); if (failed) { console.log(`\nactions-closed-bar: ${failed} check(s) failed`); process.exit(1); }
