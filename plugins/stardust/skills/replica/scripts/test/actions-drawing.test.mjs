#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/actions-drawing.test.mjs — a control brings up a drawing made of elements; ours is one picture with its words as alternative text
 * (asPicture), in a browser. What a visitor reads as text has to stay text.
 *   node test/actions-drawing.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { asPicture, compareActions, sayAction } from '../actions-compare.mjs';
import { recordActions } from '../actions-use.mjs';

try { await import('playwright'); await import('pngjs'); } catch { console.log('skip  actions-drawing (playwright or pngjs not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const root = mkdtempSync(join(tmpdir(), 'drawing-')); const browser = await openBrowser({ mode: 'chrome' }); let n = 0;
const html = (panel) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>*{box-sizing:border-box}body{margin:0;font:16px/20px Arial}main{padding:300px 20px;height:1500px}[hidden]{display:none!important}#p{position:relative;height:300px}#p>.say{width:300px;margin:0;font:16px/20px Arial}
  .draw{position:absolute;left:340px;top:0;width:200px;height:200px;margin:0;background:#def}.draw *{font:14px/20px Arial;margin:0;display:block}.left{left:0;top:80px}</style><main><h1>Customers</h1><button id="b">Our bakery</button><div id="p" hidden>${panel}</div></main>
  <script>document.querySelector('#b').addEventListener('click',()=>{document.querySelector('#p').hidden=false});</script></html>`;
const use = async (panel) => {
  const c = await newContext(browser, { viewport: { width: 1000, height: 900 } }); const p = await c.newPage(); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: html(panel) })); await p.goto('http://a.test/x');
  const r = await recordActions(p, join(root, String(n += 1), 'actions'), { width: 1000 }); await c.close(); return r;
};
const say = '<p class="say">Bread for the whole street, paid at once.</p>'; const inside = '<div>Paid out</div><div>£150.00</div><div>Fee <b>50p</b></div>';
const live = (attrs, more = '', words = inside) => `${say}<figure class="draw" ${attrs}>${words}${more}</figure>`; const pic = (alt, cls = '') => `<img class="draw ${cls}" alt="${alt}" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'/%3E">`;
const faults = async (l, b) => compareActions(await use(l), await use(b), { place: (h) => h }).problems.map(sayAction); const HID = 'aria-hidden="true"'; const all = '50p fee, £150.00 paid out';

await check('its words stand in the alternative text, in any order: right', async () => assert.deepEqual(await faults(live(HID), `${say}${pic(all)}`), []));
await check('a word that is not in it is missing, and only that one; so is a drawing without a text, and one at another place', async () => {
  assert.deepEqual(await faults(live(HID), `${say}${pic('£150.00 paid out, fee')}`), ['action "Our bakery" words missing: 50p']);
  for (const b of [pic(''), pic(all, 'left'), '']) assert.match((await faults(live(HID), `${say}${b}`)).join(), /words missing: paid out 150 00 fee 50p/, b);
});
await check('what a visitor reads as text may not become a picture: the paragraph beside it, a drawing nobody marked, and one with a heading, paragraph, label or table in it or around it', async () => {
  assert.match((await faults(live(HID), pic(`${all}. Bread for the whole street, paid at once.`))).join(), /words missing: bread for the whole street paid at once/);
  assert.match((await faults(live(''), `${say}${pic(all)}`)).join(), /words missing: paid out/);
  for (const real of ['<h3>Today</h3>', '<p>Today</p>', '<label>Today</label>', '<table><tr><td>Today</td></tr></table>']) assert.match((await faults(live(HID, real), `${say}${pic(`${all} today`)}`)).join(), /words missing: paid out/, real);
  assert.match((await faults(`${say}<h2 class="draw"><span aria-hidden="true">Bread every day</span></h2>`, `${say}${pic('Bread every day')}`)).join(), /words missing: bread every day/);
});
await check('a drawing with a name: the name is its alternative text', async () => {
  const named = live('role="img" aria-label="A payout on a phone"'); assert.deepEqual(await faults(named, `${say}${pic('A payout on a phone')}`), []); assert.deepEqual(await faults(named, `${say}${pic(all)}`), []); assert.match((await faults(named, `${say}${pic('A phone')}`)).join(), /words missing: paid out/);
});
await check('a drawing that a control takes away, one that stands lower here, a link in it, a record from before', () => {
  const img = { k: 'img', t: 'Paid out', x: 0, y: 500, w: 100, h: 100 }; const row = { k: 'text', t: 'Paid out', drawn: true, x: 10, y: 10, w: 50, h: 20 };
  assert.deepEqual(asPicture([{ k: 'text', t: 'Paid out', drawn: true }], [{ k: 'img', t: 'Paid out' }]), []); assert.deepEqual(asPicture([row], [img]), [row]); assert.deepEqual(asPicture([row], [img], 500), []);
  const link = { ...row, href: 'https://a.example/' }; assert.deepEqual(asPicture([link], [img], 500), [link]); const { drawn, ...old } = row; assert.ok(drawn); assert.deepEqual(asPicture([old], [img], 500), [old]);
});
await check('a label that ours writes as text too, over a picture whose alternative text happens to hold it: text on both sides, as often as it is written', () => {
  const pic1 = { k: 'img', t: 'Soup from a recipe in our book', x: 0, y: 0, w: 100, h: 100 }; const label = (y, more) => ({ k: 'text', t: 'Recipe', x: 10, y, w: 50, h: 20, ...more }); const drawn = { drawn: true };
  const live = [label(10, drawn), label(300, drawn)]; assert.deepEqual(asPicture(live, [pic1, label(10), label(300)]), live); assert.deepEqual(asPicture(live, [pic1, label(300)]), [live[1]], 'written once: the other one is in the picture');
  const text = [label(10, drawn), label(300)]; assert.deepEqual(asPicture(text, [pic1, label(300)]), [text[1]], 'what the live page writes as text takes ours first');
});
await browser.close(); rmSync(root, { recursive: true, force: true });
console.log(failed ? `\nactions-drawing: ${failed} check(s) failed` : '\nactions-drawing: all checks passed'); process.exit(failed ? 1 : 0);
