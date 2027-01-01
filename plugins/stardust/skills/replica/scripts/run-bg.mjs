#!/usr/bin/env node
/**
 * skills/replica/scripts/run-bg.mjs
 *
 * Run an instrument in the background and wait for it in bounded slices, so
 * that no single agent step blocks for longer than a few minutes and no
 * step returns an instrument's whole output into the agent's context.
 *
 * Why: in a hands-off replica session (2026-09-18, 26-page site, 1440+360)
 * one gate batch was launched as three parallel shell steps — each
 * `sleep 5|10|15;` then two gate rounds and a content-diff — and the next
 * model call came 15 minutes later. The agent's prompt cache lives five
 * minutes from the start of the last call, so that call re-wrote the whole
 * 513k-token context at the cache-write price: $6.30 for one silent gap, more
 * than the gate rounds it waited for. Every other gap in that session stayed
 * under 184 s and the session ran a 96% cache-hit ratio. The rule that falls out:
 * an instrument may run as long as it needs, but the STEP that waits for it
 * must return inside the cache lifetime, and must return a verdict summary —
 * the full output belongs in a log file the agent reads by `log --grep`.
 *
 * Usage:
 *   node run-bg.mjs start --name <job> [--timeout <s>] [--slots <n>] -- <cmd> [args…]
 *   node run-bg.mjs wait   [--max <s>] [--tail <n>] [--grep <re>] [<job>…]
 *   node run-bg.mjs wait   --commit [--max <s>] [<job>…]
 *   node run-bg.mjs status [--tail <n>] [--grep <re>] [<job>…]
 *   node run-bg.mjs log    <job> [--tail <n>] [--grep <re>]
 *   node run-bg.mjs clean  [--all]
 *   (every form: [--dir <d>], default stardust/.work/replica/bg, env RUN_BG_DIR)
 *   A value flag (--name --dir --timeout --slots --max --tail --grep) followed by
 *   nothing or by another --flag is a usage error (exit 125) naming the flag —
 *   never a silently swallowed value.
 *
 * start  returns at once. The job runs detached under run-capped.mjs
 *        (a deadline always applies — a background job without one is the
 *        hang class run-capped exists for; § Deadline below) in its own process
 *        group, stdout+stderr in <dir>/<job>.log, state in <dir>/<job>.json.
 *        --slots (default 3; env RUN_BG_SLOTS, else STARDUST_BROWSER_SLOTS) is a
 *        soft concurrency cap: a job waits, first come first served, until fewer
 *        than that many jobs are running (one with more slots does not wait for
 *        those that queue under fewer). Both sides of the number: each capture
 *        is a Chromium and one `gate.sh --full` round holds three of them at its
 *        peak (the three probes run in parallel), so the cap bounds the Chromiums
 *        at three per slot; yet at 3 slots a recorded hands-off fan-out (several
 *        subagents and the main agent on one pool) still queued 84 of its 272 jobs
 *        for more than 10 s (90th percentile 78 s, longest 210 s) with no memory
 *        pressure. So 3 is the default; RUN_BG_SLOTS lowers it on a small machine
 *        or raises it on a large one. Start the jobs all at once and let the
 *        slots pace them — no `sleep N;` staggering.
 * wait   polls until the named jobs (default: every job unfinished when the
 *        wait began; if none, the latest batch — jobs ended within 10 min of the
 *        newest; --all: every job on disk) have ended, or --max seconds pass
 *        (default 100; clamped to 110 — the agent's shell tool's default timeout
 *        is about two minutes and applies only to a call that declares none, so
 *        110 s returns inside that default even when the agent forgets to declare
 *        one; a declared longer timeout is honoured — a recorded run completed
 *        waits of 179–181 s under a declared 200 s. 110 s also leaves node
 *        startup and the report their room (a site of more than 150 pages in
 *        stardust/state.json: 240, with a timeout of 300 s declared), and still returns well inside the
 *        context cache's five minutes from the start of the previous model
 *        request), then prints
 *        one line per job and, for ended jobs, its verdict lines: log lines
 *        matching --grep (default: the gate instruments' verdict vocabulary),
 *        else the last --tail (8) lines. Of check-once.mjs, whose every line
 *        is for the reader, the last 40, whatever words stand in them. A line
 *        that starts with "NEXT: ", a "NOW: " that no wait has shown yet, and
 *        the last line of a log are always shown. A job that still runs shows its last
 *        line that starts with "NOW: ": something to act on before it ends. A
 *        new one ends the wait at once; each ends one wait only. So does a job
 *        that wrote nothing for five minutes: "no sign of life since <time>".
 *        While check-once.mjs captures or checks and a page type can be built
 *        of which no page is published, home first, it does not wait at all: it
 *        ends at once with that work as its last line, once for each type. A later
 *        wait sits as usual and still names the work last. The home page goes
 *        before them while its last check failed and none is under way, for an
 *        hour from its first: `wait` and `status` end with it, whatever runs.
 *        Exit 0 = every named job ended; 75 = some still queued/running —
 *        run `wait` again as your NEXT step. Never loop on it inside one
 *        command; that recreates the blocked step this tool removes. Such a
 *        loop is ended after 4 minutes: exit 0, last line "NOT FINISHED: …".
 *        A commit on any local branch since the last wait is named in the report
 *        with its first line. --commit ends the wait when one arrives while it
 *        waits: a helper has finished (exit 0; none within --max: 75). Without a
 *        job it waits for commits only. Commits called a checkpoint do not count.
 * status one pass of the same report, without waiting.
 * log    a bounded view of one job's log: the last --tail lines (default
 *        40) or the --grep matches (at most 200).
 * clean  deletes ended and lost jobs' files; --all also stops queued/running
 *        jobs: SIGTERM to the wrapper (run-capped forwards it to the
 *        instrument's process group and escalates to SIGKILL after 3 s), then
 *        after a 4 s grace SIGKILL to the wrapper's whole process group and to
 *        the instrument's, and the files go only once the wrapper is gone. A
 *        lost job (wrapper gone) whose instrument still runs is stopped the same
 *        way through the recorded childPid. Nothing is ever signalled unless its
 *        identity matches (below).
 *
 * Deadline: which one applies, in this order, and the start line, the launched
 * line and the state (`timeoutSec`, `timeoutSource`) say which:
 *   1. `--timeout <s>` (source `--timeout`): always wins; 0 disables. SECONDS: a
 *      value above 86400 (24 h) is refused, exit 125, nothing started — a
 *      recorded job was given 3600000 (milliseconds), and a deadline that never
 *      comes is how a hung job stays forever.
 *   2. the launched script's own hint (source `hint from <script>`). The
 *      convention, for any script: the command is `node <script> [args…]`
 *      (nothing between node and the script, no wrapper in front) and the
 *      script's source carries the marker `run-bg:deadline-hint`. Only then is
 *      `node <script> <same args> --deadline-hint` run, in the job's cwd: it
 *      prints one integer — the seconds this job may take — and exits 0 without
 *      doing any work. The marker is read, never guessed: a script that does not
 *      know the flag is never run a second time (it would start its work).
 *      An answer that is not one integer in 1–86400 (24 h), a non-zero exit, or
 *      none within 5 s (RUN_BG_HINT_MS) is no hint, and one line says so.
 *   3. 900 s (source `default`).
 * Why a hint: a job's time follows its size and the flat 900 s does not — in 23
 * recorded sessions 32 roster gate jobs (gate-all.mjs, the first script to
 * answer) were killed at the default, 19 of the 66 above 15 pages, and each was
 * started again with a longer --timeout.
 *
 * Liveness: a job's state records the wrapper pid AND its process start time
 * (`ps -o lstart`, the same on macOS and procps Linux) — a bare pid names a
 * recycled process after a reboot or a busy day, and EPERM answers for a
 * process that is not ours. A job counts as alive only when the pid exists, is
 * not a zombie, and its start time is the recorded one (state files from before
 * the identity was recorded fall back to the command line containing
 * `run-bg.mjs __run … --name <job>`). Anything else is `lost`: it blocks no
 * FIFO slot, never refuses its name to a new `start`, and is never signalled.
 * After spawn the wrapper is the state file's only writer (the starter writes
 * it once before spawn; the wrapper's first act is to write its own pid + start
 * time — a state younger than 15 s without a pid is still spawning). When the
 * wrapper launches the instrument it records childPid + childStart, found by
 * `ps` as its own child (run-capped's API does not expose the pid); where `ps`
 * is unavailable (and no /proc) they stay null and `clean --all` cannot reach
 * an orphaned instrument — the wrapper's own group is still killed.
 *
 * Per-job exit codes are the instrument's (gate.sh: 0 PASS, 2 FAIL, 3 bot
 * challenge, 4 identity, 5 unstable origin reference, 1 error); 124 = deadline, no verdict — re-run.
 *
 * Also importable: start(), wait(), status(), alive(), phase(), report helpers — see the tests.
 */

