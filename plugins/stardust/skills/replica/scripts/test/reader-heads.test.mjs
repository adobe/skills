#!/usr/bin/env node
/**
 * reader-heads.mjs in check-once.mjs: a heading that only a screen reader reads on the live page and that ours lacks is named with its level, once for all pages that
 * lack it; the page still passes. One that ours has, also shown, or that nobody reads on the live page: silent. Real Chrome, local servers.
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { headRepairs, levelsOf, lostHeads } from '../reader-heads.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}main{height:600px;padding:20px}h1,h2,h3{margin:0;font:inherit}.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap}';
const nav = (h) => `${h ? '<h2 class="sr">Main <span>menu</span></h2>' : ''}<p>Home and more</p>`;
const LIVE = { one: '<h3 class="sr">Event summary</h3>', two: '', kept: '<h2 class="sr">Where you are</h2><h2 style="display:none">Never read</h2>' };
const OURS = { one: '<p class="sr">Event summary</p>', two: '', kept: '<div><h2 class="sr">Where you are</h2></div>' };
const t = await siteFixture('reader-heads', { slugs: Object.keys(LIVE), css: CSS, body: (p, side) => `<main><h1>Page ${p}</h1>${nav(side === 'live' || p === 'kept')}${(side === 'live' ? LIVE : OURS)[p]}<p>Words of the page</p></main>` });
if (!t) process.exit(0);
await t.check('levels from the saved page; one that ours has, one that is shown, and a page that could not be read: nothing', () => {
  const dom = ['body', null, 0, ['h2', { class: 'sr' }, 1, 'Main ', ['b', null, 2, 'menu']], ['div', { role: 'heading', 'aria-level': '4' }, 3, 'Side'], ['div', { role: 'heading' }, 4, 'Bare']]; assert.deepEqual([...levelsOf(dom)], [['main menu', 2], ['side', 4], ['bare', null]]);
  const live = { full: [['Main menu', true], ['Side', true], ['Shown', false], ['Bare', true]].map(([text, srOnly]) => ({ text, srOnly, role: 'heading' })), tree: () => dom };
  assert.deepEqual(lostHeads(live, ['main menu']), [{ text: 'Side', level: 4 }, { text: 'Bare', level: null }]); assert.deepEqual(lostHeads(live, null), []);
});
await t.check('several pages that lack the same ones: one line, with the pages', () => {
  const w = (...l) => ({ 360: { heads: l.map((text) => ({ text, level: 2 })) }, 1440: { heads: l.map((text) => ({ text, level: 2 })) } }); const lines = headRepairs([...['a', 'b', 'c', 'd'].map((slug) => ({ slug, widths: w('Menu', 'Footer') })), { slug: 'e', widths: { 360: {} } }, { slug: 'f', widths: w('Quote') }]);
  assert.equal(lines.length, 2); assert.match(lines[0], /^4 pages \(a, b, c, …\) — headings for screen readers only, on the live page and not here: h2 "Menu", h2 "Footer"\. Add them/); assert.match(lines[1], /^f — a heading .*h2 "Quote"\. Add it/);
});
await t.check('named, and every page passes', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 0, r.out);
  assert.match(r.out, /REPAIR 2 pages \((one, two|two, one)\) — a heading for screen readers only, on the live page and not here: h2 "main menu"/); assert.match(r.out, /REPAIR one — a heading [^\n]*h3 "Event summary"/); assert.doesNotMatch(r.out, /Where you are|Never read/);
  assert.equal(t.record('one').pass, true); assert.equal(t.record('kept').heads, undefined);
});
t.end();
