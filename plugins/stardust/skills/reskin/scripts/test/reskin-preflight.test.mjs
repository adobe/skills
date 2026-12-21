#!/usr/bin/env node
// skills/reskin/scripts/test/reskin-preflight.test.mjs — reskin → migrate readiness. Pure part: a ready
// project passes, each FAIL check trips on its own (flow, archetype per type, canon :root, canon tokens, donor design/,
// canon record drift, direction, dispositions), stale / untyped / awaiting rows only warn. CLI part:
// --help before any I/O, exit 2 on usage errors, exit 0 / 1 on a temp project. Hands-off: an item waiting for the
// owner is a left: row, not a FAIL. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { preflight as runPreflight } from '../reskin-preflight.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'reskin-preflight.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);

const CSS = ':root { --a: red; }\n.site-main .btn { color: var(--a); }\n';
const HEADER = '<header class="site-header"></header>';
const DYN = '| # | feature | disposition | status |\n|---|---|---|---|\n| 1 | search | rebuild | confirmed |\n';
const PASS = { verdict: 'PASS' };
const gated = (extra = {}) => ({ status: 'gated', gates: { 'reskin-dom-equality': PASS, 'reskin-slot-coverage': PASS, 'reskin-donor-probe': PASS, 'mobile-adapt-static': PASS }, eyeball: { verdict: 'pass' }, residuals: [], ...extra });
const MODULES = '| # | Module | EDS block | Disposition | Where seen | Description |\n|---|---|---|---|---|---|\n| M1 | Card row | cards | block | s.png | a |\n| M2 | Breadcrumb | default content | feature: trail from the page path (scripts/) | s.png | a |\n';
const CRUMBS = '// stardust-module: M2 nav.breadcrumbs\nexport function crumbs(main) { main.prepend(document.createElement(\'nav\')); }\n';
const LEDGER = JSON.stringify({ pages: { login: gated() }, handoff: { form: { archetype: 'login', gates: { login: { 'reskin-dom-equality': 'PASS' } } } } });
function project(over = {}) {
  const files = {
    'stardust/state.json': JSON.stringify({ flow: 'reskin', pages: [{ slug: 'login', type: 'form', status: 'approved' }, { slug: 'registration', type: 'form', status: 'extracted' }] }),
    'stardust/canon/canon.css': CSS,
    'stardust/canon/header.html': HEADER,
    'design/DESIGN.md': '---\nname: Donor\n---\n',
    'stardust/migration.json': JSON.stringify({ canon: { generatedBy: 'stardust:reskin/canon-from-reskin', files: { css: { path: 'stardust/canon/canon.css', sha: sha(CSS) }, header: { path: 'stardust/canon/header.html', sha: sha(HEADER) } } } }),
    'stardust/direction.md': '# Direction\n\n## Active\n\nDonor reskin.\n',
    'stardust/dynamic-features.md': DYN,
    'stardust/reskin/ledger.json': LEDGER,
    'stardust/reskin/donor-modules.md': MODULES,
    'blocks/cards/cards.js': 'export default function decorate() {}',
    'scripts/crumbs.js': CRUMBS,
    ...over,
  };
  return (rel) => (files[rel] ?? null);
}
const FILES = ['blocks/cards/cards.js', 'scripts/crumbs.js'];
// The fixture project's scripts/ blocks/ paths (main lists them from disk).
const preflight = (read, o = {}) => runPreflight(read, { files: FILES, ...o });
const levels = (res, check) => res.filter((r) => r.check === check).map((r) => r.level);
const fails = (res) => res.filter((r) => r.level === 'fail').map((r) => r.check);

