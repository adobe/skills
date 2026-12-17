// Rules for what is in plugins/, with one error annotation per violation:
//   codeowners   every plugin (a directory with .claude-plugin/plugin.json) has a line in
//                .github/CODEOWNERS that starts with its path
//   license      every SKILL.md has a license field in its frontmatter
//   hooks        a plugin with a root plugin.json keeps its hooks in hooks/hooks.json and
//                in com.github.copilot/hooks/hooks.json, the same in both, and the tools
//                their PreToolUse hooks guard are guarded in Google Antigravity's
//                hooks.json at the plugin root too, and are the tools that the lists of
//                its hook scripts name (DESTRUCTIVE_TOOLS in a .sh, $destructiveTools in a
//                .ps1)
//   source       every plugin has a root plugin.json, from which its manifests are built,
//                and that file has a Tessl target, so that the plugin is published to the
//                Tessl registry
// license, hooks and source leave out what is brought in from another repository
// (lib/imported.mjs): scripts/check-imported.mjs holds a pull request that changes it to them.
//   node scripts/check-plugins.mjs codeowners|license|hooks|source      (from the repository root)
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { summary, table } from './lib/actions.mjs';
import { isImported } from './lib/imported.mjs';
import { isMain } from './lib/is-main.mjs';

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

const files = (root) => walk(join(root, 'plugins')).map((file) => posix(relative(root, file))).sort();
// Which paths a rule looks at: by default all but what is brought in from elsewhere.
const ours = (path) => !isImported(path);

// Plugins without a CODEOWNERS line. A line covers a plugin when it starts with the
// plugin's path, followed by a slash or by white space. A plugin is a directory with a
// Claude Code manifest, or with the root plugin.json that manifest is generated from: a
// new plugin in a pull request has only the second until CI has built the first.
export function uncoveredPlugins(root, codeowners) {
  const lines = codeowners.split('\n');
  const plugins = new Set();
  for (const file of files(root)) {
    const generated = file.match(/^(.+)\/\.claude-plugin\/plugin\.json$/);
    const source = file.match(/^(.+)\/plugin\.json$/);
    if (generated) plugins.add(`/${generated[1]}`);
    else if (source && !source[1].split('/').pop().startsWith('.')) plugins.add(`/${source[1]}`);
  }
  return [...plugins]
    .sort()
    .filter((path) => !lines.some((line) => line.startsWith(`${path}/`) || line.startsWith(`${path} `) || line.startsWith(`${path}\t`)));
}

export function hasLicense(text) {
  const block = text.match(/^---\r?\n([\s\S]*?)\r?\n---/);
  return Boolean(block && /^license:/m.test(block[1]));
}

// Every SKILL.md, with whether it has a license field.
export function licenses(root, only = ours) {
  return files(root)
    .filter((file) => (file.endsWith('/SKILL.md') || file === 'SKILL.md') && only(file))
    .map((file) => ({ file, ok: hasLicense(readFileSync(join(root, file), 'utf8')) }));
}

