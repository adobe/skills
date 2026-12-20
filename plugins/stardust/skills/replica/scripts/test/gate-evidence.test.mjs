#!/usr/bin/env node
// skills/replica/scripts/test/gate-evidence.test.mjs — the gate-evidence.mjs contract: sidecar discovery, job
// attribution from run-bg state (never log prose, never mtime), latest-round selection, the derived gates and their
// FAIL:/OPEN: evidence, the sidecar merge (existing first, indent preserved, nothing else touched), the progress
// ledger, --dry-run, --check against the width-aware acceptance set (a pixel gate per --widths entry) and against
// stale gates, --slug, --json, --help, the delivery-lint fallback, the pixel regime (prototype vs published), deadline
// and no-verdict jobs recorded OPEN, variance-probe only from the page's own ■ line, the name-fallback attribution
// rule, a malformed progress.json aborting before any sidecar write, a progress.json that is one archetype's residual
// record at its top level wrapped under types.<archetype> and refused only when it names no archetype (a ledger with
// a `types` map is never second-guessed), the overflow assert line outranking a PASS pixel
// line (FAIL: horizontal overflow, `/ovf+<px>` on the row, `overflowX` in the ledger), media-reconcile `n/a:` and
// dropped from the acceptance set until the page's delivered content file exists (`--content`). --unit: the delivery
// unit's close check — a measured row per page per width from summary.json or runs/ (newest wins), a --sample run's
// left-out pages pending the all-pages run, error rows and missing rows NOT gated (exit 2), no sidecar touched.
// Run: node plugins/stardust/skills/replica/scripts/test/gate-evidence.test.mjs   (about 2 s)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PASS_FORMAT, inputEntries, inputsPage, localInputs, selectPages } from '../gate-all.mjs';
import { publishedRuns, unitCheck, ACCEPTANCE, acceptanceFor, attribute, contentFileFor, daPath, deadline, detectIndent, loadTables, nameOwner, pagePaths, parseCounts, parseElements, parseFindings, parseLint, parseOverflow, parseVariance, parseVerdict, regimeOf } from '../gate-evidence.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'gate-evidence.mjs');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'gate-evidence-test-')));
const MIG = join(root, 'stardust/migrated');
const BG = join(root, 'stardust/.work/replica/bg');
const PROGRESS = join(root, 'stardust/replica/progress.json');
const LINT = join(root, 'lint-stub.mjs');
const CONTENT = join(root, 'content');
for (const d of [join(MIG, 'tours/north'), join(MIG, 'about'), BG, dirname(PROGRESS), join(CONTENT, 'tours'), join(CONTENT, 'about')]) mkdirSync(d, { recursive: true });
// The delivered content tree (the deploy driver's): both siblings are delivered, the home archetype is not yet.
writeFileSync(join(CONTENT, 'tours/north.html'), '<main><h1>North</h1></main>\n');
writeFileSync(join(CONTENT, 'about/history.html'), '<main><p>History</p></main>\n');
const PUBLISHED = 'https://main--site--org.aem.page';

