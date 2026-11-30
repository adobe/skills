---
name: extract
description: Crawl an existing website (capped, multi-page) and seed stardust/current/ with a design context (tokens, DESIGN.md and PRODUCT.md in design/), a per-page inventory, and the consolidated brand surface — the captured design system, palette, typography, motifs, and voice of the live site. Use when the user wants to analyze an existing site's design, extract or reverse-engineer its design system or brand, capture design tokens from a live site, import a website as the starting point for a redesign, capture the current state before a migration, or invokes `$stardust extract` (`/stardust:extract` in Claude Code). Trigger phrases include "analyze this site", "extract the design tokens", "capture the brand", "crawl the site", "reverse engineer the design". Not for scraping page data or content for its own sake (it captures design evidence, not datasets), and not for the redesign itself — extraction is descriptive; direction and prototyping happen downstream.
license: Apache-2.0
compatibility: Requires Node 22+, Playwright with Chromium resolvable from the project, and the impeccable skill (github.com/pbakaus/impeccable) installed alongside stardust.
metadata:
  version: "1.1.0"
---

# stardust:extract

Crawl an existing website, parse each page, extract the brand surface,
and produce a stardust-formatted snapshot of the current state under
`stardust/current/`. The output describes what the site **is**; later
sub-commands consume it to decide what it **should be**.

This skill is **descriptive**: it does not invent direction, it does not
critique, and it does not modify the live site. It writes only under
`stardust/current/` and updates `stardust/state.json`.

## Inputs

- `<url>` — required. The origin to crawl. Examples: `https://example.com`,
  `https://example.com/shop`. A path narrows the same-origin crawl to
  that subtree.
- `--cap <N>` — optional. Override the default 5-page cap.
- `--all` — optional. Lift the cap entirely; extract every
  discovered page after junk filtering. Equivalent to `--cap 0`.
  Use when the user spontaneously asks for a full crawl.
- `--pages <slug,slug,...>` — optional. Restrict the crawl to specific
  paths (slugs derived per `reference/ia-extraction.md`). Bypasses
  the cap.
- `--refresh <slug>` — optional. Re-extract one page that already exists
  in `state.json`.
- `--single` — optional. Equivalent to `--cap 1`. Useful for testing.
- `--wait <fast|medium|spec|auto>` — optional. Wait strategy per page.
  Default `medium`. See `reference/playwright-recipe.md` § Wait modes.
- `--no-junk-filter` — optional. Disable the default junk-page filter
  in discovery (see `reference/ia-extraction.md` § Filtering).
- `--no-consent-dismiss` — optional. Skip the pre-flight consent /
  cookie banner dismissal. Default is to dismiss.
- `--dynamics` — optional, **migration-bound**. Record per-page reach
  signals of the dynamic surface. Set by
  `prepare-migration`, `replica` and `migrate`'s safety net; never by a
  bare extract, `uplift` or `audit` — dynamics is a migration concern.
- `--concurrency <n>` — optional. Parallel browser contexts for the
  per-page capture loop. Default 4; sane range 4–8. See
  § Concurrency.
- `--brand-source <url>` — optional, repeatable. An additional
  **same-brand** origin whose brand surface enriches the primary
  extraction. See § Cross-site brand sources.
- `--design-source <url>` — optional. Design-donor origin. See
  § Cross-site brand sources.
- `--prep` — optional. Run in **migrate-prep mode**. See § Prep mode below.

Full text of the shortened flags: `reference/flags.md`.

## Setup

Run the master skill's setup procedure first
(`skills/stardust/SKILL.md` § Setup): impeccable dep check, context
loader, state read.

Additional checks for this sub-command:

