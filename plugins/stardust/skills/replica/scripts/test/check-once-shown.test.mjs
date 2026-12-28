#!/usr/bin/env node
/**
 * check-once.mjs: a text a visitor sees on the live page has to be one a visitor sees on ours, at that width. What our page only holds (not
 * displayed, see-through, folded shut, beside the page) does not count; what is closed on both sides is asked by using it. Real Chrome, local
 * servers. Run: node check-once-shown.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const CARD = (n, how = '') => `<li style="height:90px;${how}"><a href="/same">Card number ${n}</a> <span>told by Alex ${n}</span></li>`; const cards = (last) => `<ul>${[1, 2].map((n) => CARD(n)).join('')}${CARD(3, last)}</ul>`;
const MENU = '<nav hidden><a href="/same">The long guide to boats</a></nav>'; const FOLD = (text, open) => `<button aria-expanded="false" onclick="const p=this.nextElementSibling;const o=this.getAttribute('aria-expanded')!=='true';this.setAttribute('aria-expanded',o);p.${open}">When is it open?</button>${text}`;
const NONE = 'hidden=!o'; const HIGH = "style.height=o?'auto':'0'"; const answer = (attrs, text = 'Every day from nine to five.') => `<div ${attrs}><p>${text}</p></div>`;
const LONG = 'A long text that is cut after its second line because the card has no room for more of it, on the live page and on ours, word for word the same.';
const pages = { // ours is `build` where it differs
  gone: { live: cards(''), build: cards('display:none') }, clear: { live: cards(''), build: cards('opacity:0') }, folded: { live: cards(''), build: cards('height:0;overflow:hidden') }, beside: { live: cards(''), build: cards('position:absolute;left:-900px') }, unseen: { live: cards(''), build: cards('visibility:hidden') },
  menu: { live: `${MENU}<h2>The long guide to boats</h2>`, build: `${MENU}<h2>&nbsp;</h2>` },
  answer: { live: FOLD(answer('hidden'), NONE) }, answer2: { live: FOLD(answer('style="height:0;overflow:hidden"'), HIGH) }, // closed on both sides
  lost: { live: FOLD(answer('hidden'), NONE), build: FOLD(answer('hidden', 'Ask us.'), NONE) }, // closed on both sides, and ours says something else
  clamp: { live: `<p style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;width:300px">${LONG}</p><p style="width:200px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${LONG}</p>`, build: `<p style="display:-webkit-box;-webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden;width:300px">${LONG.replace('because the card', 'because <em style="font-style:normal">the card</em>').replace('word for word', '<span>word for word</span>')}</p><p style="width:200px;overflow:hidden;white-space:nowrap;text-overflow:ellipsis">${LONG}</p>` },
  same: { live: '<h2>Our Boats</h2><div style="overflow:hidden;height:0"><p style="position:fixed;bottom:0;left:0;margin:0">Call us today</p></div><p><b>Visit</b><b>Harbour</b></p><p>Read more<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)"> about the harbour</span></p>', build: '<h2 style="text-transform:none">Our <span style="display:contents">Boats</span></h2><p style="position:fixed;bottom:0;left:0;margin:0">Call us today</p><p><b>Visit</b><b>Harbour</b></p><p>Read more<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)"> about the harbour</span></p>' },
  shadow: { live: '<p>Open until late</p><p>Bring a coat</p>', build: '<x-a><template shadowrootmode="open"><p>Open until late</p><slot></slot></template><p>Bring a coat</p></x-a>' },
};
const t = await siteFixture('check-once-shown', { slugs: Object.keys(pages), css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{min-height:3000px;background:#e8eef7}ul{margin:0;padding:0;list-style:none}h2{margin:0;height:24px}\n', body: (p, side) => `<main><h1>Page ${p}</h1>${(side === 'build' && pages[p].build) || pages[p].live}</main>` });
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 2, r.out); const why = (p) => t.record(p).reasons.join('; '); const HELD = 'it is in our page, but a visitor does not see it at this width';
for (const p of ['gone', 'clear', 'folded', 'beside', 'unseen']) await t.check(`a card that our page holds and does not show (${p}): its text and its link are missing`, () => { const x = t.record(p); assert.equal(x.pass, false); const all = x.missing.map((m) => m.text.toLowerCase()); assert.ok(all.some((m) => /card number 3/.test(m)), JSON.stringify(x)); assert.ok(x.missing.every((m) => m.held && /3/.test(m.text)), JSON.stringify(x.missing)); assert.ok(why(p).includes(HELD), why(p)); });
await t.check('a headline that stands only in our closed menu is missing', () => { assert.match(why('menu').toLowerCase(), /missing text 1: "the long guide to boats" \(it is in our page/); });
for (const p of ['answer', 'answer2']) await t.check(`an answer that is closed on both sides is not asked for, and is used (${p})`, () => { assert.equal(t.record(p).pass, true, why(p)); assert.equal(t.record(p).actions.used, 1); });
await t.check('closed on both sides and another text on ours: using it finds that', () => { assert.equal(t.record('lost').pass, false); assert.deepEqual(t.record('lost').missing, []); assert.match(why('lost'), /action "When is it open\?" words missing: [^;]*every day from nine to five/i); });
for (const p of ['clamp', 'same', 'shadow']) await t.check(`the same words, ${{ clamp: 'cut by their box on both sides', same: 'in other elements, for screen readers, and fixed outside a box of no height', shadow: 'in an open shadow root and its slot' }[p]}: nothing is missing`, () => { const x = t.record(p); assert.deepEqual(x.missing, [], why(p)); assert.deepEqual((x.content || []).filter((c) => c.kind !== 'cut'), [], why(p)); });
t.end();
