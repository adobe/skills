#!/usr/bin/env node
/**
 * skills/reskin/scripts/reskin-preflight.mjs — is a reskin project ready for `migrate`? Read-only.
 *
 * Reskin hands off to migrate through canon-from-reskin.mjs, not through prepare-migration: under
 * flow "reskin" the redesign cascade would resume at extract --prep / direct --prep and overwrite the
 * donor design context with a direction the donor never had. This check is the reskin
 * equivalent of prepare-migration's phase-complete test.
 *
 *   FAIL  state.json flow is "reskin"
 *   FAIL  every typed page's type has an approved (or migrated) archetype
 *   FAIL  canon/canon.css exists and its first block is :root (migrate strict 1)
 *   FAIL  canon-tokens: every custom property canon.css reads without a fallback is defined — in canon.css
 *         (its merged :root or any rule), in a style attribute of the canon markup, or one of
 *         stream-render's MARKUP_VARS; WARN for undefined ones read only with a fallback
 *   FAIL  design/DESIGN.md exists and stardust/migration.json canon was written by the bridge (not by direct)
 *   FAIL  stardust/migration.json canon.files match the canon files on disk (no hand edit, no overwrite)
 *   FAIL  direction.md carries an "## Active" direction
 *   FAIL  dynamic-features.md exists and every feature row has a disposition
 *   FAIL  every module a typed page's mapping uses has a canon skeleton (stardust/migration.json modules)
 *   FAIL  vocabulary: every reskin/donor-modules.md module is built before scaling (vocabulary-check.mjs, no
 *         --library / --render; a feature or style needs its tagged code, a why alone is not a build)
 *   FAIL  no agent approval outside hands-off (approvedBy hands-off/autopilot/agent needs state.handsOff and "hands-off")
 *   FAIL  the reskin predicate: each type's archetype is gated in reskin/ledger.json (reskin-ledger.mjs) —
 *         its deployed evidence's codeStamp still the project's code (deployed-gate stamp) —
 *         gates PASS or residual accepted, no open residual, eyeball pass, prototype unchanged, M2 figma/deployed families PASS when recorded
 *   WARN  migrated pages whose migrate output has no passing sibling gate (reskin-ledger.mjs record --stage migrated);
 *         with --publish, FAIL for each migrated page the publish rule refuses (contracts.mjs reskinPublishable: its
 *         own sibling gate gated AND its type's archetype gated), WARN for a held one (it stays unpublished)
 *   WARN  deployed-coverage: a type whose migrated pages with preview-deployed evidence (ledger
 *         pages.<slug>.gates.deployed or migratedGates.deployed, regime preview) number fewer than max(2, ceil(10% of
 *         them)) — all of them when the type has fewer than 2 migrated pages; FAIL with --publish
 *   FAIL  figma-inputs: a reskin/figma-type/<slug>.css or figma-checks/<slug>.json written for slots that now hold
 *         other content (figma-gate/fingerprint.mjs: a re-scoped capture renumbers slots); WARN for one without slot
 *         fingerprints (no CSS fingerprints, no <slug>.slots.json stamp)
 *   WARN  pages without a type (migrate renders them Path A, never from an archetype)
 *   WARN  stale pages (re-approve / re-migrate them, or migrate stale output knowingly)
 *   WARN  feature rows still awaiting an owner decision
 *   LEFT  hands-off only (state.json handsOff): a failing gate covered by an open needs-owner/blocked residual, that
 *         residual, a type whose page waits for the owner's approval, and a gated sibling behind such an archetype —
 *         printed "left: …", never FAIL, so the run goes on and ends incomplete (handoff.md § Run end)
 *
 * Usage: node reskin-preflight.mjs [--dir stardust] [--root .] [--json] [--publish]
 * --publish: handoff step 8, after the sibling gates and before deploy / rollout publish anything.
 * Writes nothing. Exit: 0 ready (warnings allowed), 1 not ready, 2 usage.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { codeStamp } from './deployed/stamp.mjs';
import { checkChecks, cssFingerprints, slotFingerprints, staleList, staleSlots } from './figma-gate/fingerprint.mjs';
import { WAITING, fallbackGate, gateVerdicts, openGates, passing, residualAccepted, residualCovers, residualRetired, waitingOnly, waitingReason } from './reskin-ledger.mjs';
import { MARKUP_VARS } from './stream-render.mjs';
import { checkVocabulary, parseModulesMd, projectBlocks, projectFiles } from './vocabulary-check.mjs';

// The publish rule is shared with rollout and deploy (contracts.mjs, lib/publish.mjs): the plugin tree or the Setup step 7 copy.
const CONTRACTS = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!CONTRACTS) {
  console.error('reskin-preflight: contracts.mjs not found (looked in ../../stardust/scripts/ and ../stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
  process.exit(1);
}
const { reskinPublishable } = await import(CONTRACTS.href);

const HELP = `usage: node reskin-preflight.mjs [--dir stardust] [--root .] [--json] [--publish]

Read-only readiness check for migrating a reskin project: flow, approved archetypes per type, canon,
donor design/, direction, dynamic features, stale pages. Under flow "reskin" never run
prepare-migration or direct — run canon-from-reskin.mjs, then this, then migrate.
--publish (before deploy / rollout): every migrated page publishable (own sibling gate and its type's
archetype gated; a held page warns and stays unpublished) and the deployed leg's coverage met, else FAIL.
Hands-off (state.json handsOff): an item waiting for the owner prints as "left: …", not FAIL; the run ends incomplete.
Exit 0 ready (warnings allowed), 1 not ready, 2 usage.`;

const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
// Share of a type's migrated pages the deployed leg should cover (at least 2, or all of them below 2).
export const DEPLOYED_SHARE = 0.1;

// Token completeness of canon.css: the custom properties it reads (var(--x) / var(--x, fallback)) that
// nothing defines — no declaration in canon.css (its :root, or any rule), no `--x:` in a style attribute
// of the canon markup (header/footer/module skeletons, `markup`), not one of the renderer's MARKUP_VARS.
// Returns { missing: names read without a fallback, soft: names read only with one }. Pure.
export function canonTokenGaps(css, markup = []) {
  const src = String(css || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const defined = new Set(MARKUP_VARS);
  for (const m of src.matchAll(/(?:^|[{;\s])(--[\w-]+)\s*:/g)) defined.add(m[1]);
  for (const m of src.matchAll(/@property\s+(--[\w-]+)/g)) defined.add(m[1]);
  for (const html of markup) {
    for (const a of String(html || '').matchAll(/\bstyle\s*=\s*(?:"([^"]*)"|'([^']*)')/gi)) {
      for (const m of (a[1] ?? a[2]).matchAll(/(?:^|;)\s*(--[\w-]+)\s*:/g)) defined.add(m[1]);
    }
  }
  const bare = new Set(); const withFallback = new Set();
  for (const m of src.matchAll(/var\(\s*(--[\w-]+)\s*(,)?/g)) if (!defined.has(m[1])) (m[2] ? withFallback : bare).add(m[1]);
  return { missing: [...bare].sort(), soft: [...withFallback].filter((n) => !bare.has(n)).sort() };
}

// Pure over a file reader: read(rel) → string | null. Returns [{ level: 'ok'|'fail'|'warn', check, detail }].
// stamp(): the project's current code stamp (deployed/stamp.mjs codeStamp of the parent of dir), or null to skip the check.
// publish: the check handoff step 8 runs before deploy/rollout — sibling-gates and deployed-coverage FAIL instead of WARN.
// blocks / files: the project's block names and its scripts/ blocks/ styles/ paths, for the vocabulary check.
export function preflight(read, { dir = 'stardust', stamp = null, publish = false, blocks = [], files = [] } = {}) {
  const out = [];
  const ok = (check, detail = '') => out.push({ level: 'ok', check, detail });
  const fail = (check, detail) => out.push({ level: 'fail', check, detail });
  const warn = (check, detail) => out.push({ level: 'warn', check, detail });
  // Hands-off (handoff.md § Run end): an item waiting for the owner is listed as left, not failed; the run goes on.
  const left = (check, detail) => out.push({ level: 'left', check, detail });
  const json = (rel) => { const s = read(rel); if (s == null) return undefined; try { return JSON.parse(s); } catch { return null; } };

  const state = json(`${dir}/state.json`);
  if (!state || !Array.isArray(state.pages)) { fail('state', `${dir}/state.json ${state === undefined ? 'is missing' : 'is not valid state'}`); return out; }
  if (state.flow === 'reskin') ok('flow', 'reskin');
  else fail('flow', `flow is ${state.flow ? `"${state.flow}"` : 'unset'}; this check is for reskin projects (prepare-migration owns redesign, replica owns replica)`);

  const types = new Map();
  for (const p of state.pages) if (p.type) { if (!types.has(p.type)) types.set(p.type, []); types.get(p.type).push(p); }
  const ledger = json(`${dir}/reskin/ledger.json`);
  const handsOff = state.handsOff === true;
  const waits = (slug) => { const e = ledger?.pages?.[slug]; return !!e?.gates && waitingOnly(e.gates, e.residuals || []); };
  const allMissing = [...types].filter(([, ps]) => !ps.some((p) => p.status === 'approved' || p.status === 'migrated'));
  // Hands-off: a type whose approval the agent was refused because its page waits for the owner.
  const waitingTypes = handsOff ? allMissing.filter(([, ps]) => ps.some((p) => waits(p.slug))) : [];
  const missing = allMissing.filter((m) => !waitingTypes.includes(m));
  const checked = [...types].filter(([t]) => !allMissing.some(([m]) => m === t));
  if (!types.size) fail('archetypes', 'no page has a type: classify pages before migrating');
  else if (missing.length) fail('archetypes', `no approved archetype for ${missing.map(([t, ps]) => `${t} (${ps.map((p) => p.slug).join(', ')})`).join('; ')} — approve one page per type with state.mjs advance --to approved`);
  else {
    const handoff = ledger?.handoff || {};
    if (checked.length) ok('archetypes', checked.map(([t, ps]) => `${t}: ${handoff[t]?.archetype || ps.find((p) => p.status === 'approved' || p.status === 'migrated').slug}`).join(', '));
    for (const [, ps] of waitingTypes) {
      const p = ps.find((q) => waits(q.slug)); const e = ledger.pages[p.slug];
      left('archetypes', `${p.slug} approval — waits for the owner: ${openGates(e.gates, e.residuals || []).map((g) => `${g.gate} ${g.verdict}`).join(', ')}`);
    }
  }
  // D3: `approved` is the user's approval; an agent may approve only under hands-off (approvedBy "hands-off").
  const AGENT = new Set(['hands-off', 'autopilot', 'agent', 'auto', 'auto-mode']);
  const approvals = state.pages.flatMap((p) => (p.history || []).filter((h) => h.status === 'approved').slice(-1).map((h) => ({ slug: p.slug, by: h.approvedBy })));
  const agentApproved = approvals.filter((a) => a.by && AGENT.has(String(a.by).toLowerCase()) && !(state.handsOff === true && a.by === 'hands-off'));
  if (agentApproved.length) fail('approval', `agent approval outside hands-off: ${agentApproved.map((a) => `${a.slug} (by ${a.by})`).join(', ')} — the user approves, or the run is hands-off (state.json handsOff: true) and the approval is --by hands-off`);
  else if (approvals.length) ok('approval', `${approvals.length} approval(s): ${[...new Set(approvals.map((a) => a.by || 'user'))].join(', ')}`);

  // The flow: reskin predicate (spec § 4.6): each type's archetype is gated in reskin/ledger.json —
  // every gate PASS or a residual accepted (or a hands-off fallback), no needs-owner/blocked residual on a gate still failing
  // (one whose gates all pass now is retired), the eyeball recorded and
  // passing, the recorded prototype still the file on disk, and M2's gates.figma / gates.deployed families PASS
  // (or a residual accepted; never deployed.sanity) when recorded. Hands-off: a failing gate covered by an open
  // needs-owner/blocked residual, and that residual, are left for the owner; any other failure still fails.
  if (types.size && !missing.length) {
    if (!ledger) fail('archetype-gates', `${dir}/reskin/ledger.json ${ledger === undefined ? 'is missing' : 'is not valid JSON'} — run reskin-ledger.mjs record <archetype> after the Phase 5 gates`);
    else {
      const problems = []; const good = [];
      for (const [t, ps] of checked) {
        const a = ledger.handoff?.[t]?.archetype || ps.find((p) => p.status === 'approved' || p.status === 'migrated').slug;
        const e = ledger.pages?.[a]; const page = state.pages.find((p) => p.slug === a);
        if (!e || !ledger.handoff?.[t]) { problems.push(`${t}/${a}: not recorded (reskin-ledger.mjs record ${a})`); continue; }
        const accepted = (g) => residualAccepted(e.residuals || [], g);
        // reskin's gates plus M2's fragments (gates.figma B0/B1/B3, gates.deployed A1–A5 + its figma re-run)
        // A residual is retired by either stage's evidence: the prototype gates or the sibling gate on migrate's output.
        const open = (e.residuals || []).filter((r) => r.verdict !== 'accepted' && !(r.verdict === 'fallback' && fallbackGate(r.gate)) && !residualRetired(e.gates, r) && !residualRetired(e.migratedGates, r));
        const owners = handsOff ? open.filter((r) => WAITING.includes(r.verdict)) : [];
        const failing = gateVerdicts(e.gates).filter((v) => !passing(v.verdict) && !accepted(v.gate));
        const bad = failing.filter((v) => !owners.some((r) => residualCovers(r, v.gate))).map((v) => `${v.gate} ${v.verdict}`);
        if ((e.status !== 'gated' && !(failing.length && !bad.length && owners.length)) || bad.length) problems.push(`${t}/${a}: ${bad.join(', ') || e.status}`);
        const rest = open.filter((r) => !owners.includes(r));
        if (rest.length) problems.push(`${t}/${a}: residual(s) ${rest.map((r) => `${r.gate} ${r.verdict}`).join(', ')}`);
        for (const r of owners) left('archetype-gates', `${a} ${r.gate || r.class} — ${r.verdict}: ${r.cause || r.note || 'no cause recorded'}`);
        if (!e.eyeball) problems.push(`${t}/${a}: no eyeball verdict (reskin-ledger.mjs eyeball ${a} --verdict pass|fail)`);
        else if (e.eyeball.verdict !== 'pass') problems.push(`${t}/${a}: eyeball ${e.eyeball.verdict}`);
        const proto = page?.prototypePath && read(page.prototypePath);
        if (proto != null && e.prototypeSha && sha(proto) !== e.prototypeSha) problems.push(`${t}/${a}: prototype changed since it was recorded — re-run the gates and reskin-ledger.mjs record ${a}`);
        // M2a evidence stamps the EDS code it measured; a block/CSS/script change after it makes the evidence stale.
        const was = e.gates?.deployed?.codeStamp; const now = was && stamp ? stamp() : null;
        if (now && now !== was) problems.push(`${t}/${a}: deployed evidence is stale (EDS code changed after the preview run: stamp ${was}, now ${now}) — re-run deployed-gate all --page ${a} and reskin-ledger.mjs record ${a}`);
        if (!problems.some((x) => x.startsWith(`${t}/`)) && !owners.length) good.push(`${t}: ${a}`);
      }
      if (problems.length) fail('archetype-gates', problems.join('; '));
      else if (good.length) ok('archetype-gates', good.join(', '));
    }
  }
  if (publish) {
    // The publish rule (lib/publish.mjs): own sibling gate gated AND the type's archetype gated. A held page stays
    // unpublished and is the owner's (WARN); any other unpublishable migrated page blocks the publish step.
    // previewPending: a page's own preview evidence is written by reskin-publish when it uploads the page, after this
    // check; requiring it here fails every page of a Figma run before its first upload.
    const revision = stamp?.();
    const blocked = state.pages.filter((p) => p.status === 'migrated').map((p) => ({ slug: p.slug, ...reskinPublishable(ledger ?? null, state, p.slug, { codeStamp: revision, previewPending: true }) })).filter((r) => !r.ok);
    const held = blocked.filter((r) => ledger?.pages?.[r.slug]?.migratedStatus === 'held');
    // Hands-off: a page whose own sibling gate is gated and whose only blocker is an archetype waiting for the owner.
    const ARCH = /^(no archetype for type|archetype \S+ (of type .* is |needs passing))/;
    const waiting = handsOff ? blocked.filter((r) => ledger?.pages?.[r.slug]?.migratedStatus === 'gated' && ARCH.test(r.reason)).map((r) => ({ ...r, why: waitingReason(ledger, state, r.slug) })).filter((r) => r.why) : [];
    const open = blocked.filter((r) => !held.includes(r) && !waiting.some((w) => w.slug === r.slug));
    if (open.length) fail('sibling-gates', `${open.length} migrated page(s) not publishable: ${open.map((r) => `${r.slug}: ${r.reason}`).join('; ')} — fix and re-gate them (reskin/gates/<slug>/migrated/, reskin-ledger.mjs record <slug> --stage migrated) until each is gated or held`);
    if (held.length) warn('sibling-gates', `${held.length} held page(s) stay unpublished, the owner's: ${held.map((r) => `${r.slug}: ${r.reason}`).join('; ')}`);
    for (const w of waiting) left('sibling-gates', `${w.slug} unpublished — ${w.why}`);
    if (!blocked.length && state.pages.some((p) => p.status === 'migrated')) ok('sibling-gates', 'every migrated page is publishable');
  } else {
    const ungated = state.pages.filter((p) => p.status === 'migrated' && ledger?.pages?.[p.slug]?.migratedStatus !== 'gated');
    if (ungated.length) warn('sibling-gates', `migrated page(s) without a passing gate on migrate's output: ${ungated.map((p) => p.slug).join(', ')} — gate them (reskin/gates/<slug>/migrated/) and reskin-ledger.mjs record <slug> --stage migrated`);
  }

  // Deployed-leg coverage (A2): per type, the migrated pages with preview evidence in the ledger
  // (pages.<slug>.gates.deployed or, a sibling's, migratedGates.deployed, regime preview) against max(2, ceil(10%)) of
  // them (all of them below 2). WARN; FAIL with publish.
  for (const [t, ps] of types) {
    const migrated = ps.filter((p) => p.status === 'migrated');
    if (!migrated.length) continue;
    const need = Math.min(migrated.length, Math.max(2, Math.ceil(migrated.length * DEPLOYED_SHARE)));
    const without = migrated.filter((p) => { const e = ledger?.pages?.[p.slug]; return (e?.gates?.deployed ?? e?.migratedGates?.deployed)?.regime !== 'preview'; });
    const have = migrated.length - without.length;
    if (have < need) (publish ? fail : warn)('deployed-coverage', `${t}: ${have} of ${migrated.length} migrated page(s) have preview-deployed evidence, want ${need} — run the deployed leg (reference/deployed-leg.md: deployed-gate.mjs all --page <slug>, then reskin-ledger.mjs record <slug> [--stage migrated]) on ${need - have} more, e.g. ${without.slice(0, need - have).map((p) => p.slug).join(', ')}`);
  }

  // Per-slot Figma inputs (figma-gate/fingerprint.mjs): the type CSS and the checks file are keyed by slot id, and a
  // re-scoped capture renumbers slots. One written for slots that now hold other content is a FAIL naming them; one
  // that records no fingerprints (written before them) is a WARN — it may style or measure other content.
  {
    const stale = []; const unverified = []; let current = 0;
    for (const p of state.pages) {
      const css = read(`${dir}/reskin/figma-type/${p.slug}.css`);
      const checks = json(`${dir}/reskin/figma-checks/${p.slug}.json`);
      if (css == null && checks === undefined) continue;
      const model = json(`${dir}/reskin/content-model/${p.slug}/content-model.json`);
      if (!model) continue;
      const now = slotFingerprints(model);
      if (css != null) {
        const recorded = cssFingerprints(css);
        const off = recorded ? staleSlots(recorded, now) : null;
        if (!recorded) unverified.push(`${p.slug} type CSS (re-run figma-gate.mjs type-css --page ${p.slug})`);
        else if (off.length) stale.push(`${dir}/reskin/figma-type/${p.slug}.css: ${staleList(off)}`);
        else current += 1;
      }
      if (checks) {
        const stamp = json(`${dir}/reskin/figma-checks/${p.slug}.slots.json`);
        const off = stamp ? checkChecks(checks, stamp, now).stale : null;
        if (!stamp) unverified.push(`${p.slug} checks file (no ${p.slug}.slots.json: figma-gate.mjs all records it)`);
        else if (off.length) stale.push(`${dir}/reskin/figma-checks/${p.slug}.json: ${staleList(off)}`);
        else current += 1;
      }
    }
    if (stale.length) fail('figma-inputs', `written for other content (the capture's slots changed): ${stale.join('; ')} — regenerate the checks file for the current content model and mapping, then re-run figma-gate.mjs type-css`);
    if (unverified.length) warn('figma-inputs', `no slot fingerprints, so a re-scoped capture could leave them on other slots: ${unverified.join('; ')}`);
    if (!stale.length && current) ok('figma-inputs', `${current} Figma input file(s) match their slots`);
  }

  const untyped = state.pages.filter((p) => !p.type);
  if (untyped.length) warn('untyped', `${untyped.map((p) => p.slug).join(', ')} — migrate renders untyped pages Path A`);

  const css = read(`${dir}/canon/canon.css`);
  if (css == null) fail('canon', `${dir}/canon/canon.css is missing — run canon-from-reskin.mjs <archetype>`);
  else if (!/^\s*:root\s*\{/.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))) fail('canon', `${dir}/canon/canon.css does not open with :root (migrate strict 1)`);
  else ok('canon', `${dir}/canon/canon.css opens with :root`);

  const migration = json(`${dir}/migration.json`);
  // The target design context is the donor's, copied by the bridge; the canon record names its writer.
  if (read('design/DESIGN.md') == null) fail('design', 'design/DESIGN.md is missing — run canon-from-reskin.mjs (it copies the donor design context)');
  else if (migration?.canon?.generatedBy === 'stardust:reskin/canon-from-reskin') ok('design', 'design/ is the donor\'s, written by the bridge');
  else fail('design', `${dir}/migration.json canon was ${migration?.canon?.generatedBy ? `written by ${migration.canon.generatedBy}` : 'not written by the bridge'} (direct / prototype --prep?); re-run canon-from-reskin.mjs`);
  {
    const files = migration?.canon?.files;
    if (!files) fail('canon-record', `${dir}/migration.json has no canon.files — run canon-from-reskin.mjs`);
    else {
      const drift = Object.entries(files).filter(([, f]) => { const s = read(f.path); return s == null || sha(s) !== f.sha; }).map(([k]) => k);
      if (drift.length) fail('canon-record', `canon file(s) differ from migration.json: ${drift.join(', ')} — re-run canon-from-reskin.mjs --force`);
      else ok('canon-record', `${Object.keys(files).length} canon file(s) match`);
    }
  }

  // Every custom property canon.css reads must be defined where migrate's pages get it: canon.css (its
  // merged :root) or the canon markup. Without a fallback an undefined one is a FAIL — migrate renders the
  // siblings without it; with a fallback it is a WARN (the sibling takes the literal, not the donor value).
  if (css != null && /^\s*:root\s*\{/.test(css.replace(/\/\*[\s\S]*?\*\//g, ''))) {
    const markup = [
      ...Object.entries(migration?.canon?.files || {}).filter(([k]) => k !== 'css').map(([, f]) => f?.path),
      ...(migration?.modules || []).map((m) => m.canonicalRendering?.path),
    ].filter(Boolean).map((p) => read(p)).filter((s) => s != null);
    const { missing: undef, soft } = canonTokenGaps(css, markup);
    if (undef.length) fail('canon-tokens', `${dir}/canon/canon.css reads ${undef.length} custom propert${undef.length === 1 ? 'y' : 'ies'} defined nowhere, without a fallback: ${undef.join(', ')} — re-run canon-from-reskin.mjs --force (it merges every :root block of the archetype into canon.css's :root)`);
    else ok('canon-tokens', `${dir}/canon/canon.css defines every custom property it reads without a fallback`);
    if (soft.length) warn('canon-tokens', `${dir}/canon/canon.css reads ${soft.length} custom propert${soft.length === 1 ? 'y' : 'ies'} defined nowhere, only with a fallback (the fallback renders): ${soft.join(', ')}`);
  }

  const direction = read(`${dir}/direction.md`);
  if (direction == null || !/^##\s+Active\b/m.test(direction)) fail('direction', `${dir}/direction.md has no "## Active" direction — run canon-from-reskin.mjs`);
  else ok('direction', 'active');

  const dyn = read(`${dir}/dynamic-features.md`);
  if (dyn == null) fail('dynamics', `${dir}/dynamic-features.md is missing — run canon-from-reskin.mjs (or dynamics-detect)`);
  else {
    const header = dyn.split('\n').find((l) => /^\|\s*#\s*\|/.test(l));
    const cols = header ? header.split('|').map((c) => c.trim()) : [];
    const di = cols.indexOf('disposition'); const si = cols.indexOf('status');
    const rows = dyn.split('\n').filter((l) => /^\|\s*\d+\s*\|/.test(l)).map((l) => l.split('|').map((c) => c.trim()));
    const bare = rows.filter((r) => di < 0 || !r[di] || r[di] === '–');
    if (bare.length) fail('dynamics', `${bare.length} feature row(s) without a disposition`);
    else ok('dynamics', `${rows.length} feature row(s) with dispositions`);
    const waiting = rows.filter((r) => si > -1 && /awaiting/i.test(r[si] || ''));
    if (waiting.length) warn('dynamics-owner', `${waiting.length} feature row(s) await an owner decision (${waiting.map((r) => r[2]).join(', ')})`);
  }

  const stale = state.pages.filter((p) => p.stale);
  if (stale.length) warn('stale', stale.map((p) => `${p.slug}: ${p.staleReason || 'stale'}`).join('; '));

  // Every module a typed page's mapping uses needs a canon skeleton, or migrate has nothing to render it with.
  const mapping = json(`${dir}/reskin/mapping.json`);
  if (mapping && migration) {
    const canonMods = new Set((migration.modules || []).filter((m) => m.canonicalRendering?.path && read(m.canonicalRendering.path) != null).map((m) => m.id));
    const typed = new Set(state.pages.filter((p) => p.type).map((p) => p.slug));
    const used = new Map();
    for (const [ps, pm] of Object.entries(mapping.pages || {})) {
      if (!typed.has(ps)) continue;
      for (const m of Object.values(pm?.slots || {})) if (m?.module) { if (!used.has(m.module)) used.set(m.module, new Set()); used.get(m.module).add(ps); }
    }
    const gaps = [...used].filter(([id]) => !canonMods.has(id));
    if (gaps.length) fail('canon-modules', `mapped module(s) with no canon skeleton: ${gaps.map(([id, ps]) => `${id} (${[...ps].join(', ')})`).join('; ')} — re-run canon-from-reskin.mjs --force, which renders each from a page that maps it; never remap the slots to another module to pass`);
    else if (used.size) ok('canon-modules', `${used.size} mapped module(s) have canon skeletons`);
  }
  // The whole donor vocabulary is built before scaling (reference/vocabulary.md), used by a page or not.
  const modulesMd = read(`${dir}/reskin/donor-modules.md`);
  const vocab = modulesMd == null ? null : checkVocabulary(parseModulesMd(modulesMd), read, { blocks, files });
  const unbuilt = (vocab || []).filter((r) => r.verdict === 'FAIL');
  if (!vocab) fail('vocabulary', `${dir}/reskin/donor-modules.md is missing — reskin Phase 1 writes it`);
  else if (!vocab.length) fail('vocabulary', `${dir}/reskin/donor-modules.md has no module table`);
  else if (unbuilt.length) fail('vocabulary', `${unbuilt.length} of ${vocab.length} donor module(s) not built: ${unbuilt.map((r) => `${r.id} ${r.name} → ${r.why}`).join('; ')} — build every one (reference/vocabulary.md) until vocabulary-check.mjs exits 0`);
  else ok('vocabulary', `${vocab.length} donor module(s) built`);
  return out;
}

function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(HELP); return 0; }
  const o = { dir: 'stardust', root: '.', json: false, publish: false };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--json') o.json = true;
    else if (a === '--publish') o.publish = true;
    else if (a === '--dir' || a === '--root') { const v = argv[++i]; if (!v || v.startsWith('--')) { console.error(`usage error: ${a} needs a value\n\n${HELP}`); return 2; } o[a.slice(2)] = v; } else { console.error(`usage error: unexpected ${a}\n\n${HELP}`); return 2; }
  }
  const root = resolve(o.root);
  const read = (rel) => { const f = join(root, rel); return existsSync(f) ? readFileSync(f, 'utf8') : null; };
  const res = preflight(read, { dir: o.dir, stamp: () => codeStamp(dirname(resolve(o.dir))), publish: o.publish, blocks: projectBlocks(root), files: projectFiles(root) });
  const fails = res.filter((r) => r.level === 'fail').length;
  const owed = res.filter((r) => r.level === 'left').length;
  if (o.json) console.log(JSON.stringify({ ready: !fails, ...(owed ? { incomplete: true } : {}), checks: res }, null, 2));
  else {
    for (const r of res) console.log(r.level === 'left' ? `left: ${r.detail}` : `${r.level.toUpperCase().padEnd(4)} ${r.check.padEnd(14)} ${r.detail}`);
    if (owed && !fails) console.log(`\nready (hands-off): ${owed} item(s) wait for the owner and stay unpublished; the run ends incomplete (reference/handoff.md § Run end).`);
    else if (o.publish) console.log(fails ? `\nnot ready to publish: ${fails} failing check(s). Deploy and rollout publish no page until this exits 0.` : '\nready to publish: deploy / rollout the publishable pages (held pages stay unpublished).');
    else console.log(fails ? `\nnot ready: ${fails} failing check(s). Do not run prepare-migration or direct under flow "reskin".` : '\nready: run migrate render (warnings above are informational).');
  }
  return fails ? 1 : 0;
}

function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && safeRealpath(fileURLToPath(import.meta.url)) === safeRealpath(process.argv[1])) process.exit(main(process.argv.slice(2)));
