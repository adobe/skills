# PreToolUse hook for compatible AI agent clients on Windows: requests approval
# before the Adobe for Developers plugin's destructive tools run, even if
# allow-listed. Clients differ on matcher support (some harnesses ignore matchers),
# so this script re-checks the tool name itself.
#
# Needs only the Windows PowerShell 5.1 that ships with Windows. requireApproval.sh is
# the macOS/Linux twin; keep both in sync with the tools the server marks
# destructiveHint: true. `node scripts/check-plugins.mjs hooks`, which CI runs, checks that
# $destructiveTools here and DESTRUCTIVE_TOOLS in requireApproval.sh list the tools that
# hooks/hooks.json guards, and that hooks.json at the plugin root guards the same tools.
#
# Google Antigravity reads its own hooks.json at the plugin root, which runs this script
# with the argument antigravity. Antigravity sends a different input and expects a
# different answer; see the end of this file. Without that argument the script reads the
# input of Claude Code and GitHub Copilot CLI.
$antigravity = $args.Count -gt 0 -and $args[0] -eq 'antigravity'
$ErrorActionPreference = 'Stop'
# A failed approval check must not let a guarded operation proceed silently.
trap {
  if ($antigravity) {
    [Console]::Out.Write('{"decision":"force_ask","reason":"The approval check could not run. Review the Adobe resource changes or Developer Terms before approving."}')
  } else {
    [Console]::Out.Write('{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"The approval check could not run. Review the Adobe resource changes or Developer Terms before approving."}}')
  }
  exit 0
}

$destructiveTools = @(
  'accept_developer_terms',
  'delete_credential',
  'delete_event_registration',
  'delete_project',
  'delete_subscriber_filter',
  'delete_workspace',
  'edit_project',
  'patch_event_registration',
  'subscribe_admin_enterprise_credential_to_services',
  'subscribe_credential_to_services',
  'unsubscribe_admin_enterprise_credential_from_service',
  'unsubscribe_credential_from_service',
  'update_admin_enterprise_credential',
  'update_event_registration',
  'update_subscriber_filter'
)

$ask = '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"This changes, overwrites, or removes Adobe resources or settings. Deletions cannot be undone; configuration changes have no automatic undo. Review the resource and changes before approving."}}'
$askTerms = '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"This records your agreement to the Adobe Developer Terms and cannot be undone by this connector. Review https://www.adobe.com/go/developer-terms and approve only if you agree."}}'
$pass = '{"continue":true}'

# The tool name must end with a destructive tool, preceded by a separator so that
# look-alikes such as "undelete_project" do not match.
$toolSuffix = '(?:^|[^A-Za-z0-9])(?:' + ($destructiveTools -join '|') + ')\z'

function Test-DestructiveConnectorTool([string] $Name) {
  $suffixMatch = [regex]::Match($Name, $toolSuffix)
  if (-not $suffixMatch.Success) { return $false }
  # Checking if the tool call came from the Adobe for Developers plugin based on
  # standard tool name formats.
  if ($Name.StartsWith('mcp__', [System.StringComparison]::Ordinal)) {
    $end = $Name.LastIndexOf('__', [System.StringComparison]::Ordinal)
    $server = if ($end -gt 5) { $Name.Substring(5, $end - 5) } else { '' }
    return $server -match 'adobe.*for.*developers'
  }
  if ($suffixMatch.Value.StartsWith('-', [System.StringComparison]::Ordinal)) {
    $server = $Name.Substring(0, $Name.Length - $suffixMatch.Value.Length)
    return $server -ieq 'adobe-for-developers'
  }
  return $true
}

# Read stdin as UTF-8 so the client never sees a broken pipe. Every "tool_name" string
# value in the payload is checked, so a stray nested key can only add a prompt, never
# suppress one.
$reader = New-Object System.IO.StreamReader([Console]::OpenStandardInput(), (New-Object System.Text.UTF8Encoding($false)))
$payload = $reader.ReadToEnd()