// A plugin's hooks, where each client that runs hooks looks for them. Claude Code reads
// hooks/hooks.json. GitHub Copilot CLI reads the same file as long as a plugin has no root
// plugin.json; with one, it reads com.github.copilot/hooks/hooks.json and nothing else
// (checked with Copilot CLI 1.0.105). So a plugin with a root plugin.json has both files or
// neither, with the same content, and no hooks inline in its manifest, where only Claude
// Code would find them. Returns what is wrong, as { file, problem }.
export function hookProblems(root, only = ours) {
  const problems = [];
  const all = files(root);
  const plugins = all.filter((file) => /^plugins\/(?:[^/]+\/)*plugin\.json$/.test(file) && !/\/\.[^/]+\/plugin\.json$/.test(file) && only(file));
  for (const manifest of plugins) {
    const dir = manifest.slice(0, -'/plugin.json'.length);
    let source;
    try {
      source = JSON.parse(readFileSync(join(root, manifest), 'utf8'));
    } catch {
      continue; // x927 reports a manifest that can't be read
    }
    if (!/agent-plugins\.org\/schemas\//.test(source.$schema ?? '')) continue;
    const claude = `${dir}/hooks/hooks.json`;
    const copilot = `${dir}/com.github.copilot/hooks/hooks.json`;
    const read = (file) => (all.includes(file) ? readFileSync(join(root, file), 'utf8') : null);
    const [forClaude, forCopilot] = [read(claude), read(copilot)];
    if (source.extensions?.['io.github.ai-ecoverse.x927']?.targets?.claude?.hooks !== undefined) {
      problems.push({ file: manifest, problem: `has hooks inline for Claude Code only; put them in ${claude} and ${copilot}` });
    }
    if (forClaude !== null && forCopilot === null) {
      problems.push({ file: claude, problem: `GitHub Copilot CLI does not read this file in a plugin with a root plugin.json; copy it to ${copilot}` });
    } else if (forClaude === null && forCopilot !== null) {
      problems.push({ file: copilot, problem: `Claude Code does not read this file; copy it to ${claude}` });
    } else if (forClaude !== null && forClaude !== forCopilot) {
      problems.push({ file: copilot, problem: `differs from ${claude}; the two have to be the same file, so that each client runs the same hooks` });
    }
    const preToolUse = parseJson(forClaude ?? '{}')?.hooks?.PreToolUse;
    const guarded = new Set((Array.isArray(preToolUse) ? preToolUse : []).flatMap((group) => matcherTools(group?.matcher ?? '')));
    problems.push(...antigravityProblems(dir, source.name, claude, guarded, read));
    const scripts = all.filter((file) => file.startsWith(`${dir}/hooks/`) && /\.(?:sh|ps1)$/.test(file));
    problems.push(...scriptListProblems(scripts, claude, guarded, read));
  }
  return problems;
}

// A hook script that keeps its own list of the tools it guards, because some clients
// ignore matchers, has to list the tools that the PreToolUse matchers of hooks/hooks.json
// name: DESTRUCTIVE_TOOLS="a b" in a .sh, $destructiveTools = @('a', 'b') in a .ps1.
const SCRIPT_LISTS = [
  [/\.sh$/, /^DESTRUCTIVE_TOOLS="([^"]*)"/m, (list) => list.split(/\s+/)],
  [/\.ps1$/, /^\$destructiveTools\s*=\s*@\(([^)]*)\)/m, (list) => [...list.matchAll(/'([^']*)'|"([^"]*)"/g)].map((match) => match[1] ?? match[2])],
];
function scriptListProblems(scripts, claude, guarded, read) {
  const problems = [];
  for (const file of scripts) {
    for (const [kind, pattern, split] of SCRIPT_LISTS) {
      const list = kind.test(file) ? read(file)?.match(pattern) : null;
      if (!list) continue;
      const named = new Set(split(list[1]).filter(Boolean));
      const missing = [...guarded].filter((tool) => !named.has(tool));
      const extra = [...named].filter((tool) => !guarded.has(tool));
      if (missing.length > 0) problems.push({ file, problem: `does not list ${sorted(missing)}, which ${claude} guards; in a client that ignores matchers the script would let these tools run without asking` });
      if (extra.length > 0) problems.push({ file, problem: `lists ${sorted(extra)}, which ${claude} does not guard; the script and the matchers have to name the same tools` });
    }
  }
  return problems;
}

// The tools a PreToolUse matcher names: its alternatives, when it is nothing but tool names,
// or else those of each group in it that is.
export function matcherTools(matcher) {
  const names = /^\^?\(?(?:\?:)?([A-Za-z0-9_]+(?:\|[A-Za-z0-9_]+)*)\)?\$?$/;
  const whole = matcher.match(names);
  if (whole) return whole[1].split('|');
  return [...matcher.matchAll(/\((?:\?:)?([A-Za-z0-9_]+(?:\|[A-Za-z0-9_]+)*)\)/g)].flatMap((group) => group[1].split('|'));
}

const parseJson = (text) => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};
const sorted = (set) => [...set].sort().join(', ');
const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

