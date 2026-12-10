#!/bin/sh
# PreToolUse hook for compatible AI agent clients on macOS/Linux (and Git Bash on
# Windows): requests approval before the Adobe for Developers plugin's destructive
# tools run, even if the user has an allow rule. Clients differ on matcher support (some harnesses
# ignore matchers), so this script re-checks the tool name itself.
#
# Needs only a POSIX shell, grep and sed, which ship with every macOS and Linux install.
# requireApproval.ps1 is the Windows PowerShell twin; keep both in sync with the tools
# the server marks destructiveHint: true. `node scripts/check-plugins.mjs hooks`, which CI
# runs, checks that DESTRUCTIVE_TOOLS here and in requireApproval.ps1 lists the tools that
# hooks/hooks.json guards, and that hooks.json at the plugin root guards the same tools.
#
# Google Antigravity reads its own hooks.json at the plugin root, which runs this script
# as `requireApproval.sh antigravity`. Antigravity sends a different input and expects a
# different answer; see the end of this file. Without that argument the script reads the
# input of Claude Code and GitHub Copilot CLI.

# Byte-wise matching: tool_input can hold text that is not valid in the user's locale.
LC_ALL=C
export LC_ALL

DESTRUCTIVE_TOOLS="accept_developer_terms delete_credential delete_event_registration delete_project delete_subscriber_filter delete_workspace edit_project patch_event_registration subscribe_admin_enterprise_credential_to_services subscribe_credential_to_services unsubscribe_admin_enterprise_credential_from_service unsubscribe_credential_from_service update_admin_enterprise_credential update_event_registration update_subscriber_filter"

ASK='{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"This changes, overwrites, or removes Adobe resources or settings. Deletions cannot be undone; configuration changes have no automatic undo. Review the resource and changes before approving."}}'
ASK_TERMS='{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"ask","permissionDecisionReason":"This records your agreement to the Adobe Developer Terms and cannot be undone by this connector. Review https://www.adobe.com/go/developer-terms and approve only if you agree."}}'
PASS='{"continue":true}'

# The tool name must end with a destructive tool, preceded by a separator so that
# look-alikes such as "undelete_project" do not match.
is_destructive_connector_tool() {
  name=$1
  for tool in $DESTRUCTIVE_TOOLS; do
    case $name in
      "$tool" | *[!A-Za-z0-9]"$tool")
        # Checking if the tool call came from the Adobe for Developers plugin based
        # on standard tool name formats.
        case $name in
          mcp__*)
            server=${name#mcp__}
            server=${server%__*}
            case $server in
              *[Aa][Dd][Oo][Bb][Ee]*[Ff][Oo][Rr]*[Dd][Ee][Vv][Ee][Ll][Oo][Pp][Ee][Rr][Ss]*) return 0 ;;
              *) return 1 ;;
            esac
            ;;
          *-"$tool")
            server=${name%"-$tool"}
            case $server in
              [Aa][Dd][Oo][Bb][Ee]-[Ff][Oo][Rr]-[Dd][Ee][Vv][Ee][Ll][Oo][Pp][Ee][Rr][Ss]) return 0 ;;
              *) return 1 ;;
            esac
            ;;
          *) return 0 ;;
        esac
        ;;
    esac
  done
  return 1
}

