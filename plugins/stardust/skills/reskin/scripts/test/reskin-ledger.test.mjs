#!/usr/bin/env node
// skills/reskin/scripts/test/reskin-ledger.test.mjs — the ledger writer. Pure part: overall-verdict
// parsing, the mobile-adapt static rules, applyRecord (status, accepted residuals, handoff archetype
// and tier, PASS-only gates for migrate, sibling stage). CLI part on a temp project: --help, usage
// errors, refusal on missing reports, record → eyeball → residual → show → step10 → record (kept). step10's verdicts. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { applyPreview, applyRecord, applyStep10, lockLedger, updateLedger, chromeVerdict, fragmentVerdict, gateCodeStamp, GATE_SCRIPTS, gateVerdicts, gatesOk, leftForOwner, MIGRATED_FIX_ROUNDS, mobileStatic, openResiduals, overall, ownerOnly, residualRetired, step10Verdict, WAIVED, waitingOnly, waitingReason } from '../reskin-ledger.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'reskin-ledger.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const MOBILE_OK = '<meta name="viewport" content="width=device-width, initial-scale=1"><style>@media (max-width: 900px){} @media (max-width: 640px){}</style>';
const state = { flow: 'reskin', pages: [{ slug: 'login', type: 'form', status: 'approved', prototypePath: 'stardust/prototypes/login-proposed.html' }, { slug: 'reg', type: 'form', status: 'migrated' }, { slug: 'draft', type: 'form', status: 'prototyped' }] };
const R = (v) => ({ 'reskin-dom-equality': { verdict: v, report: 'a.md' }, 'reskin-slot-coverage': { verdict: 'PASS', report: 'b.md' }, 'reskin-donor-probe': { verdict: 'PASS', report: 'c.md' } });
const mob = (pass = true) => ({ static: { pass, issues: pass ? [] : ['no @media'] }, runtime: { pass: true } });

