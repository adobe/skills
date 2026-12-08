#!/usr/bin/env node
import { readFileSync, realpathSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { AnswerScorer } from './answer-scorer.mjs';
import { createArtifactStore } from '../scripts/adapters/artifact-store.mjs';

const USAGE = `Usage: node score-decide.mjs --key <answer-key.json> [--dir <stardust>] [--runs <dir1,dir2,dir3>]
  --key <path>    Path to blind answer key JSON
  --dir <path>    Stardust directory (default: stardust)
  --runs <paths>  Comma-separated stardust/decide directories for pass^3 stability
`;

export async function runScoreCli(argv, io = { stdout: process.stdout, stderr: process.stderr }) {
  if (argv.includes('--help') || argv.includes('-h')) {
    io.stdout.write(USAGE);
    return 0;
  }
  const flags = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (['--key', '--dir', '--runs'].includes(token)) {
      const value = argv[index + 1];
      if (!value || value.startsWith('-')) {
        io.stderr.write(`score-decide: ${token} needs a value\n`);
        return 2;
      }
      flags[token.slice(2)] = value;
      index += 1;
    } else {
      io.stderr.write(`score-decide: unknown option "${token}"\n`);
      return 2;
    }
  }
  if (!flags.key) {
    io.stderr.write(`score-decide: --key <answer-key.json> is required\n${USAGE}`);
    return 2;
  }

  const store = createArtifactStore({
    projectRoot: process.cwd(),
    stardustDirectory: flags.dir || 'stardust',
  });
  const answerKey = JSON.parse(readFileSync(resolve(process.cwd(), flags.key), 'utf8'));
  const decisions = await store.readJson('decisions.json');
  const manifest = (await store.readJson('manifest.json')) || { schemas: [], documents: [] };
  if (!decisions) {
    io.stderr.write('score-decide: missing stardust/decide/decisions.json\n');
    return 2;
  }

  const { schemasByType, documentsByKey } = await store.loadGeneratedArtifacts(manifest);
  const scorer = new AnswerScorer();
  const types = scorer.extractScoreableTypes(schemasByType, documentsByKey);
  const result = scorer.scoreRun({ answerKey, actualRun: { decisions, types } });
  if (flags.runs) {
    const runDirectories = flags.runs.split(',').map((item) => item.trim()).filter(Boolean);
    const decisionRuns = runDirectories.map(
      (directoryPath) => JSON.parse(readFileSync(resolve(directoryPath, 'decisions.json'), 'utf8')),
    );
    result.stability = scorer.computePassAtKStability(decisionRuns);
  }
  io.stdout.write(`${JSON.stringify(result, undefined, 2)}\n`);
  return 0;
}

function isEntrypoint() {
  if (!process.argv[1]) {
    return false;
  }
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return false;
  }
}

if (isEntrypoint()) {
  const code = await runScoreCli(process.argv.slice(2));
  process.exit(code);
}
