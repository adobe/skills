---
name: workfront-actions
description: "Use when writing or fixing the server-side code of a Workfront App Builder extension — the Adobe I/O Runtime action the React SPA calls to do work the browser can't. Reach for this whenever the user is: structuring or editing action code; deciding what shape an action returns so the frontend can tell success from failure (the {data,error} body); passing the IMS token through and calling an external API from the backend so credentials never reach the browser; calling Workfront's own Public API v21 (search/count, bulk PUT with the updates param, custom DE: field filters); calling Workfront Planning or another Adobe service; or troubleshooting why a deployed action can't read secrets (process.env is empty once deployed — inputs flow .env → config inputs → params). Also covers CommonJS-only structure, require-adobe-auth, and registering actions in app.config.yaml / ext.config.yaml. For generic non-Workfront action templates and SDKs see appbuilder-action-scaffolder."
license: Apache-2.0
---

# Workfront Runtime actions

Actions are the **back end** — small functions Adobe runs in its cloud on demand ("serverless"; Adobe I/O Runtime, built on OpenWhisk). The front end (SPA, see `workfront-ui-extension`) calls them via `actionWebInvoke`; they hold the credentials and call external APIs. **The browser must never call Workfront/Adobe APIs directly** — use the action. The SPA forwards the host-provided short-lived user token; long-lived service credentials stay server-side. Never persist or log either token or secret values.

> For generic action *patterns and templates* (webhook receiver, database CRUD, custom event provider, journaling consumer, large-payload redirect, action sequence, Asset Compute worker) and the App Builder SDKs (State/Files/Events/DB), use **`appbuilder-action-scaffolder`**. This skill is the **Workfront-specific** layer: the `{data,error}` contract, IMS passthrough, and Workfront's own Public API.

## Anatomy

```
actions/<name>/index.js     # exports main(params)
```

- **CommonJS only** — export your function as `exports.main`. (App Builder supports only CommonJS, not ES Modules.)
- Register every action in `app.config.yaml`, or in an extension's `ext.config.yaml` (which compiles into `app.config.yaml`), following the OpenWhisk wskdeploy YAML spec.

```js
async function main (params) {
  // ...
  return { statusCode: 200, body: { data, error: null } }
}
exports.main = main
```

## Response shape

Always return `{ data, error }` in the body; the UI checks `error` before using `data`.

```js
return { statusCode: 400, body: { data: null, error: 'missing parameter(s) ...' } }
```

## Auth & inputs

- For **interactive** Workfront/Planning reads and writes, recommend **user-token pass-through by default**: forward the signed-in user’s IMS token from `sharedContext`, through the action, to the downstream API. Ask early whether edits must respect each user’s permissions and keep that requirement in README/HANDOFF; token forwarding is not replaced by a custom client-side permission table.
- **Server-to-server is the exception** for background work with no user present. Calls use the **technical account**’s permissions and history attribution, not the viewer’s; the account is **not automatically an admin**, but elevated grants can expose data or permit changes a viewer cannot make. Explain that consequence when it is chosen, and require least-privilege access; never use it as a fallback after a user-token `401`/`403`.
- Example: “Users must only edit what they can edit in Workfront.” → use each user’s token, verify one permitted and one denied edit on approved test data, and check history attribution. A disabled button alone does not enforce authorization. Report an untested permission path instead of claiming it works.
- **`require-adobe-auth` is a per-action choice, *off* by default** (the platform default) — decide deliberately, don't blanket-enable it. When `true`, Adobe validates the user's IMS token at the gateway before your code runs.
  - Turn it **on** when the action itself is the security boundary (privileged work, or nothing downstream authorizes the caller).
  - Leave it **off** when the downstream API enforces its own authorization — e.g. the action just forwards the user's `imsToken` to Workfront/Planning, which rejects bad tokens — or unless explicitly asked to enable it.
- The UI passes `imsToken` (→ `Authorization: Bearer …`) and the Workfront instance URL as **params**; never hardcode them.
- **The IMS org id is in the shared context at `auth.imsOrgID`** (capital `ID` — not `imsOrgId`/`imsOrg`; that casing trap costs hours). The front end reads `sharedContext.get('auth').imsOrgID` and passes it down; the action uses `params.imsOrgId` / the `x-gw-ims-org-id` header. Two traps: (1) **reject the strings `"undefined"`/`"null"`/empty** — an empty front-end value becomes the header string `"undefined"` (→ `401 "Org Id undefined is not in the list of user org Ids"`); (2) with `require-adobe-auth: true` the gateway validates the org header *before* your code runs.
- **Inputs flow `.env` → action `inputs` (in config) → `params`. Do NOT read `process.env` at runtime.** Under `aio app dev` actions run in-process, so `process.env` may *appear* to work locally but will be empty once deployed. Wire keys/secrets as `inputs` and read them from `params`.

## Calling external APIs (the pattern)

For any API — Workfront, Planning, Adobe services:

1. Receive `imsToken` plus any `apiKey` / IDs as `params`.
2. `fetch` the **public** REST endpoint with `Authorization: Bearer <imsToken>` (add `x-api-key` / `x-gw-ims-org-id` where required).
3. Map the result to `{ data, error }`. Never log the token.

