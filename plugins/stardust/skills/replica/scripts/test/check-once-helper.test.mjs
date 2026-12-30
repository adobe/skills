#!/usr/bin/env node
// skills/replica/scripts/test/check-once-helper.test.mjs — from the first result of the home page on a check names the page types helpers build: only where two large designs
// or more are open that are like nothing built, one group for each helper, three side by side at most, and again until the helper has written its file.
// Run: node plugins/stardust/skills/replica/scripts/test/check-once-helper.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { siteFixture } from './lib/check-fixture.mjs';
import { LARGE, helperGroups, helperLine, helperMissing, taskText, whoBuilds } from '../helper-group.mjs';
import { hasLog, logOf } from '../open-work.mjs';

const kinds = { index: 'home', one: 'article', two: 'article', guide: 'guide', list: 'list', topics: 'topics', contact: 'contact' }; const slugs = Object.keys(kinds); const row = (slug, type) => ({ slug, type, url: `https://x.test/${slug}` }); const rows = slugs.map((s) => row(s, kinds[s]));
const set = (...names) => new Set(names.flatMap((n) => Array.from({ length: 10 }, (_, i) => `.${n}${i}`))); const page = (size, ...names) => ({ size, features: set(...names) });
const site = { index: page(200, 'home'), one: page(800, 'text', 'aside'), two: page(700, 'text', 'aside'), guide: page(900, 'steps'), list: page(120, 'rows', 'card', 'bar'), topics: page(110, 'rows', 'card', 'bar', 'tag'), contact: page(60, 'form') }; const read = (over = {}) => (s) => ({ ...site, ...over })[s];
const groups = [['article'], ['guide'], ['list', 'topics'], ['contact']];

