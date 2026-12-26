import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, lstatSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { test } from 'node:test';
import {
  BROWSER_TESTS,
  attachBrowserModules,
  cleanupBrowserModules,
  findSkipLine,
  hasPassSummary,
  runBrowserTests,
  runPreflight,
} from './stardust-browser-tests.mjs';
import { tree } from './lib/testing.mjs';

const okPreflight = async () => {};
const PINNED_PKG = JSON.stringify({
  devDependencies: { playwright: '1.66.1', pngjs: '7.0.0', pixelmatch: '8.0.0' },
});
const RUNNER_PATH = resolve('scripts/stardust-browser-tests.mjs');

function writeFakeDeps(root, versions = { playwright: '1.66.1', pngjs: '7.0.0', pixelmatch: '8.0.0' }, { launchError } = {}) {
  for (const [dep, version] of Object.entries(versions)) {
    const dir = join(root, 'node_modules', dep);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ name: dep, version, type: 'module', main: 'index.js' }));
    writeFileSync(
      join(dir, 'index.js'),
      dep === 'playwright'
        ? launchError
          ? `export const chromium = { launch: async () => { throw new Error(${JSON.stringify(launchError)}); } };\n`
          : 'export const chromium = { launch: async () => ({ close: async () => {} }) };\n'
        : 'export default {};\n',
    );
  }
}

test('every listed browser test exists in the repository', () => {
  assert.equal(BROWSER_TESTS.length, 5);
  for (const file of BROWSER_TESTS) {
    assert.ok(existsSync(file), `missing listed browser test: ${file}`);
  }
});

test('findSkipLine catches real browser skip messages and ignores benign output', () => {
  assert.equal(findSkipLine('skip  end-to-end (playwright not importable here)'), 'skip  end-to-end (playwright not importable here)');
  assert.equal(findSkipLine('- crawl-to-seeder: playwright not importable here — skipped'), '- crawl-to-seeder: playwright not importable here — skipped');
  assert.equal(findSkipLine('skip  all against page.html (pngjs and pixelmatch are not importable here)'), 'skip  all against page.html (pngjs and pixelmatch are not importable here)');

  assert.equal(findSkipLine('PASS PLAIN: no dropdowns -> nothing probed, item skipped'), null);
  assert.equal(findSkipLine('skipped 2 existing *-thumb*.png'), null);
  assert.equal(findSkipLine('a lost sr-only CTA (a skip link) stays MISSING CTA'), null);
  assert.equal(findSkipLine('font-check-skipped:origin'), null);
});

test('hasPassSummary accepts the five real summary formats and rejects empty/silent output', () => {
  assert.equal(hasPassSummary('crawl-to-seeder: all checks passed\n'), true);
  assert.equal(hasPassSummary('PASS foo\n\nall passing\n'), true);
  assert.equal(hasPassSummary('✓ foo\n\nall checks passed\n'), true);
  assert.equal(hasPassSummary('crawl: all checks passed\n'), true);

  assert.equal(hasPassSummary(''), false);
  assert.equal(hasPassSummary('ok\n'), false);
  assert.equal(hasPassSummary('all checks passed\nextra trailing error\n'), false);
});

test('runs valid tests cleanly and passes with benign skip words', async (t) => {
  const root = tree(t, {
    'scripts/stardust-browser/node_modules/playwright/index.js': '',
    'a.test.mjs': "console.log('PASS PLAIN: item skipped'); console.log('skipped 2 existing'); console.log('all checks passed');\n",
  });
  const failed = await runBrowserTests(root, { tests: ['a.test.mjs'], preflight: okPreflight, stream: false });
  assert.deepEqual(failed, []);
  assert.equal(existsSync(join(root, 'node_modules')), false, 'temporary symlink is removed');
});

