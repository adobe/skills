import { test } from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import { hasLicense, hookProblems, licenses, matcherTools, uncoveredPlugins, withoutSource, withoutTessl } from './check-plugins.mjs';
import { SCRIPTS, run, tree } from './lib/testing.mjs';

const TREE = {
  'plugins/a/.claude-plugin/plugin.json': '{}',
  'plugins/a/skills/one/SKILL.md': '---\nname: one\nlicense: Apache-2.0\n---\nbody\n',
  'plugins/product/b/.claude-plugin/plugin.json': '{}',
  'plugins/product/b/skills/two/SKILL.md': '---\nname: two\n---\nlicense: only in the body\n',
  'plugins/product/bb/.claude-plugin/plugin.json': '{}',
};

test('a plugin is covered by a line that starts with its path and a slash or white space', (t) => {
  const root = tree(t, TREE);
  assert.deepEqual(uncoveredPlugins(root, '*  @admin\n/plugins/a/  @x\n/plugins/product/b @y\n/plugins/product/bb\t@z\n'), []);
  assert.deepEqual(uncoveredPlugins(root, '*  @admin\n# /plugins/a/ @x\n/plugins/product/bb/ @z\n'), ['/plugins/a', '/plugins/product/b']);
});

test('a plugin that has only its root plugin.json yet needs a CODEOWNERS line too, and is counted once when it has both', (t) => {
  const root = tree(t, {
    'plugins/new/plugin.json': '{}',
    'plugins/both/plugin.json': '{}',
    'plugins/both/.claude-plugin/plugin.json': '{}',
    'plugins/both/.tessl-plugin/plugin.json': '{}',
  });
  assert.deepEqual(uncoveredPlugins(root, '/plugins/both/ @x\n'), ['/plugins/new']);
  assert.deepEqual(uncoveredPlugins(root, ''), ['/plugins/both', '/plugins/new']);
});

test('a license field counts only in the frontmatter', (t) => {
  assert.equal(hasLicense('---\nname: x\nlicense: Apache-2.0\n---\n'), true);
  assert.equal(hasLicense('---\nname: x\n---\nlicense: Apache-2.0\n'), false);
  assert.equal(hasLicense('no frontmatter\nlicense: Apache-2.0\n'), false);
  assert.deepEqual(licenses(tree(t, TREE)), [
    { file: 'plugins/a/skills/one/SKILL.md', ok: true },
    { file: 'plugins/product/b/skills/two/SKILL.md', ok: false },
  ]);
});

test('the commands fail with an annotation per violation, and pass on a clean tree', (t) => {
  const root = tree(t, { ...TREE, '.github/CODEOWNERS': '/plugins/a/ @x\n/plugins/product/bb/ @z\n' });
  const owners = run(t, 'check-plugins.mjs', ['codeowners'], { cwd: root });
  assert.equal(owners.status, 1);
  assert.match(owners.stdout, /::error file=\.github\/CODEOWNERS::\/plugins\/product\/b is not covered/);
  const license = run(t, 'check-plugins.mjs', ['license'], { cwd: root });
  assert.equal(license.status, 1);
  assert.match(license.stdout, /::error file=plugins\/product\/b\/skills\/two\/SKILL\.md::/);
  assert.match(license.summary, /\| plugins\/a\/skills\/one\/SKILL\.md \| ✅ Pass \|/);

  const clean = tree(t, { 'plugins/a/.claude-plugin/plugin.json': '{}', 'plugins/a/skills/one/SKILL.md': TREE['plugins/a/skills/one/SKILL.md'], '.github/CODEOWNERS': '/plugins/a/ @x\n' });
  assert.equal(run(t, 'check-plugins.mjs', ['codeowners'], { cwd: clean }).status, 0);
  assert.equal(run(t, 'check-plugins.mjs', ['license'], { cwd: clean }).status, 0);
});

test('without a CODEOWNERS file the codeowners check fails', (t) => {
  const result = run(t, 'check-plugins.mjs', ['codeowners'], { cwd: tree(t, TREE) });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /CODEOWNERS file not found/);
});