let failed = 0; let checks = 0;
const check = (name, fn) => { checks += 1; try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const run = (...args) => { const r = spawnSync(process.execPath, [SCRIPT, '--lint', LINT, ...args], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const read = (p) => readFileSync(p, 'utf8');
const json = (p) => JSON.parse(read(p));
const side = { home: join(MIG, '_meta.json'), north: join(MIG, 'tours/north/_meta.json'), history: join(MIG, 'about/history._meta.json') };

// Pages: an archetype (indent 2), a sibling with a prior declaration (indent 1, trailing newline), a sibling with no
// gates yet (indent 2, no trailing newline). A stray non-sidecar JSON must be ignored.
writeFileSync(join(MIG, 'index.html'), '<html><body><main><h1>Home</h1></main></body></html>\n');
writeFileSync(side.home, `${JSON.stringify({ slug: 'home', type: 'home', fidelityTier: 'archetype', template: null, modules: ['hero'], gatesPassed: [], migratedAt: '2026-09-01T00:00:00.000Z' }, null, 2)}\n`);
writeFileSync(join(MIG, 'tours/north/index.html'), '<html><body><main><h1>North</h1></main></body></html>\n');
const NORTH0 = { slug: 'tours-north', type: 'tour', fidelityTier: 'sibling', archetypeSource: 'tours', template: 'tours', variants: ['tours--wide'], gatesPassed: ['content-fidelity'], gateEvidence: { 'content-fidelity': 'verbatim lift, declared by the agent' }, contentDeviations: [], migratedAt: '2026-09-02T00:00:00.000Z' };
writeFileSync(side.north, `${JSON.stringify(NORTH0, null, 1)}\n`);
writeFileSync(join(MIG, 'about/history.html'), '<html><body><main><p>History</p></main></body></html>\n');
const HISTORY0 = { slug: 'about-history', type: 'article', fidelityTier: 'sibling', archetypeSource: 'about', template: 'about', variants: ['about--compact'], migratedAt: '2026-09-03T00:00:00.000Z' };
writeFileSync(side.history, JSON.stringify(HISTORY0, null, 2));
writeFileSync(join(MIG, '_bundle.json'), '{"assets": []}\n');
// A prior ledger with its own keys, indent 1 — they must survive.
writeFileSync(PROGRESS, `${JSON.stringify({ pages: { tour: { archetype: 'tours', iterations: 2 } } }, null, 1)}\n`);

// The lint stub: clean (one P2) for a file under tours/, a P0 with exit 1 otherwise; echoes --path like the real one echoes --file.
writeFileSync(LINT, `const a = process.argv; const file = a[a.indexOf('--file') + 1]; const p = a[a.indexOf('--path') + 1];
console.log(\`delivery-lint \${file} (type:page) path=\${p}\`); console.log('='.repeat(20));
if (file.includes('/tours/')) { console.log('  P2 metadata  no metadata block'); console.log('\\n0 P0 · 0 P1 · 1 P2'); process.exit(0); }
console.log('  P0 h1  no <h1>'); console.log('\\n1 P0 · 0 P1 · 0 P2'); process.exit(1);\n`);

// run-bg state exactly as run-bg's start() + runWrapper() leave it (indent 1); `end: null` = still running (no endedAt).
const T0 = Date.parse('2026-09-18T10:00:00.000Z');
const iso = (min) => new Date(T0 + min * 60000).toISOString();
function job(name, cmd, args, { start, end, exit = 0, log, timedOut = false }) {
  const st = { name, cmd, args, cwd: root, timeoutSec: 900, slots: 3, queuedAt: iso(start), wrapperPid: 4242, launchedAt: iso(start + 0.1), endedAt: end === null ? null : iso(end), exit: end === null ? null : exit, timedOut };
  writeFileSync(join(BG, `${name}.json`), JSON.stringify(st, null, 1));
  writeFileSync(join(BG, `${name}.log`), `run-bg: ${name} launched ${st.launchedAt} (timeout 900s): ${[cmd, ...args].join(' ')}\n${log}\n${end === null ? '' : `run-bg: ${name} ended exit=${exit}\n`}`);
}
const GATE = 'stardust/scripts/replica/gate.sh';
const LIVE = 'https://example.test'; const PROTO = 'http://localhost:8791';
const pixelLog = (h, n, m, pct, v) => `stitched stardust/replica/gates/x/build.png: 1440x${3690 + h} from 8 chunks\nA 1440x3690  B 1440x${3690 + h}  → compare 1440x3690, height delta ${h}px\ndiffering pixels: ${n} / ${m} = ${pct}%  (threshold 10%) → ${v}\ndiff image: stardust/replica/gates/x/diff.png\n  y      0–500: 0.4%`;
// tours-north @1440: iter1 FAIL (older by endedAt, but given the NEWEST mtime below), iter2 PASS, iter3 still running with a wild FAIL.
job('tours-north-1440-iter2', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`, '1440', 'iter2'], { start: 30, end: 35, exit: 0, log: pixelLog(2, 6960, 5313600, '0.13', 'PASS') });
job('tours-north-1440-iter1', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`, '1440', 'iter1'], { start: 10, end: 15, exit: 2, log: pixelLog(64, 637632, 5313600, '12.00', 'FAIL') });
job('tours-north-1440-iter3', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`, '1440', 'iter3', '--full'], { start: 40, end: null, log: pixelLog(0, 4780000, 5313600, '90.00', 'FAIL') });
job('tours-north-360-iter1', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`, '360', 'iter1'], { start: 12, end: 17, exit: 0, log: pixelLog(12, 4700, 522000, '0.90', 'PASS') });
job('home-1440-iter1', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '1440'], { start: 20, end: 26, exit: 0, log: pixelLog(-3, 69600, 5313600, '1.31', 'PASS') });
for (const f of readdirSync(BG)) utimesSync(join(BG, f), new Date(T0), new Date(f.includes('iter1') ? Date.now() : T0)); // mtime lies: iter1 newest
job('cd-tours-north', 'node', ['stardust/scripts/diff/content-diff.mjs', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`, '--profile', 'generic'], { start: 50, end: 52, log: 'content-diff generic @1280\n  live: 12 headings\n\nFindings: none — content + roles match' });
job('cd-about-history', 'node', ['stardust/scripts/diff/content-diff.mjs', `${LIVE}/about/history.html`, `${PROTO}/about-history-proposed.html`, '--profile', 'generic'], { start: 50, end: 53, log: 'content-diff generic @1280\n\nFindings: 3 (1 structural 🔴)\n  🔴 MISSING: h2 "Timeline"' });
job('media-tours-north', 'node', ['stardust/scripts/rollout/media-reconcile.mjs', '--file', 'stardust/migrated/tours/north/index.html', '--deploy-host', 'main--site--org.example.test'], { start: 60, end: 61, log: 'media-reconcile stardust/migrated/tours/north/index.html\n====\n  ✓ keep     [200] https://cdn.example.test/a.jpg\n\n4 keep · 1 optimize · 0 omit' });
job('media-about-history', 'node', ['stardust/scripts/rollout/media-reconcile.mjs', '--file', 'stardust/migrated/about/history.html', '--deploy-host', 'main--site--org.example.test'], { start: 60, end: 62, exit: 1, log: 'media-reconcile stardust/migrated/about/history.html\n====\n  ✗ omit     [404] https://cdn.example.test/gone.jpg\n\n2 keep · 1 omit' });
job('about-variance', 'node', ['stardust/scripts/replica/sibling-variance.mjs', `${LIVE}/about/`, `${LIVE}/about/history.html`, `${LIVE}/about/team.html`, '--probe', 'hero=.hero', '--width', '1440'], { start: 1, end: 3, exit: 2, log: `sibling-variance @ 1440px, tolerance 2px\n  archetype: ${LIVE}/about/\n\n■ ${LIVE}/about/history.html: 2 delta(s)\n  height          hero: 441 vs 528\n  bg-layers       hero: scrim inverted\n\n■ ${LIVE}/about/team.html: ✓ matches the archetype\n\n✗ 1 of 2 sibling(s) vary from the archetype in: hero — budget variant classes for these before cloning; do not assume template constancy.` });
job('serve', 'python3', ['-m', 'http.server', '8791'], { start: 0, end: 90, log: 'Serving HTTP on :: port 8791' });

// ---- pure helpers ------------------------------------------------------------------------------
check('parsers read the instruments\' verdict lines and nothing else', () => {
  assert.deepEqual(parseVerdict(`${pixelLog(-9, 12, 100, '12.00', 'FAIL')}\n`), { px: 12, total: 100, pct: 12, threshold: 10, verdict: 'FAIL', heightDelta: -9 });
  assert.equal(parseVerdict('differing pixels: 1 / 100 = 1.00%  (threshold 10%) → PASS  [MASKED 40 rows: 0:40 — authored-volatile, excluded]').verdict, 'PASS');
  assert.equal(parseVerdict('run-bg: x launched: gate.sh a b c 1440'), null);
  // an aligned round: the differing line keeps the unaligned %, its PASS|FAIL is the pixel criterion's; the pixel: line adds the aligned % and the offsets
  const alignedLog = (verdict, tail) => `${pixelLog(-5, 1662, 10000, '16.62', verdict)}\naligned: 1.23% (unaligned 16.62%) — 1 offset step: −5px at y=103  [verdict on the aligned number]\npixel: aligned 1.23% (unaligned 16.62%) → ${verdict} — ${tail}\ndiff image: d.png\n`;
  assert.deepEqual(parseVerdict(alignedLog('PASS', 'offsets: 1 step(s), 5px total — −5px at y=103 (bound 8px)')), { px: 1662, total: 10000, pct: 16.62, threshold: 10, verdict: 'PASS', heightDelta: -5, alignedPct: 1.23, offsets: 'offsets: 1 step(s), 5px total — −5px at y=103 (bound 8px)' });
  assert.equal(parseVerdict(alignedLog('FAIL', 'offsets: 3 step(s), 37px total — −5px at y=103, −20px at y=2125, −12px at y=3300 (bound 8px)')).verdict, 'FAIL', 'offsets over the bound: the round is a FAIL although the aligned % is low');
  assert.equal(parseVerdict(`${pixelLog(0, 12, 1000, '1.20', 'PASS')}\npixel: 1.20% (alignment not used — the unaligned number rules) → PASS\n`).alignedPct, undefined, 'alignment not used: no aligned number');
  assert.deepEqual(parseFindings('x\nFindings: none — content + roles match\n'), { total: 0, structural: 0, lost: 0, text: 'none — content + roles match' });
  assert.deepEqual(parseFindings('Findings: 3 (1 structural 🔴)\n  🔴 MISSING'), { total: 3, structural: 1, lost: 0, text: '3 (1 structural 🔴)' });
  assert.deepEqual(parseFindings('Findings: 4 (0 structural 🔴)\nTiers: looks-same 🔴 0 · nothing-lost 🟡 2 · accepted 🟢 5 · advisory 2\n'), { total: 4, structural: 0, lost: 2, text: '4 (0 structural 🔴)' }, 'the probe\'s own Tiers line');
  assert.equal(parseFindings('content-diff: 4 (0 structural 🔴) — looks-same 🔴 0 · nothing-lost 🟡 1 · accepted 🟢 0 · advisory 3\n').lost, 1, 'gate.sh --full\'s one-line echo');
  assert.deepEqual(parseFindings('Findings: 5 (0 structural 🔴)\nTiers: looks-same 🔴 0 · nothing-lost 🟡 3 · accepted 🟢 0 (owner 0, auto 0) · advisory 2\n…\nFindings: 2 (0 structural 🔴)\n'), { total: 2, structural: 0, lost: 0, text: '2 (0 structural 🔴)' }, 'a multi-round log: the last round printed no tiers — an earlier round\'s nothing-lost count is not borrowed');
  assert.equal(parseFindings('content-diff: 4 (1 structural 🔴) — looks-same 🔴 1 · nothing-lost 🟡 2 · accepted 🟢 1 (owner 1, auto 0) · advisory 1\nFindings: none — content + roles match\nTiers: looks-same 🔴 0 · nothing-lost 🟡 0 · accepted 🟢 0 (owner 0, auto 0) · advisory 0\n').lost, 0, 'counts from the same (last) round');
  assert.equal(parseFindings('content-diff: 2 (0 structural 🔴)').structural, 0);
  assert.equal(parseFindings('content-diff: DEADLINE (exit 124) — re-run, not a verdict'), null);
  assert.deepEqual(parseCounts('  ✓ keep [200] x\n\n4 keep · 1 optimize · 0 omit\n').counts, { keep: 4, optimize: 1, omit: 0 });
  assert.deepEqual(parseCounts('3 optimize · 2 unresolved').counts, { optimize: 3, unresolved: 2 });
  assert.equal(parseCounts('  live: 12 headings\n0 P0 · 0 P1 · 1 P2'), null);
  assert.deepEqual(parseLint('delivery-lint x\n\n1 P0 · 0 P1 · 2 P2\n'), { p0: 1, p1: 0, p2: 2, line: '1 P0 · 0 P1 · 2 P2' });
  assert.deepEqual(parseOverflow(`${pixelLog(0, 1, 100, '0.01', 'PASS')}\ngate.sh: OVERFLOW at 360 — build scrollWidth 373 > viewport 360 (+13px) → FAIL (hard assert: no iteration cap waives horizontal overflow; evidence x/overflow-iter1.txt)\n`), { width: 360, px: 13, scrollWidth: 373, viewport: 360 });
  assert.deepEqual(parseOverflow('gate.sh: overflow assert at 1440 — build scrollWidth 1440 = viewport → ok'), { width: 1440, px: 0, scrollWidth: null, viewport: null });
  assert.equal(parseOverflow(pixelLog(0, 1, 100, '0.01', 'PASS')), null, 'a round that predates the assert has no overflow fact');
  assert.equal(parseOverflow('measure: x @360: horizontal overflow +13px (scrollWidth 373 > viewport 360)'), null, 'measure\'s own warning is not gate.sh\'s verdict line');
  const log = read(join(BG, 'about-variance.log'));
  const vl = parseVariance(log, pagePaths('about/history.html')); assert.equal(vl.deltas, 2); assert.match(vl.line, /^■ .*history\.html: 2 delta\(s\)$/); assert.match(vl.summary, /^✗ 1 of 2 sibling/);
  assert.equal(parseVariance(log, pagePaths('about/team.html')).deltas, 0);
  const vn = parseVariance(log, pagePaths('other.html')); assert.equal(vn.deltas, null); assert.match(vn.line, /^✗ 1 of 2/); assert.equal(vn.own, false); assert.equal(vl.own, true);
  assert.equal(parseVariance('sibling-variance error: boom'), null);
});
check('regimeOf: the stage the round itself printed wins — a local build on localhost is local-build, not prototype', () => {
  const j = { instArgs: ['home', 'https://live.example/', 'http://localhost:3000/', '1440', 'lb1'], log: 'rounds: home-1440 local-build — round "lb1" may run: the first round (the map)\ndiffering 1.20%' };
  assert.equal(regimeOf(j), 'local-build'); assert.equal(regimeOf({ ...j, log: 'differing 1.20%' }), 'prototype');
});
check('regimeOf: localhost / 127.0.0.1 / file: build URLs are the prototype regime, anything else published; deadline() reads run-bg state', () => {
  const px = (build) => ({ instArgs: ['home', `${LIVE}/`, build, '1440'] });
  for (const u of [`${PROTO}/home-proposed.html`, 'http://127.0.0.1:8080/x.html', 'http://localhost/x', 'file:///tmp/home-proposed.html', 'HTTP://LOCALHOST:1/x']) assert.equal(regimeOf(px(u)), 'prototype', u);
  for (const u of [`${PUBLISHED}/`, 'https://localhost.example.test/', 'https://www.example.test/127.0.0.1/', 'http://localhostx:80/', '']) assert.equal(regimeOf(px(u)), 'published', u);
  assert.equal(deadline({ timedOut: true, exit: 0 }), true); assert.equal(deadline({ timedOut: false, exit: 124 }), true); assert.equal(deadline({ timedOut: false, exit: 2 }), false);
});
check('page identity helpers: URL paths, the DA path, the indent', () => {
  assert.deepEqual(pagePaths('index.html'), ['/index.html', '/']);
  assert.deepEqual(pagePaths('tours/north/index.html'), ['/tours/north/index.html', '/tours/north/', '/tours/north']);
  assert.deepEqual(pagePaths('about/history.html'), ['/about/history.html', '/about/history']);
  assert.equal(daPath('index.html'), '/'); assert.equal(daPath('tours/north/index.html'), '/tours/north'); assert.equal(daPath('about/history.html'), '/about/history');
  assert.deepEqual(contentFileFor(CONTENT, 'tours/north/index.html'), { file: join(CONTENT, 'tours/north.html'), exists: true });
  assert.deepEqual(contentFileFor(CONTENT, 'about/history.html'), { file: join(CONTENT, 'about/history.html'), exists: true });
  assert.deepEqual(contentFileFor(CONTENT, 'index.html'), { file: join(CONTENT, 'index.html'), exists: false }, 'the root page is <content>/index.html; absent → the first candidate is named');
  mkdirSync(join(CONTENT, 'tours/east'), { recursive: true }); writeFileSync(join(CONTENT, 'tours/east/index.html'), '<main></main>');
  assert.deepEqual(contentFileFor(CONTENT, 'tours/east/index.html'), { file: join(CONTENT, 'tours/east/index.html'), exists: true }, 'a folder index is the second candidate');
  rmSync(join(CONTENT, 'tours/east'), { recursive: true, force: true });
  assert.equal(detectIndent('{\n "a": 1\n}'), ' '); assert.equal(detectIndent('{\n  "a": 1\n}'), '  '); assert.equal(detectIndent('{"a":1}'), 2);
});
check('attribute: gate.sh by its slug argument; URLs by path; files by cwd; slug word boundary; longest name prefix wins', () => {
  const north = { slug: 'tours-north', outputPath: 'tours/north/index.html' }; const tours = { slug: 'tours', outputPath: 'tours/index.html' }; const bare = { slug: 'north', outputPath: 'north/index.html' };
  const ctx = { migrated: MIG, slugs: ['tours', 'tours-north', 'north'] };
  const px = { kind: 'pixel', name: 'x', instArgs: ['tours-north', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`, '1440'], cwd: root };
  assert.equal(attribute(px, north, ctx), true); assert.equal(attribute(px, tours, ctx), false);
  const cd = { kind: 'content-diff', name: 'cd-7', instArgs: [`${LIVE}/tours/north`, `${PROTO}/tours-north-proposed.html`], cwd: root };
  assert.equal(attribute(cd, north, ctx), true); assert.equal(attribute(cd, tours, ctx), false); assert.equal(attribute(cd, bare, ctx), false, '`north` must not claim tours-north-proposed.html');
  const md = { kind: 'media-reconcile', name: 'media-7', instArgs: ['--file', 'stardust/migrated/tours/north/index.html'], cwd: root };
  assert.equal(attribute(md, north, ctx), true); assert.equal(attribute(md, tours, ctx), false);
  const byName = { kind: 'delivery-lint', name: 'tours-north-lint', instArgs: ['--file', 'elsewhere.html'], cwd: root };
  assert.equal(attribute(byName, north, ctx), true); assert.equal(attribute(byName, tours, ctx), false);
  // The name fallback only when no argument names ANY known page: a job called tours-north-… whose --file is another page's is that page's.
  const history = { slug: 'about-history', outputPath: 'about/history.html' };
  const misnamed = { kind: 'delivery-lint', name: 'tours-north-lint2', instArgs: ['--file', 'stardust/migrated/about/history.html'], cwd: root };
  const ctxPages = { ...ctx, pages: [north, tours, bare, history], slugs: [...ctx.slugs, 'about-history'] };
  assert.equal(attribute(misnamed, history, ctxPages), true); assert.equal(attribute(misnamed, north, ctxPages), false, 'named after tours-north, but its argument names about-history');
  assert.equal(attribute(byName, north, ctxPages), true, 'no argument names any known page → the name still decides');
  assert.equal(nameOwner('tours-north-1440-iter2', ctx.slugs), 'tours-north'); assert.equal(nameOwner('tours-1440', ctx.slugs), 'tours'); assert.equal(nameOwner('cd-1', ctx.slugs), null);
});

