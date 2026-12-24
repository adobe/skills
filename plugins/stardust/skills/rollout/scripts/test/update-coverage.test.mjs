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
    { slug: 'page-1', path: '/news', pass: false, clipPass: false, reasons: ['clipped'] },
    { slug: 'unknown', path: '/News', pass: true },
  ];
  writeFileSync(table, JSON.stringify({ rows }));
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
  writeFileSync(table, JSON.stringify({ rows: [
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
  assert.equal(by['page-0'].status, 'failed'); assert.equal(by['page-0'].error, 'gate: clipped 379; content MISSING 0 / HIDDEN 284'); assert.equal(by['page-0'].gate.pass, false); assert.equal(by['page-0'].gate.clipped, 379);
  assert.equal(by['page-1'].status, 'deployed'); assert.equal(by['page-1'].gate.pass, true);
  assert.equal(by['page-2'].status, 'deployed', 'a gate failure that now passes goes back to deployed'); assert.equal(by['page-2'].error, null);
  assert.equal(by['page-3'].status, 'verified', 'a documented override keeps the page'); assert.equal(by['page-3'].gate.override, 'PASS (source capture)');
  assert.equal(by['page-4'].status, 'failed', 'an override gate-all did not accept (passWithOverride false) does not deliver the page'); assert.equal(by['page-4'].gate.pass, false);
  const bad = await run(['--gate', join(out, 'rollout.json')], proj);
  assert.equal(bad.code, 1, 'a file without rows[] is refused');
});

await check('only a newer check on the original target clears a pre-upgrade failure', async () => {
  const { proj, out } = fixture();
  const file = join(out, 'coverage/pages.json');
  const doc = JSON.parse(readFileSync(file));
  const live = 'https://live.example';
  const old = { at: '2026-02-02T00:00:00Z', table: 'gates/all-360/summary.json', pass: false };
  const missing = 'pixel error: missing capture';
  const failures = [
    { pct: 20, reasons: ['pixel 20%'], override: 'PASS' },
    { pct: null, reasons: [missing, 'content MISSING 1 / HIDDEN 0'] },
    { pct: null, reasons: [missing] },
    { pct: null, reasons: [missing, 'clipped 3'] },
    { pct: null, reasons: [missing, 'units off 1 hidden 0 missing 0'] },
    { pct: 1, reasons: ['probe-error:content: timeout'] },
    { pct: 18, reasons: ['pixel 18% > 10%', 'probe-error:clip: timeout'] },
    { pct: null, reasons: [missing, 'font-not-loaded:Example'] },
  ];
  for (const [i, record] of failures.entries()) {
    doc.pages[i].delivery = { status: 'failed', deployedUrl: live + '/page-' + i,
      error: 'gate: ' + record.reasons.join('; '), gate: { ...old, ...record } };
  }
  writeFileSync(file, JSON.stringify(doc));
  const table = join(proj, 'summary.json');
  const ingest = async (eds, breakpoint, day) => {
    const _provenance = { eds, breakpoint, writtenAt: new Date(Date.UTC(2026, 1, day)) };
    const rows = failures.map((_, i) => ({ slug: 'page-' + i, pass: true, pct: 1 }));
    writeFileSync(table, JSON.stringify({ _provenance, rows }));
    const result = await run(['--gate', table], proj);
    assert.equal(result.code, 0, result.err);
    return readPages(out).slice(0, failures.length).map((p) => p.delivery.gate.pass);
  };
  const retry = ['page-5', '--status', 'verified'];
  assert.equal((await run(retry, proj)).code, 1);
  assert.equal(readPages(out)[5].delivery.gate.pass, null, 'an old probe error is not a failure');
  assert.equal(readPages(out)[5].delivery.status, 'deployed');
  const held = [false, false, true, false, false, null, false, false];
  assert.deepEqual(await ingest('https://preview.example', 360, 3), held);
  assert.equal(readPages(out)[5].delivery.status, 'deployed', 'a timeout alone is no failure');
  assert.deepEqual(await ingest(live, 1440, 4), held);
  assert.deepEqual(await ingest(live, 360, 1), held);
  assert.deepEqual(await ingest(live, 360, 5), Array(failures.length).fill(true));
});

await check('coverage keeps a clip failure without pixels across widths and hosts', async () => {
  const { proj, out } = fixture();
  const live = 'https://live.example';
  const file = join(proj, 'summary.json');
  const slug = 'page-0';
  await run([slug, '--status', 'deployed'], proj);
  const ingest = async (edsOrigin, breakpoint, row) => {
    const table = { _provenance: { breakpoint }, rows: [{ slug, edsOrigin, ...row }] };
    writeFileSync(file, JSON.stringify(table));
    const result = await run(['--gate', file], proj);
    assert.equal(result.code, 0, result.err);
    return readPages(out)[0].delivery;
  };
  const pass = { pass: true, pct: 1 };
  const fail = { pass: false, pct: null, clipPass: false, reasons: ['clipped 3'] };
  assert.equal((await ingest(live, 360, fail)).status, 'failed');
  assert.equal((await ingest(live, 1440, pass)).gate.pass, false);
  assert.equal((await ingest('https://preview.example', 360, pass)).gate.pass, false);
  assert.equal((await ingest(live, 360, { pct: null, error: 'no image' })).gate.pass, false);
  assert.equal((await ingest(live, 360, pass)).status, 'deployed');
});

await check('the first pin needs pixels and completed probes in either order', async () => {
  const { proj, out } = fixture();
  const slug = 'page-0';
  const table = join(proj, 'summary.json');
  const pin = async (breakpoint, row) => {
    const _provenance = { breakpoint, eds: 'https://host.example' };
    writeFileSync(table, JSON.stringify({ _provenance, rows: [{ slug, ...row }] }));
    const result = await run(['--gate', table, '--pin'], proj);
    assert.equal(result.code, 0, result.err);
    return result.out;
  };
  const pass = { pass: true, pct: 2 };
  assert.match(await pin(360, { pct: null, passWithOverride: true }), /pinned 0:/);
  assert.match(await pin(1440, pass), /pinned 0:/);
  assert.match(await pin(360, { ...pass, probeErrors: ['clip'] }), /pinned 0:/);
  const pending = readPages(out)[0].delivery;
  assert.equal(pending.pinned, undefined);
  assert.equal(pending.gate.pass, null);
  assert.match(await pin(360, pass), /pinned 1:/);
  assert.equal(readPages(out)[0].delivery.status, 'deployed');
});

await check('only a later measurement on the same host clears stale coverage', async () => {
  const { proj, out } = fixture();
  const live = 'https://live.example';
  const file = join(proj, 'summary.json');
  const ingest = async (edsOrigin, day, row) => {
    const _provenance = { breakpoint: 360, writtenAt: '2026-02-0' + day + 'T12:00:00Z' };
    const entry = { slug: 'page-0', edsOrigin, ...row };
    writeFileSync(file, JSON.stringify({ _provenance, rows: [entry] }));
    assert.equal((await run(['--gate', file], proj)).code, 0);
    return readPages(out)[0].delivery.gate.pass;
  };
  const pass = { pass: true, pct: 1 };
  assert.equal(await ingest(live, 2, { pass: false, staleEds: true, pct: null }), null);
  assert.equal(await ingest(live, 1, pass), null, 'an old summary cannot clear a hold');
  assert.equal(await ingest('https://preview.example', 3, pass), null);
  assert.equal(await ingest(live, 4, pass), true);
});

await check('only the same target can clear a failed measurement, even with multiple holds',
  async () => {
    const { proj, out } = fixture();
    const slug = 'page-0';
    const live = 'https://live.example';
    const preview = 'https://preview.example';
    const update = (...args) => run([slug, '--status', ...args], proj);
    assert.equal((await update('verified')).code, 0);
    const file = join(proj, 'summary.json');
    const ingest = async (edsOrigin, breakpoint, day, row) => {
      const writtenAt = new Date(Date.UTC(2026, 1, day));
      const _provenance = { breakpoint, writtenAt };
      const rows = [{ slug, edsOrigin, ...row }];
      writeFileSync(file, JSON.stringify({ _provenance, rows }));
      const result = await run(['--gate', file], proj);
      assert.equal(result.code, 0, result.err);
      return readPages(out)[0].delivery;
    };
    const fail = { pass: false, pct: 14, reasons: ['pixel 14%'] };
    const pass = { pass: true, pct: 2 };
    await ingest(live, 360, 1, { staleEds: true, pct: null });
    await ingest(live, 360, 3, fail);
    const other = await ingest(preview, 360, 4, pass);
    assert.equal(other.status, 'failed');
    assert.deepEqual([other.gate.pass, other.gate.pct], [false, 14]);
    assert.equal((await update('verified')).code, 1);
    assert.equal((await ingest(live, 360, 2, pass)).gate.pass, false, 'older live pass');
    await ingest(preview, 360, 5, { ...fail, pct: 16, reasons: ['preview'] });
    await ingest(live, 1440, 5, { ...fail, pct: 20, reasons: ['desktop'] });
    assert.equal((await ingest(live, 1440, 6, pass)).status, 'failed');
    const after = await ingest(preview, 360, 7, pass);
    assert.deepEqual([after.status, after.gate.pct, after.error],
      ['failed', 14, 'gate: pixel 14%']);
    const stale = await ingest(live, 360, 8, { staleEds: true, pct: null });
    assert.deepEqual([stale.gate.pass, stale.gate.pct], [false, 14]);
    assert.match(stale.gate.error, /STALE EDS/);
    const missing = { pct: null, error: 'missing capture', passWithOverride: true };
    assert.equal((await ingest(live, 360, 8, missing)).status, 'failed');
    const override = { ...fail, passWithOverride: true, override: { waives: ['pixel'] } };
    assert.equal((await ingest(live, 360, 9, override)).status, 'failed', 'no measurement proof');
    assert.equal((await ingest(live, 360, 10, pass)).status, 'deployed');
    assert.equal((await ingest(live, 360, 3, fail)).gate.pass, true, 'ignore obsolete runs');
  });

await check('stale EDS reopens a pass until the affected width gets a fresh verdict', async () => {
  const { proj, out } = fixture();
  const path = join(out, 'coverage/pages.json');
  const slug = 'page-0';
  const doc = JSON.parse(readFileSync(path, 'utf8'));
  doc.pages[0].path = '/page-0';
  doc.pages[0].delivery = { status: 'verified', gate: { pass: true, pct: 1 } };
  writeFileSync(path, JSON.stringify(doc));
  writeFileSync(join(proj, slug + '.html'), '<main><h1>Current page</h1></main>');
  const get = () => readPages(out)[0].delivery;
  const table = join(proj, 'summary.json');
  const ingest = async (width, row) => {
    const summary = { _provenance: { breakpoint: width }, rows: [{ slug, ...row }] };
    writeFileSync(table, JSON.stringify(summary));
    const r = await run(['--gate', table], proj);
    assert.equal(r.code, 0, r.err);
  };
  const verify = () => runScript(join(HERE, '..', 'verify.mjs'), ['--root', proj], proj);
  const stale = { error: 'STALE EDS: cards.css', pct: null, staleEds: true, pass: false };
  await ingest(1440, { ...stale, clipPass: false });
  assert.deepEqual([get().status, get().gate.pass], ['deployed', null]);
  await ingest(360, { pass: true, pct: 1.2 });
  assert.equal((await verify()).code, 1);
  assert.deepEqual([get().status, get().gate.pass], ['deployed', null]);
  assert.equal((await run([slug, '--status', 'verified'], proj)).code, 1);
  await ingest(1440, { error: 'missing capture', pass: false, pct: null });
  assert.equal((await verify()).code, 1);
  await ingest(1440, { pass: true, pct: 1.4 });
  assert.equal((await verify()).code, 0);
  assert.deepEqual([get().status, get().gate.pass], ['verified', true]);
  await ingest(1440, { pass: false, pct: 20, reasons: ['failed pixel gate'] });
  await ingest(360, stale);
  assert.equal(get().gate.pass, false, 'a stale width cannot erase a failed measurement');
  await ingest(360, { pass: true, pct: 2 });
  assert.equal(get().status, 'failed', 'a fresh 360 does not fix a failed 1440');
  await ingest(1440, { pass: true, pct: 1 });
  assert.equal(get().status, 'deployed');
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
  writeFileSync(table, JSON.stringify({ rows: [
    errored('page-0'), errored('page-1'), errored('page-2'), errored('page-3'),
    { ...errored('page-4'), override: { verdict: 'PASS (source capture)', reason: 'origin unreachable' }, passWithOverride: true },
  ] }));
  const r = await run(['--gate', table], proj);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /5 of 5 rows matched, 1 status flip\(s\)/);
  const by = Object.fromEntries(JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  assert.equal(by['page-0'].status, 'deployed', 'an errored capture never fails a deployed page'); assert.equal(by['page-0'].gate.pass, null); assert.equal(by['page-0'].gate.error, 'missing capture');
  assert.equal(by['page-1'].status, 'verified', 'nor a verified one');
  assert.equal(by['page-2'].status, 'deployed', 'a failure only capture errors recorded is lifted'); assert.equal(by['page-2'].error, null);
  assert.equal(by['page-3'].status, 'failed', 'a measured failure stays until a passing row'); assert.equal(by['page-3'].error, 'gate: clipped 3');
  assert.equal(by['page-4'].gate.pass, true, 'an override still decides an errored row');
});

await check('--gate: a capture error beside a measured failure (clip / content / units) is a failed verdict; a later no-verdict row keeps the measured verdict and adds only its error', async () => {
  const { proj, out } = fixture();
  for (const r of await Promise.all([run(['page-0', '--status', 'verified'], proj), run(['page-1', '--status', 'verified'], proj), run(['page-2', '--status', 'verified'], proj)])) assert.equal(r.code, 0, r.err);
  const first = join(proj, 'first.json'); const later = join(proj, 'later.json');
  writeFileSync(first, JSON.stringify({ rows: [
    { slug: 'page-0', pct: null, pass: false, error: 'missing capture', failing: ['capture', 'clip'], clipPass: false, clipped: 3, reasons: ['pixel error: missing capture', 'clipped 3'] },
    { slug: 'page-1', pct: null, pass: false, error: 'missing capture', clipPass: true, contentPass: false, reasons: ['pixel error: missing capture', 'content MISSING 1 / HIDDEN 0'] },
    { slug: 'page-2', pct: 4.2, heightDelta: 0, clipped: 2, pass: false, failing: ['clip'], clipPass: false, reasons: ['clipped 2'] },
  ] }));
  const r1 = await run(['--gate', first], proj); assert.equal(r1.code, 0, r1.err);
  writeFileSync(later, JSON.stringify({ rows: [{ slug: 'page-2', pct: null, pass: false, error: 'missing capture', failing: ['capture'], reasons: ['pixel error: missing capture'] }] }));
  const r2 = await run(['--gate', later], proj); assert.equal(r2.code, 0, r2.err);
  const by = Object.fromEntries(JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  assert.equal(by['page-0'].status, 'failed', 'failing lists clip beside the capture error'); assert.equal(by['page-0'].gate.pass, false);
  assert.equal(by['page-1'].status, 'failed', 'no failing list: contentPass false still counts'); assert.equal(by['page-1'].gate.pass, false);
  assert.equal(by['page-2'].status, 'failed'); assert.equal(by['page-2'].error, 'gate: clipped 2');
  assert.equal(by['page-2'].gate.pass, false, 'the measured verdict survives a later errored row'); assert.equal(by['page-2'].gate.pct, 4.2);
  assert.deepEqual(by['page-2'].gate.reasons, ['clipped 2']); assert.equal(by['page-2'].gate.error, 'missing capture'); assert.equal(by['page-2'].gate.table, later);
});

await check('--gate: a gate record an errored row left before this rule (pass false, capture-only reasons) is replaced, not kept — the page recovers to deployed with gate.pass null', async () => {
  const { proj, out } = fixture();
  const pagesFile = join(out, 'coverage', 'pages.json');
  const doc = JSON.parse(readFileSync(pagesFile, 'utf8'));
  const stale = { pass: false, pct: null, heightDelta: null, clipped: null, content: null, reasons: ['pixel error: missing capture'], override: null, table: 'old.json', at: '2026-01-01T00:00:00Z' };
  doc.pages[0].delivery = { status: 'failed', deployedUrl: 'https://eds.example/page-0', error: 'gate: pixel error: missing capture', gate: stale };
  doc.pages[1].delivery = { status: 'failed', deployedUrl: 'https://eds.example/page-1', error: 'gate: clipped 3', gate: { ...stale, reasons: ['clipped 3'], pct: 2 } };
  writeFileSync(pagesFile, JSON.stringify(doc, null, 2));
  const table = join(proj, 'summary.json');
  const errored = (slug) => ({ slug, pct: null, pass: false, error: 'missing capture', failing: ['capture'], reasons: ['pixel error: missing capture'] });
  writeFileSync(table, JSON.stringify({ rows: [errored('page-0'), errored('page-1')] }));
  const r = await run(['--gate', table], proj);
  assert.equal(r.code, 0, r.err);
  const by = Object.fromEntries(JSON.parse(readFileSync(pagesFile, 'utf8')).pages.map((p) => [p.slug, p.delivery]));
  assert.equal(by['page-0'].status, 'deployed'); assert.equal(by['page-0'].error, null);
  assert.equal(by['page-0'].gate.pass, null, 'the stale capture-only false is not a measured verdict'); assert.equal(by['page-0'].gate.error, 'missing capture');
  assert.equal(by['page-1'].status, 'failed', 'a measured failure recorded earlier stays'); assert.equal(by['page-1'].gate.pass, false); assert.deepEqual(by['page-1'].gate.reasons, ['clipped 3']);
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
  const eds = 'https://delivery.example';
  writeFileSync(table, JSON.stringify({ _provenance: { eds }, rows: [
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
  assert.ok(!d['page-0'].deployedAt, 'pinning an existing delivery is not a PUT');
  assert.equal(d['page-0'].status, 'deployed');
  assert.equal(d['page-0'].deployedUrl, eds + '/');
  assert.equal(d['page-0'].pinned.by, 'first-page');
  assert.equal(d['page-0'].gate.pass, true);
  assert.equal(d['page-3'].deployedUrl, eds + '/news/story');
  assert.equal(d['page-1'].status, 'pending', 'a failing row is neither pinned nor moved'); assert.equal(d['page-1'].pinned, undefined);
  assert.equal(d['page-2'].status, 'verified', 'a verified row stays verified'); assert.ok(d['page-2'].pinned);
  const u = await run(['page-2', '--status', 'stale'], proj); assert.equal(u.code, 0, u.err);
  assert.equal(by()['page-2'].pinned, undefined, 'asking for re-delivery unpins');
  const plain = await run(['--gate', table], proj); assert.equal(plain.code, 0); assert.doesNotMatch(plain.out, /pinned/, 'without --pin nothing is pinned');
});

console.log(failed ? `update-coverage: ${failed} check(s) failed` : 'update-coverage: all checks passed');
process.exit(failed ? 1 : 0);
