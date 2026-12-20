#!/usr/bin/env node
// skills/rollout/scripts/test/inventory.test.mjs — the inventory.mjs contract: template grouping
// from the sidecars (an archetype with `template: null` groups under its own slug, with the
// siblings that name it; `type` last), the archetype as representative, the empty-modules
// report, delivery state preserved across re-runs, and a row added by `update-coverage.mjs --new`
// (origin marker in source.migratedHtml) kept across a re-run until the migrated tree holds it; a sidecar's
// widgets[] through inventory → blocks.mjs (kind widget, code path, no document rows) → plan.mjs, and inherited
// by content-pending siblings in archetypes-only mode; a pinned row (first page first) keeps its
// delivery across a re-render.
// Run: node plugins/stardust/skills/rollout/scripts/test/inventory.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'inventory.mjs');
const gate = join(HERE, '..', '..', '..', 'replica', 'scripts', 'gate-all.mjs');
const { selectPages } = await import(pathToFileURL(gate));
const root = mkdtempSync(join(tmpdir(), 'rollout-inventory-test-'));
const migrated = join(root, 'migrated');
const out = join(root, 'rollout');
const sidecarName = (leaf) => (leaf === 'index.html' ? '_meta.json' : `${leaf.replace(/\.html$/, '')}._meta.json`);
const page = (rel, meta) => {
  const dir = join(migrated, dirname(rel));
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(migrated, rel), `<html><body><main>${rel}</main></body></html>`);
  writeFileSync(join(dir, sidecarName(rel.split('/').pop())), JSON.stringify(meta));
};
const run = (...args) => spawnSync(process.execPath, [SCRIPT, '--migrated', migrated, '--out', out, ...args], { encoding: 'utf8' });
const json = (p) => JSON.parse(readFileSync(join(out, p), 'utf8'));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

// Two archetypes whose sidecars leave `template` null (the migrate spec's form), two siblings naming
// the second one, and a unique page carrying only its type. No sidecar has modules yet.
page('index.html', { slug: 'home', type: 'home', fidelityTier: 'archetype', renderBranch: 'A', template: null, modules: [] });
page('tours/bali/index.html', { slug: 'tours-bali', type: 'program', fidelityTier: 'archetype', renderBranch: 'A', template: null, modules: [] });
page('tours/utah/index.html', { slug: 'tours-utah', type: 'program', fidelityTier: 'sibling', archetypeSource: 'tours-bali', template: 'tours-bali', modules: [] });
page('tours/alps.html', { slug: 'tours-alps', type: 'program', fidelityTier: 'sibling', archetypeSource: 'tours-bali', template: 'tours-bali', modules: [] });
page('faq/index.html', { slug: 'faq', type: 'unique', renderBranch: 'B', template: null, modules: [] });

check('--help prints the usage header (with the grouping rule) and writes nothing', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8', cwd: root });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Template grouping/); assert.match(r.stdout, /--site-url/);
  assert.deepEqual(readdirSync(root).sort(), ['migrated']);
});

const first = run('--site-url', 'https://example.test');
check('an archetype with template null groups under its own slug, together with its siblings; type is the last resort', () => {
  assert.equal(first.status, 0, first.stderr);
  const t = Object.fromEntries(json('coverage/templates.json').templates.map((x) => [x.id, x]));
  assert.deepEqual(Object.keys(t).sort(), ['home', 'tours-bali', 'unique'], Object.keys(t).join(','));
  assert.equal(t['tours-bali'].pageCount, 3); assert.deepEqual(t['tours-bali'].pages, ['tours-alps', 'tours-bali', 'tours-utah']);
  assert.equal(t.home.pageCount, 1); assert.equal(t.unique.pages[0], 'faq');
  assert.match(first.stdout, /Templates {3}3 \(home:1, tours-bali:3, unique:1\)/);
});
check('the representative of a template is its archetype, not the first slug', () => {
  const t = Object.fromEntries(json('coverage/templates.json').templates.map((x) => [x.id, x]));
  assert.equal(t['tours-bali'].representativeSlug, 'tours-bali');
  assert.equal(t.home.representativeSlug, 'home');
});
check('sidecars with an empty modules[] are counted in the report, naming Phase B', () => {
  assert.match(first.stdout, /^Blocks {6}modules\[\] empty on 5\/5 sidecars — Phase B \(blocks\.mjs\) dedups from them/m, first.stdout);
});