// ---- the CLI over the fixture ------------------------------------------------------------------
const before = { north: read(side.north), history: read(side.history), home: read(side.home), progress: read(PROGRESS) };
check('--dry-run computes and prints but writes nothing', () => {
  const r = run('--dry-run');
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /^tours-north {2}sibling {2}1440=0\.13%\/Δ2 {2}360=0\.90%\/Δ12 {2}cd=none {2}lint=0P0·0P1·1P2 {2}media=4keep·1optimize·0omit {2}gates=5$/m);
  assert.match(r.out, /3 pages, 3 sidecars would be updated \(dry-run: nothing written\)/);
  assert.equal(read(side.north), before.north); assert.equal(read(side.history), before.history); assert.equal(read(side.home), before.home); assert.equal(read(PROGRESS), before.progress);
});
check('a run: one row per page (walk order), the missing lines, the summary, no notes', () => {
  const r = run(); assert.equal(r.code, 0, r.err);
  const rows = r.out.trim().split('\n');
  assert.match(rows[0], /^home {2}archetype {2}1440=1\.31%\/Δ-3 {2}360=— {2}cd=— {2}lint=1P0·0P1·0P2 {2}media=— {2}gates=1$/);
  assert.match(rows[1], /^about-history {2}sibling {2}1440=— {2}360=— {2}cd=3\(1🔴\) {2}lint=1P0·0P1·0P2 {2}media=2keep·1omit {2}gates=1$/);
  assert.match(rows[2], /^tours-north {2}sibling /);
  assert.match(r.out, /^about-history: missing pixel-gate-1440, pixel-gate-360, delivery-lint, media-reconcile, content-fidelity, content-count$/m);
  assert.match(r.out, /^tours-north: missing variance-probe, pixel-gate-360$/m);
  assert.match(r.out, /^gate-evidence: 3 pages, 3 sidecars updated$/m);
  assert.equal(r.err, '');
});
check('tours-north: the declaration stays first, then the derived gates in order; no pixel-gate-360 — and the set reports it missing', () => {
  const m = json(side.north);
  assert.deepEqual(m.gatesPassed, ['content-fidelity', 'pixel-gate-1440', 'content-count', 'media-reconcile', 'delivery-lint']);
  assert.equal(m.gateEvidence['content-fidelity'], NORTH0.gateEvidence['content-fidelity']);
  assert.deepEqual(json(PROGRESS).migrate.missing['tours-north'], ['variance-probe', 'pixel-gate-360'], 'a FAIL round at 360 leaves the pixel gate missing from the acceptance set');
});
check('tours-north evidence: latest round by endedAt (not mtime), the running round ignored, every job line ends with its log pointer', () => {
  const e = json(side.north).gateEvidence;
  assert.equal(e['pixel-gate-1440'], '0.13% (6960 px, threshold 10%), height delta 2px, round iter2 @1440 (tours-north-1440-iter2.log) [prototype regime]');
  assert.match(e['pixel-gate-360'], /^FAIL: \|height delta\| > 8px tolerance — 0\.90% .*height delta 12px, round iter1 @360 \(tours-north-360-iter1\.log\) \[prototype regime\]$/);
  assert.equal(e['content-count'], 'content-diff: none — content + roles match (cd-tours-north.log)');
  assert.equal(e['media-reconcile'], '4 keep · 1 optimize · 0 omit (media-tours-north.log)');
  assert.equal(e['delivery-lint'], '0 P0 · 0 P1 · 1 P2 (delivery-lint --path /tours/north)');
  assert.doesNotMatch(JSON.stringify(e), /iter3|90\.00/, 'the still-running round left no trace');
  for (const g of ['content-count', 'media-reconcile']) assert.match(e[g], /\([a-z0-9-]+\.log\)$/, g);
  for (const g of ['pixel-gate-1440', 'pixel-gate-360']) assert.match(e[g], /\([a-z0-9-]+\.log\) \[prototype regime\]$/, g);
});
check('about-history: only variance-probe passes; the others are recorded OPEN:/FAIL: with their pointers', () => {
  const m = json(side.history);
  assert.deepEqual(m.gatesPassed, ['variance-probe']);
  assert.equal(m.gateEvidence['variance-probe'], `■ ${LIVE}/about/history.html: 2 delta(s) — variants [about--compact] (about-variance.log)`);
  assert.equal(m.gateEvidence['content-count'], 'OPEN: content-diff: 3 (1 structural 🔴) (cd-about-history.log)');
  assert.equal(m.gateEvidence['media-reconcile'], 'OPEN: 1 omit hold the gate — 2 keep · 1 omit (media-about-history.log)');
  assert.equal(m.gateEvidence['delivery-lint'], 'FAIL: 1 P0 · 0 P1 · 0 P2 (delivery-lint --path /about/history)');
  assert.equal('pixel-gate-1440' in m.gateEvidence, false);
});
check('home (archetype): its own pixel round, lint FAIL at path /, no variance-probe at all; not delivered → media-reconcile reads n/a, never OPEN', () => {
  const m = json(side.home);
  assert.deepEqual(m.gatesPassed, ['pixel-gate-1440']);
  assert.match(m.gateEvidence['pixel-gate-1440'], /height delta -3px, round iter @1440 \(home-1440-iter1\.log\) \[prototype regime\]$/);
  assert.equal(m.gateEvidence['delivery-lint'], 'FAIL: 1 P0 · 0 P1 · 0 P2 (delivery-lint --path /)');
  assert.equal('variance-probe' in m.gateEvidence, false);
  assert.equal(m.gateEvidence['media-reconcile'], 'n/a: no delivered content file yet (content/index.html) — media-reconcile runs in the delivery chain (row C)');
});
check('sidecars: every other key untouched, key order kept, indent + trailing newline preserved, stray JSON ignored', () => {
  const n = json(side.north); const { gatesPassed: g1, gateEvidence: e1, ...restN } = n; const { gatesPassed: g0, gateEvidence: e0, ...rest0 } = NORTH0;
  assert.deepEqual(restN, rest0); assert.deepEqual(Object.keys(n), Object.keys(NORTH0)); assert.ok(g1 && e1 && g0 && e0);
  assert.ok(read(side.north).startsWith('{\n "slug"') && read(side.north).endsWith('}\n'), 'indent 1 + trailing newline kept');
  const h = json(side.history); const { gatesPassed: gh, gateEvidence: eh, ...restH } = h; assert.deepEqual(restH, HISTORY0); assert.ok(gh && eh);
  assert.deepEqual(Object.keys(h), [...Object.keys(HISTORY0), 'gatesPassed', 'gateEvidence']);
  assert.ok(read(side.history).startsWith('{\n  "slug"') && read(side.history).endsWith('}'), 'indent 2, no trailing newline kept');
  assert.equal(read(join(MIG, '_bundle.json')), '{"assets": []}\n');
});
check('progress.json: migrate totals, per-gate counts, missing sets, siblings block; prior keys and indent kept', () => {
  const p = json(PROGRESS);
  assert.deepEqual(p.pages, { tour: { archetype: 'tours', iterations: 2 } }); assert.ok(read(PROGRESS).startsWith('{\n "pages"'), 'indent 1 kept');
  assert.equal(p.migrate.pages, 3); assert.equal(p.migrate.archetypes, 1); assert.equal(p.migrate.siblings, 2); assert.equal(p.migrate.thin, 0);
  assert.ok(Date.now() - Date.parse(p.migrate.at) < 60000, p.migrate.at);
  assert.deepEqual(p.migrate.gates, { 'pixel-gate-1440': 2, 'delivery-lint': 1, 'variance-probe': 1, 'content-fidelity': 1, 'content-count': 1, 'media-reconcile': 1 });
  assert.deepEqual(p.migrate.missing, { 'about-history': ['pixel-gate-1440', 'pixel-gate-360', 'delivery-lint', 'media-reconcile', 'content-fidelity', 'content-count'], 'tours-north': ['variance-probe', 'pixel-gate-360'] });
  const s = p.siblings['tours-north'];
  assert.equal(s.archetype, 'tours'); assert.deepEqual(s.variants, ['tours--wide']); assert.equal(s.pixel['1440'].pct, 0.13); assert.equal(s.pixel['1440'].label, 'iter2');
  assert.deepEqual(s.pixel['360'], { pct: 0.9, px: 4700, heightDelta: 12, overflowX: null, verdict: 'PASS', label: 'iter1', regime: 'prototype' }, 'overflowX null: the round predates the assert');
  assert.equal(s.contentDiff, 'none — content + roles match'); assert.equal(s.deliveryLint, '0 P0 · 0 P1 · 1 P2'); assert.equal(s.media, '4 keep · 1 optimize · 0 omit');
  assert.equal(s.migrated, 'stardust/migrated/tours/north/index.html'); assert.deepEqual(s.gatesPassed, json(side.north).gatesPassed);
  assert.equal(p.siblings['about-history'].archetype, 'about'); assert.equal('home' in p.siblings, false);
});
check('a second run is idempotent: sidecars byte-identical, ledger identical but for migrate.at, 0 sidecars updated', () => {
  const snap = { north: read(side.north), history: read(side.history), home: read(side.home), progress: json(PROGRESS) };
  const r = run(); assert.equal(r.code, 0, r.err); assert.match(r.out, /3 pages, 0 sidecars updated/);
  assert.equal(read(side.north), snap.north); assert.equal(read(side.history), snap.history); assert.equal(read(side.home), snap.home);
  const again = json(PROGRESS); delete again.migrate.at; delete snap.progress.migrate.at; assert.deepEqual(again, snap.progress);
});
check('--check exits 2 and names every sibling short of the acceptance set, pixel gates included; the archetype is never listed', () => {
  const r = run('--check'); assert.equal(r.code, 2);
  assert.match(r.out, /^about-history: missing pixel-gate-1440, pixel-gate-360, delivery-lint, media-reconcile, content-fidelity, content-count$/m); assert.match(r.out, /^tours-north: missing variance-probe, pixel-gate-360$/m);
  assert.doesNotMatch(r.out, /^home: missing/m, 'the archetype (no 360 round, lint FAIL) is not held to the sibling set');
  assert.deepEqual(ACCEPTANCE, ['variance-probe', 'pixel-gate-1440', 'pixel-gate-360', 'delivery-lint', 'media-reconcile', 'content-fidelity', 'content-count']);
  assert.deepEqual(acceptanceFor([1440, 360]), ACCEPTANCE); assert.deepEqual(acceptanceFor([360, 1440]).slice(1, 3), ['pixel-gate-360', 'pixel-gate-1440'], 'pixel gates follow the --widths order');
});
check('--widths 1440 alone drops pixel-gate-360 from the acceptance set: rows, --check lines, the table column', () => {
  assert.deepEqual(acceptanceFor([1440]), ['variance-probe', 'pixel-gate-1440', 'delivery-lint', 'media-reconcile', 'content-fidelity', 'content-count']);
  const r = run('--widths', '1440', '--check', '--dry-run', '--json'); assert.equal(r.code, 2, r.err);
  const rows = JSON.parse(r.out); const missing = (slug) => rows.find((x) => x.slug === slug).missing;
  assert.deepEqual(missing('tours-north'), ['variance-probe']); assert.deepEqual(missing('about-history'), ['pixel-gate-1440', 'delivery-lint', 'media-reconcile', 'content-fidelity', 'content-count']); assert.deepEqual(missing('home'), []);
  const t = run('--widths', '1440', '--check', '--dry-run'); assert.equal(t.code, 2, t.err);
  assert.match(t.out, /^tours-north: missing variance-probe$/m); assert.doesNotMatch(t.out, /pixel-gate-360/); assert.match(t.out, /^tours-north {2}sibling {2}1440=0\.13%\/Δ2 {2}cd=/m, 'no 360 column');
});
check('--slug limits the rows and never rewrites the ledger totals; an unknown slug is a usage error', () => {
  const { at } = json(PROGRESS).migrate;
  const r = run('--slug', 'tours-north'); assert.equal(r.code, 0, r.err);
  assert.equal(r.out.trim().split('\n').filter((l) => /^\S+ {2}(sibling|archetype|thin) /.test(l)).length, 1); assert.match(r.out, /1 page, 0 sidecars updated/);
  const p = json(PROGRESS); assert.equal(p.migrate.at, at); assert.equal(p.migrate.pages, 3); assert.ok(p.siblings['about-history']);
  const bad = run('--slug', 'nope'); assert.equal(bad.code, 1); assert.match(bad.err, /no sidecar with slug nope/); assert.doesNotMatch(bad.err, /\n\s+at /);
});
check('--json prints the rows as a JSON array', () => {
  const r = run('--json'); assert.equal(r.code, 0, r.err);
  const rows = JSON.parse(r.out); assert.equal(rows.length, 3);
  const n = rows.find((x) => x.slug === 'tours-north');
  assert.equal(n.tier, 'sibling'); assert.equal(n.pixel['1440'].pct, 0.13); assert.deepEqual(n.missing, ['variance-probe', 'pixel-gate-360']); assert.equal(n.outputPath, 'tours/north/index.html'); assert.ok(n.gateEvidence['content-count']);
});
check('--help in an empty cwd: exit 0, usage on stdout, nothing written', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'gate-evidence-help-'));
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /usage/i); assert.match(r.stdout, /content-fidelity\s+NEVER added here/); assert.match(r.stdout, /--height-tolerance 8/);
  assert.match(r.stdout, /--content <dir>/); assert.match(r.stdout, /n\/a: no delivered content file yet/); assert.match(r.stdout, /FAIL: horizontal overflow/); assert.match(r.stdout, /\[\/ovf\+<px>\]/);
  assert.deepEqual(readdirSync(cwd), []); rmSync(cwd, { recursive: true, force: true });
});
check('usage errors exit 1 with a message and no stack trace; an absent --migrated dir is not an error', () => {
  for (const args of [['--widths', 'abc'], ['--height-tolerance', '-1'], ['--bogus'], ['--slug']]) { const r = run(...args); assert.equal(r.code, 1, args.join(' ')); assert.match(r.err, /^gate-evidence: /); assert.doesNotMatch(r.err, /\n\s+at /); }
  const r = run('--migrated', 'nowhere'); assert.equal(r.code, 0); assert.match(r.out, /no _meta\.json sidecars under nowhere/);
});
check('without a resolvable --lint the latest delivery-lint job stands in, and one note says how to fix it', () => {
  job('lint-tours-north', 'node', ['stardust/scripts/rollout/delivery-lint.mjs', '--file', 'stardust/migrated/tours/north/index.html', '--path', '/tours/north'], { start: 70, end: 71, log: 'delivery-lint stardust/migrated/tours/north/index.html (type:page)\n  clean\n\n0 P0 · 0 P1 · 0 P2' });
  const r = run('--lint', join(root, 'missing-lint.mjs'), '--slug', 'tours-north'); assert.equal(r.code, 0, r.err);
  assert.match(r.err, /^gate-evidence: delivery-lint: .*missing-lint\.mjs not found — pass --lint/m);
  assert.equal(json(side.north).gateEvidence['delivery-lint'], '0 P0 · 0 P1 · 0 P2 (lint-tours-north.log)');
});


