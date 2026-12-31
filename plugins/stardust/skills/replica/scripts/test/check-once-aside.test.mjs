#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a page is set aside and its --again is still to come, so shared code changes once more. The owed actions of
 * the others wait for that, the home page's do not, and nobody waits when --again is used up. And a check with --only names the pages it did not
 * judge with the code of now, until a check of all pages did. Pages repaired since they were set aside are named at the start, with the command that judges them.
 *   node test/check-once-aside.test.mjs
 */
import assert from 'node:assert/strict';
import { gaps } from '../../../rollout/scripts/record-delivery.mjs';
import { siteFixture } from './lib/check-fixture.mjs';
import { asideLine, hostHint } from '../check-once.mjs';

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
await t.check('changed since it was set aside: the check says before it measures that it does not judge it, with the whole command; silent when nothing changed', async () => {
  const now = t.get('styles/styles.css'); r = await t.run('--only', 'bad'); assert.equal(r.code, 2, r.out); const l = r.out.split('\n').find((x) => x.startsWith('NOW: ')); assert.match(l, /^NOW: 1 repaired page\(s\) NOT judged by this check: bad\. [^\n]*check-once\.mjs --again --only bad --eds-host http:\S+ --no-detail --widths 1440$/); assert.ok(r.out.indexOf(l) < r.out.indexOf('set aside after'));
  style('.bad main{height:990px}\n'); r = await t.run('--only', 'bad'); assert.doesNotMatch(r.out, /NOT judged by this check/, 'as it was when it failed'); assert.match(r.out, /set aside after 3 failed rounds, not measured[^\n]*: bad/); t.put('styles/styles.css', now);
});
await t.check('which pages the line names: not one whose --again is used, nor any but the home page while others are in work', () => {
  const row = (slug, more) => ({ slug, changed: true, last: false, home: false, ...more }); const say = (rows, inWork = []) => asideLine({ rows, inWork, args: ['check', '--only', 'a,b', '--eds-host', 'https://x.test'], dir: 'd', pid: 42 }); const HOME = row('index', { home: true });
  assert.match(say([row('a'), row('b'), row('c', { changed: false }), row('d', { last: true })]), /^NOW: 2 repaired page\(s\) NOT judged by this check: a, b\. [^\n]*judges them, once\.[^\n]* not beside this check: stop it \(kill 42\) or wait for its end, then: node d\/run-bg[^\n]*node d\/check-once\.mjs --again --only a,b --eds-host https:\/\/x\.test$/);
  assert.equal(say([row('a')], ['b (failed, changed since)']), null); assert.match(say([row('a'), HOME], ['b (not judged yet)']), /this check: index\. [^\n]*judges it, once\.[^\n]*published, beside this check: [^\n]*--again --only index /); assert.equal(say([row('d', { last: true })]), null); assert.equal(say([]), null);
});
await t.check('no --eds-host and nothing recorded as delivered: the command with the host of the last check', async () => {
  const f = 'stardust/rollout/coverage/pages.json'; const was = t.get(f); t.put(f, '{"pages":[]}'); r = await t.cmd('--only', 'blog'); t.put(f, was); assert.equal(r.code, 1, r.out); assert.ok(r.out.includes(`The whole command: node stardust/scripts/replica/check-once.mjs --only blog --eds-host ${new URL(t.page).origin}`), r.out); assert.equal(hostHint([], ['--only', 'blog'], 'd'), '');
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