test('fails on empty/silent exit-0 files and browser skip messages', async (t) => {
  const root = tree(t, {
    'scripts/stardust-browser/node_modules/playwright/index.js': '',
    'empty.test.mjs': '',
    'silent.test.mjs': 'process.exit(0);\n',
    'skip.test.mjs': "console.log('- crawl-to-seeder: playwright not importable here — skipped');\n",
  });
  const failed = await runBrowserTests(root, {
    tests: ['empty.test.mjs', 'silent.test.mjs', 'skip.test.mjs'],
    preflight: okPreflight,
    stream: false,
  });
  assert.equal(failed.length, 3);
  assert.equal(failed[0].reason, 'no passing summary found');
  assert.equal(failed[1].reason, 'no passing summary found');
  assert.match(failed[2].reason, /browser check skipped/);
});

test('fails on empty test list and missing test files', async (t) => {
  const root = tree(t, {});
  await assert.rejects(() => runBrowserTests(root, { tests: [], preflight: okPreflight, stream: false }), /empty/);
  await assert.rejects(() => runBrowserTests(root, { tests: ['missing.test.mjs'], preflight: okPreflight, stream: false }), /Missing browser test file/);
});

test('fails on non-zero exit status, timeouts, and kills grandchild subprocesses', async (t) => {
  const pidFile = 'grandchild.pid';
  const root = tree(t, {
    'scripts/stardust-browser/node_modules/playwright/index.js': '',
    'fail.test.mjs': 'process.exit(2);\n',
    'slow.test.mjs': [
      "import { spawn } from 'node:child_process';",
      "import { writeFileSync } from 'node:fs';",
      `const child = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 30000)'], { stdio: 'inherit' });`,
      `writeFileSync(${JSON.stringify(pidFile)}, String(child.pid));`,
      'setTimeout(() => {}, 30000);',
    ].join('\n'),
  });
  const start = Date.now();
  const failed = await runBrowserTests(root, {
    tests: ['fail.test.mjs', 'slow.test.mjs'],
    preflight: okPreflight,
    timeoutMs: 2000,
    stream: false,
  });
  const elapsed = Date.now() - start;
  assert.equal(failed.length, 2);
  assert.equal(failed[0].reason, 'exit 2');
  assert.match(failed[1].reason, /timed out/);
  assert.ok(elapsed < 10000, `expected bounded termination, took ${elapsed} ms`);

  const pidPath = join(root, pidFile);
  assert.ok(existsSync(pidPath), 'grandchild pid recorded');
  const grandchildPid = Number(readFileSync(pidPath, 'utf8').trim());
  const reapDeadline = Date.now() + 2000;
  let alive = true;
  while (Date.now() < reapDeadline) {
    try {
      process.kill(grandchildPid, 0);
      await new Promise((r) => setTimeout(r, 25));
    } catch (error) {
      if (error.code === 'ESRCH') {
        alive = false;
        break;
      }
      throw error;
    }
  }
  assert.equal(alive, false, `grandchild process ${grandchildPid} should be terminated`);
});

test('cleans up temporary symlink on SIGTERM without touching existing files', async (t) => {
  const root = tree(t, {
    'scripts/stardust-browser/package.json': PINNED_PKG,
    'scripts/stardust-browser-tests.mjs': readFileSync(RUNNER_PATH, 'utf8'),
    'scripts/lib/is-main.mjs': readFileSync(resolve('scripts/lib/is-main.mjs'), 'utf8'),
    'plugins/stardust/skills/rollout/scripts/test/crawl-to-seeder.test.mjs': "import { writeFileSync } from 'node:fs'; writeFileSync('started', '1'); setTimeout(() => {}, 30000);\n",
    'plugins/stardust/skills/qa/scripts/test/dropdown-unreachable.test.mjs': '',
    'plugins/stardust/skills/reskin/scripts/test/stream-render.test.mjs': '',
    'plugins/stardust/skills/reskin/scripts/test/figma-gate.test.mjs': '',
    'plugins/stardust/skills/extract/scripts/test/crawl.test.mjs': '',
  });
  // Install fake pinned deps inside scripts/stardust-browser/node_modules so runner creates root symlink.
  const dedicated = join(root, 'scripts', 'stardust-browser');
  writeFakeDeps(dedicated);

  const child = spawn(process.execPath, ['scripts/stardust-browser-tests.mjs'], {
    cwd: root,
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  const deadline = Date.now() + 10000;
  while (!existsSync(join(root, 'started')) && Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, 25));
  }
  assert.ok(existsSync(join(root, 'started')), 'test process started');
  assert.ok(lstatSync(join(root, 'node_modules')).isSymbolicLink(), 'temporary symlink created');

  child.kill('SIGTERM');
  const [status] = await new Promise((r) => child.on('close', (code, sig) => r([code, sig])));
  assert.equal(status, 143);
  assert.equal(existsSync(join(root, 'node_modules')), false, 'temporary symlink removed on SIGTERM');
});

