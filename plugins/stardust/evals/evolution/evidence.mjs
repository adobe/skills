import { readFile } from 'node:fs/promises';
import { basename, join } from 'node:path';
import { isDeepStrictEqual } from 'node:util';
import { computeScore, normalizeCriteria } from '../runner/lib/score.mjs';
import { POLICY, SKILL, sha256 } from './pilot.mjs';

export const REPLAY_MODELS = ['replay-a', 'replay-b'];
const RESOURCES = ['tokens', 'toolCalls', 'costUsd'];

export async function readJson(path) {
  const content = await readFile(path, 'utf8');
  try {
    return JSON.parse(content);
  } catch {
    throw new Error(`Invalid JSON in ${basename(path)}`);
  }
}

export const REPLAY_SCENARIOS = join(import.meta.dirname, 'fixtures');

export async function loadScenarios(root = join(import.meta.dirname, '..')) {
  const names = [POLICY.development, ...Object.keys(POLICY.regressions)];
  return Promise.all(names.map(async (name) => {
    const dir = join(root, name);
    const [raw, task] = await Promise.all([
      readJson(join(dir, 'criteria.json')),
      readFile(join(dir, 'task.md')),
    ]);
    const rubric = normalizeCriteria(raw);
    return { name, rubric, version: { task: sha256(task), rubric: sha256(JSON.stringify(rubric)) } };
  }));
}

export function evidenceLabel(variant, model, judge) {
  return `evolution-${variant.id}-${variant.sha256.slice(0, 12)}-${sha256(`${model}\n${judge}`).slice(0, 12)}`;
}

export function validateRun(scenario, verdicts, resources) {
  if (!Array.isArray(verdicts) || verdicts.length !== scenario.rubric.criteria.length
      || verdicts.some((verdict) => typeof verdict?.id !== 'string' || typeof verdict.pass !== 'boolean')
      || new Set(verdicts.map(({ id }) => id)).size !== verdicts.length) {
    throw new Error('Evidence must contain one binary verdict for every criterion');
  }

  const score = computeScore(scenario.rubric, verdicts);
  if (score.missing.length || score.extraneous.length) {
    throw new Error('Evidence criteria differ from the scenario rubric');
  }

  if (RESOURCES.some((key) => !Number.isFinite(resources[key]) || resources[key] < 0)
      || !Number.isSafeInteger(resources.tokens) || !Number.isSafeInteger(resources.toolCalls)) {
    throw new Error('Evidence is missing valid token, tool-call, or cost measurements');
  }
  return {
    score: score.score / score.total,
    completed: score.score === score.total,
    criteria: Object.fromEntries(score.perCriterion.map(({ id, pass }) => [id, pass])),
    ...resources,
  };
}

export function replayRun(replay, variant, scenario, model, repeat) {
  if (!isDeepStrictEqual(replay.scenarios[scenario.name], scenario.version)) {
    throw new Error(`Replay does not cover the ${scenario.name} scenario fixture`);
  }
  const entry = replay.variants[variant.id];
  if (entry?.sha256 !== variant.sha256) {
    throw new Error(`Replay does not cover ${variant.id} at ${variant.sha256.slice(0, 12)}. Restore the replay fixtures or collect live evidence.`);
  }
  const { failures: trials, tokens, toolCalls, costUsd } = entry.scenarios[scenario.name][model];
  const failures = trials[repeat - 1];
  if (trials.length !== POLICY.repeats || !Array.isArray(failures)
      || new Set(failures).size !== failures.length
      || failures.some((id) => !scenario.rubric.criteria.some((criterion) => criterion.id === id))) {
    throw new Error(`Invalid replay outcomes for ${scenario.name} / ${model}`);
  }
  const verdicts = scenario.rubric.criteria.map(({ id }) => ({ id, pass: !failures.includes(id) }));
  return validateRun(scenario, verdicts, { tokens, toolCalls, costUsd });
}

