#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * capture-follow.mjs through check-once.mjs, with a real Chrome: a drawing and a header that stay in the window on the live page. The picture of a copy where
 * they stand is the same, so nothing else says it.
 *   node test/capture-follow.test.mjs
 */
import assert from 'node:assert/strict';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { followRepairs, followStep, onlyOurs, stoodStill } from '../capture-follow.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const f = (more) => ({ name: 'svg.kiss', text: '', x: 30, top: 100, w: 48, h: 60, from: 900, to: 5100, ...more });
assert.deepEqual(stoodStill({}, { stands: [f({ why: 'x' })] }), []); assert.deepEqual(stoodStill({ follows: [f()] }, {}), []); assert.deepEqual(stoodStill(null, null), []);
assert.deepEqual(stoodStill({ follows: [f()] }, { stands: [f({ why: 'nothing here has position: sticky or fixed' })] }), ['svg.kiss (48×60 at x 30) follows the reader on the live page from y 900 to 5100, ours stands: nothing here has position: sticky or fixed']);
assert.equal(onlyOurs({}, { follows: [f()] }), null); assert.equal(onlyOurs({ follows: [f({ top: 110 })] }, { follows: [f()] }), null); assert.match(onlyOurs({ follows: [] }, { follows: [f()] }), /^svg\.kiss follows the reader from y 900 to 5100: on the live page nothing does there/);
assert.equal(onlyOurs({ follows: [] }, { follows: [f({ to: 2400 })] }), null, 'the live page has steps of 300 px: a short stretch can be shorter there'); assert.deepEqual(followRepairs({ 360: { follows: 'a' }, 768: { follows: 'a' }, 1440: {} }), ['a']);

const LIVE = { styles: '.kiss{position:sticky;top:100px}header{position:sticky;top:0}' };
const ways = { // the styles of our copy
  same: LIVE.styles,
  cut: `${LIVE.styles}html,body{overflow-x:hidden}`,
  clip: `${LIVE.styles}html,body{overflow-x:clip}`,
  root: `${LIVE.styles}html{overflow-x:hidden}`, // the window takes it over: sticky holds
  plain: '.kiss{position:relative}header{position:relative}',
  short: `${LIVE.styles}.col{align-self:flex-start}`,
  fixed: '.kiss{position:sticky;top:100px}main{padding-top:60px}.top{transform:translateX(0)}header{position:fixed;top:0;left:0;right:0}', // a transform holds it
  other: '.kiss{position:sticky;top:100px}main{padding-top:60px}header{position:fixed;top:0;left:0;right:0}', // another way to the same thing
  extra: `${LIVE.styles}.note{position:sticky;top:200px}`,
};
const live = () => LIVE.styles;
const body = (css) => `<style>${css}</style><div class="top"><header><a href="/a">Our house</a> <a href="/b">All the stories</a></header><main><h1>Years</h1><div class="years"><div class="col"><svg class="kiss" width="48" height="60" viewBox="0 0 48 60"><path d="M0 60L24 0L48 60z" fill="#a33"/></svg></div>
  <div class="text">${[1, 2, 3, 4, 5].map((n) => `<p>The story of year ${n}</p>`).join('')}</div><div class="side"><b class="note">Written by the seaside in winter</b></div></div></main></div>`;
