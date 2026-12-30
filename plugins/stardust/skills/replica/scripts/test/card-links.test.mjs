#!/usr/bin/env node
/**
 * card-links.mjs in check-once.mjs: the picture of a card is in the card's link on the live page; ours stretches the title's link over the card and a positioned
 * box in between ends it: a line to repair, the page still passes. Without that box, or where the live picture leads nowhere too: silent. Real Chrome, local servers.
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { cardRepairs, deadPictures } from '../card-links.mjs';

const PIC = `<img alt="" width="200" height="100" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#357"/></svg>')}">`;
const CSS = 'body{margin:0;font:16px/1.4 sans-serif}main{height:900px;padding:20px}img{display:block}a{color:#123}.card{position:relative;width:200px;margin:0 0 20px}.text{height:40px}.ours a::after{content:"";position:absolute;inset:0}.held{position:relative}\n';
const live = (n, linked) => `<div class="card">${linked ? `<a href="/${n}">${PIC}</a>` : PIC}<div class="text"><a href="/${n}">Card ${n}</a></div></div>`;
const ours = (n, held) => `<div class="card ours">${PIC}<div class="text${held ? ' held' : ''}"><a href="/${n}">Card ${n}</a></div></div>`;
const t = await siteFixture('card-links', { slugs: ['ends', 'covers', 'none'], css: CSS, body: (p, side) => `<main>${[1, 2].map((n) => (side === 'live' ? live(n, p !== 'none') : ours(n, p !== 'covers'))).join('')}</main>` });
if (!t) process.exit(0);
await t.check('the lines: one for each layer and the box that ends it, with the widths and the cards', () => {
  const c = (text) => ({ text, layer: 'a::after', by: 'div.held', href: 'x' }); const lines = cardRepairs({ 360: { cards: [c('One')] }, 768: { cards: ['One', 'Two', 'Three', 'Four'].map(c) }, 1440: {} });
  assert.equal(lines.length, 1); assert.match(lines[0], /^360, 768: the picture of 4 cards leads nowhere, [^\n]*"One", "Two", "Three" and 1 more\. The layer a::after ends at div\.held/);
  assert.deepEqual(deadPictures([], null, {}), []);
});
await t.check('the box between ends the layer: named, and the page passes; a layer over the whole card, or a live picture without a link: nothing', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 0, r.out);
  assert.match(r.out, /REPAIR ends — 360: the picture of 2 cards leads nowhere, [^\n]*"Card 1", "Card 2"\. The layer a::after ends at div\.text\.held/); assert.doesNotMatch(r.out, /REPAIR (covers|none) /);
  assert.equal(t.record('ends').cards.length, 2); assert.equal(t.record('ends').pass, true); assert.equal(t.record('covers').cards, undefined); assert.equal(t.record('none').cards, undefined);
});
t.end();