export async function liveRun(results, variant, scenario, model, judge, repeat) {
  const label = evidenceLabel(variant, model, judge);
  const path = join(results, label, scenario.name, `run-${repeat}`);
  let snapshot;
  let usage;
  let judgment;
  let verdicts;
  try {
    [snapshot, usage, judgment, verdicts] = await Promise.all(
      ['criteria.json', 'usage.json', 'judgment.json', 'verdicts.json']
        .map((name) => readJson(join(path, name))),
    );
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }

  const recording = usage.skillRecording;
  if (!isDeepStrictEqual(normalizeCriteria(snapshot), scenario.rubric)
      || usage.eval !== scenario.name || judgment.eval !== scenario.name
      || usage.label !== label || judgment.label !== label
      || usage.subtype !== 'success' || recording?.name !== SKILL
      || recording.sha256 !== variant.sha256 || recording.model !== model
      || recording.taskSha256 !== scenario.version.task || recording.complete !== true
      || judgment.judgeModel !== judge) {
    throw new Error(`Evidence provenance does not match ${label}/${scenario.name}/run-${repeat}`);
  }

  const tokenCounts = [usage.usage?.input_tokens, usage.usage?.cache_creation_input_tokens ?? 0,
    usage.usage?.output_tokens];
  if (tokenCounts.some((count) => !Number.isSafeInteger(count) || count < 0)) {
    throw new Error(`Invalid token counts in ${label}/${scenario.name}/run-${repeat}`);
  }
  // The runner coerces verdicts to booleans when it scores. Require binary
  // verdicts in the original result so strings cannot become passing scores.
  const scored = validateRun(scenario, verdicts.verdicts, {
    tokens: tokenCounts.reduce((sum, count) => sum + count, 0),
    toolCalls: recording.toolCalls,
    costUsd: usage.total_cost_usd,
  });
  const judgedCriteria = Object.fromEntries(judgment.perCriterion.map(({ id, pass }) => [id, pass]));
  if (!isDeepStrictEqual(judgedCriteria, scored.criteria)) {
    throw new Error(`Judgment disagrees with the verdicts in ${label}/${scenario.name}/run-${repeat}`);
  }
  return scored;
}

const average = (rows, key) => rows.reduce((sum, run) => sum + run[key], 0) / rows.length;
export const quality = (groups) => average(groups.flatMap(({ runs }) => runs), 'score');
const passes = (runs, id) => runs.filter(({ criteria }) => criteria[id]).length;

export function summarize(groups) {
  return groups.map(({ scenario, model, runs }) => ({
    scenario,
    model,
    runs: runs.length,
    score: average(runs, 'score'),
    completion: average(runs, 'completed'),
    criteria: Object.fromEntries(Object.keys(runs[0].criteria).map((id) => [id, passes(runs, id)])),
    ...Object.fromEntries(RESOURCES.map((key) => [key, average(runs, key)])),
  }));
}

export function regressionReasons(baseline, candidate) {
  const reasons = [];
  if (quality(candidate.development) <= quality(baseline.development)) {
    reasons.push('Development score did not improve over baseline.');
  }

  for (const arm of ['development', 'heldOut']) {
    for (const [index, { scenario, model, runs }] of candidate[arm].entries()) {
      const before = baseline[arm][index].runs;
      const key = `${scenario} / ${model}`;
      if (arm === 'development' && average(runs, 'score') < average(before, 'score')) {
        reasons.push(`${key}: model score regressed.`);
      }
      if (average(runs, 'completed') < average(before, 'completed')) {
        reasons.push(`${key}: completion rate regressed.`);
      }
      if (arm === 'heldOut') {
        for (const id of Object.keys(runs[0].criteria)) {
          if (passes(runs, id) < passes(before, id)) reasons.push(`${key}: ${id} regressed.`);
        }
        for (const id of POLICY.regressions[scenario]) {
          if (passes(runs, id) !== runs.length) reasons.push(`${key}: ${id} must pass on every run.`);
        }
      }
      for (const resource of RESOURCES) {
        if (average(runs, resource) > average(before, resource) * POLICY.resourceRatio + 1e-9) {
          reasons.push(`${key}: ${resource} exceeded 110% of baseline.`);
        }
      }
    }
  }
  return reasons;
}
