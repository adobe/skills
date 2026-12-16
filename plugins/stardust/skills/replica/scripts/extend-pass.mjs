#!/usr/bin/env node
/**
 * skills/replica/scripts/extend-pass.mjs: open and close an extend pass of replica (reference/extend-pass.md). These
 * are the two fixed sequences that decide what one run leaves for the next: the opening checks and snapshot, and the end.
 * Run it from the project root, a git repository.
 *
 * Usage:
 *   node stardust/scripts/replica/extend-pass.mjs open [--extend-next <n> | --extend <url,...>]
 *   node stardust/scripts/replica/extend-pass.mjs close [--detail "<the extend end detail>"]
 *
 *   open    reads the last replica line of stardust/status.jsonl.
 *           A pass is open (a line of track x<N> other than `extend end`): it resumes that pass, whatever the flags.
 *           Before the pass's `extract start` it makes each missing piece again (request.txt and base.txt from the
 *           `extend start` detail, the spec copy, spec-freeze.json) and never replaces one. opening.paths and
 *           content-freeze.json are never made again: one missing writes a `blocked` line and exits 1. After
 *           `extract start`, any missing piece does. Prints `resumed x<N>: <pass dir>`.
 *           The run is delivered (`handoff end` with no track, or `extend end`): it opens pass x1, or x<N+1>.
 *           It stops, exit 1 with nothing written, when
 *             - `git status --porcelain -- content/` lists anything but the deploy scripts' own files
 *               (content/.deploy-allow, .deploy-ledger.json, .deploy-log.jsonl).
 *             - a foundation file changed since the site was delivered. The delivered manifest
 *               (stardust/rollout/foundation-freeze.json) is compared with the tree. Where they differ, the commit
 *               that holds the closing ledger line says what was delivered: when every differing file is the same
 *               there as in the tree, the manifest is only older than the delivery (a first run applied a
 *               foundation request and did not freeze again). It is then frozen again from its own paths, and
 *               the pass opens. Any other difference is named, one path per line. So is a checkout where git
 *               cannot say what was delivered (shallow, or the closing line not committed).
 *             - the project holds no design spec.
 *           Then it writes four files in <pass dir>: request.txt, base.txt (HEAD), content-freeze.json, and
 *           opening.paths (every `.html` under content/, ignored ones too). It appends `extend start --track
 *           x<N>`, copies the spec to <pass dir>/spec/ and writes spec-freeze.json. Prints `opened x<N>: <pass
 *           dir>`. The spec is what a pass never changes: stardust/current/design/, stardust/migration.json,
 *           design/DESIGN.md, design/PRODUCT.md, design/context.json and the root links DESIGN.md and PRODUCT.md
 *           (in a project made before the design/ folder: its PRODUCT.md, DESIGN.md and DESIGN.json, at the root
 *           and under stardust/current/). The tokens and block contracts under design/ follow the code.
 *   close   ends the open pass. Exit 1, the pass left open, when a replica phase of its track is still open or the
 *           spec changed (the lines of the spec check are printed: restore the spec, then close again). Else it
 *           prints the content report (`changed` / `missing`: opening documents the owner edited, to name in the
 *           report, and `added`: the pass's own), appends `extend end --track x<N> --detail <detail>`, removes
 *           content/.deploy-allow and commits the ledger and that removal (`replica extend x<N> end: <detail>`).
 *           It never pushes. --detail is required. With no pass open and the last replica line an `extend end`, it
 *           only finishes that close: removes a guard still there and commits. Prints `closed x<N>: <detail>`.
 *
 * Exit codes: 0 ok · 1 stopped, the reason on stderr · 2 usage, or no pass to close. --help / -h prints this usage
 * and touches no file.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SELF = fileURLToPath(import.meta.url);
// The shared rules (contracts.mjs), found the way every skill's scripts find them: plugin tree, project copy, flat.
const CONTRACTS = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs', './stardust/contracts.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));

class UsageError extends Error {}
class Stop extends Error {}
const usage = (m) => { throw new UsageError(`extend-pass: ${m} (see --help)`); };
const stop = (m) => { throw new Stop(`extend-pass: ${m}`); };

const MANIFEST = 'stardust/rollout/foundation-freeze.json';
const LEDGER = 'stardust/status.jsonl';
const GUARD = 'content/.deploy-allow';
// The spec a pass never changes, as paths that exist or not. With the design/ folder: what extract writes
// (stardust/current/design, and the module catalog in stardust/migration.json), the promoted prose, and the root
// links. The tokens and block contracts under design/ follow the code in Phase 5 (preserve-direction.md § 5): not
// frozen. The last five are the spec files of a project made before the design/ folder.
const SPEC = ['stardust/current/design', 'stardust/migration.json', 'design/DESIGN.md', 'design/PRODUCT.md', 'design/context.json', 'PRODUCT.md', 'DESIGN.md',
  'DESIGN.json', 'stardust/current/PRODUCT.md', 'stardust/current/DESIGN.md', 'stardust/current/DESIGN.json'];
const hasEntry = (f) => Boolean(lstatSync(f, { throwIfNoEntry: false }));   // a link counts, whatever it points at
const SKILL = 'stardust:replica';
const passDir = (track) => `stardust/replica/extend/${track}`;
const isPass = (track) => /^x[1-9]\d*$/.test(track || '');

const git = (...args) => {
  const r = spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 });
  if (r.error) stop(`git is needed and did not run (${r.error.code || r.error.message})`);
  return { code: r.status, out: r.stdout, err: r.stderr };
};
const gitOk = (...args) => { const r = git(...args); if (r.code !== 0) stop(`git ${args[0]} failed: ${r.err.trim().split('\n')[0]}`); return r.out; };

/** { last, track, open }: the last replica line, and the pass it leaves open (a line of track x<N> but `extend end`). Pure. */
export function passState(lines) {
  const last = lines.filter((l) => l && l.skill === SKILL).at(-1) || null;
  const track = last && last.track ? String(last.track).toLowerCase() : null;
  const closing = Boolean(last) && last.event === 'end' && ((last.phase === 'handoff' && !track) || (last.phase === 'extend' && isPass(track)));
  return { last, track, closing, open: Boolean(last) && isPass(track) && !(last.phase === 'extend' && last.event === 'end') };
}
const named = (l) => (l ? `${l.phase} ${l.event}${l.track ? ` [${l.track}]` : ''}` : 'none');