// ---- hardening: regime, deadline, no verdict, stale, not-in-probe, malformed ledger ----------------
check('a published-origin round is the published regime: evidence suffix and the progress.json regime field', () => {
  job('tours-north-360-pub', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PUBLISHED}/tours/north/`, '360', 'pub1', '--marker', 'north'], { start: 80, end: 84, exit: 0, log: pixelLog(0, 2600, 522000, '0.50', 'PASS') });
  const r = run('--slug', 'tours-north'); assert.equal(r.code, 0, r.err);
  const m = json(side.north);
  assert.equal(m.gateEvidence['pixel-gate-360'], '0.50% (2600 px, threshold 10%), height delta 0px, round pub1 @360 (tours-north-360-pub.log) [published regime]');
  assert.ok(m.gatesPassed.includes('pixel-gate-360'), 'the published round passes the gate the prototype round failed');
  assert.equal(m.gateEvidence['pixel-gate-1440'].endsWith('[prototype regime]'), true, 'the 1440 gate still reads prototype');
  const p = json(PROGRESS).siblings['tours-north'].pixel; assert.equal(p['360'].regime, 'published'); assert.equal(p['1440'].regime, 'prototype'); assert.equal(p['360'].label, 'pub1');
});
check('the overflow assert outranks the pixel line: a PASS round whose log carries gate.sh\'s OVERFLOW line is FAIL: horizontal overflow — row /ovf+<px>, ledger overflowX; a later clean-assert round passes with overflowX 0', () => {
  job('tours-north-360-ovf1', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PUBLISHED}/tours/north/`, '360', 'ovf1', '--marker', 'north'], { start: 85, end: 86, exit: 2, log: `${pixelLog(0, 2100, 522000, '0.40', 'PASS')}\ngate.sh: OVERFLOW at 360 — build scrollWidth 373 > viewport 360 (+13px) → FAIL (hard assert: no iteration cap waives horizontal overflow; evidence stardust/replica/gates/tours-north-360/overflow-ovf1.txt)` });
  let r = run('--slug', 'tours-north'); assert.equal(r.code, 0, r.err);
  let m = json(side.north);
  assert.equal(m.gateEvidence['pixel-gate-360'], 'FAIL: horizontal overflow +13px at 360 (scrollWidth 373 > viewport 360) — 0.40% (2100 px, threshold 10%), height delta 0px, round ovf1 @360 (tours-north-360-ovf1.log) [published regime]');
  assert.match(r.err, /tours-north: pixel-gate-360 stays in gatesPassed, but the latest evidence reads "FAIL: horizontal overflow/);
  assert.match(r.out, /^tours-north {2}sibling {2}1440=0\.13%\/Δ2 {2}360=0\.40%\/Δ0\/ovf\+13 {2}cd=/m, r.out);
  let p = json(PROGRESS).siblings['tours-north'].pixel['360']; assert.equal(p.overflowX, 13); assert.equal(p.verdict, 'PASS', 'the pixel verdict is reported as printed; the gate is what the overflow withholds'); assert.equal(p.label, 'ovf1');
  const c = run('--check', '--slug', 'tours-north', '--dry-run'); assert.equal(c.code, 2); assert.match(c.out, /^tours-north: stale pixel-gate-360/m);
  job('tours-north-360-ovf2', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PUBLISHED}/tours/north/`, '360', 'ovf2', '--marker', 'north'], { start: 87, end: 88, exit: 0, log: `${pixelLog(0, 2600, 522000, '0.50', 'PASS')}\ngate.sh: overflow assert at 360 — build scrollWidth 360 = viewport → ok` });
  r = run('--slug', 'tours-north'); assert.equal(r.code, 0, r.err); m = json(side.north);
  assert.equal(m.gateEvidence['pixel-gate-360'], '0.50% (2600 px, threshold 10%), height delta 0px, round ovf2 @360 (tours-north-360-ovf2.log) [published regime]');
  assert.match(r.out, /^tours-north {2}sibling {2}1440=0\.13%\/Δ2 {2}360=0\.50%\/Δ0 {2}cd=/m, 'no /ovf suffix on a clean assert');
  p = json(PROGRESS).siblings['tours-north'].pixel['360']; assert.equal(p.overflowX, 0);
});
check('media-reconcile is required only once the delivered content file exists: absent → `n/a:` (latest run cited as advisory), dropped from the acceptance set and --check; present → OPEN and required again; --content moves the tree', () => {
  const file = join(CONTENT, 'about/history.html'); const keep = read(file);
  let m = json(side.history); assert.equal(m.gateEvidence['media-reconcile'], 'OPEN: 1 omit hold the gate — 2 keep · 1 omit (media-about-history.log)');
  rmSync(file);
  let r = run('--slug', 'about-history'); assert.equal(r.code, 0, r.err); m = json(side.history);
  assert.equal(m.gateEvidence['media-reconcile'], 'n/a: no delivered content file yet (content/about/history.html) — media-reconcile runs in the delivery chain (row C) — latest run 2 keep · 1 omit (media-about-history.log) is advisory until then');
  assert.equal(m.gatesPassed.includes('media-reconcile'), false);
  let j = JSON.parse(run('--slug', 'about-history', '--check', '--dry-run', '--json').out)[0];
  assert.deepEqual(j.missing, ['pixel-gate-1440', 'pixel-gate-360', 'delivery-lint', 'content-fidelity', 'content-count'], 'media-reconcile is not demanded before delivery'); assert.equal(j.delivered, false); assert.deepEqual(j.stale, []);
  assert.match(run('--slug', 'about-history', '--check', '--dry-run').out, /^about-history: missing pixel-gate-1440, pixel-gate-360, delivery-lint, content-fidelity, content-count$/m);
  writeFileSync(file, keep);
  r = run('--slug', 'about-history'); assert.equal(r.code, 0, r.err); m = json(side.history);
  assert.equal(m.gateEvidence['media-reconcile'], 'OPEN: 1 omit hold the gate — 2 keep · 1 omit (media-about-history.log)', 'the file exists again: the gate is required and its OPEN is back');
  j = JSON.parse(run('--slug', 'about-history', '--check', '--dry-run', '--json').out)[0]; assert.ok(j.missing.includes('media-reconcile')); assert.equal(j.delivered, true);
  // --content: a tree where nothing is delivered
  j = JSON.parse(run('--content', 'nowhere', '--slug', 'tours-north', '--dry-run', '--json').out)[0];
  assert.equal(j.delivered, false); assert.equal(j.missing.includes('media-reconcile'), false);
  assert.ok(j.gatesPassed.includes('media-reconcile'), 'a pass earned earlier stays a pass');
  assert.equal(j.gateEvidence['media-reconcile'], '4 keep · 1 optimize · 0 omit (media-tours-north.log)', 'a passing job passes whether or not the file exists');
  const bad = run('--content'); assert.equal(bad.code, 1); assert.match(bad.err, /--content needs a value/);
});
check('the newest round on a deadline (timedOut / exit 124) is OPEN: deadline — an older pass is not resurrected; --full deadlines hit content-count too', () => {
  job('home-360-iter1', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '360', 'iter1'], { start: 85, end: 86, exit: 124, timedOut: true, log: 'stitched … live.png\nrun-bg: home-360-iter1 deadline 900s exceeded' });
  job('tours-north-1440-iter4', GATE, ['tours-north', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`, '1440', 'iter4', '--full'], { start: 87, end: 88, exit: 124, timedOut: true, log: `${pixelLog(1, 100, 5313600, '0.01', 'PASS')}\ncontent-diff: DEADLINE (exit 124) — re-run, not a verdict` });
  job('cd-tours-north-2', 'node', ['stardust/scripts/diff/content-diff.mjs', `${LIVE}/tours/north/`, `${PROTO}/tours-north-proposed.html`], { start: 89, end: 90, exit: 124, log: 'content-diff generic @1280\n(deadline)' });
  const r = run('--slug', 'home', '--slug', 'tours-north'); assert.equal(r.code, 0, r.err);
  const h = json(side.home);
  assert.equal(h.gateEvidence['pixel-gate-360'], 'OPEN: deadline (home-360-iter1.log) — re-run'); assert.equal(h.gatesPassed.includes('pixel-gate-360'), false);
  const n = json(side.north);
  assert.equal(n.gateEvidence['pixel-gate-1440'], 'OPEN: deadline (tours-north-1440-iter4.log) — re-run', 'the iter2 PASS is not resurrected');
  assert.equal(n.gateEvidence['content-count'], 'OPEN: deadline (cd-tours-north-2.log) — re-run', 'exit 124 without the timedOut flag counts as a deadline too');
  assert.ok(n.gatesPassed.includes('pixel-gate-1440') && n.gatesPassed.includes('content-count'), 'gates are never removed');
  assert.match(r.err, /tours-north: pixel-gate-1440 stays in gatesPassed, but the latest evidence reads "OPEN: deadline/);
  assert.match(r.out, /^tours-north {2}sibling {2}1440=— {2}360=0\.50%\/Δ0 /m, 'no pixel fact at 1440 from a deadline');
  const t = run('--slug', 'tours-north', '--json'); assert.equal(JSON.parse(t.out)[0].pixel['1440'], undefined);
});
check('a pixel round whose exit is not 0/2 (bot challenge 3, error 1, identity 4) is OPEN: no verdict, whatever its log says', () => {
  job('home-1440-iter2', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '1440', 'iter2'], { start: 91, end: 92, exit: 3, log: `${pixelLog(0, 10, 5313600, '0.00', 'PASS')}\nstitch-shot: bot challenge on the live side` });
  const r = run('--slug', 'home'); assert.equal(r.code, 0, r.err);
  const h = json(side.home);
  assert.equal(h.gateEvidence['pixel-gate-1440'], 'OPEN: no verdict (exit 3) (home-1440-iter2.log)');
  assert.equal(h.gatesPassed.includes('pixel-gate-1440'), true, 'the earlier pass stays listed (never removed) — and is now stale');
  job('home-1440-iter3', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '1440', 'iter3'], { start: 93, end: 94, exit: 4, log: pixelLog(0, 10, 5313600, '0.00', 'PASS') });
  run('--slug', 'home'); assert.equal(json(side.home).gateEvidence['pixel-gate-1440'], 'OPEN: no verdict (exit 4) (home-1440-iter3.log)');
  job('home-1440-iter4', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '1440', 'iter4'], { start: 95, end: 96, exit: 1, log: 'stitch-shot: ECONNREFUSED' });
  run('--slug', 'home'); assert.equal(json(side.home).gateEvidence['pixel-gate-1440'], 'OPEN: no verdict (exit 1) (home-1440-iter4.log)');
});
check('a round refused at the cap (exit 6) measured nothing: the last measured round stands', () => {
  job('home-1440-iter5', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '1440', 'iter5'], { start: 96.2, end: 96.4, exit: 2, log: pixelLog(0, 900000, 5313600, '16.94', 'FAIL') });
  run('--slug', 'home'); const measured = json(side.home).gateEvidence['pixel-gate-1440'];
  assert.match(measured, /home-1440-iter5\.log/);
  job('home-1440-iter6', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '1440', 'iter6'], { start: 96.6, end: 96.8, exit: 6, log: 'rounds: home-1440 prototype — round "iter6" refused' });
  run('--slug', 'home'); assert.equal(json(side.home).gateEvidence['pixel-gate-1440'], measured);
});
check('--check exits 2 on a stale gate (in gatesPassed, latest evidence FAIL/OPEN) and names it — for an archetype too', () => {
  const r = run('--check', '--slug', 'home', '--dry-run'); assert.equal(r.code, 2, r.err);
  assert.match(r.out, /^home: stale pixel-gate-1440 — in gatesPassed, but the latest evidence reads FAIL\/OPEN/m);
  assert.doesNotMatch(r.out, /^home: missing/m, 'the archetype is still not held to the sibling set');
  const j = run('--check', '--slug', 'home', '--dry-run', '--json'); assert.equal(j.code, 2); assert.deepEqual(JSON.parse(j.out)[0].stale, ['pixel-gate-1440']);
  const n = run('--check', '--slug', 'tours-north', '--dry-run'); assert.equal(n.code, 2); assert.match(n.out, /^tours-north: stale pixel-gate-1440, content-count — /m);
  // a real FAIL while listed: about-history gets a FAIL round at 1440 after a hand-declared pixel-gate-1440
  const hm = json(side.history); hm.gatesPassed.push('pixel-gate-1440'); hm.gateEvidence['pixel-gate-1440'] = 'declared by hand'; writeFileSync(side.history, JSON.stringify(hm, null, 2));
  job('about-history-1440-iter1', GATE, ['about-history', `${LIVE}/about/history.html`, `${PROTO}/about-history-proposed.html`, '1440', 'iter1'], { start: 97, end: 98, exit: 2, log: pixelLog(0, 1000000, 5313600, '18.82', 'FAIL') });
  const f = run('--check', '--slug', 'about-history', '--dry-run'); assert.equal(f.code, 2);
  assert.match(f.out, /^about-history: stale pixel-gate-1440 — /m); assert.match(f.out, /^about-history: missing pixel-gate-360, delivery-lint, media-reconcile, content-fidelity, content-count$/m);
  writeFileSync(side.history, JSON.stringify(HISTORY0, null, 2)); rmSync(join(BG, 'about-history-1440-iter1.json')); rmSync(join(BG, 'about-history-1440-iter1.log'));
});
check('variance-probe: a probe that never printed the page\'s ■ line is OPEN: not in the probe — under a ✗ and under a ✓ summary alike', () => {
  mkdirSync(join(MIG, 'about'), { recursive: true });
  writeFileSync(join(MIG, 'about/press.html'), '<html><body><main><p>Press</p></main></body></html>\n');
  const PRESS0 = { slug: 'about-press', type: 'article', fidelityTier: 'sibling', archetypeSource: 'about', template: 'about', variants: [], migratedAt: '2026-09-04T00:00:00.000Z' };
  const sidePress = join(MIG, 'about/press._meta.json'); writeFileSync(sidePress, `${JSON.stringify(PRESS0, null, 2)}\n`);
  job('about-variance-2', 'node', ['stardust/scripts/replica/sibling-variance.mjs', `${LIVE}/about/`, `${LIVE}/about/press.html`, `${LIVE}/about/team.html`, '--probe', 'hero=.hero'], { start: 100, end: 101, exit: 2, log: `sibling-variance @ 1440px\n\n■ ${LIVE}/about/team.html: 1 delta(s)\n  height  hero: 1 vs 2\n\n✗ 1 of 2 sibling(s) vary from the archetype in: hero — budget variant classes.` });
  let r = run('--slug', 'about-press'); assert.equal(r.code, 0, r.err);
  let m = json(sidePress);
  assert.equal(m.gateEvidence['variance-probe'], `OPEN: not in the probe — ✗ 1 of 2 sibling(s) vary from the archetype in: hero — budget variant classes. (about-variance-2.log)`);
  assert.equal(m.gatesPassed.includes('variance-probe'), false);
  job('about-variance-3', 'node', ['stardust/scripts/replica/sibling-variance.mjs', `${LIVE}/about/`, `${LIVE}/about/press.html`, '--probe', 'hero=.hero'], { start: 102, end: 103, exit: 0, log: `sibling-variance @ 1440px\n\n✓ 1 sibling(s) match the archetype` });
  r = run('--slug', 'about-press'); assert.equal(r.code, 0, r.err); m = json(sidePress);
  assert.equal(m.gateEvidence['variance-probe'], 'OPEN: not in the probe — ✓ 1 sibling(s) match the archetype (about-variance-3.log)', 'a ✓ summary without the page\'s own line never passes');
  assert.equal(m.gatesPassed.includes('variance-probe'), false);
  job('about-variance-4', 'node', ['stardust/scripts/replica/sibling-variance.mjs', `${LIVE}/about/`, `${LIVE}/about/press.html`, '--probe', 'hero=.hero'], { start: 104, end: 105, exit: 0, log: `sibling-variance @ 1440px\n\n■ ${LIVE}/about/press.html: ✓ matches the archetype\n\n✓ 1 sibling(s) match the archetype` });
  r = run('--slug', 'about-press'); assert.equal(r.code, 0, r.err); m = json(sidePress);
  assert.equal(m.gateEvidence['variance-probe'], `■ ${LIVE}/about/press.html: ✓ matches the archetype (about-variance-4.log)`); assert.deepEqual(m.gatesPassed, ['variance-probe']);
  job('about-variance-5', 'node', ['stardust/scripts/replica/sibling-variance.mjs', `${LIVE}/about/`, `${LIVE}/about/press.html`], { start: 106, end: 107, exit: 124, timedOut: true, log: 'sibling-variance @ 1440px' });
  r = run('--slug', 'about-press'); assert.equal(r.code, 0, r.err); assert.equal(json(sidePress).gateEvidence['variance-probe'], 'OPEN: deadline (about-variance-5.log) — re-run');
  job('about-variance-6', 'node', ['stardust/scripts/replica/sibling-variance.mjs', `${LIVE}/about/`, `${LIVE}/about/press.html`], { start: 108, end: 109, exit: 1, log: 'sibling-variance error: boom' });
  r = run('--slug', 'about-press'); assert.equal(r.code, 0, r.err); assert.equal(json(sidePress).gateEvidence['variance-probe'], 'OPEN: no verdict (exit 1) (about-variance-6.log)');
  for (const n of [2, 3, 4, 5, 6]) { rmSync(join(BG, `about-variance-${n}.json`)); rmSync(join(BG, `about-variance-${n}.log`)); }
  rmSync(sidePress); rmSync(join(MIG, 'about/press.html'));
});
// ---- #125: element lines outrank a pixel PASS; the pixel table is the source of record ----------------
check('parseElements reads the --full element lines', () => {
  const t = 'clip-probe: Clipped: 379 (text clipped 95, …)\ncontent-presence: Content: MISSING 0 (headings 0, links 0) / HIDDEN 284 (headings 0, links 284) / control-state 2 [published regime]\n';
  assert.deepEqual(parseElements(t), { clipped: 379, missing: 0, hidden: 284 });
  assert.deepEqual(parseElements('nothing'), { clipped: null, missing: null, hidden: null });
});
check('a --full round whose clip line counts > 0 is FAIL: clipped — over a PASS pixel line', () => {
  job('home-1440-clip', GATE, ['home', `${LIVE}/`, `${PROTO}/home-proposed.html`, '1440', 'clip1', '--full'], { start: 200, end: 202, exit: 2, log: `${pixelLog(0, 69600, 5313600, '1.31', 'PASS')}\nclip-probe: Clipped: 7 (text clipped 0, text hidden 0, controls hidden 7, controls clipped 0)\n` });
  const r = run('--dry-run', '--json', '--slug', 'home');
  const home = JSON.parse(r.out)[0];
  assert.match(home.gateEvidence['pixel-gate-1440'], /^FAIL: clipped 7 on the build \(clip-probe\)/);
  rmSync(join(BG, 'home-1440-clip.json')); rmSync(join(BG, 'home-1440-clip.log'));
});
check('a stale live result stays open even if the gate runs on preview', () => {
  const dir = join(root, 'stardust/replica/gates/all-360');
  const write = (file, day, row) => {
    const _provenance = { writtenAt: '2026-03-0' + day + 'T10:00:00Z' };
    const data = { _provenance, rows: [{ slug: 'home', ...row }] };
    writeFileSync(join(dir, file), JSON.stringify(data));
  };
  mkdirSync(join(dir, 'runs'), { recursive: true });
  try {
    const live = PUBLISHED.replace('.page', '.live');
    write('summary.json', 1, { staleEds: true, pct: null, edsOrigin: live });
    write('runs/preview.json', 2, { pass: true, pct: 1, edsOrigin: PUBLISHED });
    const { published } = loadTables(dirname(dir), [360])[360];
    assert.equal(published.home.staleEds, true);
    write('runs/live.json', 3, { pass: true, pct: 1.5, edsOrigin: live });
    const result = loadTables(dirname(dir), [360])[360];
    assert.equal(result.published.home.pct, 1.5);
  } finally { rmSync(dir, { recursive: true }); }
});