test('a plugin with a root plugin.json keeps its hooks where Claude Code and Copilot CLI both look, the same in both', (t) => {
  const SCHEMA = '"$schema":"https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"';
  const root = tree(t, {
    'plugins/both/plugin.json': `{${SCHEMA},"name":"both"}`,
    'plugins/both/hooks/hooks.json': '{"hooks":{}}',
    'plugins/both/com.github.copilot/hooks/hooks.json': '{"hooks":{}}',
    'plugins/none/plugin.json': `{${SCHEMA},"name":"none"}`,
    'plugins/claude-only/plugin.json': `{${SCHEMA},"name":"claude-only"}`,
    'plugins/claude-only/hooks/hooks.json': '{"hooks":{}}',
    'plugins/copilot-only/plugin.json': `{${SCHEMA},"name":"copilot-only"}`,
    'plugins/copilot-only/com.github.copilot/hooks/hooks.json': '{"hooks":{}}',
    'plugins/drift/plugin.json': `{${SCHEMA},"name":"drift"}`,
    'plugins/drift/hooks/hooks.json': '{"hooks":{"PreToolUse":[]}}',
    'plugins/drift/com.github.copilot/hooks/hooks.json': '{"hooks":{}}',
    'plugins/inline/plugin.json': `{${SCHEMA},"name":"inline","extensions":{"io.github.ai-ecoverse.x927":{"targets":{"claude":{"hooks":{}}}}}}`,
    // without a root plugin.json, Copilot CLI reads hooks/hooks.json itself
    'plugins/legacy/.claude-plugin/plugin.json': '{"name":"legacy"}',
    'plugins/legacy/hooks/hooks.json': '{"hooks":{}}',
  });
  assert.deepEqual(hookProblems(root).map(({ file, problem }) => `${file}: ${problem.split(';')[0].slice(0, 40)}`), [
    'plugins/claude-only/hooks/hooks.json: GitHub Copilot CLI does not read this fi',
    'plugins/copilot-only/com.github.copilot/hooks/hooks.json: Claude Code does not read this file',
    'plugins/drift/com.github.copilot/hooks/hooks.json: differs from plugins/drift/hooks/hooks.j',
    'plugins/inline/plugin.json: has hooks inline for Claude Code only',
  ]);
  const result = run(t, 'check-plugins.mjs', ['hooks'], { cwd: root });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /::error file=plugins\/drift\/com\.github\.copilot\/hooks\/hooks\.json::/);
});

test('a plugin with a Claude Code manifest and no root plugin.json is found', (t) => {
  const root = tree(t, {
    'plugins/a/plugin.json': '{}',
    'plugins/a/.claude-plugin/plugin.json': '{}',
    'plugins/product/b/.claude-plugin/plugin.json': '{}',
  });
  assert.deepEqual(withoutSource(root), ['plugins/product/b']);
  const result = run(t, 'check-plugins.mjs', ['source'], { cwd: root });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /::error file=plugins\/product\/b\/\.claude-plugin\/plugin\.json::plugins\/product\/b has no root plugin\.json/);
});

