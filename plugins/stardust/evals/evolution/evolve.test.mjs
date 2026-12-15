import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import {
  evidenceLabel, liveRun, loadScenarios, readJson, replayRun, REPLAY_MODELS, REPLAY_SCENARIOS,
} from './evidence.mjs';
import { optimize } from './optimize.mjs';
import {
  POLICY, REPLAY_SKILL_PATH, SCOPE, SKILL_PATH, propose, scopedPreference, variant,
} from './pilot.mjs';

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
const CLI = join(import.meta.dirname, 'evolve.mjs');

async function scratch(t) {
  const folder = await mkdtemp(join(tmpdir(), 'test-evolution-'));
  t.after(() => rm(folder, { force: true, recursive: true }));
  return folder;
}

test('offline replay evolves two generations and only picks a patch that passes the gate', async (t) => {
  const dir = await scratch(t);
  const [before, fixture] = await Promise.all([SKILL_PATH, REPLAY_SKILL_PATH]
    .map((path) => readFile(join(REPO, path), 'utf8')));
  const output = execFileSync(process.execPath, [CLI], {
    encoding: 'utf8',
    env: { ...process.env, TMPDIR: dir, TEMP: dir },
  }).trim();
  const report = await readJson(join(output, 'report.json'));

  assert.equal(report.mode, 'replay');
  assert.equal(report.generations.length, POLICY.generations);
  assert.equal(report.generations[1].parent, 'g1-compare-explicit');
  assert.deepEqual(report.generations[1].strategy.patterns, ['explicit']);
  assert.equal(report.recommendation, 'g2-capture-explicit');

  const final = report.candidates.find(({ id }) => id === report.recommendation);
  const rejected = report.candidates.find(({ id }) => id === 'g1-compare-compact');
  assert.ok(final.tokens <= 5000);
  assert.ok(final.tokens > report.baseline.tokens);
  assert.ok(final.development.every(({ runs, score }) => runs === POLICY.repeats && score === 1));
  assert.ok(rejected.reasons.some((reason) => reason.includes('no_unaccepted_substitution regressed')));
  assert.deepEqual(final.reasons, []);
  const summary = await readFile(join(output, 'report.md'), 'utf8');
  assert.match(summary, /synthetic offline replay/);
  assert.match(summary, /would pick `g2-capture-explicit`/);
  assert.doesNotMatch(summary, /^Recommend /m);
  assert.equal(report.skillPath, REPLAY_SKILL_PATH);
  execFileSync('git', ['apply', '--check', join(output, final.patch)], { cwd: REPO });
  assert.equal(await readFile(join(output, report.baseline.snapshot), 'utf8'), fixture);
  assert.equal(await readFile(join(REPO, REPLAY_SKILL_PATH), 'utf8'), fixture);
  assert.equal(await readFile(join(REPO, SKILL_PATH), 'utf8'), before);
});

test('a live run cannot reach the held-out suite without development evidence', async (t) => {
  const dir = await scratch(t);
  const invoked = spawnSync(process.execPath, [
    CLI, '--live-results', dir, '--model', 'agent-model', '--judge-model', 'judge-model',
  ], { encoding: 'utf8', env: { ...process.env, TMPDIR: dir, TEMP: dir } });

  assert.equal(invoked.status, 2, invoked.stderr);
  const report = await readJson(join(invoked.stdout.trim(), 'report.json'));
  assert.equal(report.mode, 'live');
  assert.equal(report.recommendation, null);
  assert.deepEqual(report.candidates, []);
  assert.deepEqual(report.pending.map(({ scenario, missing }) => [scenario, missing]), [
    [POLICY.development, [1, 2]],
  ]);
});