check('a ready project has no failing check', () => assert.deepEqual(fails(preflight(project())), []));
check('vocabulary: every donor module built before scaling; a feature with only a why, an unbuilt block or no donor-modules.md fails', () => {
  assert.deepEqual(levels(preflight(project()), 'vocabulary'), ['ok']);
  const noCode = preflight(project(), { files: ['blocks/cards/cards.js'] }).find((r) => r.check === 'vocabulary');
  assert.equal(noCode.level, 'fail'); assert.match(noCode.detail, /M2 Breadcrumb .*no code carries "stardust-module: M2"/);
  assert.match(preflight(project({ 'blocks/cards/cards.js': null })).find((r) => r.check === 'vocabulary').detail, /M1 Card row .*blocks\/cards\/cards\.js does not exist/);
  assert.match(preflight(project({ 'stardust/reskin/donor-modules.md': null })).find((r) => r.check === 'vocabulary').detail, /donor-modules\.md is missing/);
});
check('flow other than reskin fails', () => {
  const st = JSON.stringify({ flow: 'redesign', pages: [{ slug: 'login', type: 'form', status: 'approved' }] });
  assert.deepEqual(fails(preflight(project({ 'stardust/state.json': st }))), ['flow']);
});
check('a type without an approved or migrated page fails and names its pages', () => {
  const st = JSON.stringify({ flow: 'reskin', pages: [{ slug: 'login', type: 'form', status: 'migrated' }, { slug: 'home', type: 'landing', status: 'prototyped' }] });
  const r = preflight(project({ 'stardust/state.json': st })).find((x) => x.check === 'archetypes');
  assert.equal(r.level, 'fail'); assert.match(r.detail, /landing \(home\)/); assert.doesNotMatch(r.detail, /form/);
});
check('missing state stops early with one failure', () => {
  const res = preflight(project({ 'stardust/state.json': null }));
  assert.deepEqual(res.map((r) => r.check), ['state']);
});
check('canon.css not opening with :root fails (comments ignored)', () => {
  const css = '/* x */ .a { color: red; }\n:root { --a: red; }';
  assert.deepEqual(levels(preflight(project({ 'stardust/canon/canon.css': css })), 'canon'), ['fail']);
  assert.deepEqual(levels(preflight(project({ 'stardust/canon/canon.css': `/* stamp */\n${CSS}` })), 'canon'), ['ok']);
});
check('canon-tokens: a var read without a fallback and defined nowhere fails and is named; fallback-only ones warn; markup and renderer vars count as defined', () => {
  const css = `:root {
  --a: red;
}
.site-main .btn { color: var(--a); background: var(--palette-accent); border-color: var(--palette-accent, #000); }
.site-main .card { padding: var(--card-pad, 8px); font: var(--type-body-font-size) var(--gap); --gap: 4px; }
.site-main .inset > .container { padding: 0 var(--band-inset); }
.site-main .hero { margin: var(--hero-m); }`;
  const mod = '<section class="hero" style="color: red; --hero-m: 2px" data-module="M1"></section>';
  const d = JSON.parse(project()('stardust/migration.json'));
  d.modules = [{ id: 'M1', canonicalRendering: { path: 'stardust/canon/modules/M1.html', sha: 'x' } }];
  const res = preflight(project({ 'stardust/canon/canon.css': css, 'stardust/migration.json': JSON.stringify(d), 'stardust/canon/modules/M1.html': mod }));
  assert.deepEqual(levels(res, 'canon-tokens'), ['fail', 'warn']);
  const [f, w] = res.filter((r) => r.check === 'canon-tokens');
  assert.match(f.detail, /2 custom properties defined nowhere, without a fallback: --palette-accent, --type-body-font-size/);
  assert.match(w.detail, /1 custom property defined nowhere, only with a fallback.*: --card-pad$/);
  assert.deepEqual(levels(preflight(project()), 'canon-tokens'), ['ok']);
});
check('canon-tokens: a canon.css from two merged :root blocks (stream-render shape) passes', () => {
  const css = ':root {\n  --max-width: 1140px;\n  --palette-accent: #c00;\n}\n.container { max-width: var(--max-width); }\n.link { color: var(--palette-accent); }\n';
  assert.deepEqual(levels(preflight(project({ 'stardust/canon/canon.css': css })), 'canon-tokens'), ['ok']);
});
check('a design/ or canon the bridge did not write fails', () => {
  const d = JSON.parse(project()('stardust/migration.json')); d.canon.generatedBy = 'stardust:prototype';
  assert.ok(fails(preflight(project({ 'stardust/migration.json': JSON.stringify(d) }))).includes('design'));
  assert.ok(fails(preflight(project({ 'design/DESIGN.md': null }))).includes('design'));
});
check('a canon file edited after the bridge fails canon-record', () => {
  assert.deepEqual(levels(preflight(project({ 'stardust/canon/header.html': '<header>edited</header>' })), 'canon-record'), ['fail']);
});
check('direction without an Active heading fails', () => assert.ok(fails(preflight(project({ 'stardust/direction.md': '# Direction\n' }))).includes('direction')));
check('a feature row without a disposition fails; awaiting rows only warn', () => {
  const dyn = `${DYN}| 2 | map | – | awaiting owner |\n`;
  const res = preflight(project({ 'stardust/dynamic-features.md': dyn }));
  assert.deepEqual(levels(res, 'dynamics'), ['fail']); assert.deepEqual(levels(res, 'dynamics-owner'), ['warn']);
});
check('stale and untyped pages warn but do not fail', () => {
  const st = JSON.stringify({ flow: 'reskin', pages: [{ slug: 'login', type: 'form', status: 'migrated', stale: true, staleReason: 'canon changed; affected: css' }, { slug: 'misc', status: 'extracted' }] });
  const res = preflight(project({ 'stardust/state.json': st }));
  assert.deepEqual(fails(res), []); assert.deepEqual(levels(res, 'stale'), ['warn']); assert.deepEqual(levels(res, 'untyped'), ['warn']);
  assert.match(res.find((r) => r.check === 'stale').detail, /login: canon changed/);
});
check('a mapped module with no canon skeleton fails canon-modules; untyped pages are ignored', () => {
  const d = JSON.parse(project()('stardust/migration.json'));
  d.modules = [{ id: 'M1', canonicalRendering: { path: 'stardust/canon/modules/M1.html', sha: 'x' } }, { id: 'M2', canonicalRendering: null }];
  const mapping = JSON.stringify({ pages: { login: { slots: { s01: { module: 'M1' }, s02: { module: 'M2' } } }, misc: { slots: { s01: { module: 'M7' } } } } });
  const base = { 'stardust/migration.json': JSON.stringify(d), 'stardust/reskin/mapping.json': mapping, 'stardust/canon/modules/M1.html': '<section data-module="M1"></section>' };
  const r = preflight(project(base)).find((x) => x.check === 'canon-modules');
  assert.equal(r.level, 'fail'); assert.match(r.detail, /M2 \(login\)/); assert.doesNotMatch(r.detail, /M1|M7/);
  const okMap = JSON.stringify({ pages: { login: { slots: { s01: { module: 'M1' } } } } });
  assert.deepEqual(levels(preflight(project({ ...base, 'stardust/reskin/mapping.json': okMap })), 'canon-modules'), ['ok']);
  assert.deepEqual(levels(preflight(project({ ...base, 'stardust/reskin/mapping.json': okMap, 'stardust/canon/modules/M1.html': null })), 'canon-modules'), ['fail']);
});
check('the reskin predicate: missing ledger, failing gate, open residual, no eyeball, prototype drift each fail archetype-gates', () => {
  const ag = (ledger, extra = {}) => preflight(project({ 'stardust/reskin/ledger.json': ledger, ...extra })).find((x) => x.check === 'archetype-gates');
  assert.match(ag(null).detail, /ledger\.json is missing/);
  const L = (page) => JSON.stringify({ pages: { login: page }, handoff: { form: { archetype: 'login', gates: {} } } });
  const failing = gated({ status: 'failing', gates: { 'reskin-slot-coverage': { verdict: 'FAIL' } } });
  assert.match(ag(L(failing)).detail, /reskin-slot-coverage FAIL/);
  assert.equal(ag(L({ ...failing, residuals: [{ gate: 'reskin-slot-coverage', verdict: 'accepted' }], status: 'gated' })).level, 'ok');
  assert.match(ag(L(gated({ residuals: [{ gate: 'x', verdict: 'needs-owner' }] }))).detail, /x needs-owner/);
  const stale = [{ gate: 'reskin-donor-probe', verdict: 'needs-owner' }, { gate: 'reskin-slot-coverage', verdict: 'blocked' }];
  assert.equal(ag(L(gated({ residuals: stale }))).level, 'ok', 'retired: every gate it covers passes now');
  const still = gated({ status: 'failing', gates: { ...gated().gates, 'reskin-donor-probe': { verdict: 'FAIL' } }, residuals: stale });
  assert.match(ag(L(still)).detail, /reskin-donor-probe needs-owner/, 'open while its gate still fails');
  assert.doesNotMatch(ag(L(still)).detail, /reskin-slot-coverage blocked/);
  const sanity = [{ gate: 'sanity.page', verdict: 'needs-owner' }];
  assert.equal(ag(L(gated({ residuals: sanity, migratedGates: { 'sanity.page': { verdict: 'PASS' } } }))).level, 'ok', 'retired by the migrated sibling gate');
  assert.match(ag(L(gated({ residuals: sanity, migratedGates: { 'sanity.page': { verdict: 'FAIL' } } }))).detail, /sanity\.page needs-owner/);
  const protoFail = gated({ status: 'failing', gates: { ...gated().gates, 'reskin-donor-probe': { verdict: 'FAIL' } }, residuals: stale.slice(0, 1), migratedGates: { 'reskin-donor-probe': { verdict: 'PASS' } } });
  assert.match(ag(L(protoFail)).detail, /reskin-donor-probe FAIL/, 'a migrated PASS never hides a failing prototype gate');
  assert.match(ag(L(gated({ eyeball: undefined }))).detail, /no eyeball/);
  assert.match(ag(L(gated({ eyeball: { verdict: 'fail' } }))).detail, /eyeball fail/);
  const st = JSON.stringify({ flow: 'reskin', pages: [{ slug: 'login', type: 'form', status: 'approved', prototypePath: 'stardust/prototypes/login-proposed.html' }] });
  const proto = '<html>v1</html>';
  assert.equal(ag(L(gated({ prototypeSha: sha(proto) })), { 'stardust/state.json': st, 'stardust/prototypes/login-proposed.html': proto }).level, 'ok');
  assert.match(ag(L(gated({ prototypeSha: sha(proto) })), { 'stardust/state.json': st, 'stardust/prototypes/login-proposed.html': '<html>v2</html>' }).detail, /prototype changed/);
});
check('the reskin predicate: deployed evidence whose codeStamp no longer matches the EDS code fails archetype-gates', () => {
  const dep = { regime: 'preview', content: 'PASS', tokens: 'PASS', parity: 'PASS', sanity: 'PASS', inherited: 'PASS', codeStamp: 'aaaa000011112222' };
  const files = project({ 'stardust/reskin/ledger.json': JSON.stringify({ pages: { login: gated({ gates: { ...gated().gates, deployed: dep } }) }, handoff: { form: { archetype: 'login', gates: {} } } }) });
  const ag = (stamp) => preflight(files, { stamp }).find((x) => x.check === 'archetype-gates');
  assert.equal(ag(() => 'aaaa000011112222').level, 'ok');
  assert.match(ag(() => 'bbbb000011112222').detail, /deployed evidence is stale .*stamp aaaa000011112222, now bbbb000011112222.*deployed-gate all --page login/);
  assert.equal(ag(null).level, 'ok');
});
check('the reskin predicate reads M2 fragments: figma B0/B1/B3, deployed A1–A5 + figma re-run, D7 sanity', () => {
  const ag = (page) => preflight(project({ 'stardust/reskin/ledger.json': JSON.stringify({ pages: { login: page }, handoff: { form: { archetype: 'login', gates: {} } } }) })).find((x) => x.check === 'archetype-gates');
  const fig = { regime: 'local', join: 'PASS', geometry: 'PASS 12/12', ramp: 'PASS', pixel: 'ADVISORY 4.1%', register: { a: 1 } };
  const dep = { regime: 'preview', content: 'PASS', tokens: 'PASS', parity: 'ADVISORY 2%', sanity: 'PASS', inherited: 'n/a: no contract', figma: { ...fig, regime: 'preview' } };
  assert.equal(ag(gated({ gates: { figma: fig, deployed: dep } })).level, 'ok');
  assert.match(ag(gated({ gates: { figma: { ...fig, geometry: 'FAIL 3/12' } } })).detail, /figma\.geometry FAIL/);
  assert.match(ag(gated({ gates: { figma: { missing: 'figma-gate all not run' } } })).detail, /figma\.join NOT-RUN/);
  assert.match(ag(gated({ gates: { figma: { ...fig, ramp: 'FAIL 1/4' } }, residuals: [{ gate: 'figma.ramp', verdict: 'accepted', by: 'user' }] })).detail, /figma\.ramp FAIL/);
  assert.match(ag(gated({ gates: { figma: { ...fig, ramp: 'FAIL 1/4' } }, residuals: [{ gate: 'figma.ramp', verdict: 'accepted', by: 'hands-off' }] })).detail, /figma\.ramp FAIL/);
  assert.match(ag(gated({ gates: { figma: { ...fig, ramp: 'FAIL 1/4' } }, residuals: [{ gate: 'figma.ramp', verdict: 'accepted' }] })).detail, /figma\.ramp FAIL/);
  assert.match(ag(gated({ gates: { figma: { ...fig, ramp: 'FAIL 1/4' } }, residuals: [{ gate: 'figma.ramp', verdict: 'fallback', by: 'hands-off', note: 'source --brand-red' }] })).detail, /figma\.ramp FAIL/);
  assert.match(ag(gated({ gates: { figma: { ...fig, join: 'FAIL 1/5' } }, residuals: [{ gate: 'figma.join', verdict: 'fallback' }] })).detail, /figma\.join FAIL.*figma\.join fallback/);
  assert.match(ag(gated({ gates: { deployed: { ...dep, figma: { ...fig, join: 'FAIL 1/5' } } } })).detail, /deployed\.figma\.join FAIL/);
  assert.match(ag(gated({ gates: { deployed: { ...dep, figma: { ...fig, join: 'FAIL 1/5' } } }, residuals: [{ gate: 'figma.join', verdict: 'accepted', by: 'user' }] })).detail, /deployed\.figma\.join FAIL/);
  assert.match(ag(gated({ gates: { deployed: { ...dep, sanity: 'FAIL 1/9' } }, residuals: [{ gate: 'deployed.sanity', verdict: 'accepted' }] })).detail, /deployed\.sanity FAIL/);
});
check('approval: an agent approval fails unless the run is hands-off and says so', () => {
  const st = (by, handsOff) => JSON.stringify({ flow: 'reskin', handsOff, pages: [{ slug: 'login', type: 'form', status: 'approved', history: [{ status: 'approved', approvedBy: by }] }] });
  const lv = (by, h) => levels(preflight(project({ 'stardust/state.json': st(by, h) })), 'approval');
  assert.deepEqual(lv('autopilot'), ['fail']); assert.deepEqual(lv('hands-off'), ['fail']); assert.deepEqual(lv('autopilot', true), ['fail']);
  assert.deepEqual(lv('hands-off', true), ['ok']); assert.deepEqual(lv('user'), ['ok']); assert.deepEqual(lv(undefined), ['ok']);
});
check('a migrated page without a passing sibling gate warns', () => {
  const st = JSON.stringify({ flow: 'reskin', pages: [{ slug: 'login', type: 'form', status: 'migrated' }, { slug: 'registration', type: 'form', status: 'migrated' }] });
  const led = JSON.parse(LEDGER); led.pages.login.migratedStatus = 'gated';
  const r = preflight(project({ 'stardust/state.json': st, 'stardust/reskin/ledger.json': JSON.stringify(led) })).find((x) => x.check === 'sibling-gates');
  assert.equal(r.level, 'warn'); assert.match(r.detail, /registration/); assert.doesNotMatch(r.detail, /login/);
});
check('publish: a migrated page that is not publishable (no gate, failing, archetype not gated) fails sibling-gates; a held one warns', () => {
  const pages = ['login', 'a', 'b', 'c'].map((slug) => ({ slug, type: 'form', status: 'migrated' }));
  const sg = (mig, archStatus = 'gated') => {
    const L = JSON.parse(LEDGER); L.pages.login.status = archStatus; L.pages.login.migratedStatus = 'gated';
    for (const [s, v] of Object.entries(mig)) L.pages[s] = { migratedStatus: v, ...(v === 'held' ? { migratedHeld: { reason: '5 fix rounds' } } : {}) };
    return preflight(project({ 'stardust/state.json': JSON.stringify({ flow: 'reskin', pages }), 'stardust/reskin/ledger.json': JSON.stringify(L) }), { publish: true }).filter((x) => x.check === 'sibling-gates');
  };
  let r = sg({ a: 'gated', b: 'failing' });
  const f = r.find((x) => x.level === 'fail');
  assert.ok(f, 'fails'); assert.match(f.detail, /b: sibling gate failing/); assert.match(f.detail, /c: no sibling gate/); assert.doesNotMatch(f.detail, /\ba:|login:/);
  r = sg({ a: 'gated', b: 'held', c: 'gated' });
  assert.deepEqual(r.map((x) => x.level), ['warn']); assert.match(r[0].detail, /b: held: 5 fix rounds/);
  r = sg({ a: 'gated', b: 'gated', c: 'gated' }, 'failing');
  assert.match(r.find((x) => x.level === 'fail').detail, /a: archetype login of type form is failing/);
  assert.deepEqual(sg({ a: 'gated', b: 'gated', c: 'gated' }).map((x) => x.level), ['ok']);
});
check('publish under a Figma donor: a gated sibling with no preview evidence of its own yet passes (reskin-publish measures it on upload)', () => {
  const figma = { regime: 'local', figmaVersion: 'pinned', coverageExcused: 0, join: 'PASS', geometry: 'PASS 2/2', ramp: 'PASS 12/12' };
  const deployed = { regime: 'preview', codeStamp: 'c1', content: 'PASS', tokens: 'PASS', sanity: 'PASS', parity: 'PASS', inherited: 'PASS', figma: { ...figma, regime: 'preview' } };
  const L = { pages: { login: gated({ gates: { ...gated().gates, figma, deployed }, migratedStatus: 'gated' }), a: { migratedStatus: 'gated' } }, handoff: { form: { archetype: 'login', gates: {} } } };
  const st = { flow: 'reskin', designSource: { url: 'figma:redacted' }, pages: [{ slug: 'login', type: 'form', status: 'migrated' }, { slug: 'a', type: 'form', status: 'migrated' }] };
  const r = preflight(project({ 'stardust/state.json': JSON.stringify(st), 'stardust/reskin/ledger.json': JSON.stringify(L) }), { publish: true, stamp: () => 'c1' }).filter((x) => x.check === 'sibling-gates');
  assert.deepEqual(r.map((x) => x.level), ['ok'], JSON.stringify(r));
  L.pages.a.migratedStatus = 'failing';
  const f = preflight(project({ 'stardust/state.json': JSON.stringify(st), 'stardust/reskin/ledger.json': JSON.stringify(L) }), { publish: true, stamp: () => 'c1' }).find((x) => x.check === 'sibling-gates');
  assert.equal(f.level, 'fail'); assert.match(f.detail, /a: sibling gate failing/, 'the own gate still decides');
});
check('hands-off: a gate failing only behind an owner residual is left, not a FAIL; the agent\'s own failures and interactive runs still fail', () => {
  const owner = [{ gate: 'reskin-donor-probe', verdict: 'needs-owner', cause: 'off by 3px' }];
  const waiting = gated({ status: 'failing', gates: { ...gated().gates, 'reskin-donor-probe': { verdict: 'FAIL' } }, residuals: owner, migratedStatus: 'gated' });
  const pages = ['login', 'a', 'b'].map((slug) => ({ slug, type: 'form', status: 'migrated' }));
  const run = (login, { handsOff = true, publish = false, extra = {} } = {}) => {
    const L = { pages: { login, a: { migratedStatus: 'gated' }, b: { migratedStatus: 'failing' }, ...extra }, handoff: { form: { archetype: 'login', gates: {} } } };
    return preflight(project({ 'stardust/state.json': JSON.stringify({ flow: 'reskin', handsOff, pages }), 'stardust/reskin/ledger.json': JSON.stringify(L) }), { publish });
  };
  const r = run(waiting);
  assert.deepEqual(levels(r, 'archetype-gates'), ['left']);
  assert.equal(r.find((x) => x.level === 'left').detail, 'login reskin-donor-probe — needs-owner: off by 3px');
  assert.match(run(waiting, { handsOff: false }).find((x) => x.check === 'archetype-gates' && x.level === 'fail').detail, /reskin-donor-probe FAIL.*reskin-donor-probe needs-owner/, 'interactive: unchanged');
  const real = { ...waiting, gates: { ...waiting.gates, 'reskin-slot-coverage': { verdict: 'FAIL' } } };
  const f = run(real).find((x) => x.check === 'archetype-gates' && x.level === 'fail');
  assert.match(f.detail, /reskin-slot-coverage FAIL/); assert.doesNotMatch(f.detail, /donor-probe/, 'a FAIL with no owner residual is the agent\'s');
  assert.match(run({ ...waiting, eyeball: undefined }).find((x) => x.level === 'fail' && x.check === 'archetype-gates').detail, /no eyeball/);
  const pub = run(waiting, { publish: true }).filter((x) => x.check === 'sibling-gates');
  assert.deepEqual(pub.map((x) => x.level), ['fail', 'left', 'left']);
  assert.match(pub[0].detail, /1 migrated page\(s\) not publishable: b: sibling gate failing/);
  assert.deepEqual(pub.slice(1).map((x) => x.detail), ['login unpublished — waits for the owner: reskin-donor-probe FAIL', 'a unpublished — archetype login of type form waits for the owner: reskin-donor-probe FAIL']);
  assert.match(run(waiting, { publish: true, handsOff: false }).find((x) => x.check === 'sibling-gates').detail, /3 migrated page\(s\) not publishable/, 'interactive: unchanged');
  const noArch = preflight(project({
    'stardust/state.json': JSON.stringify({ flow: 'reskin', handsOff: true, pages: [{ slug: 'login', type: 'form', status: 'directed' }, ...pages.slice(1, 2).map((p) => ({ ...p, type: 'doc', status: 'approved' }))] }),
    'stardust/reskin/ledger.json': JSON.stringify({ pages: { login: { ...waiting, status: 'failing' }, a: gated() }, handoff: { doc: { archetype: 'a', gates: {} } } }),
  }));
  assert.deepEqual(levels(noArch, 'archetypes'), ['ok', 'left'], 'a type whose approval the agent was refused waits for the owner');
  assert.equal(noArch.find((x) => x.check === 'archetypes' && x.level === 'left').detail, 'login approval — waits for the owner: reskin-donor-probe FAIL');
  assert.deepEqual(levels(noArch, 'archetype-gates'), ['ok'], 'the other types are still checked');
});
check('publish: deployed-coverage fails below max(2, 10%); a sibling\'s preview evidence in migratedGates counts (either mode)', () => {
  const pages = [{ slug: 'login', type: 'form', status: 'approved' }, ...Array.from({ length: 5 }, (_, i) => ({ slug: `f${i}`, type: 'form', status: 'migrated' }))];
  const L = JSON.parse(LEDGER);
  for (let i = 0; i < 5; i++) L.pages[`f${i}`] = { migratedStatus: 'gated' };
  L.pages.f0.migratedGates = { deployed: { regime: 'preview', content: 'PASS' } };
  const dc = (led, publish) => preflight(project({ 'stardust/state.json': JSON.stringify({ flow: 'reskin', pages }), 'stardust/reskin/ledger.json': JSON.stringify(led) }), { publish }).filter((x) => x.check === 'deployed-coverage');
  assert.deepEqual(dc(L, true).map((x) => x.level), ['fail']); assert.match(dc(L, true)[0].detail, /1 of 5 .* want 2/);
  assert.deepEqual(dc(L, false).map((x) => x.level), ['warn']);
  L.pages.f1.migratedGates = { deployed: { regime: 'preview', content: 'PASS' } };
  assert.deepEqual(dc(L, true), []);
});

