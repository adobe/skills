import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evalPluginDirs, evalTargetDirs, releaseDirs, skillDirs, tesslPluginDirs, touched } from './lib/changed.mjs';
import { mayRelease } from './lib/release.mjs';
import { commit, git, run, tree, write } from './lib/testing.mjs';

const TREE = {
  'plugins/a/.tessl-plugin/plugin.json': '{}',
  'plugins/a/evals/scenario/task.md': 'task',
  'plugins/c/.tessl-plugin/plugin.json': '{}',
  'plugins/c/skills/three/SKILL.md': 'three',
  'plugins/a/skills/one/SKILL.md': 'one',
  'plugins/a/skills/one/references/r.md': 'r',
  'plugins/a/skills/one/inner/SKILL.md': 'inner',
  'plugins/a/skills/one-more/SKILL.md': 'one-more',
  'plugins/b/skills/two/SKILL.md': 'two',
  'plugins/b/README.md': 'readme',
  'plugins/b/node_modules/dep/skills/x/SKILL.md': 'x',
  'plugins/web/cli/src/index.mjs': 'cli',
  'README.md': 'root',
};

test('skill and plugin directories come from the tree, without node_modules', (t) => {
  const root = tree(t, TREE);
  assert.deepEqual(skillDirs(root), ['plugins/a/skills/one', 'plugins/a/skills/one-more', 'plugins/a/skills/one/inner', 'plugins/b/skills/two', 'plugins/c/skills/three']);
  assert.deepEqual(tesslPluginDirs(root), ['plugins/a', 'plugins/c']);
});

test('a file belongs to the outermost skill it lies in, and a similar name is another skill', (t) => {
  const dirs = skillDirs(tree(t, TREE));
  assert.deepEqual(touched(['plugins/a/skills/one/inner/SKILL.md'], dirs), ['plugins/a/skills/one']);
  assert.deepEqual(touched(['plugins/a/skills/one-more/SKILL.md'], dirs), ['plugins/a/skills/one-more']);
  assert.deepEqual(touched(['plugins/b/README.md', 'README.md'], dirs), []);
});

test('touched directories are listed once, in the order they are first touched', (t) => {
  const dirs = skillDirs(tree(t, TREE));
  assert.deepEqual(
    touched(['plugins/b/skills/two/SKILL.md', 'plugins/a/skills/one/SKILL.md', 'plugins/a/skills/one/references/r.md'], dirs),
    ['plugins/b/skills/two', 'plugins/a/skills/one'],
  );
});

test('a change to the web CLI is released with the touched skills', (t) => {
  const dirs = skillDirs(tree(t, TREE));
  assert.deepEqual(releaseDirs(['plugins/web/cli/src/index.mjs', 'plugins/b/skills/two/SKILL.md'], dirs), ['plugins/b/skills/two', 'plugins/web/cli']);
  assert.deepEqual(releaseDirs(['plugins/web/README.md'], dirs), []);
});

test('a change outside every Tessl plugin evaluates all of them; one inside evaluates that one', () => {
  const plugins = ['plugins/a', 'plugins/c'];
  assert.deepEqual(evalPluginDirs(['plugins/c/skills/s/SKILL.md'], plugins), ['plugins/c']);
  assert.deepEqual(evalPluginDirs(['plugins/b/README.md'], plugins), ['plugins/a', 'plugins/c']);
  assert.deepEqual(evalPluginDirs(['README.md', '.github/workflows/x.yml'], plugins), []);
});

test('a change to the eval tooling evaluates every plugin', () => {
  const plugins = ['plugins/a', 'plugins/c'];
  assert.deepEqual(evalPluginDirs(['scripts/tessl-eval.mjs'], plugins), plugins);
  assert.deepEqual(evalPluginDirs(['.github/workflows/tessl-eval.yml'], plugins), plugins);
});

