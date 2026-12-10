// Which skills and plugins a change touches. The workflows that release, review and
// evaluate all ask this; each used to carry its own copy of the answer in bash.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';

const SKIP = new Set(['node_modules', '.git']);
const posix = (path) => path.split(sep).join('/');

function walk(dir, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!SKIP.has(entry.name)) walk(path, found);
    } else {
      found.push(path);
    }
  }
  return found;
}

function files(root) {
  const plugins = join(root, 'plugins');
  return existsSync(plugins) ? walk(plugins).map((file) => posix(relative(root, file))) : [];
}

// Directories that hold a SKILL.md, relative to root, sorted.
export function skillDirs(root) {
  return files(root).filter((file) => file.endsWith('/SKILL.md')).map((file) => dirname(file)).sort();
}

// Directories that hold a root plugin.json with the Agent Plugins schema, relative to root,
// sorted: the plugins whose manifests are generated and whose version a release sets.
export function pluginDirs(root) {
  return files(root)
    .filter((file) => file.endsWith('/plugin.json') && !/\/\.[^/]+\/plugin\.json$/.test(file))
    .filter((file) => {
      try {
        return /agent-plugins\.org\/schemas\//.test(JSON.parse(readFileSync(join(root, file), 'utf8')).$schema ?? '');
      } catch {
        return false;
      }
    })
    .map((file) => dirname(file))
    .sort();
}

// Every directory a client installs as a plugin, relative to root, sorted: the plugins with a
// root plugin.json, and those with only a Claude Code manifest, which is how a plugin brought
// in from another repository comes (lib/imported.mjs).
export function installableDirs(root) {
  const suffix = '/.claude-plugin/plugin.json';
  const manifests = files(root).filter((file) => file.endsWith(suffix)).map((file) => file.slice(0, -suffix.length));
  return [...new Set([...pluginDirs(root), ...manifests])].sort();
}

// Directories that hold .tessl-plugin/plugin.json, relative to root, sorted.
export function tesslPluginDirs(root) {
  const suffix = '/.tessl-plugin/plugin.json';
  return files(root).filter((file) => file.endsWith(suffix)).map((file) => file.slice(0, -suffix.length)).sort();
}

// The plugins an eval may run for, relative to root, sorted: those with a root plugin.json,
// whose Tessl manifest CI builds (a new plugin has none on its own pull request), and those
// brought in with a Tessl manifest of their own.
export function evalTargetDirs(root) {
  return [...new Set([...pluginDirs(root), ...tesslPluginDirs(root)])].sort();
}

// The files that decide how every eval runs. A change to one is evaluated on every plugin.
export const EVAL_TOOLING = ['.github/workflows/tessl-eval.yml', 'scripts/tessl-eval.mjs'];

// The directory of `dirs` a file lies in. A skill inside another skill belongs to the
// outer one: dirs is sorted, so the outer directory comes first.
function owner(file, dirs) {
  return dirs.find((dir) => file.startsWith(`${dir}/`)) ?? null;
}

// The directories of `dirs` that the changed files touch, in the order they are first touched.
export function touched(changedFiles, dirs) {
  const found = [];
  for (const file of changedFiles) {
    const dir = owner(file, dirs);
    if (dir && !found.includes(dir)) found.push(dir);
  }
  return found;
}

// The web CLI has no SKILL.md, but it has a release of its own.
export const WEB_CLI = 'plugins/web/cli';

// What a push releases: the touched skills, and the web CLI when one of its files changed.
export function releaseDirs(changedFiles, dirs) {
  const found = touched(changedFiles, dirs);
  if (changedFiles.some((file) => file.startsWith(`${WEB_CLI}/`)) && !found.includes(WEB_CLI)) found.push(WEB_CLI);
  return found;
}

// The plugins to evaluate: the touched ones, or all of them when a file under plugins/
// changed that belongs to no plugin (it may be something they share) or the eval tooling changed.
export function evalPluginDirs(changedFiles, pluginDirs) {
  const shared = changedFiles.some((file) => EVAL_TOOLING.includes(file) || (file.startsWith('plugins/') && !owner(file, pluginDirs)));
  return shared ? [...pluginDirs] : touched(changedFiles, pluginDirs);
}

// The files that differ, as `git diff --name-only <args>` names them.
export function changedFiles(root, diffArgs) {
  const out = execFileSync('git', ['-c', 'core.quotePath=false', 'diff', '--name-only', ...diffArgs], { cwd: root, encoding: 'utf8' });
  return out.split('\n').filter(Boolean);
}
