#!/usr/bin/env node
// skills/rollout/scripts/test/verify-h1.test.mjs — the <h1> rule of Phase E: one per page, or the count --h1-counts lists
// for the page. Offline (--root). Run: node plugins/stardust/skills/rollout/scripts/test/verify-h1.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'verify.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const verify = (body, counts) => {
  const root = mkdtempSync(join(tmpdir(), 'rv-'));
  const put = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: [{ slug: 'about', path: '/about', delivery: { status: 'deployed' } }] }));
  put('site/about.html', body);
  const extra = [];
  if (counts !== undefined) { put('h1-counts.json', typeof counts === 'string' ? counts : JSON.stringify(counts)); extra.push('--h1-counts', join(root, 'h1-counts.json')); }
  const r = spawnSync(process.execPath, [SCRIPT, '--root', join(root, 'site'), '--out', join(root, 'stardust/rollout'), ...extra], { cwd: root, encoding: 'utf8' });
  const page = JSON.parse(readFileSync(join(root, 'stardust/rollout/coverage/pages.json'), 'utf8')).pages[0];
  rmSync(root, { recursive: true, force: true });
  return { ...r, page };
};
const TWO = '<main><h1>A</h1><h1>B</h1></main>';

check('without --h1-counts a page renders exactly one <h1>', () => {
  assert.equal(verify('<main><h1>A</h1></main>').page.delivery.status, 'verified');
  const two = verify(TWO);
  assert.equal(two.status, 1, two.stdout);
  assert.equal(two.page.delivery.error, 'page should render exactly one <h1>, found 2');
});
check('--h1-counts holds a page to the count it lists', () => {
  assert.equal(verify(TWO, { about: 2 }).page.delivery.status, 'verified');
  assert.equal(verify('<main><h2>A</h2></main>', { about: 0 }).page.delivery.status, 'verified');
  assert.equal(verify(TWO, { about: 0 }).page.delivery.error, 'page should render 0 <h1> (--h1-counts), found 2');
});
check('a page --h1-counts does not list renders one', () => {
  assert.equal(verify(TWO, { other: 2 }).page.delivery.error, 'page should render exactly one <h1>, found 2');
});
check('an unreadable or malformed --h1-counts is a usage error (exit 2), never a pass', () => {
  assert.equal(verify(TWO, '{not json').status, 2);
  assert.equal(verify(TWO, { about: 'two' }).status, 2);
  assert.equal(verify(TWO, [2]).status, 2);
});

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
