#!/usr/bin/env node
// skills/replica/scripts/test/page-groups.test.mjs — pages built alike end up in one group, a difference on some of them is
// named with its count, the pages to build first show every group and every such difference, another company's markup and
// the state a script leaves do not count, a long list is shortened to fit one read; --help and a missing folder.
// Run: node plugins/stardust/skills/replica/scripts/test/page-groups.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { facts, features, partsOf, shared, text } from '../page-groups.mjs';
import { parseHTML } from '../../../spec/scripts/lib.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'page-groups.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const page = (body) => `<html><head><title>t</title></head><body><header class="top"><nav></nav></header><main>${body}</main><footer class="end"></footer></body></html>`;
const article = (more = '') => page(`<article class="post"><h1>A</h1><div class="byline">x</div><div class="post-body"><p>Text</p>${more}</div></article>`);
const product = (more = '') => page(`<div class="product"><div class="gallery"><img src="a.jpg"></div><div class="price">1</div><div class="specs"><table><tr><td>a</td></tr></table></div>${more}</div>`);
const site = () => [...Array.from({ length: 10 }, (_, i) => [`post-${i}`, article(i < 3 ? '<div class="quote-box"><blockquote>q</blockquote></div>' : '')]), ...Array.from({ length: 6 }, (_, i) => [`product-${i}`, product(i === 4 ? '<div class="film"><video src="a.mp4"></video></div>' : '')]), ['contact', page('<div class="contact-form"><form><input></form></div>')]];
const read = (list) => list.map(([name, html]) => ({ name, f: features(html) }));

check('pages built alike are one group, a page of its own kind is in none', () => {
  const r = facts(read(site())); const big = r.groups.filter((g) => g.pages.length >= 3);
  assert.deepEqual(big.map((g) => g.pages.length), [10, 6]); assert.ok(big[0].pages.every((p) => p.name.startsWith('post-')));
  assert.deepEqual(r.groups.filter((g) => g.pages.length < 3).flatMap((g) => g.pages.map((p) => p.name)), ['contact']);
});
check('a difference on some pages of a group is named with its pages', () => {
  const g = facts(read(site())).groups[0]; const v = g.variations.find((x) => x.names.includes('<blockquote>'));
  assert.deepEqual(v.pages.map((p) => p.name).sort(), ['post-0', 'post-1', 'post-2']);
});
check('the pages to build first show every group and every difference', () => {
  const b = facts(read(site())).build.map((x) => x.page);
  assert.ok(b.some((n) => /^post-[012]$/.test(n)), `a post with the quote: ${b}`); assert.ok(b.includes('product-4'), `the product with the film: ${b}`); assert.ok(b.length <= 4, `few: ${b}`);
});
check('another company\'s markup and the state a script leaves do not count', () => {
  const a = features(article()); const b = features(article('<div id="onetrust-consent-sdk"><div class="ot-floating">x</div></div>').replace('class="post-body"', 'class="post-body is-active js-ready lazyloaded"'));
  assert.deepEqual(b.sort(), a.sort());
});
check('header and footer only say which parts they have', () => { assert.ok(features(article()).includes('<header>')); assert.ok(!features(article()).some((k) => k === '.top')); });
check('a list that is too long is shortened, and still names the pages to build', () => {
  const many = Array.from({ length: 60 }, (_, i) => [`p-${i}`, article([...'abcdefghijkl'].map((c, k) => (i >= k * 5 && i < k * 5 + 2 + (k % 4) ? `<div class="part-${c}">t</div>` : '')).join(''))]).concat(Array.from({ length: 60 }, (_, i) => [`q-${i}`, product()]));
  const r = facts(read(many)); const full = text(r, 1e9); const short = text(r, Math.round(full.length * 0.8)); assert.ok(short.length <= full.length * 0.8, `${short.length} of ${full.length}`); assert.match(short, /## Build these \d+ pages first/);
});
const band = '<div class="signup"><h2>Be the first to know</h2><p>Sign up for all the news</p></div>'; const parts = (list) => list.map(([name, h]) => ({ name, parts: partsOf(parseHTML(h)) }));
check('a part with the same words on nearly every page is named once, with the pages that lack it', () => {
  const l = shared(parts(Array.from({ length: 10 }, (_, i) => [`p-${i}`, article(`<p>Own text of page ${i}</p>${i === 7 ? '' : i === 8 ? `<div class="wide">${band}<p>and one more</p></div>` : band}`)])));
  assert.deepEqual(l, [{ words: 'Be the first to know Sign up for all the news', name: '.signup', n: 9, lack: ['p-7'] }]);
});
check('header, footer, consent, pop-ups and jump links are not named, a wrapper of the whole page is no pop-up; few pages say nothing', () => {
  const words = '<p>The same words here</p>'; const all = `<div class="dialog-canvas"><a class="jump" href="#main">Skip to main content</a><header>${words}</header><div class="site-footer">${words}</div><div class="cookie-bar">${words}</div><div role="dialog">${words}</div><main><h1>A</h1>${band}</main></div>`;
  const l = (n) => shared(parts(Array.from({ length: n }, (_, i) => [`p-${i}`, all]))); assert.deepEqual(l(6).map((x) => x.name), ['.signup']); assert.deepEqual(l(4), []);
});
check('the command writes the list and the JSON; a missing folder and --help', () => {
  const d = mkdtempSync(join(tmpdir(), 'groups-')); try {
    mkdirSync(join(d, 'stardust', 'current', 'pages'), { recursive: true }); for (const [n, h] of site()) writeFileSync(join(d, 'stardust', 'current', 'pages', `${n}.html`), h);
    const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { cwd: d, encoding: 'utf8' });
    const r = run('--out', 'g.md', '--json', 'g.json'); assert.equal(r.status, 0, r.stderr); assert.match(readFileSync(join(d, 'g.md'), 'utf8'), /17 pages: 2 groups built alike, 1 pages in no group/); assert.doesNotMatch(readFileSync(join(d, 'g.md'), 'utf8'), /On nearly every page/); assert.equal(JSON.parse(readFileSync(join(d, 'g.json'), 'utf8')).pages, 17);
    assert.equal(run('nowhere').status, 1); const h = run('--help'); assert.equal(h.status, 0); assert.match(h.stdout, /Usage: node page-groups/);
  } finally { rmSync(d, { recursive: true, force: true }); }
});
if (failed) { console.log(`${failed} failed`); process.exit(1); }
