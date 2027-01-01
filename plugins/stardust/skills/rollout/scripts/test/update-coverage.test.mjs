#!/usr/bin/env node
// Contract test for rollout/scripts/update-coverage.mjs under a fan-out: eight processes record a
// different page each at the same moment → all eight rows land, the roll-ups count them, every file
// parses, no lock dir or tmp file remains. Also: a stale lock is reclaimed; --help writes nothing;
// a module mapped to EDS default content (`--eds-name default-content`) is never pending in the
// block roll-up, whatever its status, and a blocks.mjs re-run keeps the mapping. And `--new`: a page
// built outside the migrated tree (a D2 search page) enters coverage as a schema-shaped row with its
// origin in source.migratedHtml, joins its template, is idempotent, refuses captured slugs and taken
// paths, and lands under the lock beside concurrent page updates.
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, readdirSync, writeFileSync, existsSync, utimesSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { blockCounts } from '../lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'update-coverage.mjs');
const BLOCKS_SCRIPT = join(HERE, '..', 'blocks.mjs');
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const runScript = (script, args, cwd) => new Promise((res) => {
  const p = spawn(process.execPath, [script, ...args], { cwd, stdio: ['ignore', 'pipe', 'pipe'] });
  let out = ''; let err = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { err += d; });
  p.on('close', (code) => res({ code, out, err }));
});
const run = (args, cwd) => runScript(SCRIPT, args, cwd);
const fixture = () => {
  const proj = mkdtempSync(join(tmpdir(), 'update-coverage-'));
  const out = join(proj, 'stardust', 'rollout'); mkdirSync(join(out, 'coverage'), { recursive: true });
  const slugs = Array.from({ length: 8 }, (_, i) => `page-${i}`);
  writeFileSync(join(out, 'coverage', 'pages.json'), JSON.stringify({ pages: slugs.map((slug) => ({ slug, template: 'detail', delivery: { status: 'pending' } })) }, null, 2));
  writeFileSync(join(out, 'coverage', 'blocks.json'), JSON.stringify({ blocks: [{ id: 'hero', delivery: { status: 'pending' } }] }, null, 2));
  writeFileSync(join(out, 'coverage', 'templates.json'), JSON.stringify({ templates: [{ id: 'detail', pages: slugs }] }, null, 2));
  writeFileSync(join(out, 'rollout.json'), JSON.stringify({ site: {} }, null, 2));
  return { proj, out, slugs };
};

await check('eight concurrent page updates all land and the roll-ups count them', async () => {
  const { proj, out, slugs } = fixture();
  const rs = await Promise.all(slugs.map((s) => run([s, '--status', 'deployed', '--url', `https://x/${s}`], proj)));
  for (const r of rs) assert.equal(r.code, 0, r.err);
  const pages = JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages;
  assert.deepEqual(pages.map((p) => p.delivery.status), Array(8).fill('deployed'));
  const t = JSON.parse(readFileSync(join(out, 'coverage', 'templates.json'), 'utf8')).templates[0];
  assert.equal(t.delivery.deployed, 8);
  const cfg = JSON.parse(readFileSync(join(out, 'rollout.json'), 'utf8'));
  assert.equal(cfg.lastRun.pages.deployed, 8);
  assert.deepEqual(readdirSync(out).sort(), ['coverage', 'rollout.json'], 'no lock dir or tmp file left');
  assert.deepEqual(readdirSync(join(out, 'coverage')).sort(), ['blocks.json', 'pages.json', 'templates.json']);
});

await check('page and block updates interleaved keep both files whole', async () => {
  const { proj, out } = fixture();
  const rs = await Promise.all([
    run(['page-0', '--status', 'deployed'], proj), run(['--block', 'hero', '--status', 'converted', '--eds-name', 'hero'], proj),
    run(['page-1', '--status', 'failed', '--error', 'x'], proj), run(['page-2', '--status', 'verified'], proj),
  ]);
  for (const r of rs) assert.equal(r.code, 0, r.err);
  const pages = JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages;
  assert.equal(pages.find((p) => p.slug === 'page-1').delivery.error, 'x');
  assert.equal(JSON.parse(readFileSync(join(out, 'coverage', 'blocks.json'), 'utf8')).blocks[0].delivery.status, 'converted');
  assert.equal(JSON.parse(readFileSync(join(out, 'rollout.json'), 'utf8')).lastRun.blocks.converted, 1);
});

await check('a stale lock from a crashed writer is reclaimed', async () => {
  const { proj, out } = fixture();
  const lock = join(out, '.coverage.lock'); mkdirSync(lock); writeFileSync(join(lock, 'owner'), '1 crashed\n');
  const old = (Date.now() - 120000) / 1000; utimesSync(lock, old, old);
  const r = await run(['page-3', '--status', 'deployed'], proj);
  assert.equal(r.code, 0, r.err);
  assert.ok(!existsSync(lock));
});

await check('--help prints the header and writes nothing', async () => {
  const proj = mkdtempSync(join(tmpdir(), 'update-coverage-help-'));
  const r = await run(['--help'], proj);
  assert.equal(r.code, 0); assert.match(r.out, /update-coverage\.mjs <slug>/); assert.deepEqual(readdirSync(proj), []);
});

// --- default-content mappings: a module that needs no block is never pending in the roll-up ------
const BLOCKS_FILE = join('coverage', 'blocks.json');
const row = (id, status, edsBlockName = id) => ({ id, kind: 'module', delivery: { status, edsBlockName, blockPath: null, convertedAt: null } });
const writeBlocks = (out, blocks) => writeFileSync(join(out, BLOCKS_FILE), JSON.stringify({ blocks }, null, 2));
const readBlocks = (out) => JSON.parse(readFileSync(join(out, BLOCKS_FILE), 'utf8')).blocks;
const blockRollup = (out) => JSON.parse(readFileSync(join(out, 'rollout.json'), 'utf8')).lastRun.blocks;

