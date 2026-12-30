#!/usr/bin/env node
/**
 * check-once.mjs: a page is also made of what its own code asks its host for. Its list comes from the index of the pages (helix-query.yaml), its dates from a data sheet:
 * when one of them changes, its pass is no pass until it is looked at again. Another page's stands.
 * Real Chrome, local servers. Run: node check-once-asked.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { utimesSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';
import { acting, changedFiles, fileOf, filesAsked, isAsked, noted, noteOf } from '../asked.mjs';

// which file is behind an address
const has = (f) => ['content/dates.json', 'icons/search.svg', 'data/shops.json', 'blocks/video/video.js', 'scripts/aem.js'].includes(f); const how = { has, index: () => 'indices:\n  news:\n    target: /news/index.json\n' };
assert.deepEqual(['/dates.json', '/data/shops.json', '/query-index.json', '/news/index.json', '/other.json', '/shop/hours.plain.html', '/icons/search.svg', '/icons/none.svg', '/%2e%2e/x.json', '/%'].map((p) => fileOf(p, how)), ['content/dates.json', 'data/shops.json', 'helix-query.yaml', 'helix-query.yaml', 'content/other.json', 'content/shop/hours.html', 'icons/search.svg', null, null, null]);
assert.equal(fileOf('/query-index.json', { has, index: () => null }), 'content/query-index.json', 'a site without an index of its own'); assert.deepEqual(['/media_1a2b.png', '/news/', '/news', '/dates.json'].map(isAsked), [false, false, false, true]);
assert.deepEqual(filesAsked(['/scripts/aem.js', '/nav.plain.html', '/fragments/a.plain.html', '/blocks/video/video.js', '/icons/search.svg', '/dates.json', '/dates.json'], [], how), ['blocks/video/video.js', 'content/dates.json', 'icons/search.svg'], 'what counts already is left out'); assert.deepEqual(filesAsked(['/blocks/video/video.js'], ['video'], how), []);
assert.deepEqual(acting(['icons/search.svg', 'content/dates.json', 'helix-query.yaml']), ['content/dates.json', 'helix-query.yaml']); assert.equal(noteOf('nowhere.json', 0), 'not here'); assert.deepEqual(changedFiles({ a: '1', b: '2 young' }, (f) => ({ a: '1', b: '2' })[f]), ['b']); assert.equal(noted('2 young'), '2');

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:300px;padding:20px;box-sizing:border-box;background:#e8eef7}li{height:40px}\n';
const json = (data) => Buffer.from(JSON.stringify({ total: data.length, data })); const rows = (tags) => ['First', 'Second', 'Third'].map((title) => ({ title, tags })); const days = (...l) => json(l.map((day) => ({ day })));
const files = { 'query-index.json': json(rows('news')), 'dates.json': days('Monday', 'Tuesday') };
// ours reads the tags as one text: an index that gives them as a list leaves the list empty
const LIST = '<ul></ul><script>fetch("/query-index.json?limit=500").then((r) => r.json()).then(({ data }) => { document.querySelector("ul").innerHTML = data.filter((x) => x.tags.startsWith("news")).map((x) => `<li>${x.title}</li>`).join(""); }).catch(() => {});</script>';
const DATES = '<ul></ul><script>fetch("/dates.json").then((r) => r.json()).then(({ data }) => { document.querySelector("ul").innerHTML = data.map((x) => `<li>${x.day}</li>`).join(""); }).catch(() => {});</script>';
const drawn = { list: '<ul><li>First</li><li>Second</li><li>Third</li></ul>', dates: '<ul><li>Monday</li><li>Tuesday</li></ul>' }; const ours = { list: LIST, dates: DATES };
const t = await siteFixture('check-once-asked', { slugs: ['list', 'dates', 'calm'], css: CSS, files, body: (p, side) => `<main><section><p>A page about ${p}</p></section>${(side === 'live' ? drawn : ours)[p] || ''}</main>` });
if (!t) process.exit(0); t.put('blocks/card/card.css', '.card { color: red; }\n'); let r;
const YAML = (more) => `indices:\n  pages:\n    target: /query-index.json\n    properties:\n      title:\n        select: h1\n${more}`;
const index = (more, age = 3600) => { t.put('helix-query.yaml', YAML(more)); const at = Date.now() / 1000 - age; utimesSync(join(t.cwd, 'helix-query.yaml'), at, at); };
index(''); t.put('content/dates.json', files['dates.json']); const passes = () => ['list', 'dates', 'calm'].filter((p) => t.record(p).pass);
// what the delivery record takes for changed since it was checked
const since = () => JSON.parse(spawnSync(process.execPath, ['--input-type=module', '-e', "import { readFileSync } from 'node:fs'; const [c, gateAll] = [await import('./stardust/scripts/replica/check-once.mjs'), await import('./stardust/scripts/replica/gate-all.mjs')]; console.log(JSON.stringify(c.changedSince(JSON.parse(readFileSync('stardust/replica/gates/check/summary.json', 'utf8')).rows, { gateAll })));"], { cwd: t.cwd, encoding: 'utf8' }).stdout.trim().split('\n').pop());
await t.check('all pages pass, and stay so when nothing changes', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 0, r.out); r = await t.run(); assert.equal(r.code, 0, r.out); assert.match(r.out, /\(0 page loads, 3 reused\)/, r.out); assert.doesNotMatch(r.out, /is new:/); assert.deepEqual(since(), []);
});
await t.check('more pages in the index are no change of a page', async () => { files['query-index.json'] = json([...rows('news'), { title: 'Fourth', tags: 'other' }]); r = await t.run(); assert.match(r.out, /\(0 page loads, 3 reused\)/, r.out); });
await t.check('the index gives something else: the page with the list is looked at again and fails, the others stand', async () => {
  index('      tags:\n        select: head > meta\n'); files['query-index.json'] = json(rows(['news'])); r = await t.run(); assert.deepEqual(passes(), ['dates', 'calm'], r.out); assert.equal(r.code, 2, r.out);
});
await t.check('the index alone is repaired: that is a change, and the page passes', async () => {
  index(''); files['query-index.json'] = json(rows('news')); r = await t.run(); assert.equal(r.code, 0, r.out); assert.deepEqual(passes(), ['list', 'dates', 'calm'], r.out);
});
await t.check('a data sheet changes: the page that asks for it is looked at again', async () => {
  files['dates.json'] = days('Monday'); t.put('content/dates.json', files['dates.json']); r = await t.run(); assert.deepEqual(passes(), ['list', 'calm'], r.out);
});
await t.check('an index that is defined anew just now can still be served as before: a pass from then is looked at once more, and that uses no round', async () => {
  files['dates.json'] = days('Monday', 'Tuesday'); t.put('content/dates.json', files['dates.json']); index('      author:\n        select: h2\n', 60); r = await t.run(); assert.deepEqual(passes(), ['list', 'dates', 'calm'], r.out); assert.match(r.out, /helix-query\.yaml is new: .* 1 page\(s\) that pass: list\. Look at them once more after \d\d:\d\d/); assert.deepEqual(since(), ['list'], 'the delivery record asks for it too');
  files['query-index.json'] = json(rows(['news'])); r = await t.run(); assert.deepEqual(passes(), ['dates', 'calm'], r.out); assert.equal(t.record('list').fails, 1);
  r = await t.run(); assert.equal(t.record('list').fails, 1, 'nothing was changed since: no second round');
});
t.end();