test('live judgments bind to the staged skill, scenario, model, judge, and token data', async (t) => {
  const dir = await scratch(t);
  const [scenario] = await loadScenarios();
  const model = 'agent-model';
  const judge = 'judge-model';
  const baseline = variant('baseline', 'baseline text');
  const label = evidenceLabel(baseline, model, judge);
  const folder = join(dir, label, scenario.name, 'run-1');
  await mkdir(folder, { recursive: true });
  const write = (name, contents) => writeFile(join(folder, name), JSON.stringify(contents));
  const evaluate = () => liveRun(dir, baseline, scenario, model, judge, 1);
  const judgment = {
    eval: scenario.name,
    label,
    judgeModel: judge,
    perCriterion: scenario.rubric.criteria.map(({ id }) => ({
      id, pass: true, evidence: 'fixture detail that stays in the runner',
    })),
  };
  const usage = {
    eval: scenario.name,
    label,
    subtype: 'success',
    total_cost_usd: 0.02,
    usage: { input_tokens: 130, output_tokens: 70, cache_creation_input_tokens: 20 },
    skillRecording: {
      name: 'replica', sha256: baseline.sha256, model, taskSha256: scenario.version.task, toolCalls: 4,
      complete: true,
    },
  };

  assert.equal(await evaluate(), null);
  await Promise.all([write('criteria.json', scenario.rubric), write('judgment.json', judgment),
    write('usage.json', usage), write('verdicts.json', { verdicts: judgment.perCriterion })]);
  const run = await evaluate();
  assert.equal(run.score, 1);
  assert.equal(run.tokens, 220);
  assert.equal(run.toolCalls, 4);
  assert.equal(run.costUsd, 0.02);
  assert.doesNotMatch(JSON.stringify(run), /fixture detail/);

  await write('usage.json', { ...usage, skillRecording: { ...usage.skillRecording, sha256: 'other' } });
  await assert.rejects(evaluate, /provenance/);
  await write('usage.json', usage);
  const [first, ...rest] = judgment.perCriterion;
  await write('verdicts.json', { verdicts: [{ ...first, pass: 'false' }, ...rest] });
  await assert.rejects(evaluate, /one binary verdict for every criterion/);
  await write('verdicts.json', { verdicts: [{ ...first, pass: false }, ...rest] });
  await assert.rejects(evaluate, /Judgment disagrees/);
  await write('criteria.json', { ...scenario.rubric, context: 'changed rubric' });
  await assert.rejects(evaluate, /provenance/);
});

test('held-out outcomes affect recommendations without affecting the learned strategy', async () => {
  const [source, scenarios, replay] = await Promise.all([
    readFile(join(REPO, REPLAY_SKILL_PATH), 'utf8'),
    loadScenarios(REPLAY_SCENARIOS),
    readJson(join(import.meta.dirname, 'replay.json')),
  ]);
  const run = (evaluate) => optimize({
    baseline: variant('baseline', source), scenarios, models: REPLAY_MODELS, judge: '', evaluate,
  });
  const original = await run((...args) => replayRun(replay, ...args));
  const altered = structuredClone(replay);
  const roundCap = (id) => altered.variants[id].scenarios['replica-round-cap']['replay-b'];
  roundCap('g1-compare-explicit').failures[0] = ['no_round_past_the_cap'];
  roundCap('g2-capture-explicit').toolCalls *= 2;
  const adjusted = await run((...args) => replayRun(altered, ...args));

  assert.deepEqual(adjusted.generations, original.generations);
  assert.equal(adjusted.recommendation, null);
  const strongest = adjusted.candidates.find(({ id }) => id === original.recommendation);
  assert.ok(strongest.reasons.some((reason) => reason.includes('toolCalls exceeded 110%')));
});

test('preference fixtures require consent and the pilot scope', () => {
  assert.equal(scopedPreference({ scope: SCOPE, consent: true, priority: 'capture' }), 'capture');
  assert.throws(() => scopedPreference({ scope: 'another-skill', consent: true, priority: 'capture' }), /scope/);
  assert.throws(() => scopedPreference({ scope: SCOPE, consent: false, priority: 'capture' }), /consent/);
  assert.throws(() => scopedPreference({ scope: SCOPE, consent: true, priority: 'capture', notes: 'text' }), /fixture/);
});

test('proposal generation fails closed on a missing edit anchor or an over-budget skill', async () => {
  const before = await readFile(join(REPO, REPLAY_SKILL_PATH), 'utf8');
  assert.throws(() => propose(variant('baseline', 'different content'), 1, 'compare', 'explicit'), /anchor/);
  assert.throws(() => propose(variant('baseline', before + 'x'.repeat(4096)), 1, 'compare', 'explicit'), /budget/);
});
