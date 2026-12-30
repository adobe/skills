#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/opened-words.test.mjs — a menu opens with the right words, and one of them is drawn differently or stands elsewhere: a note with its name, no
 * fault. A panel that lies 2 px off, and a word under a notice that is fixed to the window: nothing. In a browser.
 *   node test/opened-words.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { compareActions, tellNotes } from '../actions-compare.mjs';
import { recordActions } from '../actions-use.mjs';
import { sayApart } from '../opened-words.mjs';

let PNG; let match; try { await import('playwright'); ({ PNG } = await import('pngjs')); const pm = await import('pixelmatch'); match = pm.default || pm; } catch { console.log('skip  opened-words (playwright, pngjs or pixelmatch not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const root = mkdtempSync(join(tmpdir(), 'opened-words-')); const browser = await openBrowser({ mode: 'chrome' }); let n = 0;
const html = (css, more) => `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>*{box-sizing:border-box}body{margin:0;font:16px/20px Arial}main{padding:200px 20px;height:1500px}[hidden]{display:none!important}
  #p{position:relative;width:400px;height:300px;padding:20px;background:#eee}#p p{margin:0}#p a{display:block;width:200px;margin:0 auto 20px;padding:10px;text-align:center;background:#063;color:#fff}.over{position:fixed;left:100px;top:340px;width:300px;height:60px;background:#fff}${css}</style>
  <main><button id="b">Our menu</button><div id="p" hidden><a href="/a">Opening hours</a><a href="/b" id="give">Donate</a><a href="/c">Find us</a><p>We bake for the whole street, every day of the week</p></div></main>${more}
  <script>document.querySelector('#b').addEventListener('click',()=>{document.querySelector('#p').hidden=false});</script></html>`;
const use = async (css = '', more = '') => {
  const c = await newContext(browser, { viewport: { width: 1000, height: 900 } }); const p = await c.newPage(); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: html(css, more) })); await p.goto('http://a.test/x');
  const dir = join(root, String(n += 1), 'page', 'actions'); const r = await recordActions(p, dir, { width: 1000 }); await c.close(); r.controls.forEach((x) => { x.dir = dir; }); return r;
};
const read = (_, c) => PNG.sync.read(readFileSync(join(c.dir, c.did.picture.f))); const live = await use();
const said = (l, b) => { const r = compareActions(l, b, { place: (h) => h, eyes: { read, match } }); assert.deepEqual(r.problems, []); return tellNotes(r.notes).filter((x) => x.startsWith('DRAWN')); };

await check('the same menu, and one that lies 2 px lower and to the right: nothing', async () => { assert.deepEqual(said(live, await use()), []); assert.deepEqual(said(live, await use('#p{left:2px;top:2px}')), []); });
await check('another colour behind one word: that word, the control and both pictures are named', async () => assert.match(said(live, await use('#p #give{background:#639}')).join('\n'), /^DRAWN DIFFERENTLY in what "Our menu" opens, fails nothing: "Donate": [^\n]*\/1\.png, [^\n]*\/1\.png$/));
await check('a button at the left that stands in the middle on the live page: how far', async () => assert.match(said(live, await use('#p #give{margin-left:0}')).join('\n'), /: "Donate" \(stands 80 px further left\): /));
await check('a word under a notice that is fixed to the window is left out, on either side', async () => {
  const over = await use('', '<div class="over">We use cookies</div>'); const texts = over.controls.find((c) => c.did?.appeared?.length).did.appeared; assert.ok(texts.some((r) => r.under), JSON.stringify(texts)); assert.ok(texts.some((r) => r.k === 'text' && !r.under));
  assert.deepEqual(said(live, over), []); assert.deepEqual(said(over, live), []);
});
await check('the first four are named, the rest is counted', () => assert.match(sayApart([1, 2, 3, 4, 5, 6].map((t) => ({ t: `w${t}`, pct: 9, by: null })), ['a', 'b']), /^"w1", "w2", "w3", "w4" and 2 more: .*: a, b$/));
await browser.close(); rmSync(root, { recursive: true, force: true });
console.log(failed ? `\nopened-words: ${failed} check(s) failed` : '\nopened-words: all checks passed'); process.exit(failed ? 1 : 0);
