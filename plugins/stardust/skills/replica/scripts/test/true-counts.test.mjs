#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** true-counts.mjs: the numbers of a large site in progress.json: counted, written only when one differs, beside what the run wrote; nothing up to 150 pages.   Run: node true-counts.test.mjs */
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { putSiteSize, siteSize } from '../../../stardust/scripts/lib/large.mjs';
import { captures, putCounts, verdicts } from '../true-counts.mjs';

const dir = mkdtempSync(join(tmpdir(), 'true-counts-')); const file = join(dir, 'rollout/progress.json'); let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const pages = (n) => Array.from({ length: n }, (_, i) => ({ slug: `p${i}` })); const read = () => JSON.parse(readFileSync(file, 'utf8'));
check('up to 150 pages nothing is written', () => { const t = captures(pages(150), [360], () => true, file); assert.equal(t('p0'), false); assert.equal(verdicts([{ slug: 'p0', pass: true }], new Set(pages(150).map((p) => p.slug)), file), false); assert.ok(!existsSync(file)); });
const have = new Set(['p1 360', 'p1 768', 'p2 360']); const taken = captures(pages(151), [360, 768], (s, w) => have.has(`${s} ${w}`), file);
check('captures are counted from what is there, a page with one of its pictures is none yet', () => { assert.equal(taken('p1'), true); assert.deepEqual(read(), { counts: { captured: { pages: 1, pictures: 3, of: 151 } } }); });
check('the same numbers are not written again, a new picture is, and the run\'s units stay', () => {
  writeFileSync(file, JSON.stringify({ units: { article: { status: 'done' } }, ...read() })); const was = statSync(file).mtimeMs; assert.equal(taken('p1'), false); assert.equal(statSync(file).mtimeMs, was);
  have.add('p2 768'); assert.equal(taken('p2'), true); assert.deepEqual(read(), { units: { article: { status: 'done' } }, counts: { captured: { pages: 2, pictures: 4, of: 151 } } });
});
check('verdicts beside them: a page under way has none, one that is not in the list does not count', () => {
  const slugs = new Set(pages(151).map((p) => p.slug)); assert.equal(verdicts([{ slug: 'p1', pass: true }, { slug: 'p2', pass: false }, { slug: 'p3', pending: true, pass: false }, { slug: 'left', pass: true }], slugs, file), true); assert.deepEqual(read().counts, { captured: { pages: 2, pictures: 4, of: 151 }, judged: { pages: 2, passed: 1, of: 151 } }); assert.ok(read().units.article);
});
check('the site is larger than the run\'s list so far: counted of the whole, from the moment its size is known', () => {
  const f = join(dir, 'part/progress.json'); let size = 20; const now = captures(pages(20), [360], () => true, f, () => size); assert.equal(now('p0'), false); assert.ok(!existsSync(f)); size = 1480; assert.equal(now('p0'), true); assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')).counts.captured, { pages: 20, pictures: 20, of: 1480 });
  assert.equal(verdicts([{ slug: 'p0', pass: true }], new Set(['p0']), f, 1480), true); assert.deepEqual(JSON.parse(readFileSync(f, 'utf8')).counts.judged, { pages: 1, passed: 1, of: 1480 });
});
check('the size written down: only above 150, never smaller; the list counts once it is long itself, and a file that cannot be read is none', () => {
  const f = join(dir, 'site-size.json'); assert.equal(putSiteSize(150, 'list', f), false); assert.ok(!existsSync(f)); assert.equal(siteSize(116, f), 116); assert.equal(putSiteSize(1480, 'list', f), true); assert.equal(siteSize(116, f), 1480); assert.equal(putSiteSize(900, 'part', f), false); assert.equal(siteSize(0, f), 1480); assert.equal(siteSize(1471, f), 1471); writeFileSync(f, '{'); assert.equal(siteSize(116, f), 116);
});
check('a file that cannot be read is left alone', () => { writeFileSync(file, '{ "units": '); assert.equal(putCounts('judged', { pages: 1, passed: 1, of: 900 }, file), false); assert.equal(readFileSync(file, 'utf8'), '{ "units": '); });
rmSync(dir, { recursive: true, force: true }); console.log(failed ? `\ntrue-counts: ${failed} check(s) failed` : '\ntrue-counts: all checks passed'); process.exitCode = failed ? 1 : 0;