await check('blockCounts: a default-content mapping is converted whatever its status; other rows follow the status rule', () => {
  assert.deepEqual(blockCounts([]), { total: 0, converted: 0, pending: 0 });
  assert.deepEqual(blockCounts([row('title', 'pending', 'default-content'), row('text', 'failed', 'default-content')]), { total: 2, converted: 2, pending: 0 });
  assert.deepEqual(blockCounts([row('hero', 'pending'), row('cards', 'failed'), row('faq', 'converted'), row('stats', 'verified')]), { total: 4, converted: 2, pending: 2 });
  assert.deepEqual(blockCounts([{ id: 'bare' }]), { total: 1, converted: 0, pending: 1 });
});

await check('(a) a default-content row recorded pending → lastRun.blocks.pending is 0 and converted counts it', async () => {
  const { proj, out } = fixture();
  writeBlocks(out, [row('title', 'pending', 'default-content'), row('text', 'pending', 'default-content')]);
  const r = await run(['page-0', '--status', 'deployed'], proj); // any write re-rolls rollout.json
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(blockRollup(out), { total: 2, converted: 2, pending: 0 });
  assert.deepEqual(readBlocks(out).map((b) => b.delivery.status), ['pending', 'pending'], 'a roll-up rule, not a status rewrite');
});

await check('(b) --block <id> --status converted --eds-name default-content sets convertedAt, leaves blockPath null, pending is 0', async () => {
  const { proj, out } = fixture();
  writeBlocks(out, [row('image-caption', 'pending')]);
  const r = await run(['--block', 'image-caption', '--status', 'converted', '--eds-name', 'default-content'], proj);
  assert.equal(r.code, 0, r.err);
  const [b] = readBlocks(out);
  assert.equal(b.delivery.status, 'converted');
  assert.equal(b.delivery.edsBlockName, 'default-content');
  assert.equal(b.delivery.blockPath, null);
  assert.match(b.delivery.convertedAt, /^\d{4}-\d{2}-\d{2}T/);
  assert.deepEqual(blockRollup(out), { total: 1, converted: 1, pending: 0 });
});

await check('(c) a real pending block still counts as pending beside a default-content mapping recorded pending', async () => {
  const { proj, out } = fixture();
  writeBlocks(out, [row('hero', 'pending'), row('title', 'pending')]);
  let r = await run(['--block', 'title', '--status', 'pending', '--eds-name', 'default-content'], proj); // what the recorded run did
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(blockRollup(out), { total: 2, converted: 1, pending: 1 });
  r = await run(['--block', 'hero', '--status', 'converted', '--eds-name', 'hero'], proj);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(blockRollup(out), { total: 2, converted: 2, pending: 0 });
});

await check('a blocks.mjs re-run keeps a default-content mapping recorded pending and rolls it up as converted', async () => {
  const { proj, out } = fixture();
  writeFileSync(join(out, 'coverage', 'pages.json'), JSON.stringify({ pages: [{ slug: 'home', templateId: 'detail', blocks: ['hero', 'title'], delivery: { status: 'pending' } }] }, null, 2));
  writeBlocks(out, [row('hero', 'pending'), row('title', 'pending', 'default-content')]);
  const r = await runScript(BLOCKS_SCRIPT, ['--out', out], proj);
  assert.equal(r.code, 0, r.err);
  const byId = Object.fromEntries(readBlocks(out).map((b) => [b.id, b.delivery]));
  assert.equal(byId.title.edsBlockName, 'default-content');
  assert.equal(byId.hero.edsBlockName, 'hero');
  assert.deepEqual(blockRollup(out), { total: 2, converted: 1, pending: 1 });
});

await check('a widget whose id is literally default-content is a widget to build: pending in the roll-up, its class its stem on a blocks.mjs re-run', async () => {
  const widget = { ...row('default-content', 'pending', 'default-content'), kind: 'widget' };
  assert.deepEqual(blockCounts([widget, row('title', 'pending', 'default-content')]), { total: 2, converted: 1, pending: 1 });
  const { proj, out } = fixture();
  writeFileSync(join(out, 'coverage', 'pages.json'), JSON.stringify({ pages: [{ slug: 'home', templateId: 'detail', blocks: [], widgets: [{ id: 'default-content', href: '/widgets/tools/default-content.html' }], delivery: { status: 'pending' } }] }, null, 2));
  writeBlocks(out, [{ ...widget, delivery: { ...widget.delivery, edsBlockName: 'stale-name' } }]);
  const r = await runScript(BLOCKS_SCRIPT, ['--out', out], proj);
  assert.equal(r.code, 0, r.err);
  const [b] = readBlocks(out);
  assert.equal(b.kind, 'widget'); assert.equal(b.delivery.edsBlockName, 'default-content'); assert.equal(b.delivery.blockPath, 'widgets/tools/default-content.html');
  assert.deepEqual(blockRollup(out), { total: 1, converted: 0, pending: 1 });
});

// --- --new: a page built outside the migrated tree enters coverage --------------------------------
const readPages = (out) => JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages;
const readTemplates = (out) => JSON.parse(readFileSync(join(out, 'coverage', 'templates.json'), 'utf8')).templates;
const readConfig = (out) => JSON.parse(readFileSync(join(out, 'rollout.json'), 'utf8'));
// the pages schema's page / source / delivery property sets (additionalProperties: false)
const PAGE_KEYS = ['blocks', 'delivery', 'path', 'slug', 'source', 'templateId', 'title'];
const SOURCE_KEYS = ['metaJson', 'migratedHtml', 'sourceHash'];
const DELIVERY_KEYS = ['deployedAt', 'deployedUrl', 'error', 'status', 'verifiedAt'];

