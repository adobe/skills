#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** printed.mjs: one line per call of a tool, in the project, and nothing else changes. No browser.   node test/printed.test.mjs */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PRINTED, keptArgs } from '../printed.mjs';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '../../..'); const cwd = mkdtempSync(join(tmpdir(), 'printed-')); let failed = 0;
const check = async (n, f) => { try { await f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${String(e.message).slice(0, 1500)}`); } };
const env = { ...process.env }; for (const k of ['STARDUST_PRINTED', 'STARDUST_JOB', 'STARDUST_DIRECT']) delete env[k];
const run = (script, ...args) => { const r = spawnSync(process.execPath, [script, ...args], { cwd, encoding: 'utf8', env }); return { code: r.status, all: r.stdout + r.stderr }; };
const lines = () => (existsSync(join(cwd, PRINTED)) ? readFileSync(join(cwd, PRINTED), 'utf8').trim().split('\n').map((l) => JSON.parse(l)) : []);
const Q = join(SKILLS, 'replica/scripts/json-query.mjs');
writeFileSync(join(cwd, 'a.json'), JSON.stringify({ list: [{ file: 'notes.md', n: 1 }, { file: 'big.html', n: 2 }, { file: 'x.png', n: 3 }, { file: '../out.md', n: 4 }] }));
writeFileSync(join(cwd, 'notes.md'), 'n'.repeat(70)); writeFileSync(join(cwd, 'big.html'), 'b'.repeat(9000)); writeFileSync(join(cwd, 'x.png'), 'p');

let before;
await check('without a stardust/ folder nothing is written', () => { before = run(Q, 'a.json', '--path', 'list'); assert.equal(before.code, 0); assert.ok(!existsSync(join(cwd, 'stardust'))); });
mkdirSync(join(cwd, 'stardust'));
await check('a call: the same words and the same exit, one line with what was printed and the files it names, largest first', () => {
  const r = run(Q, 'a.json', '--path', 'list'); assert.deepEqual(r, before); const [l, ...more] = lines(); assert.equal(more.length, 0);
  assert.deepEqual([l.tool, l.args, l.exit, l.printed, l.files, l.inFiles, l.largest, l.pictures], ['json-query', ['a.json', '--path', 'list'], 0, r.all.length, 2, 9070, [['big.html', 9000], ['notes.md', 70]], 1]);
});
await check('a call that fails is counted with its exit', () => { const r = run(Q, 'a.json', '--path', 'nothing'); assert.equal(r.code, 2); assert.deepEqual([lines()[1].exit, lines()[1].printed], [2, r.all.length]); });
await check('a job is not counted, the call that starts it is; from the scripts copied into the project too', () => {
  for (const k of ['replica', 'stardust']) cpSync(join(SKILLS, k, 'scripts'), join(cwd, 'stardust/scripts', k), { recursive: true, filter: (f) => !/\/test$/.test(f) });
  const B = 'stardust/scripts/replica/run-bg.mjs'; run(B, 'start', '--name', 'q', '--', 'node', Q, 'a.json', '--path', 'list'); const w = run(B, 'wait', 'q');
  const [s, l] = lines().slice(2); assert.equal(lines().length, 4); assert.deepEqual([s.tool, s.args[0], l.tool, l.args, l.printed], ['run-bg', 'start', 'run-bg', ['wait', 'q'], w.all.length]);
});
await check('started beside the skill of that name (a test run from the plugin\'s folder): no project, nothing is written', () => { const n = lines().length; writeFileSync(join(cwd, 'stardust/SKILL.md'), 'x'); run(Q, 'a.json', '--path', 'list'); assert.equal(lines().length, n); rmSync(join(cwd, 'stardust/SKILL.md')); });
await check('no secret, no person, nothing behind a `?` is kept', () => assert.deepEqual(
  keptArgs(['--token', 'abc', '--api-key=abc', '--keys', 'list', 'me@site.com', 'https://a.b/c?d=e#f', '--note', 'Bearer x', 'y'.repeat(200), '--token', '--json']),
  ['--token', '…', '--api-key=…', '--keys', 'list', '…', 'https://a.b/c', '--note', '…', `${'y'.repeat(120)}…`, '--token', '--json'],
));
rmSync(cwd, { recursive: true, force: true }); process.exitCode = failed ? 1 : 0;