// The commit that first holds the closing ledger line: what that run delivered. null with the reason when git cannot say.
function deliveryCommit(lines, last) {
  if (gitOk('rev-parse', '--is-shallow-repository').trim() === 'true') return { why: 'the checkout is shallow: fetch the history (git fetch --unshallow)' };
  const text = readFileSync(LEDGER, 'utf8').split('\n');
  const n = text.findLastIndex((raw) => { try { const l = JSON.parse(raw); return l.ts === last.ts && l.phase === last.phase && l.event === last.event && l.skill === last.skill; } catch { return false; } }) + 1;
  const blame = git('blame', '--porcelain', '-L', `${n},${n}`, '--', LEDGER);
  const sha = blame.code === 0 ? blame.out.split(' ')[0] : '';
  if (!/^[0-9a-f]{40}$/.test(sha) || /^0+$/.test(sha)) return { why: `the closing ledger line is not committed: commit ${LEDGER} first` };
  return { sha };
}

// The foundation must be what the last run delivered. A manifest that is only older than the delivery is frozen again.
async function foundationAsDelivered(lines, last, freezer) {
  const d = freezer.drift({ root: '.', manifest: MANIFEST });
  const differing = [...d.changed, ...d.missing, ...d.added];
  if (!differing.length) return '';
  const fix = `revert them, or record them as delivered: node stardust/scripts/replica/foundation-freeze.mjs freeze --from ${MANIFEST}`;
  const at = deliveryCommit(lines, last);
  if (!at.sha) stop(`the foundation differs from ${MANIFEST} and git cannot say what was delivered (${at.why}) — nothing was written\n${differing.map((p) => `  ${p}`).join('\n')}\n${fix}`);
  const after = differing.filter((p) => git('diff', '--quiet', at.sha, '--', p).code !== 0 || (!d.missing.includes(p) && git('cat-file', '-e', `${at.sha}:${p}`).code !== 0));
  if (after.length) stop(`${after.length} foundation file(s) changed since the site was delivered (commit ${at.sha.slice(0, 8)}, ${named(last)}); the pass's checkpoints would push them — nothing was written\n${after.map((p) => `  ${p}`).join('\n')}\n${fix}`);
  const { log, error } = console; const said = []; console.log = () => {}; console.error = (m) => said.push(String(m));
  let code;
  try { code = freezer.freeze({ root: '.', out: MANIFEST, from: MANIFEST }); } finally { console.log = log; console.error = error; }
  if (code !== 0) stop(`${MANIFEST} is older than the delivery, and the foundation manifest was not frozen again — nothing was written\n${said.join('\n')}`);
  return `${MANIFEST} was older than the delivery (commit ${at.sha.slice(0, 8)}): frozen again as delivered, ${differing.length} file(s)`;
}