/* eslint-disable no-restricted-syntax, brace-style, object-curly-newline, max-len */
import { spawn, spawnSync } from 'node:child_process';
import { closeSync, existsSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync, realpathSync } from 'node:fs';
import { basename, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { noteWait, openLine, openWork, tell as tellOpen, untold } from './open-work.mjs';
import { DEADLINE_EXIT, runCapped } from './run-capped.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

export const DEFAULT_DIR = 'stardust/.work/replica/bg';
export const DEFAULT_TIMEOUT_SEC = 900;
// --timeout is in seconds. Above this it is refused: a recorded job was given 3600000 (milliseconds), and a deadline
// that never comes (or, past 2^31 ms, a timer that fires at once) is not a deadline.
export const MAX_TIMEOUT_SEC = 86400;
// The deadline hint (header § Deadline): a script whose source carries the marker answers `--deadline-hint` with the
// seconds its job may take, by the size of its work: a day at most, as --timeout (the freeze of 1,500 pages needs it). Asked
// once, at start, with a short wait: no usable answer leaves the default.
export const HINT_FLAG = '--deadline-hint';
export const HINT_MARKER = 'run-bg:deadline-hint';
export const HINT_MAX_SEC = MAX_TIMEOUT_SEC;
export const HINT_WAIT_MS = 5000;
// Each capture is a Chromium and a `gate.sh --full` round holds three at its peak, so the cap bounds the Chromiums at
// three per slot — yet at 3 slots a recorded hands-off fan-out still queued 84 of 272 jobs for more than 10 s (90th
// percentile 78 s), so 3 is the default. RUN_BG_SLOTS, else STARDUST_BROWSER_SLOTS, lowers it on a small machine or
// raises it on a large one.
export const DEFAULT_SLOTS = 3;
export const DEFAULT_MAX_SEC = 100;
// The agent's shell tool's default timeout is about two minutes and applies only to a call that declares none: 110 s
// returns inside that default even when the agent forgets to declare one, and a declared longer timeout is honoured
// (a recorded run completed waits of 179–181 s under a declared 200 s). 110 s also leaves node startup and the report
// their room, and still returns inside the context cache's five minutes from the start of the previous model request.
export const MAX_CEILING_SEC = 110;
export const SILENT_SEC = 300; // a job that runs and wrote nothing for longer is named: it may wait for something that never comes
// Waits in one command have no step of the agent between them, however many there are: a loop hides a job for as long as it runs, and after five minutes
// all the agent has read is paid for once more. Together they last this long; then one that repeats the last ends the loop (exit 0) and says so.
export const LOOP_SEC = Number(process.env.RUN_BG_LOOP_SEC) || 240;
const LOOP_GAP_MS = 2000;
export const DEFAULT_TAIL = 8;
export const CHECK_TAIL = 40; // lines of an ended check-once.mjs: a page that failed has one, a photo to repair and a feature that fails too
export const STILL_RUNNING_EXIT = 75;
// With nothing going and no names given, `wait`/`status` report the latest batch: jobs that ended
// within this window of the newest ending. Earlier sessions' jobs stay on disk (their logs are
// evidence) but out of the report — one session's wait had dumped every prior session's summary.
export const RECENT_WINDOW_SEC = 600;
// The starter writes the state without a pid; the wrapper's first act is to write its own. A pid-less state
// younger than this is still spawning (node startup on a loaded machine), older is lost.
export const SPAWN_GRACE_SEC = 15;
// clean --all: SIGTERM first (run-capped forwards it to the instrument's group and SIGKILLs that after 3 s), then
// SIGKILL whatever is left after this grace.
const CLEAN_GRACE_MS = 4000;
// One `ps` snapshot serves a whole report/poll pass.
const PROC_TTL_MS = 250;
// The gate instruments' verdict vocabulary: pixel-compare's size/height/percentage/band lines,
// stitch-shot's completion line, gate.sh's fail-loud prefixes, run-capped's deadline notice,
// content-diff's structural count, motion-compare's SUMMARY, the browser-lock's wait/hold notices.
// Override with --grep for another instrument.
export const VERDICT_RE = /differing pixels|height delta|hot band|\bPASS\b|\bFAIL(?:ED)?\b|WARNING|\berror\b|exceeded|IDENTITY|reaped|stitched \S+:|structural|🔴|run-capped:|gate\.sh:|\b(?:content-diff|visual-diff|chrome-parity|evidence): |DEADLINE|BLOCKED|ERROR \(exit|delta\(s\)|advisory|motion summary:|SUMMARY|browser-lock:/;
const NAME_RE = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;
const POLL_MS = Number(process.env.RUN_BG_POLL_MS) || 2000;
const SELF = fileURLToPath(import.meta.url);

const HELP = `Usage:
  node run-bg.mjs start --name <job> [--timeout <s>=${DEFAULT_TIMEOUT_SEC}] [--slots <n>=${DEFAULT_SLOTS}] -- <cmd> [args…]
  node run-bg.mjs wait   [--max <s>=${DEFAULT_MAX_SEC}] [--tail <n>=${DEFAULT_TAIL}, of a check ${CHECK_TAIL}] [--grep <re>] [--all] [<job>…]
  node run-bg.mjs wait --commit [--max <s>] [<job>…]   until a commit arrives that this wait did not make: a helper has finished
  node run-bg.mjs status [--tail <n>] [--grep <re>] [--all] [<job>…]
  node run-bg.mjs log    <job> [--tail <n>=40] [--grep <re>]
  node run-bg.mjs clean  [--all]
  (all: [--dir <d>], default ${DEFAULT_DIR})
Deadline of a job (exit 124 at the deadline: no verdict), named on the start line and in the job's state:
  --timeout <s>   wins. SECONDS; 0 disables; above ${MAX_TIMEOUT_SEC} (24 h) refused, nothing started (milliseconds?)
  else the hint   of \`node <script> …\` when the script's source carries the marker ${HINT_MARKER}: it is asked
                  \`node <script> <same args> ${HINT_FLAG}\` and prints the seconds its job may take (1–${HINT_MAX_SEC}),
                  exit 0, no work done; no usable answer within ${HINT_WAIT_MS / 1000} s = no hint
  else            ${DEFAULT_TIMEOUT_SEC} s`;

class UsageError extends Error { constructor(msg, code = 125) { super(msg); this.code = code; } }
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const statePath = (dir, name) => join(dir, `${name}.json`);
export const logPath = (dir, name) => join(dir, `${name}.log`);
const toldPath = (dir, name) => join(dir, `${name}.told`); // how many of its NOW lines were shown
const secondsBetween = (a, b) => Math.max(0, Math.round((new Date(b || Date.now()) - new Date(a)) / 1000));
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\-]/g, '\\$&');

