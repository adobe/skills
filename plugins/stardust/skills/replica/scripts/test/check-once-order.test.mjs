#!/usr/bin/env node
/**
 * check-once.mjs: which page is judged first. A home page that failed and was fixed does not wait for the pages that were never judged, and
 * a page that fails again and again does not hold those up. Real Chrome, local servers. Run: node check-once-order.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; const slugs = ['one', 'two', 'three', 'bad', 'index']; const extra = { index: 60, bad: 60 };
const t = await siteFixture('check-once-order', { slugs, css: CSS, body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && extra[p] ? `<section style="height:${extra[p]}px;background:#f7ede8"></section>` : ''}</main>` });
if (!t) process.exit(0);
let r; const change = (slug, h) => { extra[slug] = h; t.put(`content/${slug}.html`, `<main><div>${slug} ${h}</div></main>`); };
const judged = async (...args) => { const had = t.steps('picture').length; r = await t.run('--max-browsers', '1', ...args); return t.steps('picture').slice(had).map((x) => x.slug); };
await t.check('nothing judged yet: the home page first', async () => { t.put('blocks/list/list.css', 'ul{margin:0}\n'); r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.deepEqual(await judged('--only', 'bad,index'), ['index', 'bad'], r.out); assert.deepEqual([t.record('index').pass, t.record('bad').pass], [false, false]); });
await t.check('the home page is fixed, another page changed and still wrong, three never judged: home, then in turn', async () => {
  change('index', 0); change('bad', 90); const order = await judged(); assert.deepEqual(order, ['index', 'bad', 'one', 'two', 'three'], r.out); assert.equal(t.record('index').pass, true); assert.equal(t.record('bad').pass, false);
});
await t.check('a page that failed and did not change gives way to one that did', async () => { change('one', 60); await judged('--only', 'one'); change('one', 0); assert.deepEqual(await judged('--only', 'bad,one'), ['one', 'bad'], r.out); assert.equal(t.record('one').pass, true); });
t.end();