await check('--new adds a schema-shaped row (origin in source.migratedHtml), creates its template row and rolls both up', async () => {
  const { proj, out } = fixture();
  const r = await run([
    '--new', 'search', '--path', '/Search/', '--template', 'search',
    '--origin', 'dynamics', '--title', 'Search results',
  ], proj);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^search added \(dynamics\) → \/search {3}template search · pending$/m, r.out);
  const row = readPages(out).find((p) => p.slug === 'search');
  assert.ok(row, 'row exists');
  assert.deepEqual(Object.keys(row).sort(), PAGE_KEYS);
  assert.deepEqual(Object.keys(row.source).sort(), SOURCE_KEYS);
  assert.deepEqual(Object.keys(row.delivery).sort(), DELIVERY_KEYS);
  assert.equal(row.path, '/search', 'trailing slash normalized'); assert.equal(row.title, 'Search results'); assert.equal(row.templateId, 'search');
  assert.equal(row.source.migratedHtml, 'dynamics:search'); assert.equal(row.source.metaJson, null); assert.match(row.source.sourceHash, /^sha256:[0-9a-f]{64}$/);
  assert.deepEqual(row.blocks, []); assert.equal(row.delivery.status, 'pending'); assert.equal(row.delivery.error, null);
  assert.deepEqual(readPages(out).map((p) => p.slug).slice(0, 2), ['page-0', 'page-1'], 'existing rows keep their order');
  const t = readTemplates(out).find((x) => x.id === 'search');
  assert.deepEqual(t.pages, ['search']); assert.equal(t.pageCount, 1); assert.equal(t.representativeSlug, 'search'); assert.deepEqual(t.blocks, []);
  assert.equal(t.delivery.pending, 1);
  assert.equal(readConfig(out).lastRun.pages.total, 9); assert.equal(readConfig(out).lastRun.pages.pending, 9);
  assert.deepEqual(readdirSync(out).sort(), ['coverage', 'rollout.json'], 'no lock dir or tmp file left');
});

await check('--new is idempotent (the same slug updates, never duplicates) and --status / --template move the row', async () => {
  const { proj, out } = fixture();
  let r = await run(['--new', 'search', '--path', '/search', '--template', 'search', '--origin', 'dynamics'], proj);
  assert.equal(r.code, 0, r.err);
  r = await run(['--new', 'search', '--path', '/search', '--template', 'detail', '--origin', 'dynamics', '--status', 'deployed'], proj);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /^search updated \(dynamics\) → \/search {3}template detail · deployed$/m, r.out);
  const rows = readPages(out).filter((p) => p.slug === 'search');
  assert.equal(rows.length, 1); assert.equal(rows[0].templateId, 'detail'); assert.equal(rows[0].delivery.status, 'deployed');
  const t = Object.fromEntries(readTemplates(out).map((x) => [x.id, x]));
  assert.deepEqual(t.search.pages, [], 'left the first template'); assert.equal(t.search.pageCount, 0);
  assert.ok(t.detail.pages.includes('search')); assert.equal(t.detail.pageCount, 9); assert.equal(t.detail.delivery.deployed, 1);
  assert.equal(readConfig(out).lastRun.pages.deployed, 1);
});

await check('--new refuses a captured slug and a path another row owns (exit 1), and a missing flag is a usage error (exit 2) — the ledger untouched', async () => {
  const { proj, out } = fixture();
  const before = JSON.stringify(readPages(out));
  let r = await run(['--new', 'page-0', '--path', '/p0', '--template', 'detail', '--origin', 'dynamics'], proj);
  assert.equal(r.code, 1); assert.match(r.err, /"page-0" is a captured page/);
  r = await run(['--new', 'search', '--path', '/search', '--template', 'search', '--origin', 'dynamics'], proj);
  assert.equal(r.code, 0, r.err);
  r = await run([
    '--new', 'suche', '--path', '/SEARCH', '--template', 'search', '--origin', 'dynamics',
  ], proj);
  assert.equal(r.code, 1); assert.match(r.err, /path \/search already belongs to "search"/);
  r = await run(['--new', 'faq', '--path', 'faq', '--template', 'faq', '--origin', 'Dynamics'], proj);
  assert.equal(r.code, 2); assert.match(r.err, /--path <\/delivered\/path> required/); assert.match(r.err, /--origin <token> required/);
  r = await run(['--new', 'faq', '--path', '/faq', '--origin', 'dynamics'], proj);
  assert.equal(r.code, 2); assert.match(r.err, /--template <id> required/);
  const after = readPages(out).filter((p) => p.slug !== 'search');
  assert.equal(JSON.stringify(after), before, 'only the one valid row was added');
});

await check('a normal update saves old paths without changing other delivery records', async () => {
  const { proj, out } = fixture();
  const file = join(out, 'coverage', 'pages.json');
  const pages = readPages(out);
  const source = { sourceUrl: 'https://example.com/News/Story.html' };
  const delivery = { status: 'verified', gate: { pass: true }, verifiedAt: '2026-01-01' };
  const old = { ...pages[0], path: '/News/Story/', source, delivery };
  pages[0] = old;
  writeFileSync(file, JSON.stringify({ pages }));
  const clash = await run([
    '--new', 'other', '--path', '/news/story', '--template', 'detail', '--origin', 'manual',
  ], proj);
  assert.equal(clash.code, 1, clash.err);
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify({ pages }));
  const r = await run(['page-1', '--status', 'deployed'], proj);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(readPages(out)[0], { ...old, path: '/news/story/' });
  assert.equal(readPages(out)[1].path, undefined);
});