export function readState(dir, name) { try { return JSON.parse(readFileSync(statePath(dir, name), 'utf8')); } catch { return null; } }
function writeState(dir, st) { const p = statePath(dir, st.name); const tmp = `${p}.${process.pid}.tmp`; writeFileSync(tmp, JSON.stringify(st, null, 1)); renameSync(tmp, p); return st; }
export function listJobs(dir) { if (!existsSync(dir)) return []; return readdirSync(dir).filter((f) => f.endsWith('.json')).map((f) => readState(dir, f.slice(0, -5))).filter(Boolean); }

// ---- process identity --------------------------------------------------------------------------
// pid → { ppid, state, start, command } from one `ps` run (cached PROC_TTL_MS); null when ps is unusable.
// lstart is 5 whitespace tokens ("Wed Sep 23 07:59:27 2026") on macOS and procps alike; -ww: never truncate.
let procCache = { at: 0, table: null };
function procTable({ fresh = false } = {}) {
  if (!fresh && Date.now() - procCache.at < PROC_TTL_MS) return procCache.table;
  let table = null;
  const r = spawnSync('ps', ['-e', '-ww', '-o', 'pid=,ppid=,state=,lstart=,command='], { encoding: 'utf8' });
  if (r.status === 0 && r.stdout) {
    table = new Map();
    for (const line of r.stdout.split('\n')) {
      const t = line.trim().split(/\s+/);
      if (t.length < 9) continue;
      table.set(Number(t[0]), { ppid: Number(t[1]), state: t[2], start: t.slice(3, 8).join(' '), command: t.slice(8).join(' ') });
    }
  }
  procCache = { at: Date.now(), table };
  return table;
}
// One process's identity: the ps snapshot, else /proc (Linux without ps: start = kernel start ticks), else null.
export function procInfo(pid, opts) {
  const t = procTable(opts);
  if (t) return t.get(Number(pid)) || null;
  try {
    const stat = readFileSync(`/proc/${pid}/stat`, 'utf8'); const f = stat.slice(stat.lastIndexOf(')') + 2).split(' ');
    return { ppid: Number(f[1]), state: f[0], start: `ticks:${f[19]}`, command: readFileSync(`/proc/${pid}/cmdline`, 'latin1').split('\0').join(' ').trim() };
  } catch { return null; }
}
// A pid alone is not a job: pids recycle, and EPERM answers for a process that is not ours. Ours = the pid exists,
// is not a zombie (a dead wrapper lingers as one under a PID 1 that does not reap), and its start time is the one
// recorded at spawn — or, for state files without one, its command line is this script's `__run --name <job>`.
export function alive(pid, { start = null, name = null } = {}, opts) {
  if (!pid) return false;
  try { process.kill(pid, 0); } catch { return false; }
  const p = procInfo(pid, opts);
  if (!p || /^[ZX]/.test(p.state)) return false;
  if (start) return p.start === start;
  return Boolean(name) && new RegExp(`run-bg\\.mjs __run\\b.* --name ${escapeRe(name)}(?: |$)`).test(p.command);
}
const wrapperAlive = (st, opts) => alive(st.wrapperPid, { start: st.wrapperStart, name: st.name }, opts);
const childAlive = (st, opts) => Boolean(st.childStart) && alive(st.childPid, { start: st.childStart }, opts);
// The wrapper's own child right after runCapped spawned it (ps itself excluded) — run-capped does not expose the pid.
function childOf(ppid) {
  const t = procTable({ fresh: true }); if (!t) return null;
  for (const [pid, p] of t) if (p.ppid === ppid && !/^(?:\S*\/)?ps(?: |$)/.test(p.command)) return { pid, start: p.start };
  return null;
}
function signal(pid, sig, { group = false } = {}) { try { process.kill(group && process.platform !== 'win32' ? -pid : pid, sig); return true; } catch { return false; } }

