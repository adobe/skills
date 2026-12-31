#!/usr/bin/env node
/**
 * card-links.mjs in check-once.mjs: the picture of a card is in the card's link on the live page; ours stretches the title's link over the card and a positioned
 * box in between ends it: a line to repair, the page still passes. What lies over the layer (an arrow with a mask, a positioned picture) fails it, once a press there did nothing. Without that box, or where the live picture leads nowhere too: silent. Real Chrome, local servers.
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { cardRepairs, deadPictures, overFaults, overLine, overRepairs } from '../card-links.mjs';

const PIC = `<img alt="" width="200" height="100" src="data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="200" height="100"><rect width="200" height="100" fill="#357"/></svg>')}">`;
const CSS = 'body{margin:0;font:16px/1.4 sans-serif}main{height:900px;padding:20px}img{display:block}a{color:#123}.card{position:relative;width:200px;margin:0 0 20px}.text{height:40px}h2,p{margin:0;font:inherit;display:inline}.ours a::after{content:"";position:absolute;inset:0}.held{position:relative}.beyond a::after{inset:-100px 0 0}.half a::after{inset:-50px 0 0}.cut{overflow:hidden}.plain a::after{content:none}.tile{position:relative;width:200px;height:80px;margin:0 0 20px}.tile a::after{content:"";position:absolute;inset:0}.tile .mark{position:static;display:block;width:20px;height:20px;padding:0;border:0;background:#357}.masked{mask:linear-gradient(#000,#000)}.through{pointer-events:none}.points{cursor:pointer}\n';
const words = (n, by) => (by ? `<h2><a href="/${n}">Card ${n}</a></h2><p>by <a href="/who">Ann</a></p>` : `<a href="/${n}">Card ${n}</a>`); // a link to the author does not end the card
const live = (n, linked, by) => `<div class="card">${linked ? `<a href="/${n}">${PIC}</a>` : PIC}<div class="text">${words(n, by)}</div></div>`;
const ours = (n, held) => `<div class="card ours">${PIC}<div class="text ${held}">${words(n, held === 'plain')}</div></div>`;
// what stands between the link and the card: a box that ends the layer, a layer that reaches out of that box over the card, one that covers half of the picture, one that is cut, no layer
const OVER = ['over', 'clean', 'shut', 'script'];
const small = (n, more) => `<div class="tile"><h2><a href="/${n}">Tile ${n}</a></h2><p class="says">words of it</p>${more === ' script' ? '<script>document.currentScript.parentElement.onclick = (e) => { location.href = e.currentTarget.querySelector("a").href; }</script>' : ''}<span class="mark${more}"></span></div>`; const overs = (p) => `<main${p === 'shut' ? ' inert' : ''}>${p === 'script' ? small(1, ' script').replace('class="mark script', 'class="mark masked') : p === 'over' ? `${[1, 2, 3].map((n) => small(n, ` masked icon-${n}`)).join('')}<div class="tile wide"><h2><a href="/4">Tile 4</a></h2><div class="held"><p>lifted</p></div></div>` : small(1, ' masked through') + small(2, '') + small(3, ' masked own').replace('<span', '<button').replace('</span>', '</button>') + small(4, ' masked points')}</main>`;
// no link around the live picture: a script opens the card and the page shows the hand (`hand`); in `two` such a card holds two addresses, nobody knows which one opens
const HAND = { hand: ['held', 'held'], two: ['held', 'held'] }; const handed = (n, two) => `<div class="card" style="cursor:pointer" onclick="location.href='/${n}'">${PIC}<div class="text">${words(n, false)}${two ? ' <a href="/who">Ann</a>' : ''}</div></div>`;
const OURS = { ...HAND,  ends: ['held', 'held'], covers: ['', 'held beyond'], none: ['held', 'held'], part: ['held half', 'held beyond cut'], plain: ['plain', 'plain'] };
const t = await siteFixture('card-links', { slugs: [...Object.keys(OURS), ...OVER], css: CSS, body: (p, side) => OVER.includes(p) ? overs(p) : `<main>${[1, 2].map((n) => (side === 'live' ? HAND[p] ? handed(n, p === 'two') : live(n, p !== 'none', p === 'plain') : ours(n, OURS[p][n - 1]))).join('')}</main>` });
if (!t) process.exit(0);
await t.check('the lines: one for each layer and the box that ends it, with the widths and the cards', () => {
  const c = (text) => ({ text, layer: 'a::after', by: 'div.held', href: 'x' }); const lines = cardRepairs({ 360: { cards: [c('One')] }, 768: { cards: ['One', 'Two', 'Three', 'Four'].map(c) }, 1440: {} });
  assert.equal(lines.length, 1); assert.match(lines[0], /^360, 768: the picture of 4 cards leads nowhere, [^\n]*"One", "Two", "Three" and 1 more\. The layer a::after ends at div\.held/);
  assert.deepEqual(deadPictures([], null, {}), []); assert.match(cardRepairs({ 360: { cards: [{ ...c('One'), part: 40 }] } })[0], /^360: the link covers only a part \(40 %\) of the picture of a card, /);
});
let told = '';
await t.check('the box between ends the layer: named, and the page passes; a layer over the whole card, also one that reaches out of its box, or a live picture without a link: nothing', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.notEqual(r.code, 0); told = r.out;
  assert.match(r.out, /REPAIR ends — 360: the picture of 2 cards leads nowhere, [^\n]*"Card 1", "Card 2"\. The layer a::after ends at div\.text\.held/); assert.doesNotMatch(r.out, /REPAIR (covers|none) /);
  assert.match(r.out, /REPAIR plain — 360: the picture of 2 cards leads nowhere, [^\n]*The link is as large as its words/); assert.deepEqual(t.record('part').cards.map((c) => [c.text, c.part]), [['Card 1', 50], ['Card 2', 0]]);
  assert.equal(t.record('ends').cards.length, 2); assert.equal(t.record('ends').pass, true); assert.match(r.out, /REPAIR hand — 360: the picture of 2 cards leads nowhere, on the live page it opens [^\n]*"Card 1", "Card 2"/); assert.equal(t.record('hand').pass, true); assert.equal(t.record('two').cards, undefined); assert.equal(t.record('covers').cards, undefined); assert.equal(t.record('none').cards, undefined);
});
await t.check('what lies over the link of a card: one line for a kind of card and what lies there; not what lets the press through, has a use of its own or lies under the layer', async () => {
  const over = t.record('over').above; assert.equal(t.record('over').pass, false); assert.deepEqual(over.places.map((p) => [p.text, p.what, p.why, p.said]), [['Tile 1', 'span.mark.masked', 'mask', 'nothing'], ['Tile 2', 'span.mark.masked', 'mask', 'nothing'], ['Tile 3', 'span.mark.masked', 'mask', 'nothing'], ['Tile 4', 'div.held', 'position: relative', 'nothing']]); assert.deepEqual(over.kinds, { 'div.tile': [3, 3], 'div.tile.wide': [1, 1] });
  const lines = t.record('over').reasons; assert.equal(lines.length, 2, String(lines)); assert.match(lines[0], /^a press on span\.mark does nothing in 3 cards \(div\.tile\): "Tile 1", "Tile 2", "Tile 3"\. [^\n]*\(a::after\) and this lies over it \(mask\)/); assert.match(told, /✗ over — 360: a press on span\.mark/); assert.doesNotMatch(told, /REPAIR over/);
  assert.deepEqual([t.record('script').pass, t.record('script').above.places.map((p) => p.said)], [true, ['answers']], 'a script on the whole card answers');
  const one = { places: over.places.map(({ said, ...p }) => p) }; assert.deepEqual(overFaults({ 360: { above: one } }), {}); assert.match(overRepairs({ 360: { above: one }, 768: { above: one } })[0], /^360, 768: a press on span\.mark [^\n]*Nobody pressed it/); assert.deepEqual(overRepairs({ 360: { above: over } }), []);
  assert.deepEqual(Object.entries(overFaults({ 360: { above: over }, 768: { above: one } })).map(([w, l]) => [w, l.length]), [['360', 2], ['768', 2]], 'pressed at one width, a fault at each');
  const clean = t.record('clean').above; assert.deepEqual([clean.cards, clean.places], [4, []]); assert.ok(clean.asked > 100);
});
await t.check('how much was asked stands in the result: cards without an answer are named, nothing asked does not read as nothing wrong', () => {
  const shut = t.record('shut').above; assert.deepEqual([shut.cards, shut.asked], [4, 0]); assert.match(overLine([t.file('shut')].map((r) => ({ slug: 'shut', widths: r.widths }))), /: 4, asked at 0 points, [^\n]*NEVER ASKED, look at them by hand: div\.tile \(4\); NO ANSWER AT ALL on shut 360/);
  assert.equal(overLine([{ slug: 'a', widths: { 360: { above: { cards: 0, asked: 0, places: [] } }, 768: {} } }]), null); assert.match(overLine([{ slug: 'a', widths: { 360: { above: { cards: 0, asked: 0, places: [], failed: true } } } }]), /NO ANSWER AT ALL on a 360/);
  assert.match(overLine([{ slug: 'a', widths: { 360: { above: { cards: 5, asked: 90, kinds: { li: [5, 3] }, places: [] } } } }]), /^Cards with a link stretched over them, all pages and widths: 5, asked at 90 points, a press does nothing at 0 places; 2 gave no answer, outside the window or under something, each like one that did$/);
});
t.end();