await check('a gate uses the exact slug when old paths differ only by case', async () => {
  const { proj, out } = fixture();
  const pages = ['/News', '/news'].map((path, i) => ({
    slug: 'page-' + i, path, delivery: { status: 'verified' },
  }));
  writeFileSync(join(out, 'coverage', 'pages.json'), JSON.stringify({ pages }));
  const table = join(proj, 'summary.json');
  const rows = [
    { slug: 'page-1', path: '/news', pass: false, reasons: ['clipped'] },
    { slug: 'unknown', path: '/News', pass: true },
  ];
  writeFileSync(table, JSON.stringify({ _provenance: { breakpoint: 1440 }, rows }));
  const r = await run(['--gate', table], proj);
  assert.equal(r.code, 0, r.err);
  const [first, second] = readPages(out);
  assert.deepEqual(first.delivery, pages[0].delivery);
  assert.equal(second.delivery.status, 'failed');
});

await check('--new rows land under the lock beside concurrent page updates', async () => {
  const { proj, out } = fixture();
  const rs = await Promise.all([
    run(['--new', 'search', '--path', '/search', '--template', 'search', '--origin', 'dynamics'], proj),
    run(['--new', 'sitemap-page', '--path', '/sitemap', '--template', 'utility', '--origin', 'manual'], proj),
    run(['page-0', '--status', 'deployed'], proj), run(['page-1', '--status', 'verified'], proj),
  ]);
  for (const r of rs) assert.equal(r.code, 0, r.err);
  const pages = readPages(out);
  assert.equal(pages.length, 10);
  assert.equal(pages.find((p) => p.slug === 'page-0').delivery.status, 'deployed');
  assert.equal(pages.find((p) => p.slug === 'sitemap-page').source.migratedHtml, 'manual:sitemap-page');
  assert.deepEqual(readTemplates(out).map((t) => t.id), ['detail', 'search', 'utility']);
  assert.equal(readConfig(out).lastRun.pages.total, 10);
  assert.deepEqual(readdirSync(out).sort(), ['coverage', 'rollout.json']);
});

await check('--help names the --new form', async () => {
  const proj = mkdtempSync(join(tmpdir(), 'update-coverage-help2-'));
  const r = await run(['--help'], proj);
  assert.equal(r.code, 0); assert.match(r.out, /--new <slug> --path <\/delivered\/path> --template <id> --origin <origin>/); assert.deepEqual(readdirSync(proj), []);
});

await check('--gate writes delivery.gate from a gate-all summary; a failing verified page flips to failed, a passing failed one back to deployed (#125)', async () => {
  const { proj, out } = fixture();
  for (const r of await Promise.all([run(['page-0', '--status', 'verified'], proj), run(['page-1', '--status', 'deployed'], proj), run(['page-2', '--status', 'failed', '--error', 'gate: clipped 3'], proj), run(['page-3', '--status', 'verified'], proj), run(['page-4', '--status', 'verified'], proj)])) assert.equal(r.code, 0, r.err);
  const table = join(proj, 'summary.json');
  writeFileSync(table, JSON.stringify({ _provenance: { breakpoint: 1440 }, rows: [
    { slug: 'page-0', pct: 6.7, heightDelta: 69, clipped: 379, content: { missing: 0, hidden: 284 }, pass: false, reasons: ['clipped 379', 'content MISSING 0 / HIDDEN 284'] },
    { slug: 'page-1', pct: 1.2, heightDelta: 0, clipped: 0, content: { missing: 0, hidden: 0 }, pass: true, reasons: [] },
    { slug: 'page-2', pct: 2.0, heightDelta: 1, clipped: 0, content: null, pass: true, reasons: [] },
    { slug: 'page-3', pct: 37, heightDelta: 3, clipped: 0, pass: false, reasons: ['pixel 37% > 10%'], override: { verdict: 'PASS (source capture)', reason: 'live drifted' } },
    { slug: 'page-4', pct: 0, heightDelta: 0, clipped: 0, pass: false, passWithOverride: false, unwaived: ['units'], reasons: ['units off 18 hidden 0 missing 0', 'font-not-loaded:X'], override: { verdict: 'PASS (instrument override)', reason: 'dead faces', waives: ['fonts'] } },
    { slug: 'not-in-coverage', pct: 1, pass: true, reasons: [] },
  ] }));
  const r = await run(['--gate', table], proj);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /5 of 6 rows matched, 3 status flip\(s\)/);
  const by = Object.fromEntries(JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  assert.equal(by['page-0'].status, 'failed'); assert.equal(by['page-0'].error, 'gate: 1440: clipped 379; content MISSING 0 / HIDDEN 284'); assert.equal(by['page-0'].gate.pass, false); assert.equal(by['page-0'].gate.widths[1440].clipped, 379);
  assert.equal(by['page-1'].status, 'deployed'); assert.equal(by['page-1'].gate.pass, true);
  assert.equal(by['page-2'].status, 'deployed', 'a gate failure that now passes goes back to deployed'); assert.equal(by['page-2'].error, null);
  assert.equal(by['page-3'].status, 'verified', 'a documented override keeps the page'); assert.equal(by['page-3'].gate.widths[1440].override, 'PASS (source capture)');
  assert.equal(by['page-4'].status, 'failed', 'an override gate-all did not accept (passWithOverride false) does not deliver the page'); assert.equal(by['page-4'].gate.pass, false);
  const bad = await run(['--gate', join(out, 'rollout.json')], proj);
  assert.equal(bad.code, 1, 'a file without rows[] is refused');
});