// queued: waiting for a slot (or still spawning) · running · ended: wrote an exit · lost: the wrapper died without
// writing one (kill -9, reboot) or the stored pid now names some other process.
export function phase(st) {
  if (st.endedAt) return 'ended';
  if (!st.wrapperPid) return secondsBetween(st.queuedAt) < SPAWN_GRACE_SEC ? 'queued' : 'lost';
  if (!wrapperAlive(st)) return 'lost';
  return st.launchedAt ? 'running' : 'queued';
}
const isPending = (st) => ['queued', 'running'].includes(phase(st));
// A job as one answer says it: { st, ph }, judged once, so that a job which ends meanwhile is not both going and lost. A
// wrapper writes its exit before it ends: where it is gone since the state was read, the state now says how it ended.
function jobNow(dir, name) {
  const st = readState(dir, name); const ph = st && phase(st); if (ph !== 'lost') return { st, ph };
  const again = readState(dir, name) || st; return { st: again, ph: phase(again) };
}
// lost, but the instrument the wrapper launched is still running.
const isOrphan = (st, ph = phase(st)) => ph === 'lost' && childAlive(st);

// ---- start -------------------------------------------------------------------------------------
/**
 * The launched script's deadline hint (header § Deadline) → null when the command is not asked (not `node <script> …`,
 * or the script's source does not carry HINT_MARKER — it is then never run), { script, seconds } for a usable answer,
 * { script, why } for a script that carries the marker and gave none. Never throws.
 */
export function deadlineHint(cmd, args = [], { cwd = process.cwd(), waitMs = Number(process.env.RUN_BG_HINT_MS) || HINT_WAIT_MS } = {}) {
  const file = args[0];
  if (!cmd || !(cmd === process.execPath || /^node(?:\.exe)?$/.test(basename(cmd))) || typeof file !== 'string' || file.startsWith('-') || !/\.[cm]?js$/.test(file)) return null;
  try { const p = resolve(cwd, file); if (statSync(p).size > 4e6 || !readFileSync(p, 'utf8').includes(HINT_MARKER)) return null; } catch { return null; }
  const script = basename(file);
  const r = spawnSync(cmd, [...args, HINT_FLAG], { cwd, encoding: 'utf8', timeout: waitMs, killSignal: 'SIGKILL', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 65536 });
  if (r.error) return { script, why: r.error.code === 'ETIMEDOUT' ? `no answer within ${waitMs / 1000}s` : String(r.error.code || r.error.message) };
  if (r.status !== 0) return { script, why: `exit ${r.status ?? r.signal}` };
  const text = String(r.stdout || '').trim();
  if (!/^\d{1,9}$/.test(text)) return { script, why: 'its answer is not one integer' };
  const seconds = Number(text);
  if (seconds < 1 || seconds > HINT_MAX_SEC) return { script, why: `${seconds}s is outside 1–${HINT_MAX_SEC}` };
  return { script, seconds };
}

// timeoutSec: a number = the caller's --timeout (it wins; 0 disables); null / undefined = the script's hint, else the default.
export function start(dir, name, cmd, args, { timeoutSec = null, slots = DEFAULT_SLOTS } = {}) {
  if (!name || !NAME_RE.test(name)) throw new UsageError(`run-bg: --name must match ${NAME_RE} (got "${name}")\n${HELP}`);
  if (!cmd) throw new UsageError(`run-bg: start needs a command after --\n${HELP}`);
  const given = timeoutSec != null;
  if (given && (!Number.isFinite(timeoutSec) || timeoutSec < 0)) throw new UsageError(`run-bg: --timeout must be a number of seconds (0 disables)\n${HELP}`);
  if (given && timeoutSec > MAX_TIMEOUT_SEC) throw new UsageError(`run-bg: --timeout ${timeoutSec} refused, nothing started — the value is in SECONDS and the most is ${MAX_TIMEOUT_SEC} (24 h); ${timeoutSec} reads as milliseconds (${Math.round(timeoutSec / 1000)} s?). 0 disables the deadline.`);
  if (!Number.isInteger(slots) || slots < 1) throw new UsageError(`run-bg: --slots must be a positive integer\n${HELP}`);
  mkdirSync(dir, { recursive: true });
  const prev = readState(dir, name);
  if (prev && isPending(prev)) throw new UsageError(`run-bg: ${name} is still ${phase(prev)} (wrapper pid ${prev.wrapperPid}) — pick another --name, or \`clean --all\` to stop it`, 2);
  let deadline = { sec: timeoutSec, source: '--timeout', note: null };
  if (!given) {
    const h = deadlineHint(cmd, args);
    deadline = h && h.seconds ? { sec: h.seconds, source: `hint from ${h.script}`, note: null }
      : { sec: DEFAULT_TIMEOUT_SEC, source: 'default', note: h ? `${h.script} gave no usable deadline hint (${h.why}) — the default ${DEFAULT_TIMEOUT_SEC}s applies` : null };
  }
  rmSync(toldPath(dir, name), { force: true });
  // Written once, before the spawn; from here on the wrapper is the file's only writer.
  const st = { name, cmd, args, cwd: process.cwd(), timeoutSec: deadline.sec, timeoutSource: deadline.source, slots, queuedAt: new Date().toISOString(), wrapperPid: null, wrapperStart: null, launchedAt: null, childPid: null, childStart: null, endedAt: null, exit: null, timedOut: false };
  writeState(dir, st);
  const fd = openSync(logPath(dir, name), 'w');
  const child = spawn(process.execPath, [SELF, '__run', '--dir', dir, '--name', name], { detached: true, stdio: ['ignore', fd, fd], cwd: process.cwd(), env: { ...process.env, STARDUST_JOB: name } }); // own-job.mjs: the command knows that somebody waits for it in steps
  closeSync(fd);
  child.unref();
  return { name, log: logPath(dir, name), wrapperPid: child.pid, timeoutSec: deadline.sec, timeoutSource: deadline.source, note: deadline.note };
}

