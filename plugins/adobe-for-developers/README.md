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

## What it includes

| Component | Path | Purpose |
| --------- | ---- | ------- |
| MCP server | [`.mcp.json`](.mcp.json) | Registers the hosted `adobe-for-developers` MCP server |
| Skills | [`skills/`](skills/) | Guided App Builder, Developer Console, I/O Events, and documentation flows |
| Approval hook | [`hooks/`](hooks/) | Asks before destructive tools or Developer Terms acceptance run (Claude Code, Copilot CLI) |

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
In Claude Code and GitHub Copilot CLI, the plugin's `PreToolUse` hook asks even when a tool is on an allow list.

## App Builder requirements

The four App Builder skills run local helper scripts and the Adobe I/O CLI on the machine holding the app code. They require Node.js 20 or newer and Adobe I/O CLI 11.1.0 or newer; `app-builder-setup` checks these before offering fixes. The CLI sign-in is separate from the connector's sign-in. These workflows need local command execution, not just access to the hosted MCP server.
