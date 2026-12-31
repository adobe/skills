#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** check-once.mjs says which photos of ours came smaller than the live page's: REPAIR, and the page passes. Real Chrome, local servers.   node check-once-pictures.test.mjs */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { siteFixture } from './lib/check-fixture.mjs';

let PNG; try { ({ PNG } = createRequire(import.meta.url)('pngjs')); } catch { console.log('skip  check-once-pictures (pngjs not importable from the scripts dir)'); process.exit(0); }
const flat = (width) => { const p = new PNG({ width, height: width / 2 }); for (let i = 0; i < p.data.length; i += 4) p.data.set([90, 140, 190, 255], i); return PNG.sync.write(p); };
const files = Object.fromEntries([120, 750, 1200, 2000, 2400].map((w) => [`p-${w}.png`, flat(w)]));
let asked = 750; let fourth = 750; // what our blocks ask for
const img = (w, name, box, more = '') => `<section><img src="/p-${w}.png" alt="${name}" style="${box}" ${more}></section>`; const BIG = 'width:300px;height:150px';
const t = await siteFixture('check-once-pictures', { slugs: ['news'], files, css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box}img{display:block}\n', body: (p, side) => {
  const own = side === 'live'; const lazy = own ? '' : 'loading="lazy"';
  return `<h1>News of the village</h1>${img(own ? 2400 : 1200, 'the first large one', BIG)}${img(own ? 2400 : asked, 'a card', BIG, lazy)}${img(own ? 1200 : 120, 'a face', 'width:60px;height:30px', lazy)}<div class="cards block" data-block-name="cards">${img(own ? 750 : fourth, 'as good as live', BIG, lazy)}</div><p>The end of it</p>`;
} });
if (!t) process.exit(0);
await t.check('the card is named with both widths and fails nothing; not the small face, or one as good as the live page\'s', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal(t.record('news').pass, true, r.out);
  const lines = r.out.split('\n').filter((l) => l.startsWith('REPAIR')); assert.equal(lines.length, 1, r.out); assert.match(lines[0], /^REPAIR news — photo \/p-2400\.png: ours has 750 px, the live page's 2400 \(at 360\)\. Ask for 1200 \(SKILL\.md\): \/p-750\.png$/); assert.match(r.out, /1 line\(s\) to REPAIR: they fail no page/);
  assert.match(t.get('stardust/replica/gates/check/summary.md'), /^REPAIR news — photo/m);
});
await t.check('asked again without a change it still says so', async () => { const r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal((r.out.match(/^REPAIR/gm) || []).length, 1, r.out); });
await t.check('a card that asks for 1200 is none', async () => { asked = 1200; t.put('content/news.html', '<main><div>news, changed</div></main>'); const r = await t.run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /REPAIR/); assert.deepEqual(t.record('news').pictures.soft, []); });
await t.check('a photo from a file twice as wide as the live page\'s, or wider: one line with the block it stands in, on a page that passes', async () => {
  fourth = 2000; t.put('content/news.html', '<main><div>news, wide</div></main>'); let r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal(t.record('news').pass, true, r.out);
  const lines = r.out.split('\n').filter((l) => l.startsWith('REPAIR')); assert.equal(lines.length, 1, r.out); assert.match(lines[0], /1 photo on 1 page from a file at least twice as wide as the live page's: block cards \(1\).*The widest: \/p-750\.png on news at 360, 750 px there, 2000 here/);
  fourth = 750; t.put('content/news.html', '<main><div>news, wide no more</div></main>'); r = await t.run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /REPAIR/);
});
await t.check('a page that fails for the pixels of a picture: the hint stands in that reason, and only there', async () => {
  assert.doesNotMatch(t.get('stardust/replica/gates/check/summary.md'), /the copies can be one cause/); asked = 750; t.put('styles/styles.css', `${t.get('styles/styles.css')}img[alt="a card"]{opacity:.5}`); t.put('content/news.html', '<main><div>news, changed again</div></main>'); const r = await t.run();
  assert.equal(r.code, 2, r.out); const x = t.record('news').reasons.filter((y) => y.includes('the copies can be one cause')); assert.equal(x.length, 1, JSON.stringify(t.record('news').reasons)); assert.match(x[0], /^pixel [\d.]+% > 1%.*2400 px wide there, 750 here, in a place of 300 px/);
});
t.end();