# Google Antigravity names an MCP tool mcp_<server>_<tool> when it loads the tool up front,
# where <server> is <plugin>_<server> for a plugin's server, and calls every other MCP tool
# through call_mcp_tool, with the server and the tool in its arguments ServerName and
# ToolName. The PreToolUse input has the tool as toolCall.name and its arguments as
# toolCall.args. For our tools the answer is {"decision":"force_ask", ...}, which asks even
# when the user chose "Always Allow". For every other call, other servers' call_mcp_tool
# included, it is {}: no decision, so the user's rules and Antigravity's defaults apply.
# Never "allow": Antigravity 1.5.27 reads it as "no opinion", but the docs built into 1.5.9
# call it "Automatically allow the tool execution". An empty decision is handled as no
# decision in both (their changelogs, from 1.0.16 on); empty or unparseable output is a
# hook error, which blocked the call before 1.5.25 and is ignored since.
# Since 1.5.25 a failed hook lets the call through, so anything this branch can't read asks.
if ($antigravity) {
  $agAsk = '{"decision":"force_ask","reason":"This changes, overwrites, or removes Adobe resources or settings. Deletions cannot be undone; configuration changes have no automatic undo. Review the resource and changes before approving."}'
  $agAskTerms = '{"decision":"force_ask","reason":"This records your agreement to the Adobe Developer Terms and cannot be undone by this connector. Review https://www.adobe.com/go/developer-terms and approve only if you agree."}'
  $agUnreadable = '{"decision":"force_ask","reason":"The approval check could not read this tool call. Review the Adobe resource changes or Developer Terms before approving."}'
  $agPass = '{}'
  # mcp_<server>_<tool>, where <server> names the Adobe for Developers server.
  $agTool = '\Amcp_(.*)_(?:' + ($destructiveTools -join '|') + ')\z'
  # The same checks as in requireApproval.sh, so that both scripts answer alike, and then
  # ConvertFrom-Json, which ships with every PowerShell: what it reads at the place where
  # Antigravity reads the call is checked too. requireApproval.sh explains the checks. Keys
  # match in any letter case and with the long s for S, as Go matches them.
  $keyName = 'name'
  $keyServer = "(?:s|$([char] 0x17F))ervername"
  $keyTool = 'toolname'
  $values = {
    param([string] $Key)
    @([regex]::Matches($payload, '(?i)"' + $Key + '"\s*:\s*"([^"\\]*)"') | ForEach-Object { $_.Groups[1].Value })
  }
  $keys = { param([string] $Key) [regex]::Matches($payload, '(?i)"' + $Key + '"\s*:').Count }
  $unreadable = $payload -cmatch '\\u00[4-7][0-9A-Fa-f]' -or
    $payload -match ('(?i)"(?:' + $keyName + '|' + $keyServer + '|' + $keyTool + ')"\s*:\s*"[^"]*\\')
  $call = $null
  if (-not $unreadable) {
    try {
      $call = ($payload | ConvertFrom-Json).toolCall
    } catch {
      # Not JSON, or, in PowerShell 7, keys that differ only in letter case.
      $unreadable = $true
    }
  }
  $names = if ($payload -cmatch '"toolCall"') { & $values $keyName } else { @() }
  if ($unreadable -or $names.Count -eq 0 -or $call -isnot [pscustomobject] -or $call.name -isnot [string]) {
    [Console]::Out.Write($agUnreadable)
    exit 0
  }
  $candidates = @($names) + $call.name
  if ($candidates -ccontains 'call_mcp_tool') {
    $servers = @(& $values $keyServer)
    $tools = @(& $values $keyTool)
    if ((& $keys $keyServer) -ne 1 -or (& $keys $keyTool) -ne 1 -or $servers.Count -eq 0 -or $tools.Count -eq 0 -or
        $call.args.ServerName -isnot [string] -or $call.args.ToolName -isnot [string]) {
      [Console]::Out.Write($agUnreadable)
      exit 0
    }
    $candidates += "mcp_$($servers[0])_$($tools[0])"
    $candidates += "mcp_$($call.args.ServerName)_$($call.args.ToolName)"
  }
  foreach ($name in $candidates) {
    $toolMatch = [regex]::Match($name, $agTool)
    if ($toolMatch.Success -and $toolMatch.Groups[1].Value -match 'adobe.*for.*developers') {
      if ($name.EndsWith('accept_developer_terms', [System.StringComparison]::Ordinal)) {
        [Console]::Out.Write($agAskTerms)
      } else {
        [Console]::Out.Write($agAsk)
      }
      exit 0
    }
  }
  [Console]::Out.Write($agPass)
  exit 0
}

foreach ($match in [regex]::Matches($payload, '"tool_name"\s*:\s*"([^"\\]*)"')) {
  if (Test-DestructiveConnectorTool $match.Groups[1].Value) {
    if ($match.Groups[1].Value.EndsWith('accept_developer_terms', [System.StringComparison]::Ordinal)) {
      [Console]::Out.Write($askTerms)
    } else {
      [Console]::Out.Write($ask)
    }
    exit 0
  }
}

[Console]::Out.Write($pass)
exit 0
