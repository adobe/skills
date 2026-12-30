#!/usr/bin/env node
/**
 * card-links.mjs in check-once.mjs: the picture of a card is in the card's link on the live page; ours stretches the title's link over the card and a positioned
 * box in between ends it: a line to repair, the page still passes. Without that box, or where the live picture leads nowhere too: silent. Real Chrome, local servers.
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { cardRepairs, deadPictures } from '../card-links.mjs';

const PIC = `<img alt="" width="200" height="100" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#357"/></svg>')}">`;
const CSS = 'body{margin:0;font:16px/1.4 sans-serif}main{height:900px;padding:20px}img{display:block}a{color:#123}.card{position:relative;width:200px;margin:0 0 20px}.text{height:40px}h2,p{margin:0;font:inherit;display:inline}.ours a::after{content:"";position:absolute;inset:0}.held{position:relative}.beyond a::after{inset:-100px 0 0}.half a::after{inset:-50px 0 0}.cut{overflow:hidden}.plain a::after{content:none}\n';
const words = (n, by) => (by ? `<h2><a href="/${n}">Card ${n}</a></h2><p>by <a href="/who">Ann</a></p>` : `<a href="/${n}">Card ${n}</a>`); // a link to the author does not end the card
const live = (n, linked, by) => `<div class="card">${linked ? `<a href="/${n}">${PIC}</a>` : PIC}<div class="text">${words(n, by)}</div></div>`;
const ours = (n, held) => `<div class="card ours">${PIC}<div class="text ${held}">${words(n, held === 'plain')}</div></div>`;
// what stands between the link and the card: a box that ends the layer, a layer that reaches out of that box over the card, one that covers half of the picture, one that is cut, no layer
const OURS = { ends: ['held', 'held'], covers: ['', 'held beyond'], none: ['held', 'held'], part: ['held half', 'held beyond cut'], plain: ['plain', 'plain'] };
const t = await siteFixture('card-links', { slugs: Object.keys(OURS), css: CSS, body: (p, side) => `<main>${[1, 2].map((n) => (side === 'live' ? live(n, p !== 'none', p === 'plain') : ours(n, OURS[p][n - 1]))).join('')}</main>` });
if (!t) process.exit(0);
await t.check('the lines: one for each layer and the box that ends it, with the widths and the cards', () => {
  const c = (text) => ({ text, layer: 'a::after', by: 'div.held', href: 'x' }); const lines = cardRepairs({ 360: { cards: [c('One')] }, 768: { cards: ['One', 'Two', 'Three', 'Four'].map(c) }, 1440: {} });
  assert.equal(lines.length, 1); assert.match(lines[0], /^360, 768: the picture of 4 cards leads nowhere, [^\n]*"One", "Two", "Three" and 1 more\. The layer a::after ends at div\.held/);
  assert.deepEqual(deadPictures([], null, {}), []); assert.match(cardRepairs({ 360: { cards: [{ ...c('One'), part: 40 }] } })[0], /^360: the link covers only a part \(40 %\) of the picture of a card, /);
});
await t.check('the box between ends the layer: named, and the page passes; a layer over the whole card, also one that reaches out of its box, or a live picture without a link: nothing', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 0, r.out);
  assert.match(r.out, /REPAIR ends — 360: the picture of 2 cards leads nowhere, [^\n]*"Card 1", "Card 2"\. The layer a::after ends at div\.text\.held/); assert.doesNotMatch(r.out, /REPAIR (covers|none) /);
  assert.match(r.out, /REPAIR plain — 360: the picture of 2 cards leads nowhere, [^\n]*The link is as large as its words/); assert.deepEqual(t.record('part').cards.map((c) => [c.text, c.part]), [['Card 1', 50], ['Card 2', 0]]);
  assert.equal(t.record('ends').cards.length, 2); assert.equal(t.record('ends').pass, true); assert.equal(t.record('covers').cards, undefined); assert.equal(t.record('none').cards, undefined);
});
t.end();
