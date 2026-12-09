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
const CRUMBS = '// stardust-module: M1 nav.breadcrumbs\nexport function crumbs() {}\n';
const SOURCE = '<nav class="crumbs"><a href="/">Home</a></nav><div class="menu" hidden><a href="/x">Medicine&reg; A</a></div><script>var a = "<a href=/y>Ghost</a>";</script><main><h1>About</h1></main>';
function project({ modules = MODULES, crumbs = null, source = null, nav = null, waivers = null, model = null, body = '<main><h1>About</h1></main>' } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'rv-'));
  const put = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
  const page = { slug: 'about', path: '/about', delivery: { status: 'deployed' } };
  if (source) { page.source = { currentStatePath: 'stardust/current/pages/about.json' }; put('stardust/current/pages/about.html', source); }
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: [page] }));
  put('site/about.html', body);
  if (model) put('stardust/reskin/content-model/about/content-model.json', JSON.stringify(model));
  put('blocks/header/header.js', 'export default function decorate() {}');
  if (modules) put('stardust/reskin/donor-modules.md', modules);
  if (crumbs) put('scripts/crumbs.js', crumbs);
  if (nav) put('site/nav.html', nav);
  if (waivers) put('stardust/rollout/completeness-waivers.json', JSON.stringify(waivers));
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
  const r = verify(project({ crumbs: CRUMBS }));
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.page.delivery.status, 'verified');
});
check('a project without donor-modules.md (not reskin) is unchanged', () => {
  const r = verify(project({ modules: null }));
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.page.delivery.status, 'verified');
});
check('a source link missing from the delivered page, hidden menu and breadcrumb included, fails it by name', () => {
  const r = verify(project({ crumbs: CRUMBS, source: SOURCE }));
  assert.equal(r.status, 1, r.stdout);
  assert.match(r.page.delivery.error, /^completeness: 2 source link\(s\)\/heading\(s\) missing \("Home", "Medicine® A"…\)/);
  assert.doesNotMatch(r.page.delivery.error, /Ghost/);
});
check('the links in the nav document count, so the page verifies', () => {
  const r = verify(project({ crumbs: CRUMBS, source: SOURCE, nav: '<ul><li><a href="/">Home</a></li><li><a href="/x">Medicine® A</a></li></ul>' }));
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.page.delivery.status, 'verified');
});
check('a waiver clears an item only with a reason', () => {
  const nav = '<a href="/">Home</a>';
  assert.equal(verify(project({ crumbs: CRUMBS, source: SOURCE, nav, waivers: [{ text: 'Medicine® A', reason: 'retired product' }] })).status, 0);
  assert.equal(verify(project({ crumbs: CRUMBS, source: SOURCE, nav, waivers: [{ text: 'Medicine® A' }] })).status, 1);
});

check('a reskin page keeps its source\'s <h1> count: two in the content model, two on the page, verified', () => {
  const model = { sections: [{ headings: [{ level: 'h1' }, { level: 'h2' }] }, { headings: [{ level: 'h1' }] }] };
  const r = verify(project({ crumbs: CRUMBS, model, body: '<main><h1>A</h1><h1>B</h1></main>' }));
  assert.equal(r.status, 0, r.stdout);
  assert.equal(r.page.delivery.status, 'verified');
});
check('a reskin page whose <h1> count differs from its source fails by name; no model means exactly one', () => {
  const none = verify(project({ crumbs: CRUMBS, model: { sections: [{ headings: [{ level: 'h2' }] }] } }));
  assert.equal(none.status, 1, none.stdout);
  assert.match(none.page.delivery.error, /^page should render 0 <h1> \(the source's count\), found 1/);
  const two = verify(project({ crumbs: CRUMBS, body: '<main><h1>A</h1><h1>B</h1></main>' }));
  assert.match(two.page.delivery.error, /^page should render exactly one <h1>, found 2/);
});

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