const t = await siteFixture('capture-follow', { slugs: Object.keys(ways), css: 'body{margin:0;font:16px/24px sans-serif;color:#222}header{height:60px;background:#dde;box-sizing:border-box;padding:18px 20px}h1{margin:0;height:200px}.years{display:flex}.col{width:80px}.text{width:180px}.text p{margin:0;height:1000px;background:linear-gradient(#e8eef7,#c8d4e7)}.side{width:100px}.kiss,.note{display:block}\n',
  body: (p, side) => body(side === 'live' ? live(p) : ways[p]) });
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); const why = (p) => t.record(p).reasons.join('\n');
await t.check('the live record names the drawing and the header, and how far they stay; one load a page', () => {
  const { follows } = JSON.parse(t.get('stardust/replica/gates/all-360/same/baseline.json')); assert.equal(follows.length, 2, JSON.stringify(follows)); const [h, k] = follows; assert.equal(t.loads.live, Object.keys(ways).length);
  assert.deepEqual([h.name, h.text, h.top, h.from], ['header', 'our house all the stories', 0, 0]); assert.ok(h.to > 4000, JSON.stringify(h)); assert.deepEqual([k.name, k.text, k.top, k.w, k.h], ['svg.kiss', '', 100, 48, 60]); assert.ok(k.from >= 160 && k.from <= 460 && k.to - k.from > 3500, JSON.stringify(k));
});
r = await t.run();
await t.check('a copy that follows passes, also where it does so in another way, with overflow: clip, or with an overflow that the window takes over', () => { for (const p of ['same', 'clip', 'root', 'other']) { assert.equal(t.record(p).pass, true, `${p}: ${why(p)}`); assert.equal(t.record(p).follows, undefined, p); } });
await t.check('an overflow on body: the picture is right, and it fails with that cause, for both', () => {
  assert.equal(t.record('cut').pass, false); assert.equal(t.record('cut').pixelPass, true, why('cut')); assert.equal(t.record('cut').reasons.length, 2, why('cut'));
  for (const x of ['header', 'svg\\.kiss']) assert.match(why('cut'), new RegExp(`${x} \\([^)]*\\) follows the reader on the live page from y \\d+ to \\d+, ours stands: overflow: hidden on body\\S* switches its position: sticky off`));
});
await t.check('no position at all, a box that ends with it, a transform around it: each cause by its name', () => {
  assert.match(why('plain'), /svg\.kiss [^\n]*ours stands: nothing here has position: sticky or fixed/); assert.match(why('plain'), /header [^\n]*ours stands: nothing here/);
  assert.match(why('short'), /svg\.kiss [^\n]*ours stands: its position: sticky ends with div\.col, which is hardly higher/); assert.doesNotMatch(why('short'), /header/);
  assert.match(why('fixed'), /header [^\n]*ours stands: a transform, filter or contain on div\.top makes its position: fixed stand/); assert.doesNotMatch(why('fixed'), /kiss/);
});
await t.check('what follows on ours only is a line to look at, no failure', () => { assert.equal(t.record('extra').pass, true, why('extra')); assert.match(r.out, /REPAIR extra — b\.note follows the reader from y \d+ to \d+: on the live page nothing does there/); assert.doesNotMatch(r.out, /REPAIR same/); });
await t.check('what a step costs on a page of 6,000 elements, 40 of them sticky', async () => {
  const b = await openBrowser({ mode: 'chrome' }); const c = await newContext(b, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage();
  await p.setContent(`<main>${Array.from({ length: 40 }, (_, i) => `<section style="height:500px"><b style="position:sticky;top:${i}px">Part ${i}</b>${'<div><i><a href="/x">word</a></i></div>'.repeat(50)}</section>`).join('')}</main>`);
  const ms = []; const n = await p.evaluate(() => document.querySelectorAll('*').length); for (let y = 0; y < 18000; y += 300) { await p.evaluate((to) => window.scrollTo(0, to), y); const from = performance.now(); await p.evaluate(followStep); ms.push(performance.now() - from); }
  await b.close(); ms.sort((x, y) => x - y); console.log(`  ${n} elements: ${ms[30].toFixed(1)} ms a step, at most ${ms.at(-1).toFixed(1)}`); assert.ok(ms[30] < 100, String(ms[30]));
});
const at = 'stardust/replica/gates/all-360/cut/baseline.json'; const old = JSON.parse(t.get(at)); delete old.follows; t.put(at, JSON.stringify(old)); t.put('content/cut.html', '<main><div>again</div></main>');
await t.check('a live record from before this says nothing about it', async () => { r = await t.run('--only', 'cut'); assert.equal(t.record('cut').pass, true, why('cut')); });
t.end();
