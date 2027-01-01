#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** records-safe.mjs: which live records are on this machine alone, with a real git and a server beside it; when the line comes, and when not again.   Run: node records-safe.test.mjs */
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { PAGES, TOLD, pageOf, remind, safeLine, unsafe } from '../records-safe.mjs';

const dir = mkdtempSync(join(tmpdir(), 'records-safe-')); const cwd = join(dir, 'run'); let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const G = 'stardust/replica/gates'; const git = (...a) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const put = (f, t = 'x', minutes = 0) => { const p = join(cwd, f); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, t); if (minutes) { const at = (Date.now() - minutes * 60000) / 1000; utimesSync(p, at, at); } };
const record = (slug, w = 360, minutes = 0) => { put(`${G}/all-${w}/${slug}/baseline.json`, '{}', minutes); put(`${G}/all-${w}/${slug}/baseline.0a1b2c3d.px`, 'p', minutes); put(`${G}/all-${w}/${slug}/baseline.png`, 'big', minutes + 500); };
const numbers = async () => { const u = await unsafe(cwd); return u && [u.open.size, u.here, u.unsent]; };
try {
  await check('a live record is its data and its small copy, at every width and in an archetype\'s folder; nothing else of the gates', () => {
    for (const f of [`${G}/all-360/news-a/baseline.json`, `${G}/all-2560/news-a/baseline.0a1b2c3d.px`, `${G}/news-a-1440/baseline.json`, `sub/${G}/all-360/news-a/baseline.px`]) assert.equal(pageOf(f), 'news-a', f);
    for (const f of [`${G}/all-360/news-a/baseline.png`, `${G}/all-360/news-a/rechecks.json`, `${G}/all-360/news-a/states/1/baseline.json`, `${G}/check/pages/news-a.json`, `${G}/menus/360-a.json`, 'content/baseline.json']) assert.equal(pageOf(f), null, f);
  });
  mkdirSync(cwd); await check('no repository: nothing is said', async () => { assert.equal(await unsafe(cwd), null); assert.equal(safeLine(null), null); });
  git('init', '-q', '-b', 'main'); put('.gitignore', '*.png\nstardust/.work/\n'); record('home'); record('home', 768); record('one');
  await check('before the first commit, without a server: two pages not committed, the large pictures that git leaves out do not count', async () => assert.deepEqual(await numbers(), [2, 2, 0]));
  git('add', '-A'); await check('only put in line for a commit: not committed', async () => assert.deepEqual(await numbers(), [2, 2, 0])); git('commit', '-qm', 'a');
  await check('committed, and no server at all: nothing more can be asked', async () => assert.deepEqual(await numbers(), [0, 0, 0]));
  execFileSync('git', ['init', '-q', '--bare', join(dir, 'server.git')]); git('remote', 'add', 'origin', join(dir, 'server.git')); await check('a server that has nothing yet: both are not pushed', async () => assert.deepEqual(await numbers(), [2, 0, 2]));
  git('push', '-q', '-u', 'origin', 'main'); await check('pushed: safe', async () => assert.deepEqual(await numbers(), [0, 0, 0]));
  record('two'); git('add', '-A'); git('commit', '-qm', 'b'); put(`${G}/all-360/one/baseline.json`, '{"new":1}'); rmSync(join(cwd, `${G}/all-360/home/baseline.0a1b2c3d.px`)); put(`${G}/all-360/home/baseline.99999999.px`);
  await check('one committed and not pushed, one changed, one with a new copy of its picture', async () => assert.deepEqual(await numbers(), [3, 2, 1])); git('add', '-A'); git('commit', '-qm', 'c'); git('push', '-q');
  await check('a page that is taken out again is nothing to lose', async () => { rmSync(join(cwd, `${G}/all-360/two`), { recursive: true }); assert.deepEqual(await numbers(), [0, 0, 0]); git('add', '-A'); git('commit', '-qm', 'd'); assert.deepEqual(await numbers(), [0, 0, 0]); git('push', '-q'); });
  await check('the line: from 25 pages on, or when one is 30 minutes old, with the numbers', () => {
    const now = Date.now(); const of = (n, minutes, here = n, unsent = 0) => ({ open: new Map(Array.from({ length: n }, (_, i) => [`p${i}`, now - minutes * 60000])), here, unsent });
    assert.equal(safeLine(of(0, 0), now), null); assert.equal(safeLine(of(PAGES - 1, 29), now), null); assert.match(safeLine(of(PAGES, 1, 20, 5), now), /^NOW: the live records of 25 page\(s\) are on this machine alone \(20 not committed, 5 committed and not pushed; the oldest for 1 min\): commit stardust\/ and push\./); assert.doesNotMatch(safeLine(of(PAGES, 1), now), /groups/); assert.match(safeLine(of(PAGES + 1, 1), now), /: commit them in groups of 25 pages and push after each group\. /); assert.match(safeLine(of(1, 30), now), /of 1 page\(s\) .*\(1 not committed; the oldest for 30 min\)/);
  });
  await check('said once, and again after ten minutes, also when another process has said it; no lock and no commit of its own', async () => {
    record('old', 360, 31); const said = []; const at = Date.now(); const before = git('rev-parse', 'HEAD'); const go = (min) => remind(cwd, (l) => said.push(l), at + min * 60000); assert.equal(await go(0), true); assert.equal(await go(1), false); assert.equal(await go(9), false); assert.equal(said.length, 1); assert.ok(existsSync(join(cwd, TOLD)));
    const t = (at + 8 * 60000) / 1000; utimesSync(join(cwd, TOLD), t, t); assert.equal(await go(12), false, 'the other one said it at 8'); assert.equal(await go(19), true); assert.equal(said.length, 2); assert.equal(git('rev-parse', 'HEAD'), before); assert.ok(!existsSync(join(cwd, '.git/index.lock')));
  });
  await check('7,400 records: one look takes less than two seconds', async () => {
    for (let i = 0; i < 1480; i += 1) for (const w of [360, 768, 1024, 1440, 2560]) put(`${G}/all-${w}/p${i}/baseline.json`, '{}'); let from = Date.now(); assert.equal((await unsafe(cwd)).open.size, 1481); const a = Date.now() - from;
    git('add', '-A'); git('commit', '-qm', 'many'); git('push', '-q'); from = Date.now(); assert.equal((await unsafe(cwd)).open.size, 0); const b = Date.now() - from; console.log(`  ${a} ms with all of them open, ${b} ms with none`); assert.ok(Math.max(a, b) < 2000, `${a} ${b}`); assert.ok(statSync(cwd));
  });
} finally { rmSync(dir, { recursive: true, force: true }); }
console.log(failed ? `\nrecords-safe: ${failed} check(s) failed` : '\nrecords-safe: all checks passed'); process.exitCode = failed ? 1 : 0;
