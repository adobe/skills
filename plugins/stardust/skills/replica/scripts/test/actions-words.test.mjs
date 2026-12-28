#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/actions-words.test.mjs — "another place" is said of words that stand elsewhere, not of boxes that begin elsewhere (drawnWords).
 * A side menu that leaves a strip of the page visible, used on the first page and handed on to a second one, in a browser.
 *   node test/actions-words.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { compareActions, sayAction, withHeader } from '../actions-compare.mjs';
import { recordActions } from '../actions-use.mjs';

let PNG = null; let pixelmatch = null; try { await import('playwright'); ({ PNG } = await import('pngjs')); pixelmatch = (await import('pixelmatch')).default; } catch { console.log('skip  actions-words (playwright, pngjs or pixelmatch not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const root = mkdtempSync(join(tmpdir(), 'words-')); const browser = await openBrowser({ mode: 'chrome' });
/** Each link holds a second box as wide as itself, as for a sign at its end: that is where the measured box begins. `how`: where the 25 px beside the words are: padding = inside their box, margin = outside, far = 50 px.  */
const page = (how, behind) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>*{box-sizing:border-box}body{margin:0;font:16px/20px Arial;background:${behind}}button{font:16px Arial}main{padding:90px 20px 0 150px;height:1500px}
  header{position:absolute;top:0;left:0;right:0;height:50px;background:#fff}nav{position:fixed;top:0;left:0;right:0;height:640px;display:none;top:50px;background:#0003}nav.on{display:block}ul{list-style:none;margin:0;padding:0;width:220px;height:640px;background:#fff}
  li{height:41px;padding-left:12px}a{display:block;position:relative;color:#401;text-decoration:none;line-height:41px;${{ padding: 'padding-left:25px', margin: 'margin-left:25px', far: 'margin-left:50px' }[how]}}i{position:absolute;inset:0}</style>
  <header><button aria-expanded="false">Menu</button><nav><ul>${['Recipes', 'Inspiration', 'Products', 'About us'].map((t) => `<li><a href="/${t.slice(0, 3)}">${t}<i></i></a></li>`).join('')}</ul></nav></header><main><h1>${behind === '#fff' ? 'First page' : 'Another page with other words'}</h1></main>
  <script>const B=document.querySelector('button');B.addEventListener('click',()=>B.setAttribute('aria-expanded',document.querySelector('nav').classList.toggle('on')));</script></html>`;
const use = async (name, how, behind = '#fff', { earlier } = {}) => {
  const c = await newContext(browser, { viewport: { width: 360, height: 700 } }); const p = await c.newPage(); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: page(how, behind) })); await p.goto(`http://a.test/${name}`);
  const dir = join(root, name, 'actions'); const r = await recordActions(p, dir, { width: 360, ...(earlier ? { earlier: () => earlier } : {}) }); await c.close(); const at = (x) => { x.dir = dir; (x.inside || []).forEach(at); }; r.controls.forEach(at); return r;
};
const eyes = { match: pixelmatch, read: (_, c) => { try { return PNG.sync.read(readFileSync(join(c.dir, c.did.picture.f))); } catch { return null; } } };
const said = (l, b, with_ = eyes) => { const r = compareActions(l, b, { place: (h) => new URL(h, 'http://a.test').pathname, eyes: with_ }); return { problems: r.problems.map(sayAction), notes: r.notes.map(sayAction) }; };

const live = await use('live', 'padding'); const live2 = await use('live-2', 'padding', '#fd8'); const same = await use('same', 'margin'); const far = await use('far', 'far'); const next = await use('next', 'margin', '#fd8', { earlier: 'same' }); const nextFar = await use('next-far', 'far', '#fd8', { earlier: 'far' });
await check('the boxes begin 25 px apart: they alone would say it', () => assert.match(said(live, same, null).problems.join(), /action "Menu" another place: left \+25 px/));
await check('the same words at the same pixel: no fault, on the first page', () => assert.deepEqual(said(live, same).problems, []));
await check('nor on a page that has the menu from the first one, with another page behind it; and it is not said to look different', () => { assert.equal(next.header.same, 'same'); const r = said(live2, withHeader(next, same)); assert.deepEqual(r, { problems: [], notes: [] }); });
await check('a menu that stands 25 px further right is a fault, on both pages', () => { assert.match(said(live, far).problems.join(), /action "Menu" another place: left/); assert.match(said(live2, withHeader(nextFar, far)).problems.join(), /action "Menu" another place: left/); });
await check('a menu at its place in the window, on a page that scrolled: no fault; moved, one', async () => {
  // the record of a page that had moved to y 5000 by itself before the menu opened, and whose button is not seen while it is open
  const down = (r) => ({ ...r, y: r.y + 5000 }); const [m] = live.controls; const deep = { ...live, controls: [{ ...m, after: { y: 0, shows: false, open: true }, did: { ...m.did, box: { ...m.did.box, y: m.did.box.y + 5000, b: m.did.box.b + 5000 }, picture: { ...m.did.picture, y: 5000 }, appeared: m.did.appeared.map(down) } }] };
  assert.match(said(deep, same, null).problems.join(), /another place/); assert.deepEqual(said(deep, same).problems, []); assert.match(said(deep, far).problems.join(), /another place/);
});
await check('without a picture the boxes decide, as before', () => assert.match(said(live, same, { ...eyes, read: () => null }).problems.join(), /another place: left/));
await browser.close(); rmSync(root, { recursive: true, force: true });
console.log(failed ? `\nactions-words: ${failed} check(s) failed` : '\nactions-words: all checks passed'); process.exit(failed ? 1 : 0);