// Fill the tours pages' modules and mark one page deployed, then re-run: the count drops, the
// template's block set fills from its pages, and delivery state survives the re-run.
for (const [rel, slug] of [['tours/bali/_meta.json', 'tours-bali'], ['tours/utah/_meta.json', 'tours-utah'], ['tours/alps._meta.json', 'tours-alps']]) {
  const p = join(migrated, rel); const m = JSON.parse(readFileSync(p, 'utf8')); m.modules = ['hero', slug === 'tours-bali' ? 'gallery' : 'cards'];
  if (slug === 'tours-bali') m.widgets = [{ id: 'tour-finder', href: '/widgets/tours/tour-finder.html?region=all' }];
  writeFileSync(p, JSON.stringify(m));
}
{ const pj = join(out, 'coverage', 'pages.json'); const pages = json('coverage/pages.json'); const utah = pages.pages.find((p) => p.slug === 'tours-utah'); utah.delivery = { ...utah.delivery, status: 'deployed', deployedUrl: 'https://x.test/tours/utah', deployedAt: 'now' }; writeFileSync(pj, JSON.stringify(pages)); }
const second = run();
check('a re-run keeps delivery state, drops the empty-modules count and fills the template block set', () => {
  assert.equal(second.status, 0, second.stderr);
  assert.match(second.stdout, /modules\[\] empty on 2\/5 sidecars/, second.stdout);
  const t = Object.fromEntries(json('coverage/templates.json').templates.map((x) => [x.id, x]));
  assert.deepEqual(t['tours-bali'].blocks, ['cards', 'gallery', 'hero', 'tour-finder']); assert.equal(t['tours-bali'].delivery.deployed, 1);
  const utah = json('coverage/pages.json').pages.find((p) => p.slug === 'tours-utah'); assert.equal(utah.delivery.status, 'deployed');
  assert.equal(json('rollout.json').site.sourceUrl, 'https://example.test', 'site config survives a re-run without --site-url');
});
check('a sidecar widget rides along as the page row\'s widgets[] and joins the template block set under its id', () => {
  const bali = json('coverage/pages.json').pages.find((p) => p.slug === 'tours-bali');
  assert.deepEqual(bali.widgets, [{ id: 'tour-finder', href: '/widgets/tours/tour-finder.html?region=all' }]); assert.deepEqual(bali.blocks, ['hero', 'gallery'], 'modules[] unchanged');
  assert.deepEqual(json('coverage/pages.json').pages.find((p) => p.slug === 'tours-utah').widgets, [], 'a migrated sibling carries only its own sidecar\'s widgets');
  const t = Object.fromEntries(json('coverage/templates.json').templates.map((x) => [x.id, x]));
  assert.deepEqual(t['tours-bali'].blocks, ['cards', 'gallery', 'hero', 'tour-finder']);
  assert.match(second.stdout, /^Widgets {5}1 distinct \(tour-finder\) on 1 pages — code only, one \/widgets\/ link per page$/m, second.stdout);
});
check('blocks.mjs: a widget is a ledger row of kind widget — edsBlockName = its id, blockPath = its code under widgets/, no fragment; plan.mjs converts it once', () => {
  const b = spawnSync(process.execPath, [join(HERE, '..', 'blocks.mjs'), '--out', out], { encoding: 'utf8' }); assert.equal(b.status, 0, b.stderr);
  const row = json('coverage/blocks.json').blocks.find((x) => x.id === 'tour-finder');
  assert.equal(row.kind, 'widget'); assert.equal(row.signature, 'widget:tour-finder'); assert.deepEqual(row.usedByPages, ['tours-bali']); assert.equal(row.instanceCount, 1);
  assert.deepEqual(row.delivery, { status: 'pending', edsBlockName: 'tour-finder', blockPath: 'widgets/tours/tour-finder.html', convertedAt: null });
  assert.equal(json('coverage/blocks.json').blocks.find((x) => x.id === 'hero').kind, 'module');
  assert.match(b.stdout, /Distinct blocks {2}4 {2}\(3 module · 0 chrome\/fragment · 1 widget\)/, b.stdout); assert.match(b.stdout, /^Widgets {10}tour-finder → widgets\/tours\/tour-finder\.html \(code only; no document rows\)$/m, b.stdout);
  const pl = spawnSync(process.execPath, [join(HERE, '..', 'plan.mjs'), '--out', out], { encoding: 'utf8' }); assert.equal(pl.status, 0, pl.stderr);
  const step = json('plan.json').steps.find((s) => s.slug === 'tours-bali');
  assert.deepEqual(step.convert.find((c) => c.id === 'tour-finder'), { id: 'tour-finder', edsBlockName: 'tour-finder', kind: 'widget' });
  assert.ok(!json('plan.json').fragments.some((f) => f.id === 'tour-finder'), 'a widget is not a fragment');
});

