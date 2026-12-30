#!/usr/bin/env node
/* eslint-disable max-len, object-curly-newline */
/**
 * features-beside.mjs: a check of the pages has the features used that no check used yet or that failed, after the pages judged for the first time; a fault is
 * said with the pages' faults and costs no page a round; one that worked is left alone until the end; no report comes of it, so close-run still asks for all.
 * Real Chrome, local servers. Run: node features-beside.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';
import { besideLines, featuresBeside, noList } from '../features-beside.mjs';
import { withBrowser } from '../run-queue.mjs';
import { seenOnSource } from '../../../dynamics/scripts/used.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:900px;padding:20px;box-sizing:border-box;background:#e8eef7}\n';
const t = await siteFixture('features-beside', { slugs: ['index', 'news', 'slow'], css: CSS, body: (p) => `<main><section><h1>The page called ${p}</h1></section></main>${p === 'slow' ? '<script src="/scripts/slow.js"></script>' : ''}`, code: { 'scripts/slow.js': '1;', 'data.json': '{"data":[{"a":1}]}' }, waits: { 'scripts/slow.js': 5000 } });
if (!t) process.exit(0);
const PARITY = 'stardust/dynamics/parity.json'; const USED = 'stardust/qa/features-used.json'; const used = () => JSON.parse(t.get(USED)); const uses = () => { try { return t.steps('features'); } catch { return []; } };
const NEWS = { id: 'news', feature: 'News list', class: 'data', status: 'open', checks: [{ type: 'fetch-json', url: '/data.json', minRows: 2 }] };
const TITLE = { id: 'title', feature: 'Title', class: 'data', status: 'open', checks: [{ type: 'dom-count', path: '/news', selector: 'h1', min: 1 }] };
const TYPED = { id: 'typed', feature: 'Slides', class: 'motion', status: 'done', updates: { source: 'nobody', here: 'nobody' }, checks: [{ type: 'dom-count', path: '/news', selector: 'h1', min: 1 }] };
const list = (...features) => t.put(PARITY, JSON.stringify({ features })); let r; let was;
const begun = async (children) => { for (let i = 0; i < 100 && !children.size; i += 1) await new Promise((ok) => { setTimeout(ok, 50); }); assert.ok(children.size, 'the feature check did not start'); }; // end() before that ends it unused
rmSync(join(t.cwd, PARITY));
await t.check('no list: not a word before every type has a page on the host, then one line that asks for it', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run('--only', 'index,news'); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /feature/);
  t.put('content/news.html', '<main><div>news 2</div></main>'); r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal(r.out.match(/NOW: the first page of every type is on the host, and the feature list is not there/g).length, 1); assert.equal(uses().length, 0);
});
await t.check('an empty list is offered only where the capture shows nothing', () => {
  assert.match(r.out, /The capture shows no feature\. Has the site none\? \{ "features": \[\] \}/); const at = { found: join(t.cwd, 'd.json'), pages: join(t.cwd, 'saved') };
  t.put('saved/a.html', '<form action="/x"><input></form><button>Go</button>'); t.put('saved/b.html', '<div role="tab">One</div><p>formal</p>'); t.put('d.json', JSON.stringify({ findings: [{ class: 'T' }, { class: 'F' }] }));
  const seen = seenOnSource(at); assert.deepEqual(seen, ['1 found by dynamics-detect', 'forms on 1 of 2 pages', 'controls that open or switch something on 2 of 2 pages']); assert.doesNotMatch(noList(seen), /\[\]|none/); assert.match(noList(seen), /The live pages have 1 found by dynamics-detect, forms/);
});
await t.check('a feature that does not work and one that nothing uses are named, no page loses a round, and there is no report', async () => {
  list(NEWS, TITLE, TYPED); rmSync(join(t.cwd, 'stardust/replica/gates/check/pages/slow.json')); r = await t.run(); assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^BEFORE YOU FINISH: News list: fetch-json: /m); assert.match(r.out, /^BEFORE YOU FINISH: Slides: no check uses it \(dom-count\)$/m); assert.match(r.out, /features: 1 of 3 worked when they were used\. Repair what does not work now, and publish once/);
  assert.match(t.get('stardust/replica/gates/check/summary.md'), /^Does not work: News list: fetch-json/m); for (const p of ['index', 'news', 'slow']) { assert.equal(t.record(p).pass, true); assert.ok(!t.record(p).fails); }
  assert.ok(!existsSync(join(t.cwd, 'stardust/qa/dynamics-report.json')), 'close-run would take it for the answer about the build');
});
await t.check('while a page is open what fails is work beside the pages, eight lines at most; then it comes before the end. What no check has used is one line for all, and no work', () => {
  const say = (u) => `${u.feature}: ${u.why}`; const x = { broken: [{ feature: 'Film', why: 'does not play' }], never: [{ id: 'map' }, { feature: 'Search' }] };
  assert.deepEqual(besideLines(x, say, 3), ['BESIDE THE PAGES: Film: does not play', 'not used by any check yet, the next one does it: map, Search']); assert.match(besideLines(x, say, 0)[0], /^BEFORE YOU FINISH: Film/); assert.deepEqual(besideLines({ broken: [], never: [] }, say, 3), []); const many = besideLines({ broken: Array(10).fill(x.broken[0]), never: [] }, say, 3); assert.equal(many.length, 9); assert.equal(many[8], '… and 2 more that do not work, in summary.md');
});
await t.check('it came after the page judged for the first time', () => { const shot = t.steps('picture').filter((x) => x.slug === 'slow').pop(); assert.ok(used().title.at > shot.at, `${used().title.at} ${shot.at}`); });
await t.check('nothing changed: used once more, then no more, and it stays named', async () => {
  const at = used().news.at; r = await t.run(); assert.notEqual(used().news.at, at); assert.equal(used().news.fails, 2); const n = uses().length; r = await t.run(); assert.equal(uses().length, n); assert.match(r.out, /^BEFORE YOU FINISH: News list: .*\(used twice, not again before something changes here/m); assert.match(r.out, /features: 1 of 3 worked when they were used\. /);
});
await t.check('repaired: only those are used again, and the summary is without them', async () => {
  was = used(); t.put('data.json', '{"data":[{"a":1},{"a":2}]}'); t.put('scripts/slow.js', '2;'); list(NEWS, TITLE, { ...TYPED, status: 'open' }); r = await t.run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /BEFORE YOU FINISH|BESIDE THE PAGES|do not work|dynamics-check/); assert.match(r.out, /features: 3 of 3 worked when they were used\. Once more all of them after the last change/);
  assert.equal(used().title.at, was.title.at); assert.notEqual(used().news.at, was.news.at); assert.doesNotMatch(t.get('stardust/replica/gates/check/summary.md'), /Does not work/);
});
await t.check('all worked: the next check uses none; another host is another build', async () => { const n = uses().length; assert.equal(n, 3); r = await t.run(); assert.equal(uses().length, n); });
await t.check('the check does not wait for ever: a feature that does not end is stopped, noted as nothing, and the next check has it', async () => {
  const here = process.cwd(); process.chdir(t.cwd); const from = Date.now();
  try {
    list(NEWS, TITLE, { id: 'long', feature: 'Long', class: 'data', status: 'open', checks: [{ type: 'consent-gate', path: '/news', forbiddenHosts: ['x.test'] }, { type: 'consent-gate', path: '/news', forbiddenHosts: ['x.test'] }] });
    const children = new Set(); const end = featuresBeside({ origin: t.page, first: Promise.resolve(), ready: () => true, browsers: 3, children, log: () => {}, tailMs: 3000 }); await begun(children); const lines = await end();
    assert.ok(Date.now() - from < 12000, String(Date.now() - from)); assert.match(lines.join('\n'), /features: 2 of 3 worked when they were used, 1 not used yet/); assert.equal(used().long, undefined);
  } finally { process.chdir(here); }
});
await t.check('it takes a place of its own, never one that the check beside it is using', async () => {
  const here = process.cwd(); process.chdir(t.cwd); const go = async (tailMs) => { const children = new Set(); const end = featuresBeside({ origin: t.page, first: Promise.resolve(), ready: () => true, browsers: 1, children, log: () => {}, tailMs }); await begun(children); return end(); };
  try {
    list({ ...TITLE, id: 'own', feature: 'Own' }); await withBrowser(() => go(6000), { slots: 1 }); assert.equal(used().own, undefined, 'a second browser in the only place'); await go(60000); assert.equal(used().own.pass, true);
  } finally { process.chdir(here); }
});
await t.end();
