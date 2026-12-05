#!/usr/bin/env node
// skills/rollout/scripts/test/verify.test.mjs — Phase E on a reskin project: no page is verified while a
// reskin/donor-modules.md module is not built (vocabulary-check); a project without donor-modules.md is
// unchanged. Offline (--root). Run: node plugins/stardust/skills/rollout/scripts/test/verify.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'verify.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const MODULES = '| # | Module | EDS block | Disposition | Where seen | Description |\n|---|---|---|---|---|---|\n| M1 | Breadcrumb | default content | feature: trail from the page path (scripts/) | s.png | a |\n';
function project({ modules = MODULES, crumbs = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'rv-'));
  const put = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: [{ slug: 'about', path: '/about', delivery: { status: 'deployed' } }] }));
  put('site/about.html', '<main><h1>About</h1></main>');
  put('blocks/header/header.js', 'export default function decorate() {}');
  if (modules) put('stardust/reskin/donor-modules.md', modules);
  if (crumbs) put('scripts/crumbs.js', crumbs);
  return root;
}
const verify = (root) => {
  const r = spawnSync(process.execPath, [SCRIPT, '--root', join(root, 'site'), '--out', join(root, 'stardust/rollout')], { cwd: root, encoding: 'utf8' });
  const page = JSON.parse(readFileSync(join(root, 'stardust/rollout/coverage/pages.json'), 'utf8')).pages[0];
  rmSync(root, { recursive: true, force: true });
  return { ...r, page };
};

check('a reskin project with an unbuilt donor module verifies no page and exits 1', () => {
  const r = verify(project());
  assert.equal(r.status, 1, r.stdout);
  assert.equal(r.page.delivery.status, 'failed');
  assert.match(r.page.delivery.error, /^vocabulary: 1 donor module\(s\) not built: M1/);
});
check('once the feature carries its tagged code the page verifies', () => {
  const r = verify(project({ crumbs: '// stardust-module: M1 nav.breadcrumbs\nexport function crumbs() {}\n' }));
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.page.delivery.status, 'verified');
});
check('a project without donor-modules.md (not reskin) is unchanged', () => {
  const r = verify(project({ modules: null }));
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.page.delivery.status, 'verified');
});

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
