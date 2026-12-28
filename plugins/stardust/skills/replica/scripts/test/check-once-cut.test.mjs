#!/usr/bin/env node
/**
 * check-once.mjs reports every text a visitor of the build cannot get to, also when less than half of it is cut off, and none that the
 * live page cuts off in the same way or that a box scrolls to; and text drawn with another font smoothing. Real Chrome, local servers. Run: node check-once-cut.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = `body{margin:0;font:16px/1.5 sans-serif}section{min-height:400px;padding:20px;box-sizing:border-box;background:#e8eef7}p{margin:0}
.line{white-space:nowrap}.build.edge main,.build.scroller main{overflow-x:clip}.build .box{overflow-x:auto;margin-right:-20px}.same .line{overflow:hidden;width:200px}.build .card{height:72px;overflow:hidden}.live.soft,.menu .shut{-webkit-font-smoothing:antialiased}.shut{position:absolute;top:0;left:0;width:200px}.shut.a{visibility:hidden}.shut.b{opacity:0}.shut.c{left:-300px}.shut.d{width:1px;height:1px;overflow:hidden}\n`;
const long = 'A line that is a little too long: hello@example.com'; const lines = ['First line of the card', 'second line of it', 'third line of it', 'and the fourth line'];
const body = { edge: `<p class="line">${long}</p>`, scroller: `<div class="box"><p class="line">${long}</p></div>`, same: `<p class="line">${long}</p>`, card: `<div class="card"><p>${lines.join('<br>')}</p></div>`, soft: '<p>The live page draws this text with thinner edges</p>', menu: '<p>A short page</p>' };
const shut = ['a', 'b', 'c', 'd'].map((c) => `<p class="shut ${c}">A closed menu with many more words than the page itself</p>`).join('');
const t = await siteFixture('check-once-cut', { slugs: Object.keys(body), css: CSS, body: (p, side) => `<main><section>${body[p]}</section></main>${p === 'menu' && side === 'build' ? shut : ''}` });
if (!t) process.exit(0);
const cut = (p) => t.record(p).content.filter((x) => x.kind === 'cut');
await t.check('the end of a line past the edge of a box that hides it: reported with its px, where the live page scrolls to it', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 2, r.out);
  const [x] = cut('edge'); assert.ok(x, r.out); assert.match(x.px, /^\d+ px at the side$/); assert.ok(parseInt(x.px, 10) < 190, `less than half: ${x.px}`); assert.match(t.record('edge').reasons.join(), /text cut off: "a line that is a little too long: hello@example\.com" \(\d+ px at the side: let it wrap, or scroll/);
});
await t.check('in a box of its own that scrolls, inside one that hides: not reported, the page passes', async () => { assert.deepEqual(cut('scroller'), []); assert.equal(t.record('scroller').pass, true, JSON.stringify(t.record('scroller'))); });
await t.check('cut off in the same way on the live page: not reported, the page passes', async () => { assert.deepEqual(cut('same'), []); assert.equal(t.record('same').pass, true, JSON.stringify(t.record('same'))); });
await t.check('the last line of a card that is too low: reported', async () => { assert.ok(cut('card').some((x) => /fourth/.test(x.text)), JSON.stringify(t.record('card'))); });
await t.check('text that a Mac draws with other edges than on the live page: reported by the value, whatever this machine draws', async () => { assert.match(t.record('soft').reasons.join(), /-webkit-font-smoothing: antialiased is on 100 % of the live page's text and on 0 % of ours/); assert.ok(['edge', 'same'].every((p) => !/smoothing/.test(JSON.stringify(t.record(p))))); });
await t.check('a closed menu on our side only, with another value: nobody sees its text, it is not counted', async () => { assert.equal(t.record('menu').pct !== null, true); assert.doesNotMatch(JSON.stringify(t.record('menu')), /smoothing/); });
t.end();
