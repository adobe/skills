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
import { homePath, openLine, openTypes } from '../open-work.mjs';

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
bg('clean', '--all'); rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\nopen-work: ${failed} check(s) failed` : '\nopen-work: all checks passed'); process.exitCode = failed ? 1 : 0;
