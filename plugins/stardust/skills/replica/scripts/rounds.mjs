#!/usr/bin/env node
/**
 * skills/replica/scripts/rounds.mjs
 *
 * The round ledger of the source-fidelity gate: counts gate rounds per (slug, width, stage) and
 * refuses the round after the cap (source-fidelity-gate.md § Iteration discipline — the one
 * definition; this header is its mechanical form). `gate.sh` calls `check` before any work and
 * `record` after a verdict, so nobody counts by hand and the round label stays free text.
 *
 * Definition
 *   round   one gate invocation that ended with a verdict (gate.sh exit 0 or 2) for a
 *           (slug, width, stage) triple; stage = prototype (the served prototype), local-build (any
 *           other local build URL: a local preview of the delivered build) or published (a deployed
 *           origin) — gate.sh decides it (its --help § Stage); each stage has its own budget. A round without a verdict — deadline 124, capture
 *           error 1 after the retry, bot challenge 3, identity 4 — is never recorded.
 *   kind    first      the first verdict for this page, width and stage
 *           confirm    a PASS directly after a PASS, free
 *           unchanged  the same verified EDS failure twice, free on the repeat
 *           fix        every other round, including a FAIL after a PASS
 *   cap     3 counted rounds per triple: the first round and two fix rounds. Confirmations are
 *           free. At the cap the next round is refused (exit 6) unless the last round passed (the
 *           round would be its confirmation) or a decision is recorded:
 *           accept-residual                  closes the triple — every later round exits 6
 *           re-prototype                     once per gate dir: every stage starts again (spent rounds kept in `history`)
 *           extend                           ONE more counted round from where the triple stands
 *                                            (also when it is already over the cap); only at the
 *                                            cap, and the reason must name an evidence file in the
 *                                            gate dir (the instrument defect that spent a round)
 *   overflow  a round whose horizontal-overflow assert failed (`record --overflow`) is not a
 *           residual: its re-run is never refused, and accept-residual is refused after it.
 *
 * Usage:
 *   node stardust/scripts/replica/rounds.mjs check  <gate-dir> --stage <s> --label <l>
 *   node stardust/scripts/replica/rounds.mjs record <gate-dir> --stage <s> --label <l> --verdict pass|fail [--overflow]
 *   node stardust/scripts/replica/rounds.mjs decide <gate-dir> --stage <s>
 *        --decision accept-residual|re-prototype|extend --reason "<text>"
 *   node stardust/scripts/replica/rounds.mjs status <gate-dir> [--json]
 *   node stardust/scripts/replica/rounds.mjs count  <gates-root> [--json]
 *
 *   <gate-dir>    stardust/replica/gates/<slug>-<width>   <gates-root>  stardust/replica/gates
 *   --stage       prototype | local-build | published; decide also takes all-pages (gate-all's roster rounds:
 *                 counted and decided, never refused — gate-all does not call check)
 *   check   exit 0 and one line when the round may run; exit 6 and one line on stderr naming the
 *           count and the two ways forward when it may not. Writes the ledger when there is none.
 *   record  appends { label, at, verdict, kind } for the stage; prints the new count.
 *   decide  records { decision, reason, at, counted }.
 *   status  one line per stage with rounds.   count  one row per (gate dir, stage), for reports.
 *
 * Ledger: <gate-dir>/rounds.json, written through a sibling temp file + rename:
 *   { "version": 1, "reconstructed": <ISO, when rebuilt from verdict files>,
 *     "stages": { "<stage>": { "rounds": [ { label, at, verdict, kind } ], "decisions": [ … ] } } }
 *
 * Reconstruction (a gate dir with no readable rounds.json): the verdict-<label>.json files are
 * the rounds, ordered by their `at` (file mtime when absent). Before gate.sh wrote one for every
 * round only `--full` rounds left one, so pixel-only rounds of that past are not counted. Stage =
 * the file's `stage` when it has one (prototype, local-build or published); else published when the label starts with `pub` or the file
 * carries a content-presence probe (gate.sh runs it in the published regime only), else prototype. Verdict as gate.sh exits: none (not counted) on any exit 124, a pixel
 * exit other than 0 / 2 or a probe exit other than 0 / 2; fail on pixel 2, structural or
 * nothing-lost > 0, or exit 2 from chrome-parity, clip-probe, content-presence, unit-geometry or header-contract;
 * else pass. Only matching published measurements can prove an unchanged result.
 * A label never determines whether a round counts.
 *
 * STARDUST_ROUND_CAP=0 turns the refusal off (check always exits 0 and says so); rounds are still
 * recorded — for a project copy that is mid-run when this script arrives.
 *
 * Exit codes: 0 ok, 6 round refused (cap reached or triple closed), 1 ledger or filesystem
 * error, or a decision that does not apply, 125 usage. --help / -h prints this and touches no file.
 */
import { existsSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
export const CAP = 3;
export const STAGES = ['prototype', 'local-build', 'published'];
/** gate-all's published measurements: recorded beside the gate.sh stages, counted, never capped by `check` — its verdict is not gate.sh's. */
export const ROSTER_STAGE = 'all-pages';
export const DECISIONS = ['accept-residual', 're-prototype', 'extend'];
const CLOSING = ['accept-residual'];
const LEDGER = 'rounds.json';

class UsageError extends Error {}
const usage = (msg) => { throw new UsageError(`rounds: ${msg} (see --help)`); };

/** The kind of the next round, given the stage's recorded rounds and this round's verdict. */
export function kindOf(rounds, verdict) {
  if (!rounds.length) return 'first';
  return rounds[rounds.length - 1].verdict === 'pass' && verdict === 'pass' ? 'confirm' : 'fix';
}

const emptyStage = () => ({ rounds: [], decisions: [] });
export const emptyLedger = () => ({ version: 1, stages: {} });
const stageOf = (ledger, stage) => ledger.stages[stage] || emptyStage();

/** Counted rounds, allowance and state of one stage. */
export function tally(ledger, stage) {
  const { rounds, decisions } = stageOf(ledger, stage);
  const confirm = rounds.filter((r) => r.kind === 'confirm').length;
  const unchanged = rounds.filter((r) => r.kind === 'unchanged').length;
  const counted = rounds.length - confirm - unchanged;
  const fix = rounds.filter((r) => r.kind === 'fix').length;
  const extensions = decisions.filter((d) => d.decision === 'extend').length;
  const closed = decisions.find((d) => CLOSING.includes(d.decision)) || null;
  // An extension is one more counted round from where the stage stood when it was granted — a stage already over
  // the cap (a failed confirmation, a reconstructed ledger) would otherwise get nothing from it.
  const allowance = decisions.filter((d) => d.decision === 'extend').reduce((a, d) => Math.max(a, Number(d.counted) || 0) + 1, CAP);
  const last = rounds[rounds.length - 1] || null;
  return { rounds: rounds.length, counted, fix, confirm, unchanged, extensions, allowance,
    closed, last, over: Math.max(0, counted - allowance) };
}

/** May the next round run? → { ok, reason } — pure. */
export function mayRun(ledger, stage) {
  const t = tally(ledger, stage);
  if (t.closed) return { ok: false, why: 'closed', t };
  if (t.counted < t.allowance) return { ok: true, why: 'budget', t };
  if (t.last && t.last.verdict === 'pass') return { ok: true, why: 'confirmation', t };
  if (t.last && t.last.overflow) return { ok: true, why: 'overflow', t };
  return { ok: false, why: 'cap', t };
}

/** gate.sh's exit rule over one verdict-<label>.json → 'pass' | 'fail' | null (no verdict). */
export function verdictOf(v) {
  if (!v || typeof v !== 'object' || !v.pixel || v.pending) return null; // pending: a --full round whose probes never finished
  const probes = v.probes && typeof v.probes === 'object' ? v.probes : {};
  const rcs = Object.values(probes).map((p) => Number(p && p.rc));
  const pixel = Number(v.pixel.rc);
  if (![0, 2].includes(pixel) || rcs.some((rc) => ![0, 2].includes(rc))) return null;
  const rc = (name) => Number(probes[name]?.rc ?? 0);
  const fail = pixel === 2 || Number(v.structural) > 0 || Number(v.nothingLost) > 0
    || ['chrome-parity', 'clip-probe', 'content-presence', 'unit-geometry', 'header-contract'].some((p) => rc(p) === 2);
  return fail ? 'fail' : 'pass';
}

export const stageOfVerdict = (label, v) => (STAGES.includes(v?.stage) ? v.stage : /^pub/i.test(label) || Boolean(v?.probes?.['content-presence']) ? 'published' : 'prototype');

/** Rebuild a ledger from the verdict-*.json files of a gate dir (header § Reconstruction). `skipLabel`: this round's own file. */
export function reconstruct(dir, { skipLabel = null } = {}) {
  const ledger = emptyLedger();
  let names = [];
  try { names = readdirSync(dir); } catch { return ledger; }
  const found = [];
  for (const name of names) {
    const m = /^verdict-(.+)\.json$/.exec(name);
    if (!m || m[1] === skipLabel) continue;
    let v; let at;
    try { v = JSON.parse(readFileSync(join(dir, name), 'utf8')); } catch { continue; }
    const verdict = verdictOf(v);
    if (!verdict) continue;
    try { at = typeof v.at === 'string' && !Number.isNaN(Date.parse(v.at)) ? v.at : statSync(join(dir, name)).mtime.toISOString(); } catch { continue; }
    found.push({ label: String(v.round ?? m[1]), at, verdict, stage: stageOfVerdict(m[1], v),
      measurement: v.measurement, overflow: v.overflow });
  }
  found.sort((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.label.localeCompare(b.label));
  for (const r of found) record(ledger, r.stage, r.label, r.verdict, r);
  if (found.length) ledger.reconstructed = new Date().toISOString();
  return ledger;
}

function valid(ledger) {
  return ledger && typeof ledger === 'object' && ledger.stages && typeof ledger.stages === 'object'
    && Object.values(ledger.stages).every((s) => s && Array.isArray(s.rounds) && Array.isArray(s.decisions));
}

/** The gate dir's ledger; rebuilt from the verdict files when rounds.json is absent or unreadable. */
export function load(dir, opts = {}) {
  const file = join(dir, LEDGER);
  if (existsSync(file)) {
    try {
      const ledger = JSON.parse(readFileSync(file, 'utf8'));
      if (valid(ledger)) return { ledger, source: 'ledger' };
    } catch { /* fall through: rebuild */ }
    return { ledger: reconstruct(dir, opts), source: 'reconstructed (rounds.json unreadable)' };
  }
  return { ledger: reconstruct(dir, opts), source: 'reconstructed' };
}

/** Atomic write: a sibling temp file, then rename — a crash leaves the previous ledger intact. */
export function save(dir, ledger) {
  const file = join(dir, LEDGER);
  const tmp = `${file}.${process.pid}.tmp`;
  try {
    writeFileSync(tmp, `${JSON.stringify(ledger, null, 2)}\n`);
    renameSync(tmp, file);
  } catch (e) {
    rmSync(tmp, { force: true });
    throw e;
  }
}

/** Record a verdict. A repeated failure needs proof from the published capture. */
export function record(ledger, stage, label, verdict, options = {}) {
  const { at = new Date().toISOString(), overflow, measurement } = options;
  const { rounds } = (ledger.stages[stage] ||= emptyStage());
  const round = { label, at, verdict, kind: kindOf(rounds, verdict) };
  if (overflow && verdict === 'fail') round.overflow = true;
  const published = stage === 'published' || stage === ROSTER_STAGE;
  if (published && /^[a-f0-9]{64}$/.test(measurement)) {
    round.measurement = measurement;
    const last = rounds.at(-1);
    if (last?.measurement === measurement && last.verdict === verdict
        && last.overflow === round.overflow) {
      round.unchanged = true;
      if (verdict === 'fail') round.kind = 'unchanged';
    }
  }
  rounds.push(round);
  return round;
}

/** Apply a decision → { error } or { entry }. `files`: the gate dir's file names (extend's evidence check). */
export function decide(ledger, stage, decision, reason, files = [], at = new Date().toISOString()) {
  if (!String(reason || '').trim()) return { error: 'a decision needs --reason' };
  const check = mayRun(ledger, stage);
  if (check.t.closed) return { error: `${stage} is already closed (${check.t.closed.decision})` };
  if (decision === 're-prototype') {
    // The rebuilt prototype is a new page to gate: every stage starts again, once per gate dir; the spent rounds stay in `history`.
    if ((ledger.history || []).length) return { error: 'this page was already re-prototyped once — accept-residual is the remaining decision' };
    const entry = { decision, reason: reason.trim(), at, counted: check.t.counted, stage };
    (ledger.history ||= []).push({ stages: ledger.stages, decision: entry });
    ledger.stages = {};
    return { entry };
  }
  if (decision === 'accept-residual' && check.t.last && check.t.last.overflow) return { error: 'the last round failed the horizontal-overflow assert — overflow is not a residual; fix it and re-run (that round is not refused)' };
  if (decision === 'extend') {
    if (check.t.extensions) return { error: 'the one extension of this page, width and stage is spent — decide accept-residual or re-prototype' };
    if (check.why !== 'cap') return { error: `extend applies only when the cap is reached (${check.t.counted} of ${check.t.allowance} counted rounds spent${check.why === 'confirmation' ? '; the last round passed — a confirmation is free' : ''})` };
    if (!files.some((f) => f !== LEDGER && reason.includes(f))) return { error: 'extend needs a --reason naming the instrument evidence: a file in the gate dir (e.g. live.capture.json, overflow-<label>.txt)' };
  }
  const s = (ledger.stages[stage] ||= emptyStage());
  const entry = { decision, reason: reason.trim(), at, counted: check.t.counted };
  s.decisions.push(entry);
  return { entry };
}

function describe(t) {
  let kinds = 'first + ' + t.fix + ' fix';
  if (t.confirm) {
    kinds += ', ' + t.confirm + ' confirmation' + (t.confirm === 1 ? '' : 's') + ' free';
  }
  if (t.unchanged) kinds += ', ' + t.unchanged + ' unchanged';
  if (t.extensions) kinds += ', ' + t.extensions + ' extension' + (t.extensions === 1 ? '' : 's');
  return t.counted + ' of ' + t.allowance + ' counted rounds (' + kinds + ')';
}

function statusLine(name, stage, t, rounds) {
  const state = t.closed ? `closed: ${t.closed.decision}` : t.over ? `OVER the cap by ${t.over}` : t.counted >= t.allowance ? 'cap reached' : `${t.allowance - t.counted} left`;
  const list = rounds.map((r) => {
    const suffix = r.unchanged ? '(unchanged)' : r.kind === 'confirm' ? '(confirm)' : '';
    return r.label + ':' + r.verdict + suffix;
  }).join(' ');
  return `${name} ${stage} — ${t.rounds ? describe(t) : '0 rounds'} — ${state}${list ? ` — ${list}` : ''}`;
}

/** Rows for every gate dir under a gates root that has rounds (ledger or verdict files). */
export function countAll(root) {
  const rows = [];
  let names = [];
  try { names = readdirSync(root).sort(); } catch { return rows; }
  for (const name of names) {
    const dir = join(root, name);
    try { if (!statSync(dir).isDirectory()) continue; } catch { continue; }
    const m = /^(.+)-(\d+)$/.exec(name);
    const { ledger, source } = load(dir);
    for (const stage of [...STAGES, ROSTER_STAGE]) {
      const t = tally(ledger, stage);
      if (!t.rounds && !stageOf(ledger, stage).decisions.length) continue;
      const decision = t.closed?.decision ?? (t.extensions ? 'extend×' + t.extensions : '');
      rows.push({
        dir: name, slug: m ? m[1] : name, width: m ? Number(m[2]) : null, stage,
        rounds: t.rounds, counted: t.counted, fix: t.fix, confirm: t.confirm,
        unchanged: t.unchanged,
        allowance: t.allowance, over: t.over, decision,
        source: source === 'ledger' ? 'ledger' : 'verdict files',
      });
    }
  }
  return rows;
}

function help() {
  const src = readFileSync(SELF, 'utf8');
  return src.slice(src.indexOf('/**') + 3, src.indexOf('*/')).split('\n').map((l) => l.replace(/^ \* ?/, '')).join('\n').trim();
}

function parse(argv) {
  const [cmd, target, ...rest] = argv;
  const flags = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i];
    if (a === '--json') { flags.json = true; continue; }
    if (a === '--overflow') { flags.overflow = true; continue; }
    if (!['--stage', '--label', '--verdict', '--decision', '--reason'].includes(a)) usage(`unknown argument ${a}`);
    if (rest[i + 1] === undefined) usage(`${a} needs a value`);
    flags[a.slice(2)] = rest[++i];
  }
  return { cmd, target, flags };
}