const write = (file, text) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text); };
function specCopy(X, freezer) {
  for (const f of SPEC) {
    if (!hasEntry(f) || hasEntry(join(X, 'spec', f))) continue;
    mkdirSync(dirname(join(X, 'spec', f)), { recursive: true });
    cpSync(f, join(X, 'spec', f), { recursive: true, preserveTimestamps: true, verbatimSymlinks: true });   // a link stays a link
  }
  if (existsSync(join(X, 'spec-freeze.json'))) return;
  const code = quietly(() => freezer.freeze({ root: '.', out: join(X, 'spec-freeze.json'), pathsIfPresent: SPEC.join(',') }));
  if (code !== 0) stop(`the spec of the pass was not frozen (${X}/spec-freeze.json, foundation-freeze exit ${code}) — send the same command again once that is settled`);
}
function quietly(fn) {
  const { log, error } = console; console.log = () => {}; console.error = () => {};
  try { return fn(); } finally { console.log = log; console.error = error; }
}

async function open(o, { ledger, freezer, roster }) {
  if (!existsSync(LEDGER)) stop(`${LEDGER} not found: run it from the root of a delivered replica project`);
  const { lines } = ledger.readLines('stardust');
  const state = passState(lines);
  const append = (fields) => ledger.appendLine('stardust', ledger.buildLine({ skill: 'replica', phase: 'extend', ...fields }));
  if (state.open) {
    const X = passDir(state.track);
    const block = (what) => {
      append({ event: 'blocked', track: state.track, detail: `${what}: the opening of pass ${state.track} is incomplete and is never made again`, next: `restore it from the pass's last checkpoint (git checkout -- ${X}), then send the same command` });
      stop(`${what} — a \`blocked\` line was written; restore it from the last checkpoint (git checkout -- ${X})`);
    };
    for (const f of ['opening.paths', 'content-freeze.json']) if (!existsSync(join(X, f))) block(`${X}/${f} missing, and it is never made again`);
    const start = lines.findLast((l) => l.skill === SKILL && l.phase === 'extend' && l.event === 'start' && String(l.track).toLowerCase() === state.track);
    const [request, base] = String((start && start.detail) || '').split(' @ ');
    const missing = [...(existsSync(join(X, 'request.txt')) ? [] : ['request.txt']), ...(existsSync(join(X, 'base.txt')) ? [] : ['base.txt']), ...(existsSync(join(X, 'spec-freeze.json')) ? [] : ['spec-freeze.json'])];
    if (ledger.openStart(lines, SKILL, 'extract', state.track) || lines.some((l) => l.skill === SKILL && l.phase === 'extract' && String(l.track || '').toLowerCase() === state.track)) {
      if (missing.length) block(`${X}/${missing[0]} missing after the extract of the pass started`);
    } else {
      if (missing.includes('request.txt')) write(join(X, 'request.txt'), `--${request}\n`);
      if (missing.includes('base.txt') && base) write(join(X, 'base.txt'), `${base}\n`);
      specCopy(X, freezer);
    }
    console.log(`resumed ${state.track}: ${X}`);
    return 0;
  }
  if (!state.closing) stop(`no pass opens here: the run is not delivered (last replica line: ${named(state.last)})`);
  if (!o.request) usage('open needs --extend-next <n> or --extend <url,...>: no pass is open to resume');
  // the deploy scripts keep their own state under content/ (.deploy-allow, .deploy-ledger.json, .deploy-log.jsonl): not an owner's edit
  const dirty = gitOk('status', '--porcelain', '--', 'content/').split('\n').filter((l) => l.trim() && !/^content\/\.deploy-[^/]*\/?$/.test(l.slice(3)));
  if (dirty.length) stop(`uncommitted changes under content/ — the owner settles them first; nothing was written\n${dirty.map((l) => `  ${l}`).join('\n')}`);
  if (!SPEC.some(hasEntry)) stop(`no design spec found (${SPEC[0]}, design/DESIGN.md, or the spec files of an older project): not a delivered replica run — nothing was written`);
  // the snapshot is read whole before the first write, the manifest's included: a content tree that cannot be read
  // leaves no half-made pass
  if (!existsSync('content')) stop('content/ not found: not a delivered replica run — nothing was written');
  const documents = roster.documents('content'); const bytes = freezer.snapshot('.', ['content']);
  const track = state.last.phase === 'extend' ? `x${Number(state.track.slice(1)) + 1}` : 'x1';
  const X = passDir(track); const head = gitOk('rev-parse', 'HEAD').trim();
  const note = await foundationAsDelivered(lines, state.last, freezer);   // the last stop, and the first write
  write(join(X, 'request.txt'), `--${o.request}\n`); write(join(X, 'base.txt'), `${head}\n`);
  write(join(X, 'opening.paths'), documents.map((f) => `/${f}\n`).join(''));
  write(join(X, 'content-freeze.json'), `${JSON.stringify({ frozenAt: new Date().toISOString(), root: '.', paths: ['content'], files: bytes }, null, 2)}\n`);
  append({ event: 'start', track, detail: `${o.request} @ ${head}` });
  specCopy(X, freezer);
  if (note) console.log(note);
  console.log(`opened ${track}: ${X}`);
  return 0;
}

