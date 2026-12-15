import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';
import {
  liveRun, loadScenarios, readJson, replayRun, REPLAY_MODELS, REPLAY_SCENARIOS, summarize,
} from './evidence.mjs';
import { optimize } from './optimize.mjs';
import {
  POLICY, REPLAY_SKILL_PATH, SCOPE, SKILL_PATH, scopedPreference, variant,
} from './pilot.mjs';

const HELP = `Usage: node plugins/stardust/evals/evolution/evolve.mjs [options]

  --preferences FILE    Consented preference fixture for the replica pilot
  --live-results DIR    Read recorded Stardust eval runner results
  --model MODEL         Exact live session model ID, repeatable (up to two)
  --judge-model MODEL   Live judge model ID, required with --live-results
  --help                Show help

Without live results, the toolkit replays synthetic offline evidence against
frozen copies of the skill and scenarios in fixtures/.
It writes candidate snapshots, patches and reports to a fresh temp directory.
Exit 2 requests missing live evidence. Exit 1 indicates invalid input or evidence.
`;

const REPO = join(import.meta.dirname, '..', '..', '..', '..');
const percent = (value) => `${(value * 100).toFixed(1)}%`;

function makePatch(dir, id, skillPath) {
  const git = spawnSync('git', [
    'diff', '--no-index', '--no-color', '--no-ext-diff', '--no-textconv',
    '--src-prefix=a/', '--dst-prefix=b/', '--', 'baseline/replica.md', `${id}/replica.md`,
  ], { cwd: dir, encoding: 'utf8', timeout: 5000 });
  if (git.status !== 1 || !git.stdout.startsWith('diff --git ')) {
    throw new Error(`Could not generate a patch for ${id}`, { cause: git.error });
  }
  return git.stdout
    .replace(/^diff --git [^\n]*\n/, `diff --git a/${skillPath} b/${skillPath}\n`)
    .replace(/^--- a\/baseline\/replica\.md\n\+\+\+ b\/[^\n]+\n/m, `--- a/${skillPath}\n+++ b/${skillPath}\n`);
}

function markdown(report) {
  const replay = report.mode === 'replay';
  const picked = replay
    ? `With this synthetic evidence the review gate would pick \`${report.recommendation}\`. This is not a recommendation: collect live evidence before proposing a change.`
    : `Recommend \`${report.recommendation}\` for human review.`;
  const recommendation = report.recommendation
    ? picked
    : report.pending.length ? 'The evaluation needs additional recorded runs.' : 'No candidate met the review gate.';
  const lines = [
    '# Stardust replica skill evolution',
    '',
    replay ? `Evidence comes from synthetic offline replay against the fixture copy \`${report.skillPath}\`.` : 'Evidence comes from recorded live evaluations.',
    '',
    `Baseline SHA-256: \`${report.baseline.sha256}\``,
    '',
    recommendation,
    '',
    '## Generations',
    '',
  ];
  for (const { number, diagnoses, parent, explored, selectedParent } of report.generations) {
    lines.push(
      `- Generation ${number} started from \`${parent}\`. ${diagnoses[0].description} (${diagnoses[0].failures} runs). It proposed ${explored.map((id) => `\`${id}\``).join(', ')}.`,
      ...(selectedParent ? [`  Development selected \`${selectedParent}\`.`] : []),
    );
  }
  for (const row of [report.baseline, ...report.candidates]) {
    lines.push('', `## ${row.id}`, '', `Estimated skill tokens: ${row.tokens}`, '');
    if (row.patch) lines.push(`[Patch](${row.patch})`, '');
    if (row.reasons?.length) lines.push(...row.reasons.map((reason) => `- ${reason}`), '');
    lines.push(
      '| Scenario | Model | Runs | Score | Completion | Tokens | Tool calls | Cost (USD) |',
      '| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |',
    );
    for (const group of [...row.development, ...row.heldOut]) {
      lines.push(`| ${group.scenario} | ${group.model} | ${group.runs} | ${percent(group.score)} | ${percent(group.completion)} | ${group.tokens} | ${group.toolCalls} | ${group.costUsd.toFixed(4)} |`);
    }
  }
  if (report.pending.length) {
    lines.push('', '## Missing runs', '', '| Variant | Scenario | Model | Runner label | Run numbers |', '| --- | --- | --- | --- | --- |');
    for (const { variant: id, scenario, model, label, missing } of report.pending) {
      lines.push(`| ${id} | ${scenario} | ${model} | \`${label}\` | ${missing.join(', ')} |`);
    }
  }
  return `${lines.join('\n')}\n`;
}

