// The approval hook of adobe-for-developers (plugins/adobe-for-developers/hooks/): what
// requireApproval.sh, and requireApproval.ps1 where PowerShell is installed, answer to the
// input of each client. Claude Code and GitHub Copilot CLI send "tool_name"; Google
// Antigravity runs the scripts with the argument antigravity and sends toolCall.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { copyFileSync, mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCRIPTS, tree } from './lib/testing.mjs';

const PLUGIN = join(SCRIPTS, '..', 'plugins', 'adobe-for-developers');
const SH = join(PLUGIN, 'hooks', 'requireApproval.sh');
const PS1 = join(PLUGIN, 'hooks', 'requireApproval.ps1');
const PWSH = ['pwsh', 'powershell'].find((bin) => spawnSync(bin, ['-NoProfile', '-Command', 'exit 0']).status === 0);

const ASK = 'This changes, overwrites, or removes Adobe resources or settings. Deletions cannot be undone; configuration changes have no automatic undo. Review the resource and changes before approving.';
const TERMS = 'This records your agreement to the Adobe Developer Terms and cannot be undone by this connector. Review https://www.adobe.com/go/developer-terms and approve only if you agree.';
const UNREADABLE = 'The approval check could not read this tool call. Review the Adobe resource changes or Developer Terms before approving.';
const claudeAsk = (reason) => JSON.stringify({ hookSpecificOutput: { hookEventName: 'PreToolUse', permissionDecision: 'ask', permissionDecisionReason: reason } });
const forceAsk = (reason) => JSON.stringify({ decision: 'force_ask', reason });
const PASS = '{"continue":true}';
// No decision: Antigravity leaves the call to the user's rules and its defaults.
const NONE = '{}';

const SERVER = 'adobe-for-developers_adobe-for-developers';
// What Antigravity sends on stdin: a lazily loaded MCP tool goes through call_mcp_tool.
const lazy = (server, tool) => JSON.stringify({
  toolCall: { id: 'toolu_01', name: 'call_mcp_tool', args: { ServerName: server, ToolName: tool, Arguments: { projectId: 'p1' } } },
  stepIdx: 3,
  hookEventName: 'PreToolUse',
  cwd: '/workspace',
  conversationId: 'c1',
});
const eager = (name) => JSON.stringify({ toolCall: { id: 'toolu_02', name, args: { projectId: 'p1' } }, stepIdx: 4, hookEventName: 'PreToolUse' });

const CASES = [
  // Claude Code and GitHub Copilot CLI: unchanged.
  ['claude: a deletion', [], '{"tool_name":"mcp__plugin_adobe-for-developers_adobe-for-developers__delete_project","tool_input":{}}', claudeAsk(ASK)],
  ['claude: the Developer Terms', [], '{"tool_name":"mcp__adobe-for-developers__accept_developer_terms"}', claudeAsk(TERMS)],
  ['copilot: a deletion', [], '{"tool_name":"adobe-for-developers-delete_workspace"}', claudeAsk(ASK)],
  ['claude: a look-alike', [], '{"tool_name":"mcp__adobe-for-developers__undelete_project"}', PASS],
  ['claude: another server', [], '{"tool_name":"mcp__github__delete_project"}', PASS],
  ['claude: a key and its value on different lines', [], '{\n  "tool_name":\n    "mcp__adobe-for-developers__edit_project"\n}', claudeAsk(ASK)],
  ['claude: input that is not JSON', [], 'not json', PASS],
  // Google Antigravity.
  ['antigravity: call_mcp_tool, a deletion', ['antigravity'], lazy(SERVER, 'delete_project'), forceAsk(ASK)],
  ['antigravity: call_mcp_tool, the server without the plugin', ['antigravity'], lazy('adobe-for-developers', 'unsubscribe_credential_from_service'), forceAsk(ASK)],
  ['antigravity: call_mcp_tool, the Developer Terms', ['antigravity'], lazy(SERVER, 'accept_developer_terms'), forceAsk(TERMS)],
  ['antigravity: call_mcp_tool, a tool that changes nothing', ['antigravity'], lazy(SERVER, 'list_projects'), NONE],
  ['antigravity: call_mcp_tool, a look-alike', ['antigravity'], lazy(SERVER, 'undelete_project'), NONE],
  ['antigravity: call_mcp_tool, another server', ['antigravity'], lazy('github', 'delete_project'), NONE],
  ['antigravity: an eager tool, a deletion', ['antigravity'], eager(`mcp_${SERVER}_delete_workspace`), forceAsk(ASK)],
  ['antigravity: an eager tool of a server added by hand', ['antigravity'], eager('mcp_adobe-for-developers_edit_project'), forceAsk(ASK)],
  ['antigravity: an eager tool, the Developer Terms', ['antigravity'], eager(`mcp_${SERVER}_accept_developer_terms`), forceAsk(TERMS)],
  ['antigravity: an eager tool of another server', ['antigravity'], eager('mcp_github_delete_project'), NONE],
  ['antigravity: a tool that is not an MCP tool', ['antigravity'], eager('run_command'), NONE],
  ['antigravity: pretty-printed input', ['antigravity'], JSON.stringify(JSON.parse(lazy(SERVER, 'delete_credential')), null, 2), forceAsk(ASK)],
  // Antigravity allows a call when a hook fails, so input that can't be read asks.
  ['antigravity: input that is not JSON', ['antigravity'], 'not json', forceAsk(UNREADABLE)],
  ['antigravity: no input', ['antigravity'], '', forceAsk(UNREADABLE)],
  ['antigravity: the input of Claude Code', ['antigravity'], '{"tool_name":"mcp__adobe-for-developers__delete_project"}', forceAsk(UNREADABLE)],
  ['antigravity: call_mcp_tool without its server and tool', ['antigravity'], JSON.stringify({ toolCall: { name: 'call_mcp_tool', args: {} } }), forceAsk(UNREADABLE)],
  ['antigravity: a tool name with an escape in it', ['antigravity'], '{"toolCall":{"name":"mcp_adobe\\"x_delete_project"}}', forceAsk(UNREADABLE)],
];

