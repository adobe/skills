# Adobe for Developers

Search the [developer.adobe.com](https://developer.adobe.com/) docs. Manage [Adobe Developer Console](https://developer.adobe.com/console) projects, workspaces, APIs, and credentials. Create and test I/O Events registrations and subscriber defined filters. Set up, create, deploy, and troubleshoot App Builder apps with the Adobe I/O CLI.

The plugin connects to the hosted Adobe for Developers MCP server at `https://adp-connector.adobe.io/mcp`. On first use, your client opens an Adobe IMS sign-in.

## Install

### Claude Code

```bash
/plugin marketplace add adobe/skills
/plugin install adobe-for-developers@adobe-skills
```

### GitHub Copilot CLI

```bash
copilot plugin marketplace add adobe/skills
copilot plugin install adobe-for-developers@adobe-skills
```

### Google Antigravity

```bash
agy plugin install https://github.com/adobe/skills/tree/main/plugins/adobe-for-developers
```

## What it includes

| Component | Path | Purpose |
| --------- | ---- | ------- |
| MCP server | [`.mcp.json`](.mcp.json), [`mcp_config.json`](mcp_config.json) for Antigravity | Registers the hosted `adobe-for-developers` MCP server |
| Skills | [`skills/`](skills/) | Guided App Builder, Developer Console, I/O Events, and documentation flows |
| Approval hook | [`hooks/`](hooks/), [`hooks.json`](hooks.json) for Antigravity | Asks before destructive tools or Developer Terms acceptance run (Claude Code, Copilot CLI, Antigravity) |

| Skill | Use it to |
| ----- | --------- |
| `app-builder-setup` | Check and prepare local tooling, CLI sign-in, organization, and Developer Terms |
| `app-builder-create-app` | Scaffold an App Builder app or UI extension, build it, and run it locally |
| `app-builder-deploy` | Deploy to Stage or Production with target checks, approval, and action verification |
| `app-builder-troubleshoot` | Diagnose local failures and deployed action runs using redacted logs |
| `dev-console-context` | Browse orgs, projects, workspaces, and credentials, and keep track of the current context |
| `dev-console-create-project` | Create a Developer Console project, either a default one or an App Builder template project |
| `dev-console-subscribe-api` | Find an API, create a credential, choose a product profile, and subscribe the API |
| `dev-console-unsubscribe-api` | Remove an API from a credential |
| `io-events-registration` | Create, update, enable or disable, delete, trace, and debug event registrations |
| `io-events-filtering` | Manage subscriber-defined filters and send or inspect sample events |
| `search-adobe-developer-docs` | Answer questions from Adobe developer documentation |

## What the server's tools can do

The hosted MCP server acts on your Adobe account with the permissions you already have. Its tools can:

- **Read:** search Adobe developer documentation; list your organizations, projects, workspaces, credentials, API subscriptions, and event registrations; view a credential's client secrets.
- **Create and change:** create projects, credentials, event registrations, and subscriber filters; add or remove APIs on a credential; update projects, event registrations, subscriber filters, and enterprise credentials; accept the Adobe Developer Terms of Use on your behalf.
- **Send:** post a sample event to a webhook URL you registered.
- **Delete:** projects, workspaces, credentials, event registrations, and subscriber filters. Deletions cannot be undone.

The server's tools cannot make payments or publish content, and they cannot reach anything your account cannot already access. The App Builder skills deploy apps with the Adobe I/O CLI on your machine, not through the server's tools, and a deploy to Production needs your explicit confirmation.

## Destructive-tool approvals

Tools that delete resources, edit projects, update credentials or event configuration, or change API subscriptions ask for your approval before they run. Deletions cannot be undone; configuration changes have no automatic undo. Accepting the Adobe Developer Terms also requires explicit agreement.
In Claude Code and GitHub Copilot CLI, the plugin's `PreToolUse` hook asks even when a tool is on an allow list. In Google Antigravity it does too, with the limits below.

## Google Antigravity: partial support

`agy plugin install` registers the MCP server from [`mcp_config.json`](mcp_config.json) and loads the hook from [`hooks.json`](hooks.json). `agy plugin import claude` brings both as well. Use Antigravity CLI 1.5.27 or later, the version this was checked with: 1.5.27 fixed a `force_ask` from a hook being silently allowed on tools without static permission resources.

- **4 of the 15 guarded tools load.** Antigravity names a tool `mcp_adobe-for-developers_adobe-for-developers_<tool>`, and a tool name can have at most 64 characters, so a tool whose own name is longer than 18 characters does not load at all. These load, and the hook asks before them: `delete_credential`, `delete_project`, `delete_workspace`, `edit_project`. These don't load, so the agent can't call them in Antigravity: `accept_developer_terms`, `delete_event_registration`, `delete_subscriber_filter`, `patch_event_registration`, `subscribe_admin_enterprise_credential_to_services`, `subscribe_credential_to_services`, `unsubscribe_admin_enterprise_credential_from_service`, `unsubscribe_credential_from_service`, `update_admin_enterprise_credential`, `update_event_registration`, `update_subscriber_filter`. The same holds for every other tool of the server with a name over 18 characters.
- **Not checked in a signed-in session.** The hook loads (`loaded 1 named hooks`), but no tool call has gone through it yet: the input it reads (`toolCall.name`, and `ServerName` and `ToolName` for `call_mcp_tool`), its `force_ask` answer and the folder it runs in come from Antigravity's docs and logs.
- **Every lazily loaded MCP call runs the hook**, whichever server it goes to: Antigravity calls them all as `call_mcp_tool`. For other servers the hook gives no decision, and your rules and Antigravity's defaults apply. If the hook script can't run, for example because the plugin's `hooks/` folder is missing or damaged, its fallback asks before every such call, also for tools on "Always Allow", until you reinstall or remove the plugin. That is on purpose: a guard that can't run must not let a deletion through. The command finds the script through `PLUGIN_ROOT`, which Antigravity sets for a plugin's hooks, so a different working directory does not cause it.
- **The hook asks when it can't read a call for certain**, for example when a tool or key name is written with a `\u` escape, or when `ServerName` or `ToolName` appears twice, as it would with a decoy inside `Arguments`.
- **`enable-agent-plugins-spec`.** While this Antigravity flag is on (it is off by default), Antigravity reads `mcp.json` and ignores `mcp_config.json` and `hooks.json`: the server is there and the hook is not.

## App Builder requirements

The four App Builder skills run local helper scripts and the Adobe I/O CLI on the machine holding the app code. They require Node.js 20 or newer and Adobe I/O CLI 11.1.0 or newer; `app-builder-setup` checks these before offering fixes. The CLI sign-in is separate from the connector's sign-in. These workflows need local command execution, not just access to the hosted MCP server.
