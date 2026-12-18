# Tooling readiness for a Workfront app

Run this check at project start, before implementation. Reuse an existing tool that provides the capability; a particular package is not mandatory. Report **available / missing / blocked**, what was actually checked, and the next step. A manifest entry or installed package alone does not establish a working connection.

| Capability | What it enables | Safe check | Missing / blocked |
|---|---|---|---|
| Browser automation | See and interact with the real app; inspect screenshots, layout, refresh and approved saves | Discover the session’s browser tools, list tabs or open an approved local test page | Offer Playwright MCP using npm’s `npx` launcher below, or the operator’s approved equivalent |
| Workfront/Planning data access | Inspect schema and test data rather than guess endpoints or permissions | Discover the Workfront MCP tools; make a scoped, approved read-only check after sign-in | Connect Adobe’s hosted Workfront MCP server through the harness’s MCP configuration; see below |
| App Builder CLI | Scaffold, build and—only when approved—deploy the app | `node --version`, `aio --version`; then confirm the selected environment/org with read-only Console discovery | Reuse compatible Node first; offer `npm install -g @adobe/aio-cli` under that Node installation; machine/bootstrap steps live in `appbuilder-project-init` |

## Setup is always a separate approval

Explain the tool’s access before asking: a browser tool can see the signed-in pages; a data connector can act with the user’s permissions; the CLI can create/deploy remote resources. **Ask before each install, configuration edit, or enable action**, including upgrades. Do not pipe downloaded scripts into a shell, disable browser security globally, or grant blanket tool permissions.

For browser automation, the [official Playwright MCP setup](https://github.com/microsoft/playwright-mcp#readme) uses npm’s launcher:

```sh
npx @playwright/mcp@latest
```

This can download and execute a package; do not run it before approval. In the harness’s supported MCP configuration, the server command is `npx` with argument `@playwright/mcp@latest`. Show the exact proposed configuration and scope before editing it. After enabling/reloading, discover the exposed browser tools and make a real check; merely running `--help` is not browser verification. Use an isolated test profile where possible; leave SSO/MFA credential entry to the operator.

The Workfront MCP is a **hosted** server, so nothing is installed for it. Follow Adobe’s [Configure the Adobe Workfront MCP server](https://experienceleague.adobe.com/en/docs/workfront/using/ai-in-workfront/workfront-mcp-server/configure-workfront-mcp-server): add `https://mcp.workfront.adobe.com/mcp/v1/workfront` as an HTTP MCP server in the harness’s supported configuration, and the operator signs in with their Adobe ID and picks the intended Workfront instance (one instance per connection). If the client cannot complete OAuth dynamic client registration, that page’s fallback launches it through npm: `npx -y mcp-remote https://mcp.workfront.adobe.com/mcp/v1/workfront`, which needs the same approval as any `npx` package. Use the documented URL and steps; do not invent another server URL, package or harness command.

Name the prerequisites an operator may need an admin for: a Workfront administrator enables MCP server access (write tools are off by default), an enterprise AI platform’s admin may need to allow the connector, the instance must use Adobe IMS, and Planning needs a package that includes it. After connecting, list the Workfront tools now exposed and make a read-only check. Do not substitute static or guessed Planning endpoints while the MCP is unavailable.

For the CLI, ask before `npm install -g @adobe/aio-cli`; after approval, verify commands actually work, not only the version string. If a command requires Adobe sign-in or legal acceptance, stop for the human to complete it. Never print tokens, client secrets or credential-bearing callback URLs in chat, logs or screenshots. Do not ask the builder to paste them.

## Use the tools after setup

- **Prototype / UI change:** open and inspect the running view and screenshot (`workfront-ui-extension`).
- **Data wiring:** confirm the schema and endpoint through the connector; exercise safe reads, then only approved test writes (`workfront-actions`).
- **Deploy:** check the selected org/workspace/namespace without exposing secrets, ask to deploy, then inspect the hosted Workfront view (`workfront-local-testing`).

If a needed tool remains missing, explain which verification is blocked. Do not report the stage verified, install silently or offload automatable UI navigation to the builder. Work that does not depend on the missing tool may continue with the limitation recorded.