// A new plugin has a root plugin.json and no Tessl manifest yet: CI builds that after the merge.
const NEW_PLUGIN = {
  'plugins/new/plugin.json': JSON.stringify({ $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', name: 'new' }),
  'plugins/new/evals/scenario/task.md': 'task',
  'plugins/new/skills/four/SKILL.md': 'four',
};

test('a plugin with a root plugin.json is an eval target before it has a Tessl manifest', (t) => {
  const root = tree(t, { ...TREE, ...NEW_PLUGIN });
  assert.deepEqual(evalTargetDirs(root), ['plugins/a', 'plugins/c', 'plugins/new']);
});

test('a new plugin is evaluated on its own, not as a change that belongs to no plugin', (t) => {
  const root = tree(t, TREE);
  const before = commit(root);
  write(root, NEW_PLUGIN);
  const after = commit(root);
  assert.equal(run(t, 'changed.mjs', ['tessl-plugins', `${before}...${after}`], { cwd: root }).stdout, 'plugins/new\n');
});

test('the command prints what changed between two commits', (t) => {
  const root = tree(t, TREE);
  const before = commit(root);
  write(root, { 'plugins/b/skills/two/SKILL.md': 'two, changed', 'plugins/web/cli/src/index.mjs': 'cli, changed' });
  const after = commit(root);
  assert.equal(run(t, 'changed.mjs', ['skills', before, after], { cwd: root }).stdout, 'plugins/b/skills/two\n');
  assert.equal(run(t, 'changed.mjs', ['release', `${before}..${after}`], { cwd: root }).stdout, 'plugins/b/skills/two\nplugins/web/cli\n');
  assert.equal(run(t, 'changed.mjs', ['tessl-plugins', `${before}...${after}`], { cwd: root }).stdout, 'plugins/a\n');
});

test('a plugin without scenarios in evals/ is not evaluated', (t) => {
  const root = tree(t, TREE);
  const before = commit(root);
  write(root, { 'plugins/c/skills/three/SKILL.md': 'three, changed' });
  const mid = commit(root);
  assert.equal(run(t, 'changed.mjs', ['tessl-plugins', before, mid], { cwd: root }).stdout, '');
  write(root, { 'plugins/a/skills/one/SKILL.md': 'one, changed' });
  const after = commit(root);
  assert.equal(run(t, 'changed.mjs', ['tessl-plugins', before, after], { cwd: root }).stdout, 'plugins/a\n');
});

test('a directory name with shell syntax is printed, not run', (t) => {
  const root = tree(t, TREE);
  const before = commit(root);
  write(root, { 'plugins/b/skills/$(touch pwned)/SKILL.md': 'x' });
  const after = commit(root);
  const result = run(t, 'changed.mjs', ['skills', before, after], { cwd: root });
  assert.equal(result.stdout, 'plugins/b/skills/$(touch pwned)\n');
});

test('a range git cannot resolve uses the fallback, or fails without one', (t) => {
  const root = tree(t, TREE);
  commit(root);
  const zeros = '0'.repeat(40);
  const withFallback = run(t, 'changed.mjs', ['release', `${zeros}..HEAD`, '--fallback', 'HEAD'], { cwd: root });
  assert.equal(withFallback.status, 0);
  assert.equal(withFallback.stdout, '');
  assert.equal(run(t, 'changed.mjs', ['release', `${zeros}..HEAD`], { cwd: root }).status, 2);
});

// A run that failed, was behind, or was cancelled while it waited for another one leaves its
// push unreleased. --unreleased lists what has a commit since its last release tag that may
// release it, so that the next run releases it.
const RELEASED = {
  ...TREE,
  'plugins/p/plugin.json': JSON.stringify({ $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', name: 'p' }),
  'plugins/p/skills/four/SKILL.md': 'four',
  'plugins/web/cli/release.config.cjs': 'module.exports = { tagFormat: "web-cli-v${version}" };',
};

test('--unreleased adds what has a releasable commit since its last tag, after what the range touched', (t) => {
  const root = tree(t, RELEASED);
  commit(root, 'feat: start');
  for (const tag of ['one-v1.0.0', 'two-v1.0.0', 'four-v1.0.0', 'plugin/p/v1.0.0', 'web-cli-v1.0.0']) git(root, 'tag', tag);
  write(root, { 'plugins/a/skills/one/inner/SKILL.md': 'inner, fixed' });
  commit(root, 'fix(one): a push whose release run was cancelled');
  write(root, { 'plugins/p/skills/four/SKILL.md': 'four, fixed' });
  commit(root, 'docs(four): another');
  write(root, { 'plugins/b/skills/two/SKILL.md': 'two, bumped', 'plugins/web/cli/src/index.mjs': 'cli, bumped' });
  commit(root, 'chore(deps): nothing to release');
  write(root, { 'plugins/c/skills/three/SKILL.md': 'three, changed' });
  commit(root, 'feat(three): the push of this run');
  const release = run(t, 'changed.mjs', ['release', 'HEAD~1..HEAD', '--fallback', 'HEAD', '--unreleased'], { cwd: root });
  // three has no tag: it is there because the range touched it; two and the CLI only had a chore
  assert.equal(release.stdout, 'plugins/c/skills/three\nplugins/a/skills/one\nplugins/p/skills/four\n');
  assert.equal(run(t, 'changed.mjs', ['release', 'HEAD~1..HEAD'], { cwd: root }).stdout, 'plugins/c/skills/three\n');
  assert.equal(run(t, 'changed.mjs', ['plugins', 'HEAD~1..HEAD', '--unreleased'], { cwd: root }).stdout, 'plugins/p\n');
});

test('--unreleased counts from the highest tag on HEAD, and a breaking chore counts', (t) => {
  const root = tree(t, RELEASED);
  commit(root, 'feat: start');
  write(root, { 'plugins/web/cli/src/index.mjs': 'cli, fixed' });
  commit(root, 'fix(web): released as 1.10.0');
  git(root, 'tag', 'web-cli-v1.9.0', 'HEAD~1');
  git(root, 'tag', 'web-cli-v1.10.0');
  assert.equal(run(t, 'changed.mjs', ['release', 'HEAD..HEAD', '--unreleased'], { cwd: root }).stdout, '');
  write(root, { 'plugins/web/cli/src/index.mjs': 'cli, breaking' });
  commit(root, 'chore(web): drop the old flag\n\nBREAKING CHANGE: the flag is gone');
  assert.equal(run(t, 'changed.mjs', ['release', 'HEAD..HEAD', '--unreleased'], { cwd: root }).stdout, 'plugins/web/cli\n');
});

test('only a chore, ci, test or build commit without a breaking change may not release', () => {
  for (const message of ['chore(deps): x', 'ci: x', 'test(a): x', 'build: x', 'chore(release): one-v1.0.1 [skip ci]']) assert.equal(mayRelease(message), false, message);
  for (const message of ['fix: x', 'feat(a): x', 'docs: x', 'chore!: x', 'chore: x\n\nBREAKING CHANGE: y', 'Revert "feat: x"', 'update x']) assert.equal(mayRelease(message), true, message);
});

test('--unreleased is for what a release looks at', (t) => {
  const root = tree(t, TREE);
  commit(root);
  assert.equal(run(t, 'changed.mjs', ['skills', 'HEAD..HEAD', '--unreleased'], { cwd: root }).status, 2);
});
