import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync, rmSync, symlinkSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { destructiveChanges } from '../skills/create-core-component/scripts/lib/git-churn.mjs';

const SCRIPTS = join(dirname(fileURLToPath(import.meta.url)), '../skills/create-core-component/scripts');
const SIB = 'numberinput';
const UI = `ui.af.apps/src/main/content/jcr_root/apps/core/fd/components/form/${SIB}/v1/${SIB}`;
const RUNTIME = 'ui.af.apps/src/main/content/jcr_root/apps/core/fd/af-clientlibs/core-forms-components-runtime-all/.content.xml';
const FC = 'ui.tests/test-module/libs/commons/formsConstants.js';
const INDEX = 'examples/ui.content/src/main/content/jcr_root/content/core-components-examples/library/adaptive-form/.content.xml';

const base = {
  'bundles/af-core/.keep': '',
  'a.java': 'public static final String A = 1;\npublic static final String LONG = foo(a, b);\n',
  [`${UI}/.content.xml`]: 'x',
  [`${UI}/_cq_template.xml`]: '<jcr:root jcr:title="Numberinput" fieldType="number-input"/>',
  [`${UI}/clientlibs/.content.xml`]: '<c/>',
  [`${UI}/clientlibs/editor/.content.xml`]: 'categories="[core.forms.components.numberinput.v1.editor]"',
  [`${UI}/clientlibs/editor/js.txt`]: '#base=js\neditDialog.js\n',
  [`${UI}/clientlibs/site/.content.xml`]: 'categories="[core.forms.components.numberinput.v1.runtime]"',
  'ui.af.apps/pom.xml': '<replace file="target/jcr_root/libs/core/fd/components/form/numberinput/v1/numberinput/.content.xml" token=".core-adaptiveform" value="x" />\n</project>',
  [RUNTIME]: 'embed="[core.forms.components.runtime.base,core.forms.components.numberinput.v1.runtime]"',
  [FC]: '"formnumberinput": "/apps/forms-components-examples/components/form/numberinput",\n',
  [INDEX]: '<numberinput/>\n',
};

function repo() {
  const root = mkdtempSync(join(tmpdir(), 'scaf-'));
  Object.entries(base).forEach(([f, c]) => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), c); });
  const git = (...a) => spawnSync('git', ['-C', root, '-c', 'user.email=t@t', '-c', 'user.name=t', ...a], { encoding: 'utf8' });
  git('init', '-q'); git('add', '-A'); git('commit', '-q', '-m', 'base');
  return { root, git };
}
const cli = (script, ...args) => spawnSync('node', [join(SCRIPTS, script), ...args], { encoding: 'utf8' });

test('churn: pure additions and appending to a single-line list are not churn', () => {
  const { root } = repo();
  try {
    writeFileSync(join(root, 'a.java'), `${readFileSync(join(root, 'a.java'), 'utf8')}public static final String B = 2;\n`);
    writeFileSync(join(root, RUNTIME), 'embed="[core.forms.components.runtime.base,core.forms.components.numberinput.v1.runtime,core.forms.components.rating.v1.runtime]"');
    assert.equal(destructiveChanges(root).size, 0);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('churn: a rewrapped or reformatted line is churn', () => {
  const { root } = repo();
  try {
    writeFileSync(join(root, 'a.java'), 'public static final String A = 1;\npublic static final String LONG =\n    foo(a, b);\n');
    assert.equal(destructiveChanges(root).get('a.java'), 1);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('scaffold: dry run writes nothing, --write adds boilerplate and one registry line each, twice is a no-op', () => {
  const { root, git } = repo();
  try {
    const dry = cli('scaffold-component.mjs', 'rating', '--root', root, '--sibling', SIB, '--title', 'Rating');
    assert.equal(dry.status, 0, dry.stderr);
    assert.match(dry.stdout, /DRY RUN/);
    assert.equal(git('status', '--porcelain').stdout, '');

    assert.equal(cli('scaffold-component.mjs', 'rating', '--root', root, '--sibling', SIB, '--title', 'Rating', '--write').status, 0);
    const tpl = readFileSync(join(root, UI.replaceAll(SIB, 'rating'), '_cq_template.xml'), 'utf8');
    assert.match(tpl, /jcr:title="Rating"/);
    assert.match(tpl, /fieldType="TODO-set-field-type"/);
    assert.match(readFileSync(join(root, UI.replaceAll(SIB, 'rating'), 'clientlibs/editor/.content.xml'), 'utf8'), /core\.forms\.components\.rating\.v1\.editor/);
    assert.match(readFileSync(join(root, FC), 'utf8'), /"formrating": "\/apps\/forms-components-examples\/components\/form\/rating"/);
    assert.match(readFileSync(join(root, INDEX), 'utf8'), /<rating\/>/);
    assert.match(readFileSync(join(root, RUNTIME), 'utf8'), /numberinput\.v1\.runtime,core\.forms\.components\.rating\.v1\.runtime/);

    const before = git('diff').stdout;
    cli('scaffold-component.mjs', 'rating', '--root', root, '--sibling', SIB, '--write');
    assert.equal(git('diff').stdout, before);
    assert.ok(!existsSync(join(root, UI.replaceAll(SIB, 'rating'), 'rating.html')));
  } finally { rmSync(root, { recursive: true, force: true }); }
});


test('find-sibling prints the tree and the registries; exits 2 without a name or sibling', () => {
  const { root } = repo();
  try {
    const out = cli('find-sibling.mjs', 'rating', '--root', root);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /Sibling to copy: numberinput/);
    assert.match(out.stdout, /formsConstants\.js/);
    assert.equal(cli('find-sibling.mjs').status, 2);
    assert.equal(cli('find-sibling.mjs', 'rating', '--root', root, '--sibling', 'nope').status, 2);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

test('every CLI still runs when the skill is reached through a symlink', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sym-'));
  try {
    symlinkSync(join(SCRIPTS, '..'), join(dir, 'skill'));
    for (const s of ['find-sibling.mjs', 'scaffold-component.mjs', 'validate-component.mjs', 'run-tests.mjs']) {
      const out = spawnSync('node', [join(dir, 'skill/scripts', s)], { encoding: 'utf8' });
      assert.equal(out.status, 2, `${s} printed nothing or exited ${out.status}`);
      assert.match(out.stdout + out.stderr, /usage/i, s);
    }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

test('run-tests exits 2 without a name and reports Cypress as not run', () => {
  assert.equal(cli('run-tests.mjs').status, 2);
  const { root } = repo();
  try {
    const out = cli('run-tests.mjs', 'rating', '--root', root);
    assert.match(out.stdout, /Cypress .* NOT run/);
    assert.equal(out.status, 3);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
