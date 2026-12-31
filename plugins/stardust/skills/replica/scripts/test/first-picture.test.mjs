#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** first-picture.mjs: which picture is the large one of the first screen, whether it comes with the page's first step, and the line for the pages where it waits.   Run: node <this file> */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { firstInPage, firstRepairs } from '../first-picture.mjs';
import { openRepairs } from '../check-once.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const page = (slug, a, b = a) => ({ slug, widths: { 360: b ? { first: b } : {}, 768: {}, 1440: a ? { first: a } : {} } }); const late = (at, section = 2) => ({ late: true, in: at, section }); const well = { late: false, in: '.hero', section: 1 };
await check('one line for all pages, each place once; none where the picture comes at once, where there is none, or in a record from before', () => {
  const rows = [page('a', late('.picture')), page('b', late('.picture'), null), page('c', well, late('.carousel')), page('d', late('plain content', 3)), page('e', well), page('f', null)];
  const l = firstRepairs(rows); assert.equal(l.length, 1); assert.match(l[0], /^4 pages \(a, b, c, …\) — first picture: .*\(\.picture, section 2; \.carousel, section 2; plain content, section 3\)/); assert.ok(openRepairs(rows).includes(`REPAIR ${l[0]}`));
  assert.deepEqual(firstRepairs(rows.slice(4)), []); assert.deepEqual(firstRepairs([{ slug: 'old' }]), []); assert.match(firstRepairs(rows.slice(0, 1))[0], /^a — first picture/);
});
let there = true; try { createRequire(import.meta.url).resolve('playwright'); } catch { there = false; console.log('skip  our page in a browser (playwright not importable from the scripts dir)'); }
if (there) {
  const browser = await (await import('../../../stardust/scripts/browser.mjs')).openBrowser({ mode: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 1000, height: 900 } }); const img = (w, h, more = 'loading="lazy"') => `<img ${more} style="display:block;width:${w}px;height:${h}px" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">`; const sec = (inner, block = '') => `<div class="section">${block ? `<div class="${block} block">${inner}</div>` : inner}</div>`;
    const ours = async (h, y = 0) => { await p.setContent(`<body style="margin:0"><header>${img(900, 300)}</header><main>${h}</main>`); await p.evaluate((to) => window.scrollTo(0, to), y); return p.evaluate(firstInPage); };
    await check('behind a bar: late, with its block and section; also when the page stands scrolled down', async () => {
      const h = `${sec('bar', 'breadcrumb')}${sec(img(800, 400), 'picture')}${sec('<div style="height:3000px"></div>')}`;
      assert.deepEqual(await ours(h), { late: true, in: '.picture', section: 2 }); assert.deepEqual(await ours(h, 1500), { late: true, in: '.picture', section: 2 });
    });
    await check('the large one counts, not a small one before it; in the first section it waits for next to nothing', async () => {
      const head = sec(`${img(60, 60, 'loading="eager"')}${img(800, 400)}`, 'head'); assert.deepEqual(await ours(head), { late: false, in: '.head', section: 1 }); assert.deepEqual(await ours(sec('bar') + head), { late: true, in: '.head', section: 2 }); assert.deepEqual(await ours(sec(`${img(60, 60)}${img(800, 400, 'loading="eager"')}`)), { late: false, in: 'plain content', section: 1 });
    });
    await check('none: below the first screen, small, hidden, a slide that is not shown, or outside the content', async () => {
      assert.equal(await ours(`${sec('<div style="height:700px"></div>')}${sec(img(800, 400))}`), null); assert.equal(await ours(sec(img(150, 150))), null); assert.equal(await ours(sec(`<div style="visibility:hidden">${img(800, 400)}</div><div style="opacity:0">${img(800, 400)}</div>`)), null); assert.equal(await ours(sec('words')), null);
    });
  } finally { await browser.close(); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
