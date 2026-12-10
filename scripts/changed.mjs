// Prints the directories a change touches, one per line.
//   node scripts/changed.mjs skills <git diff args>          skills that changed
//   node scripts/changed.mjs release <git diff args>         skills to release, and the web CLI
//   node scripts/changed.mjs tessl-plugins <git diff args>   plugins to evaluate: the ones
//                                                            with scenarios in evals/, all
//                                                            of them when the eval tooling changed
//   node scripts/changed.mjs plugins <git diff args>         plugins to release: the ones
//                                                            with a root plugin.json
// The git diff args are a range such as `<base> <head>` or `HEAD~1...HEAD`. With
// --fallback <args>, a range that git can't resolve (a force push, a first push) falls
// back to that one. With --unreleased (release, plugins), what has a commit since its last
// release that may release it is listed as well, after what the range touched: what an
// earlier run left unreleased. The script runs in the tree to look at; it may live elsewhere.
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { WEB_CLI, changedFiles, evalPluginDirs, evalTargetDirs, pluginDirs, releaseDirs, skillDirs, touched } from './lib/changed.mjs';
import { unreleasedDirs } from './lib/release.mjs';

const KINDS = {
  skills: (files, root) => touched(files, skillDirs(root)),
  release: (files, root) => releaseDirs(files, skillDirs(root)),
  // a plugin with a root plugin.json counts before CI has built its Tessl manifest; an eval
  // needs scenarios as well
  'tessl-plugins': (files, root) => evalPluginDirs(files, evalTargetDirs(root)).filter((dir) => existsSync(join(root, dir, 'evals'))),
  plugins: (files, root) => touched(files, pluginDirs(root)),
};
// a skill inside another skill is released with the outer one
const outermost = (dirs) => dirs.filter((dir) => !dirs.some((outer) => dir.startsWith(`${outer}/`)));
const UNRELEASED = {
  release: (root) => unreleasedDirs(root, [...outermost(skillDirs(root)), ...(existsSync(join(root, WEB_CLI)) ? [WEB_CLI] : [])]),
  plugins: (root) => unreleasedDirs(root, pluginDirs(root)),
};

const [kind, ...args] = process.argv.slice(2);
const unreleased = args.includes('--unreleased');
const rest = args.filter((arg) => arg !== '--unreleased');
if (!KINDS[kind] || rest.length === 0 || (unreleased && !UNRELEASED[kind])) {
  console.error(`usage: changed.mjs <${Object.keys(KINDS).join('|')}> <git diff args> [--fallback <git diff args>] [--unreleased, with ${Object.keys(UNRELEASED).join(' or ')}]`);
  process.exit(2);
}
const at = rest.indexOf('--fallback');
const range = at === -1 ? rest : rest.slice(0, at);
const fallback = at === -1 ? null : rest.slice(at + 1);
const root = process.cwd();
let files;
try {
  files = changedFiles(root, range);
} catch (error) {
  if (!fallback) {
    console.error(`changed.mjs: git diff ${range.join(' ')} failed`);
    process.exit(2);
  }
  files = changedFiles(root, fallback);
}
const dirs = KINDS[kind](files, root);
if (unreleased) dirs.push(...UNRELEASED[kind](root).filter((dir) => !dirs.includes(dir)));
for (const dir of dirs) console.log(dir);