1. **Playwright availability.** The extraction step needs a real
   browser. Detect Playwright in this order: a Playwright MCP server,
   then a project-importable `playwright` module. **The `npx
   playwright` probe is NOT sufficient** — it confirms the CLI
   (which resolves a global install) but the recipe and
   `scripts/crawl.mjs` load `playwright` through `browser.mjs`,
   and ESM module resolution does **not** honour a global install or
   `NODE_PATH` — the import throws `ERR_MODULE_NOT_FOUND` even where
   `npx playwright --version` succeeds. Verify the module is
   import-resolvable from the project root (probe:
   `node -e "import('playwright').then(()=>process.exit(0))"`); if it
   isn't, run `npm i -D playwright pixelmatch pngjs cheerio --legacy-peer-deps`
   (devDependencies, never `--no-save` — #125) or use the Playwright MCP
   server, before crawling. The
   `--legacy-peer-deps` flag is required on `aem-boilerplate` targets
   (their pinned `eslint@8` makes a plain `npm i` exit `ERESOLVE`
   before playwright is even considered). Don't trust the CLI
   probe alone.

   **Script location matters.** ESM resolves `import 'playwright'`
   from the *script's* directory and the plugin tree ships no
   `node_modules`: copy every script byte-identical into the project
   (`stardust/scripts/…`), the master skill's too (`../stardust/SKILL.md`
   § Setup, step 7), and run the copy.

   **Bundled crawler.** `skills/extract/scripts/crawl.mjs` is a
   runnable reference implementation of this whole sub-command.
   Prefer invoking it over
   hand-rolling a Playwright script per run; extend its in-page
   `capture()` to cover any recipe field it doesn't yet emit.
   What it covers, and why a `--no-save` install does not survive
   the pipeline: `reference/setup-detail.md`.
2. **Origin collision.** If `stardust/state.json` already records
   `site.originUrl` and the new `<url>` is a different origin, stop and
   ask before clobbering. Stardust does not silently mix two sites in
   one project.
   **Flow guard (migration asks only).** If the ask carries migration
   intent ("migrate", "to EDS", "re-platform", "1:1", "replica") and
   `stardust/state.json` exists — or is about to be created — without
   `flow`, hand back to the master skill § Two migration flows before
   crawling: the flow is chosen and stamped there, and a keep-design
   ask enters through `replica` (which invokes this skill with `--prep`
   itself). A bare `extract <url>` for a redesign, audit or uplift is
   unaffected. (Recorded: `extract` on a raw URL as the entry of a
   same-design migration; the agent then built its own importer beside
   `replica`.)
3. **Browser contexts.** Open a fresh `BrowserContext` per capture
   worker (§ Concurrency; default 4). Run the **consent dismissal
   pre-flight** per `reference/playwright-recipe.md` § Pre-flight:
   consent dismissal *unless* `--no-consent-dismiss` is set.
   Cookies persist within a context but **not across contexts** —
   re-establish consent state per context (re-run the dismissal on
   the worker's first page, or clone the probe context's
   `storageState`). Record the resolved method in
   `_crawl-log.json#consent.method`.
4. **Bot-management probe.** When the first navigation in the run
   returns `ERR_HTTP2_PROTOCOL_ERROR` or `ERR_QUIC_PROTOCOL_ERROR`,
   or hangs through the entire hard-cap on what should be a fast
   origin, **do not retry headless** — switch to headed Chrome per
   § Failure modes → Bot-management block and record the switch in
   `_crawl-log.json#discovery.fetchTechnique` so re-runs start in
   headed mode without rediscovering the issue.

## Procedure

### Phase 1 — Discovery

Sitemap, then same-origin BFS; junk filter; apply the cap and
**proceed silently** — do not gate on user confirmation. Writes
`stardust/current/_crawl-log.json`. Read
`reference/phase-1-discovery.md` before Phase 1.

### Phase 2 — Per-page extraction

Render each page in the cap-respecting list with Playwright
following `reference/playwright-recipe.md`, concurrently per
§ Concurrency. The recipe is
mandatory per page — in particular, do not skip the wait, scroll, or
capture-list steps. Read `reference/phase-2-per-page.md` before
Phase 2 (capture list, rendered-DOM sidecar, media).

Save to `stardust/current/pages/<slug>.json` with `_provenance` as the
first key.

**Live-render evidence (synthesis is forbidden).** Refuse to mark
a page `extracted` in `state.json` unless its `_provenance`
contains `renderedBy: "playwright"`, an ISO-8601 `fetchedAt`, a
positive integer `waitMs`, a `waitMode` from the recipe, and a
final `httpStatus` in the 2xx/3xx range. These five fields are
the contract enforced by `reference/current-state-schema.md`
§ Live-render evidence and read back by every downstream phase
via `validateProvenance()` per
`skills/stardust/reference/state-machine.md` § Provenance
validation. Synthesizing a page record from
`_brand-extraction.json` plus URL patterns plus captured photos
— the 2026-04-30 e-commerce shortcut — is the failure mode this
guard exists to prevent. When the agent (or a delegated sub-
agent) cannot satisfy the contract for a page, treat the page
as a Phase 2 failure: record under `_crawl-log.json#crawl.failures[]`
with `errorClass: "ProvenanceMissing"` and continue.

