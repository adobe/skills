---
name: appbuilder-workfront
description: "Use when orienting, onboarding, or planning before a concrete task — the entry point for building a customized Workfront UI on Adobe App Builder. Reach for this whenever the user has just installed the app-builder skills and asks what they do or what to do next; is new to Workfront UI extensions and asking where to start; describes a Workfront customization idea and asks how to build it; asks for the end-to-end roadmap (set up → build → test → deploy → publish); asks how the React/Spectrum SPA, the Runtime actions and the Workfront extension points fit together; or wants the app’s tools in Coworker. Routes each stage to its skill: workfront-ui-extension (SPA + extension points), workfront-actions (Runtime actions + Workfront Public API v21), workfront-local-testing (previewing a build inside Workfront); machine setup and aio app init live in appbuilder-project-init. Skip it and go straight to the matching sub-skill when the user already has one specific task."
license: Apache-2.0
---

# Workfront UI extensions on App Builder

A customized Workfront UI, built as an **App Builder** app. It has two halves:

- a **front end** — the screens the user sees. Built with React/Spectrum (Adobe's UI toolkit); in App Builder terms it's the **SPA** ("single-page app"). → `workfront-ui-extension`
- a **back end** — small functions that run in Adobe's cloud (**Runtime actions**; "serverless" = you write the function, Adobe runs it, no server to manage). They hold the credentials and call the Workfront / Planning / Adobe APIs. → `workfront-actions`

The front end plugs into Workfront at fixed spots called **extension points**: a **Main Menu** button, an item in an object's **left panel**, or a **widget** embedded inside a custom form.

## First conversation

When someone has **just installed** these skills, or asks "what now?" without an app in mind, orient them before any setup. Keep the reply short (about 200 words) and do not open with install or login commands:

1. One sentence on what the skills do: they build apps that run **inside Workfront** (or other Adobe App Builder apps) from a plain-language description, and the agent asks before anything that changes their systems.
2. Ask: **what should the app do**, is it for **Workfront or another Adobe product**, and are they comfortable running commands in a terminal?
3. Offer three first messages they can copy, for example:
   - "Build a Main Menu page in Workfront that shows my overdue tasks, read-only."
   - "Add a panel on Projects that lists each task with its status and owner."
   - "I have an HTML prototype in prototype.html. Turn it into a Workfront app."
4. Name what usually needs **someone else**: App Builder access with the **Developer role** in their company's Adobe org (their Adobe admin), and a **Workfront admin** to register the app and place it in a layout template.

Then wait for their answer. Once they describe an app, continue with the roadmap, model and tooling guidance below. A non-Workfront App Builder app goes to `appbuilder-project-init`.

## Delivery roadmap → which skill

For a **new app request**, before setup commands or implementation, show a short numbered roadmap based on the stages below: what happens, why it matters, and the skill/reference handling it. Include the governance stages even when the user asks only to "build the app". Mark existing work complete; agree the intended stopping point (local preview, deployed test app, or published app) rather than silently treating deployment as delivery. State the current and next stage with this initial roadmap.

Surface prerequisites up front: Developer Console/App Builder access, the intended org/workspace, required APIs and credentials (never ask for secret values in chat), and an admin who can register a deployed app in **Extension Manager**, enable it and place it in a **layout template's Main Menu**. Local override testing is an alternative, not a requirement to register or publish. Route the exact steps to `workfront-local-testing`.

| Stage | What happens and why | Skill / reference |
|-------|----------------------|-------------------|
| 1. Prototype | Review the proposed UI or existing prototype so the app has an agreed purpose and screens. | `workfront-ui-extension` |
| 2. Set up + scaffold | Confirm access, Node 20, `@adobe/aio-cli`, sign-in, IMS org and Stage/Production workspace; create the project and run `aio app init` with **`@adobe/workfront-ui-ext-tpl`** so the app has a configured home. | `appbuilder-project-init`; `references/commands.md` |
| 3. Permissions + SSO | Establish who may view/edit and how the existing sign-in supplies identity, so the app respects user access without a custom login. | `workfront-actions`; `workfront-ui-extension` |
| 4. Build + agree the UI | Map the prototype’s named regions to Spectrum components and data, build with fixtures, and confirm the layout before wiring Runtime actions to avoid expensive rework. | `workfront-ui-extension` → Prototype agreement |
| 5. Connect data + refresh | Wire Runtime actions to Workfront/Planning; agree manual refresh or polling and expected data freshness, so users know how current the view is. | `workfront-actions` |
| 6. Test in Workfront | Use `aio app dev` + `extensionOverride`, or a deployed BYO app, to check the UI, data, permissions and refresh in the host before delivery. Deploy a test build first if choosing BYO. | `workfront-local-testing` |
| 7. Deploy | Deploy and check the Stage build, then Production when approved, so the hosted app no longer depends on a local server. | `references/commands.md`; `workfront-local-testing` |
| 8. Make available + approve | Choose BYO registration/enabling in Extension Manager or the Production publish/approval route below; arrange layout-template Main Menu placement so the intended users can find the app. A local preview is not a published app. | `workfront-local-testing`; publication guidance below |

After each completed step, report **Current stage** (completed or blocked, with the checkpoint reached) and **Next stage** (including any access/approval needed). Keep the agreed stopping point visible; at that point, name the remaining stages as not performed instead of claiming the app is published. Showing the roadmap does **not** authorize installs, deployment, registration/enabling, publishing or layout changes: ask before each of those actions.

> **Publishing** makes the app available to everyone in the IMS org without an `extensionOverride`. Deploy from the **Production** workspace (`aio app deploy`), then submit for approval in the Developer Console / App Builder distribution UI (guide: `https://developer.adobe.com/uix/docs/guides/publication/`). To use a deployed app in one org **without** approval, register its URL in Workfront's **Extension Manager (Bring Your Own extension)** instead — see `workfront-local-testing`. After deploy, the app's **direct link** is the Experience Cloud shell URL `…/workfront/custom-applications/<extensionId>/<menuRoute>` (not the bare CDN) — build and hand it over per `workfront-local-testing`.

> **Hit a wall?** A symptom → cause → fix table of the real gotchas (Node/`aio` errors, the Main Menu `id` trap, `401 Org Id undefined`, BYO testing, and more) is in [`references/troubleshooting.md`](references/troubleshooting.md). The full `aio` command catalog is in [`references/commands.md`](references/commands.md).

## Model selection

At project start, **once** and unprompted, recommend a **frontier-class** model for app creation and multi-file changes; name no model version or switching command. If you cannot detect the selected model, say so; never call it inadequate from a guess or switch a paid model without approval.

## Tooling readiness

Before building a new app, check **browser automation**, **Workfront/Planning data access**, and the **aio CLI**; report each as available, missing or blocked, with one line explaining what it enables. Discover the tools actually exposed to this session and use read-only checks, not package presence alone. For missing tools, offer the verified setup in [references/tooling.md](references/tooling.md); ask before each install or enable action. Do not silently skip later verification when a tool is unavailable. Reuse working tools rather than reinstall them.

## Decisions for business builders

Before data wiring, ask: **“Must every read and edit respect the signed-in user’s Workfront/Planning permissions?”** Record the answer as a requirement in the project’s README/HANDOFF, without personal data or credentials. Recommend user-token pass-through for interactive work (`workfront-actions`).

Workfront defaults for common architecture questions:

| Decision / example | Recommended default + consequence | Alternative + consequence |
|---|---|---|
| “Whose access should edits use?” | Signed-in user: access and history follow that person. | Technical account: all calls use its permissions and audit identity, not each viewer’s; reserve for unattended jobs and explain its actual access. |
| “Do we need our own audit or permission tables?” | Native Planning history/sharing: no duplicate audit or permission store to synchronize. | Separate store: justified only by a specific unsupported need; extra synchronization, security and retention work. See `workfront-actions` → Planning-native data design. |
| “Should the view poll or have Refresh?” | Manual Refresh + Last updated: fewer API calls; data is current only after refresh. | Polling: fresher data, but repeated calls/load and rate-limit risk; agree interval and pause when hidden. Avoid aggressive polling by default. |

Do not ask the builder to choose unexplained terms such as “OAuth versus S2S.” Carry their chosen consequences into the requirements; reopen the decision only when a new constraint changes it.

## Coworker tools (optional)

If the builder’s team uses Adobe CX Enterprise Coworker, offer some of the app’s operations as tools in Coworker chats too. Build them as a remote MCP server on Runtime (`appbuilder-project-init` → `@adobe/generator-app-remote-mcp-server-generic`) that calls Workfront with the caller’s token. In Coworker, **Customizations → User → Integrations → Add server** ([Connect a server](https://experienceleague.adobe.com/en/docs/coworker/content/chat/ui-guide)): connection type HTTP, authentication **Adobe IMS**. Coworker then sends the signed-in user’s IMS token; the action validates it and forwards it, so Workfront applies that user’s permissions (`workfront-actions` → Auth & inputs). Before offering it:

- Check that the token belongs to the expected IMS org, not only that it is valid. It carries no name or email; resolve the user through Workfront.
- Decide how write tools are confirmed: Coworker may call them without asking.
- Expect Coworker’s tool analysis to report the server could not be inspected: it sends no token. Real calls do.

Deploying the server and adding it to Coworker each need the builder’s approval.

## Plain-language glossary

| Term | In plain words |
|------|----------------|
| SPA / front end | The app screens the user sees inside Workfront. |
| Runtime action / "serverless" | A small function in Adobe's cloud that does the real work (fetching/saving data) and keeps credentials off the user's browser. |
| Extension point | A spot where your app appears in Workfront: the Main Menu, an object's left panel, or a custom-form widget. |
| Shared context | Info Workfront hands the app automatically — who's signed in, which object they're on, the instance URL. |
| `actionWebInvoke` | How the front end calls a back-end action. |
| IMS org | Your Adobe organization (identity / login). |
| Developer Console / workspace | Adobe's web admin where the project and its Production / Stage environments live. |
| Layout template | The Workfront admin setting that decides where an app actually shows up for users. |

## Invariants for the whole family

- **Auth comes from `sharedContext`** (`imsToken`, hostname) — Workfront hands the app the signed-in user and instance, so **never build a custom login**.
- **The browser never calls Workfront/Adobe APIs directly** — use a Runtime action via `actionWebInvoke`. Workfront supplies a short-lived IMS user token to the SPA for forwarding; keep long-lived service secrets server-side and never log or persist the user token. (The IMS org id is already in `sharedContext` at `auth.imsOrgID` — no WF call needed.)
- Actions are **CommonJS** (`exports.main`; not ESM); secrets/inputs flow `.env` → action `inputs` → `params`, and are **never** read from `process.env` at runtime.
- Node **20**. The default environment is **prod** (live); targeting **stage** (test) needs `AIO_CLI_ENV=stage` plus a re-login.
- Workfront Public API is **v21.0**; custom `DE:` fields need `{field}_Mod=notblank` on search/count.
