#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop */
/**
 * check-once.mjs: a check that judges the home page again names, in its first line, the page type to build while it runs: the one with the most pages of those without a
 * page. Not at its first check, not where every type has a page, not in a check without the home page. Real Chrome, local servers. Run: node check-once-meanwhile.test.mjs
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';
import { meanwhileLine, nextType } from '../check-once.mjs';

const types = { index: 'home', contact: 'contact', one: 'article', two: 'article', old: 'article' }; let more = 60;
const t = await siteFixture('check-once-meanwhile', { slugs: Object.keys(types), css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n', body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && p === 'index' && more ? `<section style="height:${more}px;background:#f7ede8"></section>` : ''}</main>` });
if (!t) process.exit(0);
const state = JSON.parse(t.get('stardust/state.json')); for (const p of state.pages) p.type = types[p.slug]; t.put('stardust/state.json', JSON.stringify(state)); const docs = Object.fromEntries(Object.keys(types).map((s) => [s, t.get(`content/${s}.html`)]));
const LINE = /^NOW: do not wait for this check/m; let r; const home = (h) => { more = h; t.put('content/index.html', `<main><div>index ${h}</div></main>`); };
await t.check('which type: the one with the most pages of those without a page; none of an old address, none when each has one', () => {
  const rows = [['i', 'home'], ['c', 'contact'], ['a', 'article'], ['b', 'article'], ['g', 'guide']].map(([slug, type]) => ({ slug, type, url: `https://x.test/${slug}` }));
  assert.deepEqual(nextType(rows, ['i']), { type: 'article', pages: 2, first: 'a' }); assert.deepEqual(nextType(rows, ['i', 'b']), { type: 'contact', pages: 1, first: 'c' }); assert.equal(nextType(rows, ['i', 'c', 'a', 'g']), null); assert.equal(nextType(undefined, []), null); assert.equal(nextType(rows, ['i'], ['article']).type, 'contact', 'not one of the helper');
  assert.equal(nextType([rows[0], { ...rows[1], duplicateOf: 'i' }, { slug: 'z', type: 'gone' }], ['i']), null); assert.match(meanwhileLine({ type: 'article', pages: 2, first: 'a' }), /: article \(2 pages, the first is a\)\. Its own blocks and documents only/); assert.match(meanwhileLine({ type: 'contact', pages: 1, first: 'c' }), /contact \(1 page, /);
});
await t.check('nothing at the first check of the home page; from the second on it is the first line', async () => {
  for (const s of ['contact', 'one', 'two', 'old']) rmSync(join(t.cwd, `content/${s}.html`)); r = await t.freeze(); assert.equal(r.code, 0, r.out);
  r = await t.run('--only', 'index'); assert.doesNotMatch(r.out, LINE); assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page/); home(50); r = await t.run('--only', 'index'); assert.match(r.out.split('\n')[0], /^NOW: do not wait for this check\. Build the next page type meanwhile: article \(3 pages, the first is one\)/); assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page/);
});
await t.check('a type that has a page is not named; a check without the home page and one where every type has a page say nothing', async () => {
  t.put('content/two.html', docs.two); home(0); r = await t.run('--only', 'index'); assert.match(r.out.split('\n')[0], /meanwhile: contact \(1 page, the first is contact\)/); assert.equal(t.record('index').pass, true);
  r = await t.run('--only', 'two'); assert.doesNotMatch(r.out, LINE); t.put('content/contact.html', docs.contact); home(40); r = await t.run('--only', 'index'); assert.doesNotMatch(r.out, LINE); assert.equal(t.steps('meanwhile').length, 2);
});
t.end();
