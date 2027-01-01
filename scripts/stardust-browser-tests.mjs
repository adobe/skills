// Runs the stardust plugin browser tests against a pinned Playwright and Chromium headless shell.
// Dependencies live in scripts/stardust-browser/ so browserless jobs never install Playwright.
//
// In a clean checkout where root node_modules/ does not exist, this runner links
// node_modules -> scripts/stardust-browser/node_modules for the duration of the run and removes
// only the symlink it created. An existing node_modules (or dangling symlink) is never modified.
//
// Run from the repository root: node scripts/stardust-browser-tests.mjs
import { spawn } from 'node:child_process';
import { existsSync, lstatSync, readFileSync, readlinkSync, symlinkSync, unlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { isMain } from './lib/is-main.mjs';

export const BROWSER_TESTS = [
  'plugins/stardust/skills/rollout/scripts/test/crawl-to-seeder.test.mjs',
  'plugins/stardust/skills/qa/scripts/test/dropdown-unreachable.test.mjs',
  'plugins/stardust/skills/reskin/scripts/test/stream-render.test.mjs',
  'plugins/stardust/skills/reskin/scripts/test/figma-gate.test.mjs',
  'plugins/stardust/skills/extract/scripts/test/crawl.test.mjs',
];

const REQUIRED_DEPS = ['playwright', 'pngjs', 'pixelmatch'];
const DEEP_PROBE_DIR = 'plugins/stardust/skills/stardust/scripts';
const DEFAULT_TIMEOUT_MS = 180_000;
const KILL_GRACE_MS = 500;
const SIGNAL_EXIT = { SIGINT: 130, SIGTERM: 143 };

// Matches the actual skip lines emitted by the selected tests when Playwright/pngjs/pixelmatch
// are missing, without flagging benign words like "item skipped" or "skipped 2 existing".
const SKIP_LINE = /^(skip  .*|- .*\b(?:playwright|pngjs|pixelmatch)\b.*\bskipped\b.*|- .*\bskipped\b.*\b(?:playwright|pngjs|pixelmatch)\b.*)$/im;

// Matches the final summary line printed by all five selected tests ("all passing",
// "all checks passed", or "<name>: all checks passed") to reject empty/silent exit-0 runs.
const PASS_SUMMARY = /(?:^|\n)(?:[\w-]+:\s+)?all (?:checks passed|passing)\s*$/;

export function findSkipLine(output) {
  const match = String(output ?? '').match(SKIP_LINE);
  return match ? match[0].trim() : null;
}

export function hasPassSummary(output) {
  return PASS_SUMMARY.test(String(output ?? ''));
}

export function readPinnedVersions(root) {
  const pkgPath = join(root, 'scripts', 'stardust-browser', 'package.json');
  const pkg = JSON.parse(readFileSync(pkgPath, 'utf8'));
  const versions = {};
  for (const dep of REQUIRED_DEPS) {
    const version = pkg.devDependencies?.[dep];
    if (!version) throw new Error(`Missing pinned version for ${dep} in ${pkgPath}`);
    versions[dep] = version;
  }
  return versions;
}

function pathExistsOrSymlink(path) {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if (error.code === 'ENOENT') return false;
    throw error;
  }
}

export function attachBrowserModules(root) {
  const linkPath = join(root, 'node_modules');
  const target = join(root, 'scripts', 'stardust-browser', 'node_modules');
  if (pathExistsOrSymlink(linkPath)) return { created: false, linkPath };
  if (!existsSync(target)) {
    throw new Error(`Missing ${target}. Run: (cd scripts/stardust-browser && npm ci)`);
  }
  symlinkSync(target, linkPath, 'dir');
  return { created: true, linkPath, target };
}

export function cleanupBrowserModules(handle) {
  if (!handle?.created) return false;
  try {
    if (lstatSync(handle.linkPath).isSymbolicLink() && resolve(readlinkSync(handle.linkPath)) === resolve(handle.target)) {
      unlinkSync(handle.linkPath);
      return true;
    }
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
  }
  return false;
}

function killProcessGroup(child) {
  if (!child?.pid) return;
  if (process.platform !== 'win32') {
    try {
      process.kill(-child.pid, 'SIGKILL');
      return;
    } catch (error) {
      if (error.code === 'ESRCH') return;
    }
  }
  try {
    child.kill('SIGKILL');
  } catch {
    // Process already exited.
  }
}

