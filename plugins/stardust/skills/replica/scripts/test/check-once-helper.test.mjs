#!/usr/bin/env node
// skills/replica/scripts/test/check-once-helper.test.mjs — as the home page is judged, a check says once which page types a helper builds: only where
// two large designs or more are open that are like nothing built. The home page's NEXT line asks for the helper while its types have no page.
// Run: node plugins/stardust/skills/replica/scripts/test/check-once-helper.test.mjs
import assert from 'node:assert/strict';
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteFixture } from './lib/check-fixture.mjs';
import { LARGE, helperGroups, helperLine, helperMissing } from '../helper-group.mjs';

const kinds = { index: 'home', one: 'article', two: 'article', wide: 'wide', guide: 'guide', contact: 'contact' }; const slugs = Object.keys(kinds); const rows = slugs.map((slug) => ({ slug, type: kinds[slug], url: `https://x.test/${slug}` }));
const set = (...names) => new Set(names.flatMap((n) => Array.from({ length: 10 }, (_, i) => `.${n}${i}`))); const page = (size, ...names) => ({ size, features: set(...names) });
const site = { index: page(200, 'home'), one: page(800, 'text', 'aside'), two: page(700, 'text', 'aside'), wide: page(800, 'text', 'aside', 'wide', 'chart'), guide: page(900, 'steps'), contact: page(60, 'form') }; const read = (over = {}) => (s) => ({ ...site, ...over })[s];

const t = await siteFixture('check-once-helper', { slugs, css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n', body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && p === 'index' ? '<section style="height:60px;background:#f7ede8"></section>' : ''}</main>` });
if (!t) process.exit(0);
await t.check('the type with the most pages and the one most like it stay with the main agent, the next large one and the small ones go to a helper', () => {
  const g = helperGroups(rows, ['index'], read()); assert.deepEqual(g, { mine: ['article', 'wide'], helpers: [['guide', 'contact']], pages: { article: 2, wide: 1, guide: 1, contact: 1 } });
  assert.match(helperLine(g), /^NOW: 3 large designs .* Start one helper now, beside this check: guide, contact \(2 pages\)\. You build all the others yourself, after what the home page needs: article, wide \(3 pages\)\./);
  assert.doesNotMatch(helperLine(g), /begin with/); assert.match(helperLine(g, true), /it asks you for\. While this check runs begin with article: its own blocks and documents only$/);
  assert.deepEqual(helperGroups(rows.filter((p) => p.type !== 'wide'), ['index'], read()).helpers, [['guide', 'contact']], 'two large ones: one each');
  const more = helperGroups([...rows, { slug: 'price', type: 'price', url: 'https://x.test/price' }], ['index'], read({ price: page(LARGE, 'table') })); assert.deepEqual([more.helpers, more.mine], [[['guide', 'contact']], ['article', 'wide', 'price']], 'one helper at most: a fourth large type stays with the main agent'); assert.match(helperLine(more), /^NOW: 4 large designs .* Start one helper now, .*: guide, contact \(2 pages\)\. You build all the others yourself, .*: article, wide, price \(4 pages\)\./);
  for (const g2 of [g, more]) assert.deepEqual([...g2.mine, ...g2.helpers.flat()].sort(), Object.keys(g2.pages).sort(), 'every open type has somebody');
});
await t.check('silent: one large design, small pages, a design like one that is built, no captured page, nothing built yet', () => {
  assert.equal(helperGroups(rows, ['index', 'one'], read({ wide: page(800, 'text', 'aside') })), null, 'wide is like the article that is built'); assert.equal(helperGroups(rows, ['index', 'guide', 'one'], read()), null);
  assert.equal(helperGroups(rows, ['index'], read({ one: page(LARGE - 1, 'text'), two: page(100, 'text'), wide: page(220, 'wide') })), null); assert.equal(helperGroups(rows, ['index'], () => null), null); assert.equal(helperGroups(rows, [], read()), null); assert.equal(helperGroups(undefined, ['index'], read()), null);
});
await t.check('the NEXT line asks for a helper only while none of its types has a page', () => {
  const g = { helpers: [['guide', 'contact'], ['price']] }; const all = [...rows, { slug: 'price', type: 'price' }]; assert.equal(helperMissing(g, all, ['index']), '. Is a helper on guide, contact; price? If not, start it first');
  assert.equal(helperMissing(g, all, ['contact']), '. Is a helper on price? If not, start it first'); assert.equal(helperMissing(g, all, ['guide', 'price']), ''); assert.equal(helperMissing(null, all, []), '');
});
const html = (name) => `<html><body><main>${Array.from({ length: LARGE + 10 }, (_, i) => `<div class="${name}-${'abcdefghij'[i % 10]}"><p>${name} ${i} words here</p></div>`).join('')}</main></body></html>`; const line = /^NOW: 3 large designs .*beside this check: guide, contact \(2 pages\)/m; let r;
await t.check('a check of the home page says it first, once, and its last line asks for the helper until a page of it is there', async () => {
  const state = JSON.parse(t.get('stardust/state.json')); for (const p of state.pages) p.type = kinds[p.slug]; t.put('stardust/state.json', JSON.stringify(state)); const docs = Object.fromEntries(slugs.map((s) => [s, t.get(`content/${s}.html`)]));
  for (const s of slugs) { t.put(`stardust/current/pages/${s}.html`, s === 'contact' ? '<main><p>Write to us</p></main>' : html(kinds[s])); if (s !== 'index') rmSync(join(t.cwd, `content/${s}.html`)); }
  r = await t.freeze(); assert.equal(r.code, 0, r.out); cpSync(join(dirname(fileURLToPath(import.meta.url)), '../../../spec/scripts'), join(t.cwd, 'stardust/scripts/spec'), { recursive: true, filter: (f) => !/\/test$/.test(f) }); r = await t.run('--only', 'index'); assert.match(r.out, line); assert.ok(r.out.search(line) < r.out.search(/^✗ index/m), 'before the result'); assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page\. .*\. Is a helper on guide, contact\? If not, start it first$/);
  assert.equal(t.steps('helpers').length, 1); t.put('content/guide.html', docs.guide); t.put('content/index.html', '<main><div>index 2</div></main>'); r = await t.run('--only', 'index'); assert.doesNotMatch(r.out, /large designs|Is a helper on/); assert.match(r.out.split('\n')[0], /^NOW: do not wait for this check.* meanwhile: article \(2 pages, the first is one\).*\. The helper builds guide, contact$/);
  for (const s of ['one', 'wide']) t.put(`content/${s}.html`, docs[s]); t.put('content/index.html', '<main><div>index 3</div></main>'); r = await t.run('--only', 'index'); assert.deepEqual(r.out.split('\n').filter((l) => /^NOW: (do not wait for this check|\d+ large designs)/.test(l)), [], 'what is open is the helper\'s'); assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page/);
});
t.end();
