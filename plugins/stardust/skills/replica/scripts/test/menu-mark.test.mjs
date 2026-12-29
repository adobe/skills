#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** menu-mark.mjs: which entry of the live page's menu is marked as the page itself, and the line for the pages where ours is not.   Run: node <this file> */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { liveMarks, markRepairs, marksInPage } from '../menu-mark.mjs';
import { openRepairs } from '../check-once.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const a = (href, text, now = 'page') => ['a', { href, ...(now ? { 'aria-current': now } : {}) }, 1, text]; const live = (...parts) => liveMarks({ url: 'https://live.example/faq?x=1', dom: ['html', {}, 0, ['body', {}, 0, ...parts]] });
const page = (slug, mark) => ({ slug, path: `/${slug}`, widths: { 360: {}, 1440: mark ? { mark } : {} } });
await check('header, footer and a menu of its own count; words without spaces around them', () => {
  assert.deepEqual(live(['header', {}, 1, ['nav', {}, 1, a('/', 'Home', null), a('/faq', '  Our\n FAQs ')]]), ['Our FAQs']); assert.deepEqual(live(['footer', {}, 1, a('https://live.example/faq/', 'FAQ', 'true')]), ['FAQ']); assert.deepEqual(live(['nav', {}, 1, a('/faq.html', 'FAQ')]), ['FAQ']);
});
await check('none: a home link marked on every page, page numbers, breadcrumbs, the content, "false"', () => {
  assert.deepEqual(live(['header', {}, 1, a('/', 'Home'), a('/faq', 'FAQ', 'false')], ['main', {}, 1, ['nav', {}, 1, a('/faq', '1')]], ['nav', { class: 'breadcrumb' }, 1, a('/faq', 'FAQ')], ['nav', { 'aria-label': 'Pagination' }, 1, a('/faq?page=1', '1')]), []); assert.deepEqual(liveMarks({}), []);
});
await check('one line for all pages, none where ours is marked at some width or was never read', () => {
  const rows = [page('faq', { live: ['FAQs'], ours: 0 }), page('news', { live: ['News'], ours: 0 }), page('right', { live: ['Right'], ours: 1 }), page('old')];
  const l = markRepairs(rows); assert.equal(l.length, 1); assert.match(l[0], /^2 pages \(faq, news\) — menu: .*\("FAQs"\), ours does not\. .*aria-current="page"/); assert.ok(openRepairs(rows).includes(`REPAIR ${l[0]}`)); assert.deepEqual(markRepairs(rows.slice(2)), []); assert.match(markRepairs(rows.slice(1))[0], /^news — menu/);
});
let there = true; try { createRequire(import.meta.url).resolve('playwright'); } catch { there = false; console.log('skip  our page in a browser (playwright not importable from the scripts dir)'); }
if (there) {
  const browser = await (await import('../../../stardust/scripts/browser.mjs')).openBrowser({ mode: 'chrome' });
  try {
    const p = await browser.newPage(); let body = ''; await p.route('**', (r) => r.fulfill({ contentType: 'text/html', body })); const ours = async (h) => { body = h; await p.goto('http://our.example/faq'); return p.evaluate(marksInPage); };
    await check('our page: only an entry to the page itself, outside the content', async () => {
      assert.equal(await ours('<header><a href="/faq" aria-current="page">F</a></header><footer><a href="/faq" aria-current="true">F</a></footer>'), 2); assert.equal(await ours('<header><a href="/" aria-current="page">H</a><a href="/faq">F</a></header><main><a href="/faq" aria-current="page">1</a></main>'), 0);
    });
  } finally { await browser.close(); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