check('overall reads the report verdict', () => {
  assert.equal(overall('# x\n\n**Overall: PASS**\n'), 'PASS'); assert.equal(overall('**Overall: FAIL** (2)'), 'FAIL'); assert.equal(overall('nothing'), null);
});
check('mobileStatic: viewport, a max-width rule (or media range syntax), one at ≤640px', () => {
  assert.equal(mobileStatic(MOBILE_OK).pass, true);
  assert.match(mobileStatic('<style>@media (max-width:640px){}</style>').issues.join(), /viewport/);
  assert.match(mobileStatic('<meta name="viewport" content="width=device-width">').issues.join(), /desktop-only/);
  assert.match(mobileStatic('<meta name="viewport" content="width=device-width"><style>@media (max-width: 900px){}</style>').issues.join(), /900px/);
  const VP = '<meta name="viewport" content="width=device-width">';
  for (const q of ['(width <= 640px)', '(width < 641px)', 'screen and (640px >= width)', '(400px <= width <= 600px)']) assert.equal(mobileStatic(`${VP}<style>@media ${q}{}</style>`).pass, true, q);
  assert.match(mobileStatic(`${VP}<style>@media (width < 900px){}</style>`).issues.join(), /899px/);
  assert.match(mobileStatic(`${VP}<style>@media (width >= 641px){}</style>`).issues.join(), /desktop-only/);
});
check('record on an approved page: gated, handoff archetype with tier, PASS-only gates for migrate', () => {
  const L = applyRecord({}, { state, slug: 'login', reports: R('PASS'), mobile: mob(), prototypeSha: 'abc', at: 't' });
  assert.equal(L.pages.login.status, 'gated'); assert.equal(L.pages.login.prototypeSha, 'abc');
  const h = L.handoff.form; assert.equal(h.archetype, 'login'); assert.deepEqual(h.tier.waived, WAIVED);
  assert.ok(h.tier.passed.includes('mobile-adapt-static') && h.tier.passed.includes('reskin-dom-equality'));
  assert.match(h.gates.login['reskin-slot-coverage'], /^PASS — b\.md/);
});
check('a FAIL gate makes the page failing and keeps it out of handoff gates; an accepted residual clears it', () => {
  let L = applyRecord({}, { state, slug: 'login', reports: R('FAIL'), mobile: mob(), prototypeSha: 'a', at: 't' });
  assert.equal(L.pages.login.status, 'failing'); assert.equal(L.handoff.form.gates.login['reskin-dom-equality'], undefined);
  L.pages.login.residuals = [{ gate: 'reskin-dom-equality', verdict: 'accepted' }];
  L = applyRecord(L, { state, slug: 'login', reports: R('FAIL'), mobile: mob(), prototypeSha: 'a', at: 't' });
  assert.equal(L.pages.login.status, 'gated'); assert.equal(L.pages.login.residuals.length, 1);
});
check('runtime audit not run is NOT-RUN, which does not count as passing', () => {
  const L = applyRecord({}, { state, slug: 'login', reports: R('PASS'), mobile: { static: { pass: true, issues: [] }, runtime: null }, prototypeSha: 'a', at: 't' });
  assert.equal(L.pages.login.gates['mobile-adapt-runtime'].verdict, 'NOT-RUN'); assert.equal(L.pages.login.status, 'failing');
});
check('the type keeps its first archetype; a second approved page only adds gates; prototyped pages stay out of handoff', () => {
  let L = applyRecord({}, { state, slug: 'login', reports: R('PASS'), mobile: mob(), prototypeSha: 'a', at: 't' });
  L = applyRecord(L, { state, slug: 'reg', reports: R('PASS'), mobile: mob(), prototypeSha: 'b', at: 't' });
  assert.equal(L.handoff.form.archetype, 'login'); assert.ok(L.handoff.form.gates.reg);
  L = applyRecord(L, { state, slug: 'draft', reports: R('PASS'), mobile: mob(), prototypeSha: 'c', at: 't' });
  assert.equal(L.handoff.form.gates.draft, undefined); assert.equal(L.pages.draft.status, 'gated');
});
check('migrated stage records the sibling gate without touching the prototype record', () => {
  let L = applyRecord({}, { state, slug: 'reg', reports: R('PASS'), mobile: mob(), prototypeSha: 'b', at: 't' });
  L = applyRecord(L, { state, slug: 'reg', stage: 'migrated', reports: R('FAIL'), at: 't2' });
  assert.equal(L.pages.reg.status, 'gated'); assert.equal(L.pages.reg.migratedStatus, 'failing'); assert.equal(L.handoff.form.siblings.reg.gate, 'failing');
});
// migrate's output: the three content gates plus page sanity; sig is the report without its Generated line, stamp the whole file
const MG = ['reskin-dom-equality', 'reskin-slot-coverage', 'reskin-donor-probe', 'reskin-parity', 'sanity.page'];
const M = (fail = [], stamp = 's', sig = {}) => Object.fromEntries(MG.map((g) => [g, { verdict: fail.includes(g) ? 'FAIL' : 'PASS', report: `${g}.md`, sig: sig[g] ?? `${g}:${fail.includes(g)}`, stamp: `${g}@${stamp}` }]));
const rec = (L, fail, stamp, sig) => applyRecord(L, { state, slug: 'reg', stage: 'migrated', reports: M(fail, stamp, sig), at: stamp });
check('parity gate: a FAIL fails the page at both stages; a migrated record without it is not gated', () => {
  const P = (v) => ({ ...R('PASS'), 'reskin-parity': { verdict: v, report: 'p.md' } });
  assert.equal(applyRecord({}, { state, slug: 'login', reports: P('FAIL'), mobile: mob(), prototypeSha: 'b', at: 't' }).pages.login.status, 'failing');
  assert.equal(applyRecord({}, { state, slug: 'login', reports: P('PASS'), mobile: mob(), prototypeSha: 'b', at: 't' }).pages.login.status, 'gated');
  assert.notEqual(rec({}, ['reskin-parity'], 't').pages.reg.migratedStatus, 'gated');
  const { 'reskin-parity': _, ...noParity } = M();
  const L = applyRecord({}, { state, slug: 'reg', stage: 'migrated', reports: noParity, at: 't' });
  assert.equal(L.pages.reg.migratedStatus, 'failing'); assert.match(L.pages.reg.migratedGates['reskin-parity'].detail, /parity-gate\.md missing/);
});
check('migrated stage: page sanity is required and residuals cannot waive any sibling gate', () => {
  const { 'sanity.page': _, ...noSanity } = M();
  assert.equal(applyRecord({}, { state, slug: 'reg', stage: 'migrated', reports: noSanity, at: 't' }).pages.reg.migratedStatus, 'failing');
  const pre = { pages: { reg: { residuals: MG.map((gate) => ({ gate, verdict: 'accepted', by: 'user' })) } } };
  for (const g of MG) assert.equal(rec(pre, [g], 't').pages.reg.migratedStatus, 'failing', g);
});
check('migrated rounds: first, a fix, a free confirm; re-recording the same reports counts no round', () => {
  let L = rec({}, ['sanity.page'], 'a');
  L = rec(L, ['sanity.page'], 'a');
  assert.deepEqual(L.pages.reg.migratedRounds.map((r) => [r.kind, r.verdict, r.failing.join()]), [['first', 'FAIL', 'sanity.page']]);
  L = rec(rec(L, [], 'b'), [], 'c');
  assert.deepEqual(L.pages.reg.migratedRounds.map((r) => [r.kind, r.verdict]), [['first', 'FAIL'], ['fix', 'PASS'], ['confirm', 'PASS']]);
  assert.equal(L.pages.reg.migratedStatus, 'gated');
});
check(`migrated rounds: still failing after ${MIGRATED_FIX_ROUNDS} fix rounds holds the page until a PASS`, () => {
  assert.equal(MIGRATED_FIX_ROUNDS, 5);
  let L = rec({}, ['sanity.page'], 's0', { 'sanity.page': 'v0' });
  for (let i = 1; i < 5; i++) { L = rec(L, ['sanity.page'], `s${i}`, { 'sanity.page': `v${i}` }); assert.equal(L.pages.reg.migratedStatus, 'failing', `round ${i}`); }
  L = rec(L, ['sanity.page'], 's5', { 'sanity.page': 'v5' });
  assert.equal(L.pages.reg.migratedStatus, 'held'); assert.match(L.pages.reg.migratedHeld.reason, /5 fix rounds/);
  assert.equal(L.handoff.form.siblings.reg.gate, 'held');
  assert.equal(rec(L, ['sanity.page'], 's6', { 'sanity.page': 'v6' }).pages.reg.migratedStatus, 'held', 'held stays held on a FAIL');
  L = rec(L, [], 's7');
  assert.equal(L.pages.reg.migratedStatus, 'gated'); assert.equal(L.pages.reg.migratedHeld, undefined);
});
check('migrated rounds: a fix round that leaves the failures unchanged holds the page', () => {
  const L = rec(rec({}, ['reskin-dom-equality'], 'a'), ['reskin-dom-equality'], 'b');
  assert.equal(L.pages.reg.migratedStatus, 'held'); assert.match(L.pages.reg.migratedHeld.reason, /unchanged/);
});
const recG = (L, fail, stamp, sig, gateCode) => applyRecord(L, { state, slug: 'reg', stage: 'migrated', reports: M(fail, stamp, sig), at: stamp, gateCode });
check('migrated rounds: a verdict from changed gate code is a re-gate — the hold is released and the fix budget restarts; unchanged gate code stays held', () => {
  // The AstraZeneca case: held because a fix round left reskin-parity unchanged (the band-split class no fix could
  // clear); the parity gate is then fixed, and the same render measured again under the new gate code still fails.
  let L = recG(recG({}, ['reskin-parity'], 'a', { 'reskin-parity': 'p' }, 'g1'), ['reskin-parity'], 'b', { 'reskin-parity': 'p' }, 'g1');
  assert.equal(L.pages.reg.migratedStatus, 'held');
  assert.equal(recG(L, ['reskin-parity'], 'c', { 'reskin-parity': 'p' }, 'g1').pages.reg.migratedStatus, 'held', 'unchanged gate code: held stays held');
  L = recG(L, ['reskin-parity'], 'c', { 'reskin-parity': 'q' }, 'g2');
  assert.equal(L.pages.reg.migratedStatus, 'failing'); assert.equal(L.pages.reg.migratedHeld, undefined);
  assert.deepEqual(L.pages.reg.migratedRounds.at(-1).kind, 'regate');
  // a fresh budget: the earlier fix rounds no longer count, the unchanged-sig rule compares within the new gate code only
  for (let i = 1; i < MIGRATED_FIX_ROUNDS; i++) { L = recG(L, ['reskin-parity'], `d${i}`, { 'reskin-parity': `q${i}` }, 'g2'); assert.equal(L.pages.reg.migratedStatus, 'failing', `round ${i}`); }
  L = recG(L, ['reskin-parity'], 'd5', { 'reskin-parity': 'q5' }, 'g2');
  assert.equal(L.pages.reg.migratedStatus, 'held'); assert.match(L.pages.reg.migratedHeld.reason, /5 fix rounds/);
  // the same reports measured again under new gate code are a new round, not a replacement
  const n = L.pages.reg.migratedRounds.length;
  assert.equal(recG(L, ['reskin-parity'], 'd5', { 'reskin-parity': 'q5' }, 'g3').pages.reg.migratedRounds.length, n + 1);
});
check('migrated rounds: rounds from before the gate code stamp count as other gate code (one re-gate on upgrade); no stamp given keeps today\'s rounds', () => {
  let L = rec(rec({}, ['reskin-parity'], 'a'), ['reskin-parity'], 'b');
  assert.equal(L.pages.reg.migratedStatus, 'held');
  assert.equal(rec(L, ['reskin-parity'], 'c').pages.reg.migratedStatus, 'held', 'no gate code: as before');
  L = recG(L, ['reskin-parity'], 'c', undefined, 'g1');
  assert.equal(L.pages.reg.migratedStatus, 'failing');
  assert.equal(L.pages.reg.migratedRounds.at(-1).gateCode, 'g1');
});
check('gateCodeStamp: a hash over the gate scripts and their helper dirs beside the ledger; a changed gate file changes it, another file does not', () => {
  const root = mkdtempSync(join(tmpdir(), 'gcs-'));
  const w = (rel, body) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), body); };
  assert.equal(gateCodeStamp(root), null, 'no gate script: unknown');
  w('parity-gate.mjs', 'a'); w('parity/layout.mjs', 'b'); w('stream-render.mjs', 'r'); w('parity/test/x.mjs', 't');
  const s0 = gateCodeStamp(root);
  assert.match(s0, /^[0-9a-f]{12}$/);
  w('stream-render.mjs', 'r2'); w('parity/test/x.mjs', 't2');
  assert.equal(gateCodeStamp(root), s0, 'the renderer and tests are not gate code');
  w('parity/layout.mjs', 'b2');
  assert.notEqual(gateCodeStamp(root), s0);
  assert.ok(GATE_SCRIPTS.includes('parity') && GATE_SCRIPTS.includes('figma-gate.mjs'));
  assert.match(gateCodeStamp(), /^[0-9a-f]{12}$/, 'this checkout');
  rmSync(root, { recursive: true, force: true });
});
const pv = (L, verdict, at, { sig = verdict === 'PASS' ? '' : 'overflow@360:FAIL:240px', content = at } = {}) => applyPreview(L, { state, slug: 'reg', verdict, sig, detail: verdict === 'PASS' ? null : 'overflow 240px > 4px @360', codeStamp: 'code1', contentSha: content, url: 'https://p/reg', at });
check('preview evidence: a PASS keeps the page gated; a FAIL is a fix round; the same upload again counts no round', () => {
  let L = rec({}, [], 't1');
  assert.throws(() => applyPreview({}, { state, slug: 'reg', verdict: 'PASS', codeStamp: 'c', contentSha: 'x', at: 't' }), /no sibling gate recorded/);
  assert.throws(() => applyPreview(L, { state, slug: 'reg', verdict: 'ERROR', codeStamp: 'c', contentSha: 'x', at: 't' }), /PASS or FAIL/);
  assert.throws(() => applyPreview(L, { state, slug: 'reg', verdict: 'PASS', contentSha: 'x', at: 't' }), /code stamp/);
  L = pv(L, 'PASS', 'p1');
  assert.equal(L.pages.reg.migratedStatus, 'gated'); assert.deepEqual(L.pages.reg.migratedPreview, { verdict: 'PASS', codeStamp: 'code1', contentSha: 'p1', url: 'https://p/reg', detail: null, at: 'p1' });
  L = pv(L, 'FAIL', 'p2');
  assert.equal(L.pages.reg.migratedStatus, 'failing'); assert.equal(L.handoff.form.siblings.reg.gate, 'failing');
  assert.deepEqual(L.pages.reg.migratedRounds.at(-1).failing, ['preview']);
  const n = L.pages.reg.migratedRounds.length;
  L = pv(L, 'FAIL', 'p2b', { content: 'p2' });
  assert.equal(L.pages.reg.migratedRounds.length, n, 'the same upload measured again replaces its round');
  assert.equal(L.pages.reg.migratedStatus, 'failing');
});
check('preview evidence: a new local record drops it; the same preview failure after a fix holds the page', () => {
  let L = pv(rec({}, [], 't1'), 'FAIL', 'p1');
  L = rec(L, [], 't2');
  assert.equal(L.pages.reg.migratedPreview, undefined); assert.equal(L.pages.reg.migratedGates.preview, undefined);
  assert.equal(L.pages.reg.migratedStatus, 'gated');
  L = pv(L, 'FAIL', 'p2');
  assert.equal(L.pages.reg.migratedStatus, 'held'); assert.match(L.pages.reg.migratedHeld.reason, /preview sanity unchanged/);
  L = rec(L, [], 't3'); L = pv(L, 'FAIL', 'p3', { sig: 'overflow@360:FAIL:12px' });
  assert.notEqual(L.pages.reg.migratedStatus, 'gated', 'a held page records no FAIL as passing');
});
check('preview evidence: updateLedger writes under the ledger lock and refuses while another writer holds it', () => {
  const dir = mkdtempSync(join(tmpdir(), 'ledger-lock-'));
  const f = join(dir, 'ledger.json');
  writeFileSync(f, JSON.stringify(rec({}, [], 't1')));
  const next = updateLedger(f, (L) => pv(L, 'PASS', 'p1'));
  assert.equal(JSON.parse(readFileSync(f, 'utf8')).pages.reg.migratedPreview.verdict, 'PASS'); assert.equal(next.pages.reg.migratedPreview.verdict, 'PASS');
  assert.ok(!existsSync(`${f}.lock`), 'the lock is released');
  const release = lockLedger(f);
  try { assert.throws(() => updateLedger(f, (L) => L, { timeoutMs: 50 }), /lock/); } finally { release(); }
});
check('migrated stage: preview-deployed evidence is a blocking part of the sibling gate', () => {
  const dep = { regime: 'preview', content: 'PASS', tokens: 'PASS', parity: 'FAIL 1/9', sanity: 'PASS', inherited: 'PASS' };
  const L = applyRecord({}, { state, slug: 'reg', stage: 'migrated', reports: M(), at: 't', m2: { deployed: dep } });
  assert.equal(L.pages.reg.migratedStatus, 'failing'); assert.deepEqual(L.pages.reg.migratedRounds[0].failing, ['deployed.parity']);
  assert.equal(L.pages.reg.migratedGates.deployed.regime, 'preview');
  assert.equal(rec(L, [], 't2').pages.reg.migratedGates.deployed.parity, 'FAIL 1/9', 'kept without fresh evidence');
});

