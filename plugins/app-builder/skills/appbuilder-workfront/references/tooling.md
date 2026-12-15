# Tooling readiness for a Workfront app

Run this check at project start, before implementation. Reuse an existing tool that provides the capability; a particular package is not mandatory. Report **available / missing / blocked**, what was actually checked, and the next step. A manifest entry or installed package alone does not establish a working connection.

| Capability | What it enables | Safe check | Missing / blocked |
|---|---|---|---|
| Browser automation | See and interact with the real app; inspect screenshots, layout, refresh and approved saves | Discover the session’s browser tools, list tabs or open an approved local test page | Offer Playwright MCP using npm’s `npx` launcher below, or the operator’s approved equivalent |
| Workfront/Planning data access | Inspect schema and test data rather than guess endpoints or permissions | Discover the Workfront MCP tools; make a scoped, approved read-only check after sign-in | Enable the official Workfront connector through the harness’s supported integration flow; ask for the organization-approved connection instructions if absent |
| App Builder CLI | Scaffold, build and—only when approved—deploy the app | `node --version`, `aio --version`; then confirm the selected environment/org with read-only Console discovery | Reuse compatible Node first; offer `npm install -g @adobe/aio-cli` under that Node installation; machine/bootstrap steps live in `appbuilder-project-init` |

## Setup is always a separate approval

Explain the tool’s access before asking: a browser tool can see the signed-in pages; a data connector can act with the user’s permissions; the CLI can create/deploy remote resources. **Ask before each install, configuration edit, or enable action**, including upgrades. Do not pipe downloaded scripts into a shell, disable browser security globally, or grant blanket tool permissions.

For browser automation, the [official Playwright MCP setup](https://github.com/microsoft/playwright-mcp#readme) uses npm’s launcher:

```sh
npx @playwright/mcp@latest
```

This can download and execute a package; do not run it before approval. In the harness’s supported MCP configuration, the server command is `npx` with argument `@playwright/mcp@latest`. Show the exact proposed configuration and scope before editing it. After enabling/reloading, discover the exposed browser tools and make a real check; merely running `--help` is not browser verification. Use an isolated test profile where possible; leave SSO/MFA credential entry to the operator.

The Workfront MCP is a **hosted connector**, not a package we can invent an npm install for. Use the supported connector setup and sign-in; do not invent a server URL, npm package or harness command. If the connection instructions are unavailable, name that blocker and ask the operator/admin for them. Do not substitute static or guessed Planning endpoints when the MCP is unavailable. Package-manager installation applies to the actual local tools above, not to hosted services.

For the CLI, ask before `npm install -g @adobe/aio-cli`; after approval, verify commands actually work, not only the version string. If a command requires Adobe sign-in or legal acceptance, stop for the human to complete it. Never print tokens, client secrets or credential-bearing callback URLs in chat, logs or screenshots. Do not ask the builder to paste them.

## Use the tools after setup

- **Prototype / UI change:** open and inspect the running view and screenshot (`workfront-ui-extension`).
- **Data wiring:** confirm the schema and endpoint through the connector; exercise safe reads, then only approved test writes (`workfront-actions`).
- **Deploy:** check the selected org/workspace/namespace without exposing secrets, ask to deploy, then inspect the hosted Workfront view (`workfront-local-testing`).

If a needed tool remains missing, explain which verification is blocked. Do not report the stage verified, install silently or offload automatable UI navigation to the builder. Work that does not depend on the missing tool may continue with the limitation recorded.
