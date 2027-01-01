#!/usr/bin/env node
// skills/replica/scripts/test/run-bg.test.mjs — the run-bg.mjs contract: detached start, FIFO
// concurrency slots (default 3), bounded wait (exit 75 while jobs are going; --max clamped to 110), instrument
// deadline (124; --timeout, else the launched script's --deadline-hint, else 900 s; --timeout above 24 h refused), verdict-line extraction, duplicate-name refusal, pid identity (a recycled pid is lost, holds no
// slot, is never signalled), the value-flag swallow rule, log/clean (--all stops wrapper + instrument).
// Run: node plugins/stardust/skills/replica/scripts/test/run-bg.test.mjs   (about 10 s)
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DEFAULT_SLOTS, DEFAULT_TIMEOUT_SEC, HINT_FLAG, HINT_MARKER, HINT_MAX_SEC, MAX_CEILING_SEC, MAX_TIMEOUT_SEC, STILL_RUNNING_EXIT, VERDICT_RE, deadlineHint, verdictLines } from '../run-bg.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'run-bg.mjs');
const dir = mkdtempSync(join(tmpdir(), 'run-bg-test-'));
const env = { ...process.env, RUN_BG_POLL_MS: '100' };
delete env.RUN_BG_SLOTS; delete env.STARDUST_BROWSER_SLOTS;
const run = (extra, sub, ...args) => { const r = spawnSync(process.execPath, [SCRIPT, sub, '--dir', dir, ...args], { encoding: 'utf8', env: { ...env, ...extra } }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const bg = (sub, ...args) => run({}, sub, ...args);
const pidAlive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
// A state file as the wrapper would leave it, with the identity fields the caller sets.
const fakeState = (name, fields) => { const q = new Date(Date.now() - 60000).toISOString(); writeFileSync(join(dir, `${name}.json`), JSON.stringify({ name, cmd: 'true', args: [], cwd: dir, timeoutSec: 0, slots: 1, queuedAt: q, wrapperPid: null, wrapperStart: null, launchedAt: q, childPid: null, childStart: null, endedAt: null, exit: null, timedOut: false, ...fields })); writeFileSync(join(dir, `${name}.log`), ''); };
const state = (name) => JSON.parse(readFileSync(join(dir, `${name}.json`), 'utf8'));
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

// Three jobs on one slot: a prints a FAIL verdict and exits 2, b prints PASS, c outlives a 1 s deadline.
const FAIL_JOB = "setTimeout(()=>{console.log('A 1440x3690  B 1440x3754  → compare 1440x3690, height delta 64px');console.log('differing pixels: 12 / 100 = 12.00%  (threshold 10%) → FAIL');console.log('  y      0–500: 30.1%  ◄◄ hot band');process.exit(2)},600)";
const PASS_JOB = "setTimeout(()=>console.log('differing pixels: 1 / 100 = 1.00%  (threshold 10%) → PASS'),600)";
const SLOW_JOB = 'setTimeout(()=>{},5000)';

await check('start detaches and names the log', () => {
  const r = bg('start', '--name', 'a', '--slots', '1', '--', process.execPath, '-e', FAIL_JOB);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /queued a → .*a\.log/);
  assert.equal(bg('start', '--name', 'b', '--slots', '1', '--', process.execPath, '-e', PASS_JOB).code, 0);
  assert.equal(bg('start', '--name', 'c', '--slots', '1', '--timeout', '1', '--', process.execPath, '-e', SLOW_JOB).code, 0);
});
await check('a pending name is refused (exit 2)', () => {
  const r = bg('start', '--name', 'a', '--', 'true');
  assert.equal(r.code, 2); assert.match(r.err, /a is still (queued|running)/);
});
await check('start rejects a bad name and a missing command (exit 125)', () => {
  assert.equal(bg('start', '--name', '../x', '--', 'true').code, 125);
  assert.equal(bg('start', '--name', 'ok').code, 125);
});
await check('a value flag followed by nothing or by another flag is a usage error naming the flag (exit 125), never swallowed', () => {
  for (const [args, flag] of [[['start', '--name'], '--name'], [['start', '--name', '--slots', '1', '--', 'true'], '--name'], [['wait', '--max', '--tail', '3'], '--max'], [['status', '--grep'], '--grep'], [['status', '--tail', '--all'], '--tail'], [['start', '--name', 'x', '--timeout', '--', 'true'], '--timeout'], [['status', '--dir'], '--dir']]) {
    const r = bg(...args); assert.equal(r.code, 125, `${args.join(' ')}: exit ${r.code}`); assert.match(r.err, new RegExp(`run-bg: ${flag} needs a value`), `${args.join(' ')}: ${r.err.split('\n')[0]}`);
  }
  assert.equal(readdirSync(dir).some((f) => f.startsWith('x.')), false, 'no job was created by the rejected start');
});
await check('status reports every named job without waiting (slot queue visible while it lasts)', () => {
  const r = bg('status', 'a', 'b', 'c'); // on a slow (emulated) host a may already be done — the states vary, the shape does not
  assert.equal(r.code, 0); assert.match(r.out, /^a {2}(running \d+s|queued \d+s \(waiting for a slot\)|done exit=2)/m); assert.match(r.out, /^b {2}(running|queued|done exit=0)/m);
  assert.match(r.out, /^c {2}(queued \d+s \(waiting for a slot\)|running|deadline)/m); assert.match(r.out, /(still going — run `wait` again|all 3 ended)/);
});
await check(`wait returns at its ceiling with exit ${STILL_RUNNING_EXIT} while a job is going`, () => {
  assert.equal(bg('start', '--name', 'w', '--slots', '9', '--', process.execPath, '-e', 'setTimeout(()=>{},4000)').code, 0); // its own slot budget: launches at once
  const t0 = Date.now(); const r = bg('wait', '--max', '1', 'w');
  assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.ok(Date.now() - t0 < 3500, 'returned promptly'); assert.match(r.out, /^w {2}(running|queued)/m); assert.match(r.out, /still going after \ds \(ceiling 1s\)/); assert.match(r.out, /run `wait` again as your next step/);
});
await check('VERDICT_RE covers the gate.sh --full verdict lines and motion-compare\'s summary, not report body lines', () => {
  for (const line of [
    'content-diff: none — content + roles match',
    'content-diff: 3 (1 structural 🔴)',
    'visual-diff: 2 advisory flag(s) — HEADING COLOR: h2 differs; IMAGE DIMS: hero;',
    'chrome-parity: ✓ chrome parity within tolerance — run crop-compare (pass bar item 5) to confirm in pixels.',
    'chrome-parity: ✗ 3 delta(s) — fix these before any pixel iteration on chrome; re-run until quiet, then crop-compare confirms.',
    'chrome-parity: DEADLINE (exit 124) — re-run, not a verdict',
    'content-diff: BLOCKED (exit 3) — bot challenge on the live side, escalate --headed',
    'visual-diff: ERROR (exit 1) — visual-diff error: page.goto failed',
    'evidence: stardust/replica/gates/home-1440/content-diff-iter2.txt',
    'motion summary: 6 behaviors — 6 parity, 0 missing on build → PASS',
    'SUMMARY 3 blocks compared, 1 differs',
    'browser-lock: waiting for slot (2/2 held by pid 4242)',
  ]) assert.match(line, VERDICT_RE, line);
  for (const line of ['  live: 12 headings', '  • HEADING COLOR: h2 differs', 'Full metrics JSON:', '{}']) assert.doesNotMatch(line, VERDICT_RE, line);
});
await check('wait to completion reports verdict lines only, deadline as no-verdict', () => {
  const r = bg('wait', '--max', '20', 'a', 'b', 'c', 'w');
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /^w {2}done exit=0/m);
  assert.match(r.out, /^a {2}done exit=2 in \ds$/m); assert.match(r.out, /^ {2}differing pixels: 12 \/ 100 = 12\.00%.*FAIL$/m); assert.match(r.out, /hot band/);
  assert.match(r.out, /^b {2}done exit=0/m); assert.match(r.out, /→ PASS$/m);
  assert.match(r.out, /^c {2}deadline 1s exceeded \(exit 124: no verdict/m); assert.match(r.out, /run-capped: c exceeded 1s/);
  assert.doesNotMatch(r.out, /launched/, 'run-bg housekeeping lines are not verdict lines');
  assert.match(r.out, /all 4 ended/);
});
await check('an ended job never hides what to do next, nor its last line; a check shows all its lines, whatever words stand in them', () => {
  const own = mkdtempSync(join(tmpdir(), 'said-')); const f = join(own, 'said.log'); const says = (...l) => { writeFileSync(f, `${l.join('\n')}\n`); return f; }; const next = `NEXT: the home page. ${'x'.repeat(500)}`; const many = Array.from({ length: 50 }, (_, i) => `✗ page-${i} — 360: pixel 3% > 1%`);
  assert.deepEqual(verdictLines(says('one', 'WARNING: a', 'two', next, 'all in summary.md')), ['WARNING: a', next, 'all in summary.md']); assert.deepEqual(verdictLines(says('b FAIL', next, 'c'), { grep: /FAIL/ }), ['b FAIL', next, 'c']);
  assert.deepEqual(verdictLines(says('✗ a — 360: page read: error', '✗ b — 360: pixel 3%', 'check: 0 of 2'), { check: true }), ['✗ a — 360: page read: error', '✗ b — 360: pixel 3%', 'check: 0 of 2']);
  const l = verdictLines(says(...many, 'check: 0 of 30'), { check: true }); assert.equal(l.length, 41); assert.match(l[0], /^… 11 earlier lines in /); assert.equal(verdictLines(says(...many), { check: true, tail: 3 }).length, 4);
  const now = says('NOW: old', 'NOW: repair it', 'x FAIL', 'end'); assert.deepEqual(verdictLines(now), ['x FAIL', 'end']); assert.deepEqual(verdictLines(now, { untold: true }), ['NOW: repair it', 'x FAIL', 'end']); rmSync(own, { recursive: true });
});
await check('one slot means strictly sequential launches, first come first served', () => {
  const [a, b, c] = ['a', 'b', 'c'].map(state);
  assert.equal(a.exit, 2); assert.equal(b.exit, 0); assert.equal(c.exit, 124); assert.equal(c.timedOut, true); assert.equal(a.timedOut, false);
  assert.ok(b.launchedAt >= a.endedAt, `b launched ${b.launchedAt} before a ended ${a.endedAt}`);
  assert.ok(c.launchedAt >= b.endedAt, `c launched ${c.launchedAt} before b ended ${b.endedAt}`);
});
await check('a job that still runs shows what it has to say already, once it said it', () => {
  assert.equal(bg('start', '--name', 'n', '--', process.execPath, '-e', "console.log('NOW: the first ones are ready: a,b');console.log('more');setTimeout(()=>{},6000)").code, 0);
  let r; for (let i = 0; i < 5 && !/NOW/.test(r?.out || ''); i += 1) r = bg('wait', '--max', '1', 'n'); assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.match(r.out, /^n {2}running.*\nrun-bg: 0\/1 ended.*\n {2}NOW: the first ones are ready: a,b$/m, 'new: it stands last, for a reader who looks at the end only'); assert.match(bg('status', 'n').out, /^n {2}running.*\n {2}NOW: the first ones are ready: a,b\nrun-bg: 0\/1 ended/m); assert.doesNotMatch(r.out, /more/); bg('wait', '--max', '20', 'n');
});
await check('a new NOW line ends the wait at once, each line one wait only; a job started again tells anew', async () => {
  const job = "console.log('NOW: one');setTimeout(()=>console.log('NOW: two'),4000);setTimeout(()=>{},9000)"; assert.equal(bg('start', '--name', 'now', '--slots', '9', '--', process.execPath, '-e', job).code, 0);
  const took = (...args) => { const t0 = Date.now(); const r = bg('wait', ...args, 'now'); return { ...r, s: (Date.now() - t0) / 1000 }; };
  let r = took('--max', '20'); assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.match(r.out, /NOW: one/); r = took('--max', '20'); assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.match(r.out, /NOW: two/);
  r = took('--max', '1'); assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.ok(r.s >= 1, 'told already: the wait goes on'); r = took('--max', '30'); assert.equal(r.code, 0, r.out);
  assert.equal(bg('start', '--name', 'now', '--slots', '9', '--', process.execPath, '-e', job).code, 0); r = took('--max', '20'); assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.match(r.out, /NOW: one/); took('--max', '30'); took('--max', '30');
});
await check('a job that runs and wrote nothing for five minutes is named with the time of its last line, and ends one wait', async () => {
  assert.equal(bg('start', '--name', 'still', '--slots', '9', '--', process.execPath, '-e', "console.log('begun');setTimeout(()=>{},9000)").code, 0); const log = join(dir, 'still.log'); for (let i = 0; i < 50 && !/begun/.test(readFileSync(log, 'utf8')); i += 1) await sleep(100);
  assert.doesNotMatch(bg('status', 'still').out, /sign of life/); const at = new Date(Date.now() - 7 * 60000); utimesSync(log, at, at);
  const t0 = Date.now(); let r = bg('wait', '--max', '20', 'still'); assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.ok(Date.now() - t0 < 5000, 'the wait went on'); assert.ok(r.out.includes(`no sign of life since ${at.toISOString().slice(11, 16)} UTC (7 min without a line)`), r.out);
  const t1 = Date.now(); r = bg('wait', '--max', '1', 'still'); assert.ok(Date.now() - t1 >= 1000, 'told already: the wait goes on'); assert.match(r.out, /no sign of life/); r = bg('wait', '--max', '20', 'still'); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /sign of life/);
});
await check('wait --commit ends when a helper commits, names it, and does not count what was there before or a checkpoint; a wait for a job only names it', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'run-bg-git-')); const jobs = join(repo, 'bg'); const git = (...a) => { const r = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...a], { cwd: repo, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); };
  const commit = (line) => git('commit', '-q', '--allow-empty', '-m', line); const wait = (...a) => new Promise((ok) => { const t0 = Date.now(); const c = spawn(process.execPath, [SCRIPT, 'wait', '--dir', jobs, ...a], { cwd: repo, env }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out, s: (Date.now() - t0) / 1000 })); });
  git('init', '-q', '-b', 'main'); commit('first'); let r = await wait('--commit', '--max', '1'); assert.equal(r.code, STILL_RUNNING_EXIT, r.out); assert.match(r.out, /no commit within 1s/);
  commit('my own work'); let w = wait('--commit', '--max', '20'); await sleep(1500); commit('stardust: checkpoint attempt 1'); await sleep(1500); git('checkout', '-q', '-b', 'helper'); commit('Prices page built\n\nmore'); r = await w; assert.equal(r.code, 0, r.out); assert.ok(r.s >= 3 && r.s < 10, `${r.s} s`);
  assert.match(r.out, /^new commit [0-9a-f]+ Prices page built\nnew commit [0-9a-f]+ my own work$/m); assert.doesNotMatch(r.out, /checkpoint|first/);
  const started = spawnSync(process.execPath, [SCRIPT, 'start', '--dir', jobs, '--name', 'j', '--', process.execPath, '-e', 'setTimeout(()=>{},4000)'], { cwd: repo, env, encoding: 'utf8' }); assert.equal(started.status, 0, started.stderr);
  w = wait('--max', '20', 'j'); await sleep(1000); commit('News built'); r = await w; assert.equal(r.code, 0, r.out); assert.ok(r.s > 2, 'it waited for the job'); assert.match(r.out, /^new commit [0-9a-f]+ News built\nj {2}done exit=0/); rmSync(repo, { recursive: true, force: true });
});
await check('a job with more slots does not wait behind those that queue under fewer', () => {
  for (const [name, slots, ms] of [['s1', '1', 6000], ['s2', '1', 10], ['s3', '9', 10]]) assert.equal(bg('start', '--name', name, '--slots', slots, '--', process.execPath, '-e', `setTimeout(()=>{},${ms})`).code, 0);
  assert.equal(bg('wait', '--max', '30', 's1', 's2', 's3').code, 0); const [a, b, c] = ['s1', 's2', 's3'].map(state); assert.ok(c.launchedAt < a.endedAt, 's3 did not wait'); assert.ok(b.launchedAt >= a.endedAt, 's2 did');
});
await check('log is bounded: --tail and --grep', () => {
  const t = bg('log', 'a', '--tail', '2');
  assert.equal(t.code, 0); const lines = t.out.trim().split('\n'); assert.equal(lines.length, 3, t.out); assert.match(lines[0], /a\.log: \d+ lines, showing the last 2$/); assert.match(lines[2], /run-bg: a ended exit=2/);
  const g = bg('log', 'a', '--grep', 'height delta');
  assert.match(g.out, /2 match \/height delta\//, g.out); // the verdict line and the launch line echoing the command
  assert.equal(bg('log', 'nope').code, 2);
});
await check('wait names an unknown job instead of hanging on it', () => {
  const r = bg('wait', '--max', '1', 'ghost');
  assert.equal(r.code, 0); assert.match(r.out, /^ghost {2}no such job/m);
});
await check(`--max above ${MAX_CEILING_SEC} s is clamped and says why`, () => {
  assert.equal(MAX_CEILING_SEC, 110, 'the agent\'s shell tool\'s default timeout is about two minutes and applies only to a call that declares none; 110 s returns inside it even when none is declared');
  assert.equal(bg('start', '--name', 'z', '--', 'true').code, 0);
  const r = bg('wait', '--max', '9999', 'z');
  assert.equal(r.code, 0); assert.match(r.err, /--max 9999 clamped to 110s — the agent's shell tool's default timeout is about two minutes and applies to a call that declares none; 110 s returns inside it and leaves startup and the report their room/);
  const r200 = bg('wait', '--max', '200', 'z');
  assert.equal(r200.code, 0); assert.match(r200.err, /--max 200 clamped to 110s/);
  const r111 = bg('wait', '--max', '111', 'z');
  assert.equal(r111.code, 0); assert.match(r111.err, /--max 111 clamped to 110s/, 'the former 180 s ceiling outlived the shell tool\'s default timeout whenever the call declared none');
  const r110 = bg('wait', '--max', '110', 'z');
  assert.equal(r110.code, 0); assert.equal(r110.err, '', 'a --max at or under the ceiling is not clamped');
});
await check('a site of more than 150 pages: a wait may last four minutes; with 150 it is clamped as ever', () => {
  const at = mkdtempSync(join(tmpdir(), 'run-bg-large-')); mkdirSync(join(at, 'stardust')); const pages = (n) => writeFileSync(join(at, 'stardust/state.json'), JSON.stringify({ pages: Array.from({ length: n }, (_, i) => ({ slug: `p${i}`, url: `https://x.test/${i}` })) }));
  const waits = (max) => spawnSync(process.execPath, [SCRIPT, 'wait', '--dir', dir, '--max', max, 'z'], { encoding: 'utf8', env, cwd: at });
  try { pages(150); assert.match(waits('240').stderr, /clamped to 110s/); writeFileSync(join(at, 'stardust/site-size.json'), '{"pages":1480}'); assert.equal(waits('240').stderr, '', 'only the first part is in state.json'); rmSync(join(at, 'stardust/site-size.json')); pages(151); const r = waits('240'); assert.equal(r.status, 0); assert.equal(r.stderr, ''); } finally { rmSync(at, { recursive: true, force: true }); }
});
await check(`slots default to ${DEFAULT_SLOTS} — RUN_BG_SLOTS, else STARDUST_BROWSER_SLOTS, else ${DEFAULT_SLOTS}`, () => {
  assert.equal(DEFAULT_SLOTS, 3, 'each capture is a Chromium and a gate.sh --full round holds three, yet at 3 slots a recorded fan-out still queued 84 of 272 jobs for more than 10 s: 3 is the default, the env moves it');
  assert.equal(bg('start', '--name', 'd0', '--', 'true').code, 0); assert.equal(state('d0').slots, 3);
  assert.equal(run({ STARDUST_BROWSER_SLOTS: '4' }, 'start', '--name', 'd1', '--', 'true').code, 0); assert.equal(state('d1').slots, 4);
  assert.equal(run({ RUN_BG_SLOTS: '2' }, 'start', '--name', 'd4', '--', 'true').code, 0); assert.equal(state('d4').slots, 2, 'RUN_BG_SLOTS alone overrides the default');
  assert.equal(run({ STARDUST_BROWSER_SLOTS: '4', RUN_BG_SLOTS: '1' }, 'start', '--name', 'd2', '--', 'true').code, 0); assert.equal(state('d2').slots, 1);
  assert.equal(run({ RUN_BG_SLOTS: '1' }, 'start', '--name', 'd3', '--slots', '5', '--', 'true').code, 0); assert.equal(state('d3').slots, 5, '--slots wins over the env');
  assert.equal(bg('wait', '--max', '10', 'd0', 'd1', 'd2', 'd3', 'd4').code, 0);
});
await check('a wrapper killed without an exit is reported lost, not running', async () => {
  assert.equal(bg('start', '--name', 'lost', '--', process.execPath, '-e', 'setTimeout(()=>{},1500)').code, 0);
  for (let i = 0; i < 30 && !state('lost').launchedAt; i += 1) await sleep(100); // eslint-disable-line no-await-in-loop
  process.kill(state('lost').wrapperPid, 'SIGKILL');
  await sleep(200);
  const r = bg('status', 'lost');
  assert.match(r.out, /^lost {2}lost — wrapper gone.*; its instrument \(pid \d+\) still runs — `clean --all` stops it/m, r.out);
  for (let i = 0; i < 40 && pidAlive(state('lost').childPid); i += 1) await sleep(100); // eslint-disable-line no-await-in-loop
  assert.match(bg('status', 'lost').out, /^lost {2}lost — wrapper gone without an exit \(kill -9\? reboot\?\) — re-run$/m, 'instrument gone: a plain lost');
});
await check('the wrapper records its pid + start identity and the instrument\'s childPid; the starter wrote no pid', () => {
  const st = state('lost');
  assert.ok(st.wrapperStart && /\d{4}$|^ticks:/.test(st.wrapperStart), `wrapperStart ${st.wrapperStart}`);
  assert.ok(Number.isInteger(st.childPid) && st.childPid > 0 && st.childStart, `childPid ${st.childPid} childStart ${st.childStart}`);
  assert.notEqual(st.childPid, st.wrapperPid);
});
// A `ps` of our own, first on the PATH: what it does happens while the job is being looked at. The process is an orphan, so
// that it is gone, not a zombie of this test, once it ended.
const during = (name, body) => {
  const bin = mkdtempSync(join(tmpdir(), 'run-bg-ps-')); const pid = Number(spawnSync('sh', ['-c', 'sleep 60 >/dev/null 2>&1 & echo $!'], { encoding: 'utf8' }).stdout); const START = 'Mon Jan 5 10:00:00 2026';
  fakeState(name, { wrapperPid: pid, wrapperStart: START, launchedAt: new Date().toISOString() }); writeFileSync(join(bin, 'ended.json'), JSON.stringify({ ...state(name), endedAt: new Date().toISOString(), exit: 0 }));
  writeFileSync(join(bin, 'ps'), `#!/bin/sh\ncp '${join(bin, 'ended.json')}' '${join(dir, `${name}.json`)}'\nkill -9 ${pid} 2>/dev/null; i=0; while kill -0 ${pid} 2>/dev/null && [ $i -lt 200 ]; do i=$((i+1)); sleep 0.01; done\n${body(`echo '${pid} 1 S ${START} node'`)}\necho '1 0 S ${START} init'\n`, { mode: 0o755 });
  const seen = [run({ PATH: `${bin}:${process.env.PATH}` }, 'status', name), bg('status', name)]; rmSync(bin, { recursive: true, force: true }); return seen;
};
await check('a job that ends while it is looked at is not lost: gone since its state was read, it left its exit there', () => {
  const [now] = during('ends1', () => ''); assert.match(now.out, /^ends1 {2}done exit=0/m); assert.match(now.out, /all 1 ended/);
});
await check('one that ends a moment later is still running this time, everywhere in the answer', () => {
  const [now, next] = during('ends2', (line) => line); assert.match(now.out, /^ends2 {2}running \d+s/m); assert.match(now.out, /0\/1 ended, 1 still going/); assert.match(next.out, /^ends2 {2}done exit=0/m);
});
await check('a stored pid that now names another process (recycled) is lost, not running, holds no slot and does not refuse its name', () => {
  // Our own pid stands in for the recycled one: it exists, answers signal 0, and its start time is not the recorded one.
  fakeState('stale', { wrapperPid: process.pid, wrapperStart: 'Mon Jan  1 00:00:00 2001' });
  const s = bg('status', 'stale'); assert.match(s.out, /^stale {2}lost — wrapper gone/m, s.out);
  assert.equal(bg('start', '--name', 'after', '--slots', '1', '--', 'true').code, 0, 'stale counts as no running job on the single slot');
  const w = bg('wait', '--max', '10', 'after'); assert.equal(w.code, 0, w.out); assert.match(w.out, /^after {2}done exit=0/m, w.out);
  assert.equal(bg('start', '--name', 'stale', '--', 'true').code, 0, 'a lost name may be reused');
  assert.equal(bg('wait', '--max', '10', 'stale').code, 0);
  // Without a recorded start (older state file), the command line must be this script's __run for the job.
  fakeState('stale2', { wrapperPid: process.pid, wrapperStart: null });
  assert.match(bg('status', 'stale2').out, /^stale2 {2}lost/m);
  fakeState('spawning', { wrapperPid: null, launchedAt: null, queuedAt: new Date().toISOString() });
  assert.match(bg('status', 'spawning').out, /^spawning {2}queued/m, 'a pid-less state younger than the spawn grace is still spawning');
  rmSync(join(dir, 'spawning.json')); rmSync(join(dir, 'spawning.log'));
});
await check('with no names and nothing going, wait/status report the latest batch — --all shows every job on disk', () => {
  const old = new Date(Date.now() - 3 * 3600 * 1000).toISOString(); // an earlier session's finished job
  writeFileSync(join(dir, 'old.json'), JSON.stringify({ name: 'old', cmd: 'true', args: [], cwd: dir, timeoutSec: 0, slots: 1, queuedAt: old, wrapperPid: null, launchedAt: old, endedAt: old, exit: 0, timedOut: false }));
  writeFileSync(join(dir, 'old.log'), 'differing pixels: 0 / 1 = 0.00%  (threshold 10%) → PASS\n');
  const s = bg('status'); assert.equal(s.code, 0); assert.doesNotMatch(s.out, /^old {2}/m, s.out); assert.match(s.out, /^a {2}done exit=2/m); assert.match(s.out, /run-bg: 1 earlier job\(s\) not shown — `status --all`$/m);
  const w = bg('wait'); assert.equal(w.code, 0); assert.doesNotMatch(w.out, /^old {2}/m, w.out); assert.match(w.out, /1 earlier job\(s\) not shown/);
  const all = bg('status', '--all'); assert.match(all.out, /^old {2}done exit=0/m, all.out); assert.doesNotMatch(all.out, /not shown/);
  const named = bg('status', 'old'); assert.match(named.out, /^old {2}done exit=0/m); assert.doesNotMatch(named.out, /not shown/);
});
await check('clean removes ended and lost jobs; wait on an empty dir says so', () => {
  const r = bg('clean');
  assert.equal(r.code, 0); assert.match(r.out, /removed a/); assert.match(r.out, /removed w/); assert.match(r.out, /removed z/); assert.match(r.out, /removed lost/); assert.match(r.out, /removed stale2/);
  assert.equal(readdirSync(dir).length, 0, readdirSync(dir).join(','));
  const w = bg('wait'); assert.equal(w.code, 0); assert.match(w.out, /no jobs in/);
});
await check('clean --all stops a running job — wrapper and instrument — and only then removes its files', async () => {
  assert.equal(bg('start', '--name', 'busy', '--timeout', '0', '--', process.execPath, '-e', 'setInterval(()=>{},1000)').code, 0);
  for (let i = 0; i < 50 && !state('busy').childPid; i += 1) await sleep(100); // eslint-disable-line no-await-in-loop
  const { wrapperPid, childPid } = state('busy'); assert.ok(childPid, 'childPid recorded');
  const r = bg('clean', '--all');
  assert.equal(r.code, 0); assert.match(r.out, /^run-bg: stopped busy$/m, r.out);
  assert.equal(pidAlive(wrapperPid), false, 'wrapper gone'); assert.equal(pidAlive(childPid), false, 'instrument gone');
  assert.equal(readdirSync(dir).length, 0, readdirSync(dir).join(','));
});
await check('a lost job whose instrument still runs: plain clean keeps it, clean --all kills the instrument group and removes it', async () => {
  assert.equal(bg('start', '--name', 'orphan', '--timeout', '0', '--', process.execPath, '-e', 'setInterval(()=>{},1000)').code, 0);
  for (let i = 0; i < 50 && !state('orphan').childPid; i += 1) await sleep(100); // eslint-disable-line no-await-in-loop
  const { wrapperPid, childPid } = state('orphan'); assert.ok(childPid, 'childPid recorded');
  process.kill(wrapperPid, 'SIGKILL'); await sleep(200);
  const k = bg('clean'); assert.match(k.out, /keeping orphan \(lost, instrument pid \d+ still running\) — `clean --all` stops it/, k.out);
  assert.equal(pidAlive(childPid), true, 'plain clean did not touch the instrument');
  const r = bg('clean', '--all');
  assert.equal(r.code, 0); assert.match(r.out, /^run-bg: stopped orphan$/m, r.out);
  assert.equal(pidAlive(childPid), false, 'instrument gone'); assert.equal(readdirSync(dir).length, 0, readdirSync(dir).join(','));
});
await check('clean --all never signals a pid whose identity does not match (recycled wrapper or instrument pid)', () => {
  fakeState('ghost', { wrapperPid: process.pid, wrapperStart: 'Mon Jan  1 00:00:00 2001', childPid: process.pid, childStart: 'Mon Jan  1 00:00:00 2001' });
  const r = bg('clean', '--all'); // a SIGTERM to process.pid would end this test run here
  assert.equal(r.code, 0); assert.doesNotMatch(r.out, /stopped ghost/); assert.match(r.out, /removed ghost/, r.out);
  assert.equal(readdirSync(dir).length, 0);
});
await check('VERDICT_RE covers the gate instruments and skips prose', () => {
  for (const l of ['differing pixels: 1 / 2 = 50.00%  (threshold 10%) → FAIL', 'A 1440x100  B 1440x120  → compare 1440x100, height delta 20px', '  y      0–500: 30.1%  ◄◄ hot band',
    'stitched stardust/replica/gates/home-1440/build.png: 1440x3690 from 8 chunks', 'gate.sh: IDENTITY ASSERTION FAILED — http://localhost:8791/x does not serve …', 'run-capped: stitch-shot build home@1440 exceeded 300s — killed (exit 124).',
    'gate.sh: reaped stale instrument pid 4 (running 16:02): stitch-shot.mjs', 'stitch-shot WARNING: FONT LOAD FAILED for declared face(s) Asar', '🔴 3 structural']) assert.match(l, VERDICT_RE, l);
  for (const l of ['consent dismissed via #onetrust-accept-btn-handler', 'passing 3 selectors through', 'no errors so far', 'diff image: stardust/replica/gates/home-1440/diff-iter2.png']) assert.doesNotMatch(l, VERDICT_RE, l);
});


// ---- the deadline: --timeout, else the launched script's hint, else 900 s (header § Deadline) ----
// Stub scripts: asked with --deadline-hint a stub records the question (<name>.asked) and answers as its body says;
// run as the job it only waits `STUB_JOB_MS` (default 50 ms).
const stubs = mkdtempSync(join(tmpdir(), 'run-bg-stubs-'));
const stub = (name, answer, { marker = true } = {}) => {
  const f = join(stubs, `${name}.mjs`);
  writeFileSync(f, `${marker ? `// ${HINT_MARKER}\n` : ''}import { writeFileSync } from 'node:fs';
if (process.argv.includes('${HINT_FLAG}')) { writeFileSync(${JSON.stringify(join(stubs, `${name}.asked`))}, process.argv.slice(2).join(' ')); ${answer} }
else setTimeout(() => console.log('job done'), Number(process.env.STUB_JOB_MS) || 50);\n`);
  return f;
};
const asked = (name) => (existsSync(join(stubs, `${name}.asked`)) ? readFileSync(join(stubs, `${name}.asked`), 'utf8') : null);
const finish = (...names) => { let r; for (let i = 0; i < 60; i += 1) { r = bg('wait', '--max', '5', ...names); if (r.code === 0) break; } return r; };

await check('no --timeout and a script that answers the hint: that deadline, with its source on the start line, the launched line and in the state', () => {
  const f = stub('sized', "console.log('1234'); process.exit(0);");
  const r = bg('start', '--name', 'h1', '--', process.execPath, f, '--only', 'a,b');
  assert.equal(r.code, 0, r.err); assert.match(r.out, /queued h1 → .*h1\.log {3}\(deadline 1234s, hint from sized\.mjs; next step: /); assert.equal(r.err, '');
  assert.equal(asked('sized'), `--only a,b ${HINT_FLAG}`, 'asked with the same arguments plus the flag');
  assert.equal(finish('h1').code, 0);
  const st = state('h1'); assert.deepEqual([st.timeoutSec, st.timeoutSource, st.exit, st.timedOut], [1234, 'hint from sized.mjs', 0, false]);
  assert.match(readFileSync(join(dir, 'h1.log'), 'utf8'), /^run-bg: h1 launched \S+ \(timeout 1234s, hint from sized\.mjs\): /m);
});
await check('a script that does not carry the marker is never run for a hint: default 900 s, source default', () => {
  const f = stub('plain', "console.log('7777'); process.exit(0);", { marker: false });
  const r = bg('start', '--name', 'h2', '--', process.execPath, f);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /\(deadline 900s, default; next step: /); assert.equal(r.err, '');
  assert.equal(asked('plain'), null, 'a script that does not know the flag would have started its work');
  assert.equal(finish('h2').code, 0);
  assert.deepEqual([state('h2').timeoutSec, state('h2').timeoutSource], [DEFAULT_TIMEOUT_SEC, 'default']);
  assert.match(readFileSync(join(dir, 'h2.log'), 'utf8'), /\(timeout 900s, default\): /);
});
await check('a marked script that errors, prints garbage, answers out of range or hangs leaves 900 s and one line says why', () => {
  const cases = [
    ['errs', "console.log('1234'); process.exit(3);", /errs\.mjs gave no usable deadline hint \(exit 3\) — the default 900s applies/, {}],
    ['garbage', "console.log('about 20 minutes'); process.exit(0);", /garbage\.mjs gave no usable deadline hint \(its answer is not one integer\)/, {}],
    ['twolines', "console.log('gate-all: 3 page(s)\\n1234'); process.exit(0);", /twolines\.mjs gave no usable deadline hint \(its answer is not one integer\)/, {}],
    ['silent', 'process.exit(0);', /silent\.mjs gave no usable deadline hint \(its answer is not one integer\)/, {}],
    ['huge', `console.log('${HINT_MAX_SEC + 1}'); process.exit(0);`, new RegExp(`huge\\.mjs gave no usable deadline hint \\(${HINT_MAX_SEC + 1}s is outside 1–${HINT_MAX_SEC}\\)`), {}],
    ['zero', "console.log('0'); process.exit(0);", /zero\.mjs gave no usable deadline hint \(0s is outside/, {}],
    ['hangs', 'setTimeout(() => {}, 60000);', /hangs\.mjs gave no usable deadline hint \(no answer within 0\.3s\)/, { RUN_BG_HINT_MS: '300' }],
  ];
  for (const [name, answer, why, extra] of cases) {
    const f = stub(name, answer); const job = `h3-${name}`;
    const t0 = Date.now();
    const r = run(extra, 'start', '--name', job, '--', process.execPath, f);
    assert.equal(r.code, 0, r.err); assert.match(r.out, /\(deadline 900s, default; next step: /, name); assert.match(r.err, why, name);
    assert.ok(Date.now() - t0 < 4000, `${name}: start returned in ${Date.now() - t0} ms`);
    assert.notEqual(asked(name), null, name);
    assert.deepEqual([state(job).timeoutSec, state(job).timeoutSource], [DEFAULT_TIMEOUT_SEC, 'default'], name);
  }
  assert.equal(finish(...cases.map(([name]) => `h3-${name}`)).code, 0);
});
await check('only `node <script> …` is asked: a wrapper in front, a node option before the script or a missing file gets the default, unasked', () => {
  const f = stub('wrapped', "console.log('1234'); process.exit(0);");
  assert.equal(deadlineHint('/usr/bin/env', [process.execPath, f]), null);
  assert.equal(deadlineHint(process.execPath, ['--no-warnings', f]), null);
  assert.equal(deadlineHint(process.execPath, [join(stubs, 'missing.mjs')]), null);
  assert.equal(deadlineHint('sh', ['-c', `node ${f}`]), null);
  assert.equal(asked('wrapped'), null);
  assert.deepEqual(deadlineHint(process.execPath, [f]), { script: 'wrapped.mjs', seconds: 1234 });
  const r = bg('start', '--name', 'h4', '--', '/usr/bin/env', process.execPath, f);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /\(deadline 900s, default; /); assert.equal(finish('h4').code, 0);
});
await check('an explicit --timeout wins over the hint and the script is not asked; --timeout 0 still disables the deadline', () => {
  const f = stub('explicit', "console.log('1234'); process.exit(0);");
  const r = bg('start', '--name', 'h5', '--timeout', '77', '--', process.execPath, f);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /\(deadline 77s, --timeout; next step: /);
  const z = bg('start', '--name', 'h6', '--timeout', '0', '--', process.execPath, f);
  assert.equal(z.code, 0, z.err); assert.match(z.out, /\(deadline none, --timeout; next step: /);
  assert.equal(asked('explicit'), null);
  assert.equal(finish('h5', 'h6').code, 0);
  assert.deepEqual([state('h5').timeoutSec, state('h5').timeoutSource, state('h6').timeoutSec, state('h6').timeoutSource], [77, '--timeout', 0, '--timeout']);
  assert.match(readFileSync(join(dir, 'h6.log'), 'utf8'), /\(timeout nones, --timeout\): /);
});
await check(`a --timeout above ${MAX_TIMEOUT_SEC} s (24 h) is refused before anything starts (exit 125) and the message names the unit`, () => {
  const f = stub('units', "console.log('1234'); process.exit(0);");
  for (const v of ['3600000', String(MAX_TIMEOUT_SEC + 1)]) {
    const r = bg('start', '--name', 'h7', '--timeout', v, '--', process.execPath, f);
    assert.equal(r.code, 125, r.out); assert.match(r.err, new RegExp(`--timeout ${v} refused, nothing started — the value is in SECONDS and the most is ${MAX_TIMEOUT_SEC} \\(24 h\\)`)); assert.equal(r.out, '');
  }
  assert.match(bg('start', '--name', 'h7', '--timeout', '3600000', '--', process.execPath, f).err, /reads as milliseconds \(3600 s\?\)/);
  assert.deepEqual([existsSync(join(dir, 'h7.json')), existsSync(join(dir, 'h7.log')), asked('units')], [false, false, null], 'no state, no log, no question');
  const ok = bg('start', '--name', 'h8', '--timeout', String(MAX_TIMEOUT_SEC), '--', process.execPath, f);
  assert.equal(ok.code, 0, ok.err); assert.equal(finish('h8').code, 0);
});
await check('the kill at a hinted deadline: exit 124, the same deadline message, timedOut in the state', () => {
  const f = stub('short', "console.log('1'); process.exit(0);");
  const r = run({ STUB_JOB_MS: '8000' }, 'start', '--name', 'h9', '--', process.execPath, f);
  assert.equal(r.code, 0, r.err); assert.match(r.out, /\(deadline 1s, hint from short\.mjs; /);
  const w = finish('h9');
  assert.equal(w.code, 0, w.out); assert.match(w.out, /^h9 {2}deadline 1s exceeded \(exit 124: no verdict — re-run, or raise --timeout for a legitimately huge page\) in \ds$/m); assert.match(w.out, /run-capped: h9 exceeded 1s — killed \(exit 124\)/);
  const st = state('h9'); assert.deepEqual([st.exit, st.timedOut, st.timeoutSec, st.timeoutSource], [124, true, 1, 'hint from short.mjs']);
});
const inShell = (line, extra = {}) => { const t0 = Date.now(); const r = spawnSync('sh', ['-c', line], { encoding: 'utf8', env: { ...env, RUN_BG_LOOP_SEC: '4', ...extra } }); return { code: r.status, out: r.stdout + r.stderr, s: (Date.now() - t0) / 1000 }; }; const W = `"${process.execPath}" "${SCRIPT}" wait --dir "${dir}"`;
await check('waits in a loop end together after a time, exit 0, and the last line says what is not finished; until and while, with a pause between them too', () => {
  bg('start', '--name', 'loop1', '--slots', '9', '--timeout', '0', '--', process.execPath, '-e', 'setTimeout(()=>{},60000)');
  for (const line of [`until ${W} loop1 --max 1; do :; done; echo next`, `while ! ${W} loop1 --max 1; do sleep 0.3; done; echo next`]) {
    const r = inShell(line); assert.ok(r.s >= 3.5 && r.s < 9, `${r.s} s`); assert.match(r.out, /NOT FINISHED: loop1 still runs[^\n]*Next, alone[^\n]*run-bg\.mjs wait loop1\nnext\n$/); assert.equal(r.out.match(/NOT FINISHED/g).length, 1);
  }
});
await check('one wait keeps its answer: what follows it with && is not run before the job has ended, nor after two different ones, nor when waits come from different commands', () => {
  let r = inShell(`${W} loop1 --max 5 && echo next`); assert.equal(r.code, STILL_RUNNING_EXIT); assert.doesNotMatch(r.out, /next\n|NOT FINISHED/);
  r = inShell(`${W} loop1 --max 3; ${W} --max 3 && echo next`); assert.equal(r.code, STILL_RUNNING_EXIT); assert.doesNotMatch(r.out, /next\n|NOT FINISHED/); assert.ok(r.s < 8, `${r.s} s`);
  for (let i = 0; i < 3; i += 1) { r = inShell(`${W} loop1 --max 2; echo "exit $?"`); assert.match(r.out, new RegExp(`exit ${STILL_RUNNING_EXIT}`)); assert.doesNotMatch(r.out, /NOT FINISHED/); }
  r = inShell(`until ${W} --commit --max 1; do :; done; echo next`); assert.match(r.out, /NOT FINISHED: loop1/); bg('clean', '--all'); assert.deepEqual(readdirSync(dir).filter((f) => f.endsWith('.waits')), []);
  bg('start', '--name', 'short', '--slots', '9', '--', process.execPath, '-e', "setTimeout(()=>console.log('PASS'),1500)"); r = inShell(`until ${W} short --max 1; do :; done && echo next`); assert.match(r.out, /all 1 ended[^\n]*\nnext\n$/); assert.doesNotMatch(r.out, /NOT FINISHED/);
});
await check('--help states the deadline order, the marker, the flag and the 24 h maximum', () => {
  const r = bg('--help');
  assert.equal(r.code, 0); for (const t of [HINT_MARKER, HINT_FLAG, String(MAX_TIMEOUT_SEC), String(HINT_MAX_SEC), 'SECONDS']) assert.ok(r.out.includes(t), t);
});
rmSync(stubs, { recursive: true, force: true });

rmSync(dir, { recursive: true, force: true });
console.log(failed ? `\n${failed} failing` : '\nrun-bg: all checks passed');
process.exit(failed ? 1 : 0);