// The guard's removal and the closing line, in one commit of their own two paths: nothing else staged goes with it.
function commitClose(track, detail) {
  const paths = [LEDGER, GUARD].filter((p) => git('ls-files', '--error-unmatch', '--', p).code === 0);
  if (!paths.length || !gitOk('status', '--porcelain', '--', ...paths).trim()) return;
  gitOk('commit', '-q', '-m', `replica extend ${track} end: ${detail}`, '--', ...paths);
}

async function close(o, { ledger, freezer }) {
  if (!existsSync(LEDGER)) usage(`${LEDGER} not found: no pass to close`);
  const { lines } = ledger.readLines('stardust');
  const state = passState(lines);
  if (!state.open) {
    if (!(state.closing && state.last.phase === 'extend')) usage(`no pass to close (last replica line: ${named(state.last)})`);
    rmSync(GUARD, { force: true });   // a close that was cut short after its `extend end` line
    commitClose(state.track, state.last.detail || 'closed');
    console.log(`closed ${state.track}: ${state.last.detail || ''}`);
    return 0;
  }
  if (!o.detail) usage('close needs --detail "<n> pages delivered (x<N>), <total> live", or the rejected / 0-pages detail');
  const X = passDir(state.track);
  const still = [...new Set(lines.filter((l) => l.skill === SKILL && l.phase !== 'extend' && String(l.track || '').toLowerCase() === state.track).map((l) => l.phase))]
    .filter((phase) => ledger.openStart(lines, SKILL, phase, state.track));
  if (still.length) stop(`${SKILL} ${still[0]} of pass ${state.track} is still open — write its end line first; the pass stays open`);
  if (existsSync(join(X, 'spec-freeze.json')) && freezer.check({ root: '.', manifest: join(X, 'spec-freeze.json') }) !== 0) {
    stop(`the spec changed during pass ${state.track} — copy each changed or missing file back from ${X}/spec/, delete each added one, then close again; the pass stays open`);
  }
  if (existsSync(join(X, 'content-freeze.json'))) freezer.check({ root: '.', manifest: join(X, 'content-freeze.json') });
  ledger.appendLine('stardust', ledger.buildLine({ skill: 'replica', phase: 'extend', event: 'end', track: state.track, detail: o.detail }));
  rmSync(GUARD, { force: true });
  commitClose(state.track, ledger.oneLine(o.detail));
  console.log(`closed ${state.track}: ${ledger.oneLine(o.detail)}`);
  return 0;
}

export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (cmd !== 'open' && cmd !== 'close') usage(cmd ? `unknown command ${cmd}` : 'command required: open | close');
  const o = { cmd, request: null, detail: null };
  const flags = cmd === 'open' ? ['--extend-next', '--extend'] : ['--detail'];
  for (let i = 0; i < rest.length; i += 2) {
    const flag = rest[i]; const v = rest[i + 1];
    if (!flags.includes(flag)) usage(`unknown argument for ${cmd}: ${flag}`);
    if (v === undefined || !v.trim()) usage(`${flag} needs a value`);
    if (flag === '--detail') o.detail = v;
    else if (o.request) usage('--extend and --extend-next are exclusive');
    else if (flag === '--extend-next') { if (!/^[1-9]\d*$/.test(v)) usage(`--extend-next takes a positive integer, got ${v}`); o.request = `extend-next ${v}`; }
    else o.request = `extend ${v}`;
  }
  return o;
}

const help = () => readFileSync(SELF, 'utf8').match(/\/\*\*[\s\S]*?\*\//)[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim();

export async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(help()); return 0; }
  try {
    const o = parseArgs(argv);
    if (!CONTRACTS) stop('contracts.mjs not found (looked in ../../stardust/scripts/, ../stardust/ and ./stardust/) — copy the master skill\'s scripts dir to stardust/scripts/stardust/');
    const { loadSibling } = await import(CONTRACTS.href);
    const deps = { ledger: await loadSibling('stardust', 'ledger.mjs'), freezer: await loadSibling('replica', 'foundation-freeze.mjs'), roster: await loadSibling('replica', 'extend-roster.mjs') };
    if (git('rev-parse', '--show-toplevel').code !== 0) stop('not a git repository: a delivered project is one, and the pass is checked against its commits');
    return await (o.cmd === 'open' ? open(o, deps) : close(o, deps));
  } catch (e) {
    if (e instanceof UsageError) { console.error(e.message); return 2; }
    if (e instanceof Stop) { console.error(e.message); return 1; }
    console.error(`extend-pass: ${e.message}`); return 1;
  }
}

let isMain = false;
try { isMain = Boolean(process.argv[1]) && realpathSync(process.argv[1]) === SELF; } catch { /* not run as a script */ }
if (isMain) process.exit(await main(process.argv.slice(2)));
