import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { pythonTestDirs } from './python-tests.mjs';
import { run, tree } from './lib/testing.mjs';

const PASS = 'import unittest\n\nclass T(unittest.TestCase):\n    def test_ok(self):\n        self.assertTrue(True)\n';
const FAIL = 'import unittest\n\nclass T(unittest.TestCase):\n    def test_bad(self):\n        self.assertTrue(False)\n';

test('finds the directories with test_*.py or *_test.py, and leaves out imports, fixtures and node_modules', (t) => {
  const root = tree(t, {
    'plugins/a/skills/x/scripts/test_x.py': PASS,
    'plugins/a/skills/x/scripts/x.py': '',
    'plugins/b/tests/b_test.py': PASS,
    'plugins/b/tests/test_b.py': PASS,
    'plugins/c/evals/e/fixtures/project/test_app.py': FAIL,
    'plugins/c/node_modules/pkg/test_pkg.py': FAIL,
    'plugins/c/scripts/helper.py': '',
    'plugins/commerce/app-review/tests/test_review.py': FAIL,
    'plugins/creative-cloud/adobe-for-creativity/scripts/test_cc.py': FAIL,
    'plugins/creative-cloud/run-workflow/skills/run-workflow/test_rw.py': FAIL,
    'plugins/creative-cloud/run-workflow/tests/test_ours.py': PASS,
  });
  assert.deepEqual(pythonTestDirs(root), [
    { dir: 'plugins/a/skills/x/scripts', runs: [[]] },
    { dir: 'plugins/b/tests', runs: [[], ['-p', '*_test.py']] },
    { dir: 'plugins/creative-cloud/run-workflow/tests', runs: [[]] },
  ]);
});

test('runs every directory, fails when one fails, names it and leaves no .pyc behind', (t) => {
  const root = tree(t, {
    'plugins/good/tests/test_good.py': PASS,
    'plugins/bad/tests/bad_test.py': FAIL,
  });
  const { status, stdout } = run(t, 'python-tests.mjs', [], { cwd: root });
  assert.equal(status, 1);
  assert.match(stdout, /::error::Python tests failed in plugins\/bad\/tests/);
  assert.doesNotMatch(stdout, /failed in plugins\/good/);
  assert.match(stdout, /2 directories with Python tests, 1 failed: plugins\/bad\/tests/);
  assert.equal(existsSync(join(root, 'plugins/good/tests/__pycache__')), false);
});

test('passes when every run passes, and when there is nothing to run', (t) => {
  const root = tree(t, { 'plugins/good/tests/test_good.py': PASS });
  assert.equal(run(t, 'python-tests.mjs', [], { cwd: root }).status, 0);
  const empty = tree(t, { 'plugins/none/scripts/x.py': '' });
  assert.match(run(t, 'python-tests.mjs', [], { cwd: empty }).stdout, /0 directories with Python tests, 0 failed/);
});

test('fails closed when python3 can not be started', (t) => {
  const root = tree(t, { 'plugins/good/tests/test_good.py': PASS });
  const { status, stdout } = run(t, 'python-tests.mjs', [], { cwd: root, env: { PATH: '/nonexistent' } });
  assert.equal(status, 1);
  assert.match(stdout, /python3 could not be started/);
});