// The detached wrapper: record its identity, take a slot (FIFO), run the command under run-capped, record the exit.
async function runWrapper(dir, name) {
  let st = readState(dir, name);
  if (!st) throw new Error(`run-bg: state for ${name} vanished from ${dir}`);
  st = writeState(dir, { ...st, wrapperPid: process.pid, wrapperStart: procInfo(process.pid, { fresh: true })?.start ?? null });
  for (;;) {
    const others = listJobs(dir).filter((j) => j.name !== name);
    const running = others.filter((j) => phase(j) === 'running').length;
    const ahead = others.filter((j) => phase(j) === 'queued' && (j.slots || DEFAULT_SLOTS) >= st.slots && (j.queuedAt < st.queuedAt || (j.queuedAt === st.queuedAt && j.name < name))).length;
    if (running < st.slots && ahead === 0) break;
    await sleep(Math.min(POLL_MS, 1000));
  }
  const run = runCapped(st.cmd, st.args, { timeoutSec: st.timeoutSec, label: name }); // spawns synchronously
  const child = childOf(process.pid);
  st = writeState(dir, { ...st, launchedAt: new Date().toISOString(), childPid: child?.pid ?? null, childStart: child?.start ?? null });
  console.log(`run-bg: ${name} launched ${st.launchedAt} (timeout ${st.timeoutSec || 'none'}s${st.timeoutSource ? `, ${st.timeoutSource}` : ''}): ${[st.cmd, ...st.args].join(' ')}`);
  const code = await run;
  writeState(dir, { ...st, endedAt: new Date().toISOString(), exit: code, timedOut: code === DEADLINE_EXIT });
  console.log(`run-bg: ${name} ended exit=${code}`);
  process.exitCode = code;
}

// ---- report ------------------------------------------------------------------------------------
export function verdictLines(p, { tail, grep = null, check = false, untold = false } = {}) {
  let text; try { text = readFileSync(p, 'utf8'); } catch { return ['(no log)']; }
  const own = /^run-bg: /;
  const all = text.split('\n').filter((l) => l.trim() && !own.test(l));
  const re = grep || (check ? /^/ : VERDICT_RE); const n = tail ?? (check ? CHECK_TAIL : DEFAULT_TAIL); const cut = check ? 400 : 240;
  const hits = all.filter((l) => re.test(l)); const pick = hits.length ? hits : all; const shown = new Set(pick.slice(-n));
  // one line with a word like "error" would hide all the others: what tells the reader what to do is never left out. A NOW line only when no wait has
  // shown it (`untold`): in a job that ended it can be long done
  const always = new Set([...all.filter((l) => l.startsWith('NEXT: ')), ...(untold ? all.filter((l) => l.startsWith('NOW: ')).slice(-1) : []), all.at(-1)]);
  const out = all.filter((l) => shown.has(l) || always.has(l)).map((l) => (/^(NEXT|NOW): /.test(l) || l.length <= cut ? l : `${l.slice(0, cut - 3)}…`));
  if (pick.length > n) out.unshift(`… ${pick.length - n} earlier ${hits.length && !(check && !grep) ? 'verdict ' : ''}lines in ${p}`);
  if (!hits.length && all.length) out.unshift(`(no verdict-vocabulary line; last ${Math.min(n, all.length)} lines — \`log --grep <re>\` for more)`);
  return out;
}