await check('--gate: a row whose pixel step errored (error, no percentage) is no verdict — pass null, the error kept, no status flip; a failure only capture errors recorded goes back to deployed, a measured one stays', async () => {
  const { proj, out } = fixture();
  for (const r of await Promise.all([
    run(['page-0', '--status', 'deployed'], proj),
    run(['page-1', '--status', 'verified'], proj),
    run(['page-2', '--status', 'failed', '--error', 'gate: 1440: pixel error: missing capture; 360: pixel error: missing capture'], proj),
    run(['page-3', '--status', 'failed', '--error', 'gate: clipped 3'], proj),
    run(['page-4', '--status', 'deployed'], proj),
  ])) assert.equal(r.code, 0, r.err);
  const table = join(proj, 'summary.json');
  const errored = (slug, error = 'missing capture') => ({ slug, pct: null, heightDelta: null, pass: false, error, reasons: [`pixel error: ${error}`] });
  writeFileSync(table, JSON.stringify({ _provenance: { breakpoint: 1440 }, rows: [
    errored('page-0'), errored('page-1'), errored('page-2'), errored('page-3'),
    { ...errored('page-4'), override: { verdict: 'PASS (source capture)', reason: 'origin unreachable' }, passWithOverride: true },
  ] }));
  const r = await run(['--gate', table], proj);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /5 of 5 rows matched, 1 status flip\(s\)/);
  const by = Object.fromEntries(JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  assert.equal(by['page-0'].status, 'deployed', 'an errored capture never fails a deployed page'); assert.equal(by['page-0'].gate.pass, null); assert.equal(by['page-0'].gate.widths[1440].error, 'missing capture');
  assert.equal(by['page-1'].status, 'verified', 'nor a verified one');
  assert.equal(by['page-2'].status, 'deployed', 'a failure only capture errors recorded is lifted'); assert.equal(by['page-2'].error, null);
  assert.equal(by['page-3'].status, 'failed', 'a measured failure stays until a passing row'); assert.equal(by['page-3'].error, 'gate: clipped 3');
  assert.equal(by['page-4'].gate.pass, true, 'an override still decides an errored row');
});