// A page built outside the migrated tree, registered with `update-coverage.mjs --new`, survives the
// next inventory run with its status untouched — registered once, never re-registered after every
// inventory — and gives way once the migrated tree holds a file for its slug.
const UPDATE = join(HERE, '..', 'update-coverage.mjs');
const reg = spawnSync(process.execPath, [UPDATE, '--new', 'search', '--path', '/search', '--template', 'search', '--origin', 'dynamics', '--title', 'Search', '--status', 'deployed', '--out', out], { encoding: 'utf8' });
const third = run();
check('a --new row (origin marker in source.migratedHtml) is kept across a re-run — status untouched, in its template row and the counts, named on the report', () => {
  assert.equal(reg.status, 0, reg.stderr);
  assert.equal(third.status, 0, third.stderr);
  const row = json('coverage/pages.json').pages.find((p) => p.slug === 'search');
  assert.ok(row, 'the row survived the re-run');
  assert.equal(row.source.migratedHtml, 'dynamics:search'); assert.equal(row.delivery.status, 'deployed'); assert.equal(row.path, '/search'); assert.equal(row.templateId, 'search'); assert.equal(row.title, 'Search');
  const t = Object.fromEntries(json('coverage/templates.json').templates.map((x) => [x.id, x]));
  assert.deepEqual(t.search.pages, ['search']); assert.equal(t.search.delivery.deployed, 1);
  assert.equal(json('rollout.json').lastRun.pages.total, 6); assert.equal(json('rollout.json').lastRun.pages.deployed, 2);
  assert.match(third.stdout, /^Pages {7}6 total/m, third.stdout);
  assert.match(third.stdout, /^Kept {8}1 row\(s\) built outside the migrated tree \(update-coverage\.mjs --new\), status untouched: search$/m, third.stdout);
  assert.equal(json('coverage/pages.json').pages.filter((p) => p.path === '/search').length, 1, 'one row per path');
});
page('search/index.html', { slug: 'search', type: 'search', fidelityTier: 'archetype', renderBranch: 'A', template: null, modules: ['search-results'] });
const fourth = run();
check('once the migrated tree holds the slug, the migrated row replaces the marker row (delivery state carried by slug, re-flagged stale for the new HTML); nothing is kept', () => {
  assert.equal(fourth.status, 0, fourth.stderr);
  const rows = json('coverage/pages.json').pages.filter((p) => p.slug === 'search');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].source.migratedHtml, join(migrated, 'search/index.html')); assert.deepEqual(rows[0].blocks, ['search-results']);
  assert.equal(rows[0].delivery.status, 'stale', 'a deployed page whose HTML changed is re-flagged stale');
  assert.doesNotMatch(fourth.stdout, /^Kept /m, fourth.stdout);
  assert.equal(json('rollout.json').lastRun.pages.total, 6);
});

// first page first: the page delivered on its own track is pinned; a re-render must not re-deliver it
{ const pj = join(out, 'coverage', 'pages.json'); const pages = json('coverage/pages.json'); for (const p of pages.pages) { if (p.slug === 'home') p.delivery = { ...p.delivery, status: 'verified', verifiedAt: 'now', pinned: { by: 'first-page', table: 't', at: 'now' } }; if (p.slug === 'faq') p.delivery = { ...p.delivery, status: 'verified', verifiedAt: 'now' }; } writeFileSync(pj, JSON.stringify(pages)); }
writeFileSync(join(migrated, 'index.html'), '<html><body><main>home, re-rendered</main></body></html>');
writeFileSync(join(migrated, 'faq/index.html'), '<html><body><main>faq, re-rendered</main></body></html>');
const pinRun = run();
check('a pinned row whose migrated HTML changed keeps its delivery (not stale) and is named on the report; an unpinned one is re-flagged stale', () => {
  assert.equal(pinRun.status, 0, pinRun.stderr);
  const by = Object.fromEntries(json('coverage/pages.json').pages.map((p) => [p.slug, p]));
  assert.equal(by.home.delivery.status, 'verified'); assert.equal(by.home.delivery.pinned.by, 'first-page');
  assert.equal(by.faq.delivery.status, 'stale');
  assert.match(pinRun.stdout, /^Pinned {6}1 row\(s\) whose migrated HTML changed kept their delivery .*: home$/m, pinRun.stdout);
  assert.doesNotMatch(pinRun.stdout.match(/^To deliver.*$/m)[0], /\bhome\b/);
});

