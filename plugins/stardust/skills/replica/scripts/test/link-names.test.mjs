#!/usr/bin/env node
/**
 * link-names.mjs in check-once.mjs: a link without words of its own (a whole card, a picture, an icon) has to lead where the live page's does. It is found by its accessible
 * name, else by the heading of its card; one without a partner is named and fails nothing. Real Chrome, local servers.
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { asksStill, linksOf, targetsApart, wordless, wordlessLine } from '../link-names.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}main{height:600px;padding:20px}h1,h2{margin:0;font:inherit}.c{position:relative;height:60px}.c a{position:absolute;inset:0}';
const card = (h, to) => `<div class="c"><h2>${h}</h2><a href="${to}"></a></div>`;
const LIVE = { same: card('Boats', '/boats') + card('Trains', '/trains'), wrong: card('Boats', '/boats') + card('Trains', '/trains'), named: '<a href="/map" aria-label="Open the map"><b>+</b></a>', gone: card('Our map', '/map') };
const OURS = { same: '<div class="c"><h2><a href="/boats">Boats</a></h2></div>' + card('Trains', '/trains'), wrong: card('Boats', '/trains') + card('Trains', '/trains'), named: '<a href="/plan" aria-label="Open the map"><b>+</b></a>', gone: '<div class="c"><h2>Our map</h2></div>' };
const t = await siteFixture('link-names', { slugs: Object.keys(LIVE), css: CSS, body: (p, side) => `<main><h1>Page ${p}</h1>${(side === 'live' ? LIVE : OURS)[p]}<p>Words of the page</p></main>` });
if (!t) process.exit(0);
const a = (href, attrs, ...kids) => ['a', { href, ...attrs }, 0, ...kids]; const h = (x) => ['h3', null, 0, x]; const div = (...k) => ['div', null, 0, ...k];
const apart = (live, ours) => targetsApart(linksOf(live), linksOf(ours), { same: (x, y) => x === y, say: (x) => x });
await t.check('what a link is known by: its own words, its name in the order a browser takes it, the heading of its card', () => {
  const tree = div(['b', { id: 'n' }, 0, 'By number'], a('/1', { 'aria-labelledby': 'n', title: 'Tip' }), a('/2', {}, ['img', { alt: 'A boat' }, 0]), a('/3', {}, ['svg', null, 0, ['title', null, 0, 'Search']]), a('/4', { title: 'Tip' }), a('/5', { 'aria-label': 'Go' }, 'Words'));
  assert.deepEqual(linksOf(tree).map((l) => [l.words, l.name]), [['', 'by number'], ['', 'a boat'], ['', 'search'], ['', 'tip'], ['words', 'go']]); assert.deepEqual(linksOf(undefined), []);
  assert.deepEqual(linksOf(div(div(h('One'), a('/1')), div(h('Two'), a('/2')))).map((l) => l.heads), [['one'], ['two']]);
  assert.deepEqual(linksOf(div(h('One'), a('/1'), h('Two'), a('/2'))).map((l) => l.heads), [[], []], 'whose heading it is cannot be told'); assert.deepEqual(wordless(linksOf(['div', { class: 'x gm-style' }, 0, div(a('https://maps.example/', { title: 'Open in the map' }))])), [], 'the map maker\'s own'); assert.deepEqual(wordless(linksOf(div(a('#'), a('javascript:void(0)')))), []);
});
await t.check('a card with a kicker over its title: by the heading that no other card has', () => {
  const live = div(div(h('Our journeys'), h('Boats'), a('/boats')), div(h('Our journeys'), h('Trains'), a('/trains'))); assert.deepEqual(wordless(linksOf(live)).map((l) => l.key), ['boats', 'trains']);
  assert.deepEqual(apart(live, live), { of: 2, wrong: [], alone: [] }); assert.deepEqual(apart(live, div(a('/boats', {}, 'Boats'), a('/boats', {}, 'Trains'))).wrong, [{ text: 'trains', live: '/trains', build: '/boats' }]);
});
await t.check('any partner that leads there is enough; none at all is named; a link with words is not asked here', () => {
  const live = div(a('/x', { 'aria-label': 'Open' }), a('/y', {}, 'Words')); assert.deepEqual(apart(live, div(a('/z', {}, 'Open'), a('/x', { title: 'Open' }))).wrong, []); assert.deepEqual(apart(live, div(a('/z', {}, 'Other'))), { of: 1, wrong: [], alone: ['open'] });
  const there = (to) => (x) => x === to; assert.equal(asksStill(linksOf(live), 'open', there('/x')), true); assert.equal(asksStill(linksOf(live), 'open', there('/old')), false);
  assert.match(wordlessLine([{ slug: 'p', widths: { 360: { bare: { of: 2, alone: ['open'] } }, 1440: { bare: { of: 2, alone: ['open'] } } } }]), /widths: 4, .*NOT COMPARED, no link here has that name: p "open" \(360, 1440\)$/); assert.equal(wordlessLine([{ slug: 'p', widths: { 360: {} } }]), null);
});
await t.check('in a check: the wrong target fails with both addresses, the others pass', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.notEqual(r.code, 0, r.out);
  assert.equal(t.record('same').pass, true, r.out); assert.equal(t.record('gone').pass, true, r.out); assert.equal(t.record('wrong').pass, false, r.out);
  assert.match(r.out, /✗ wrong — .*link "boats" \(it has no words of its own[^)]*\) goes to \/trains, on the live page to \/boats/); assert.equal(t.record('named').reasons.filter((x) => /open the map/i.test(x)).length, 1, 'said once'); assert.match(r.out, /NOT COMPARED, no link here has that name: gone "our map"/);
});
await t.check('it still fails after a second look at the live page, and passes once it is repaired', async () => {
  let r = await t.run(); assert.equal(t.record('wrong').pass, false, r.out); OURS.wrong = LIVE.wrong; OURS.named = LIVE.named; r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal(t.record('wrong').pass, true, r.out);
});
t.end();
