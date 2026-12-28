#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-undef */
/**
 * content-inventory.mjs measures the width of every text to see which font is drawn. It does so where no rule of the page is asked again; the widths are
 * those a probe in the page itself gives, also on a page whose rules reach the probe. Both copies (diff, deploy). Real Chrome, no server.
 *   node test/content-inventory.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const here = import.meta.url; try { createRequire(here).resolve('playwright/package.json'); } catch { console.log('skip  content-inventory (playwright not importable)'); process.exit(0); }
const { openBrowser } = await import(new URL('../../../stardust/scripts/browser.mjs', here).href);
const copies = await Promise.all(['diff', 'deploy'].map(async (s) => [s, (await import(new URL(`../../../${s}/scripts/content-inventory.mjs`, here).href)).inventory]));
const texts = Array.from({ length: 60 }, (_, i) => `<p class="${i % 3 ? 'a' : 'b'}">Office waffle number ${i}, tāva & “to”</p>`).join('');
const PAGES = {
  plain: ['', texts],
  'a letter spacing for the whole page': ['body{letter-spacing:1.5px;font-style:italic;text-transform:uppercase}', texts],
  'rules for every span': ['span{letter-spacing:3px;padding:0 7px;border:2px solid;text-transform:uppercase;word-spacing:4px}', texts],
  'a rule for a span in the body': ['body > span{font-size:20px!important;font-variant:small-caps}', texts],
  'a picture before every span': ['span::before{content:"→ "}', texts],
  'every div hidden': ['div{display:none!important}', texts],
  'many :has() rules': [Array.from({ length: 60 }, (_, i) => `body:has(p.x${i}) *{color:red}section:has(> span) ~ p.y${i}{margin:1px}`).join(''), texts + '<section><i></i></section>'.repeat(4000)],
};
/** In the page: the width of each text as a probe in the page gives it, and how long that takes. */
const plainly = (list) => {
  const probe = document.createElement('span'); probe.style.cssText = 'position:absolute;left:-9999px;top:-9999px;visibility:hidden;white-space:nowrap;font-size:48px'; document.body.append(probe); const cs = [...document.querySelectorAll('p')].map((p) => getComputedStyle(p)); const from = performance.now();
  const w = list.map((t, i) => { probe.style.fontFamily = cs[i].fontFamily; probe.style.fontWeight = cs[i].fontWeight; probe.textContent = t.slice(0, 40) || 'Agw1996'; return Math.round(probe.getBoundingClientRect().width); });
  const ms = performance.now() - from; probe.remove(); return { w, ms };
};
let failed = 0; const browser = await openBrowser({ mode: 'chrome' });
try {
  for (const [what, [css, body]] of Object.entries(PAGES)) for (const [skill, inventory] of copies) {
    const page = await browser.newPage(); // eslint-disable-line no-await-in-loop
    try {
      await page.setContent(`<!doctype html><style>body{font:16px sans-serif}.b{font:700 20px Georgia,serif}${css}</style><main>${body}</main>`); const before = await page.evaluate(() => document.body.children.length);
      const from = Date.now(); const { items } = await page.evaluate(inventory, ['main', { maxFontPx: 14, maxLen: 40 }]); const took = Date.now() - from;
      const own = items.filter((x) => /waffle/i.test(x.text)); assert.equal(own.length, 60); const { w, ms } = await page.evaluate(plainly, own.map((x) => x.key));
      assert.deepEqual(own.map((x) => x.w), w); assert.equal(await page.evaluate(() => document.body.children.length), before, 'nothing is left in the page');
      if (/:has/.test(css)) assert.ok(took < 3 * ms, `three widths a text the old way take ${Math.round(3 * ms)} ms, the whole inventory ${took} ms`);
      console.log(`✓ ${skill}: the widths of the page itself — ${what}`);
    } catch (e) { failed += 1; console.log(`✗ ${skill}: ${what}\n  ${e.message.slice(0, 600)}`); } finally { await page.close(); }
  }
} finally { await browser.close(); }
console.log(failed ? `content-inventory: ${failed} check(s) failed` : 'content-inventory: all checks passed'); process.exit(failed ? 1 : 0);