await check('--gate: a capture error beside a measured failure (clip / content / units) is a failed verdict; a later no-verdict row keeps the measured verdict and adds only its error', async () => {
  const { proj, out } = fixture();
  for (const r of await Promise.all([run(['page-0', '--status', 'verified'], proj), run(['page-1', '--status', 'verified'], proj), run(['page-2', '--status', 'verified'], proj)])) assert.equal(r.code, 0, r.err);
  const first = join(proj, 'first.json'); const later = join(proj, 'later.json');
  writeFileSync(first, JSON.stringify({ _provenance: { breakpoint: 1440 }, rows: [
    { slug: 'page-0', pct: null, pass: false, error: 'missing capture', failing: ['capture', 'clip'], clipPass: false, clipped: 3, reasons: ['pixel error: missing capture', 'clipped 3'] },
    { slug: 'page-1', pct: null, pass: false, error: 'missing capture', clipPass: true, contentPass: false, reasons: ['pixel error: missing capture', 'content MISSING 1 / HIDDEN 0'] },
    { slug: 'page-2', pct: 4.2, heightDelta: 0, clipped: 2, pass: false, failing: ['clip'], clipPass: false, reasons: ['clipped 2'] },
  ] }));
  const r1 = await run(['--gate', first], proj); assert.equal(r1.code, 0, r1.err);
  writeFileSync(later, JSON.stringify({ _provenance: { breakpoint: 1440 }, rows: [{ slug: 'page-2', pct: null, pass: false, error: 'missing capture', failing: ['capture'], reasons: ['pixel error: missing capture'] }] }));
  const r2 = await run(['--gate', later], proj); assert.equal(r2.code, 0, r2.err);
  const by = Object.fromEntries(JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  assert.equal(by['page-0'].status, 'failed', 'failing lists clip beside the capture error'); assert.equal(by['page-0'].gate.pass, false);
  assert.equal(by['page-1'].status, 'failed', 'no failing list: contentPass false still counts'); assert.equal(by['page-1'].gate.pass, false);
  assert.equal(by['page-2'].status, 'failed'); assert.equal(by['page-2'].error, 'gate: 1440: clipped 2');
  assert.equal(by['page-2'].gate.pass, false, 'the measured verdict survives a later errored row'); assert.equal(by['page-2'].gate.widths[1440].pct, 4.2);
  assert.deepEqual(by['page-2'].gate.reasons, ['1440: clipped 2']); assert.equal(by['page-2'].gate.widths[1440].error, 'missing capture'); assert.equal(by['page-2'].gate.widths[1440].table, later);
});

await check('--gate: a gate record an errored row left before this rule (pass false, capture-only reasons) is replaced, not kept — the page recovers to deployed with gate.pass null', async () => {
  const { proj, out } = fixture();
  const pagesFile = join(out, 'coverage', 'pages.json');
  const doc = JSON.parse(readFileSync(pagesFile, 'utf8'));
  const stale = { pass: false, pct: null, heightDelta: null, clipped: null, content: null, reasons: ['pixel error: missing capture'], override: null, table: 'stardust/replica/gates/all-1440/summary.json', at: '2026-01-01T00:00:00Z' };
  doc.pages[0].delivery = { status: 'failed', deployedUrl: 'https://eds.example/page-0', error: 'gate: pixel error: missing capture', gate: stale };
  doc.pages[1].delivery = { status: 'failed', deployedUrl: 'https://eds.example/page-1', error: 'gate: clipped 3', gate: { ...stale, reasons: ['clipped 3'], pct: 2 } };
  writeFileSync(pagesFile, JSON.stringify(doc, null, 2));
  const table = join(proj, 'summary.json');
  const errored = (slug) => ({ slug, pct: null, pass: false, error: 'missing capture', failing: ['capture'], reasons: ['pixel error: missing capture'] });
  writeFileSync(table, JSON.stringify({ _provenance: { breakpoint: 1440 }, rows: [errored('page-0'), errored('page-1')] }));
  const r = await run(['--gate', table], proj);
  assert.equal(r.code, 0, r.err);
  const by = Object.fromEntries(JSON.parse(readFileSync(pagesFile, 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  assert.equal(by['page-0'].status, 'deployed'); assert.equal(by['page-0'].error, null);
  assert.equal(by['page-0'].gate.pass, null, 'the stale capture-only false is not a measured verdict'); assert.equal(by['page-0'].gate.widths[1440].error, 'missing capture');
  assert.equal(by['page-1'].status, 'failed', 'a measured failure recorded earlier stays'); assert.equal(by['page-1'].gate.pass, false); assert.deepEqual(by['page-1'].gate.reasons, ['1440: clipped 3']);
});

await check('--gate --pin (first page first): a passing row matched by PATH (the inventory slug differs) is pinned and moved to deployed with the table\'s eds URL; a failing one is not pinned; --status stale unpins', async () => {
  const { proj, out } = fixture();
  const pj = join(out, 'coverage', 'pages.json');
  const doc = JSON.parse(readFileSync(pj, 'utf8'));
  doc.pages[0].path = '/';
  doc.pages[1].path = '/about';
  doc.pages[2].path = '/Contact';
  doc.pages[2].delivery.status = 'verified';
  doc.pages[3].path = '/news/story';
  writeFileSync(pj, JSON.stringify(doc));
  const table = join(proj, 'summary.json');
  writeFileSync(table, JSON.stringify({ _provenance: { breakpoint: 1440, eds: 'https://main--site--org.aem.live' }, rows: [
    { slug: 'index', path: '/', pct: 2.1, heightDelta: 4, clipped: 0, pass: true, reasons: [] },
    { slug: 'about-us', path: '/About', pct: 22, heightDelta: 0, clipped: 0,
      pass: false, reasons: ['pixel 22% > 10%'] },
    { slug: 'contact-us', path: '/contact', pct: 1, heightDelta: 0, clipped: 0, pass: true, reasons: [] },
    { slug: 'Story', path: '/News/Story', pct: 1, pass: true, reasons: [] },
  ] }));
  const r = await run(['--gate', table, '--pin'], proj);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /4 of 4 rows matched, 2 status flip\(s\), pinned 3:/);
  const by = () => Object.fromEntries(JSON.parse(readFileSync(pj, 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  const d = by();
  assert.equal(d['page-0'].status, 'deployed'); assert.equal(d['page-0'].deployedUrl, 'https://main--site--org.aem.live/'); assert.equal(d['page-0'].pinned.by, 'first-page'); assert.equal(d['page-0'].gate.pass, true);
  assert.equal(d['page-3'].deployedUrl, 'https://main--site--org.aem.live/news/story');
  assert.equal(d['page-1'].status, 'pending', 'a failing row is neither pinned nor moved'); assert.equal(d['page-1'].pinned, undefined);
  assert.equal(d['page-2'].status, 'verified', 'a verified row stays verified'); assert.ok(d['page-2'].pinned);
  const u = await run(['page-2', '--status', 'stale'], proj); assert.equal(u.code, 0, u.err);
  assert.equal(by()['page-2'].pinned, undefined, 'asking for re-delivery unpins');
  const plain = await run(['--gate', table], proj); assert.equal(plain.code, 0); assert.doesNotMatch(plain.out, /pinned/, 'without --pin nothing is pinned');
});

// One page and its gate tables, one per width: `gate(w, row)` writes <proj>/gates/all-<w>/summary.json and records it.
const VERIFY = join(HERE, '..', 'verify.mjs');
const FAIL = { pass: false, pct: 20, reasons: ['pixel 20%'] };
const PASS = { pass: true, pct: 3, reasons: [] };
const NO_CAPTURE = { pass: false, pct: null, error: 'missing capture', failing: ['capture'], reasons: ['pixel error: missing capture'] };
const onePage = (delivery = { status: 'deployed' }) => {
  const { proj, out } = fixture();
  const pagesFile = join(out, 'coverage', 'pages.json');
  writeFileSync(pagesFile, JSON.stringify({ pages: [{ slug: 'a', path: '/a', delivery }] }));
  const read = () => JSON.parse(readFileSync(pagesFile, 'utf8')).pages[0].delivery;
  const gate = async (w, row, args = []) => {
    const table = join(proj, 'gates', `all-${w}`, 'summary.json');
    mkdirSync(dirname(table), { recursive: true });
    writeFileSync(table, JSON.stringify({ _provenance: { breakpoint: w }, rows: [{ slug: 'a', path: '/a', ...row }] }));
    const r = await run(['--gate', table, ...args], proj);
    assert.equal(r.code, 0, r.err);
    return read();
  };
  const verify = async () => {
    const site = join(proj, 'site'); mkdirSync(site, { recursive: true }); writeFileSync(join(site, 'a.html'), '<h1>A</h1>');
    const r = await runScript(VERIFY, ['--root', site, '--all'], proj);
    return { ...read(), code: r.code, out: r.out };
  };
  return { proj, read, gate, verify };
};

await check('--gate, issue #967: a 360 pass after a 1440 failure leaves the page failed, and verify does not verify it', async () => {
  const { proj, read, verify } = onePage();
  for (const [w, row] of [[1440, FAIL], [360, PASS]]) {
    const table = join(proj, `all-${w}.json`); // the issue's own tables: no _provenance, the width in the name
    writeFileSync(table, JSON.stringify({ rows: [{ slug: 'a', path: '/a', ...row }] }));
    const r = await run(['--gate', table], proj); assert.equal(r.code, 0, r.err);
  }
  assert.equal(read().status, 'failed'); assert.equal(read().gate.pass, false); assert.equal(read().error, 'gate: 1440: pixel 20%');
  assert.equal(read().gate.widths[360].pass, true); assert.equal(read().gate.widths[1440].pct, 20);
  const v = await verify();
  assert.equal(v.code, 1); assert.match(v.out, /Checked 1 · 0 verified · 1 failed/); assert.match(v.out, /✗ a \(page\): gate: 1440: pixel 20%/);
  assert.equal(v.status, 'failed');
});

await check('--gate: a page that failed at one width recovers when that width passes', async () => {
  const { gate, verify } = onePage();
  await gate(1440, FAIL); await gate(360, PASS);
  const d = await gate(1440, PASS);
  assert.equal(d.status, 'deployed'); assert.equal(d.error, null); assert.equal(d.gate.pass, true); assert.deepEqual(d.gate.reasons, []);
  assert.equal((await verify()).status, 'verified');
});

await check('--gate: with two failing widths the error names both, and one fix leaves the other', async () => {
  const { gate } = onePage({ status: 'verified' });
  await gate(1440, FAIL);
  assert.equal((await gate(360, { ...FAIL, reasons: ['clipped 2'] })).error, 'gate: 360: clipped 2; 1440: pixel 20%');
  const d = await gate(1440, PASS);
  assert.equal(d.status, 'failed'); assert.equal(d.error, 'gate: 360: clipped 2');
  assert.equal((await gate(360, PASS)).status, 'deployed');
});

await check('--gate: a page measured at one width only is judged by that width', async () => {
  const { gate, verify } = onePage();
  assert.equal((await gate(1440, PASS)).gate.pass, true);
  assert.equal((await verify()).status, 'verified');
});

await check('--gate: a capture error at one width neither passes nor fails the page, and never hides a failure at another', async () => {
  const passed = onePage();
  await passed.gate(1440, PASS);
  const d = await passed.gate(360, NO_CAPTURE);
  assert.equal(d.status, 'deployed'); assert.equal(d.gate.pass, null); assert.equal(d.gate.widths[1440].pass, true);
  assert.equal((await passed.verify()).status, 'verified', 'no verdict is no failure, as before');
  const failing = onePage();
  await failing.gate(1440, FAIL);
  assert.equal((await failing.gate(360, NO_CAPTURE)).status, 'failed');
});

await check('--gate: a record from before `widths` counts for the width in its table path', async () => {
  const old = { pass: false, pct: 20, heightDelta: 0, clipped: 0, content: null, reasons: ['pixel 20%'], override: null, table: 'stardust/replica/gates/all-1440/summary.json', at: '2026-01-01T00:00:00Z' };
  const { gate } = onePage({ status: 'failed', error: 'gate: pixel 20%', gate: old });
  const d = await gate(360, PASS);
  assert.equal(d.status, 'failed'); assert.equal(d.error, 'gate: 1440: pixel 20%'); assert.deepEqual(d.gate.widths[1440], old);
  assert.equal((await gate(1440, PASS)).status, 'deployed');
  const passed = onePage({ status: 'verified', gate: { ...old, pass: true, reasons: [] } });
  assert.equal((await passed.verify()).status, 'verified', 'an old pass still verifies');
  assert.equal((await passed.gate(360, FAIL)).status, 'failed');
});

await check('--gate --pin: a width that passes does not pin a page that fails at another; a capture error there does not hold it', async () => {
  const { gate } = onePage({ status: 'pending' });
  await gate(360, FAIL, ['--pin']);
  const held = await gate(1440, PASS, ['--pin']);
  assert.equal(held.status, 'pending'); assert.equal(held.pinned, undefined);
  const d = await gate(360, PASS, ['--pin']);
  assert.equal(d.status, 'deployed'); assert.equal(d.pinned.by, 'first-page');
  const errored = onePage({ status: 'pending' });
  await errored.gate(360, NO_CAPTURE, ['--pin']);
  assert.equal((await errored.gate(1440, PASS, ['--pin'])).pinned.by, 'first-page');
});

await check('--gate refuses a --wide report and a table that names no width, says how to fix the second, and writes nothing', async () => {
  const { proj, read } = onePage();
  const table = join(proj, 'summary.json');
  const write = (_provenance) => writeFileSync(table, JSON.stringify({ _provenance, rows: [{ slug: 'a', ...FAIL }] }));
  write({ breakpoint: 2560, wide: true });
  const wide = await run(['--gate', table], proj);
  assert.equal(wide.code, 1); assert.match(wide.err, /--wide report/);
  write(undefined);
  const bare = await run(['--gate', table], proj);
  assert.equal(bare.code, 1); assert.match(bare.err, /names no gate width.*"_provenance": \{ "breakpoint": <px> \}/);
  assert.deepEqual(read(), { status: 'deployed' });
});

await check('--status verified is refused while a width fails, and accepted once an override covers it', async () => {
  const { proj, gate, read } = onePage();
  await gate(1440, FAIL);
  const r = await run(['a', '--status', 'verified'], proj);
  assert.equal(r.code, 1); assert.match(r.err, /1440: pixel 20%/); assert.match(r.err, /overrides\.json/);
  assert.equal(read().status, 'failed');
  await gate(1440, { ...FAIL, passWithOverride: true, override: { verdict: 'PASS (source capture)', reason: 'the owner accepted it' } });
  const ok = await run(['a', '--status', 'verified'], proj);
  assert.equal(ok.code, 0, ok.err); assert.equal(read().status, 'verified');
});

// A record as versions before `widths` wrote it, from a gate-all run with its own --out: the path names no width.
const customOut = (provenance, { pass = false, reasons = pass ? [] : ['pixel 20%'], table = 'desktop-run/summary.json' } = {}) => {
  const gate = { pass, pct: 20, heightDelta: 0, clipped: 0, content: null, reasons, override: null, table, at: '2026-01-02T00:00:00Z' };
  const page = onePage(pass ? { status: 'verified', gate } : { status: 'failed', error: `gate: ${reasons.join('; ')}`, gate });
  const write = (_provenance, row = FAIL) => {
    mkdirSync(dirname(join(page.proj, table)), { recursive: true });
    writeFileSync(join(page.proj, table), JSON.stringify({ _provenance, rows: [{ slug: 'a', path: '/a', ...row }] }));
  };
  if (provenance) write(provenance);
  const record = async (file) => { const r = await run(['--gate', file], page.proj); return { ...page.read(), code: r.code, err: r.err }; };
  return { ...page, table, write, record };
};

await check('--gate: an old failure from a custom --out counts for the width its summary names, and clears when that width passes', async () => {
  const { gate, verify } = customOut({ breakpoint: 1440, writtenAt: '2026-01-01T00:00:00Z' });
  const d = await gate(360, PASS);
  assert.equal(d.status, 'failed'); assert.equal(d.error, 'gate: 1440: pixel 20%');
  assert.equal((await verify()).code, 1);
  assert.equal((await gate(1440, PASS)).status, 'deployed');
  assert.equal((await verify()).status, 'verified');
});

await check('--gate: an old failure whose width is lost is kept, --gate names the summary, and running --gate on it again settles it', async () => {
  for (const provenance of [null, {}, { breakpoint: 360, writtenAt: '2026-01-03T00:00:00Z' }]) { // gone, no width, written again since
    const { proj, table, gate, write, record, read } = customOut(provenance);
    await gate(360, PASS);
    assert.equal(read().status, 'failed'); assert.equal(read().error, 'gate: unknown: pixel 20%');
    const again = await record(join(proj, 'gates', 'all-360', 'summary.json'));
    assert.equal(again.code, 0); assert.match(again.err, /keep a failure of unknown width from desktop-run\/summary\.json.*--gate/);
    write({ breakpoint: 1440 }, NO_CAPTURE);
    assert.equal((await record(table)).gate.widths.unknown?.pass, false, 'a capture error never erases the failure');
    write({ breakpoint: 1440 }, PASS);
    const d = await record(table);
    assert.equal(d.status, 'deployed'); assert.equal(d.err, ''); assert.deepEqual(Object.keys(d.gate.widths), ['360', '1440']);
  }
});

await check('--gate: one custom folder used for both widths: its 360 table does not clear the 1440 failure recorded from it before', async () => {
  const { table, write, record } = customOut(null);
  write({ breakpoint: 360, writtenAt: '2026-01-03T00:00:00Z' }, PASS); // the 1440 summary is overwritten
  const d = await record(table);
  assert.equal(d.status, 'failed'); assert.equal(d.error, 'gate: unknown: pixel 20%'); assert.match(d.err, /desktop-run\/summary\.json/);
});

await check('--gate: the page was gated again into the same custom folder: the first --gate asks, the second clears the failure', async () => {
  const { table, write, record } = customOut(null);
  write({ breakpoint: 1440, writtenAt: '2026-01-03T00:00:00Z' }, PASS);
  const asked = await record(table);
  assert.equal(asked.status, 'failed'); assert.match(asked.err, /if that file is now the table of the width that failed, run --gate on it again/);
  const d = await record(table);
  assert.equal(d.status, 'deployed'); assert.equal(d.err, '');
});

await check('--gate: an old --wide failure, and an old pass whose width is lost, hold nothing', async () => {
  const wide = customOut({ breakpoint: 2560, wide: true, writtenAt: '2026-01-01T00:00:00Z' });
  assert.equal((await wide.gate(1440, PASS)).status, 'deployed');
  const gone = customOut(null, { table: 'gates/wide-2560/summary.json' });
  assert.equal((await gone.gate(1440, PASS)).status, 'deployed');
  const errored = customOut(null, { reasons: NO_CAPTURE.reasons });
  assert.deepEqual(Object.keys((await errored.gate(1440, PASS)).gate.widths), ['1440'], 'a capture error is no failure to keep');
  const passed = customOut(null, { pass: true });
  const d = await passed.gate(1440, PASS);
  assert.equal(d.status, 'verified'); assert.deepEqual(Object.keys(d.gate.widths), ['1440']);
});

await check('--gate: a width is a positive whole number, and a path names one only as a whole all-<w> folder or file', async () => {
  const { proj, read } = onePage();
  const record = async (file, _provenance) => {
    mkdirSync(dirname(join(proj, file)), { recursive: true });
    writeFileSync(join(proj, file), JSON.stringify({ _provenance, rows: [{ slug: 'a', ...FAIL }] }));
    return run(['--gate', file], proj);
  };
  for (const breakpoint of ['1440px', 0, -360, 14.5, true, '']) {
    const r = await record('all-1440/summary.json', { breakpoint });
    assert.equal(r.code, 1, `breakpoint ${JSON.stringify(breakpoint)}`); assert.match(r.err, /names no gate width/);
  }
  for (const file of ['all-360-notes/summary.json', 'all-360-notes.json', 'small-360.json', 'all-0/summary.json']) assert.equal((await record(file)).code, 1, file);
  assert.deepEqual(read(), { status: 'deployed' });
  for (const [file, provenance] of [['x.json', { breakpoint: '1440' }], ['x.json', { breakpoint: 1440 }], ['all-360/runs/r.json'], ['all-360.json']]) assert.equal((await record(file, provenance)).code, 0, file);
  assert.deepEqual(Object.keys(read().gate.widths), ['360', '1440']);
});

await check('--new --status verified is refused while a width fails, and writes nothing', async () => {
  const { proj, out } = fixture();
  const add = (...args) => run(['--new', 'search', '--path', '/search', '--template', 'search', '--origin', 'dynamics', ...args], proj);
  assert.equal((await add('--status', 'deployed')).code, 0);
  const table = join(proj, 'all-1440.json');
  writeFileSync(table, JSON.stringify({ rows: [{ slug: 'search', ...FAIL }] }));
  assert.equal((await run(['--gate', table], proj)).code, 0);
  const files = () => ['coverage/pages.json', 'coverage/templates.json', 'rollout.json'].map((f) => readFileSync(join(out, f), 'utf8'));
  const before = files();
  const r = await add('--title', 'New title', '--status', 'verified');
  assert.equal(r.code, 1); assert.match(r.err, /"search" fails the gate \(1440: pixel 20%\)/);
  assert.deepEqual(files(), before);
  assert.equal((await add('--title', 'New title')).code, 0, 'the row can still be updated');
});

console.log(failed ? `update-coverage: ${failed} check(s) failed` : 'update-coverage: all checks passed');
process.exit(failed ? 1 : 0);