async function writeReport(state, context) {
  const dir = await mkdtemp(join(tmpdir(), 'stardust-evolution-'));
  const describe = ({ text, development, heldOut, ...metadata }) => ({
    ...metadata,
    snapshot: `${metadata.id}/replica.md`,
    ...(metadata.id === 'baseline' ? {} : { patch: `${metadata.id}/skill.patch` }),
    development: development ? summarize(development) : [],
    heldOut: heldOut ? summarize(heldOut) : [],
  });
  for (const sample of [state.baseline, ...state.candidates]) {
    const folder = join(dir, sample.id);
    await mkdir(folder);
    await writeFile(join(folder, 'replica.md'), sample.text);
    if (sample.id !== 'baseline') {
      await writeFile(join(folder, 'skill.patch'), makePatch(dir, sample.id, context.skillPath));
    }
  }
  const report = {
    ...context,
    ...state,
    baseline: describe(state.baseline),
    candidates: state.candidates.map(describe),
  };
  await writeFile(join(dir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`);
  await writeFile(join(dir, 'report.md'), markdown(report));
  return dir;
}

try {
  const { values: args } = parseArgs({
    options: {
      help: { type: 'boolean' },
      preferences: { type: 'string' },
      'live-results': { type: 'string' },
      model: { type: 'string', multiple: true },
      'judge-model': { type: 'string' },
    },
  });

  if (args.help) {
    console.log(HELP);
  } else {
    const mode = args['live-results'] === undefined ? 'replay' : 'live';
    const models = args.model ?? (mode === 'replay' ? REPLAY_MODELS : []);
    const judge = args['judge-model'] ?? '';
    const modelId = /^[a-zA-Z0-9][a-zA-Z0-9._:/-]{0,119}$/;
    if ((mode === 'live' && (!args['live-results'] || !modelId.test(judge) || models.length < 1
          || models.length > 2 || new Set(models).size !== models.length || models.some((id) => !modelId.test(id))))
        || (mode === 'replay' && (args.model || args['judge-model'] !== undefined))) {
      throw new Error('Live evidence requires --live-results, one or two distinct --model IDs, and --judge-model');
    }

    const skillPath = mode === 'replay' ? REPLAY_SKILL_PATH : SKILL_PATH;
    const [source, scenarios, preference, replay] = await Promise.all([
      readFile(join(REPO, skillPath), 'utf8'),
      loadScenarios(mode === 'replay' ? REPLAY_SCENARIOS : undefined),
      args.preferences ? readJson(args.preferences).then(scopedPreference) : undefined,
      mode === 'replay' ? readJson(join(import.meta.dirname, 'replay.json')) : undefined,
    ]);
    const evaluate = mode === 'replay'
      ? (sample, scenario, model, repeat) => replayRun(replay, sample, scenario, model, repeat)
      : (sample, scenario, model, repeat) => liveRun(args['live-results'], sample, scenario, model, judge, repeat);
    const state = await optimize({
      baseline: variant('baseline', source), scenarios, models, judge, evaluate, preference,
    });
    const output = await writeReport(state, {
      policy: POLICY, mode, scope: SCOPE, skillPath, models,
      scenarioVersions: Object.fromEntries(scenarios.map(({ name, version }) => [name, version])),
      ...(judge ? { judge } : {}),
      ...(preference ? { preference } : {}),
    });
    console.log(output);
    if (state.pending.length) process.exitCode = 2;
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
