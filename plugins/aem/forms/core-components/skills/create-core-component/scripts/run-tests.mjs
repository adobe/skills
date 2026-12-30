#!/usr/bin/env node
/*
 * Runs the new component's tests that need no AEM server:
 *   - Java <Pascal>ImplTest  : mvn -o (offline) in bundles/af-core, formatter/spotbugs/jacoco skipped
 *   - Jest in ui.frontend    : only when a test file matching the name exists and node_modules is installed
 * Cypress (ui.tests) and it/ need a running AEM and are never run here.
 * When a tool or its dependencies are missing it says so and prints the command to run by hand.
 *
 * Exit codes: 0 = everything that ran passed, 1 = a test failed, 2 = usage, 3 = nothing could run.
 */
import { existsSync, readFileSync, readdirSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { pascalName } from './lib/repo-helpers.mjs';

const USAGE = 'Usage: node run-tests.mjs <component-name> [--root <checkout>] [--skip-java] [--skip-jest]';
const MVN_FLAGS = ['-o', '-q', 'test', '-pl', 'bundles/af-core', '-Dformatter.skip=true', '-Dimpsort.skip=true', '-Dspotbugs.skip=true', '-Djacoco.skip=true', '-Dsurefire.failIfNoSpecifiedTests=false', '-DfailIfNoTests=false'];

function surefire(root, testClass) {
  const dir = join(root, 'bundles/af-core/target/surefire-reports');
  if (!existsSync(dir)) return null;
  const file = readdirSync(dir).find((f) => f.endsWith(`.${testClass}.txt`));
  if (!file) return null;
  const m = readFileSync(join(dir, file), 'utf8').match(/Tests run: (\d+), Failures: (\d+), Errors: (\d+), Skipped: (\d+)/);
  return m ? { run: +m[1], failures: +m[2], errors: +m[3], skipped: +m[4] } : null;
}

function runJava(root, name) {
  const testClass = `${pascalName(name, root)}ImplTest`;
  const cmd = `mvn ${MVN_FLAGS.join(' ')} -Dtest=${testClass}`;
  if (!existsSync(join(root, `bundles/af-core/src/test/java/com/adobe/cq/forms/core/components/internal/models/v1/form/${testClass}.java`))) {
    return { name: 'java', status: 'skipped', detail: `${testClass}.java not found` };
  }
  const run = spawnSync('mvn', [...MVN_FLAGS, `-Dtest=${testClass}`], { cwd: root, encoding: 'utf8', timeout: 600000 });
  if (run.error) return { name: 'java', status: 'not-run', detail: `mvn unavailable (${run.error.code}). Run by hand: ${cmd}` };
  const out = `${run.stdout}\n${run.stderr}`;
  const stats = surefire(root, testClass);
  if (stats && run.status === 0) return { name: 'java', status: 'pass', detail: `${testClass}: ${stats.run} run, ${stats.failures} failures, ${stats.errors} errors, ${stats.skipped} skipped` };
  if (/Could not resolve dependencies|Cannot access .* in offline mode|Could not transfer artifact|plugin .* or one of its dependencies could not be resolved/i.test(out)) {
    return { name: 'java', status: 'not-run', detail: `missing Maven dependencies offline. Run by hand with network: ${cmd.replace('-o ', '')}` };
  }
  const failed = (out.match(/(?:ERROR|FAIL).*$/gm) ?? []).slice(0, 8).join('\n');
  return { name: 'java', status: 'fail', detail: `${stats ? `${stats.run} run, ${stats.failures} failures, ${stats.errors} errors\n` : ''}${failed}` };
}

function runJest(root, name) {
  const front = join(root, 'ui.frontend');
  const tests = join(front, '__tests__');
  if (!existsSync(tests) || !readdirSync(tests).some((f) => f.toLowerCase().includes(name))) return { name: 'jest', status: 'skipped', detail: `no ui.frontend/__tests__ file matching '${name}'` };
  if (!existsSync(join(front, 'node_modules'))) return { name: 'jest', status: 'not-run', detail: 'ui.frontend/node_modules missing. Run by hand: cd ui.frontend && npm ci && npx jest ' + name };
  const run = spawnSync('npx', ['--no-install', 'jest', name], { cwd: front, encoding: 'utf8', timeout: 300000 });
  const out = `${run.stdout}\n${run.stderr}`;
  const summary = out.match(/Tests:\s+.*$/m)?.[0] ?? '';
  return run.status === 0 ? { name: 'jest', status: 'pass', detail: summary } : { name: 'jest', status: 'fail', detail: `${summary}\n${out.split('\n').filter((l) => /●|✕/.test(l)).slice(0, 8).join('\n')}` };
}

export function main(argv) {
  const opts = { name: null, root: process.cwd(), java: true, jest: true };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--root') { opts.root = argv[i + 1]; i += 1; }
    else if (a === '--skip-java') opts.java = false;
    else if (a === '--skip-jest') opts.jest = false;
    else if (a.startsWith('-')) { console.error(USAGE); return 2; }
    else opts.name = a.toLowerCase();
  }
  if (!opts.name) { console.error(USAGE); return 2; }
  const root = resolve(opts.root);
  const results = [];
  if (opts.java) results.push(runJava(root, opts.name));
  if (opts.jest) results.push(runJest(root, opts.name));
  results.forEach((r) => console.log(`[${r.status.toUpperCase()}] ${r.name}: ${r.detail}`));
  console.log('Cypress (ui.tests) and it/ were NOT run: they need a running AEM. Say so in the report.');
  if (results.some((r) => r.status === 'fail')) return 1;
  return results.some((r) => r.status === 'pass') ? 0 : 3;
}

if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