test('a plugin whose plugin.json has no Tessl target is found: every plugin is published to the Tessl registry', (t) => {
  const source = (targets) => JSON.stringify({ $schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json', name: 'p', extensions: { 'io.github.ai-ecoverse.x927': { targets } } });
  const root = tree(t, {
    'plugins/published/plugin.json': source({ claude: {}, tessl: { name: 'adobe/published' } }),
    'plugins/product/claude-only/plugin.json': source({ claude: {} }),
    'plugins/nameless/plugin.json': source({ claude: {}, tessl: {} }),
    // not a plugin's source: a generated manifest, and a plugin.json of another kind
    'plugins/published/.tessl-plugin/plugin.json': '{}',
    'plugins/published/skills/s/assets/plugin.json': '{"name":"an asset"}',
  });
  assert.deepEqual(withoutTessl(root), ['plugins/nameless', 'plugins/product/claude-only']);
  const result = run(t, 'check-plugins.mjs', ['source'], { cwd: root });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /::error file=plugins\/product\/claude-only\/plugin\.json::plugins\/product\/claude-only has no Tessl target/);
  assert.match(result.stdout, /Every plugin has a root plugin\.json\./);
  assert.match(result.stdout, /2 plugin\(s\) have no Tessl target\./);
});

test('the tools a matcher names are its alternatives, or those of its groups of plain names', () => {
  assert.deepEqual(matcherTools('Write|Edit'), ['Write', 'Edit']);
  assert.deepEqual(matcherTools('^(?:mcp__.*[Aa]dobe.*__|adobe-)(delete_project|edit_project)$'), ['delete_project', 'edit_project']);
  assert.deepEqual(matcherTools('^(?:call_mcp_tool|mcp_.*[Aa]dobe.*_(?:delete_project|edit_project))$'), ['delete_project', 'edit_project']);
  assert.deepEqual(matcherTools('.*'), []);
});

test('the tools that PreToolUse hooks guard are guarded in the root hooks.json for Google Antigravity too, under both of its names', (t) => {
  const SCHEMA = '"$schema":"https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"';
  const claude = (tools) => JSON.stringify({ hooks: { PreToolUse: [{ matcher: `^(?:mcp__.*__)(${tools})$`, hooks: [{ type: 'command', command: 'sh x' }] }] } });
  const antigravity = (matcher, command = 'sh ./hooks/guard.sh antigravity') => JSON.stringify({ guard: { PreToolUse: [{ matcher, hooks: [{ command }] }] } });
  const plugin = (name, files) => Object.fromEntries(Object.entries({
    'plugin.json': `{${SCHEMA},"name":"${name}"}`,
    'mcp.json': '{"mcpServers":{"srv":{"url":"https://example.com/mcp"}}}',
    'hooks/guard.sh': '',
    ...files,
  }).map(([path, content]) => [`plugins/${name}/${path}`, content]));
  const both = (name, tools, root) => plugin(name, { 'hooks/hooks.json': claude(tools), 'com.github.copilot/hooks/hooks.json': claude(tools), ...(root === undefined ? {} : { 'hooks.json': root }) });
  const root = tree(t, {
    ...both('good', 'del|edit', antigravity('^(?:call_mcp_tool|mcp_good_.*_(?:del|edit))$')),
    ...both('absent', 'del'),
    ...both('fewer', 'del|edit', antigravity('^(?:call_mcp_tool|mcp_fewer_.*_(?:del))$')),
    ...both('more', 'del', antigravity('^(?:call_mcp_tool|mcp_more_.*_(?:del|drop))$')),
    // one problem for the missing call_mcp_tool, not one for each tool
    ...both('lazy', 'del|edit', antigravity('^(?:mcp_lazy_.*_(?:del|edit))$')),
    ...both('claude-format', 'del', claude('del')),
    ...both('no-script', 'del', antigravity('^(?:call_mcp_tool|mcp_no-script_.*_(?:del))$', 'sh ./hooks/missing.sh antigravity')),
    ...both('root-script', 'del', antigravity('^(?:call_mcp_tool|mcp_root-script_.*_(?:del))$', 'sh "${PLUGIN_ROOT:-.}/hooks/gone.sh" antigravity || sh "${PLUGIN_ROOT:-.}/hooks/guard.sh"')),
    // hooks without PreToolUse, as aem-project-management has, need no root hooks.json
    ...plugin('lifecycle', { 'hooks/hooks.json': '{"hooks":{"Stop":[{"hooks":[{"command":"node x"}]}]}}', 'com.github.copilot/hooks/hooks.json': '{"hooks":{"Stop":[{"hooks":[{"command":"node x"}]}]}}' }),
  });
  assert.deepEqual(hookProblems(root).map(({ file, problem }) => `${file}: ${problem.slice(0, 60)}`), [
    'plugins/absent/hooks/hooks.json: has PreToolUse hooks for del, and Google Antigravity does no',
    'plugins/claude-format/hooks.json: is not in the format of Google Antigravity, which maps a hoo',
    'plugins/fewer/hooks.json: does not guard edit, which plugins/fewer/hooks/hooks.json gu',
    'plugins/lazy/hooks.json: has no PreToolUse matcher for call_mcp_tool, the name under ',
    'plugins/more/hooks.json: guards drop, which plugins/more/hooks/hooks.json does not; t',
    'plugins/no-script/hooks.json: runs ./hooks/missing.sh, which is not in the plugin; Google ',
    'plugins/root-script/hooks.json: runs ./hooks/gone.sh, which is not in the plugin; Google Ant',
  ]);
  const result = run(t, 'check-plugins.mjs', ['hooks'], { cwd: root });
  assert.equal(result.status, 1);
  assert.match(result.stdout, /::error file=plugins\/absent\/hooks\/hooks\.json::/);
});

test('the tool lists of hook scripts name the tools that the PreToolUse matchers guard', (t) => {
  const SCHEMA = '"$schema":"https://agent-plugins.org/schemas/1.0.0/plugin.schema.json"';
  const hooks = JSON.stringify({ hooks: { PreToolUse: [{ matcher: '^(?:mcp__.*__)(del|edit)$', hooks: [{ command: 'sh x' }] }] } });
  const plugin = (name, sh, ps1) => ({
    [`plugins/${name}/plugin.json`]: `{${SCHEMA},"name":"${name}"}`,
    [`plugins/${name}/hooks/hooks.json`]: hooks,
    [`plugins/${name}/com.github.copilot/hooks/hooks.json`]: hooks,
    [`plugins/${name}/hooks.json`]: JSON.stringify({ guard: { PreToolUse: [{ matcher: `^(?:call_mcp_tool|mcp_${name}_.*_(?:del|edit))$`, hooks: [{ command: 'true' }] }] } }),
    [`plugins/${name}/hooks/guard.sh`]: `#!/bin/sh\nDESTRUCTIVE_TOOLS="${sh}"\n`,
    [`plugins/${name}/hooks/guard.ps1`]: `$destructiveTools = @(\n  ${ps1.map((tool) => `'${tool}'`).join(',\n  ')}\n)\n`,
  });
  const root = tree(t, {
    ...plugin('same', 'edit del', ['del', 'edit']),
    ...plugin('sh-fewer', 'del', ['del', 'edit']),
    ...plugin('ps1-more', 'del edit', ['del', 'edit', 'drop']),
    // a script without such a list is left alone
    'plugins/plain/plugin.json': `{${SCHEMA},"name":"plain"}`,
    'plugins/plain/hooks/other.sh': 'echo hi\n',
  });
  assert.deepEqual(hookProblems(root).map(({ file, problem }) => `${file}: ${problem.slice(0, 40)}`), [
    'plugins/ps1-more/hooks/guard.ps1: lists drop, which plugins/ps1-more/hooks',
    'plugins/sh-fewer/hooks/guard.sh: does not list edit, which plugins/sh-few',
  ]);
});

test('the root hooks.json of adobe-for-developers guards what its hooks/hooks.json guards', () => {
  assert.deepEqual(hookProblems(join(SCRIPTS, '..')).filter(({ file }) => file.startsWith('plugins/adobe-for-developers/')), []);
});