export function describe(st, ph = phase(st)) {
  if (ph === 'queued') return `${st.name}  queued ${secondsBetween(st.queuedAt)}s (waiting for a slot)`;
  if (ph === 'running') return `${st.name}  running ${secondsBetween(st.launchedAt)}s`;
  if (ph === 'lost') return `${st.name}  lost — wrapper gone without an exit (kill -9? reboot?)${isOrphan(st, ph) ? `; its instrument (pid ${st.childPid}) still runs — \`clean --all\` stops it` : ''} — re-run`;
  const took = st.launchedAt ? ` in ${secondsBetween(st.launchedAt, st.endedAt)}s` : '';
  return st.timedOut ? `${st.name}  deadline ${st.timeoutSec}s exceeded (exit ${DEADLINE_EXIT}: no verdict — re-run, or raise --timeout for a legitimately huge page)${took}` : `${st.name}  done exit=${st.exit}${took}`;
}

/** What a job that still runs has to say already: its lines that start with "NOW: ". The report shows the last one. */
const nowLines = (p) => { try { return readFileSync(p, 'utf8').split('\n').slice(0, -1).filter((l) => l.startsWith('NOW: ')); } catch { return []; } };
const nowLine = (p) => nowLines(p).pop()?.slice(0, 1200) || null;
const toldOf = (dir, name) => { try { const [lines, silent] = readFileSync(toldPath(dir, name), 'utf8').split(' ').map(Number); return { lines: lines || 0, silent: silent || 0 }; } catch { return { lines: 0, silent: 0 }; } };
/** Since when a job that runs has written nothing, once that is longer than SILENT_SEC (ms since 1970); else 0. */
const silentSince = (dir, name) => { try { const at = Math.floor(statSync(logPath(dir, name)).mtimeMs); return Date.now() - at > SILENT_SEC * 1000 ? at : 0; } catch { return 0; } };
const news = (dir, name) => { const told = toldOf(dir, name); const silent = silentSince(dir, name); return nowLines(logPath(dir, name)).length > told.lines || (silent > 0 && silent !== told.silent); };
/** The report, and a note of which NOW lines and which silence it showed: none of them ends another wait. */
function tell(dir, names, opts) {
  const seen = names.filter((n) => existsSync(logPath(dir, n))).map((n) => [n, nowLines(logPath(dir, n)).length, silentSince(dir, n)]); const r = report(dir, names, opts);
  for (const [n, k, silent] of seen) if (k || silent) writeFileSync(toldPath(dir, n), `${k} ${silent}`);
  return r;
}

export function report(dir, names, { tail, grep = null, hidden = 0, elapsedSec = 0, ceilingSec = 0 } = {}) {
  const lines = []; let pending = 0; const fresh = []; // what no wait has shown yet comes last: a reader who looks at the end only still sees it
  for (const name of names) {
    const { st, ph } = jobNow(dir, name); const going = ph === 'queued' || ph === 'running';
    if (!st) { lines.push(`${name}  no such job in ${dir}`); continue; }
    if (going) pending += 1;
    lines.push(describe(st, ph));
    if (!going) for (const l of verdictLines(logPath(dir, name), { tail, grep, untold: nowLines(logPath(dir, name)).length > toldOf(dir, name).lines, check: isCheck(st) })) lines.push(`  ${l}`); else {
      const now = nowLine(logPath(dir, name)); if (now) (nowLines(logPath(dir, name)).length > toldOf(dir, name).lines ? fresh : lines).push(`  ${now}`); const silent = ph === 'running' && silentSince(dir, name);
      if (silent) lines.push(`  no sign of life since ${new Date(silent).toISOString().slice(11, 16)} UTC (${Math.round((Date.now() - silent) / 60000)} min without a line): it may wait for something that never comes. \`log ${name}\` shows its last lines, \`clean --all\` stops all jobs`);
    }
  }
  if (!names.length) lines.push(`run-bg: no jobs in ${dir}`);
  else if (pending) lines.push(`run-bg: ${names.length - pending}/${names.length} ended, ${pending} still going${elapsedSec ? ` after ${Math.round(elapsedSec)}s (ceiling ${ceilingSec}s)` : ''} — run \`wait\` again as your next step; logs: ${dir}/<job>.log`);
  else lines.push(`run-bg: all ${names.length} ended — full output per job: \`log <job> --grep <re>\` (${dir}/<job>.log)`);
  if (hidden) lines.push(`run-bg: ${hidden} earlier job(s) not shown — \`status --all\``);
  lines.push(...fresh);
  return { text: lines.join('\n'), pending };
}

function pickNames(dir, requested, { all = false } = {}) {
  if (requested.length) return { names: requested, hidden: 0 };
  const jobs = listJobs(dir).sort((a, b) => (a.queuedAt < b.queuedAt ? -1 : 1));
  const unfinished = jobs.filter(isPending);
  if (unfinished.length) return { names: unfinished.map((j) => j.name), hidden: 0 };
  if (all || !jobs.length) return { names: jobs.map((j) => j.name), hidden: 0 };
  const at = (j) => new Date(j.endedAt || j.queuedAt).getTime();
  const newest = Math.max(...jobs.map(at));
  const recent = jobs.filter((j) => newest - at(j) <= RECENT_WINDOW_SEC * 1000);
  return { names: recent.map((j) => j.name), hidden: jobs.length - recent.length };
}

/** The tips of the local branches, and the commits that came after such a list: [{ id, line }], newest first. Commits called a checkpoint are the platform's, not a helper's. */
const git = (...args) => { const r = spawnSync('git', args, { encoding: 'utf8' }); return r.status === 0 ? r.stdout.trim().split('\n').filter(Boolean) : null; };
const tips = () => git('for-each-ref', '--format=%(objectname)', 'refs/heads');
const commitsAfter = (old) => (git('log', '--branches', '--format=%h %s', '-n', '50', ...old.map((x) => `^${x}`)) || []).map((l) => ({ id: l.split(' ')[0], line: l.slice(0, 160) })).filter((c) => !/\bcheckpoint\b/i.test(c.line));
const seenTips = (dir) => join(dir, 'tips.told');

/**
 * The waits of one command: started by the same shell, by one that runs a single command (`sh -c`), or within 2 s of each other. → { since, note(pending) }:
 * since = when the first of them began; note() keeps this one for the next and says whether it only repeated one of them, for a job that still goes.
 */
function waitsInOne(dir, asked) {
  const parent = procInfo(process.ppid, { fresh: true }); const file = join(dir, `${process.ppid}.waits`); const now = Date.now(); let old = null;
  try { old = JSON.parse(readFileSync(file, 'utf8')); } catch { /* the first */ }
  const one = !!old && !!parent && old.shell === parent.start && (/(^|[/\s-])(ba|z|da|k)?sh\b.*\s-\w*c(\s|$)/.test(parent.command) || now - old.ended <= LOOP_GAP_MS); const since = one ? old.since : now;
  return { since, note: (pending) => {
    const open = one ? old.open : []; const again = open.includes(asked); const over = again && pending && Date.now() - since >= LOOP_SEC * 1000 - 100;
    try { for (const f of readdirSync(dir)) if (f.endsWith('.waits') && now - statSync(join(dir, f)).mtimeMs > 3600000) rmSync(join(dir, f), { force: true }); if (over || !parent) rmSync(file, { force: true }); else writeFileSync(file, JSON.stringify({ shell: parent.start, since, ended: Date.now(), open: [...open.filter((x) => x !== asked), ...(pending ? [asked] : [])] })); } catch { /* no jobs here */ }
    return over;
  } };
}

