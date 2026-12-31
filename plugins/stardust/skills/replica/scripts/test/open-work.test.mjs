#!/usr/bin/env node
/**
 * open-work.mjs and `wait` of run-bg.mjs: while the live pages are captured a wait does not sit when a page type can be built and is not published. It ends at once with
 * that work as its last line, once for each type, the home page first; a second wait for the same sits and still names it last. No browser, about 10 s.
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { homeOwed, homePath, openLine, openTypes } from '../open-work.mjs';
import { ROUNDS } from '../check-once.mjs';

const RUN = join(dirname(fileURLToPath(import.meta.url)), '..', 'run-bg.mjs'); const cwd = mkdtempSync(join(tmpdir(), 'open-work-')); const G = 'stardust/replica/gates';
const put = (f, t = '{}') => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), typeof t === 'string' ? t : JSON.stringify(t)); };
const bg = (...a) => { const t0 = Date.now(); const r = spawnSync(process.execPath, [RUN, ...a], { cwd, encoding: 'utf8', env: { ...process.env, RUN_BG_POLL_MS: '100' } }); return { code: r.status, out: r.stdout, last: r.stdout.trim().split('\n').at(-1), ms: Date.now() - t0, err: r.stderr }; };
let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const page = (slug, type, path = `/${slug}`) => ({ slug, type, url: `https://example.com${path}` }); const pages = [page('index', 'home', '/'), page('a1', 'article'), page('b1', 'offer'), page('b2', 'offer', '/b2.html')];
const sent = (...l) => put('content/.deploy-ledger.json', Object.fromEntries(l.map((p) => [p, { status: 'previewed' }]))); const captured = (slug) => put(`${G}/all-360/${slug}/baseline.json`); const held = (...l) => put(`${G}/check/freeze.json`, { held: Object.fromEntries(l.map((s) => [s, 1])) });

check('which types are open: home alone until its first check, then the type with the most pages; published, seen and not captured are none', () => {
  const at = (cap, sentNow = [], seen = []) => openTypes(pages, { captured: (p) => cap.includes(p.slug), published: (p) => sentNow.includes(p.slug), seen: (p) => seen.includes(p.slug) }).map((x) => x.first);
  assert.deepEqual(at([]), []); assert.deepEqual(at(['index', 'a1', 'b2']), ['index']); assert.deepEqual(at(['index', 'a1'], ['index']), [], 'nothing of the others before its first check'); assert.deepEqual(at(['a1', 'b2']), ['b2', 'a1'], 'home comes late: the others');
  assert.deepEqual(at(['index', 'a1', 'b2'], ['index'], ['index']), ['b2', 'a1']); assert.deepEqual(at(['index', 'a1', 'b1'], ['index', 'b2'], ['index', 'a1']), []);
  assert.equal(openLine([]), ''); assert.match(openLine([{ type: 'offer', pages: 2, first: 'b2' }, { type: 'article', pages: 1, first: 'a1' }]), /^NEXT: do not wait\. The page type offer \(2 pages, the first is b2\) [^\n]*--only b2\. So can 1 more type\(s\): a1\. Wait only if a helper of yours is on all of them$/);
});
check('the home page: the one at the site\'s own address; where a site sends its visitors on to /gb, the one page of type home; a list without one has none', () => {
  const of = (originUrl, ...l) => homePath({ site: { originUrl }, pages: l }); const gb = page('gb', 'home', '/gb'); const about = page('about', 'text');
  assert.equal(of('https://example.com', gb, about), '/gb'); assert.equal(of('https://example.com/gb', gb, about), '/gb'); assert.equal(of('https://example.com/', page('index', 'landing', '/'), gb), '/', 'its address goes first'); assert.equal(of('https://example.com', about), '/');
  assert.equal(of('https://example.com', gb, page('fr', 'home', '/fr')), '/', 'two of them: nobody knows'); assert.equal(of('https://example.com', { ...gb, duplicateOf: 'x' }, about), '/'); assert.equal(homePath(null), '/');
});
const MIN = 60000; const NOW = Date.parse('2026-12-31T06:35:00Z'); const ago = (m) => NOW - m * MIN; const rec = (fails, more = {}, row = {}) => ({ slug: 'index', at: new Date(ago(1)).toISOString(), build: 'https://main--x--y.aem.page/', widths: { 360: { pass: false, pct: 0.5, fails, ...row }, 1440: { pass: true, pct: 0.1 } }, ...more });
const C = ['node', 'stardust/scripts/replica/check-once.mjs']; const owed = (record, jobs = [], first = ago(18)) => homeOwed({ slug: 'index', record, first, jobs: jobs.map(([m, ...args]) => ({ from: ago(m), args: [...C, ...args] })), now: NOW });
check('the home page failed and nobody checks it: it goes first, with the command as it has to be typed; --again after the last round, once', () => {
  const a = owed(rec(1)); assert.deepEqual([a.first, a.again, a.at, a.since], ['index', false, ['360'], ago(1)]); assert.match(openLine([a], 'S'), /^NEXT: the home page first\. It failed \d+ min ago at 360 .*: node S\/run-bg\.mjs start --name home-after-1 --slots 9 -- node S\/check-once\.mjs --only index --eds-host https:\/\/main--x--y\.aem\.page\. Build and check nothing else .* A helper goes on with its own pages$/);
  assert.match(openLine([owed(rec(ROUNDS))], 'S'), /--name home-after-3-again .* --only index --again --eds-host/); const more = owed(rec(ROUNDS, { again: true })); assert.equal(more.again, false, 'one more at once, as homeNext says'); assert.doesNotMatch(openLine([more], 'S'), /--again/); assert.equal(owed(rec(1, {}, { fails: 2, counts: 3 })).again, true, 'a round that was told and not counted yet');
});
check('the home page is not named: it passed, owes its actions, could not be measured, has no check left, was never checked, its hour is over', () => {
  for (const [what, r, first] of [['passed', rec(0, {}, { pass: true })], ['owed', rec(0, {}, { owed: true })], ['an error', rec(0, {}, { pct: null, error: 'x' })], ['not judged', rec(1, { pending: 360 })], ['none left', rec(ROUNDS, { again: true, early: true })], ['none left', rec(ROUNDS, { again: true, late: true })], ['no record', null], ['the hour', rec(1), ago(60)], ['no log', rec(1), NaN]]) assert.equal(owed(r, [], first), null, what);
  assert.ok(owed(rec(1), [], ago(59)));
});
check('a check that will judge it is under way: not named. One that judged it before, one for other pages, a freeze or a look again, and one without --again where it needs it: named', () => {
  for (const j of [[0, '--only', 'index'], [0, '--only', 'a1,index'], [0], [0, 'check', '--only', 'index']]) assert.equal(owed(rec(1), [j]), null, j.join(' ')); assert.equal(owed(rec(ROUNDS), [[0, '--only', 'index', '--again']]), null);
  for (const j of [[5, '--only', 'index'], [5], [0, '--only', 'a1'], [30, 'freeze'], [0, 'recheck']]) assert.ok(owed(rec(1), [j]), j.join(' ')); assert.equal(owed(rec(ROUNDS), [[0, '--only', 'index,a1']]).again, true, 'set aside, not measured');
});
put('stardust/state.json', { site: { originUrl: 'https://example.com/' }, pages }); put(`${G}/check/log.jsonl`, ''); put('stardust/scripts/replica/check-once.mjs', 'setTimeout(() => {}, 60000);\n'); put('other.mjs', 'setTimeout(() => {}, 60000);\n'); held('index', 'a1', 'b1', 'b2');
const waits = () => readFileSync(join(cwd, `${G}/check/log.jsonl`), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
check('nothing captured: it sits; the home page is there: it ends at once and says so last; the next one sits and says it again', () => {
  bg('start', '--name', 'freeze', '--', process.execPath, 'stardust/scripts/replica/check-once.mjs', 'freeze'); captured('index'); for (const p of ['index', 'a1', 'b1', 'b2']) put(`content/${p}.html`, '<main></main>'); let r = bg('wait', '--max', '2'); assert.equal(r.code, 75, r.err); assert.ok(r.ms > 1900); assert.doesNotMatch(r.out, /NEXT:/, 'still held: the freeze is not done with it'); assert.deepEqual(waits(), []);
  held('a1', 'b1', 'b2'); r = bg('wait', '--max', '20'); assert.ok(r.ms < 5000, `${r.ms} ms`); assert.equal(r.code, 75); assert.match(r.last, /^NEXT: do not wait\. The home page \(index\) /); assert.doesNotMatch(r.out, /run `wait` again/);
  r = bg('wait', '--max', '2'); assert.ok(r.ms > 1900, 'once for each type'); assert.match(r.last, /^NEXT: do not wait\. The home page/); assert.deepEqual(waits().map((x) => [x.step, x.open]), [['waited beside work', ['home']]]); assert.ok(waits()[0].took >= 1.9);
});
check('home is checked: the other types end one wait together; published: nothing is said; a job of another script waits as before', () => {
  sent('/index'); put(`${G}/check/pages/index.json`); captured('a1'); captured('b2'); held('b1'); let r = bg('wait', '--max', '20'); assert.ok(r.ms < 5000); assert.match(r.last, /The page type offer \(2 pages, the first is b2\)[^\n]*1 more type\(s\): a1/); assert.match(bg('status').last, /The page type offer/);
  sent('/index', '/a1', '/b2'); r = bg('wait', '--max', '1'); assert.match(r.last, /run `wait` again as your next step/);
  bg('clean', '--all'); sent('/index'); bg('start', '--name', 'other', '--', process.execPath, 'other.mjs'); r = bg('wait', '--max', '1'); assert.doesNotMatch(r.out, /NEXT:/);
});
check('played with jobs: home failed: it stands last in `status` and `wait`, also when nothing else runs, and ends one wait; its check runs, asked for or not: the next type, as before; the first of another design begins then', () => {
  bg('clean', '--all'); const at = (m) => new Date(Date.now() - m * MIN).toISOString(); const failed = (more = {}) => put(`${G}/check/pages/index.json`, { ...rec(1), at: at(1), ...more }); put(`${G}/check/log.jsonl`, `${JSON.stringify({ at: at(20), cmd: 'freeze', slug: 'index' })}\n${JSON.stringify({ at: at(9), cmd: 'check', step: 'picture', slug: 'index' })}\n`);
  failed(); const HOME = /^NEXT: the home page first\. It failed 1 min ago at 360 /; assert.match(bg('status').last, HOME, 'no job at all'); bg('start', '--name', 'freeze', '--', process.execPath, 'stardust/scripts/replica/check-once.mjs', 'freeze'); assert.match(bg('status').last, HOME); assert.doesNotMatch(bg('status').out, /The page type/);
  failed({ at: at(0.9) }); let r = bg('wait', '--max', '20'); assert.ok(r.ms < 5000, `${r.ms} ms`); assert.match(r.last, HOME); assert.doesNotMatch(r.out, /run `wait` again/); r = bg('wait', '--max', '2'); assert.ok(r.ms > 1900, 'once for each failure'); assert.match(r.last, HOME);
  bg('start', '--name', 'home2', '--', process.execPath, 'stardust/scripts/replica/check-once.mjs', '--only', 'index'); for (const a of [['status'], ['status', 'freeze'], ['wait', '--max', '1', 'freeze']]) assert.match(bg(...a).last, /^NEXT: do not wait\. The page type offer/, a.join(' '));
  failed({ at: at(-0.1) }); assert.match(bg('status').last, /^NEXT: the home page first/, 'it has judged home and goes on with others'); put(`${G}/check/log.jsonl`, `${JSON.stringify({ at: at(61), cmd: 'check', step: 'picture', slug: 'index' })}\n`); assert.match(bg('status').last, /The page type offer/, 'after its hour the others');
});
bg('clean', '--all'); rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\nopen-work: ${failed} check(s) failed` : '\nopen-work: all checks passed'); process.exitCode = failed ? 1 : 0;