Mark the page `extracted` in `state.json` immediately after each
successful page write. If a page fails, record the error in
`_crawl-log.json` and continue — extraction is best-effort per page.

### Phase 2.5 — Vision verification

Before anything downstream is authored, **look** at each captured
page's screenshot and verify it against the extracted record; re-capture
on mismatch and record `_crawl-log.json#visionCheck[]`. Read
`reference/phase-2-5-vision.md` before Phase 2.5. Read the whole page
through its thumbnail — never the full-resolution screenshot.
**A thumbnail enters the context only after `thumb.mjs` has
written it (≤ 150 KB, or the floor thumbnail it named on stderr, exit 1)
— or the vision check runs in a subagent that reads the thumbnails and
returns one line per page**
(`<slug>: ok | recaptured | suspect — <note>`).

### Phase 3 — Brand-surface extraction

Produces `stardust/current/_brand-extraction.json`
per `reference/brand-surface.md` — logo, favicon, palette, type,
motifs, voice, hero, icon font, system components, origins —
aggregated across **all extracted pages**. Read
`reference/phase-3-brand-surface.md` before Phase 3.

**Computed-style census — run the shipped instrument; author no
probe.** **Content-cap model — run the shipped probe; author no lift
(#124).** Both commands are in the reference.

Do not invent values. Every captured value cites a source selector or
URL in `_brand-extraction.json` for traceability.

### Phase 4 — Seed `stardust/current/design/`

Descriptive, not authored: no interview. Read
`reference/phase-4-seed.md` before Phase 4 (what each step writes,
the prose format specs). From the project root, in order:

1. `node stardust/scripts/stardust/design-seed.mjs current` — tokens,
   `context.json` and (after `--prep`) module contracts into
   `stardust/current/design/`. Exit 1 = no `_brand-extraction.json`:
   finish Phase 3 first.
2. `node stardust/scripts/stardust/design-tokens.mjs front-matter --tokens stardust/current/design/tokens --design stardust/current/design/DESIGN.md --name "<site>"`
   — the front matter is generated, never hand-written.
3. Write the prose of `stardust/current/design/DESIGN.md` (below the
   front matter) and `stardust/current/design/PRODUCT.md`.
4. **Exit check:** `node stardust/scripts/stardust/design-validate.mjs stardust/current/design`
   must exit 0 (warnings pass). Exit 1: fix what the findings name,
   rerun. Exit 2 = setup: `npm i -D --save-exact @google/design.md@0.4.0 --legacy-peer-deps`,
   rerun. Never skip it; extract is not done until it exits 0.

Stardust does **not** invoke `$impeccable init` (formerly `teach`) or
`$impeccable document` here: they write the *target* and run an
interview. Their format spec is the contract; the command is not.
The target `design/` at the project root is written by
`$stardust direct`, not here.

### Phase 5 — Render `stardust/current/brand-review.html`

After Phase 4's exit check passes, emit the current-state brand
review per `reference/brand-review-template.md`.

The template is mandatory. In particular:

1. Run the **Tensions detectors** listed in
   `reference/brand-review-template.md` § Detectors. Each rule is
   mechanical; emit a tension card whenever the trigger condition
   matches. The review may ship with zero tensions if the data is
   too thin to evaluate, but the detectors must always be run.
2. Render in the brand's **own captured colors and fonts**, not a
   stardust shell.
3. Embed all CSS; do not load external JavaScript or fonts unless
   the live site already does.
4. Cite the source artifact for every section (e.g.
   `_brand-extraction.json § type` under Typography).

If the data for a section is missing, **omit the section** — do not
fabricate placeholders. The coverage callout at the top reflects what
is missing.

### Phase 6 — Update state and report

After all Phase 2-5 writes succeed:

1. Update `stardust/state.json` (schema in
   `skills/stardust/reference/state-machine.md`):
   - `site.originUrl`, `site.extractedAt`, `site.pageCap`,
     `site.totalDiscovered`, `site.crawled`
   - `pages[]` — one entry per crawled page with `status: "extracted"`,
     filled `currentStatePath`, empty `prototypePath` and `migratedPath`
   - `designSource` — only when `--design-source` was used:
     `{ url, capturedAt, path }` per § Cross-site brand sources
2. Print a one-screen summary per `reference/phase-6-report.md`.
   The **per-page evidence table** is mandatory.

## Cross-site brand sources

Two flags widen extraction beyond the primary origin — **read
`reference/cross-site-sources.md` in full whenever either flag is
present**. Both are opt-in; without them this section is inert.

## Sibling-site discovery

After the primary crawl (Phases 2–2.5), harvest candidate same-brand
origins from evidence **already captured** — no extra navigation. Read
`reference/sibling-discovery.md` for the signals, the interactive and
hands-off decisions, and the cap.

## Outputs

Everything lands under `stardust/current/` (plus `stardust/canon-source/`
with `--design-source`) and `stardust/state.json`; the full table is
`reference/outputs.md`.

## Concurrency

Page captures run **concurrently** (`--concurrency`, default 4); pool
and consent-per-context detail in `reference/phase-2-per-page.md`
§ Concurrency.

Across processes, per `state-machine.md`: stardust does not lock. Two
concurrent extracts on the same project are last-write-wins. Document
this in the user report; do not engineer around it.

## Failure modes

Read `reference/failure-modes.md` whenever a page or the crawl fails
(network, HTTP/soft-404 validation, bot management, JS-only content).
A synthesized page record is forbidden (§ Phase 2, Live-render evidence).

- **Login wall.** Do not attempt to authenticate. If the home page
  redirects to a login screen, capture that one page, mark the rest as
  unreachable, and ask the user how to proceed.

## Prep mode (--prep)

When invoked with `--prep`, extract runs an extended pass that
prepares the inventory for migration — **read
`reference/prep-mode.md` in full before running any `--prep`
extraction**. Discovery-mode runs (without `--prep`) are unchanged:
small cap, no typing, no module detection. The flag is intended for
the `prepare-migration` orchestrator, though direct invocation is
supported.

Core contract (procedure, formats, and detection rules in the
reference):

- `--prep` implies `--all` unless the user named N (then `--cap N`,
  `reference/prep-mode.md` § 1) — migration coverage requires the full
  junk-filtered inventory, not the discovery cap.
- **Locale-root capture gaps are settled before Phase 2 of any flow**
  (`reference/prep-mode.md` § 6).
- **The header contract is recorded here** (`../diff/SKILL.md` § The header
  contract); its summary line in the prep summary sizes the header.
- The prep summary replaces the Phase 6 report; its
  `Provenance: <live>/<total> live` line is mandatory, and any
  ratio short of `<total>/<total>` means the run failed the
  synthesis guard and is incomplete.
- When delegating extraction to a sub-agent, the sub-agent prompt
  **must** forbid synthesis by name and require the per-page
  evidence table and wait-summary line in its return
  (`reference/prep-mode.md` § Sub-agent prompt requirements);
  missing any of the three is a recipe violation.

## References

- `reference/playwright-recipe.md` — viewport, capture list, logo locator chain.
- `reference/flags.md` — full text of the shortened flags.
- `reference/setup-detail.md` — `--no-save` caveat, what the bundled crawler covers.
- `reference/phase-1-discovery.md` — discovery steps, scope flags, informational output.
- `reference/phase-2-per-page.md` — capture list, rendered-DOM sidecar, media, concurrency pool.
- `reference/phase-2-5-vision.md` — thumbnail reading, escalation ladder, `visionCheck[]`.
- `reference/phase-3-brand-surface.md` — census and cap-probe commands, captured brand fields.
- `reference/phase-4-seed.md` — what the seed and front-matter steps write; DESIGN.md / PRODUCT.md prose.
- `reference/phase-6-report.md` — one-screen summary, evidence and media columns.
- `reference/sibling-discovery.md` — sibling-origin harvest and decisions.
- `reference/outputs.md` — every output path.
- `reference/failure-modes.md` — failure handling per class.
- `reference/ia-extraction.md` — sitemap + BFS crawl + cap procedure.
- `reference/current-state-schema.md` — per-page JSON schema.
- `reference/brand-surface.md` — consolidated brand-surface schema.
- `reference/brand-review-template.md` — current-state brand-review HTML contract + Tensions detectors.
- `reference/prep-mode.md` — full `--prep` procedure (typing, module candidates, typed slots, prep summary, sub-agent requirements).
- `reference/cross-site-sources.md` — full `--brand-source` / `--design-source` procedure (shallow capture, merge rules, canon-source donor).
- `skills/stardust/reference/state-machine.md` — state.json contract.
- `skills/stardust/reference/artifact-map.md` — provenance shape.