const run = (args, cwd) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
check('deployed-coverage: warns when a type\'s migrated pages lack preview-deployed evidence (max(2, 10%), all below 2); never fails', () => {
  const run = (n, deployed, other = {}) => {
    const pages = [{ slug: 'login', type: 'form', status: 'approved' }, ...Array.from({ length: n }, (_, i) => ({ slug: `f${i}`, type: 'form', status: 'migrated' }))];
    const L = JSON.parse(LEDGER);
    for (let i = 0; i < deployed; i++) L.pages[`f${i}`] = { gates: { deployed: { regime: 'preview', content: 'PASS' } } };
    Object.assign(L.pages, other);
    const res = preflight(project({ 'stardust/state.json': JSON.stringify({ flow: 'reskin', pages }), 'stardust/reskin/ledger.json': JSON.stringify(L) }));
    assert.ok(!fails(res).includes('deployed-coverage'));
    return res.filter((r) => r.check === 'deployed-coverage');
  };
  let w = run(20, 1);
  assert.equal(w.length, 1); assert.equal(w[0].level, 'warn');
  assert.match(w[0].detail, /^form: 1 of 20 migrated page\(s\) have preview-deployed evidence, want 2 — run the deployed leg .*deployed-gate\.mjs all --page <slug>.* on 1 more, e\.g\. f1$/);
  assert.deepEqual(run(20, 2), []);
  assert.match(run(25, 2)[0].detail, /2 of 25 .* want 3/);
  assert.deepEqual(run(25, 3), []);
  assert.match(run(1, 0)[0].detail, /0 of 1 .* want 1/);
  assert.deepEqual(run(1, 1), []);
  assert.match(run(3, 0, { f0: { gates: { deployed: { regime: 'local' } } } })[0].detail, /0 of 3 .* want 2/, 'only regime preview counts');
  assert.deepEqual(run(0, 0), [], 'no migrated pages: nothing to cover');
});
check('figma-inputs: a type CSS or checks file written for slots that now hold other content fails naming the slot; one without fingerprints warns; current ones are ok; none, no line', () => {
  const MODEL = 'stardust/reskin/content-model/login/content-model.json';
  const model = (h) => JSON.stringify({ sections: [{ slot: 's01', headings: [{ level: 'h1', text: 'Sign in' }] }, { slot: 's02', headings: [{ level: 'h2', text: h }] }] });
  const css = (fp) => `/* stardust:figma-type login */\n/* stardust:figma-slots ${JSON.stringify(fp)} */\nh1 {}\n`;
  const checks = JSON.stringify({ version: 1, page: 'login', sections: { s02: { type: [{ id: 't1', selector: 'h2', node: '1:2' }] } } });
  const sectionSha = createHash('sha1').update(JSON.stringify({ type: [{ id: 't1', selector: 'h2', node: '1:2' }] })).digest('hex').slice(0, 12);
  const stamp = (fp) => JSON.stringify({ version: 1, sections: { s02: { sha: sectionSha, fingerprint: fp } } });
  const line = (over) => preflight(project({ [MODEL]: model('Forgot your password?'), ...over })).filter((r) => r.check === 'figma-inputs');
  assert.deepEqual(line({}), [], 'no Figma inputs: no line');
  assert.deepEqual(line({ 'stardust/reskin/figma-type/login.css': css({ s01: 'sign in', s02: 'forgot your password?' }) }).map((r) => r.level), ['ok']);
  const staleCss = line({ 'stardust/reskin/figma-type/login.css': css({ s02: 'create an account' }) });
  assert.deepEqual(staleCss.map((r) => r.level), ['fail']);
  assert.match(staleCss[0].detail, /figma-type\/login\.css: s02 \(written for "create an account", now "forgot your password\?"\).*regenerate the checks file .*type-css/);
  const oldCss = line({ 'stardust/reskin/figma-type/login.css': '/* stardust:figma-type login */\nh1 {}\n' });
  assert.deepEqual(oldCss.map((r) => r.level), ['warn']);
  assert.match(oldCss[0].detail, /login type CSS \(re-run figma-gate\.mjs type-css --page login\)/);
  assert.deepEqual(line({ 'stardust/reskin/figma-checks/login.json': checks, 'stardust/reskin/figma-checks/login.slots.json': stamp('forgot your password?') }).map((r) => r.level), ['ok']);
  const staleChecks = line({ 'stardust/reskin/figma-checks/login.json': checks, 'stardust/reskin/figma-checks/login.slots.json': stamp('create an account') });
  assert.deepEqual(staleChecks.map((r) => r.level), ['fail']);
  assert.match(staleChecks[0].detail, /figma-checks\/login\.json: s02 \(written for "create an account"/);
  const unstamped = line({ 'stardust/reskin/figma-checks/login.json': checks });
  assert.deepEqual(unstamped.map((r) => r.level), ['warn']);
  assert.match(unstamped[0].detail, /login checks file \(no login\.slots\.json: figma-gate\.mjs all records it\)/);
});
check('--help prints usage and exits 0 without reading the project', () => {
  const r = run(['--help'], mkdtempSync(join(tmpdir(), 'rp-')));
  assert.equal(r.status, 0); assert.match(r.stdout, /usage: node reskin-preflight\.mjs/);
});
check('usage errors exit 2', () => {
  assert.equal(run(['--dir']).status, 2); assert.equal(run(['--bogus']).status, 2);
});
check('CLI exits 0 on a ready project and 1 after breaking it', () => {
  const root = mkdtempSync(join(tmpdir(), 'rp-'));
  const read = project();
  for (const rel of ['stardust/state.json', 'stardust/canon/canon.css', 'stardust/canon/header.html', 'design/DESIGN.md', 'stardust/migration.json', 'stardust/direction.md', 'stardust/dynamic-features.md', 'stardust/reskin/ledger.json', 'stardust/reskin/donor-modules.md', 'blocks/cards/cards.js', 'scripts/crumbs.js']) {
    mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), read(rel));
  }
  const ok = run(['--root', root, '--json']);
  assert.equal(ok.status, 0, ok.stdout); assert.equal(JSON.parse(ok.stdout).ready, true);
  writeFileSync(join(root, 'stardust/canon/canon.css'), '.a{}');
  const bad = run(['--root', root]);
  assert.equal(bad.status, 1); assert.match(bad.stdout, /FAIL canon/); assert.match(bad.stdout, /not ready/);
  writeFileSync(join(root, 'stardust/canon/canon.css'), read('stardust/canon/canon.css'));
  writeFileSync(join(root, 'scripts/crumbs.js'), '// M2 lives in the why only\n');
  const vocab = run(['--root', root]);
  assert.equal(vocab.status, 1, vocab.stdout); assert.match(vocab.stdout, /FAIL vocabulary .*M2/);
  writeFileSync(join(root, 'scripts/crumbs.js'), CRUMBS);
  writeFileSync(join(root, 'stardust/state.json'), JSON.stringify({ flow: 'reskin', pages: [{ slug: 'login', type: 'form', status: 'approved' }, { slug: 'registration', type: 'form', status: 'migrated' }] }));
  assert.equal(run(['--root', root]).status, 0, 'without --publish an ungated sibling only warns');
  const pub = run(['--root', root, '--publish']);
  assert.equal(pub.status, 1, pub.stdout); assert.match(pub.stdout, /FAIL sibling-gates .*registration: no sibling gate/); assert.match(pub.stdout, /not ready to publish/);
});