test('emits no GitHub Actions annotations when annotate is false', (t) => {
  const root = tree(t, {
    'scripts/stardust-browser/node_modules/playwright/index.js': '',
    'fail.test.mjs': 'process.exit(1);\n',
  });
  const code = `import { runBrowserTests } from ${JSON.stringify(RUNNER_PATH)}; await runBrowserTests(${JSON.stringify(root)}, { tests: ['fail.test.mjs'], preflight: async () => {}, stream: false });`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.doesNotMatch(r.stdout + r.stderr, /::(error|group|endgroup)::/);
});

test('never overwrites, deletes or replaces existing node_modules or dangling symlinks', (t) => {
  const root = tree(t, {
    'node_modules/keep.txt': 'keep',
    'scripts/stardust-browser/node_modules/playwright/index.js': '',
  });
  const existing = attachBrowserModules(root);
  assert.equal(existing.created, false);
  assert.equal(cleanupBrowserModules(existing), false);
  assert.ok(existsSync(join(root, 'node_modules', 'keep.txt')));

  const danglingRoot = tree(t, {
    'scripts/stardust-browser/node_modules/playwright/index.js': '',
  });
  symlinkSync(join(danglingRoot, 'does-not-exist'), join(danglingRoot, 'node_modules'));
  const dangling = attachBrowserModules(danglingRoot);
  assert.equal(dangling.created, false);
  assert.equal(cleanupBrowserModules(dangling), false);
  assert.ok(lstatSync(join(danglingRoot, 'node_modules')).isSymbolicLink());
});

test('attachBrowserModules creates symlink when absent and cleanupBrowserModules removes only it', (t) => {
  const root = tree(t, {
    'scripts/stardust-browser/node_modules/playwright/index.js': '',
  });
  const handle = attachBrowserModules(root);
  assert.equal(handle.created, true);
  assert.ok(lstatSync(join(root, 'node_modules')).isSymbolicLink());
  assert.equal(cleanupBrowserModules(handle), true);
  assert.equal(existsSync(join(root, 'node_modules')), false);
});

test('attachBrowserModules gives actionable error when dedicated node_modules is missing', (t) => {
  const root = tree(t, {});
  assert.throws(() => attachBrowserModules(root), /scripts\/stardust-browser && npm ci/);
});

test('runPreflight fails on missing deps, unpinned versions, and Chromium launch failure', async (t) => {
  const empty = tree(t, { 'scripts/stardust-browser/package.json': PINNED_PKG });
  await assert.rejects(() => runPreflight(empty), /resolving dependencies/);

  const wrongVersion = tree(t, { 'scripts/stardust-browser/package.json': PINNED_PKG });
  writeFakeDeps(wrongVersion, { playwright: '1.50.0', pngjs: '7.0.0', pixelmatch: '8.0.0' });
  await assert.rejects(() => runPreflight(wrongVersion), /playwright version mismatch: found 1\.50\.0, expected pinned 1\.66\.1/);

  const noBrowser = tree(t, { 'scripts/stardust-browser/package.json': PINNED_PKG });
  writeFakeDeps(noBrowser, undefined, { launchError: "Executable doesn't exist" });
  await assert.rejects(() => runPreflight(noBrowser), /launching headless Chromium.*Executable doesn't exist/);
});