/** The home page while it failed and waits for its next check; else, while check-once.mjs captures or checks, the page types that can be built and have no page published (open-work.mjs). A wait does not sit while there is one that no wait has named yet. */
/** On a site of more than 150 pages most of a run is waiting: there a wait may last LOOP_SEC, when the call declares a longer timeout (reference/large-site.md). */
const LARGE = Number(process.env.STARDUST_LARGE) || 150;
const readNow = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')) || {}; } catch { return {}; } };
const pagesListed = () => Math.max((readNow('stardust/state.json').pages || []).filter((p) => p && p.url && !p.duplicateOf).length, Number(readNow('stardust/site-size.json').pages) || 0); // the second: lib/large.mjs siteSize
const isCheck = (st) => [st.cmd, ...(st.args || [])].some((x) => /(^|\/)check-once\.mjs$/.test(x));
const workBeside = (dir, pending) => openWork(process.cwd(), listJobs(dir).filter(isPending).map((st) => ({ args: [st.cmd, ...(st.args || [])], from: Date.parse(st.launchedAt || st.queuedAt) })), pending.some(isCheck));
const openBeside = (dir, names, sat = 0) => { const open = workBeside(dir, names.map((n) => readState(dir, n)).filter((st) => st && isPending(st))); noteWait(process.cwd(), sat, open); tellOpen(dir, open); return open; };
const withWork = (text, open) => (open.length ? `${text.replace(' — run `wait` again as your next step', ' — it goes on by itself')}\n${openLine(open)}` : text);
export async function wait(dir, requested, { maxSec = DEFAULT_MAX_SEC, tail, grep, all = false, commit = false } = {}) {
  if (!Number.isFinite(maxSec) || maxSec < 0) throw new UsageError(`run-bg: --max must be a number of seconds\n${HELP}`);
  let ceilingSec = maxSec;
  const large = maxSec > MAX_CEILING_SEC && pagesListed() > LARGE; if (large) ceilingSec = Math.min(maxSec, LOOP_SEC);
  else if (maxSec > MAX_CEILING_SEC) { ceilingSec = MAX_CEILING_SEC; console.error(`run-bg: --max ${maxSec} clamped to ${MAX_CEILING_SEC}s — the agent's shell tool's default timeout is about two minutes and applies to a call that declares none; ${MAX_CEILING_SEC} s returns inside it and leaves startup and the report their room (a declared longer timeout is honoured, but a step must still return before the context cache expires)`); }
  const { names, hidden } = pickNames(dir, requested, { all });
  const asked = JSON.stringify([requested, commit]); const loop = waitsInOne(dir, asked); ceilingSec = Math.max(0, Math.min(ceilingSec, LOOP_SEC - (Date.now() - loop.since) / 1000));
  const t0 = Date.now(); const first = tips(); let before = first; try { before = readFileSync(seenTips(dir), 'utf8').split('\n').filter(Boolean); } catch { /* the first wait */ } let arrived = false; let at = String(first);
  if (commit && !requested.length && !names.some((n) => { const st = readState(dir, n); return st && isPending(st); })) names.length = 0; // nothing but commits is waited for
  for (;;) {
    if (commit && first) { const now = tips(); if (now && String(now) !== at) { at = String(now); if (commitsAfter(first).length) { arrived = true; break; } } }
    const pending = names.map((n) => readState(dir, n)).filter((st) => st && isPending(st));
    if ((!pending.length && !(commit && first && !names.length)) || (Date.now() - t0) / 1000 >= ceilingSec || pending.some((st) => news(dir, st.name)) || untold(dir, workBeside(dir, pending)).length) break;
    await sleep(Math.min(POLL_MS, Math.max(50, ceilingSec * 1000 - (Date.now() - t0))));
  }
  const r = names.length || !commit ? tell(dir, names, { tail, grep, hidden, elapsedSec: (Date.now() - t0) / 1000, ceilingSec }) : { text: arrived ? '' : `run-bg: no commit within ${Math.round((Date.now() - t0) / 1000)}s: run \`wait --commit\` again as your next step`, pending: 0 };
  const now = first && (commit || existsSync(dir)) && tips(); let l = []; if (now) { try { l = before ? commitsAfter(before) : []; } catch { /* a branch is gone */ } mkdirSync(dir, { recursive: true }); writeFileSync(seenTips(dir), now.join('\n')); }
  const lines = l.slice(0, 5).map((c) => `new commit ${c.line}`); if (l.length > 5) lines.push(`and ${l.length - 5} more`); const looped = loop.note(r.pending > 0 || (commit && !arrived));
  const end = looped ? `NOT FINISHED: ${names.filter((n) => isPending(readState(dir, n) || {})).join(', ') || 'nothing was committed'}${r.pending ? ' still runs, and what it writes is not complete' : ''}. This wait was repeated in one command and ends here, so that you see it: after five minutes without a step of yours all you have read is paid for again. Next, alone and not in the background: node ${relative(process.cwd(), SELF)} wait${[...requested, ...(commit ? ['--commit'] : [])].map((x) => ` ${x}`).join('')}` : '';
  const open = openBeside(dir, names, (Date.now() - t0) / 1000); return { ...r, arrived, looped, text: [...lines, withWork(r.text, open), end].filter(Boolean).join('\n') };
}

export function status(dir, requested, { tail, grep, all = false } = {}) { const { names, hidden } = pickNames(dir, requested, { all }); const r = tell(dir, names, { tail, grep, hidden }); return { ...r, text: withWork(r.text, openBeside(dir, names)) }; }

export function showLog(dir, name, { tail = 40, grep = null } = {}) {
  if (!name) throw new UsageError(`run-bg: log needs a <job>\n${HELP}`);
  const p = logPath(dir, name);
  let text; try { text = readFileSync(p, 'utf8'); } catch { throw new UsageError(`run-bg: no log for ${name} at ${p}`, 2); }
  const all = text.split('\n'); if (all.length && all[all.length - 1] === '') all.pop();
  const pick = grep ? all.filter((l) => grep.test(l)) : all;
  const cap = grep ? Math.min(200, Math.max(tail, 1)) : tail;
  const out = pick.slice(-cap);
  const head = `${p}: ${all.length} lines${grep ? `, ${pick.length} match ${grep}` : ''}${pick.length > cap ? `, showing the last ${cap}` : ''}`;
  return `${head}\n${out.join('\n')}`;
}