export function main(argv, env = process.env) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) { console.log(help()); return 0; }
  const { cmd, target, flags } = parse(argv);
  if (!['check', 'record', 'decide', 'status', 'count'].includes(cmd)) usage(`unknown subcommand ${cmd}`);
  if (!target) usage(`${cmd} needs a ${cmd === 'count' ? 'gates root' : 'gate dir'}`);
  const need = (k, among) => {
    if (flags[k] === undefined) usage(`${cmd} needs --${k}`);
    if (among && !among.includes(flags[k])) usage(`--${k} is one of ${among.join(' | ')} (got ${flags[k]})`);
    return flags[k];
  };
  const name = basename(target.replace(/\/+$/, ''));

  if (cmd === 'count') {
    const rows = countAll(target);
    if (flags.json) { console.log(JSON.stringify(rows, null, 2)); return 0; }
    if (!rows.length) { console.log(`rounds: no gate dir with rounds under ${target}`); return 0; }
    const w = Math.max(8, ...rows.map((r) => r.dir.length));
    console.log('gate dir'.padEnd(w) + '  ' + 'stage'.padEnd(11)
      + '  rounds counted fix confirm cap over unchanged  decision  source');
    for (const r of rows) {
      const cells = [r.dir.padEnd(w), r.stage.padEnd(11), String(r.rounds).padStart(6),
        String(r.counted).padStart(7), String(r.fix).padStart(3), String(r.confirm).padStart(7),
        String(r.allowance).padStart(3), String(r.over).padStart(4),
        String(r.unchanged).padStart(9)];
      console.log(cells.join('  ') + '  ' + (r.decision || '-') + '  ' + r.source);
    }
    const over = rows.filter((r) => r.over > 0);
    console.log(`rounds: ${rows.length} (gate dir, stage) row(s); ${over.length} over the cap`);
    return 0;
  }

  if (cmd === 'status') {
    const { ledger, source } = load(target);
    const stages = STAGES.concat(stageOf(ledger, ROSTER_STAGE).rounds.length ? [ROSTER_STAGE] : []);
    if (flags.json) {
      const counts = Object.fromEntries(stages.map((s) => [s, tally(ledger, s)]));
      console.log(JSON.stringify({ source, ledger, tally: counts }, null, 2));
      return 0;
    }
    for (const stage of stages) {
      console.log(statusLine(name, stage, tally(ledger, stage), stageOf(ledger, stage).rounds));
    }
    if (source !== 'ledger') console.log(`rounds: ${source} from the verdict-*.json files in ${target}`);
    return 0;
  }

  const stage = need('stage', cmd === 'decide' ? [...STAGES, ROSTER_STAGE] : STAGES);

  if (cmd === 'check') {
    const label = need('label');
    const { ledger, source } = load(target);
    if (source !== 'ledger' && existsSync(target)) save(target, ledger);
    const { ok, why, t } = mayRun(ledger, stage);
    if (env.STARDUST_ROUND_CAP === '0') {
      console.log(`rounds: ${name} ${stage} — cap check off (STARDUST_ROUND_CAP=0); ${describe(t)}${ok ? '' : ' — this round would be refused'}`);
      return 0;
    }
    if (ok) {
      console.log(`rounds: ${name} ${stage} — round "${label}" may run: ${t.rounds ? describe(t) : 'the first round (the map)'}${why === 'confirmation' ? '; the last round passed, so a PASS here is its confirmation (a FAIL counts)' : why === 'overflow' ? '; the last round failed the horizontal-overflow assert, which no cap waives' : ''}`);
      return 0;
    }
    const decideCmd = `node ${process.argv[1] && existsSync(process.argv[1]) ? process.argv[1] : 'stardust/scripts/replica/rounds.mjs'} decide ${target} --stage ${stage}`;
    if (why === 'closed') console.error(`rounds: ${name} ${stage} — round "${label}" refused: closed by the recorded decision ${t.closed.decision} ("${t.closed.reason}") after ${describe(t)} — act on it (source-fidelity-gate.md § Iteration discipline)`);
    else console.error(`rounds: ${name} ${stage} — round "${label}" refused: ${describe(t)} spent, the last one a FAIL. Two ways forward: (1) decide — ${decideCmd} --decision accept-residual|re-prototype --reason "<why>"; (2) only when a counted round measured an instrument defect — ${decideCmd} --decision extend --reason "<the evidence file and the defect>" (one more round)`);
    return 6;
  }

  if (cmd === 'record') {
    const label = need('label');
    const verdict = need('verdict', ['pass', 'fail']);
    const { ledger } = load(target, { skipLabel: label });
    let measurement;
    if (stage === 'published' && basename(label) === label) {
      const file = join(target, 'verdict-' + label + '.json');
      if (existsSync(file)) {
        const data = JSON.parse(readFileSync(file, 'utf8'));
        if (data.stage === stage && data.round === label && verdictOf(data) === verdict) {
          measurement = data.measurement;
        }
      }
    }
    const round = record(ledger, stage, label, verdict, { overflow: flags.overflow, measurement });
    save(target, ledger);
    const t = tally(ledger, stage);
    if (round.unchanged) console.log('gate.sh: unchanged ' + verdict.toUpperCase() + ', no charge');
    console.log(`rounds: ${name} ${stage} — recorded "${label}" ${verdict} as ${round.kind}: ${describe(t)}${t.over ? ` — OVER the cap by ${t.over}` : !t.closed && t.counted >= t.allowance && verdict === 'fail' ? ' — cap reached: the next round needs a decision (rounds.mjs decide)' : ''}`);
    return 0;
  }

  // decide
  const decision = need('decision', DECISIONS);
  const reason = need('reason');
  const { ledger } = load(target);
  let files = [];
  try { files = readdirSync(target); } catch { /* no gate dir: no evidence to name */ }
  const { error, entry } = decide(ledger, stage, decision, reason, files);
  if (error) { console.error(`rounds: ${name} ${stage} — ${error}`); return 1; }
  save(target, ledger);
  console.log(`rounds: ${name} ${stage} — decision ${entry.decision} recorded after ${entry.counted} counted round(s): ${decision === 'extend' ? 'one more counted round may run' : decision === 're-prototype' ? 'every stage starts again for the rebuilt prototype' : 'closed — no further round'}`);
  return 0;
}

let isMain = false;
try { isMain = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === SELF; } catch { /* not the entry point */ }
if (isMain) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (e) {
    console.error(e instanceof UsageError ? e.message : `rounds: ${e.message}`);
    process.exitCode = e instanceof UsageError ? 125 : 1;
  }
}