- **Workfront Planning** → **verify the Workfront MCP is connected, then fetch the v2 endpoint reference and data from it** (details in `references/integrations.md`); if it isn't connected, stop and tell the user to connect the Workfront MCP before continuing. **Other Adobe services** → `references/integrations.md`. Confirm endpoints from the live source rather than guessing.

## Workfront Public API v21.0

Workfront's own REST API — the `/attask/api/v21.0` layer. Call it from an action (never from the SPA).

- **wfClient / base URL:** `{workFrontInstanceUrl}/attask/api/v21.0{path}` — a single version constant. `workFrontInstanceUrl` and `imsToken` arrive as **params** (never hardcoded).
- **Search / count** objects (projects, tasks, issues) via the documented query params; map the response into `{ data, error }`.
- **Custom `DE:` fields** need `{field}_Mod=notblank` on search/count, or they are silently omitted from results.
- **Bulk update** with `PUT /{obj}?updates=[...]` (the `updates` array in the query string) — **chunk** requests to stay under the ~8 KB URL-length limit; fall back to per-record `PUT /{obj}/{ID}` when a chunk is still too long.
- Wrap the calls in a small `wfFetch` helper; register the action in `app.config.yaml`; the SPA reaches it via `actionWebInvoke` only.

## Planning-native data design

When asked for audit/history, permissions or controlled vocabularies, recommend **Planning-native features first**, then check their **limitations** against the requirement:

| Request | Native starting point | Do not build by default |
|---|---|---|
| “Who changed this record?” | Record **history**: field changes, attribution and timestamps. Confirm supported fields/retention; it is not a universal compliance audit log. | A duplicate transaction/audit table. |
| “Only permitted users may edit.” | Native workspace/record-type/record **sharing** and inherited permissions; check field restrictions where needed. Let the API authorize the user token. | A custom permission table pretending to replace Planning authorization. |
| “Use the same category list everywhere.” | Connected **taxonomy** record types for reusable entities/relationships; inspect existing types before creating another. | A shadow category table disconnected from the source records. |

A separate store can be justified for **cross-app analytics**, data Planning **does not hold**, or a named requirement native features cannot meet. Explain ownership, synchronization and access controls before choosing it; it must not bypass source permissions. Consult the connected Workfront **MCP** for the current schema/API before implementing; do not infer endpoints from these product capabilities. Product sources and restrictions: [references/integrations.md](references/integrations.md).

## Date payload contract

Separate the **UI input**, **API payload**, and **localized display**. For a timestamp field, parse an explicit format with a known timezone (or a structured date/time input), validate the calendar date and offset, then send **ISO-8601 UTC with `Z`** to Planning. Never pass a display string to an API or rely on `new Date('25/12/2026')`.

Example: user input `25/12/2026 15:30` with format `dd/MM/yyyy HH:mm` and timezone `Europe/London` → payload value `2026-12-25T15:30:00.000Z`. It is an instant; a different timezone can display a different clock time. Reject impossible or DST-ambiguous values unless the user disambiguates them; do not silently roll dates forward.

For **date-only** fields, preserve the calendar day: `2026-12-25` is not automatically UTC midnight. Confirm the field’s accepted representation through the Workfront **MCP** and follow that contract rather than inventing a Planning payload shape. Return a clear `{ data: null, error }` on validation/API failure; never report “saved” without checking the response and reading the value back. UI behavior lives in `workfront-ui-extension`; locale/timezone checks in `workfront-local-testing`.

## Time budget

The action the SPA calls via `actionWebInvoke` is a **web action**, so it's bound by Adobe I/O Runtime's **60 s cap** on web/blocking actions — raising `limits.timeout` doesn't lift it (full limits table in `appbuilder-action-scaffolder`). So don't fetch or process a big dataset in one call: page Workfront **search** and **chunk** bulk-PUT work across multiple `actionWebInvoke` calls (see *Workfront Public API v21.0* above), and show partial progress from the UI. A user-facing timeout is a *candidate* action-timeout, but can equally be a slow CDN/static load, cold start, or downstream API — check `aio app logs` before concluding.

## Add a new action

1. `aio app add action` (or hand-create `actions/<name>/index.js`).
2. Register it in `app.config.yaml` / `ext.config.yaml` with a **`runtime` kind** (e.g. `runtime: nodejs:20`) and its `inputs`; set `require-adobe-auth` per the Auth & inputs rule above. **`runtime` is mandatory** — deploy fails with *`Invalid or missing property "runtime"`* without it (and, when `require-adobe-auth` is on, the same error fires on the generated `__secured_<action>` wrapper).
3. Expose its URL to the SPA (the UI reads injected action URLs — never hardcodes them). See `workfront-ui-extension`.
4. Add tests under `test/actions/`; run `aio app test`. View logs with `aio app logs` (command catalog: `appbuilder-workfront` → `references/commands.md`).
5. Deploy with `aio app deploy`. A ready-to-edit starting point is in `assets/action-boilerplate.js`.