const run = (bin, args, input, options = {}) => spawnSync(bin, args, { input, encoding: 'utf8', ...options });

for (const [name, args, input, expected] of CASES) {
  test(`requireApproval.sh, ${name}`, () => {
    const result = run('sh', [SH, ...args], input);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected);
  });
  test(`requireApproval.ps1, ${name}`, { skip: PWSH ? false : 'PowerShell is not installed' }, () => {
    const result = run(PWSH, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS1, ...args], input);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout, expected);
  });
}

// A call the hook doesn't guard gets no decision, never "allow": the docs built into
// Antigravity 1.5.9 read allow as "Automatically allow the tool execution".
const OTHERS = [
  lazy('github', 'delete_project'),
  lazy('github', 'list_repos'),
  lazy('adobe-for-developers_other', 'list_projects'),
  lazy(SERVER, 'list_projects'),
  eager('mcp_github_delete_project'),
  eager('run_command'),
];
for (const [label, bin, args] of [['requireApproval.sh', 'sh', [SH]], ['requireApproval.ps1', PWSH, ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', PS1]]]) {
  test(`${label} prints no decision, and never allow, for calls of other servers and tools it doesn't guard`, { skip: bin ? false : 'PowerShell is not installed' }, () => {
    for (const input of OTHERS) {
      const result = run(bin, [...args, 'antigravity'], input);
      assert.equal(result.status, 0, result.stderr);
      assert.doesNotMatch(result.stdout, /allow/i, input);
      assert.equal(JSON.parse(result.stdout).decision, undefined, input);
    }
  });
}

// The command of the root hooks.json, as Antigravity runs it: through sh -c, in the
// plugin's folder.
const command = JSON.parse(readFileSync(join(PLUGIN, 'hooks.json'), 'utf8'))['adobe-for-developers-approval'].PreToolUse[0].hooks[0].command;

test('the command of the root hooks.json runs requireApproval.sh from the plugin folder', () => {
  const result = run('sh', ['-c', command], lazy(SERVER, 'delete_project'), { cwd: PLUGIN });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, forceAsk(ASK));
});

test('the command of the root hooks.json asks when its script is missing', (t) => {
  const dir = tree(t);
  copyFileSync(join(PLUGIN, 'hooks.json'), join(dir, 'hooks.json'));
  mkdirSync(join(dir, 'hooks'));
  // Without PowerShell on the PATH, the last fallback answers.
  const result = run('sh', ['-c', command], lazy(SERVER, 'delete_project'), { cwd: dir, env: { PATH: '/usr/bin:/bin' } });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(JSON.parse(result.stdout).decision, 'force_ask');
});
