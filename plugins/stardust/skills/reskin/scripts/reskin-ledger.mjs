#!/usr/bin/env node
/**
 * skills/reskin/scripts/reskin-ledger.mjs — writes stardust/reskin/ledger.json from evidence, never by hand.
 *
 * The ledger is what reskin-preflight (the flow: reskin predicate) and migrate (the handoff gates it
 * merges into each sidecar) read. Gate verdicts come from the gate reports ("**Overall: PASS|FAIL**"),
 * the mobile-adapt audit is computed (static) or run (prototype's mobile-nav-audit.mjs, runtime), and
 * only the human judgments — the side-by-side eyeball and residual verdicts — are entered.
 *
 *   record <slug> [--stage prototype|migrated]
 *       prototype (default): reads <dir>/reskin/gates/<slug>/{dom-equality,slot-coverage,donor-probe,parity-gate}.md
 *       (or reskin/reports/<slug>-{content-gate,slot-coverage,donor-probe}.md), checks the page's
 *       prototype for the mobile-adapt static rules and runs <dir>/scripts/prototype/mobile-nav-audit.mjs
 *       on it. Sets pages[slug] = { status: gated|failing, gates, prototypeSha, … }. An approved or
 *       migrated page also lands in handoff.<type>.gates.<slug> (PASS gates only, migrate's input), and
 *       the type's first approved page becomes handoff.<type>.archetype with its tier record (D4: the
 *       gates it passed and the prototype gates reskin waives).
 *       M2 evidence: <dir>/.work/reskin/gates/<slug>/figma/summary.json (M2b figma-gate all, local) and
 *       …/deployed/summary.json (M2a deployed-gate all, preview) — their ledgerFragment becomes gates.figma /
 *       gates.deployed; without fresh evidence a fragment already in the ledger is kept. A Figma donor
 *       (reskin/curation-rules.json) with scripts/reskin/figma-gate.mjs installed and no figma fragment
 *       records figma.* NOT-RUN. Blocking: figma join/geometry/ramp; deployed content/tokens/parity/
 *       sanity/inherited and its figma re-run. A figma fragment of "NOT CHECKED 0/0" (no checks: every
 *       section out-of-kit) records NOT-CHECKED, shown but not blocking. A deployed.sanity residual is never accepted (M2a D7).
 *       migrated: reads <dir>/reskin/gates/<slug>/migrated/{dom-equality,slot-coverage,donor-probe,parity-gate,page-sanity}.md
 *       — the sibling gate on migrate's output — plus …/deployed/summary.json (its preview evidence) into
 *       pages[slug].migratedGates and handoff.<type>.siblings.<slug>. No residual waives dom-equality,
 *       slot-coverage or page sanity there. Each record is a round in migratedRounds: the first, a fix, or a
 *       free confirm (PASS after PASS); unchanged report files replace the last round. A FAIL after
 *       MIGRATED_FIX_ROUNDS (5) fix rounds, or a fix round whose failing reports are unchanged, sets
 *       migratedStatus held (migratedHeld { reason }): the page stays unpublished, the owner's. A held page
 *       records only a PASS (which makes it gated); a FAIL on it is refused, unless the gate code changed since
 *       (gateCodeStamp over GATE_SCRIPTS, kept on each round): that round is a re-gate, which releases the hold
 *       and restarts the fix budget. A record drops migratedPreview.
 *       Preview evidence (applyPreview, written by reskin-publish on each Figma sibling's own upload): migratedPreview
 *       { verdict, codeStamp, contentSha, url, detail, at } and a round on gate `preview` — a FAIL is a fix round
 *       and leaves the page failing; the same failing checks again after a fix hold it.
 *   eyeball <slug> --verdict pass|fail [--note "…"]     the side-by-side donor judgment (Phase 5)
 *   step10 <slug> --eyeball <v> --cls <n> --header <v> [--note "…"] [--by <who>]
 *       deploy's Step 10 receipts on the preview (reference/deployed-leg.md § The ledger) → gates.step10
 *       { eyeball, cls, header, verdict, note, by, at }: eyeball pass|fail, cls the measured CLS (< 0.1
 *       passes), header pass|fail|"n/a: <why>" (--header-toggle is an alias); any of them may be
 *       "unresolved: <why>" — NOT-RUN, plus a needs-owner residual on step10 (a header other than pass adds
 *       one too). verdict FAIL beats NOT-RUN beats PASS. `record` keeps an existing gates.step10. An agent
 *       (--by hands-off|autopilot|agent, or no --by in a handsOff run) passing the header (pass or n/a) is
 *       refused unless the page's gates.deployed shows the chrome PASS.
 *   residual <slug> --gate <g> --cause <c> --verdict accepted|needs-owner|blocked|fallback [--note "…"] [--by <who>]
 *       accepted on an owner-only gate (AGENT_NEVER_ACCEPTS, or chrome/header/footer) needs --by user. A
 *       hands-off run records it needs-owner and does not wait: it ends incomplete, and rollout's done-check
 *       lists it (exports openResiduals, waitingOnly, waitingReason, leftForOwner).
 *       fallback: a hands-off run's exact or step10 (after step10 ran twice), --note required; never a Figma gate.
 *   flag <slug> --note "<text>"                          appends to pages[slug].flags (deduped)
 *   delivery --scope full-site|archetypes-only|subset [--pages a,b] --requested-by user|runner --reason "<why>"
 *       → ledger.delivery { scope, pages?, requestedBy, reason, at } (default scope full-site; pages for subset
 *       only). requestedBy user: the user asked in words (reason quotes them); runner: the hosting runner
 *       imposed it (a page cap), reason names the setting.
 *   show [<slug>]
 *
 * Exit 0 ok, 1 refused (missing page, report or prototype; a FAIL on a held page), 2 usage, 3 the page is now held.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `usage: node reskin-ledger.mjs <command> [args] [--dir stardust]

Writes stardust/reskin/ledger.json from evidence (gate reports, the mobile-adapt audit) plus the two
human judgments. reskin-preflight and migrate read it.

  record <slug> [--stage prototype|migrated]   gate verdicts → pages[slug], handoff.<type>
      migrated: the sibling gate (content gates + page-sanity.md, no waivers, preview evidence if any);
      held after 5 fix rounds still failing, or a fix round that changed nothing (exit 3)
  eyeball <slug> --verdict pass|fail [--note "…"]
  step10 <slug> --eyeball pass|fail --cls <n> --header pass|fail|"n/a: <why>" [--note "…"] [--by <who>]
      deploy's Step 10 receipts → gates.step10 (CLS < 0.1 passes; any value may be "unresolved: <why>",
      which records NOT-RUN and a needs-owner residual); --header-toggle is an alias of --header
      An agent passing the header (pass or n/a) needs gates.deployed to show the chrome PASS; a header
      other than pass adds a needs-owner residual on step10.
  residual <slug> --gate <g> --cause <c> --verdict accepted|needs-owner|blocked|fallback [--note "…"] [--by <who>]
      figma.join|geometry|ramp, exact, step10 and chrome/header/footer gates are the owner's: an agent
      records --verdict needs-owner; only --by user accepts. deployed.sanity is never accepted.
      A hands-off run does not wait for the owner: it ends incomplete and done-check lists what is left.
      fallback (hands-off runs only; exact or step10; --note says what was used; step10 after a
      second step10 run) covers the gate and is listed in the handoff.
  flag <slug> --note "<text>"                  appends to pages[slug].flags (identical text once)
  delivery --scope full-site|archetypes-only|subset [--pages a,b] --requested-by user|runner --reason "<why>"
      → ledger.delivery { scope, pages?, requestedBy, reason, at }; --pages with subset only. reason: the
      user's words, or the runner setting that capped it (runner = imposed by the hosting runner, not the user)
  show [<slug>]

Exit 0 ok, 1 refused, 2 usage, 3 held.`;

export const GATE_FILES = {
  'reskin-dom-equality': ['dom-equality.md', '-content-gate.md'],
  'reskin-slot-coverage': ['slot-coverage.md', '-slot-coverage.md'],
  'reskin-donor-probe': ['donor-probe.md', '-donor-probe.md'],
  'reskin-parity': ['parity-gate.md', '-parity-gate.md'],
};
// Prototype gate-stack items a registered reskin page does not run (spec D4): the human waives them by
// approving; the tier record lists them so nobody reads `approved` as "the full prototype stack passed".
export const WAIVED = ['critique', 'audit', 'anti-template', 'content-sourcing', 'motion-validation'];
const VERDICTS = ['accepted', 'needs-owner', 'blocked', 'fallback'];
// The sibling gate on migrate's output (record --stage migrated): page sanity is required with the content gates.
export const MIGRATED_GATE_FILES = { ...GATE_FILES, 'sanity.page': ['page-sanity.md'] };
// Fix rounds a migrated page gets after its first record before it is held (stays unpublished, the owner's).
export const MIGRATED_FIX_ROUNDS = 5;
// The code of reskin's own gates (the scripts that write the sibling gate reports and the deployed and figma
// evidence, with their helper dirs), beside this script in either layout. A round records its stamp: a verdict from
// changed gate code is a re-gate, which releases a hold and restarts the fix budget.
export const GATE_SCRIPTS = ['dom-equality.mjs', 'slot-coverage.mjs', 'donor-probe.mjs', 'parity-gate.mjs', 'page-sanity.mjs', 'deployed-gate.mjs', 'figma-gate.mjs', 'parity', 'deployed', 'figma-gate'];
export function gateCodeStamp(root = dirname(fileURLToPath(import.meta.url))) {
  const files = [];
  const walk = (rel) => {
    const p = join(root, rel);
    if (!existsSync(p)) return;
    if (statSync(p).isDirectory()) { for (const n of readdirSync(p).sort()) if (n !== 'test' && n !== 'node_modules') walk(join(rel, n)); }
    else if (rel.endsWith('.mjs')) files.push(rel);
  };
  for (const g of GATE_SCRIPTS) walk(g);
  return files.length ? sha(files.sort().map((r) => `${r}\n${readFileSync(join(root, r), 'utf8')}`).join('\n')) : null;
}

// M2 evidence. M2b (figma-gate all) and M2a (deployed-gate all) each write
// <dir>/.work/reskin/gates/<slug>/{figma,deployed}/summary.json with a ledgerFragment that lands in
// pages.<slug>.gates.figma / gates.deployed. Their values are 'PASS' | 'FAIL k/n' | 'ADVISORY …' |
// 'n/a: …' | 'not run: …' | 'CRASH: …'. Blocking families: figma B0 join, B1 geometry, B3 ramp (B2 pixel
// is advisory, B4 register informational); deployed A1 content … A5 inherited, plus its figma re-run.
export const M2_FAMILIES = { figma: ['join', 'geometry', 'ramp'], deployed: ['content', 'tokens', 'parity', 'sanity', 'inherited'] };
// A residual that may never be accepted (M2a D7: a deployed hard-sanity failure is fixed, not waived).
export const NEVER_ACCEPTED = ['deployed.sanity'];
// Blocking failures only the owner accepts (residual --by user): never the agent that produced them.
export const AGENT_NEVER_ACCEPTS = ['figma.join', 'figma.geometry', 'figma.ramp', 'sanity.page', 'exact', 'step10'];
export const CHROME_GATE = /chrome|header|footer/i;
export const ownerOnly = (gate) => {
  const g = String(gate || ''); const base = g.replace(/^deployed\./, '');
  return AGENT_NEVER_ACCEPTS.includes(g) || AGENT_NEVER_ACCEPTS.includes(base) || /(^|\.)exact(\.|$)/.test(g) || CHROME_GATE.test(g);
};
// An agent's say-so: --by hands-off|autopilot|agent (anything but user), or no --by in a handsOff run.
export const agentBy = (by, state) => (by ? String(by).toLowerCase() !== 'user' : state?.handsOff === true);
const strictGate = (gate) => /^(?:deployed\.)?figma\./.test(gate) || NEVER_ACCEPTED.includes(gate);
export const fallbackGate = (gate) => gate === 'step10' || gate === 'deployed.step10' || /(^|\.)exact(\.|$)/.test(gate ?? '');
export function fragmentVerdict(v) {
  const s = typeof v === 'string' ? v : v?.verdict;
  if (s == null) return 'NOT-RUN';
  if (/^(PASS|ADVISORY|n\/a)/i.test(s)) return 'PASS';
  if (/^NOT CHECKED/i.test(s)) return 'NOT-CHECKED';
  if (/^FAIL/i.test(s)) return 'FAIL';
  if (/^(not run|CRASH|ERROR|CHALLENGE)/i.test(s)) return 'NOT-RUN';
  return 'UNKNOWN';
}
// deploy's Step 10 receipts on the preview (deployed-leg.md § The ledger): { eyeball, cls, header }. A value
// "unresolved: <why>" is a check not run. FAIL (eyeball fail, CLS ≥ 0.1, header fail) beats NOT-RUN beats PASS.
export const CLS_MAX = 0.1;
const UNRESOLVED = /^unresolved:\s*\S/i;
export function step10Problems({ eyeball, cls, header } = {}) {
  const bad = []; const open = [];
  if (UNRESOLVED.test(String(eyeball ?? ''))) open.push('eyeball');
  else if (!['pass', 'fail'].includes(String(eyeball ?? '').toLowerCase())) bad.push(`eyeball must be pass|fail|"unresolved: <why>", got ${JSON.stringify(eyeball ?? null)}`);
  if (UNRESOLVED.test(String(cls ?? ''))) open.push('cls');
  else if (!/^\d+(\.\d+)?$/.test(String(cls ?? '').trim())) bad.push(`cls must be a number ≥ 0 or "unresolved: <why>", got ${JSON.stringify(cls ?? null)}`);
  if (UNRESOLVED.test(String(header ?? ''))) open.push('header');
  else if (!['pass', 'fail'].includes(String(header ?? '').toLowerCase()) && !/^n\/a:\s*\S/i.test(String(header ?? ''))) bad.push(`header must be pass|fail|"n/a: <why>"|"unresolved: <why>", got ${JSON.stringify(header ?? null)}`);
  return { bad, open };
}
export function step10Verdict(s = {}) {
  if (step10Problems(s).bad.length) return 'UNKNOWN';
  const fails = [/^fail$/i.test(s.eyeball) && 'eyeball fail', !UNRESOLVED.test(String(s.cls)) && Number(s.cls) >= CLS_MAX && `CLS ${s.cls} ≥ ${CLS_MAX}`, /^fail$/i.test(s.header) && 'header fail'].filter(Boolean);
  if (fails.length) return 'FAIL';
  return step10Problems(s).open.length ? 'NOT-RUN' : 'PASS';
}
// The chrome evidence on the preview: the deployed fragment's chrome/header/footer keys when it has any, else
// parity (its header and footer crops), a crop left n/a counting as not measured. No fragment is NOT-RUN.
export function chromeVerdict(dep) {
  if (!dep || typeof dep !== 'object') return { verdict: 'NOT-RUN', detail: 'no gates.deployed fragment (deployed-gate all, then record)' };
  // A chrome key with its own verdict covers the header and footer; one holding sub-checks ({ navDepth }) adds rows
  // beside parity, which keeps the header and footer crops. Sub-checks that hold both crops (headerCrop, footerCrop:
  // parity's crop rows on their own) are the header and footer evidence, so the page's other parity rows (pixel,
  // height) do not judge the header.
  const rows = []; let explicit = false; let crops = false;
  for (const k of Object.keys(dep).filter((x) => CHROME_GATE.test(x))) {
    const v = dep[k];
    if (v && typeof v === 'object' && v.verdict == null) {
      for (const [sub, sv] of Object.entries(v)) rows.push([`deployed.${k}.${sub}`, sv]);
      if (v.headerCrop != null && v.footerCrop != null) crops = true;
    } else { rows.push([`deployed.${k}`, v]); explicit = true; }
  }
  if (!explicit && !crops) rows.unshift(['deployed.parity', dep.parity]);
  const vs = rows.map(([k, v]) => {
    const s = typeof v === 'string' ? v : v?.verdict;
    const unmeasured = k === 'deployed.parity' && /n\/a:[^)]*\b(header|footer)\b/i.test(String(s ?? ''));
    return [k, unmeasured ? 'NOT-RUN' : fragmentVerdict(v), s ?? 'absent'];
  });
  const worst = vs.find(([, v]) => v === 'FAIL') || vs.find(([, v]) => v !== 'PASS');
  return { verdict: worst ? (worst[1] === 'FAIL' ? 'FAIL' : 'NOT-RUN') : 'PASS', detail: vs.map(([k, , s]) => `${k} ${s}`).join('; ') };
}
const step10Detail = (s) => `eyeball ${s?.eyeball}, CLS ${s?.cls}, header ${s?.header}`;
// Flat [{ gate, verdict, detail? }] over reskin's own gates and the M2 fragments.
export function gateVerdicts(gates = {}) {
  const out = [];
  for (const [g, v] of Object.entries(gates || {})) {
    if (M2_FAMILIES[g]) {
      for (const f of M2_FAMILIES[g]) out.push({ gate: `${g}.${f}`, verdict: fragmentVerdict(v?.[f]), detail: v?.missing || (typeof v?.[f] === 'string' ? v[f] : undefined), raw: v?.[f] });
      if (g === 'deployed' && v?.figma) for (const f of M2_FAMILIES.figma) out.push({ gate: `deployed.figma.${f}`, verdict: fragmentVerdict(v.figma[f]), detail: typeof v.figma[f] === 'string' ? v.figma[f] : undefined, raw: v.figma[f] });
    } else if (g === 'step10' && v && typeof v === 'object') { const verdict = v.verdict ?? step10Verdict(v); out.push({ gate: g, verdict, detail: step10Detail(v), raw: verdict }); }
    else if (typeof v === 'string') out.push({ gate: g, verdict: fragmentVerdict(v), detail: v, raw: v });
    else out.push({ gate: g, verdict: v?.verdict ?? 'UNKNOWN', detail: v?.detail, raw: v });
  }
  return out;
}
// A residual names its family by gate or, as M2b's SKILL writes them, by class (figma.join|geometry|ramp,
// M2a's deployed.*); one on a figma family also covers the same family in the deployed re-run.
export const residualCovers = (r, gate) => {
  const keys = [r.gate, r.class].filter(Boolean);
  return keys.includes(gate) || (gate.startsWith('deployed.figma.') && keys.includes(gate.slice('deployed.'.length)));
};

const sha = (s) => createHash('sha1').update(s).digest('hex').slice(0, 12);
export const overall = (md) => { const m = String(md || '').match(/\*\*Overall:\s*(PASS|FAIL)/i); return m ? m[1].toUpperCase() : null; };

// prototype SKILL § Mobile-adapt audit, the three rules that need no render. A narrow breakpoint is
// `@media (max-width: Npx)` or the range syntax `(width <= Npx)` / `(width < Npx)` (and `Npx >= width`),
// a `<` bound counting as N − 1px.
export function mediaMaxWidths(html) {
  const out = [];
  for (const m of String(html).matchAll(/@media([^{]*)\{/gi)) {
    const q = m[1];
    for (const x of q.matchAll(/max-width\s*:\s*(\d+(?:\.\d+)?)px/gi)) out.push(Number(x[1]));
    for (const x of q.matchAll(/\bwidth\s*(<=?)\s*(\d+(?:\.\d+)?)px/gi)) out.push(Number(x[2]) - (x[1] === '<' ? 1 : 0));
    for (const x of q.matchAll(/(\d+(?:\.\d+)?)px\s*(>=?)\s*width\b/gi)) out.push(Number(x[1]) - (x[2] === '>' ? 1 : 0));
  }
  return out;
}
export function mobileStatic(html) {
  const issues = [];
  const vp = String(html).match(/<meta\b[^>]*name\s*=\s*["']viewport["'][^>]*>/i);
  const content = vp && (vp[0].match(/content\s*=\s*["']([^"']*)/i) || [])[1];
  if (!content || !/width\s*=\s*device-width/i.test(content)) issues.push('viewport meta missing or not width=device-width');
  const widths = mediaMaxWidths(html);
  if (!widths.length) issues.push('no @media (max-width) / (width <= …) rule: desktop-only');
  else if (Math.min(...widths) > 640) issues.push(`narrowest max-width breakpoint is ${Math.min(...widths)}px; needs one at ≤640px`);
  return { pass: issues.length === 0, issues };
}

// An accepted residual covers a gate, never a NEVER_ACCEPTED one, and an owner-only one only when the user
// accepted it (by "user"; a residual without by fails closed).
export const residualAccepted = (residuals, g) => !strictGate(g)
  && (residuals || []).some((r) => residualCovers(r, g) && ((r.verdict === 'accepted' && (!ownerOnly(g) || r.by === 'user')) || (r.verdict === 'fallback' && fallbackGate(g))));
// NOT-CHECKED (figma-gate over no checks: every section out-of-kit) is reported, never blocking: nothing failed.
export const passing = (verdict) => verdict === 'PASS' || verdict === 'NOT-CHECKED';
// A needs-owner or blocked residual is retired once the recorded evidence of every gate it covers is a literal PASS:
// the failure it waited on is gone, so there is nothing left for the owner to decide. n/a, ADVISORY, NOT CHECKED or
// "PASS (n/a: …)" measured nothing, so the owner still decides. A residual on a gate with no recorded verdict stays open.
const literalPass = (raw) => { const s = String(typeof raw === 'string' ? raw : raw?.verdict ?? ''); return /^PASS\b/i.test(s) && !/n\/a|ADVISORY|NOT CHECKED/i.test(s); };
export const residualRetired = (gates, r) => {
  if (!['needs-owner', 'blocked'].includes(r?.verdict)) return false;
  const covered = gateVerdicts(gates).filter((v) => residualCovers(r, v.gate));
  return covered.length > 0 && covered.every((v) => v.verdict === 'PASS' && literalPass(v.raw));
};
// The gates neither passing nor covered by an accepted residual.
export const openGates = (gates, residuals = []) => gateVerdicts(gates).filter(({ gate, verdict }) => !passing(verdict) && !residualAccepted(residuals, gate));
export const gatesOk = (gates, residuals = []) => openGates(gates, residuals).length === 0;

// Hands-off run end (handoff.md § Run end): a hands-off run stops waiting for the owner, never decides for them.
// These list what is left: a needs-owner or blocked residual its gates have not retired, a held page, and a page
// behind an archetype that fails only on gates waiting for the owner. A failure with no such residual is the agent's work.
export const WAITING = ['needs-owner', 'blocked'];
export const openResiduals = (entry) => (entry?.residuals || []).filter((r) => WAITING.includes(r?.verdict) && !residualRetired(entry.gates || {}, r));
// Gates fail, and every failing one is covered by a needs-owner or blocked residual.
export const waitingOnly = (gates, residuals = []) => {
  const open = openGates(gates, residuals);
  return open.length > 0 && open.every(({ gate }) => residuals.some((r) => WAITING.includes(r?.verdict) && residualCovers(r, gate)));
};
const openList = (e) => openGates(e.gates, e.residuals || []).map((g) => `${g.gate} ${g.verdict}`).join(', ');
// Why an unpublished page waits for the owner, or null. Its type's archetype is handoff.<type>.archetype, else (no
// approved one: an agent approval was refused) any recorded page of the type that waits.
export function waitingReason(ledger, state, slug) {
  const entry = ledger?.pages?.[slug];
  if (entry?.migratedStatus === 'held') return `held: ${entry.migratedHeld?.reason || 'out of fix rounds'}`;
  const type = (state?.pages || []).find((p) => p.slug === slug)?.type;
  const arch = type && ledger?.handoff?.[type]?.archetype;
  const candidates = arch ? [arch] : [slug, ...(type ? (state.pages || []).filter((p) => p.type === type && p.slug !== slug).map((p) => p.slug) : [])];
  for (const a of candidates) {
    const e = ledger?.pages?.[a];
    if (e?.gates && waitingOnly(e.gates, e.residuals || [])) return `${a === slug ? '' : `archetype ${a} of type ${type} `}waits for the owner: ${openList(e)}`;
  }
  return null;
}
// Every open residual ({ slug, item: gate, reason }) and held page ({ slug, item: 'held', reason }) in the ledger.
export function leftForOwner(ledger) {
  const out = [];
  for (const [slug, e] of Object.entries(ledger?.pages || {})) {
    for (const r of openResiduals(e)) out.push({ slug, item: r.gate || r.class, reason: `${r.verdict}: ${r.cause || r.note || 'no cause recorded'}` });
    if (e?.migratedStatus === 'held') out.push({ slug, item: 'held', reason: e.migratedHeld?.reason || 'out of fix rounds' });
  }
  return out;
}

// Pure: the ledger with deploy's Step 10 receipts for one page in pages[slug].gates.step10. An unresolved
// check, or a header other than pass, adds (or refreshes) a needs-owner residual on step10 (source "step10");
// a record with none open drops that residual, never one entered with `residual`. A recorded page's status follows its gates.
export function applyStep10(ledger, { slug, eyeball, cls, header, note = null, by = null, at }) {
  const L = structuredClone(ledger || {}); L.pages ||= {};
  const entry = { ...(L.pages[slug] || {}) };
  const s = { eyeball: String(eyeball), cls: String(cls).trim(), header: String(header) };
  for (const k of ['eyeball', 'header']) if (/^(pass|fail)$/i.test(s[k])) s[k] = s[k].toLowerCase();
  const { open } = step10Problems(s);
  if (s.header !== 'pass' && !open.includes('header')) open.push('header');
  const step10 = { ...s, verdict: step10Verdict(s), attempts: (Number(entry.gates?.step10?.attempts) || 1) + (entry.gates?.step10 ? 1 : 0), note, by, at };
  const hadGates = !!entry.gates;
  entry.gates = { ...(entry.gates || {}), step10 };
  entry.residuals = (entry.residuals || []).filter((r) => !(r.gate === 'step10' && r.source === 'step10'));
  if (open.length) entry.residuals.push({ gate: 'step10', cause: open.map((k) => `${k} ${s[k]}`).join('; '), verdict: 'needs-owner', source: 'step10', note, at });
  if (hadGates && entry.status) entry.status = gatesOk(entry.gates, entry.residuals) ? 'gated' : 'failing';
  L.pages[slug] = entry;
  return L;
}

// Pure: the ledger after recording one stage for one page. reports: { gate: { verdict, report } };
// mobile: { static: {pass, issues}, runtime: {pass, detail} | null }.
// No residual waives a content gate or page sanity on migrate's output: the page is fixed, or held.
// A migrated record is a round: the first, a fix (anything after a FAIL, or a FAIL after a PASS) or a free confirm
// (PASS after PASS). Reports with the same stamp (the files unchanged) replace the last round. A FAIL is held when the
// fix round left the failing reports unchanged (sig: the reports without their Generated line) or after
// MIGRATED_FIX_ROUNDS fix rounds; held stays until a PASS. gateCode (gateCodeStamp, null when not known) is the gate
// code that measured the round: a round under other gate code than the last (a round from before the stamp counts as
// other) is a re-gate, kind 'regate': the earlier rounds no longer count, so the hold is released and the fix budget
// starts again from it. Unchanged gate code changes nothing.
function recordMigrated(entry, gates, at, gateCode = null) {
  const failing = openGates(gates).map((v) => v.gate);
  const verdict = failing.length ? 'FAIL' : 'PASS';
  const part = (g) => { const v = gates[g] ?? gates[g.split('.')[0]]; return v?.sig ?? JSON.stringify(v ?? null); };
  const stamp = sha(Object.keys(gates).sort().map((g) => `${g}=${gates[g]?.stamp ?? JSON.stringify(gates[g])}`).join('\n'));
  const sig = sha(failing.map((g) => `${g}=${part(g)}`).join('\n'));
  const rounds = [...(entry.migratedRounds || [])];
  if (rounds.at(-1)?.stamp === stamp && (gateCode === null || rounds.at(-1).gateCode === gateCode)) rounds.pop();
  const last = rounds.at(-1);
  const regate = Boolean(last) && gateCode !== null && last.gateCode !== gateCode;
  const prev = regate ? null : last;
  const kind = regate ? 'regate' : !prev ? 'first' : verdict === 'PASS' && prev.verdict === 'PASS' ? 'confirm' : 'fix';
  rounds.push({ at, verdict, kind, failing, sig, stamp, ...(gateCode !== null ? { gateCode } : {}) });
  const fixes = rounds.slice(Math.max(0, rounds.findLastIndex((r) => r.kind === 'regate'))).filter((r) => r.kind === 'fix').length;
  let held = null;
  if (verdict === 'FAIL') {
    if (entry.migratedStatus === 'held' && !regate) held = entry.migratedHeld || { reason: 'held', at };
    else if (kind === 'fix' && prev.verdict === 'FAIL' && prev.sig === sig) held = { reason: `fix round ${fixes} left the failures unchanged: ${failing.join(', ')}`, at };
    else if (fixes >= MIGRATED_FIX_ROUNDS) held = { reason: `${fixes} fix rounds and still failing: ${failing.join(', ')}`, at };
  }
  entry.migratedGates = gates; entry.migratedRounds = rounds;
  entry.migratedStatus = verdict === 'PASS' ? 'gated' : held ? 'held' : 'failing';
  if (held) entry.migratedHeld = held; else delete entry.migratedHeld;
}
// Pure: reskin-publish's sanity on the sibling's own preview (its upload, before live) → pages[slug].migratedPreview
// { verdict, codeStamp, contentSha, url, detail, at } and a migrated round on gate `preview`. A FAIL is a fix round
// toward MIGRATED_FIX_ROUNDS and leaves the page failing; a FAIL with the same findings (sig) as the last preview
// failure, after the content or code changed, holds it. The same upload measured again replaces its round. A later
// record --stage migrated drops the evidence: it was for the old revision. sig: the failing rows, stable across runs.
export function applyPreview(ledger, { state, slug, verdict, sig = '', detail = null, codeStamp, contentSha, url = null, at }) {
  if (!['PASS', 'FAIL'].includes(verdict)) throw new Error(`${slug}: preview verdict must be PASS or FAIL, got ${verdict}`);
  if (!codeStamp || !contentSha) throw new Error(`${slug}: preview evidence needs the code stamp and the uploaded content's hash`);
  const L = structuredClone(ledger || {}); L.pages ||= {}; L.handoff ||= {};
  const entry = { ...(L.pages[slug] || {}) };
  if (!entry.migratedGates) throw new Error(`${slug}: no sibling gate recorded (reskin-ledger.mjs record ${slug} --stage migrated)`);
  const pass = verdict === 'PASS';
  const stamp = sha(`${codeStamp}\n${contentSha}\n${verdict}\n${sig}`);
  const local = Object.fromEntries(Object.entries(entry.migratedGates).filter(([g]) => g !== 'preview'));
  recordMigrated(entry, { ...local, preview: { verdict, ...(pass ? {} : { detail: detail || 'preview sanity failed' }), sig: sha(sig), stamp } }, at);
  const last = entry.migratedRounds.at(-1);
  const earlier = entry.migratedRounds.slice(0, -1).findLast((r) => r.failing?.includes('preview'));
  if (!pass && entry.migratedStatus === 'failing' && earlier?.sig === last.sig) {
    entry.migratedStatus = 'held';
    entry.migratedHeld = { reason: `preview sanity unchanged after a fix: ${detail || 'same failing checks'}`, at };
  }
  entry.migratedPreview = { verdict, codeStamp, contentSha, url, detail: pass ? null : detail, at };
  entry.recordedAt = at; L.pages[slug] = entry;
  const type = state?.pages?.find((p) => p.slug === slug)?.type;
  if (type && L.handoff[type]?.siblings?.[slug]) L.handoff[type] = { ...L.handoff[type], siblings: { ...L.handoff[type].siblings, [slug]: { ...L.handoff[type].siblings[slug], gate: entry.migratedStatus } } };
  return L;
}
export function applyRecord(ledger, { state, slug, stage = 'prototype', reports, mobile, prototypeSha, at, m2 = {}, gateCode = null }) {
  const L = structuredClone(ledger || {}); L.pages ||= {}; L.handoff ||= {};
  const page = state.pages.find((p) => p.slug === slug);
  const entry = { ...(L.pages[slug] || {}) }; entry.residuals ||= []; entry.flags ||= [];
  const gates = { ...reports };
  if (stage === 'prototype' && mobile) {
    gates['mobile-adapt-static'] = { verdict: mobile.static.pass ? 'PASS' : 'FAIL', detail: mobile.static.issues.join('; ') || undefined };
    gates['mobile-adapt-runtime'] = mobile.runtime ? { verdict: mobile.runtime.pass ? 'PASS' : 'FAIL', detail: mobile.runtime.detail || undefined } : { verdict: 'NOT-RUN', detail: 'mobile-nav-audit.mjs not found or Playwright missing' };
  }
  if (stage === 'prototype') {
    // M2 fragments: fresh evidence wins, else what is already in the ledger (M2b's SKILL copies it by hand);
    // m2.figmaRequired (a Figma donor with figma-gate installed) makes a missing fragment NOT-RUN.
    const fig = m2.figma ?? entry.gates?.figma;
    if (fig) gates.figma = fig; else if (m2.figmaRequired) gates.figma = { missing: 'figma-gate all not run (Phase 5 (d))' };
    const dep = m2.deployed ?? entry.gates?.deployed;
    if (dep) gates.deployed = dep;
    // Step 10's receipts are entered with `step10`, never read from a report: a re-record keeps them.
    if (entry.gates?.step10) gates.step10 = entry.gates.step10;
  }
  if (stage === 'migrated') {
    for (const g of Object.keys(MIGRATED_GATE_FILES)) gates[g] ||= { verdict: 'NOT-RUN', detail: `${MIGRATED_GATE_FILES[g][0]} missing` };
    const dep = m2.deployed ?? entry.migratedGates?.deployed;
    if (dep) gates.deployed = dep;
    recordMigrated(entry, gates, at, gateCode);
    delete entry.migratedPreview;
  } else {
    entry.gates = gates; entry.status = gatesOk(gates, entry.residuals) ? 'gated' : 'failing'; entry.prototypeSha = prototypeSha; entry.prototypePath = page.prototypePath || null;
  }
  entry.recordedAt = at; L.pages[slug] = entry;
  if (page.type && ['approved', 'migrated'].includes(page.status)) {
    const h = { ...(L.handoff[page.type] || {}) }; h.gates ||= {}; h.siblings ||= {};
    if (stage === 'prototype') {
      h.gates[slug] = Object.fromEntries(gateVerdicts(gates).filter((v) => v.verdict === 'PASS').map((v) => [v.gate, gates[v.gate]?.report ? `PASS — ${gates[v.gate].report}` : 'PASS']));
      if (!h.archetype || h.archetype === slug) {
        Object.assign(h, { archetype: slug, prototypePath: page.prototypePath || null, prototypeSha, registeredAt: at,
          tier: { claimed: 'reskin-archetype', passed: Object.keys(h.gates[slug]), waived: WAIVED } });
      }
    } else h.siblings[slug] = { gate: entry.migratedStatus, residuals: entry.residuals.map((r) => r.cause) };
    L.handoff[page.type] = h;
  }
  return L;
}

function parse(argv) {
  const o = { dir: 'stardust', pos: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') o.help = true;
    else if (['--dir', '--stage', '--verdict', '--note', '--gate', '--cause', '--eyeball', '--cls', '--header', '--header-toggle', '--by', '--scope', '--pages', '--requested-by', '--reason'].includes(a)) {
      const v = argv[++i]; if (v === undefined || v.startsWith('--')) throw new Error(`${a} needs a value`); o[a === '--header-toggle' ? 'header' : a.slice(2)] = v;
    } else if (a.startsWith('--')) throw new Error(`unknown option ${a}`);
    else o.pos.push(a);
  }
  return o;
}
const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : undefined);
function save(f, v) { mkdirSync(dirname(f), { recursive: true }); const t = `${f}.${process.pid}.tmp`; writeFileSync(t, `${JSON.stringify(v, null, 2)}\n`); renameSync(t, f); }
// The ledger's writers (this CLI, reskin-publish's preview evidence) read, change and write it under `<ledger>.lock`, the
// deploy scripts' lock (deploy/file-lock.mjs): mkdir is atomic, a lock older than 60 s is reclaimed, the wait is bounded.
export function lockLedger(f, { timeoutMs = 30000, staleMs = 60000 } = {}) {
  const lock = `${f}.lock`; mkdirSync(dirname(lock), { recursive: true });
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try { mkdirSync(lock); writeFileSync(join(lock, 'owner'), `${process.pid} ${new Date().toISOString()}\n`); break; } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      let st = null; try { st = statSync(lock); } catch { continue; }
      if (Date.now() - st.mtimeMs > staleMs) { rmSync(lock, { recursive: true, force: true }); continue; }
      if (Date.now() > deadline) throw new Error(`lock ${lock} held for over ${timeoutMs} ms — remove it when no stardust process runs`);
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50);
    }
  }
  let done = false;
  const release = () => { if (!done) { done = true; process.off('exit', release); rmSync(lock, { recursive: true, force: true }); } };
  process.once('exit', release);
  return release;
}
// One locked read-change-write: change(ledger) returns the next ledger. Throws (nothing written) on an unreadable ledger.
export function updateLedger(f, change, lock = {}) {
  const release = lockLedger(f, lock);
  try { const next = change(readJson(f) || {}); save(f, next); return next; } finally { release(); }
}

function findReports(dir, slug, stage) {
  const out = {}; const missing = [];
  if (stage === 'migrated') {
    const d = join(dir, 'reskin', 'gates', slug, 'migrated');
    for (const [g, [file]] of Object.entries(MIGRATED_GATE_FILES)) {
      const f = join(d, file);
      if (!existsSync(f)) { missing.push(f); continue; }
      const text = readFileSync(f, 'utf8');
      out[g] = { verdict: overall(text) || 'UNKNOWN', report: f, sig: sha(text.replace(/^- Generated:.*$/m, '')), stamp: sha(text) };
    }
    return { out, missing };
  }
  for (const [g, [file, suffix]] of Object.entries(GATE_FILES)) {
    const f = [join(dir, 'reskin', 'gates', slug, file), join(dir, 'reskin', 'reports', `${slug}${suffix}`)].find(existsSync);
    if (f) out[g] = { verdict: overall(readFileSync(f, 'utf8')) || 'UNKNOWN', report: f }; else missing.push(`${join(dir, 'reskin', 'gates', slug, file)} (or reports/${slug}${suffix})`);
  }
  return { out, missing };
}

export function main(argv) {
  let o; try { o = parse(argv); } catch { return run(argv); }
  if (o.help || !o.pos[0] || o.pos[0] === 'show' || !existsSync(o.dir)) return run(argv);
  let release; try { release = lockLedger(join(o.dir, 'reskin', 'ledger.json')); } catch (e) { console.error(`reskin-ledger: ${e.message}; nothing written`); return 1; }
  try { return run(argv); } finally { release(); }
}

function run(argv) {
  let o; try { o = parse(argv); } catch (e) { console.error(`reskin-ledger: ${e.message}\n\n${HELP}`); return 2; }
  if (o.help) { console.log(HELP); return 0; }
  const [cmd, slug] = o.pos;
  if (!cmd) { console.error(HELP); return 2; }
  const ledgerFile = join(o.dir, 'reskin', 'ledger.json');
  let ledger; try { ledger = readJson(ledgerFile) || {}; } catch { console.error(`reskin-ledger: ${ledgerFile} is not valid JSON`); return 1; }
  if (cmd === 'show') { console.log(JSON.stringify(slug ? ledger.pages?.[slug] ?? null : ledger, null, 2)); return 0; }
  if (!['record', 'eyeball', 'residual', 'step10', 'flag', 'delivery'].includes(cmd)) { console.error(`reskin-ledger: unknown command ${cmd}\n\n${HELP}`); return 2; }
  if (cmd === 'delivery') {
    if (slug) { console.error('reskin-ledger: delivery takes no <slug> (it is the run\'s scope)'); return 2; }
    const scope = o.scope || 'full-site';
    const pages = o.pages ? o.pages.split(',').map((p) => p.trim()).filter(Boolean) : null;
    if (!['full-site', 'archetypes-only', 'subset'].includes(scope) || !['user', 'runner'].includes(o['requested-by']) || !o.reason?.trim() || (scope === 'subset') !== !!pages?.length) {
      console.error('reskin-ledger: delivery needs --scope full-site|archetypes-only|subset (--pages a,b with subset only), --requested-by user|runner and --reason "<the user\'s words, or the runner setting that capped it>"'); return 2;
    }
    ledger.delivery = { scope, ...(scope === 'subset' ? { pages } : {}), requestedBy: o['requested-by'], reason: o.reason, at: new Date().toISOString().replace(/\.\d+Z$/, 'Z') };
    save(ledgerFile, ledger); console.log(`delivery: ${scope}${pages ? ` (${pages.join(', ')})` : ''}, requested by ${o['requested-by']}`); return 0;
  }
  if (!slug) { console.error(`reskin-ledger: ${cmd} needs a <slug>`); return 2; }
  let state; try { state = readJson(join(o.dir, 'state.json')); } catch { state = null; }
  if (!state?.pages) { console.error(`reskin-ledger: ${join(o.dir, 'state.json')} missing or invalid`); return 1; }
  const page = state.pages.find((p) => p.slug === slug);
  if (!page) { console.error(`reskin-ledger: no page "${slug}" in state.json`); return 1; }
  const at = new Date().toISOString().replace(/\.\d+Z$/, 'Z');
  ledger.pages ||= {};

  if (cmd === 'eyeball') {
    if (!['pass', 'fail'].includes(o.verdict)) { console.error('reskin-ledger: eyeball needs --verdict pass|fail'); return 2; }
    ledger.pages[slug] = { ...(ledger.pages[slug] || {}), eyeball: { verdict: o.verdict, note: o.note || null, at } };
    save(ledgerFile, ledger); console.log(`eyeball ${slug}: ${o.verdict}`); return 0;
  }
  if (cmd === 'flag') {
    if (!o.note?.trim()) { console.error('reskin-ledger: flag needs --note "<text>"'); return 2; }
    const e = { ...(ledger.pages[slug] || {}) }; e.flags = [...(e.flags || [])];
    if (!e.flags.includes(o.note)) e.flags.push(o.note);
    ledger.pages[slug] = e; save(ledgerFile, ledger); console.log(`flag ${slug}: ${e.flags.length} flag(s)`); return 0;
  }
  if (cmd === 'step10') {
    const { bad } = step10Problems({ eyeball: o.eyeball, cls: o.cls, header: o.header });
    if (bad.length) { console.error(`reskin-ledger: step10 needs --eyeball, --cls and --header:\n  ${bad.join('\n  ')}`); return 2; }
    if (agentBy(o.by, state) && !/^fail$/i.test(o.header) && !UNRESOLVED.test(o.header)) {
      const c = chromeVerdict(ledger.pages[slug]?.gates?.deployed);
      if (c.verdict !== 'PASS') {
        console.error(`reskin-ledger: step10 ${slug} --header ${JSON.stringify(o.header)} refused for ${o.by || 'a hands-off run'}: the preview's chrome evidence is ${c.verdict} (${c.detail}). An agent does not pass the header over its own gate: record --header "unresolved: <why>" (a needs-owner residual on step10) or --header fail; only the user (--by user) passes it.`);
        return 1;
      }
    }
    const next = applyStep10(ledger, { slug, eyeball: o.eyeball, cls: o.cls, header: o.header, note: o.note || null, by: o.by || null, at });
    save(ledgerFile, next);
    const s = next.pages[slug].gates.step10;
    console.log(`step10 ${slug}: ${s.verdict} — ${step10Detail(s)}${s.verdict === 'NOT-RUN' ? ' (needs-owner residual on step10)' : ''}`);
    return 0;
  }
  if (cmd === 'residual') {
    if (!o.gate || !o.cause || !VERDICTS.includes(o.verdict)) { console.error(`reskin-ledger: residual needs --gate, --cause and --verdict ${VERDICTS.join('|')}`); return 2; }
    if (o.verdict === 'accepted' && strictGate(o.gate)) { console.error(`reskin-ledger: a ${o.gate} residual cannot be accepted: fix the page and re-run its gate`); return 1; }
    if (o.verdict === 'accepted' && ownerOnly(o.gate) && o.by !== 'user') {
      console.error(`reskin-ledger: a ${o.gate} residual is the owner's to accept, not the agent's: record it with --verdict needs-owner; only --by user accepts it${state.handsOff ? '; a hands-off run does not wait for it: the run carries on and ends incomplete, and done-check lists it' : ''}`); return 1;
    }
    if (o.verdict === 'fallback') {
      const why = !state.handsOff ? 'a fallback is for a hands-off run (state.json handsOff: true); record --verdict needs-owner'
        : !fallbackGate(o.gate) ? `${o.gate} takes no fallback (exact or step10 only; see gates.md § Fallback ladder)`
          : !o.note?.trim() ? 'a fallback needs --note "<what was used instead>"'
            : o.gate.replace(/^deployed\./, '') === 'step10' && !(Number(ledger.pages[slug]?.gates?.step10?.attempts) >= 2) ? 'a step10 fallback needs step10 run twice (re-run it once first)'
              : null;
      if (why) { console.error(`reskin-ledger: residual ${slug} --gate ${o.gate} --verdict fallback refused: ${why}`); return 1; }
    }
    const cls = /^(figma|deployed)\./.test(o.gate) ? { class: o.gate } : {};
    const e = { ...(ledger.pages[slug] || {}) }; e.residuals = [...(e.residuals || []).filter((r) => r.gate !== o.gate), { gate: o.gate, ...cls, cause: o.cause, verdict: o.verdict, by: o.by || null, note: o.note || null, at }];
    ledger.pages[slug] = e; save(ledgerFile, ledger); console.log(`residual ${slug}: ${o.gate} ${o.verdict}`); return 0;
  }

  const stage = o.stage || 'prototype';
  if (!['prototype', 'migrated'].includes(stage)) { console.error('reskin-ledger: --stage is prototype or migrated'); return 2; }
  const { out: reports, missing } = findReports(o.dir, slug, stage);
  if (missing.length) { console.error(`reskin-ledger: missing gate report(s) for ${slug}:\n  ${missing.join('\n  ')}`); return 1; }
  let mobile = null; let prototypeSha = null;
  if (stage === 'prototype') {
    const proto = page.prototypePath && resolve(dirname(o.dir), page.prototypePath);
    const protoFile = [proto, page.prototypePath, join(o.dir, 'prototypes', `${slug}-proposed.html`)].find((f) => f && existsSync(f));
    if (!protoFile) { console.error(`reskin-ledger: no prototype for ${slug} (state prototypePath or ${o.dir}/prototypes/${slug}-proposed.html)`); return 1; }
    const html = readFileSync(protoFile, 'utf8'); prototypeSha = sha(html);
    const audit = join(o.dir, 'scripts', 'prototype', 'mobile-nav-audit.mjs'); let runtime = null;
    if (existsSync(audit)) {
      const r = spawnSync(process.execPath, [audit, protoFile], { encoding: 'utf8', timeout: 120000 });
      if (r.status === 0 || r.status === 1) runtime = { pass: r.status === 0, detail: r.status ? (r.stdout + r.stderr).trim().split('\n').slice(0, 4).join(' | ') : null };
    }
    mobile = { static: mobileStatic(html), runtime };
  }
  const m2 = {};
  const ev = (kind) => { const f = join(o.dir, '.work', 'reskin', 'gates', slug, kind, 'summary.json'); try { return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).ledgerFragment || null : null; } catch { return null; } };
  if (stage === 'prototype') {
    const fig = ev('figma'); const dep = ev('deployed');
    if (fig && fig.regime !== 'preview') m2.figma = fig;
    if (dep) m2.deployed = dep;
    m2.figmaRequired = existsSync(join(o.dir, 'reskin', 'curation-rules.json')) && existsSync(join(o.dir, 'scripts', 'reskin', 'figma-gate.mjs'));
  } else { const dep = ev('deployed'); if (dep) m2.deployed = dep; }
  const before = ledger.pages[slug]?.migratedStatus;
  const next = applyRecord(ledger, { state, slug, stage, reports, mobile, prototypeSha, at, m2, gateCode: stage === 'migrated' ? gateCodeStamp() : null });
  const e = next.pages[slug]; const g = stage === 'migrated' ? e.migratedGates : e.gates;
  const regated = stage === 'migrated' && e.migratedRounds?.at(-1)?.kind === 'regate';
  if (regated && before === 'held') console.log(`${slug}: the gate code changed since it was held (${ledger.pages[slug]?.migratedHeld?.reason}): re-gated, the hold released and the fix budget restarted`);
  if (stage === 'migrated' && before === 'held' && e.migratedStatus !== 'gated' && !regated) {
    console.error(`reskin-ledger: ${slug} is held (${e.migratedHeld?.reason}); it stays unpublished and the owner's. Only a PASS on every sibling gate is recorded; nothing written.`);
    return 1;
  }
  save(ledgerFile, next);
  for (const v of gateVerdicts(g)) console.log(`  ${v.verdict.padEnd(8)} ${v.gate}${v.detail ? ` — ${v.detail}` : ''}`);
  console.log(`${slug} (${stage}): ${stage === 'migrated' ? e.migratedStatus : e.status}${page.type && next.handoff[page.type]?.archetype === slug ? ` — archetype of ${page.type}` : ''}`);
  if (stage === 'migrated' && e.migratedStatus === 'held') { console.log(`${slug} held: ${e.migratedHeld.reason}. It is not published; stop fixing it and report it to the owner.`); return 3; }
  return 0;
}

const isMain = (() => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } })();
if (isMain) process.exitCode = main(process.argv.slice(2));