// Without --all: ended and lost jobs' files go; queued/running jobs, and lost jobs whose instrument still runs, stay.
// With --all: every live wrapper (own group) and every identity-matched instrument (own group) is stopped — SIGTERM,
// grace, SIGKILL — and a job's files go only once nothing of it is left alive.
export async function clean(dir, { all = false } = {}) {
  const out = []; const targets = new Map(); // name → [{ pid, ident, what }]
  for (const j of listJobs(dir)) {
    const pending = isPending(j); const orphan = !pending && isOrphan(j);
    if (!pending && !orphan) continue;
    if (!all) { out.push(`run-bg: keeping ${j.name} (${pending ? phase(j) : `lost, instrument pid ${j.childPid} still running`}) — \`clean --all\` stops it`); continue; }
    const t = [];
    if (pending) t.push({ pid: j.wrapperPid, ident: { start: j.wrapperStart, name: j.name }, what: 'wrapper' });
    if (childAlive(j)) t.push({ pid: j.childPid, ident: { start: j.childStart }, what: 'instrument' });
    targets.set(j.name, t);
    for (const x of t) signal(x.pid, 'SIGTERM', { group: x.what === 'instrument' });
  }
  const left = () => [...targets.values()].flat().filter((x) => alive(x.pid, x.ident, { fresh: true }));
  if (targets.size) {
    const t0 = Date.now();
    while (left().length && Date.now() - t0 < CLEAN_GRACE_MS) await sleep(100);
    for (const x of left()) signal(x.pid, 'SIGKILL', { group: true });
    if (left().length) await sleep(200);
  }
  const survivors = new Set(left().map((x) => x.pid));
  for (const [name, t] of targets) {
    const stuck = t.filter((x) => survivors.has(x.pid));
    out.push(stuck.length ? `run-bg: could not stop ${name} (${stuck.map((x) => `${x.what} pid ${x.pid}`).join(', ')} survived SIGKILL) — files kept` : `run-bg: stopped ${name}`);
  }
  for (const j of listJobs(dir)) {
    if ((isPending(j) || isOrphan(j)) && (!all || (targets.get(j.name) || []).some((x) => survivors.has(x.pid)))) continue;
    for (const p of [statePath(dir, j.name), logPath(dir, j.name), toldPath(dir, j.name)]) { try { unlinkSync(p); } catch { /* gone */ } }
    if (!targets.has(j.name)) out.push(`run-bg: removed ${j.name}`);
  }
  if (!listJobs(dir).length) { rmSync(seenTips(dir), { force: true }); for (const f of existsSync(dir) ? readdirSync(dir) : []) if (f.endsWith('.waits')) rmSync(join(dir, f), { force: true }); }
  return out.join('\n');
}

// ---- cli ---------------------------------------------------------------------------------------
function parse(argv) {
  const [sub, ...rest] = argv;
  const o = { dir: process.env.RUN_BG_DIR || DEFAULT_DIR, names: [], name: null, timeoutSec: null, slots: Number(process.env.RUN_BG_SLOTS) || Number(process.env.STARDUST_BROWSER_SLOTS) || DEFAULT_SLOTS, maxSec: DEFAULT_MAX_SEC, tail: undefined, grep: null, all: false, cmd: [] };
  const num = (flag, v) => { const n = Number(v); if (!Number.isFinite(n)) throw new UsageError(`run-bg: ${flag} needs a number (got ${v})\n${HELP}`); return n; };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    // A value flag never swallows a following flag (or nothing) as its value.
    const value = () => { const v = rest[i + 1]; if (v === undefined || v.startsWith('--')) throw new UsageError(`run-bg: ${a} needs a value${v === undefined ? '' : ` (got ${v})`}\n${HELP}`); i += 1; return v; };
    if (a === '--') { o.cmd = rest.slice(i + 1); break; }
    if (a === '--dir') o.dir = value();
    else if (a === '--name') o.name = value();
    else if (a === '--timeout') o.timeoutSec = num(a, value());
    else if (a === '--slots') o.slots = num(a, value());
    else if (a === '--max') o.maxSec = num(a, value());
    else if (a === '--tail') o.tail = num(a, value());
    else if (a === '--grep') { const v = value(); try { o.grep = new RegExp(v); } catch (e) { throw new UsageError(`run-bg: bad --grep ${v}: ${e.message}`); } }
    else if (a === '--all') o.all = true;
    else if (a === '--commit') o.commit = true;
    else if (a.startsWith('--')) throw new UsageError(`run-bg: unknown flag ${a}\n${HELP}`);
    else o.names.push(a);
  }
  if (!o.dir) throw new UsageError(`run-bg: --dir needs a path\n${HELP}`);
  o.dir = resolve(o.dir);
  return { sub, o };
}

async function cli(argv) {
  if (!argv.length || argv.includes('--help') || argv.includes('-h')) { console.log(HELP); return 0; }
  const { sub, o } = parse(argv);
  switch (sub) {
    case 'start': {
      const [cmd, ...args] = o.cmd;
      const r = start(o.dir, o.name, cmd, args, { timeoutSec: o.timeoutSec, slots: o.slots });
      if (r.note) console.error(`run-bg: ${r.note}`);
      console.log(`run-bg: queued ${r.name} → ${r.log}   (deadline ${r.timeoutSec ? `${r.timeoutSec}s` : 'none'}, ${r.timeoutSource}; next step: node stardust/scripts/replica/run-bg.mjs wait)`);
      return 0;
    }
    case 'wait': { const r = await wait(o.dir, o.names, { maxSec: o.maxSec, tail: o.tail, grep: o.grep, all: o.all, commit: o.commit }); console.log(r.text); return !r.looped && (r.pending || (o.commit && !r.arrived)) ? STILL_RUNNING_EXIT : 0; }
    case 'status': { const r = status(o.dir, o.names, { tail: o.tail, grep: o.grep, all: o.all }); console.log(r.text); return 0; }
    case 'log': console.log(showLog(o.dir, o.names[0], { tail: o.tail ?? 40, grep: o.grep })); return 0;
    case 'clean': console.log(await clean(o.dir, { all: o.all })); return 0;
    case '__run': await runWrapper(o.dir, o.name); return process.exitCode ?? 0;
    default: throw new UsageError(`run-bg: unknown command "${sub}"\n${HELP}`);
  }
}

// Compare by real path: a symlinked checkout or temp dir must not turn the CLI into a silent no-op.
function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && SELF === safeRealpath(process.argv[1])) {
  // exitCode, not process.exit(): see run-capped.mjs — a forced exit can hang Node's platform shutdown.
  cli(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => { console.error(e instanceof UsageError ? e.message : `run-bg: ${e.stack || e.message}`); process.exitCode = e instanceof UsageError ? e.code : 1; });
}