check('a new partial run takes priority over a saved pass on the sidecar', () => {
  const dir = join(root, 'stardust/replica/gates/all-1440');
  mkdirSync(join(dir, 'runs'), { recursive: true });
  const write = (file, day, row) => {
    const _provenance = { writtenAt: '2026-02-0' + day + 'T10:00:00Z' };
    const rows = [{ slug: 'home', ...row }];
    writeFileSync(join(dir, file), JSON.stringify({ _provenance, rows }));
  };
  const evidence = () => JSON.parse(run('--dry-run', '--json', '--slug', 'home').out)[0]
    .gateEvidence['pixel-gate-1440'];
  try {
    const edsOrigin = 'https://main--site--org.aem.live';
    write('summary.json', 1, { pass: true, pct: 2, edsOrigin });
    write('runs/old.json', 2, { staleEds: true, pct: null, error: 'STALE EDS: cards', edsOrigin });
    assert.match(evidence(), /^OPEN: STALE EDS/);
    write('runs/preview.json', 3, { pass: true, pct: 3, edsOrigin: PUBLISHED });
    assert.match(evidence(), /^OPEN: STALE EDS/);
    write('runs/fresh.json', 4, { pass: false, pct: 15, reasons: ['pixel 15%'], edsOrigin });
    assert.match(evidence(), /^FAIL: pixel 15%.*runs\/fresh[.]json/);
  } finally { rmSync(dir, { recursive: true }); }
});