function runNode(node, args, { cwd, env, timeoutMs, stream = false, onChild }) {
  return new Promise((resolvePromise) => {
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    let settled = false;
    let graceTimer;
    const done = (result) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      clearTimeout(graceTimer);
      onChild?.(null);
      resolvePromise(result);
    };

    // Spawn in its own process group so timeouts/signals terminate Chromium and nested children
    // without touching unrelated processes.
    const child = spawn(node, args, {
      cwd,
      env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    onChild?.(child);

    const timer = setTimeout(() => {
      timedOut = true;
      killProcessGroup(child);
      graceTimer = setTimeout(() => {
        child.stdout?.destroy();
        child.stderr?.destroy();
        done({ status: null, signal: 'SIGKILL', stdout, stderr, timedOut, error: null });
      }, KILL_GRACE_MS);
      graceTimer.unref?.();
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk;
      if (stream) process.stdout.write(chunk);
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
      if (stream) process.stderr.write(chunk);
    });
    child.on('error', (error) => done({ status: null, signal: null, stdout, stderr, timedOut, error }));
    child.on('close', (status, signal) => done({ status, signal, stdout, stderr, timedOut, error: null }));
  });
}

function errorSummary(result, timeoutMs) {
  if (result.error) return result.error.message;
  if (result.timedOut) return `timed out after ${timeoutMs} ms`;
  const lines = (result.stderr || result.stdout).trim().split('\n');
  return lines.find((line) => /\bError:/.test(line)) || lines[0] || `exit ${result.status}`;
}

export async function runPreflight(root, { node = process.execPath, env = process.env, timeoutMs = 30_000, onChild } = {}) {
  const expected = readPinnedVersions(root);
  const probeDirs = [root];
  const deep = join(root, DEEP_PROBE_DIR);
  if (existsSync(deep)) probeDirs.push(deep);

  const probeCode = [
    "import { createRequire } from 'node:module';",
    "import { join } from 'node:path';",
    `const expected = ${JSON.stringify(expected)};`,
    "const req = createRequire(join(process.cwd(), 'package.json'));",
    'for (const [dep, want] of Object.entries(expected)) {',
    '  await import(dep);',
    "  const got = req(dep + '/package.json').version;",
    '  if (got !== want) throw new Error(`${dep} version mismatch: found ${got}, expected pinned ${want}. Use a clean checkout without root node_modules/.`);',
    '}',
  ].join('\n');

  for (const cwd of probeDirs) {
    const result = await runNode(node, ['--input-type=module', '-e', probeCode], { cwd, env, timeoutMs, onChild });
    if (result.status !== 0 || result.error || result.timedOut) {
      throw new Error(`Browser preflight failed resolving dependencies from ${cwd}: ${errorSummary(result, timeoutMs)}`);
    }
  }

  // Launch Chromium directly instead of checking existsSync(chromium.executablePath()):
  // with --only-shell, executablePath() points at the absent full Chromium binary.
  const launchCode = "const { chromium } = await import('playwright'); const browser = await chromium.launch(); await browser.close();";
  const launch = await runNode(node, ['--input-type=module', '-e', launchCode], { cwd: root, env, timeoutMs, onChild });
  if (launch.status !== 0 || launch.error || launch.timedOut) {
    throw new Error(`Browser preflight failed launching headless Chromium: ${errorSummary(launch, timeoutMs)}`);
  }
}

export async function runBrowserTests(root, {
  tests = BROWSER_TESTS,
  node = process.execPath,
  env = process.env,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  preflight = runPreflight,
  stream = true,
  annotate = false,
  handleSignals = false,
} = {}) {
  if (!Array.isArray(tests) || tests.length === 0) {
    throw new Error('Browser test list is empty.');
  }

  const missing = tests.filter((file) => !existsSync(join(root, file)));
  if (missing.length > 0) {
    throw new Error(`Missing browser test file(s): ${missing.join(', ')}`);
  }

  const handle = attachBrowserModules(root);
  const failed = [];
  let activeChild = null;
  const setActiveChild = (child) => { activeChild = child; };
  const onSignal = (signal) => {
    killProcessGroup(activeChild);
    cleanupBrowserModules(handle);
    process.exit(SIGNAL_EXIT[signal]);
  };

  if (handleSignals) {
    process.once('SIGINT', onSignal);
    process.once('SIGTERM', onSignal);
  }

  try {
    await preflight(root, { node, env, onChild: setActiveChild });
    for (const file of tests) {
      if (annotate) console.log(`::group::${file}`);
      const started = Date.now();
      const result = await runNode(node, [file], { cwd: root, env, timeoutMs, stream, onChild: setActiveChild });
      const elapsed = ((Date.now() - started) / 1000).toFixed(1);
      const skipLine = findSkipLine(`${result.stdout}\n${result.stderr}`);
      let reason = null;
      if (result.error) reason = `could not start: ${result.error.message}`;
      else if (result.timedOut) reason = `timed out after ${timeoutMs} ms`;
      else if (result.signal) reason = `terminated by signal ${result.signal}`;
      else if (result.status !== 0) reason = `exit ${result.status}`;
      else if (skipLine) reason = `browser check skipped: ${skipLine}`;
      else if (!hasPassSummary(result.stdout)) reason = 'no passing summary found';

      console.log(`${file}: ${reason ? `failed (${reason})` : 'passed'} in ${elapsed} s`);
      if (annotate) console.log('::endgroup::');
      if (reason) {
        if (annotate) console.log(`::error::Browser test failed in ${file} (${reason})`);
        failed.push({ file, reason });
      }
    }
    console.log(`${tests.length} browser ${tests.length === 1 ? 'test' : 'tests'}, ${failed.length} failed${failed.length ? `: ${failed.map((f) => f.file).join(', ')}` : ''}`);
    return failed;
  } finally {
    if (handleSignals) {
      process.off('SIGINT', onSignal);
      process.off('SIGTERM', onSignal);
    }
    cleanupBrowserModules(handle);
  }
}

if (isMain(import.meta.url)) {
  try {
    const failed = await runBrowserTests(process.cwd(), { annotate: true, handleSignals: true });
    process.exit(failed.length ? 1 : 0);
  } catch (error) {
    console.error(`::error::${error.message}`);
    process.exit(1);
  }
}