check('M2 fragments: verdict strings, flattening, figmaRequired, kept fragment, handoff keys', () => {
  assert.deepEqual(['PASS 3/3', 'ADVISORY x', 'n/a: y', 'FAIL 1/3', 'not run: skipped', 'CRASH: z', undefined, 'weird'].map(fragmentVerdict), ['PASS', 'PASS', 'PASS', 'FAIL', 'NOT-RUN', 'NOT-RUN', 'NOT-RUN', 'UNKNOWN']);
  const fig = { regime: 'local', join: 'PASS', geometry: 'FAIL 2/9', ramp: 'PASS', pixel: 'ADVISORY 5%' };
  assert.deepEqual(gateVerdicts({ figma: fig }).map((v) => `${v.gate}:${v.verdict}`), ['figma.join:PASS', 'figma.geometry:FAIL', 'figma.ramp:PASS']);
  const base = { state, slug: 'login', reports: R('PASS'), mobile: mob(), prototypeSha: 'x', at: 't' };
  assert.equal(applyRecord({}, { ...base, m2: { figma: fig } }).pages.login.status, 'failing');
  assert.equal(applyRecord({}, { ...base, m2: { figmaRequired: true } }).pages.login.status, 'failing');
  const ok = applyRecord({}, { ...base, m2: { figma: { ...fig, geometry: 'PASS 9/9' } } });
  assert.equal(ok.pages.login.status, 'gated'); assert.ok(ok.handoff.form.gates.login['figma.geometry']);
  assert.equal(applyRecord(ok, base).pages.login.gates.figma.geometry, 'PASS 9/9', 'a recorded fragment survives a re-record without fresh evidence');
  assert.equal(applyRecord({}, base).pages.login.gates.figma, undefined, 'no M2 → no figma gate');
  assert.equal(fragmentVerdict('NOT CHECKED 0/0 (5 of 5 sections out-of-kit)'), 'NOT-CHECKED');
  const vacuous = applyRecord({}, { ...base, m2: { figma: { ...fig, geometry: 'NOT CHECKED 0/0 (5 of 5 sections out-of-kit)' } } });
  assert.equal(vacuous.pages.login.status, 'gated', 'NOT-CHECKED is shown, not blocking');
  assert.equal(vacuous.handoff.form.gates.login['figma.geometry'], undefined, 'NOT-CHECKED is not listed as passed');
  assert.equal(fragmentVerdict('CHALLENGE: bot wall'), 'NOT-RUN'); assert.equal(fragmentVerdict('ERROR (exit 3)'), 'NOT-RUN');
  assert.deepEqual(gateVerdicts({ domEquality: 'PASS', slotCoverage: 'FAIL 1/9' }).map((v) => v.verdict), ['PASS', 'FAIL'], 'hand-written string gates');
  const withClass = applyRecord({ pages: { login: { residuals: [{ gate: 'figma', class: 'figma.geometry', verdict: 'accepted', by: 'user' }] } } }, { ...base, m2: { figma: fig } });
  assert.equal(withClass.pages.login.status, 'failing', 'a Figma failure cannot be accepted by class either');
});
check('step10: verdicts (FAIL beats NOT-RUN beats PASS), unresolved adds a needs-owner residual, record keeps gates.step10', () => {
  assert.equal(step10Verdict({ eyeball: 'pass', cls: '0.04', header: 'n/a: no header contract' }), 'PASS');
  assert.equal(step10Verdict({ eyeball: 'pass', cls: '0.1', header: 'pass' }), 'FAIL');
  assert.equal(step10Verdict({ eyeball: 'fail', cls: 'unresolved: no probe', header: 'pass' }), 'FAIL');
  assert.equal(step10Verdict({ eyeball: 'pass', cls: 'unresolved: no probe', header: 'pass' }), 'NOT-RUN');
  assert.equal(step10Verdict({ eyeball: 'adopted', cls: '0', header: 'pass' }), 'UNKNOWN');
  const base = { state, slug: 'login', reports: R('PASS'), mobile: mob(), prototypeSha: 'x', at: 't' };
  let L = applyRecord({}, base);
  L = applyStep10(L, { slug: 'login', eyeball: 'pass', cls: 'unresolved: probe not run', header: 'PASS', by: 'user', at: 't2' });
  assert.equal(L.pages.login.gates.step10.verdict, 'NOT-RUN'); assert.equal(L.pages.login.gates.step10.header, 'pass');
  assert.equal(L.pages.login.status, 'failing');
  assert.deepEqual(L.pages.login.residuals.map((r) => [r.gate, r.verdict, r.cause]), [['step10', 'needs-owner', 'cls unresolved: probe not run']]);
  L = applyStep10(L, { slug: 'login', eyeball: 'pass', cls: '0.02', header: 'n/a: static header', at: 't3' });
  assert.equal(L.pages.login.gates.step10.verdict, 'PASS'); assert.equal(L.pages.login.status, 'gated');
  assert.deepEqual(L.pages.login.residuals.map((r) => [r.gate, r.verdict, r.cause]), [['step10', 'needs-owner', 'header n/a: static header']], 'a header other than pass is the owner\'s to see');
  assert.deepEqual(applyStep10(L, { slug: 'login', eyeball: 'pass', cls: '0.02', header: 'pass', at: 't3' }).pages.login.residuals, [], 'a clean pass drops it');
  const re = applyRecord(L, { ...base, at: 't4' });
  assert.deepEqual(re.pages.login.gates.step10, L.pages.login.gates.step10, 'a re-record keeps the step10 receipts');
  assert.equal(re.pages.login.status, 'gated');
  assert.equal(applyRecord(applyStep10(L, { slug: 'login', eyeball: 'pass', cls: '0.3', header: 'pass', at: 't5' }), base).pages.login.status, 'failing');
  assert.deepEqual(gateVerdicts({ step10: { eyeball: 'pass', cls: '0.04', header: 'n/a: none' } }).map((v) => v.verdict), ['PASS'], 'a hand-written step10 without a verdict is computed');
});
check('a needs-owner or blocked residual retires on a literal PASS only, never on n/a, ADVISORY or NOT CHECKED', () => {
  const r = { gate: 'deployed.parity', verdict: 'needs-owner' };
  const dep = (parity) => ({ deployed: { content: 'PASS', tokens: 'PASS', parity, sanity: 'PASS', inherited: 'PASS' } });
  assert.equal(residualRetired(dep('PASS'), r), true);
  assert.equal(residualRetired(dep('PASS 9/9'), r), true);
  for (const v of ['n/a: no source', 'PASS (n/a: hero)', 'ADVISORY 2%', 'NOT CHECKED 0/0', 'FAIL 1/9']) assert.equal(residualRetired(dep(v), r), false, v);
  assert.equal(residualRetired({ x: 'n/a: skipped' }, { gate: 'x', verdict: 'blocked' }), false, 'a string gate');
  assert.equal(residualRetired({ x: { verdict: 'PASS' } }, { gate: 'x', verdict: 'blocked' }), true, 'an object gate');
  assert.equal(residualRetired({ x: { verdict: 'ADVISORY' } }, { gate: 'x', verdict: 'blocked' }), false);
  assert.equal(residualRetired({ x: 'PASS' }, { gate: 'x', verdict: 'accepted' }), false, 'only needs-owner and blocked retire');
});
check('hands-off run end: what waits for the owner — open residuals, held pages, pages behind an archetype that fails only on waiting gates', () => {
  const fig = (geometry) => ({ figma: { join: 'PASS', geometry, ramp: 'PASS' } });
  const wait = (gate, cause = 'off by 3px') => ({ gate, verdict: 'needs-owner', by: 'hands-off', cause });
  assert.deepEqual(openResiduals({ gates: fig('PASS'), residuals: [wait('figma.geometry'), wait('deployed.chrome'), { gate: 'font', verdict: 'accepted' }] }).map((r) => r.gate), ['deployed.chrome'], 'a residual whose gates pass is retired; an accepted one is not open');
  assert.equal(waitingOnly(fig('FAIL 2/9'), [wait('figma.geometry')]), true, 'a figma failure the owner must see: the run stops waiting, never accepts it');
  assert.equal(waitingOnly(fig('FAIL 2/9'), []), false, 'a failure nobody recorded is the agent\'s work');
  assert.equal(waitingOnly(fig('FAIL 2/9'), [{ ...wait('figma.geometry'), verdict: 'accepted', by: 'hands-off' }]), false, 'a self-accepted figma failure is not waiting, it is open');
  assert.equal(waitingOnly(fig('PASS'), [wait('deployed.chrome')]), false, 'nothing failing: not held by a gate');
  const st = { flow: 'reskin', handsOff: true, pages: [{ slug: 'a', type: 'article' }, { slug: 'b', type: 'article' }, { slug: 'c', type: 'form' }, { slug: 'd', type: 'form' }, { slug: 'e', type: 'list' }, { slug: 'f', type: 'list' }] };
  const L = { pages: {
    a: { status: 'failing', gates: fig('FAIL 2/9'), residuals: [wait('figma.geometry')] },
    b: { migratedStatus: 'failing' },
    c: { status: 'gated', gates: fig('PASS') },
    d: { migratedStatus: 'held', migratedHeld: { reason: 'out of fix rounds' } },
    e: { status: 'failing', gates: fig('FAIL 1/9') },
    f: {},
  }, handoff: { form: { archetype: 'c' } } };
  assert.match(waitingReason(L, st, 'a'), /waits for the owner: figma\.geometry FAIL/);
  assert.match(waitingReason(L, st, 'b'), /archetype a of type article waits for the owner/, 'no approved archetype: the type\'s recorded page waits');
  assert.equal(waitingReason(L, st, 'c'), null, 'a gated page is not waiting');
  assert.match(waitingReason(L, st, 'd'), /^held: out of fix rounds/);
  assert.equal(waitingReason(L, st, 'f'), null, 'an archetype failing on an unrecorded failure is the agent\'s work');
  assert.equal(waitingReason(L, st, 'e'), null);
  assert.equal(waitingReason(L, st, 'zz'), null);
  assert.deepEqual(leftForOwner(L, st), [
    { slug: 'a', item: 'figma.geometry', reason: 'needs-owner: off by 3px' },
    { slug: 'd', item: 'held', reason: 'out of fix rounds' },
  ]);
  assert.deepEqual(leftForOwner({}, st), []);
});
const run = (args, cwd) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
check('--help exits 0; usage errors exit 2', () => {
  const r = run(['--help'], mkdtempSync(join(tmpdir(), 'rl-'))); assert.equal(r.status, 0); assert.match(r.stdout, /usage: node reskin-ledger\.mjs/);
  assert.equal(run([]).status, 2); assert.equal(run(['bogus']).status, 2); assert.equal(run(['record', 'x', '--stage']).status, 2);
});
check('CLI: refuses without reports, then record → eyeball → residual → show', () => {
  const root = mkdtempSync(join(tmpdir(), 'rl-'));
  const w = (rel, s) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), s); };
  w('stardust/state.json', JSON.stringify(state)); w('stardust/prototypes/login-proposed.html', MOBILE_OK);
  const r0 = run(['record', 'login'], root); assert.equal(r0.status, 1); assert.match(r0.stderr, /missing gate report/);
  assert.equal(run(['record', 'nope'], root).status, 1);
  for (const f of ['dom-equality', 'slot-coverage', 'donor-probe']) w(`stardust/reskin/gates/login/${f}.md`, `# ${f}\n\n**Overall: PASS**\n`);
  const rp = run(['record', 'login'], root); assert.equal(rp.status, 1); assert.match(rp.stderr, /parity-gate\.md/);
  assert.ok(!existsSync(join(root, 'stardust/reskin/ledger.json')), 'a refused record writes nothing');
  w('stardust/reskin/gates/login/parity-gate.md', '# parity\n\n**Overall: PASS**\n');
  const r1 = run(['record', 'login'], root); assert.equal(r1.status, 0, r1.stderr); assert.match(r1.stdout, /archetype of form/);
  assert.equal(run(['eyeball', 'login', '--verdict', 'maybe'], root).status, 2);
  assert.equal(run(['eyeball', 'login', '--verdict', 'pass', '--note', 'side by side ok'], root).status, 0);
  assert.equal(run(['residual', 'login', '--gate', 'mobile-adapt-runtime', '--cause', 'no Playwright', '--verdict', 'accepted'], root).status, 0);
  const L = JSON.parse(readFileSync(join(root, 'stardust/reskin/ledger.json'), 'utf8'));
  assert.equal(L.pages.login.eyeball.verdict, 'pass'); assert.equal(L.pages.login.residuals[0].verdict, 'accepted'); assert.ok(L.pages.login.gates['reskin-dom-equality']);
  assert.equal(L.handoff.form.archetype, 'login');
  assert.match(run(['show', 'login'], root).stdout, /"eyeball"/);
  assert.equal(run(['step10', 'login', '--eyeball', 'pass', '--cls', 'low', '--header', 'pass'], root).status, 2);
  assert.equal(run(['step10', 'login', '--eyeball', 'pass', '--cls', '0.01'], root).status, 2);
  const s10 = run(['step10', 'login', '--eyeball', 'pass', '--cls', '0.01', '--header-toggle', 'pass', '--note', 'burger toggles at 360', '--by', 'user'], root);
  assert.equal(s10.status, 0, s10.stderr); assert.match(s10.stdout, /step10 login: PASS/);
  assert.equal(run(['record', 'login'], root).status, 0);
  const L2 = JSON.parse(readFileSync(join(root, 'stardust/reskin/ledger.json'), 'utf8'));
  assert.deepEqual([L2.pages.login.gates.step10.verdict, L2.pages.login.gates.step10.header, L2.pages.login.gates.step10.by], ['PASS', 'pass', 'user']);
});