check('hands-off CLI: owner items print as left: lines, exit 0, the run ends incomplete', () => {
  const root = mkdtempSync(join(tmpdir(), 'rp-'));
  const read = project();
  for (const rel of ['stardust/canon/canon.css', 'stardust/canon/header.html', 'design/DESIGN.md', 'stardust/migration.json', 'stardust/direction.md', 'stardust/dynamic-features.md', 'stardust/reskin/donor-modules.md', 'blocks/cards/cards.js', 'scripts/crumbs.js']) {
    mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), read(rel));
  }
  const L = { pages: { login: gated({ status: 'failing', gates: { ...gated().gates, 'reskin-donor-probe': { verdict: 'FAIL' } }, residuals: [{ gate: 'reskin-donor-probe', verdict: 'needs-owner', cause: 'off by 3px' }] }) }, handoff: { form: { archetype: 'login', gates: {} } } };
  mkdirSync(join(root, 'stardust/reskin'), { recursive: true });
  writeFileSync(join(root, 'stardust/reskin/ledger.json'), JSON.stringify(L));
  const st = (handsOff) => writeFileSync(join(root, 'stardust/state.json'), JSON.stringify({ flow: 'reskin', handsOff, pages: [{ slug: 'login', type: 'form', status: 'approved' }] }));
  st(true);
  const r = run(['--root', root]);
  assert.equal(r.status, 0, r.stdout);
  assert.match(r.stdout, /^left: login reskin-donor-probe — needs-owner: off by 3px$/m);
  assert.match(r.stdout, /1 item\(s\) wait for the owner/);
  st(false);
  assert.equal(run(['--root', root]).status, 1, 'interactive: unchanged');
});
if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
