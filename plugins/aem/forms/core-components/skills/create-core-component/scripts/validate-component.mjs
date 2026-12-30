#!/usr/bin/env node
/*
 * Static validator for a new AEM Adaptive Forms Core Component.
 *
 * Checks the files the create-core-component skill generates in a working copy of
 * adobe/aem-core-forms-components: Java interface and Sling Model, HTL, dialog, clientlibs,
 * tests, examples, and the wiring outside the component folder. It also compares the new
 * component against a reference sibling (numberinput, textinput, ...) and, for every gap,
 * prints a concrete fix taken from the sibling's real files. No dependencies.
 *
 * Exit codes: 0 = no errors (warnings allowed), 1 = errors found, 2 = usage error.
 */
import { existsSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { paths, text, pascalName } from './lib/repo-helpers.mjs';
import { createReport } from './lib/validation-report.mjs';
import { checkJava, checkTestFiles } from './checks/java-checks.mjs';
import { checkMarkup, checkClientlibs } from './checks/ui-checks.mjs';
import { checkExamples, checkTests, checkWiring } from './checks/wiring-checks.mjs';
import { checkStructure, checkChurn } from './checks/sibling-parity-checks.mjs';

export { pascalName };

const USAGE = `validate-component.mjs — statically validate a new AEM Core Form Component

Usage:
  node validate-component.mjs <component-name> [--root <checkout>] [--sibling <name>] [--json]

Options:
  --root <dir>      Root of the aem-core-forms-components checkout (default: current directory).
  --sibling <name>  Reference component to compare against (default: auto-picked).
  --json            Print machine-readable JSON instead of text.
  -h, --help        Show this help.

Exit codes: 0 = pass (warnings allowed), 1 = errors found, 2 = usage error.`;

export function validateComponent(name, root, options = {}) {
  const p = paths(name, root);
  const r = createReport();
  const style = [p.less, p.css].find((f) => existsSync(f)) ?? null;
  const t = {
    bem: p.bem,
    htlText: text(p.htl),
    viewText: text(p.viewJs),
    clientlibText: text(p.siteClientlib),
    style,
  };
  const state = { sibling: null };
  const ctx = { p, r, name, root, t, sibling: options.sibling ?? null, state };

  checkJava(ctx);
  checkTestFiles(ctx);
  checkMarkup(ctx);
  checkClientlibs(ctx);
  checkExamples(ctx);
  checkTests(ctx);
  checkWiring(ctx);
  checkChurn(ctx);
  checkStructure(ctx);

  return r.result({ name, pascal: p.pascal, sibling: state.sibling });
}

function parseArgs(argv) {
  const opts = { name: null, root: null, sibling: null, json: false, help: false };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '-h' || arg === '--help') opts.help = true;
    else if (arg === '--json') opts.json = true;
    else if (arg === '--root') { opts.root = argv[i + 1]; i += 1; }
    else if (arg.startsWith('--root=')) opts.root = arg.slice('--root='.length);
    else if (arg === '--sibling') { opts.sibling = argv[i + 1]; i += 1; }
    else if (arg.startsWith('--sibling=')) opts.sibling = arg.slice('--sibling='.length);
    else if (arg.startsWith('-')) throw new Error(`Unknown option: ${arg}`);
    else if (!opts.name) opts.name = arg;
    else throw new Error(`Unexpected argument: ${arg}`);
  }
  return opts;
}

export function main(argv) {
  let opts;
  try {
    opts = parseArgs(argv);
  } catch (err) {
    console.error(`${err.message}\n\n${USAGE}`);
    return 2;
  }
  if (opts.help) {
    console.log(USAGE);
    return 0;
  }
  if (!opts.name || (opts.root !== null && !opts.root) || (opts.sibling !== null && !opts.sibling)) {
    console.error(USAGE);
    return 2;
  }
  const root = resolve(opts.root || process.cwd());
  if (!existsSync(join(root, 'bundles/af-core'))) {
    console.error(`'${root}' does not look like an aem-core-forms-components checkout (no bundles/af-core). Use --root.`);
    return 2;
  }
  const result = validateComponent(opts.name.trim().toLowerCase(), root, { sibling: opts.sibling?.trim().toLowerCase() ?? null });
  if (opts.json) {
    console.log(JSON.stringify(result, null, 2));
  } else {
    console.log(`Validating ${result.name} (${result.pascal}) in ${root}`);
    for (const msg of result.info) console.log(`  [INFO] ${msg}`);
    for (const msg of result.passed) console.log(`  [PASS] ${msg}`);
    for (const msg of result.warnings) console.log(`  [WARN] ${msg}`);
    for (const msg of result.failed) console.log(`  [FAIL] ${msg}`);
    console.log(`\n${result.passed.length} passed, ${result.warnings.length} warnings, ${result.failed.length} failed`);
    const todo = result.fixes.filter((f) => f.level === 'fail');
    if (todo.length) {
      console.log(`\nFix these ${todo.length} item(s) next, then re-run:`);
      todo.forEach((f, i) => {
        console.log(`  ${i + 1}. ${f.message}`);
        if (f.action) console.log(`     do: ${f.action}${f.file ? ` (${f.file})` : ''}`);
        if (f.sibling_line) console.log(`     sibling line: ${f.sibling_line}`);
      });
    }
  }
  return result.failed.length ? 1 : 0;
}

if (realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(main(process.argv.slice(2)));