check('sourceUrl: the sidecar\'s source URL, else state.json\'s by slug, else null', () => {
  page('about.html', { slug: 'about', type: 'unique', source: { url: 'https://example.com/about-us' }, modules: [] });
  mkdirSync(join(root, 'stardust'), { recursive: true }); // run from a project root: stardust/state.json is read by default
  writeFileSync(join(root, 'stardust', 'state.json'), JSON.stringify({ pages: [{ slug: 'tours-bali', url: 'https://example.com/tours/bali.html' }] }));
  const r = spawnSync(process.execPath, [SCRIPT, '--migrated', migrated, '--out', out], { encoding: 'utf8', cwd: root });
  assert.equal(r.status, 0, r.stderr);
  const bySlug = Object.fromEntries(json('coverage/pages.json').pages.map((p) => [p.slug, p.source.sourceUrl]));
  assert.equal(bySlug.about, 'https://example.com/about-us'); assert.equal(bySlug['tours-bali'], 'https://example.com/tours/bali.html'); assert.equal(bySlug.faq, null);
});

check('archetypes-only mode: a content-pending sibling inherits the archetype\'s widgets as it inherits its blocks', () => {
  const out2 = join(root, 'rollout-state'); const state = join(root, 'roster.json');
  writeFileSync(state, JSON.stringify({ pages: [{ slug: 'tours-bali', url: 'https://example.com/tours/bali/' }, { slug: 'tours-fiji', url: 'https://example.com/tours/fiji/', type: 'tours-bali' }] }));
  const r = spawnSync(process.execPath, [SCRIPT, '--migrated', migrated, '--out', out2, '--state', state], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
  const fiji = JSON.parse(readFileSync(join(out2, 'coverage', 'pages.json'), 'utf8')).pages.find((p) => p.slug === 'tours-fiji');
  assert.equal(fiji.delivery.status, 'content-pending'); assert.deepEqual(fiji.blocks, ['hero', 'gallery']); assert.deepEqual(fiji.widgets, [{ id: 'tour-finder', href: '/widgets/tours/tour-finder.html?region=all' }]);
  assert.match(r.stdout, /^Widgets {5}1 distinct \(tour-finder\) on 2 pages/m, r.stdout);
});

check('archetypes-only mode resolves roster types through reskin ledger handoff archetypes', () => {
  const migratedHandoff = join(root, 'migrated-handoff');
  const outHandoff = join(root, 'rollout-handoff');
  const stateHandoff = join(root, 'roster-handoff.json');
  mkdirSync(migratedHandoff, { recursive: true });
  mkdirSync(join(root, 'stardust', 'reskin'), { recursive: true });
  writeFileSync(join(migratedHandoff, 'index.html'), '<html><body>landing archetype</body></html>');
  writeFileSync(join(migratedHandoff, '_meta.json'), JSON.stringify({ slug: 'index', type: 'landing', fidelityTier: 'archetype', renderBranch: 'A', modules: ['landing-hero'] }));
  writeFileSync(join(root, 'stardust', 'reskin', 'ledger.json'), JSON.stringify({ handoff: { landing: { archetype: 'index' } } }));
  writeFileSync(stateHandoff, JSON.stringify({ flow: 'reskin', pages: [{ slug: 'about', url: 'https://example.com/about/', type: 'landing' }] }));

  const r = spawnSync(process.execPath, [SCRIPT, '--migrated', migratedHandoff, '--out', outHandoff, '--state', stateHandoff], { encoding: 'utf8', cwd: root });
  assert.equal(r.status, 0, r.stderr);
  const about = JSON.parse(readFileSync(join(outHandoff, 'coverage', 'pages.json'), 'utf8')).pages.find((p) => p.slug === 'about');
  assert.equal(about.templateId, 'index');
  assert.equal(about.representative, 'index');
  assert.deepEqual(about.blocks, ['landing-hero']);

  writeFileSync(stateHandoff, JSON.stringify({ flow: 'replica', pages: [{ slug: 'about', url: 'https://example.com/about/', type: 'landing' }] }));
  const other = spawnSync(process.execPath, [SCRIPT, '--migrated', migratedHandoff, '--out', join(root, 'rollout-handoff-replica'), '--state', stateHandoff], { encoding: 'utf8', cwd: root });
  assert.equal(other.status, 0, other.stderr);
  const plain = JSON.parse(readFileSync(join(root, 'rollout-handoff-replica', 'coverage', 'pages.json'), 'utf8')).pages.find((p) => p.slug === 'about');
  assert.notEqual(plain?.representative, 'index', 'another flow ignores the reskin ledger');
});

check('archetypes-only mode: a roster URL with a trailing slash is the migrated archetype, not a second sibling row; a sibling keeps its roster path', () => {
  const pages = JSON.parse(readFileSync(join(root, 'rollout-state', 'coverage', 'pages.json'), 'utf8')).pages;
  const slugs = pages.map((p) => p.slug);
  assert.equal(slugs.filter((s) => s.startsWith('tours-bali')).length, 1, slugs.join(','));
  // the folder-index slash survives on the sibling row, so publicUrl still serves /tours/fiji/
  assert.equal(pages.find((p) => p.slug === 'tours-fiji').path, '/tours/fiji/');
});

check('archetypes-only mode: a content-pending sibling that gains its own migrated document becomes pending on the next run', () => {
  const out2 = join(root, 'rollout-state'); const state = join(root, 'roster.json');
  page('tours/fiji/index.html', { slug: 'tours-fiji', type: 'program', fidelityTier: 'sibling', archetypeSource: 'tours-bali', template: 'tours-bali', modules: [] });
  try {
    const r = spawnSync(process.execPath, [SCRIPT, '--migrated', migrated, '--out', out2, '--state', state], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
    const fiji = JSON.parse(readFileSync(join(out2, 'coverage', 'pages.json'), 'utf8')).pages.filter((p) => p.slug === 'tours-fiji');
    assert.equal(fiji.length, 1); assert.equal(fiji[0].delivery.status, 'pending');
  } finally { rmSync(join(migrated, 'tours', 'fiji'), { recursive: true, force: true }); }
});

check('scope: state.json site.totalDiscovered above the roster → rollout.json scope { capped: true } and a loud Scope line; equal → "the whole site"; no count → no line', () => {
  const state = join(root, 'roster-scope.json');
  const inv = (site, name) => {
    writeFileSync(state, JSON.stringify({ site, pages: [{ slug: 'tours-fiji', url: 'https://example.com/tours/fiji/', type: 'tours-bali' }] }));
    const o = join(root, name);
    const r = spawnSync(process.execPath, [SCRIPT, '--migrated', migrated, '--out', o, '--state', state], { encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr);
    return { r, cfg: JSON.parse(readFileSync(join(o, 'rollout.json'), 'utf8')) };
  };
  const capped = inv({ totalDiscovered: 400, pageCap: 100 }, 'rollout-capped');
  const n = capped.cfg.lastRun.pages.total;
  assert.deepEqual(capped.cfg.scope, { pages: n, discovered: 400, capped: true, pageCap: 100 });
  assert.match(capped.r.stdout, new RegExp(`^Scope {7}${n} of 400 discovered pages in scope — a SUBSET: the other ${400 - n} are not delivered`, 'm'), capped.r.stdout);
  const whole = inv({ totalDiscovered: n }, 'rollout-whole');
  assert.equal(whole.cfg.scope.capped, false); assert.match(whole.r.stdout, /— the whole site$/m);
  const none = inv({}, 'rollout-uncounted');
  assert.equal(none.cfg.scope, null); assert.doesNotMatch(none.r.stdout, /^Scope/m);
});

check('roster siblings use lowercase paths and do not repeat a migrated page', () => {
  const state = join(root, 'case.json');
  const url = 'https://example.com/News/Story.html';
  writeFileSync(state, JSON.stringify({ pages: [
    { slug: 'tours-bali', url: 'https://example.com/Tours/Bali/' },
    { slug: 'Story', url },
    { slug: 'duplicate', url: 'https://example.com/news/story.html' },
    { url: 'https://example.com/News/Archive/' },
  ] }));
  const r = run('--state', state);
  assert.equal(r.status, 0, r.stderr);
  const siblings = json('coverage/pages.json').pages.filter((p) => !p.source.migratedHtml);
  assert.deepEqual(siblings.map((p) => [p.slug, p.path]), [
    ['News-Archive', '/news/archive/'], ['Story', '/news/story'],
  ]);
  assert.equal(siblings[1].source.sourceUrl, url);
});

check('lowercase delivery paths keep source case, fallback slugs and prior status', () => {
  const url = 'https://example.com/News/Story.html';
  page('News/Story.html', { slug: 'Story', source: { url } });
  mkdirSync(join(migrated, 'News', 'Archive'));
  writeFileSync(join(migrated, 'News/Archive/index.html'), '<h1>Archive</h1>');
  const firstRun = run();
  assert.equal(firstRun.status, 0, firstRun.stderr);
  const args = ['News/Archive', '--status', 'verified', '--out', out];
  const mark = spawnSync(process.execPath, [UPDATE, ...args], { encoding: 'utf8' });
  assert.equal(mark.status, 0, mark.stderr);
  const rerun = run();
  assert.equal(rerun.status, 0, rerun.stderr);
  const rows = json('coverage/pages.json').pages;
  const story = rows.find((p) => p.slug === 'Story');
  assert.equal(story.path, '/news/story');
  assert.equal(story.source.sourceUrl, url);
  assert.equal(story.source.migratedHtml, join(migrated, 'News/Story.html'));
  assert.equal(story.source.metaJson, join(migrated, 'News/Story._meta.json'));
  const folder = rows.find((p) => p.slug === 'News/Archive');
  assert.equal(folder.path, '/news/archive');
  assert.equal(folder.delivery.status, 'verified');
});

const manual = (slug, path) => ({
  slug, path, templateId: 'utility', source: { migratedHtml: `manual:${slug}` }, blocks: [],
  delivery: { status: 'verified', gate: { pass: true, pct: 2 }, verifiedAt: '2026-01-01' },
});

const update = (...args) => {
  const argv = [UPDATE, ...args, '--out', out];
  const result = spawnSync(process.execPath, argv, { encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
};

check('only a migrated document can replace a manual page, not a roster sibling', () => {
  const file = join(out, 'coverage', 'pages.json');
  const doc = json('coverage/pages.json');
  const owner = manual('owner', '/Other');
  const keep = manual('keep', '/Help');
  doc.pages.push(manual('old', '/Tours/Alps'), keep, owner);
  writeFileSync(file, JSON.stringify(doc));
  const state = join(root, 'roster-manual.json');
  const pages = [
    { slug: 'sibling', url: 'https://example.com/OTHER/' },
    { slug: 'keep', url: 'https://example.com/extra', representative: 'owner' },
  ];
  writeFileSync(state, JSON.stringify({ pages }));
  const r = run('--state', state);
  assert.equal(r.status, 0, r.stderr);
  const rows = json('coverage/pages.json').pages;
  assert.ok(!rows.some((p) => p.slug === 'old'));
  assert.deepEqual(rows.filter((p) => p.path === '/other' || p.path === '/other/'), [
    { ...owner, path: '/other' },
  ]);
  assert.deepEqual(rows.find((p) => p.slug === 'keep'), { ...keep, path: '/help' });
  const extra = rows.find((p) => p.path === '/extra');
  assert.equal(extra.slug, 'extra');
  assert.equal(extra.delivery.status, 'content-pending');
  assert.equal(extra.representative, null);

  const opts = { state: { pages }, edsHost: 'build.example', only: ['keep', 'extra'] };
  const named = selectPages({ ...opts, coverage: rows });
  assert.deepEqual(named.pages.map((p) => [p.slug, p.url, p.liveUrl]), [
    ['extra', 'https://example.com/extra', 'https://build.example/extra'],
  ]);
  assert.deepEqual(named.skipped.map((p) => [p.slug, p.noSourcePage]), [['keep', true]]);

  update('extra', '--status', 'deployed');
  const coverage = json('coverage/pages.json');
  const selected = selectPages({ ...opts, coverage });
  const verdicts = selected.pages.map((p) => ({
    slug: p.slug, path: p.deployedPath, pass: false, pct: 42, reasons: ['pixel'],
  }));
  const table = join(root, 'gate.json');
  writeFileSync(table, JSON.stringify({ rows: verdicts }));
  update('--gate', table);
  const after = json('coverage/pages.json').pages;
  assert.deepEqual(after.find((p) => p.slug === 'keep').delivery, keep.delivery);
  assert.equal(after.find((p) => p.slug === 'extra').delivery.status, 'failed');
});

const existing = { slug: 'first', url: 'https://example.com/second' };
const newcomer = { slug: 'keep', url: 'https://example.com/first' };
const verifiedDelivery = {
  status: 'verified', deployedUrl: 'https://build.example/second', verifiedAt: '2026-01-01',
  gate: { pass: true, pct: 2 },
};

const help = manual('keep', '/help');
function resumeRoster(pages, source = { migratedHtml: null, sourceUrl: existing.url }) {
  const saved = { slug: 'first', path: '/second', delivery: verifiedDelivery, source };
  writeFileSync(join(out, 'coverage/pages.json'), JSON.stringify({ pages: [help, saved] }));
  const state = join(root, 'roster-history.json');
  writeFileSync(state, JSON.stringify({ pages }));
  const r = run('--state', state);
  assert.equal(r.status, 0, r.stderr);
  return json('coverage/pages.json').pages;
}

check('a roster page keeps its gate slug and delivery in either order', () => {
  for (const pages of [[newcomer, existing], [existing, newcomer]]) {
    const rows = resumeRoster(pages);
    assert.deepEqual(rows.find((p) => p.slug === 'keep'), help);
    const old = rows.find((p) => p.path === '/second');
    assert.equal(old.slug, 'first');
    assert.deepEqual(old.delivery, verifiedDelivery);
    const added = rows.find((p) => p.path === '/first');
    assert.equal(added.slug, 'first-x');
    assert.equal(added.delivery.status, 'content-pending');
    const { pages: gated } = selectPages({ state: { pages }, coverage: rows });
    assert.deepEqual(gated.map((p) => [p.slug, p.url]), [['first', existing.url]]);
  }
});

check('a new crawl slug and a case variant cannot displace the original source', () => {
  const renamed = { ...existing, slug: 'renamed' };
  const alias = { slug: 'variant', url: 'https://example.com/Second/' };
  for (const pages of [[renamed], [alias, existing], [existing, alias]]) {
    const rows = resumeRoster(pages).filter((p) => p.source.migratedHtml === null);
    assert.deepEqual(rows.map((p) => [p.slug, p.source.sourceUrl, p.delivery]), [
      ['first', existing.url, verifiedDelivery],
    ]);
  }
});

check('a roster refresh keeps the gate slug and delivery when tracking changes', () => {
  const source = { migratedHtml: null, sourceUrl: existing.url + '?utm_source=mail' };
  const renamed = { slug: 'renamed', url: 'http://www.example.com/second/#top' };
  const other = { slug: 'variant', url: 'https://example.com/Second' };
  for (const pages of [[existing], [renamed], [other, renamed], [renamed, other]]) {
    const rows = resumeRoster(pages, source);
    const current = pages.includes(renamed) ? renamed : existing;
    const saved = rows.filter((p) => p.source.migratedHtml === null);
    assert.deepEqual(saved.map((p) => [p.slug, p.source.sourceUrl, p.delivery]), [
      ['first', current.url, verifiedDelivery],
    ]);
    const gate = selectPages({ state: { pages }, coverage: rows });
    assert.deepEqual(gate.pages.map((p) => [p.slug, p.url]), [['first', current.url]]);
  }
});

check('an exact source match wins over a tracking variant in either order', () => {
  const variant = { slug: 'variant', url: existing.url + '?utm_source=mail' };
  for (const pages of [[variant, existing], [existing, variant]]) {
    const rows = resumeRoster(pages);
    const saved = rows.find((p) => p.slug === 'first');
    assert.equal(saved.source.sourceUrl, existing.url);
    assert.deepEqual(saved.delivery, verifiedDelivery);
  }
});

check('a different host, path or rendering never inherits a matching slug and path', () => {
  for (const url of ['https://other.example/second', 'https://example.com/Second',
    existing.url + '?page-mode=static']) {
    const rows = resumeRoster([{ ...existing, url }]);
    const added = rows.find((p) => p.path === '/second');
    assert.equal(added.delivery.status, 'content-pending');
    assert.equal(added.delivery.gate, undefined);
  }
});

check('a page that returns to the roster keeps its delivery after migration', () => {
  for (const sourceUrl of [existing.url, null]) {
    const source = { migratedHtml: 'stardust/migrated/second.html', sourceUrl };
    const rows = resumeRoster([existing], source);
    const old = rows.find((p) => p.path === '/second');
    assert.equal(old.slug, 'first');
    assert.deepEqual(old.delivery, verifiedDelivery);
  }
});

check('a replacement cannot inherit delivery or gate results from a removed page', () => {
  const table = join(root, 'saved-gate.json');
  const rows = [{ slug: 'first', path: '/second', pass: true, pct: 2 }];
  writeFileSync(table, JSON.stringify({ rows }));
  for (const page of [newcomer, { ...newcomer, slug: 'first' }]) {
    resumeRoster([page]);
    update('--gate', table);
    const added = json('coverage/pages.json').pages.find((p) => p.path === '/first');
    assert.equal(added.delivery.status, 'content-pending');
    assert.equal(added.delivery.deployedUrl, null);
    assert.equal(added.delivery.gate, undefined);
  }
});

check('a migrated page can claim a roster slug but not the delivery for another path', () => {
  for (const sourceUrl of ['https://example.com/post', null]) {
    page('post.html', { slug: 'first', sourceUrl });
    const rows = resumeRoster([existing]);
    const post = rows.find((p) => p.slug === 'first');
    assert.equal(post.path, '/post');
    assert.equal(post.delivery.status, 'pending');
    assert.equal(post.delivery.deployedUrl, null);
    assert.equal(post.delivery.gate, undefined);
    assert.deepEqual(rows.find((p) => p.path === '/second').delivery, verifiedDelivery);
  }
});

check('migration takes the matching roster history, not the manual slug owner', () => {
  const state = join(root, 'promotion.json');
  const pages = [{ slug: 'keep', url: 'https://example.com/Extra.html' }];
  writeFileSync(state, JSON.stringify({ pages }));
  const help = manual('keep', '/help');
  help.delivery.deployedUrl = 'https://build.example/help';
  const file = join(out, 'coverage/pages.json');
  writeFileSync(file, JSON.stringify({ pages: [help] }));
  const initial = run('--state', state);
  assert.equal(initial.status, 0, initial.stderr);
  const pending = readFileSync(file, 'utf8');
  const liveUrl = 'https://build.example/extra';
  update('Extra', '--status', 'verified', '--url', liveUrl);
  const table = join(root, 'extra-gate.json');
  writeFileSync(table, JSON.stringify({ rows: [{ slug: 'Extra', pass: true, pct: 1 }] }));
  update('--gate', table);
  const verified = readFileSync(file, 'utf8');

  page('Extra.html', { slug: 'keep', sourceUrl: pages[0].url });
  try {
    for (const [before, status] of [[pending, 'pending'], [verified, 'stale']]) {
      writeFileSync(file, before);
      const rerun = run('--state', state);
      assert.equal(rerun.status, 0, rerun.stderr);
      const row = json('coverage/pages.json').pages.find((p) => p.slug === 'keep');
      const old = JSON.parse(before).pages.find((p) => p.slug === 'Extra');
      assert.equal(row.path, '/extra');
      assert.deepEqual(row.delivery, { ...old.delivery, status });
      update('keep', '--status', 'deployed');
      const coverage = json('coverage/pages.json');
      const opts = { state: { pages }, coverage, only: ['keep'], edsHost: 'build.example' };
      const gate = selectPages(opts);
      assert.deepEqual(gate.pages.map((p) => [p.url, p.liveUrl]), [[pages[0].url, liveUrl]]);
    }
  } finally {
    rmSync(join(migrated, 'Extra.html'));
    rmSync(join(migrated, 'Extra._meta.json'));
  }
});

check('a roster page cannot take the delivery of a manual page that migration replaced', () => {
  page('manual-replacement.html', { slug: 'keep' });
  const rows = resumeRoster([{ slug: 'keep', url: 'https://example.com/help' }]);
  const replacement = rows.find((p) => p.slug === 'keep');
  assert.equal(replacement.delivery.status, 'pending');
  assert.equal(replacement.delivery.gate, undefined);
  const added = rows.find((p) => p.path === '/help');
  assert.equal(added.delivery.status, 'content-pending');
  assert.equal(added.delivery.gate, undefined);
});

function assertConflict(pages, ...args) {
  const files = ['coverage/pages.json', 'coverage/templates.json', 'rollout.json'];
  const snapshot = () => files.map((path) => readFileSync(join(out, path), 'utf8'));
  writeFileSync(join(out, files[0]), JSON.stringify({ pages }));
  const before = snapshot();
  const r = run(...args);
  assert.equal(r.status, 1, r.stdout);
  for (const value of ['/news', 'draft', 'live']) assert.ok(r.stderr.includes(value), r.stderr);
  assert.deepEqual(snapshot(), before);
}

check('inventory stops before writing when two manual slugs share a lowercase path', () => {
  const pending = manual('draft', '/News');
  pending.delivery = { status: 'pending' };
  const verified = manual('live', '/news');
  assertConflict([pending, verified]);
  assertConflict([verified, pending]);
});

check('legacy roster owners of one lowercase path stop inventory in either order', () => {
  const state = join(root, 'roster-conflict.json');
  const saved = [['draft', '/News/'], ['live', '/news']].map(([slug, path]) => ({
    slug, path, source: { migratedHtml: null, sourceUrl: 'https://example.com' + path },
    delivery: slug === 'draft' ? { status: 'content-pending' } : verifiedDelivery,
  }));
  for (const order of [saved, [...saved].reverse()]) {
    const pages = order.map((p) => ({ slug: p.slug, url: p.source.sourceUrl }));
    writeFileSync(state, JSON.stringify({ pages }));
    assertConflict(saved, '--state', state);
  }
});

rmSync(root, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
