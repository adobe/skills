#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline, no-await-in-loop */
/** page-jumps.mjs: what moves while our page comes, by the header's height and by a section that doesn't wait for its turn, and the lines for it.   Run: node <this file> */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { jumpRepairs, jumpsInPage, LEAST, watchSections } from '../page-jumps.mjs';
import { openRepairs } from '../check-once.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const page = (slug, widths) => ({ slug, widths: Object.fromEntries(Object.entries(widths).map(([w, jumps]) => [w, jumps ? { jumps } : {}])) });
await check('one line for all pages that move alike, by how much at each width; pages that stand still and older records say nothing', () => {
  const rows = [page('a', { 360: { head: [0, 111] }, 1440: { head: [0, 131] } }), page('b', { 360: { head: [0, 111] }, 1440: { head: [0, 131] } }), page('c', { 360: null, 1440: { head: [111, 0] } }), page('d', { 360: null })];
  const l = jumpRepairs(rows); assert.equal(l.length, 2); assert.match(l[0], /^2 pages \(a, b\) — jumps while it loads: when the header comes, everything below it moves 111 px down at 360, 131 px down at 1440\. .*styles\/styles\.css/); assert.match(l[1], /^c — .* moves 111 px up at 1440\. /);
  assert.ok(openRepairs(rows).includes(`REPAIR ${l[0]}`)); assert.deepEqual(jumpRepairs([page('d', { 360: null }), { slug: 'old' }]), []);
});
await check('one line for sections before their turn, each once; where one was seen, with its place then', () => {
  const l = jumpRepairs([page('a', { 360: { early: [{ what: '.form "Hello"', to: 5000 }] }, 1440: { early: [{ what: '.form "Hello"', to: 4000, y: 0, t: 1240 }] } }), page('b', { 360: { early: [{ what: '.cards', to: 900 }] } })]);
  assert.equal(l.length, 1); assert.match(l[0], /^2 pages \(a, b\) — .*: \.form "Hello", its place is y 4000, it stood at 0 after 1\.2 s \(1440 px\); \.cards, its place is y 900 \(360 px\)\. .*fragment block/);
});
let there = true; try { createRequire(import.meta.url).resolve('playwright'); } catch { there = false; console.log('skip  our page in a browser (playwright not importable from the scripts dir)'); }
if (there) {
  const browser = await (await import('../../../stardust/scripts/browser.mjs')).openBrowser({ mode: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 1000, height: 900 } }); await p.addInitScript(watchSections); const files = {};
    await p.route('http://made-up.test/**', (route) => { const { pathname } = new URL(route.request().url()); return route.fulfill({ contentType: pathname.endsWith('.css') ? 'text/css' : 'text/html', body: files[pathname] || '' }); });
    // the platform's steps: every section hidden, one after the other shown, the header after the first; `then` runs between the two
    const RUN = `const wait = (ms) => new Promise((ok) => { setTimeout(ok, ms); }); const main = document.querySelector('main'); const show = (s) => { s.dataset.sectionStatus = 'loaded'; s.style.display = null; };
      const header = async () => { const h = document.querySelector('body > header'); h.innerHTML = '<div class="header"><nav>Menu</nav></div>'; if (document.querySelector('link[href*="header.css"]')) return; const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/blocks/header/header.css'; await new Promise((ok) => { l.onload = ok; document.head.append(l); }); };
      const made = (id, h = 300) => { const d = document.createElement('div'); d.className = 'section'; d.id = id; d.dataset.sectionStatus = 'loaded'; d.innerHTML = '<div class="form block"><h2 style="margin:0">Letter</h2></div><p style="margin:0;height:' + h + 'px">words</p>'; return d; };`;
    const go = async ({ styles = '', header = '', head = '', then = '', turn = '' }) => {
      files['/styles/styles.css'] = `body{display:none;margin:0} body.appear{display:block} .section > *{margin:0} ${styles}`; files['/blocks/header/header.css'] = header;
      files['/'] = `<!doctype html><link rel="icon" href="data:,"><link rel="stylesheet" href="/styles/styles.css">${head}<header></header><main>${['a', 'b', 'c'].map((id) => `<div class="section" id="${id}" data-section-status="initialized" style="display:none"><p style="height:400px">${id}</p></div>`).join('')}</main>
        <script type="module">${RUN} document.body.classList.add('appear'); await wait(20); ${then} for (const id of ['a', 'b', 'c']) { const s = document.getElementById(id); if (s) { s.dataset.sectionStatus = 'loading'; await wait(60); ${turn} show(s); } if (id === 'a') await header(); } window.done = true;</script>`;
      await p.goto('http://made-up.test/'); await p.waitForFunction(() => window.done); await p.waitForTimeout(60); return p.evaluate(jumpsInPage, LEAST);
    };
    const high = 'header{height:111px}';
    await check('the header\'s height only in its own late file, or only by what stands in it: the page moves down by it', async () => { assert.deepEqual(await go({ header: high }), { head: [0, 111] }); assert.deepEqual(await go({ header: 'header nav{height:60px}' }), { head: [0, 60] }); assert.deepEqual(await go({ styles: 'header{height:64px}', header: 'header{height:111px!important}' }), { head: [64, 111] }); });
    await check('it stands still where styles.css has the height, where header.css is linked in the page\'s head, and for less than a line of text', async () => { assert.equal(await go({ styles: high, header: 'header nav{height:60px}' }), null); assert.equal(await go({ header: high, head: '<link rel="stylesheet" href="/blocks/header/header.css">' }), null); assert.equal(await go({ styles: high, header: 'header{height:120px!important}' }), null); });
    await check('a header that lies over the picture: still when styles.css says so, up when only header.css does', async () => { const over = 'header{position:absolute!important;height:auto}'; assert.equal(await go({ styles: over, header: 'header nav{height:90px}' }), null); assert.deepEqual(await go({ styles: high, header: over }), { head: [111, 0] }); assert.equal(await go({ header: '.header{position:fixed;height:90px}' }), null); });
    await check('the question leaves the header as it was, and starts no transition in it', async () => {
      const header = 'header{height:111px} .header{height:50px;opacity:.5;transition:all 3s}'; await go({ header }); const look = () => p.evaluate(() => { const s = getComputedStyle(document.querySelector('.header')); return [s.height, s.opacity, document.styleSheets.length, document.querySelectorAll('style').length, document.getAnimations().length]; }); const was = await look(); assert.deepEqual(was.slice(0, 2), ['50px', '0.5']); await p.evaluate(jumpsInPage, LEAST); assert.deepEqual(await look(), was);
    });
    await check('finished sections in place of one that still waits: named, with the place where they were seen; also when they come after the others were shown', async () => {
      const flat = { styles: 'header{height:0}' }; const seen = await go({ ...flat, then: "document.getElementById('c').replaceWith(made('x'));" }); assert.deepEqual(Object.keys(seen), ['early']); const [{ t, ...e }] = seen.early; assert.deepEqual(e, { what: '.form "Letter"', y: 0, to: 800 }); assert.ok(t > 0);
      assert.deepEqual(await go({ ...flat, turn: "if (id === 'b') document.getElementById('c').replaceWith(made('x'));" }).then((x) => x.early.map((y) => [y.what, y.to])), [['.form "Letter"', 800]]);
    });
    await check('not named: a fragment that takes its section\'s place at its turn, one that is rightly the first, and a section that stays closed', async () => {
      assert.equal(await go({ turn: "if (id === 'b') s.replaceWith(made('x'), made('y'));" }), null); assert.equal(await go({ turn: "if (id === 'a') s.replaceWith(made('x'));" }), null);
      assert.equal(await go({ turn: "if (id === 'b') { document.getElementById('a').style.display = 'none'; }" }), null);
    });
  } finally { await browser.close(); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