const t = await siteFixture('check-once-helper', { slugs, css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n', body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && p === 'index' ? '<section style="height:60px;background:#f7ede8"></section>' : ''}</main>` });
if (!t) process.exit(0);
await t.check('every type without a page is in a group, the large new designs first, two types of the same blocks together', () => {
  assert.deepEqual(helperGroups(rows, ['index'], read()), groups); assert.deepEqual(helperGroups(rows, ['index', 'contact'], read()), groups.slice(0, 3));
  assert.deepEqual(helperGroups([...rows, row('lost', 'lost')], ['index'], read()).at(-1), ['lost'], 'a type without a saved page has its own');
});
await t.check('silent: one large design, small pages, a design like one that is built, no captured page, nothing built yet', () => {
  assert.equal(helperGroups(rows, ['index', 'guide'], read()), null); assert.equal(helperGroups(rows, ['index', 'one'], read({ guide: page(900, 'text', 'aside', 'steps') })), null, 'the guide is like the article that is built');
  assert.equal(helperGroups(rows, ['index'], read({ one: page(LARGE - 1, 'text'), two: page(100, 'text') })), null); assert.equal(helperGroups(rows, ['index'], () => null), null); assert.equal(helperGroups(rows, [], read()), null); assert.equal(helperGroups(undefined, ['index'], read()), null);
});
await t.check('the first group is the main agent\'s; a helper is asked for until its file is there or all its types have a page; three side by side', () => {
  const on = (built, ...logs) => { const w = whoBuilds({ groups }, rows, built, (g) => logs.includes(g[0])); return [w.mine, w.ask, w.later]; };
  assert.deepEqual(on(['index']), [['article'], groups.slice(1), []]); assert.deepEqual(on(['index', 'list']), [['article'], groups.slice(1), []], 'one page of two types: the group is still asked for'); assert.deepEqual(on(['index', 'list', 'topics']), [['article'], [['guide'], ['contact']], []]);
  assert.deepEqual(on(['index'], 'guide', 'list', 'contact'), [['article'], [], []]); assert.deepEqual(on(['index', 'one'], 'guide'), [['list', 'topics'], [['contact']], []], 'its own type is built: the next one is the main agent\'s');
  const more = [...groups, ['price'], ['jobs']]; const all = [...rows, row('price', 'price'), row('jobs', 'jobs')]; const w = (built, ...logs) => whoBuilds({ groups: more }, all, built, (g) => logs.includes(g[0]));
  assert.deepEqual(w(['index']).later, [['price'], ['jobs']]); assert.deepEqual(w(['index'], 'guide', 'list', 'contact').ask, [], 'three are at work'); assert.deepEqual(w(['index', 'guide'], 'guide', 'list', 'contact').ask, [['price']], 'one has ended: the next one'); assert.deepEqual(whoBuilds(null, rows, [], () => false), { mine: [], ask: [], later: [] });
});
await t.check('the lines, and the task a helper is given: its first step writes the file it is counted by, an empty one counts for nothing', () => {
  const who = whoBuilds({ groups }, rows, ['index'], () => false); const l = helperLine(who, rows); assert.match(l, /^NOW: the designs still to build have little in common\. Start 3 helpers in your next step.*: stardust\/replica\/helpers\/guide\.task\.md for guide \(1 page\); \S+list\.task\.md for list, topics \(2 pages, built from the same blocks\); .*\. You build article \(2 pages\), after what the home page needs$/);
  assert.match(helperLine(who, rows, true), /While this check runs begin with article: its own blocks and documents only$/); assert.match(helperLine({ ...who, ask: [['guide']], later: [['list', 'topics'], ['contact']] }, rows), /Start a helper in .*As soon as one has ended, the next: list, topics \(.*\); contact \(1 page\)\./);
  assert.match(helperMissing(who), /^In the same step start 3 helpers, .*guide\.task\.md, \S+list\.task\.md, \S+contact\.task\.md\. None has begun$/); assert.equal(helperMissing({ ask: [] }), ''); assert.equal(logOf(['A & b', 'c']), 'stardust/replica/helpers/A-b.md');
  const task = taskText(['list', 'topics'], rows, { dir: 'stardust/scripts/replica', host: 'https://main--a--b.aem.page' }); assert.match(task, /- list https:\/\/x\.test\/list\n   - topics https/); assert.match(task, /page-file\.mjs off list topics https:\/\/main--a--b\.aem\.page`/); assert.equal(hasLog(t.cwd)(['list']), false);
  t.put(logOf(['list']), 'started\n'); assert.equal(hasLog(t.cwd)(['list']), false, 'the word alone'); const r0 = spawnSync('sh', ['-c', /^ +(printf .*)$/m.exec(task)[1]], { cwd: t.cwd, encoding: 'utf8' }); assert.equal(r0.status, 0, r0.stderr); assert.match(t.get(logOf(['list'])), /^helper: list\nbegun: \d{4}-\d\d-\d\dT[\d:]+Z\npages: list, topics\n$/); assert.equal(hasLog(t.cwd)(['list']), true); assert.equal(hasLog(t.cwd, Date.now() + 39 * 60000)(['list']), true); assert.equal(hasLog(t.cwd, Date.now() + 41 * 60000)(['list']), false, 'broken off'); rmSync(join(t.cwd, 'stardust/replica/helpers'), { recursive: true });
});
const html = (name) => `<html><body><main>${Array.from({ length: LARGE + 10 }, (_, i) => `<div class="${name}-${'abcdefghij'[i % 10]}"><p>${name} ${i} words here</p></div>`).join('')}</main></body></html>`; const LINE = /^NOW: the designs still to build/; let r; const lines = () => r.out.split('\n'); const end = () => r.out.trim().split('\n').at(-1); const home = (n) => t.put('content/index.html', `<main><div>index ${n}</div></main>`);
await t.check('the first check of the home page says it with its result, the next one first, until the helpers have begun; then it names the main agent\'s type', async () => {
  const state = JSON.parse(t.get('stardust/state.json')); for (const p of state.pages) p.type = kinds[p.slug]; t.put('stardust/state.json', JSON.stringify(state)); const docs = Object.fromEntries(slugs.map((s) => [s, t.get(`content/${s}.html`)]));
  for (const s of slugs) { t.put(`stardust/current/pages/${s}.html`, s === 'contact' ? '<main><p>Write to us</p></main>' : html(kinds[s])); if (s !== 'index') rmSync(join(t.cwd, `content/${s}.html`)); }
  r = await t.freeze(); assert.equal(r.code, 0, r.out); cpSync(join(dirname(fileURLToPath(import.meta.url)), '../../../spec/scripts'), join(t.cwd, 'stardust/scripts/spec'), { recursive: true, filter: (f) => !/\/test$/.test(f) });
  r = await t.run('--only', 'index'); const at = lines().findIndex((l) => LINE.test(l)); assert.ok(at > lines().findIndex((l) => /^\[1\/1\] index: ✗/.test(l)), r.out); assert.equal(lines().filter((l) => LINE.test(l)).length, 1); assert.match(end(), /^NEXT: the home page.*\. In the same step start .*task\.md\. None has begun$/, 'in the line that is read in any case');
  home(2); r = await t.run('--only', 'index'); assert.match(lines()[0], /^NOW: the designs .*begin with \w+: its own/); assert.doesNotMatch(r.out, /^NOW: do not wait for this check/m, 'one line, not two'); assert.match(end(), /None has begun$/);
  const { groups: g } = JSON.parse(t.get('stardust/replica/gates/check/helpers.json')); assert.equal(g[0][0], 'article'); for (const [i, x] of g.slice(1).entries()) { if (i < 3) assert.match(t.get(logOf(x, 'task.md')), /^# Your task/); t.put(logOf(x), `helper: a\nbegun: ${new Date().toISOString()}\npages: x\n`); }
  home(3); r = await t.run('--only', 'index'); assert.doesNotMatch(r.out, /^NOW: the designs|None has begun/m); assert.match(lines()[0], /^NOW: do not wait for this check.* meanwhile: article \(2 pages, the first is one\).*\. Helpers build guide, /);
  t.put('content/one.html', docs.one); home(4); r = await t.run('--only', 'index'); assert.deepEqual(lines().filter((l) => /^NOW: (the designs|do not wait for this check)/.test(l)), [], 'what is open is the helpers\''); assert.equal(t.steps('helpers').length, 1); assert.equal(t.steps('helpers asked').length, 2);
});
t.end();
