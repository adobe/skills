#!/usr/bin/env node
// skills/reskin/scripts/test/parity-readability.test.mjs — text over images must stay readable: WCAG contrast, the
// large-text threshold, the verdict over sampled backgrounds, and the in-page probe against a fixture with white
// text on a pale photo, on a scrim and on a pale CSS background (skipped without playwright). Run: node <this file>.
import assert from 'node:assert/strict';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { contrast, minRatio, judgeContrast, probeReadability } from '../parity/readability.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const HERE = dirname(fileURLToPath(import.meta.url));

await check('contrast: white on black is 21:1', () => { assert.equal(contrast(1, 0), 21); });
await check('minRatio: 4.5 for body text; 3 for ≥ 24px or bold ≥ 18.66px', () => {
  assert.equal(minRatio({ fontSize: 16, fontWeight: '400' }), 4.5);
  assert.equal(minRatio({ fontSize: 20, fontWeight: '700' }), 3);
  assert.equal(minRatio({ fontSize: 24, fontWeight: '400' }), 3);
});
const sample = (bg, o = {}) => ({ text: 'Hello', color: 'rgb(255, 255, 255)', bgLuminances: new Array(100).fill(bg), fontSize: 16, fontWeight: '400', ...o });
await check('judgeContrast: white text over a pale image fails; over a dark one passes', () => {
  const f = judgeContrast([sample(0.95)]);
  assert.equal(f.length, 1); assert.equal(f[0].check, 'text-on-image'); assert.equal(f[0].blocking, true);
  assert.equal(judgeContrast([sample(0.05)]).length, 0);
});
await check('judgeContrast: judges the worst readable quarter, not the mean', () => {
  // three-quarters dark, a quarter and more pale: the pale part under white text is what a reader fails on
  const bg = [...new Array(60).fill(0.02), ...new Array(40).fill(0.9)];
  assert.equal(judgeContrast([sample(0, { bgLuminances: bg })]).length, 1);
});
await check('judgeContrast: dark text is judged against the darkest quarter', () => {
  const bg = [...new Array(60).fill(0.95), ...new Array(40).fill(0.03)];
  assert.equal(judgeContrast([sample(0, { color: 'rgb(0, 0, 0)', bgLuminances: bg })]).length, 1);
  assert.equal(judgeContrast([sample(0, { color: 'rgb(0, 0, 0)', bgLuminances: new Array(10).fill(0.95) })]).length, 0);
});

let playwrightOk = false;
try { await import('playwright'); playwrightOk = true; } catch { console.log('skip  probe against a page (playwright not importable here)'); }
if (playwrightOk) {
  await check('probeReadability: samples text over images only; flags the pale photo and pale CSS background, not the scrim', async () => {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      await page.goto(pathToFileURL(join(HERE, 'fixtures', 'parity', 'overlay.html')).href);
      const samples = await probeReadability(page);
      assert.deepEqual(samples.map((s) => s.text).sort(), ['White on a pale background image', 'White on a pale photo', 'White on a scrim']);
      const flagged = judgeContrast(samples).map((f) => f.firstText).sort();
      assert.deepEqual(flagged, ['White on a pale background image', 'White on a pale photo']);
      assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector('#pale h1')).color), 'rgb(255, 255, 255)', 'the probe restores the text colour');
      assert.equal(await page.evaluate(() => document.querySelector("#pale h1").getAttribute("style")), null, "no inline style left behind");
    } finally { await browser.close(); }
  });
  await check('probeReadability: skips text and images a closed accordion item does not draw', async () => {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const pale = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200" fill="#eee"/></svg>');
      await page.setContent(`<main><details><summary>First item</summary><div style="position:relative"><img src="${pale}" width="400" height="200"><p style="position:absolute;top:0;margin:0;color:#fff">Hidden white text</p></div></details>
        <h3 style="margin:0;color:#fff;background:transparent">Visible after</h3></main>`);
      const before = await page.evaluate(() => [...document.querySelectorAll('img, h3')].map((e) => Math.round(e.getBoundingClientRect().top)));
      assert.ok(before[0] <= before[1] + 20, `the hidden image's box overlaps the next heading (${before})`);
      assert.deepEqual((await probeReadability(page)).map((s) => s.text), []);
    } finally { await browser.close(); }
  });
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