check('CLI --stage migrated: page-sanity.md required; an unchanged fix round holds (exit 3); a FAIL on a held page is refused, a PASS recorded', () => {
  const root = mkdtempSync(join(tmpdir(), 'rl-'));
  const w = (rel, s) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), s); };
  const rep = (f, v, at) => w(`stardust/reskin/gates/reg/migrated/${f}.md`, `# ${f}\n\n- Generated: ${at}\n\n**Overall: ${v}**\n`);
  const status = () => JSON.parse(readFileSync(join(root, 'stardust/reskin/ledger.json'), 'utf8')).pages.reg.migratedStatus;
  w('stardust/state.json', JSON.stringify(state));
  for (const f of ['dom-equality', 'slot-coverage', 'donor-probe', 'parity-gate']) rep(f, 'PASS', 't0');
  const r0 = run(['record', 'reg', '--stage', 'migrated'], root); assert.equal(r0.status, 1); assert.match(r0.stderr, /page-sanity\.md/);
  rep('page-sanity', 'FAIL', 't1'); assert.equal(run(['record', 'reg', '--stage', 'migrated'], root).status, 0); assert.equal(status(), 'failing');
  rep('page-sanity', 'FAIL', 't2');
  const r2 = run(['record', 'reg', '--stage', 'migrated'], root); assert.equal(r2.status, 3, r2.stderr); assert.match(r2.stdout, /held/); assert.equal(status(), 'held');
  rep('page-sanity', 'FAIL', 't3');
  const r3 = run(['record', 'reg', '--stage', 'migrated'], root); assert.equal(r3.status, 1); assert.match(r3.stderr, /held/);
  const L = JSON.parse(readFileSync(join(root, 'stardust/reskin/ledger.json'), 'utf8')); assert.equal(L.pages.reg.migratedRounds.length, 2, 'the refused record wrote nothing');
  assert.deepEqual(L.pages.reg.migratedRounds.map((r) => r.gateCode), [gateCodeStamp(), gateCodeStamp()], 'each round keeps the gate code that measured it');
  // the gate code changes (an upgrade of the gates): the held page's next record is a re-gate, written, not refused
  L.pages.reg.migratedRounds = L.pages.reg.migratedRounds.map((r) => ({ ...r, gateCode: 'older-gates' }));
  writeFileSync(join(root, 'stardust/reskin/ledger.json'), JSON.stringify(L));
  const r4 = run(['record', 'reg', '--stage', 'migrated'], root); assert.equal(r4.status, 0, r4.stderr);
  assert.match(r4.stdout, /gate code changed since it was held .* hold released and the fix budget restarted/);
  assert.equal(status(), 'failing');
  rep('page-sanity', 'PASS', 't4'); assert.equal(run(['record', 'reg', '--stage', 'migrated'], root).status, 0); assert.equal(status(), 'gated');
});

