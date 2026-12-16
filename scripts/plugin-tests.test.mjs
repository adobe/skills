import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { jsTestGroups } from './plugin-tests.mjs';
import { fakeBin, run, tree } from './lib/testing.mjs';

const PASS = "import { test } from 'node:test';\ntest('ok', () => {});\n";
const FAIL = "import { test } from 'node:test';\nimport assert from 'node:assert';\ntest('bad', () => assert.fail('no'));\n";
const pkg = (scripts, extra = {}) => JSON.stringify({ name: 'p', scripts, ...extra });

test('groups the tests by folder and by package, and leaves out imports, fixtures, node_modules, dot folders and EXCLUDED', (t) => {
  const root = tree(t, {
    'plugins/a/skills/x/scripts/x.test.mjs': PASS,
    'plugins/a/skills/x/scripts/y.test.js': PASS,
    'plugins/a/skills/x/scripts/x.mjs': '',
    'plugins/a/skills/x/scripts/test/z.test.mjs': PASS,
    'plugins/b/package.json': pkg({ test: 'node --test' }, { devDependencies: { yaml: '1' } }),
    'plugins/b/package-lock.json': '{}',
    'plugins/b/lib/b.test.mjs': PASS,
    'plugins/b/inner/package.json': pkg({ test: 'node --test' }),
    'plugins/b/inner/i.test.js': PASS,
    'plugins/c/package.json': pkg({ test: 'node --test' }, { dependencies: { yaml: '1' } }),
    'plugins/c/c.test.mjs': PASS,
    'plugins/d/package.json': pkg({ lint: 'eslint .' }),
    'plugins/d/d.test.mjs': PASS,
    'plugins/e/package.json': pkg({ test: 'node --test' }),
    'plugins/e/README.md': 'no tests here',
    'plugins/f/evals/e/fixtures/project/app.test.js': FAIL,
    'plugins/f/node_modules/pkg/pkg.test.js': FAIL,
    'plugins/f/.cache/hidden.test.mjs': FAIL,
    'plugins/commerce/app-review/tests/review.test.mjs': FAIL,
    'plugins/creative-cloud/run-workflow/skills/run-workflow/rw.test.mjs': FAIL,
    'plugins/creative-cloud/run-workflow/tests/ours.test.mjs': PASS,
    'plugins/web/cli/src/cli.test.mjs': FAIL,
    'plugins/stardust/skills/qa/scripts/test/dropdown-unreachable.test.mjs': FAIL,
    'plugins/stardust/skills/qa/scripts/test/favicon.test.mjs': PASS,
  });
  assert.deepEqual(jsTestGroups(root), [
    { dir: 'plugins/a/skills/x/scripts', files: ['plugins/a/skills/x/scripts/x.test.mjs', 'plugins/a/skills/x/scripts/y.test.js'] },
    { dir: 'plugins/a/skills/x/scripts/test', files: ['plugins/a/skills/x/scripts/test/z.test.mjs'] },
    { dir: 'plugins/b', npm: true, install: 'ci' },
    { dir: 'plugins/b/inner', npm: true, install: null },
    { dir: 'plugins/c', npm: true, install: 'install' },
    { dir: 'plugins/creative-cloud/run-workflow/tests', files: ['plugins/creative-cloud/run-workflow/tests/ours.test.mjs'] },
    { dir: 'plugins/d', files: ['plugins/d/d.test.mjs'] },
    { dir: 'plugins/stardust/skills/qa/scripts/test', files: ['plugins/stardust/skills/qa/scripts/test/favicon.test.mjs'] },
  ]);
});

test('runs every folder, fails when one fails, and names it', (t) => {
  const root = tree(t, {
    'plugins/good/scripts/good.test.mjs': PASS,
    'plugins/bad/scripts/bad.test.mjs': FAIL,
  });
  const { status, stdout } = run(t, 'plugin-tests.mjs', [], { cwd: root });
  assert.equal(status, 1);
  assert.match(stdout, /::group::plugins\/bad\/scripts: node --test, 1 file/);
  assert.match(stdout, /::error::JS tests failed in plugins\/bad\/scripts \(node --test: exit 1\)/);
  assert.doesNotMatch(stdout, /failed in plugins\/good/);
  assert.match(stdout, /2 folders with JS tests, 1 failed: plugins\/bad\/scripts/);
});

test('a package installs only when it has dependencies, without a lockfile writes none, and runs npm test in its folder', (t) => {
  const root = tree(t, {
    'plugins/locked/package.json': pkg({ test: 'x' }, { devDependencies: { yaml: '1' } }),
    'plugins/locked/package-lock.json': '{}',
    'plugins/locked/a.test.mjs': PASS,
    'plugins/loose/package.json': pkg({ test: 'x' }, { dependencies: { yaml: '1' } }),
    'plugins/loose/a.test.mjs': PASS,
    'plugins/bare/package.json': pkg({ test: 'x' }),
    'plugins/bare/a.test.mjs': PASS,
    'plugins/broken/package.json': pkg({ test: 'x' }),
    'plugins/broken/a.test.mjs': PASS,
    'plugins/broken/fail': '',
  });
  const log = join(root, 'npm.log');
  const PATH = fakeBin(t, { npm: `echo "\${PWD##*/} $*" >> "${log}"\n[ "$1" = test ] && [ -f fail ] && exit 1\nexit 0` });
  const { status, stdout } = run(t, 'plugin-tests.mjs', [], { cwd: root, env: { PATH } });
  assert.equal(status, 1);
  assert.deepEqual(readFileSync(log, 'utf8').trim().split('\n'), [
    'bare test',
    'broken test',
    'locked ci --no-audit --no-fund',
    'locked test',
    'loose install --no-audit --no-fund --no-package-lock',
    'loose test',
  ]);
  assert.match(stdout, /::error::JS tests failed in plugins\/broken \(npm test: exit 1\)/);
  assert.match(stdout, /4 folders with JS tests, 1 failed: plugins\/broken$/m);
});

test('passes when every folder passes, and when there is nothing to run', (t) => {
  const root = tree(t, { 'plugins/good/scripts/good.test.mjs': PASS });
  assert.equal(run(t, 'plugin-tests.mjs', [], { cwd: root }).status, 0);
  const empty = tree(t, { 'plugins/none/scripts/x.mjs': '' });
  const { status, stdout } = run(t, 'plugin-tests.mjs', [], { cwd: empty });
  assert.equal(status, 0);
  assert.match(stdout, /0 folders with JS tests, 0 failed/);
});

test('fails closed when npm can not be started', (t) => {
  const root = tree(t, { 'plugins/p/package.json': pkg({ test: 'x' }), 'plugins/p/a.test.mjs': PASS });
  const { status, stdout } = run(t, 'plugin-tests.mjs', [], { cwd: root, env: { PATH: '/nonexistent' } });
  assert.equal(status, 1);
  assert.match(stdout, /::error::JS tests failed in plugins\/p \(npm test could not be started/);
});
