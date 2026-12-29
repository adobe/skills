#!/usr/bin/env node
/**
 * check-once.mjs: which page is judged first. Every page type gets its first result before any page gets a second round, also when only the
 * page of the second round was asked for, and every page its first before any page gets a third; what is not built or not captured yet holds nothing up. Real Chrome, local servers. Run: node check-once-order.test.mjs
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';
import { unbuiltTypes } from '../check-once.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; const extra = { index: 60, bad: 60 };
const types = { one: 'article', bad: 'article', tool: 'tool', contact: 'contact', guide: 'guide', index: 'home' }; const slugs = Object.keys(types);
const t = await siteFixture('check-once-order', { slugs, css: CSS, body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && extra[p] ? `<section style="height:${extra[p]}px;background:#f7ede8"></section>` : ''}</main>` });
if (!t) process.exit(0);
const state = JSON.parse(t.get('stardust/state.json')); for (const p of state.pages) p.type = types[p.slug]; t.put('stardust/state.json', JSON.stringify(state));
let r; const change = (slug, h) => { extra[slug] = h; t.put(`content/${slug}.html`, `<main><div>${slug} ${h}</div></main>`); };
const judged = async (...args) => { const had = t.steps('picture').length; r = await t.run('--max-browsers', '1', ...args); return t.steps('picture').slice(had).map((x) => x.slug); };
await t.check('the first round: the home page first, and nothing is taken along', async () => {
  t.put('blocks/list/list.css', 'ul{margin:0}\n'); rmSync(join(t.cwd, 'content/contact.html')); r = await t.freeze('--only', slugs.filter((s) => s !== 'guide').join(',')); assert.equal(r.code, 0, r.out);
  assert.match(r.out, /NOW: the first page of every type .* --only index,one,tool,contact\n[^]*references ready/, 'said before the rest is captured');
  assert.match(r.out, /NOW: the home page has its live pictures\. Write only what it needs: [^\n]*Publish this one document[^\n]*--only index\.[^\n]*come after its first check\n[^]*NOW: the first page of every type/, 'the home page alone, before the types');
  assert.deepEqual(await judged('--only', 'bad,index'), ['index', 'bad'], r.out); assert.deepEqual([t.record('index').pass, t.record('bad').pass], [false, false]); assert.doesNotMatch(r.out, /taken along/);
  assert.doesNotMatch(r.out, /no page on aem\.page/, 'one order only'); assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page\. .*\(--only index\)/);
});
await t.check('types without a page: named twice while nothing changes, again when one is built; none when no type is, and none of an old address', () => {
  const rows = [['a', 'home'], ['b', 'article'], ['c', 'article'], ['d', 'guide'], ['e', 'tool']].map(([slug, type]) => ({ slug, type, url: `https://x.test/${slug}` })); let last = null; const say = (...built) => { last = unbuiltTypes(rows, built, last); return last.line; };
  assert.match(say('a', 'c'), /^2 page type\(s\) .*\(guide: d, tool: e\)/); assert.match(say('a', 'b', 'c'), /^2 page/); assert.equal(say('a', 'c'), null, 'given up, or the owner\'s'); assert.match(say('a', 'c', 'e'), /^1 page type\(s\) .*\(guide: d\)/); assert.equal(say('a', 'c', 'd', 'e'), null);
  assert.equal(unbuiltTypes(rows, []).line, null); assert.equal(unbuiltTypes([...rows.slice(0, 3), { ...rows[3], duplicateOf: 'a' }, { slug: 'f', type: 'old' }], ['a', 'b']).line, null); assert.equal(unbuiltTypes(undefined, []).line, null);
});
await t.check('a type another check judges at this moment is left to it', async () => {
  t.put('stardust/replica/gates/check/pages/tool.json', JSON.stringify({ slug: 'tool', widths: {}, pending: '360', by: process.pid })); change('index', 40);
  assert.deepEqual(await judged('--only', 'index'), ['index'], r.out); assert.doesNotMatch(r.out, /no page on aem\.page/, 'only the home page fails'); assert.match(r.out, /none can be judged now: contact \(not built yet\)/); rmSync(join(t.cwd, 'stardust/replica/gates/check/pages/tool.json'));
});
await t.check('its third round: the type without a result comes first, and every page never judged comes along; those not built or not captured are named', async () => {
  change('index', 0); assert.deepEqual(await judged('--only', 'index'), ['index', 'tool', 'one'], r.out); assert.deepEqual([t.record('index').pass, t.record('tool').pass], [true, true]);
  assert.match(r.out, /taken along before the second rounds: tool; not judged now: contact \(not built yet\), guide \(no live pictures yet\)/); assert.match(r.out, /never judged, taken along before the third rounds: one; 2 not built or without live pictures yet/);
});
await t.check('all pages: the types without a result before a second round', async () => {
  t.put('content/contact.html', '<main><div>contact</div></main>'); r = await t.freeze('--only', 'guide,index'); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /the home page has its live pictures/, 'it was checked already'); change('bad', 90);
  assert.deepEqual(await judged(), ['contact', 'guide', 'bad'], r.out); assert.equal(t.record('bad').pass, false);
});
await t.check('every type has a result: a page that failed and did not change gives way to one that did', async () => { change('one', 60); await judged('--only', 'one'); change('one', 0); assert.deepEqual(await judged('--only', 'bad,one'), ['one', 'bad'], r.out); assert.equal(t.record('one').pass, true); assert.doesNotMatch(r.out, /no page of these types/); });
t.end();
