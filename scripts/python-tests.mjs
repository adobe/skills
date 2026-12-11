// Runs the Python unit tests that plugins keep next to their scripts. Every directory under
// plugins/ that holds a test_*.py or a *_test.py is one run of
// `python3 -m unittest discover -s <dir> -t <dir>`, with the standard library only and no
// .pyc files left in the tree. What is brought in from another repository
// (lib/imported.mjs) is left out, and so are the projects that evals keep in fixtures/.
//
// Run from the repository root: node scripts/python-tests.mjs. It exits 1 when a run fails
// or python3 can't be started, and names the directories that failed.
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isImported } from './lib/imported.mjs';
import { isMain } from './lib/is-main.mjs';

const SKIP = new Set(['node_modules', '__pycache__', 'fixtures']);
const PATTERNS = [
  { file: /^test_.*\.py$/, args: [] }, // the default pattern of unittest, test*.py
  { file: /^.+_test\.py$/, args: ['-p', '*_test.py'] },
];

// The directories, relative to root, that hold Python tests, each with the arguments of
// its runs: one per naming pattern it uses.
export function pythonTestDirs(root, dir = 'plugins', found = []) {
  if (isImported(dir)) return found;
  const entries = readdirSync(join(root, dir), { withFileTypes: true });
  const names = entries.filter((entry) => entry.isFile()).map((entry) => entry.name);
  const runs = PATTERNS.filter(({ file }) => names.some((name) => file.test(name))).map(({ args }) => args);
  if (runs.length) found.push({ dir, runs });
  for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIP.has(entry.name)) pythonTestDirs(root, `${dir}/${entry.name}`, found);
  }
  return found;
}

export function runPythonTests(root, python = 'python3') {
  const failed = [];
  const dirs = pythonTestDirs(root);
  for (const { dir, runs } of dirs) {
    for (const extra of runs) {
      const args = ['-m', 'unittest', 'discover', '-s', dir, '-t', dir, ...extra];
      console.log(`::group::${dir}: ${python} ${args.join(' ')}`);
      const result = spawnSync(python, args, { cwd: root, stdio: 'inherit', env: { ...process.env, PYTHONDONTWRITEBYTECODE: '1' } });
      console.log('::endgroup::');
      if (result.status !== 0) {
        // unittest exits 5 from Python 3.12 on when a test file holds no unittest.TestCase,
        // as pytest-style test functions don't
        const why = result.error
          ? `${python} could not be started: ${result.error.message}`
          : result.status === 5
            ? 'no tests ran: write the tests as unittest.TestCase classes, not pytest functions'
            : `exit ${result.status ?? result.signal}`;
        console.log(`::error::Python tests failed in ${dir} (${why})`);
        if (!failed.includes(dir)) failed.push(dir);
      }
    }
  }
  console.log(`${dirs.length} ${dirs.length === 1 ? 'directory' : 'directories'} with Python tests, ${failed.length} failed${failed.length ? `: ${failed.join(', ')}` : ''}`);
  return failed;
}

if (isMain(import.meta.url)) process.exit(runPythonTests(process.cwd()).length ? 1 : 0);