check('an empty published summary never falls back to a passing log', () => {
  const dir = join(root, 'stardust/replica/gates/all-360');
  mkdirSync(dir, { recursive: true });
  try {
    writeFileSync(join(dir, 'summary.json'), JSON.stringify({ rows: [] }));
    const res = run('--dry-run', '--json', '--slug', 'tours-north');
    const [page] = JSON.parse(res.out);
    assert.match(page.gateEvidence['pixel-gate-360'], /^OPEN: no row/);
  } finally { rmSync(dir, { recursive: true }); }
});

check('a stale published row leaves the page open without a pixel verdict', () => {
  const dir = join(root, 'stardust/replica/gates/all-1440');
  mkdirSync(dir, { recursive: true });
  const row = { slug: 'home', staleEds: true, pct: null, error: 'STALE EDS: cards.css' };
  writeFileSync(join(dir, 'summary.json'), JSON.stringify({ rows: [row] }));
  const res = run('--dry-run', '--json', '--slug', 'home');
  assert.equal(res.code, 0, res.err);
  const [home] = JSON.parse(res.out);
  assert.match(home.gateEvidence['pixel-gate-1440'], /^OPEN: STALE EDS: cards[.]css/);
  assert.equal(home.pixel[1440], undefined);
  rmSync(dir, { recursive: true });
});
check('with a pixel table for the width, the row decides and a page without a row is OPEN: no table row', () => {
  const dir = join(root, 'stardust/replica/gates/all-1440'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'summary.json'), JSON.stringify({ rows: [{ slug: 'tours-north', pct: 2.1, heightDelta: 3, clipped: 0, content: { missing: 0, hidden: 0 }, pass: true, reasons: [] }, { slug: 'about-history', pct: 6.7, heightDelta: 69, clipped: 379, content: { missing: 0, hidden: 284 }, pass: false, reasons: ['clipped 379', 'content MISSING 0 / HIDDEN 284'] }] }));
  const rows = JSON.parse(run('--dry-run', '--json').out);
  const by = Object.fromEntries(rows.map((r) => [r.slug, r]));
  assert.ok(by['tours-north'].gatesPassed.includes('pixel-gate-1440'));
  assert.match(by['tours-north'].gateEvidence['pixel-gate-1440'], /2\.1.*clipped 0.*all-1440\/summary\.md\) \[published regime\]/);
  assert.match(by['about-history'].gateEvidence['pixel-gate-1440'], /^FAIL: clipped 379; content MISSING 0 \/ HIDDEN 284 — /);
  assert.match(by.home.gateEvidence['pixel-gate-1440'], /^OPEN: no row in the pixel table \(all-1440\)/);
  assert.ok(by.home.stale.includes('pixel-gate-1440'), 'the declared gate is kept but reported stale');
  assert.ok(loadTables(join(root, 'stardust/replica/gates'), [1440, 360])[360].any === false);
  rmSync(join(root, 'stardust/replica/gates'), { recursive: true, force: true });
});
check('a pixel gate measured against a substituted reference (reference-url.mjs) passes and says so: the table row\'s referenceSubstitution, or gate.sh\'s SUBSTITUTED line in the round\'s log', () => {
  const sub = { url: `${LIVE}/tours/north/?page-mode=static`, inventoryUrl: `${LIVE}/tours/north/`, entry: 'R-02', title: 'static mode', changes: ['query page-mode=static added'] };
  const note = ` [SUBSTITUTED reference: ${sub.url} for ${sub.inventoryUrl} (R-02): a pass against that rendering, not the page visitors see]`;
  const dir = join(root, 'stardust/replica/gates/all-1440'); mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'summary.json'), JSON.stringify({ rows: [{ slug: 'tours-north', pct: 2.1, heightDelta: 3, clipped: 0, content: { missing: 0, hidden: 0 }, pass: true, reasons: [], referenceSubstitution: sub }] }));
  let by = Object.fromEntries(JSON.parse(run('--dry-run', '--json').out).map((r) => [r.slug, r]));
  assert.ok(by['tours-north'].gatesPassed.includes('pixel-gate-1440'));
  assert.ok(by['tours-north'].gateEvidence['pixel-gate-1440'].endsWith(`[published regime]${note}`), by['tours-north'].gateEvidence['pixel-gate-1440']);
  assert.deepEqual(by['tours-north'].pixel['1440'].referenceSubstitution, sub);
  rmSync(join(root, 'stardust/replica/gates'), { recursive: true, force: true });
  const line = `gate.sh: reference: SUBSTITUTED: ${sub.url} stands in for ${sub.inventoryUrl} (query page-mode=static added), accepted by R-02 in the inconsistency register. A pass is a pass against that rendering, not the page visitors see: the run report says so`;
  job('tours-north-360-sub', GATE, ['tours-north', sub.url, `${PROTO}/tours-north-proposed.html`, '360', 'sub1'], { start: 500, end: 501, exit: 0, log: `${line}\n${pixelLog(0, 2600, 522000, '0.50', 'PASS')}` });
  by = Object.fromEntries(JSON.parse(run('--dry-run', '--json').out).map((r) => [r.slug, r]));
  assert.equal(by['tours-north'].gateEvidence['pixel-gate-360'], `0.50% (2600 px, threshold 10%), height delta 0px, round sub1 @360 (tours-north-360-sub.log) [prototype regime]${note}`);
  assert.deepEqual(by['tours-north'].pixel['360'].referenceSubstitution, { url: sub.url, inventoryUrl: sub.inventoryUrl, entry: 'R-02' });
  assert.equal((by['tours-north'].pixel['1440'] || {}).referenceSubstitution, undefined, 'a round without the line has no substitution');
  for (const f of ['tours-north-360-sub.json', 'tours-north-360-sub.log']) rmSync(join(BG, f));
});
check('without any table the log rule stands and --check notes the missing table', () => {
  const r = run('--dry-run', '--check');
  assert.match(r.out + r.err, /no pixel table for 1440 under stardust\/replica\/gates\//);
});

check('a malformed progress.json aborts (exit 1, named) before any sidecar is written; writes go through temp + rename', () => {
  const good = read(PROGRESS); writeFileSync(PROGRESS, '{ "pages": ');
  job('media-home', 'node', ['stardust/scripts/rollout/media-reconcile.mjs', '--file', 'stardust/migrated/index.html'], { start: 110, end: 111, log: 'media-reconcile\n\n3 keep' });
  const before = read(side.home);
  const r = run('--slug', 'home'); assert.equal(r.code, 1); assert.match(r.err, /^gate-evidence: .*progress\.json: /); assert.doesNotMatch(r.err, /\n\s+at /);
  assert.equal(read(side.home), before, 'the sidecar that would have gained media-reconcile is untouched');
  assert.equal(read(PROGRESS), '{ "pages": ', 'the malformed ledger is left for the human');
  writeFileSync(PROGRESS, good);
  const ok = run('--slug', 'home'); assert.equal(ok.code, 0, ok.err); assert.equal(json(side.home).gateEvidence['media-reconcile'], '3 keep (media-home.log)');
  assert.equal(readdirSync(dirname(side.home)).some((f) => f.endsWith('.tmp')), false); assert.equal(readdirSync(dirname(PROGRESS)).some((f) => f.endsWith('.tmp')), false);
});

check('a progress.json that is one archetype\'s residual record (the old documented example written as the whole file) is wrapped under types.<archetype> and the run proceeds', () => {
  const good = read(PROGRESS);
  const record = { pageType: 'landing', archetype: 'home', breakpoints: { 1440: { iterations: 3 } } };
  const bare = `${JSON.stringify(record, null, 2)}\n`;
  const wrapNote = /^gate-evidence: .*progress\.json: one archetype's record at the top level was wrapped under types\.home \(source-fidelity-gate\.md § Residual logging format\)$/m;
  // --dry-run: the wrap happens in memory only — the note is printed, the file is untouched
  writeFileSync(PROGRESS, bare);
  let r = run('--dry-run', '--slug', 'home'); assert.equal(r.code, 0, r.out + r.err); assert.match(r.err, wrapNote); assert.equal(read(PROGRESS), bare, 'dry-run writes nothing');
  // (a) a real unfiltered run: the record survives verbatim under types.home, this script's blocks are appended, the sidecar is written
  const h = json(side.home); delete h.gateEvidence['media-reconcile']; h.gatesPassed = h.gatesPassed.filter((g) => g !== 'media-reconcile'); writeFileSync(side.home, `${JSON.stringify(h, null, 2)}\n`);
  r = run(); assert.equal(r.code, 0, r.out + r.err); assert.match(r.err, wrapNote); assert.doesNotMatch(r.err, /\n\s+at /);
  let after = json(PROGRESS);
  assert.deepEqual(after.types, { home: record }, 'the record is wrapped losslessly under its own slug');
  assert.deepEqual(Object.keys(after), ['types', 'siblings', 'migrate'], 'this script appends siblings and migrate; it never writes _provenance');
  assert.equal(after.migrate.pages, 3); assert.ok('tours-north' in after.siblings);
  assert.equal(json(side.home).gateEvidence['media-reconcile'], '3 keep (media-home.log)', 'the sidecar is written as in a normal run');
  assert.equal(readdirSync(dirname(PROGRESS)).some((f) => f.endsWith('.tmp')), false);
  // (b) a record that names no archetype is refused (exit 1, named, no stack), nothing written
  writeFileSync(PROGRESS, '{ "breakpoints": {} }\n');
  const before = read(side.home);
  r = run('--slug', 'home'); assert.equal(r.code, 1, r.out + r.err);
  assert.match(r.err, /^gate-evidence: .*progress\.json is one archetype's residual record at the top level \(breakpoints\) and names no archetype — move it under types\.<archetype> \(source-fidelity-gate\.md § Residual logging format\)$/m);
  assert.match(r.err, /names no archetype/); assert.match(r.err, /types\.<archetype>/); assert.doesNotMatch(r.err, /\n\s+at /);
  assert.equal(read(PROGRESS), '{ "breakpoints": {} }\n', 'the record is left for the human'); assert.equal(read(side.home), before, 'no sidecar written');
  // (c) `pageType` + `archetype` without `breakpoints` is a record too, and a --slug run wraps it as well
  writeFileSync(PROGRESS, '{ "pageType": "landing", "archetype": "home" }\n');
  r = run('--slug', 'home'); assert.equal(r.code, 0, r.out + r.err); assert.match(r.err, wrapNote);
  after = json(PROGRESS); assert.deepEqual(after.types, { home: { pageType: 'landing', archetype: 'home' } }); assert.deepEqual(Object.keys(after), ['types', 'siblings']);
  // (d) `pageType` alone is not a record: unchanged behaviour, the key stays at the top level
  writeFileSync(PROGRESS, '{ "pageType": "landing" }\n');
  r = run('--slug', 'home'); assert.equal(r.code, 0, r.out + r.err); assert.doesNotMatch(r.err, /wrapped under/);
  after = json(PROGRESS); assert.equal(after.pageType, 'landing'); assert.equal('types' in after, false);
  // (e) a ledger with a `types` map is never second-guessed: a top-level `breakpoints` key beside it is preserved
  const map = { _provenance: { writtenBy: 'x' }, types: { home: { pageType: 'landing', archetype: 'home', breakpoints: { 1440: { iterations: 3 } } } }, breakpoints: { 1440: {} } };
  writeFileSync(PROGRESS, `${JSON.stringify(map, null, 2)}\n`);
  r = run('--slug', 'home'); assert.equal(r.code, 0, r.out + r.err); assert.doesNotMatch(r.err, /wrapped under|names no archetype/);
  after = json(PROGRESS); assert.deepEqual(after.types, map.types); assert.deepEqual(after._provenance, map._provenance); assert.deepEqual(after.breakpoints, map.breakpoints); assert.deepEqual(after.siblings, {});
  assert.deepEqual(Object.keys(after), ['_provenance', 'types', 'breakpoints', 'siblings'], 'the map keys stay first; this script appends its own');
  writeFileSync(PROGRESS, good);
});


// --unit's project (gate-all § REUSE reads it): a state row and a content file per page, one block, the shared code;
// `standing` writes gate-all's recorded pass for a page at a width, keyed on the page's inputs as they are now.
const UNIT_SLUGS = ['a', 'b', 'c', 'd', 'e', 'f', 'p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'];
writeFileSync(join(root, 'stardust/state.json'), JSON.stringify({ pages: UNIT_SLUGS.map((slug) => ({ slug, url: `https://example.test/${slug}`, status: 'deployed', liveUrl: `${PUBLISHED}/${slug}` })) }));
for (const slug of UNIT_SLUGS) writeFileSync(join(CONTENT, `${slug}.html`), `<main><div><h1>${slug}</h1><div class="hero"><div>h</div></div></div></main>\n`);
mkdirSync(join(root, 'blocks/hero'), { recursive: true }); writeFileSync(join(root, 'blocks/hero/hero.css'), '.hero { color: red; }\n');
mkdirSync(join(root, 'styles'), { recursive: true }); writeFileSync(join(root, 'styles/styles.css'), 'body { margin: 0; }\n');
const standing = (t, w, slug, { key = true, at = '2026-01-01T00:00:00.000Z' } = {}) => {
  const d = join(t, `all-${w}`, slug); mkdirSync(d, { recursive: true });
  const inputs = localInputs({ root, contentDir: 'content' })(inputsPage(slug, { state: json(join(root, 'stardust/state.json')) }));
  writeFileSync(join(d, 'pixel.json'), JSON.stringify({ pct: 1, pass: true, capturesDropped: { masks: [], edsUrl: `${PUBLISHED}/${slug}`, ...(key ? { key: { v: PASS_FORMAT, build: `${PUBLISHED}/${slug}`, ...inputEntries(inputs) }, probes: {}, at } : {}) } }));
};

check('a redeploy holds the unit even if the last pass has the same local files', () => {
  const tables = join(root, 'deployed');
  standing(tables, 1440, 'p1');
  const result = { rows: [{ slug: 'p1', pass: true, pct: 2 }] };
  writeFileSync(join(tables, 'all-1440/summary.json'), JSON.stringify(result));
  const ledger = join(CONTENT, '.deploy-ledger.json');
  writeFileSync(ledger, JSON.stringify({ '/p1': { status: 'live', ts: '2026-02-01T00:00:00Z' } }));
  try {
    const res = run('--unit', 'p1', '--tables', tables, '--widths', '1440');
    assert.equal(res.code, 2, res.out);
    assert.match(res.out, /stale.*|NOT gated/);
    assert.match(res.out, /--recapture-eds/);
  } finally { rmSync(ledger); }
});

check('a sidecar cannot close the page on a pass from before another deployment', () => {
  const dir = join(root, 'stardust/replica/gates/all-1440');
  const page = join(MIG, 'p1._meta.json');
  const ledger = join(CONTENT, '.deploy-ledger.json');
  try {
    standing(dirname(dir), 1440, 'p1');
    writeFileSync(page, JSON.stringify({ slug: 'p1', gatesPassed: ['pixel-gate-1440'] }));
    const rows = [{ slug: 'p1', pass: true, pct: 2, edsOrigin: PUBLISHED }];
    writeFileSync(join(dir, 'summary.json'), JSON.stringify({ rows }));
    const proof = { at: '2026-01-01T00:00:00Z', width: 1440, url: PUBLISHED + '/p1' };
    const file = join(dir, 'p1/eds.json');
    const shot = { ...proof, imageHash: '1'.repeat(64), css: {} };
    const report = () => JSON.parse(run('--dry-run', '--json', '--slug', 'p1').out)[0];
    const unit = () => run('--unit', 'p1', '--widths', '1440');
    writeFileSync(file, JSON.stringify(shot));
    assert.match(report().gateEvidence['pixel-gate-1440'], /published regime/);
    assert.equal(unit().code, 0);
    const url = proof.url.replace('.page', '.live');
    for (const changed of [{ url }, { width: 360 }, { imageHash: null }, { css: null }]) {
      writeFileSync(file, JSON.stringify({ ...shot, ...changed }));
      assert.equal(unit().code, 2, 'capture proof no longer matches the row');
    }
    writeFileSync(file, JSON.stringify(shot));
    const record = { status: 'previewed', ts: '2026-02-01T00:00:00Z' };
    writeFileSync(ledger, JSON.stringify({ '/p1': record }));
    const stale = report();
    assert.match(stale.gateEvidence['pixel-gate-1440'], /^OPEN: .*redeploy/);
    assert.equal(stale.pixel[1440], undefined);
  } finally {
    rmSync(dir, { recursive: true });
    rmSync(page, { force: true });
    rmSync(ledger, { force: true });
  }
});

check('a live failure survives preview until a measured live pass or override', () => {
  const dir = join(root, 'target-gates/all-360');
  mkdirSync(join(dir, 'runs'), { recursive: true });
  const write = (day, edsOrigin, row) => {
    const _provenance = { writtenAt: new Date(Date.UTC(2026, 2, day)), breakpoint: 360 };
    const rows = [{ slug: 'a', edsOrigin, ...row }];
    const path = join(dir, day === 1 ? 'summary.json' : 'runs/' + day + '.json');
    writeFileSync(path, JSON.stringify({ _provenance, rows }));
  };
  const cell = () => unitCheck(['a'], { widths: [360], tables: dirname(dir) })
    .pages[0].widths[360];
  const live = PUBLISHED.replace('.page', '.live');
  const fail = { pass: false, passWithOverride: false, pct: 14, reasons: ['live failure'] };
  const pass = { pass: true, pct: 3 };
  write(1, live, { staleEds: true, pct: null });
  write(2, live, fail);
  write(3, PUBLISHED, pass);
  assert.deepEqual([cell().state, cell().pct], ['fail', 14]);
  write(4, PUBLISHED, { ...fail, pct: 18 });
  write(5, PUBLISHED, pass);
  assert.deepEqual([cell().state, cell().pct], ['fail', 14]);
  write(6, live, { ...fail, passWithOverride: true, override: { waives: ['pixel'] } });
  assert.equal(cell().state, 'pass');
});

check('stale results cannot hide inside a later sample', () => {
  const stale = { row: { slug: 'a', staleEds: true, pct: null }, at: 1, file: 'old.json' };
  const rows = new Map([['a', stale]]);
  const samples = [{ from: new Set(['a']), picked: new Set(), at: 2 }];
  const runs = () => ({ rows, samples });
  const u = unitCheck(['a'], { widths: [360], runs });
  assert.deepEqual(u.ungated.map((p) => p.slug), ['a']);
});

check('--unit: every page needs a measured row per width (summary.json or runs/, newest wins); a --sample run\'s left-out pages are pending; an error row or no row is NOT gated (exit 2); no sidecar is touched', () => {
  const t = join(root, 'unit-tables');
  const table = (w, file, at, rows, sample) => { const d = join(t, `all-${w}`, file.includes('/') ? dirname(file) : ''); mkdirSync(d, { recursive: true }); writeFileSync(join(t, `all-${w}`, file), JSON.stringify({ _provenance: { writtenAt: at, ...(sample ? { sample } : {}) }, rows })); };
  const row = (slug, pct, pass = true, extra = {}) => ({ slug, pct, pass, reasons: pass ? [] : ['pixel 30%'], ...extra });
  table(1440, 'summary.json', '2026-01-01T00:00:00Z', [row('a', 3), row('b', 30, false), row('c', null, false, { error: 'missing capture' })]);
  table(1440, 'runs/2026-01-02-b.json', '2026-01-02T00:00:00Z', [row('b', 4), row('c', 2)]);
  table(360, 'summary.json', '2026-01-01T00:00:00Z', [row('a', 5), row('b', 6)]);
  table(1440, 'runs/2026-01-03-sample-d.json', '2026-01-03T00:00:00Z', [row('d', 1)], { n: 1, from: ['d', 'e'], picked: [{ slug: 'd', why: ['template t'] }] });
  table(360, 'runs/2026-01-03-sample-d.json', '2026-01-03T00:00:00Z', [row('d', 2)], { n: 1, from: ['d', 'e'], picked: [{ slug: 'd', why: ['template t'] }] });
  const { rows, samples } = publishedRuns(t, 1440);
  assert.deepEqual([rows.get('b').row.pct, rows.get('c').row.pct, samples.length], [4, 2, 1], 'the newer run outranks the summary');
  const u = unitCheck(['a', 'b', 'c', 'd', 'e', 'f'], { tables: t, widths: [1440, 360] });
  const st = Object.fromEntries(u.pages.map((p) => [p.slug, [p.widths[1440].state, p.widths[360].state]]));
  assert.deepEqual(st, { a: ['pass', 'pass'], b: ['pass', 'pass'], c: ['pass', 'none'], d: ['pass', 'pass'], e: ['sweep', 'sweep'], f: ['none', 'none'] });
  assert.deepEqual(u.ungated.map((g) => `${g.slug}@${g.width}`), ['c@360', 'f@1440', 'f@360']); assert.deepEqual(u.pending, ['e']);
  for (const [w, slugs] of [[1440, ['a', 'b', 'c', 'd']], [360, ['a', 'b', 'd']]]) for (const slug of slugs) standing(t, w, slug);
  const before = read(join(MIG, 'tours/north/_meta.json'));
  const r = run('--unit', 'a,b,c,d,e,f', '--tables', t);
  assert.equal(r.code, 2, r.err);
  assert.match(r.out, /^c: NOT gated at 360 — no row in/m); assert.match(r.out, /6 page\(s\) — 4 with a row or sampled out at every width, 1 pending the all-pages run, 2 NOT gated — the unit is not done/);
  assert.equal(read(join(MIG, 'tours/north/_meta.json')), before, 'no sidecar touched');
  writeFileSync(join(root, 'unit.txt'), 'a\nb\n\nd\ne\n');
  const ok = run('--unit', '@unit.txt', '--tables', t);
  assert.equal(ok.code, 0, ok.out + ok.err); assert.match(ok.out, /4 page\(s\) — 4 with a row/);
  table(360, 'runs/2026-01-04-a.json', '2026-01-04T00:00:00Z', [row('a', null, false, { error: 'pixel error: capture failed' })]);
  const err = run('--unit', 'a', '--tables', t);
  assert.equal(err.code, 2); assert.match(err.out, /a: NOT gated at 360 — row without a measurement \(pixel error: capture failed\)/);
  table(1440, 'runs/2026-01-05-b.json', '2026-01-05T00:00:00Z', [row('b', 31, false)]);
  const fail = run('--unit', 'b', '--tables', t, '--widths', '1440');
  assert.equal(fail.code, 0, 'a measured FAIL does not hold the unit here'); assert.match(fail.out, /1 failing: b — fix within the round cap or record the decision/);
  const j = JSON.parse(run('--unit', 'b,f', '--tables', t, '--json').out);
  assert.deepEqual([j.failing, j.ungated.map((g) => g.slug)], [['b'], ['f', 'f']]);
  // an older sample must not hide a newer error row; a row with a probe error is no measurement (gate-all's isErrorRow)
  table(1440, 'runs/2026-01-06-sample-g.json', '2026-01-06T00:00:00Z', [row('g', 1)], { n: 1, from: ['g', 'h', 'k'], picked: [{ slug: 'g', why: [] }] });
  table(1440, 'runs/2026-01-07-h.json', '2026-01-07T00:00:00Z', [row('h', null, false, { error: 'capture failed' }), row('k', 3, false, { probeErrors: [{ probe: 'content', error: 'timeout' }] })]);
  const late = unitCheck(['h', 'k'], { tables: t, widths: [1440] });
  assert.deepEqual(late.pages.map((p) => p.widths[1440].state), ['error', 'error']);
  assert.match(late.ungated[1].why, /probe-error: content/);
  table(1440, 'runs/2026-01-08-sample-h.json', '2026-01-08T00:00:00Z', [row('g', 1)], { n: 1, from: ['g', 'h'], picked: [{ slug: 'g', why: [] }] });
  assert.equal(unitCheck(['h'], { tables: t, widths: [1440] }).pages[0].widths[1440].state, 'sweep', 'a sample newer than the error row leaves it out again');
  // a sample run that kept a refused page as its error row (gate-all: never a pick, never left out): the row decides
  table(1440, 'runs/2026-01-09-sample-m.json', '2026-01-09T00:00:00Z', [row('m', null, false, { error: 'reference-refused: the page record was captured from another rendering' }), row('n', 2)], { n: 1, from: ['m', 'n', 'o'], picked: [{ slug: 'n', why: [] }] });
  assert.deepEqual(unitCheck(['m', 'n', 'o'], { tables: t, widths: [1440] }).pages.map((p) => p.widths[1440].state), ['error', 'pass', 'sweep']);
  // a row measured against a substituted reference counts, and is named
  const SUB = { url: 'https://example.test/s?page-mode=static', inventoryUrl: 'https://example.test/s', entry: 'R-01' };
  table(1440, 'runs/2026-01-10-s.json', '2026-01-10T00:00:00Z', [row('s', 2, true, { referenceSubstitution: SUB })]);
  const subU = unitCheck(['s'], { tables: t, widths: [1440] });
  assert.deepEqual([subU.pages[0].widths[1440].state, subU.ungated, subU.substituted], ['pass', [], [{ slug: 's', width: 1440, substitution: SUB }]]);
  standing(t, 1440, 's', { key: false }); // no state row: gate-all cannot key it, the row stands
  const subR = run('--unit', 's', '--tables', t, '--widths', '1440');
  assert.equal(subR.code, 0, subR.out + subR.err); assert.match(subR.out, /^s: gated at 1440 against a substituted reference \[SUBSTITUTED reference: https:\/\/example\.test\/s\?page-mode=static for https:\/\/example\.test\/s \(R-01\)/m); assert.match(subR.out, /, 1 against a substituted reference, 0 NOT gated/);
  assert.equal(run('--unit', ',', '--tables', t).code, 1, 'an empty unit is a usage error');
  assert.equal(run('--unit', '@nope.txt').code, 1);
});

check('--unit × gate-all\'s recorded passes (§ REUSE): a pass row stands only while the page\'s recorded pass matches its local build inputs; a reused pass counts, a stale one, a missing record or a keyless one is NOT gated (exit 2, named); an override pass, a FAIL and a page gate-all cannot key are not checked', () => {
  const t = join(root, 'unit-records');
  const put = (file, at, rows) => { mkdirSync(dirname(join(t, 'all-1440', file)), { recursive: true }); writeFileSync(join(t, 'all-1440', file), JSON.stringify({ _provenance: { writtenAt: at }, rows })); };
  const row = (slug, extra = {}) => ({ slug, pct: 2, pass: true, reasons: [], ...extra });
  put('summary.json', '2026-02-01T00:00:00Z', ['p1', 'p2', 'p3', 'p4', 'p5'].map((x) => row(x)).concat([row('p6', { pass: false, passWithOverride: true, reasons: ['pixel 14%'] }), row('p7', { pct: 30, pass: false, reasons: ['pixel 30%'] })]));
  put('runs/2026-02-02-p1.json', '2026-02-02T00:00:00Z', [row('p1')]); // p1's pass reused by a later --skip-existing run: the newer row, the older record
  for (const x of ['p1', 'p4', 'p5']) standing(t, 1440, x);
  standing(t, 1440, 'p3', { key: false }); // a --compare-only pass, or an older version's record
  put('runs/2026-02-02-p8.json', '2026-02-02T00:00:00Z', [row('p8')]); standing(t, 1440, 'p8', { key: false }); // no state row, no content file: gate-all cannot key it
  const unit = (slugs) => run('--unit', slugs, '--tables', t, '--widths', '1440');
  let r = unit('p1,p4,p5,p6,p7,p8');
  assert.equal(r.code, 0, r.out + r.err);
  assert.match(r.out, /^p8 {2}1440=pass 2%$/m, 'a page gate-all cannot key: its keyless pass is all there is, the row stands');
  assert.match(r.out, /^p1 {2}1440=pass 2%$/m); assert.match(r.out, /^p6 {2}1440=pass 2%$/m); assert.match(r.out, /^p7 {2}1440=fail 30%$/m); assert.match(r.out, /1 failing: p7/);
  r = unit('p2,p3');
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /^p2: NOT gated at 1440 — the pass in .*summary\.json no longer holds: no recorded pass in .*all-1440\/p2/m);
  assert.match(r.out, /^p3: NOT gated at 1440 — .*has no key of this version \(an older version's, or a --compare-only pass\)/m);
  writeFileSync(join(CONTENT, 'p4.html'), '<main><h1>p4, edited after its pass</h1></main>\n');
  writeFileSync(join(root, 'blocks/hero/hero.css'), '.hero { color: blue; }\n');
  r = unit('p1,p4,p5');
  assert.equal(r.code, 2, r.out);
  assert.match(r.out, /^p4 {2}1440=stale 2%$/m);
  assert.match(r.out, /^p4: NOT gated at 1440 — .*no longer holds: page content changed, block hero changed since the pass of 2026-01-01T00:00:00\.000Z$/m, 'the edited page names both; a block it no longer uses is a change too');
  assert.match(r.out, /^p5: NOT gated at 1440 — .*no longer holds: block hero changed since the pass/m);
  assert.match(r.out, /^p1: NOT gated at 1440 — .*runs\/2026-02-02-p1\.json no longer holds: block hero changed/m, 'a reused pass row is held to its record like a fresh one');
  assert.match(r.out, /3 NOT gated .*the unit is not done: .*--recapture-eds/);
  assert.doesNotMatch(r.out, /--skip-existing gates again only/);
  const j = JSON.parse(run('--unit', 'p5,p6', '--tables', t, '--widths', '1440', '--json').out);
  assert.deepEqual([j.pages.map((x) => x.widths[1440].state), j.ungated.map((g) => g.slug)], [['stale', 'pass'], ['p5']]);
  standing(t, 1440, 'p5', { at: '2026-02-03T00:00:00.000Z' }); // gated again on the edited block: a new record
  assert.equal(unit('p5,p6,p7').code, 0);
  assert.equal(unitCheck(['p4'], { tables: t, widths: [1440] }).pages[0].widths[1440].state, 'pass', 'unitCheck without `verify` reads the tables alone');
  writeFileSync(join(root, 'blocks/hero/hero.css'), '.hero { color: red; }\n');
  writeFileSync(join(root, 'styles/styles.css'), 'body { margin: 1px; }\n');
  assert.match(unit('p1').out, /p1: NOT gated at 1440 — .*shared code changed/);
  writeFileSync(join(root, 'styles/styles.css'), 'body { margin: 0; }\n');
  assert.equal(unit('p1').code, 0, 'the inputs back as recorded: the pass stands again');
});

check('--unit resolves a page\'s inputs as the gate run did: a freshly migrated page gated with --only --eds-host before any ledger row (path from its migrated file) keeps its pass; an edit still makes it stale', () => {
  const t = join(root, 'unit-named');
  const stateFile = join(root, 'stardust/state.json'); const keep = read(stateFile);
  const fresh = { slug: 'n1', url: 'https://example.test/n1', migratedPath: 'stardust/migrated/n1/index.html' }; // no status, no liveUrl, no ledger row
  writeFileSync(stateFile, JSON.stringify({ pages: [...json(stateFile).pages, fresh] }));
  mkdirSync(join(MIG, 'n1'), { recursive: true }); writeFileSync(join(MIG, 'n1/index.html'), '<main><h1>n1</h1></main>\n');
  writeFileSync(join(CONTENT, 'n1.html'), '<main><div><h1>n1</h1><div class="hero"><div>h</div></div></div></main>\n');
  try {
    // the record as gate-all writes it: the page selectPages hands the run (--only n1 --eds-host), keyed by localInputs
    const [page] = selectPages({ state: json(stateFile), coverage: null, only: ['n1'], edsHost: PUBLISHED }).pages;
    assert.equal(page.deployedPath, '/n1', 'the gate run takes the path from the migrated file');
    const inputs = localInputs({ root, contentDir: 'content' })(page);
    assert.deepEqual(Object.keys(inputs.blocks), ['hero']);
    const d = join(t, 'all-1440', 'n1'); mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'pixel.json'), JSON.stringify({ pct: 1, pass: true, capturesDropped: { masks: [], edsUrl: page.liveUrl, key: { v: PASS_FORMAT, build: page.liveUrl, ...inputEntries(inputs) }, probes: {}, at: '2026-03-01T00:00:00.000Z' } }));
    mkdirSync(join(t, 'all-1440', 'runs'), { recursive: true });
    writeFileSync(join(t, 'all-1440', 'runs', '2026-03-01-n1.json'), JSON.stringify({ _provenance: { writtenAt: '2026-03-01T00:00:00Z' }, rows: [{ slug: 'n1', pct: 1, pass: true, reasons: [] }] }));
    let r = run('--unit', 'n1', '--tables', t, '--widths', '1440');
    assert.equal(r.code, 0, r.out + r.err); assert.match(r.out, /^n1 {2}1440=pass 1%$/m);
    writeFileSync(join(CONTENT, 'n1.html'), '<main><h1>n1, edited</h1></main>\n');
    r = run('--unit', 'n1', '--tables', t, '--widths', '1440');
    assert.equal(r.code, 2, r.out); assert.match(r.out, /^n1: NOT gated at 1440 — .*page content changed, block hero changed since the pass/m);
  } finally { writeFileSync(stateFile, keep); }
});

rmSync(root, { recursive: true, force: true });

console.log(failed ? `\n${failed} of ${checks} checks failing` : `\ngate-evidence: all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
