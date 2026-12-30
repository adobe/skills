#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * A large drawing that shows nothing in the live picture is not seen: a visitor's computer may draw it. It is looked at twice, named, and the page does not pass on it; one that
 * starts late, a small one, a covered or hidden one, and one that is drawn, are not named. Real Chrome.   node test/check-once-empty-drawing.test.mjs
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { emptyProblems, measureDrawings } from '../capture-moves.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

assert.deepEqual([emptyProblems(undefined), emptyProblems([])], [[], []]); assert.match(emptyProblems([{ name: 'canvas.wave', at: [0, 900, 320, 240] }])[0].text, /^the drawing at y 900 \(canvas\.wave, 320×240\) is empty .*NOT SEEN/);
const canvas = (id, js = '', style = '', [w, h] = [320, 240]) => `<canvas id="${id}" class="${id}" width="${w}" height="${h}" style="display:block;${style}"></canvas>${js ? `<script>{const g=${id}.getContext('2d');g.fillStyle='#64c';${js}}</script>` : ''}`; const LINES = 'for(let i=0;i<320;i+=8)g.fillRect(i,0,4,240)';
const body = { full: canvas('full', `${LINES}`), bare: `<h1>Waves</h1>${canvas('bare')}<p>Below</p>` };
const t = await siteFixture('check-once-empty-drawing', { slugs: ['full', 'bare'], css: 'body{margin:0;font:16px/24px sans-serif}main{height:900px}\n', body: (p) => `<main>${body[p]}</main>` }); if (!t) process.exit(0);
const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); const { PNG } = createRequire(import.meta.url)('pngjs');
await t.check('which of eight drawings are not seen', async () => {
  const b = await openBrowser(); try {
    const page = await (await newContext(b, { viewport: { width: 1440, height: 900 } })).newPage(); const at = (n) => `position:absolute;left:${(n % 4) * 350}px;top:${n < 4 ? 20 : 300}px`;
    await page.setContent(`<body style="margin:0">${canvas('drawn', LINES, at(0))}${canvas('empty', '', at(1))}${canvas('faint', 'g.fillStyle="rgba(100,60,200,.01)";g.fillRect(0,0,320,240)', at(2))}${canvas('late', `setTimeout(()=>{${LINES}},4000)`, at(3))}${canvas('small', '', at(4), [160, 120])}${canvas('covered', '', at(5))}<div style="${at(5)};width:320px;height:240px;background:#fc0"></div>${canvas('hidden', '', `${at(6)};opacity:0`)}${canvas('dot', 'g.fillRect(9,9,5,5)', at(7))}`);
    const r = await measureDrawings(page, { shot: async () => PNG.sync.read(await page.screenshot()), vh: 900 }); assert.deepEqual(r.empty.map((x) => x.name.replace(/.*\./, '')).sort(), ['dot', 'empty', 'faint']); assert.deepEqual(r.empty.find((x) => /empty/.test(x.name)).at, [350, 20, 320, 240]);
    await page.setContent(`<body style="margin:0"><div style="height:2000px"></div><div id="l" style="height:900px"></div><script>new IntersectionObserver(([e],o)=>{if(!e.isIntersecting)return;o.disconnect();setTimeout(()=>{l.innerHTML='<canvas class="wave" width="320" height="240"></canvas>'},300)}).observe(l)</script><div style="height:900px">${canvas('first', LINES)}</div>`);
    const late = await measureDrawings(page, { shot: async () => PNG.sync.read(await page.screenshot()), vh: 900 }); assert.deepEqual(late.empty.map((x) => x.name), ['canvas.wave'], 'one that is put in once its place was in view');
  } finally { await b.close(); }
});
const freeze = await t.freeze(); const base = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`));
await t.check('the freeze says it, and the live picture keeps it', () => { assert.equal(freeze.code, 0, freeze.out); assert.deepEqual([base('full').empty, base('bare').empty.map((x) => x.name)], [[], ['canvas#bare.bare']]); });
await t.check('the page with the empty place does not pass, the other one does', async () => { const r = await t.run(); assert.notEqual(r.code, 0); assert.match(r.out, /NOT SEEN/); assert.deepEqual([t.record('full').pass, t.record('bare').pass], [true, false], r.out); });
await t.end();