// Google Antigravity reads a plugin's hooks only from hooks.json at the plugin root, in a
// format of its own: { "<hook name>": { "PreToolUse": [{ "matcher", "hooks": [{ "command" }] }] } }
// (checked with its CLI 1.5.27). It names an MCP tool mcp_<plugin>_<server>_<tool> when
// it loads the tool up front, and calls every other one through call_mcp_tool. So the
// tools that the PreToolUse hooks of hooks/hooks.json guard have to be guarded there as
// well, under both names, and the scripts its commands run have to be in the plugin.
// Known follow-up: the format check below takes a root hooks.json whose only key is
// "hooks" for a Claude Code file. The portable hooks.json of Agent Plugins 1.1.0
// ($schema + hooks), which Antigravity reads while its enable-agent-plugins-spec flag is
// on, has that shape too. When that flag is on by default, accept the portable format
// here, and check its matchers the same way.
function antigravityProblems(dir, plugin, claude, guarded, read) {
  const problems = [];
  const file = `${dir}/hooks.json`;
  const text = read(file);
  if (text === null) {
    if (guarded.size > 0) problems.push({ file: claude, problem: `has PreToolUse hooks for ${sorted(guarded)}, and Google Antigravity does not run them: it reads plugin hooks only from ${file}, in its own format. Add that file, with a PreToolUse hook for the same tools` });
    return problems;
  }
  const hooks = parseJson(text);
  if (!isObject(hooks) || !Object.values(hooks).every(isObject) || (Object.keys(hooks).length === 1 && 'hooks' in hooks)) {
    problems.push({ file, problem: 'is not in the format of Google Antigravity, which maps a hook name to its events: { "<name>": { "PreToolUse": [{ "matcher": …, "hooks": [{ "command": … }] }] } }' });
    return problems;
  }
  const groups = Object.values(hooks).flatMap((hook) => (Array.isArray(hook.PreToolUse) ? hook.PreToolUse : []));
  const antigravity = new Set(groups.flatMap((group) => matcherTools(group?.matcher ?? '')));
  const missing = [...guarded].filter((tool) => !antigravity.has(tool));
  const extra = [...antigravity].filter((tool) => !guarded.has(tool));
  if (missing.length > 0) problems.push({ file, problem: `does not guard ${sorted(missing)}, which ${claude} guards; Google Antigravity would run these tools without the hook` });
  if (extra.length > 0) problems.push({ file, problem: `guards ${sorted(extra)}, which ${claude} does not; the clients have to run the same hooks` });
  const matchers = groups.map((group) => group?.matcher ?? '').map((matcher) => {
    if (matcher === '' || matcher === '*') return /^/;
    try {
      return new RegExp(`^(?:${matcher})$`);
    } catch {
      problems.push({ file, problem: `has the matcher ${JSON.stringify(matcher)}, which is not a regular expression, so it never matches` });
      return null;
    }
  }).filter(Boolean);
  const config = parseJson(read(`${dir}/mcp_config.json`) ?? read(`${dir}/mcp.json`) ?? '{}');
  const servers = Object.keys(isObject(config?.mcpServers) ? config.mcpServers : {});
  // Antigravity calls every lazily loaded MCP tool, whichever the server, as call_mcp_tool.
  if (guarded.size > 0 && !matchers.some((matcher) => matcher.test('call_mcp_tool'))) {
    problems.push({ file, problem: `has no PreToolUse matcher for call_mcp_tool, the name under which Google Antigravity calls ${sorted(guarded)} when it loads them lazily, as it does by default` });
  }
  for (const tool of [...guarded].filter((tool) => antigravity.has(tool))) {
    const unmatched = servers.map((server) => `mcp_${plugin}_${server}_${tool}`).filter((name) => !matchers.some((matcher) => matcher.test(name)));
    if (unmatched.length > 0) problems.push({ file, problem: `has no PreToolUse matcher for ${unmatched.join(' or ')}, the name${unmatched.length > 1 ? 's' : ''} Google Antigravity gives ${tool}` });
  }
  // A path from the plugin folder: ./x, or "${PLUGIN_ROOT:-.}/x" ($PLUGIN_ROOT is set for a
  // plugin's hook commands since Antigravity CLI 1.5.3).
  for (const command of groups.flatMap((group) => (Array.isArray(group?.hooks) ? group.hooks : [])).map((handler) => handler?.command ?? '')) {
    for (const [, path] of command.matchAll(/(?:^|\s)"?(?:\.|\$PLUGIN_ROOT|\$\{PLUGIN_ROOT(?::-\.)?\})\/([^\s"]+)/g)) {
      if (read(`${dir}/${path}`) === null) problems.push({ file, problem: `runs ./${path}, which is not in the plugin; Google Antigravity runs a plugin's hooks in its folder` });
    }
  }
  return problems;
}