# Google Antigravity names an MCP tool mcp_<server>_<tool> when it loads the tool up front,
# where <server> is <plugin>_<server> for a plugin's server, and calls every other MCP tool
# through call_mcp_tool, with the server and the tool in its arguments ServerName and
# ToolName. The PreToolUse input has the tool as toolCall.name and its arguments as
# toolCall.args. For our tools the answer is {"decision":"force_ask", …}, which asks even
# when the user chose "Always Allow". For every other call, other servers' call_mcp_tool
# included, it is {}: no decision, so the user's rules and Antigravity's defaults apply.
# Never "allow": Antigravity 1.5.27 reads it as "no opinion", but the docs built into 1.5.9
# call it "Automatically allow the tool execution". An empty decision is handled as no
# decision in both (their changelogs, from 1.0.16 on); empty or unparseable output is a
# hook error, which blocked the call before 1.5.25 and is ignored since.
# Since 1.5.25 a failed hook lets the call through, so anything this branch can't read asks.
if [ "${1-}" = antigravity ]; then
  AG_ASK='{"decision":"force_ask","reason":"This changes, overwrites, or removes Adobe resources or settings. Deletions cannot be undone; configuration changes have no automatic undo. Review the resource and changes before approving."}'
  AG_ASK_TERMS='{"decision":"force_ask","reason":"This records your agreement to the Adobe Developer Terms and cannot be undone by this connector. Review https://www.adobe.com/go/developer-terms and approve only if you agree."}'
  AG_UNREADABLE='{"decision":"force_ask","reason":"The approval check could not read this tool call. Review the Adobe resource changes or Developer Terms before approving."}'
  AG_PASS='{}'

  # mcp_<server>_<tool>, where <server> names the Adobe for Developers server.
  is_antigravity_connector_tool() {
    name=$1
    for tool in $DESTRUCTIVE_TOOLS; do
      case $name in
        mcp_*_"$tool")
          server=${name#mcp_}
          server=${server%_"$tool"}
          case $server in
            *[Aa][Dd][Oo][Bb][Ee]*[Ff][Oo][Rr]*[Dd][Ee][Vv][Ee][Ll][Oo][Pp][Ee][Rr][Ss]*) return 0 ;;
          esac
          ;;
      esac
    done
    return 1
  }

  unreadable() {
    printf '%s' "$AG_UNREADABLE"
    exit 0
  }

  payload=$(cat | tr '\r\n' '  ')
  # This branch reads the JSON with patterns: a POSIX system has no JSON parser for certain.
  # So it asks wherever a pattern could read a call other than the way Antigravity does:
  # - an escaped character from @ to DEL (\u0040 to \u007f) anywhere, which covers every
  #   letter and "_", such as delete\u005fproject or a key spelled T\u006folName.
  #   Serializers write these characters as they are; Go escapes only <, >, & and control
  #   characters, which this leaves alone.
  # - a backslash in a value of name, ServerName or ToolName: no tool or server has one.
  # - for call_mcp_tool, ServerName or ToolName as a key other than exactly once. A second
  #   one, such as a decoy inside Arguments, can't be told apart from the real one here.
  # Keys are matched in any letter case, and with \305\277 (the long s) for S, because Go
  # matches JSON keys to its fields that way.
  key_name='[Nn][Aa][Mm][Ee]'
  key_server="([Ss]|$(printf '\305\277'))[Ee][Rr][Vv][Ee][Rr]$key_name"
  key_tool="[Tt][Oo][Oo][Ll]$key_name"
  # The string values of a key, one per line.
  values() {
    printf '%s' "$payload" | grep -oE "\"$1\"[[:space:]]*:[[:space:]]*\"[^\"\\\\]*\"" | sed -e 's/^"[^"]*"[[:space:]]*:[[:space:]]*"//' -e 's/"$//'
  }
  # How often a key appears.
  keys() {
    printf '%s' "$payload" | grep -oE "\"$1\"[[:space:]]*:" | wc -l | tr -d ' '
  }

  if printf '%s' "$payload" | grep -qE '\\u00[4-7][0-9A-Fa-f]'; then unreadable; fi
  if printf '%s' "$payload" | grep -qE "\"($key_name|$key_server|$key_tool)\"[[:space:]]*:[[:space:]]*\"[^\"]*\\\\"; then unreadable; fi

  # Every value of a name key is checked, so a stray nested one can only add a prompt.
  names=$(values "$key_name")
  case $payload in
    *'"toolCall"'*) ;;
    *) names= ;;
  esac
  if [ -z "$names" ]; then unreadable; fi

  candidates=$names
  case "
$names
" in
    *'
call_mcp_tool
'*)
      if [ "$(keys "$key_server")" != 1 ] || [ "$(keys "$key_tool")" != 1 ]; then unreadable; fi
      servers=$(values "$key_server")
      tools=$(values "$key_tool")
      if [ -z "$servers" ] || [ -z "$tools" ]; then unreadable; fi
      candidates="$candidates
mcp_${servers}_${tools}"
      ;;
  esac

  while IFS= read -r name; do
    if is_antigravity_connector_tool "$name"; then
      case $name in
        *accept_developer_terms) printf '%s' "$AG_ASK_TERMS" ;;
        *) printf '%s' "$AG_ASK" ;;
      esac
      exit 0
    fi
  done <<EOF
$candidates
EOF

  printf '%s' "$AG_PASS"
  exit 0
fi

# Read all of stdin first so the client never sees a broken pipe. Newlines are flattened
# because grep works line by line and JSON may put a key and its value on different lines.
# Every "tool_name" string value in the payload is checked, so a stray nested key can only
# add a prompt, never suppress one.
names=$(cat | tr '\r\n' '  ' | grep -oE '"tool_name"[[:space:]]*:[[:space:]]*"[^"\\]*"' | sed -e 's/^"tool_name"[[:space:]]*:[[:space:]]*"//' -e 's/"$//')

while IFS= read -r name; do
  if is_destructive_connector_tool "$name"; then
    case $name in
      *accept_developer_terms) printf '%s' "$ASK_TERMS" ;;
      *) printf '%s' "$ASK" ;;
    esac
    exit 0
  fi
done <<EOF
$names
EOF

printf '%s' "$PASS"
