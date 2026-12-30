#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a page is set aside and its --again is still to come, so shared code changes once more. The owed actions of
 * the others wait for that, the home page's do not, and nobody waits when --again is used up. And a check with --only names the pages it did not
 * judge with the code of now, until a check of all pages did.
 *   node test/check-once-aside.test.mjs
 */
import assert from 'node:assert/strict';
import { gaps } from '../../../rollout/scripts/record-delivery.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const JS = "document.querySelectorAll('button').forEach((b) => b.addEventListener('click', () => { b.nextElementSibling.hidden = !b.nextElementSibling.hidden; }));\n";
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:900px;background:#e8eef7}[hidden]{display:none}\n';
const t = await siteFixture('check-once-aside', { slugs: ['index', 'blog', 'bad'], width: 1440, css: CSS, code: { 'scripts/scripts.js': JS }, body: (p) => `<main><h1>Page ${p}</h1><button>Hours of ${p}</button><p hidden>From nine to five.</p></main><script src="/scripts/scripts.js"></script>` });
if (!t) process.exit(0);
t.put('blocks/card/card.css', '.card { color: red; }\n'); t.put('content/index.html', '<main><div><div class="card"><div><div>index</div></div></div></div></main>');
const state = JSON.parse(t.get('stardust/state.json')); state.site.originUrl = state.pages[0].url; t.put('stardust/state.json', JSON.stringify(state)); // the page called index is the home page
const style = (more) => t.put('styles/styles.css', CSS + more); const acted = () => t.steps('actions').map((x) => x.slug); const rows = () => JSON.parse(t.get('stardust/replica/gates/check/summary.json')).rows; const pages = ['index', 'blog', 'bad'].map((slug) => ({ slug, path: `/${slug}`, delivery: { status: 'verified' } }));
let r; const since = async (...args) => { const n = acted().length; r = await t.run(...args); return acted().slice(n).sort(); };

assert.equal((await t.freeze()).code, 0);
await t.check('a page fails its three rounds; meanwhile shared styles change, and the actions of the others are owed: only the home page\'s are used', async () => {
  for (const n of [1, 2, 3]) { style(`.bad main{height:${960 + 10 * n}px}\n`); await since(); assert.equal(r.code, 2, r.out); } assert.equal(t.record('bad').fails, 3);
  assert.equal(t.record('index').pass, true, r.out); assert.equal(t.record('blog').owed, true, r.out); assert.match(r.out, /the owed actions of the home page are used now/); assert.match(r.out, /actions owed[^\n]*: blog\. [^\n]*Open: bad \(set aside: its --again, once, is still to come\)/);
});
await t.check('a check with --only names what it did not judge with the code of now, and the delivery is not done', async () => {
  style('.bad main{height:910px}.none{color:red}\n'); await since('--only', 'blog'); assert.match(r.out, /not checked with the code of now: index\. [^\n]*one check without --only, before you finish/); assert.deepEqual(rows().filter((x) => x.older).map((x) => x.slug), ['index']);
  assert.match(gaps({ pages, checked: JSON.parse(t.get('stardust/replica/gates/check/summary.json')), p1: 0 }).join('\n'), /changed since it was checked[^\n]*: 1 — \/index/);
});
await t.check('its --again fails: it holds nobody up any more, the owed actions are used', async () => {
  const used = await since('--again'); assert.ok(['blog', 'index'].every((x) => used.includes(x)), r.out); assert.equal(t.file('bad').again, true); assert.equal(t.record('bad').pass, false); assert.equal(t.record('blog').pass, true, r.out); assert.equal(t.record('index').pass, true);
  assert.deepEqual(rows().filter((x) => x.older), []);
});
await t.check('a block changes for one page: the check says at its start which other passed page has it, and does not look at it', async () => {
  t.put('blocks/card/card.css', '.card { color: blue; }\n'); const n = t.loads.build; await since('--only', 'blog'); assert.match(r.out, /block card changed after 1 other page\(s\) with it had passed: index\. This check does not look at them/); assert.ok(r.out.indexOf('block card changed') < r.out.indexOf('not checked with the code of now: index'), r.out);
  assert.equal(t.record('index').pass, true); assert.ok(t.loads.build - n <= 2, 'only the page asked for is loaded');
});
t.end();
