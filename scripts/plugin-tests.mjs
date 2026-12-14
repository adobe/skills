// Runs the JavaScript tests that plugins keep next to their scripts: every *.test.js and
// *.test.mjs under plugins/. Tests that lie in a folder with a package.json whose scripts
// have a `test` are run by that package, and its test script says which: `npm ci` (`npm install`
// without a lockfile, and nothing when the package has no dependencies), then `npm test` in the
// folder. The others are one `node --test <files>` per folder, started from the repository root.
//
// Left out: what is brought in from another repository (lib/imported.mjs), node_modules/,
// the projects that evals keep in fixtures/, dot directories, and EXCLUDED below.
//
// Run from the repository root: node scripts/plugin-tests.mjs. It exits 1 when a folder
// fails, or node or npm can't be started, and names the folders that failed.
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { isImported } from './lib/imported.mjs';
import { isMain } from './lib/is-main.mjs';

const SKIP = new Set(['node_modules', 'fixtures']);
const TEST = /\.test\.m?js$/;

// Left out on purpose, a folder with everything below it or a single file, each with the reason.
// A test that needs a real browser, the network or credentials doesn't run here: most skip
// themselves when playwright isn't importable, and the ones below have no such skip.
export const EXCLUDED = [
  // Run by jobs of their own in validate.yml.
  { path: 'plugins/web/cli', why: 'the web-cli job runs npm test, and web-cli-browser runs test:smoke with Chromium' },
  { path: 'plugins/stardust/evals/golden/golden.test.mjs', why: 'stardust-harness-neutral runs it' },
  { path: 'plugins/stardust/skills/stardust/scripts/test/contracts-characterize.test.mjs', why: 'stardust-harness-neutral runs it' },
  // Need a real browser: they launch Chromium through playwright and fail where it is missing.
  { path: 'plugins/stardust/skills/qa/scripts/test/dropdown-unreachable.test.mjs', why: 'drives Chromium through playwright' },
  { path: 'plugins/stardust/skills/reskin/scripts/test/stream-render.test.mjs', why: 'two checks launch Chromium through playwright' },
  // "a step that throws a UsageError propagates" stubs only the ramp step of `all`: the steps
  // before it open Chromium. The browser part of the file skips itself.
  { path: 'plugins/stardust/skills/reskin/scripts/test/figma-gate.test.mjs', why: 'one check opens Chromium through playwright' },
  // Timing-dependent: each failed in one of two full local runs, and passed on its own.
  // live-session: "a browser that survives SIGTERM" gives its child 300 ms to install a handler.
  // run-bg: "a pending name is refused" reads the job as lost before its wrapper is up.
  { path: 'plugins/stardust/skills/stardust/scripts/test/live-session.test.mjs', why: 'flaky under load' },
  // Failed on main in CI (runs 48770962987 and the 2026-12-12 04:15 run) and passed on a re-run.
  // deployed-gate: "the delivered page is polled too" and "a redirect is not followed" run
  // against a 2 s --max-wait. figma-guard: "outside a git repository" got EPIPE from spawnSync git.
  { path: 'plugins/stardust/skills/reskin/scripts/test/deployed-gate.test.mjs', why: 'flaky under load' },
  { path: 'plugins/stardust/skills/reskin/scripts/test/figma-guard.test.mjs', why: 'flaky under load' },
  { path: 'plugins/stardust/skills/replica/scripts/test/run-bg.test.mjs', why: 'flaky under load' },
];

const excluded = (path) => EXCLUDED.some((entry) => path === entry.path || path.startsWith(`${entry.path}/`));

// The package of a folder, when its package.json has a test script.
function testPackage(root, dir) {
  const file = join(root, dir, 'package.json');
  if (!existsSync(file)) return null;
  const pkg = JSON.parse(readFileSync(file, 'utf8'));
  if (!pkg.scripts?.test) return null;
  const deps = Object.keys({ ...pkg.dependencies, ...pkg.devDependencies, ...pkg.optionalDependencies }).length > 0;
  const install = !deps ? null : existsSync(join(root, dir, 'package-lock.json')) ? 'ci' : 'install';
  return { dir, npm: true, install };
}

// The folders, relative to root, whose tests run, in order: { dir, npm, install } for a
// package that runs its own, { dir, files } for a folder of `node --test`.
export const jsTestGroups = (root) => walk(root, 'plugins', null, []).sort((a, b) => a.dir.localeCompare(b.dir));

function walk(root, dir, pkg, found) {
  if (isImported(dir) || excluded(dir)) return found;
  pkg = testPackage(root, dir) ?? pkg;
  const entries = readdirSync(join(root, dir), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name));
  const files = entries
    .filter((entry) => entry.isFile() && TEST.test(entry.name))
    .map((entry) => `${dir}/${entry.name}`)
    .filter((file) => !excluded(file) && !isImported(file));
  if (files.length && pkg && !found.includes(pkg)) found.push(pkg);
  else if (files.length && !pkg) found.push({ dir, files });
  for (const entry of entries) {
    if (entry.isDirectory() && !entry.name.startsWith('.') && !SKIP.has(entry.name)) walk(root, `${dir}/${entry.name}`, pkg, found);
  }
  return found;
}

const NPM_INSTALL = {
  ci: ['ci', '--no-audit', '--no-fund'],
  install: ['install', '--no-audit', '--no-fund', '--no-package-lock'],
};

function step(label, command, args, cwd) {
  const result = spawnSync(command, args, { cwd, stdio: 'inherit' });
  if (result.status === 0) return null;
  return result.error ? `${label} could not be started: ${result.error.message}` : `${label}: exit ${result.status ?? result.signal}`;
}

export function runPluginTests(root, { node = process.execPath, npm = 'npm' } = {}) {
  const failed = [];
  const groups = jsTestGroups(root);
  console.log(['Left out:', ...EXCLUDED.map(({ path, why }) => `  ${path}: ${why}`)].join('\n'));
  for (const group of groups) {
    const cwd = join(root, group.dir);
    const what = group.npm ? `${group.install ? `npm ${group.install}, ` : ''}npm test` : `node --test, ${group.files.length} ${group.files.length === 1 ? 'file' : 'files'}`;
    console.log(`::group::${group.dir}: ${what}`);
    const started = Date.now();
    let why;
    if (group.npm) why = (group.install && step(`npm ${group.install}`, npm, NPM_INSTALL[group.install], cwd)) || step('npm test', npm, ['test'], cwd);
    else why = step('node --test', node, ['--test', ...group.files], root);
    console.log(`${group.dir}: ${why ? 'failed' : 'passed'} in ${((Date.now() - started) / 1000).toFixed(1)} s`);
    console.log('::endgroup::');
    if (why) {
      console.log(`::error::JS tests failed in ${group.dir} (${why})`);
      failed.push(group.dir);
    }
  }
  console.log(`${groups.length} ${groups.length === 1 ? 'folder' : 'folders'} with JS tests, ${failed.length} failed${failed.length ? `: ${failed.join(', ')}` : ''}`);
  return failed;
}

if (isMain(import.meta.url)) process.exit(runPluginTests(process.cwd()).length ? 1 : 0);