check('owner-only gates require user acceptance, and Figma failures cannot be accepted', () => {
  for (const g of ['figma.join', 'figma.geometry', 'figma.ramp', 'deployed.figma.geometry', 'exact', 'step10', 'deployed.chrome', 'A6 header crop', 'footer']) assert.ok(ownerOnly(g), g);
  for (const g of ['font.unserved', 'reskin-dom-equality', 'deployed.content', 'mobile-adapt-runtime']) assert.ok(!ownerOnly(g), g);
  const gates = { figma: { join: 'PASS', geometry: 'FAIL 2/9', ramp: 'PASS' } };
  const res = (by) => [{ gate: 'figma.geometry', class: 'figma.geometry', verdict: 'accepted', ...(by === undefined ? {} : { by }) }];
  assert.equal(gatesOk(gates, res(undefined)), false, 'legacy residual without by');
  assert.equal(gatesOk(gates, res('hands-off')), false);
  assert.equal(gatesOk(gates, res('user')), false, 'owner acceptance does not turn a Figma failure into a pass');
  assert.equal(gatesOk({ 'font.unserved': { verdict: 'FAIL' } }, [{ gate: 'font.unserved', verdict: 'accepted', by: 'hands-off' }]), true, 'an agent may accept a non-owner gate');
  assert.equal(gatesOk({ deployed: { content: 'PASS', tokens: 'PASS', parity: 'PASS', sanity: { verdict: 'FAIL 1/4' }, inherited: 'PASS' } }, [{ gate: 'deployed.sanity', verdict: 'accepted', by: 'user' }]), false, 'deployed.sanity is never accepted');
  const fb = (gate) => [{ gate, verdict: 'fallback', by: 'hands-off', note: 'x' }];
  assert.equal(gatesOk({ figma: { join: 'PASS', geometry: 'PASS', ramp: 'FAIL 1/4' } }, fb('figma.ramp')), false, 'old fallback cannot cover figma.ramp');
  assert.equal(gatesOk({ deployed: { content: 'PASS', tokens: 'PASS', parity: 'PASS', sanity: 'PASS', inherited: 'PASS', figma: { join: 'PASS', geometry: 'PASS', ramp: 'FAIL 1/4' } } }, fb('figma.ramp')), false, 'nor its deployed re-run');
  assert.equal(gatesOk({ step10: { eyeball: 'fail', cls: '0.02', header: 'pass' } }, fb('step10')), true);
  assert.equal(gatesOk({ exact: { verdict: 'FAIL' } }, fb('exact')), true);
  assert.equal(gatesOk(gates, fb('figma.geometry')), false, 'a fitting module still needs a geometry pass');
  assert.equal(gatesOk({ figma: { join: 'FAIL 1/3', geometry: 'PASS', ramp: 'PASS' } }, fb('figma.join')), false, 'a join failure is remapped, never a fallback');
  assert.equal(gatesOk({ deployed: { content: 'PASS', tokens: 'PASS', parity: 'PASS', sanity: 'FAIL 1/4', inherited: 'PASS' } }, fb('deployed.sanity')), false);
});
check('chromeVerdict: no fragment / parity header crop n/a is NOT-RUN, FAIL is FAIL, explicit chrome keys win over parity', () => {
  assert.equal(chromeVerdict(undefined).verdict, 'NOT-RUN');
  assert.equal(chromeVerdict({ parity: 'PASS' }).verdict, 'PASS');
  assert.equal(chromeVerdict({ parity: 'PASS (n/a: header crop, section-height)' }).verdict, 'NOT-RUN');
  assert.equal(chromeVerdict({ parity: 'PASS (n/a: section-height)' }).verdict, 'PASS');
  assert.equal(chromeVerdict({ parity: 'FAIL 1/9' }).verdict, 'FAIL');
  assert.equal(chromeVerdict({ parity: 'PASS', chrome: 'FAIL 2/4' }).verdict, 'FAIL');
  assert.equal(chromeVerdict({ parity: 'FAIL 1/9', chrome: { verdict: 'PASS' } }).verdict, 'PASS');
  // deployed-gate's chrome.navDepth adds a row; parity's crops still count
  assert.equal(chromeVerdict({ parity: 'PASS', chrome: { navDepth: 'PASS' } }).verdict, 'PASS');
  assert.equal(chromeVerdict({ parity: 'PASS', chrome: { navDepth: 'n/a: the source header has no nav groups' } }).verdict, 'PASS');
  assert.equal(chromeVerdict({ parity: 'PASS', chrome: { navDepth: 'FAIL source 3 nav groups, delivered 0' } }).verdict, 'FAIL');
  assert.equal(chromeVerdict({ parity: 'PASS (n/a: header crop)', chrome: { navDepth: 'PASS' } }).verdict, 'NOT-RUN');
});
check('chromeVerdict: with both crops recorded (headerCrop, footerCrop) the header is judged on them, not on parity\'s page rows', () => {
  // r-d on the AstraZeneca preview: parity FAIL 1/11 on pixel@360 (page content), header and footer crops PASS.
  const chrome = { navDepth: 'n/a: the source header has no nav groups', headerCrop: 'PASS 2/2: @1440 1.12%, @360 0.00%', footerCrop: 'PASS 2/2: @1440 0.40%, @360 0.10%' };
  assert.equal(chromeVerdict({ parity: 'FAIL 1/11', chrome }).verdict, 'PASS');
  assert.doesNotMatch(chromeVerdict({ parity: 'FAIL 1/11', chrome }).detail, /deployed\.parity/);
  assert.equal(chromeVerdict({ parity: 'PASS', chrome: { ...chrome, headerCrop: 'FAIL 1/2: @360 2.40%' } }).verdict, 'FAIL');
  assert.equal(chromeVerdict({ parity: 'PASS', chrome: { ...chrome, footerCrop: 'not run: @360 n/a: the reskin page has no footer' } }).verdict, 'NOT-RUN');
  assert.equal(chromeVerdict({ parity: 'PASS', chrome: { ...chrome, navDepth: 'FAIL source 3 nav groups, delivered 0' } }).verdict, 'FAIL');
  // one crop alone is not the header and footer evidence: parity still judges
  assert.equal(chromeVerdict({ parity: 'FAIL 1/11', chrome: { navDepth: 'PASS', headerCrop: 'PASS 2/2: @1440 1.12%, @360 0.00%' } }).verdict, 'FAIL');
});
check('CLI: owner-only residuals, step10 header refusal for an agent, flag, delivery', () => {
  const root = mkdtempSync(join(tmpdir(), 'rl-'));
  const w = (rel, s) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), s); };
  const read = () => JSON.parse(readFileSync(join(root, 'stardust/reskin/ledger.json'), 'utf8'));
  w('stardust/state.json', JSON.stringify({ ...state, handsOff: true }));
  const res = (gate, ...extra) => run(['residual', 'login', '--gate', gate, '--cause', 'off by 3px', '--verdict', 'accepted', ...extra], root);
  const r1 = res('figma.geometry', '--by', 'hands-off'); assert.equal(r1.status, 1); assert.match(r1.stderr, /cannot be accepted/);
  assert.equal(res('figma.ramp').status, 1, 'no --by is not the user');
  const ch = res('deployed.chrome', '--by', 'hands-off'); assert.equal(ch.status, 1);
  assert.match(ch.stderr, /the owner's to accept.*a hands-off run does not wait for it/s, 'hands-off: record it and carry on');
  assert.equal(res('step10', '--by', 'hands-off').status, 1);
  assert.equal(res('font.unserved', '--by', 'hands-off').status, 0);
  const u = res('deployed.chrome', '--by', 'user'); assert.equal(u.status, 0, u.stderr);
  assert.equal(run(['residual', 'login', '--gate', 'figma.join', '--cause', 'x', '--verdict', 'needs-owner', '--by', 'hands-off'], root).status, 0);
  assert.deepEqual(read().pages.login.residuals.map((r) => [r.gate, r.verdict, r.by]), [['font.unserved', 'accepted', 'hands-off'], ['deployed.chrome', 'accepted', 'user'], ['figma.join', 'needs-owner', 'hands-off']]);

  const s10 = (header, ...extra) => run(['step10', 'login', '--eyeball', 'pass', '--cls', '0.01', '--header', header, ...extra], root);
  const h1 = s10('pass', '--by', 'hands-off'); assert.equal(h1.status, 1); assert.match(h1.stderr, /refused.*NOT-RUN.*no gates\.deployed/);
  assert.equal(s10('n/a: no header', '--by', 'hands-off').status, 1);
  assert.equal(s10('pass').status, 1, 'no --by in a handsOff run is the agent');
  const L = read(); L.pages.login.gates = { deployed: { parity: 'FAIL 1/9 header crop 4% > 2%' } }; w('stardust/reskin/ledger.json', JSON.stringify(L));
  assert.match(s10('pass', '--by', 'hands-off').stderr, /chrome evidence is FAIL/);
  const unres = s10('unresolved: header differs from donor', '--by', 'hands-off'); assert.equal(unres.status, 0, unres.stderr);
  assert.ok(read().pages.login.residuals.some((r) => r.gate === 'step10' && r.verdict === 'needs-owner'));
  assert.equal(s10('pass', '--by', 'user').status, 0, 'the user passes it');
  const L2 = read(); L2.pages.login.gates.deployed = { parity: 'PASS' }; w('stardust/reskin/ledger.json', JSON.stringify(L2));
  assert.equal(s10('pass', '--by', 'hands-off').status, 0, 'an agent may pass the header when the chrome evidence passes');

  // Figma failures cannot be accepted or covered by a fallback, even in hands-off.
  const fbk = (gate, ...extra) => run(['residual', 'login', '--gate', gate, '--cause', 'still fails', '--verdict', 'fallback', ...extra], root);
  assert.match(fbk('figma.join', '--note', 'x').stderr, /takes no fallback/);
  assert.match(fbk('deployed.chrome', '--note', 'x').stderr, /takes no fallback/);
  assert.match(fbk('figma.ramp').stderr, /takes no fallback/);
  const L3 = read(); L3.pages.login.gates.step10 = { ...L3.pages.login.gates.step10, attempts: 1 }; w('stardust/reskin/ledger.json', JSON.stringify(L3));
  assert.match(fbk('step10', '--note', 'finished on a failing eyeball').stderr, /step10 run twice/);
  assert.equal(s10('unresolved: header not measured', '--by', 'hands-off').status, 0);
  assert.equal(read().pages.login.gates.step10.attempts, 2);
  const f10 = fbk('step10', '--note', 'header unchecked after two runs', '--by', 'hands-off'); assert.equal(f10.status, 0, f10.stderr);
  assert.deepEqual(read().pages.login.residuals.filter((r) => r.gate === 'step10').map((r) => r.verdict), ['fallback'], 'replaces the needs-owner one');
  assert.equal(res('figma.ramp', '--by', 'user').status, 1);
  assert.equal(fbk('figma.ramp', '--note', 'source value for --heading-color').status, 1);
  assert.equal(fbk('exact', '--note', 'source text kept').status, 0);
  assert.equal(res('sanity.page', '--by', 'hands-off').status, 1, 'an agent never accepts its own page-sanity failure');
  assert.match(fbk('sanity.page', '--note', 'x').stderr, /takes no fallback/);
  w('stardust/state.json', JSON.stringify(state));
  assert.match(fbk('figma.ramp', '--note', 'x').stderr, /hands-off run/, 'not outside hands-off');
  w('stardust/state.json', JSON.stringify({ ...state, handsOff: true }));

  assert.equal(run(['flag', 'login'], root).status, 2);
  for (let i = 0; i < 2; i++) assert.equal(run(['flag', 'login', '--note', 'coverage.absent: color.accent'], root).status, 0);
  assert.equal(run(['flag', 'login', '--note', 'font fallback'], root).status, 0);
  assert.deepEqual(read().pages.login.flags, ['coverage.absent: color.accent', 'font fallback']);

  const d = (...a) => run(['delivery', ...a], root);
  assert.equal(d('--scope', 'archetypes-only', '--requested-by', 'user').status, 2, '--reason required');
  assert.equal(d('--scope', 'archetypes-only', '--reason', 'x').status, 2, '--requested-by required');
  assert.equal(d('--scope', 'subset', '--requested-by', 'user', '--reason', 'x').status, 2, 'subset needs --pages');
  assert.equal(d('--scope', 'full-site', '--pages', 'a', '--requested-by', 'user', '--reason', 'x').status, 2, '--pages with subset only');
  assert.equal(d('--scope', 'everything', '--requested-by', 'user', '--reason', 'x').status, 2);
  assert.equal(d('login', '--scope', 'full-site', '--requested-by', 'user', '--reason', 'x').status, 2, 'no slug');
  assert.equal(d('--requested-by', 'runner', '--reason', 'default').status, 0);
  assert.equal(read().delivery.scope, 'full-site');
  const ok = d('--scope', 'subset', '--pages', 'login, reg', '--requested-by', 'runner', '--reason', 'runner page cap 2'); assert.equal(ok.status, 0, ok.stderr);
  const { at, ...rest } = read().delivery; assert.match(at, /Z$/);
  assert.deepEqual(rest, { scope: 'subset', pages: ['login', 'reg'], requestedBy: 'runner', reason: 'runner page cap 2' });
  assert.equal(d('--scope', 'archetypes-only', '--requested-by', 'user', '--reason', '"just the archetypes"').status, 0);
  assert.equal(read().delivery.pages, undefined);
});

if (failed) { console.log(`\n${failed} check(s) failed`); process.exit(1); }
console.log('\nall checks passed');