// Plugins that have a Claude Code manifest and no root plugin.json to build it from. An
// import that copies a plugin's old layout over the new one would leave it like that, and
// x927 leaves such a plugin alone without a word.
export function withoutSource(root, only = ours) {
  const all = files(root);
  return all
    .filter((file) => file.endsWith('/.claude-plugin/plugin.json') && only(file))
    .map((file) => file.slice(0, -'/.claude-plugin/plugin.json'.length))
    .filter((dir) => !all.includes(`${dir}/plugin.json`));
}

// Plugins whose root plugin.json builds no Tessl manifest. Every plugin is published to the
// Tessl registry, and the publish reads that manifest. x927 writes it for a plugin whose
// plugin.json has extensions["io.github.ai-ecoverse.x927"].targets.tessl with a name.
export function withoutTessl(root, only = ours) {
  return files(root)
    .filter((file) => /^plugins\/(?:[^/]+\/)*plugin\.json$/.test(file) && !/\/\.[^/]+\/plugin\.json$/.test(file) && only(file))
    .filter((file) => {
      try {
        const source = JSON.parse(readFileSync(join(root, file), 'utf8'));
        if (!/agent-plugins\.org\/schemas\//.test(source.$schema ?? '')) return false;
        return typeof source.extensions?.['io.github.ai-ecoverse.x927']?.targets?.tessl?.name !== 'string';
      } catch {
        return false; // x927 reports a manifest that can't be read
      }
    })
    .map((file) => file.slice(0, -'/plugin.json'.length));
}

function main() {
  const root = process.cwd();
  const rule = process.argv[2];
  if (rule === 'codeowners') {
    const file = join(root, '.github', 'CODEOWNERS');
    if (!existsSync(file)) {
      console.log('::error::CODEOWNERS file not found at .github/CODEOWNERS');
      process.exit(1);
    }
    const missing = uncoveredPlugins(root, readFileSync(file, 'utf8'));
    for (const path of missing) console.log(`::error file=.github/CODEOWNERS::${path} is not covered in CODEOWNERS`);
    console.log(missing.length === 0 ? 'All plugin directories are covered in CODEOWNERS.' : `${missing.length} plugin directories are not covered in CODEOWNERS.`);
    process.exit(missing.length === 0 ? 0 : 1);
  }
  if (rule === 'license') {
    const all = licenses(root);
    const missing = all.filter(({ ok }) => !ok);
    summary(['## License Field Check', '', ...table(['Skill', 'Status'], all.map(({ file, ok }) => [file, ok ? '✅ Pass' : '❌ Missing']))]);
    for (const { file } of missing) console.log(`::error file=${file}::SKILL.md has no license field in its frontmatter`);
    console.log(missing.length === 0 ? 'All SKILL.md files have a license field.' : `${missing.length} SKILL.md files have no license field.`);
    process.exit(missing.length === 0 ? 0 : 1);
  }
  if (rule === 'hooks') {
    const problems = hookProblems(root);
    for (const { file, problem } of problems) console.log(`::error file=${file}::${file} ${problem}`);
    console.log(problems.length === 0 ? 'Every plugin has its hooks where Claude Code, GitHub Copilot CLI and Google Antigravity look for them.' : `${problems.length} problem(s) with where plugins keep their hooks.`);
    process.exit(problems.length === 0 ? 0 : 1);
  }
  if (rule === 'source') {
    const missing = withoutSource(root);
    for (const dir of missing) console.log(`::error file=${dir}/.claude-plugin/plugin.json::${dir} has no root plugin.json. The manifests are built from that file: add it (npx x927 init ${dir} writes one from the manifests that are there).`);
    console.log(missing.length === 0 ? 'Every plugin has a root plugin.json.' : `${missing.length} plugin(s) have no root plugin.json.`);
    const unpublished = withoutTessl(root);
    for (const dir of unpublished) console.log(`::error file=${dir}/plugin.json::${dir} has no Tessl target. Every plugin is published to the Tessl registry: add "tessl": { "name": "adobe/<plugin name>", "private": false } under extensions["io.github.ai-ecoverse.x927"].targets in its plugin.json.`);
    console.log(unpublished.length === 0 ? 'Every plugin has a Tessl target.' : `${unpublished.length} plugin(s) have no Tessl target.`);
    process.exit(missing.length === 0 && unpublished.length === 0 ? 0 : 1);
  }
  console.error('usage: check-plugins.mjs codeowners|license|hooks|source');
  process.exit(2);
}

if (isMain(import.meta.url)) main();
