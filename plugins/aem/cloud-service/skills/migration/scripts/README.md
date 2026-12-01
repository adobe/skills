# BPA Local Collection Scripts

Scripts for managing BPA (Best Practices Analyzer) findings locally. The skill handles these automatically — you should not need to run them manually during normal use.

## How It Works

When the skill needs BPA findings, it calls `bpa-findings-helper.js` which handles everything:

```
User provides BPA CSV path?
        │
   ┌────┴────────────────────────────────────┐
   │                                          │
   ▼                                          ▼
Collection already exists?              No CSV path given
   ┌────┴────┐                           ┌────┴────┐
  YES        NO                         YES        NO
   │          │                          │          │
   ▼          ▼                      Collection    Try MCP
 Use it    Parse CSV &               exists?       server
 directly  create collection         Use it      or ask user
```

**Key behavior:**
- BPA CSV files are parsed **once** and saved as a unified collection
- Subsequent runs reuse the existing collection instantly
- If a new BPA file is provided when a collection exists, the skill asks the user which to use

## Scripts

### `runbook-generator.js` (review / scan entry point)

Generates a read-only `migration-runbook.md` covering **every pattern the migration skill can address**. Triggered by broad prompts like "review my code for AEMaaCS migration".

Each pattern declares a **detection strategy** in `PATTERN_META`:

| Pattern(s) | `strategy` | Engine |
|---|---|---|
| `scheduler`, `resourceChangeListener`, `event-migration`, `assetApi` | `cascade` | BPA/CAM → CSV → analyzer → LLM scan |
| `replication` | `cascade` | BPA/CAM → CSV (`replication.agent`) → analyzer → LLM scan |
| `htlLint` | `html-scan` | `htl-lint-runner.js` (pure-Node regex over `.html`) |
| `osgiConfig` | `config-scan` | `osgi-config-runner.js` (config-file scan) |
| `lui`, `cdw`, `templateModernization` | BPA + `content-scan` | BPA/CAM → CSV first (`legacy-ui-runner.js` / `template-scan-runner.js` as fallback) |
| `dispatcherConversion` | `content-scan` | `dispatcher-inventory.js` (`runDispatcherScan` — heuristic, no BPA subtype) |
| `assetWorkflowMigration` | `content-scan` | `asset-workflow-run.js` (`runAssetWorkflowScan` — heuristic, no BPA subtype) |
| `guavaCache` | `bpa-only` | BPA/CAM → CSV only (no analyzer, no content-scan) → LLM scan |
| `inputStream` | `java-scan` | BPA/CAM → CSV first; `input-stream-runner.js` resolves the reported classes to files (rows outside the workspace collapsed per bundle) and scans every `src/main/java` file only when BPA has no `inputStream` findings. Never needs the LLM tier. |

`html-scan` / `config-scan` findings, and the `content-scan` fallback for `lui`/`cdw`/`templateModernization`, are **heuristic** and tagged `confidence: "heuristic"` in the cache. BPA-sourced findings are authoritative. `osgiConfig` reports key names + locations only — **never secret values**.

```javascript
const { generateRunbook, renderRunbook } = require('./scripts/runbook-generator.js');

const result = await generateRunbook({
  workspaceRoot: '/path/to/project',         // analyzer tier
  bpaFilePath: './reports/bpa.csv',          // optional (CSV tier)
  collectionsDir: './unified-collections',   // default
  projectId, mcpFetcher,                     // optional (MCP tier)
  outputPath: './migration-runbook.md',      // default
});

// result.totalFindings → total across patterns
// result.patternCounts → { scheduler: 12, replication: 1, … }
// result.needsLlmScan  → patterns no deterministic source could scan (tier 4)
// result.gathered      → { findingsByPattern, sourceByPattern, … } for re-render after an LLM scan
```

**CLI (the canonical Step-0 path — one command, no in-process bridge):**
```bash
node scripts/runbook-generator.js <workspaceRoot> \
  [--csv <bpaFilePath>] \
  [--bpa-json <file>] \      # pre-fetched CAM/MCP findings, { "<slug>": [ <target>, … ] } — no mcpFetcher bridge needed
  [--llm-findings <file>] \  # Tier-4 results, { "<pattern>": [ { file, line, snippet }, … ] } — merged + re-rendered in one pass
  [--out <outputPath>] [--cache <cachePath>]
```

- `--bpa-json` lets the agent dump its CAM/MCP fetch to a file instead of passing an in-process `mcpFetcher`; an omitted slug is treated as "not in report" (clean).
- The analyzer is always **unioned** with BPA (BPA authoritative, analyzer fills source-only findings, deduped by class name), so a "BPA clean" cascade pattern still surfaces real source code — no manual reconciliation.
- If the run prints `⚠️ Needs LLM scan`, grep for those patterns, write the hits to a JSON file, and re-run with `--llm-findings` to fold them in.

### `analyzer-runner.js`

Wraps the code-assessment deterministic analyzer (`../../code-assessment/scripts/analyze.sh`). Runs it once over a workspace, parses the `{ findings, warnings }` JSON, and normalizes analyzer slugs (`resource-change-listener`, `event-migration`, `asset-manager`, …) into the migration canonical pattern ids. Used internally by `runbook-generator.js` for `cascade` patterns. Returns `{ ok: false }` when the analyzer can't run (missing script, no JDK, compile error) so the cascade falls through to the LLM-scan tier.

### `htl-lint-runner.js`

The `html-scan` strategy for `htlLint`. Pure-Node fs walk + regex over `.html` files detecting `data-sly-test` redundant-constant anti-patterns (`== true`, `/apps/…` string, split `${} || ${}`, numeric literals) — mirrors the `rg` discovery in `{code-assessment}/references/data-sly-test-redundant-constant.md`, but with **no external `rg` dependency** so it runs anywhere Node does. Heuristic (a regex is not the HTL compiler); findings are re-confirmed before editing.

### `input-stream-runner.js`

The `java-scan` strategy for `inputStream` (BPA `DG` / `java.io.inputstream`), with the same precedence as the other BPA patterns: BPA findings first (CAM targets via `--bpa-json`, then a BPA CSV via `--csv`), and a scan of every `src/main/java` file only when BPA has no `inputStream` findings. With BPA rows, only the reported classes' files are scanned, since BPA names classes but not lines. It skips tests and `target/` and ignores comments and string literals. It finds each stream acquisition site and pre-classifies it:
- **F** deserialization (any `*ObjectInputStream`)
- **E** binary streamed or processed in the JVM: DAM binary reads, binaries copied to the response, client uploads into the repository, asset processing in workflow steps, streams in a method that starts a native process (other streams in the class get a file-level note instead)
- **D** local filesystem (hard-coded paths always; per-request scratch files excluded), with local-filesystem writes in the same file listed
- **C** unbounded in-memory read (only a stream-level limit counts; a Content-Length check doesn't)
- **B** unclosed stream or undisposed JCR `Binary`
- **A** benign

Each site also gets a fix kind (`decision` / `review` / `auto`). Ownership is tracked through try-with-resources, wrappers, returns, fields (with or without `this.`), lambdas, setters and builders, and same-file helpers or constructors that close or keep the stream; each method, including methods of nested classes, is its own scope. Output is **one finding per file**, ordered by risk.

BPA rows resolve to their files (nested classes to the outer class's file). Rows that don't resolve collapse to one informational row per bundle (per package for CAM rows, which carry no bundle name): `missing-source` for customer code kept elsewhere (the bundle has workspace classes, or shares the workspace's package namespace), `platform-provided` for AEM Forms add-on code, and `not-in-workspace` for third-party code. A class that resolves but has no visible stream usage becomes `bpa-unmatched`, with a hint naming same-package files that do use streams.

```bash
node input-stream-runner.js <workspaceRoot> [--bpa-json <cam-targets.json>] [--csv <bpa.csv>] [--collections <dir>] [--json]
node input-stream-runner.js <workspaceRoot> --files a/Foo.java,b/Bar.java --json   # verify after editing; exits 2 (ok: false) if a requested file can't be read
```

### `osgi-config-runner.js`

The `config-scan` strategy for `osgiConfig`. Scans OSGi config files (`.cfg.json`, legacy `.cfg`/`.config`) under `config*` folders for secret-looking keys and `$[secret:]`/`$[env:]` placeholders, per `{migration}/references/osgi-cfg-json-cloud-manager.md`. **Reports key names + locations only — never secret values** (the runbook is written to disk / often committed). Heuristic and review-only: classification (real secret? Adobe-owned PID?) is deferred to apply time.

### `integration-scanner.js`

The `integration-scan` strategy for `integrationDiscovery` — a read-only inventory of external integrations (Adobe Target, CIF, reCAPTCHA, S3, Jira Cloud, NetStorage, Workday, external CDNs, PIM, and unknown REST/SOAP APIs). Signatures live in `../references/integrations/catalog.json`; behaviour, confidence and privacy rules in `../references/integrations/discovery.md`. Invoked by `runbook-generator.js`; standalone: `node integration-scanner.js <workspaceRoot>` (prints JSON).

### `legacy-ui-runner.js`

The `content-scan` **fallback** for `lui` (Classic UI `cq:Dialog`/`xtype="dialog"` and Coral 2 `granite/ui/components/foundation` dialogs) and `cdw` (custom `cq:Widget` xtypes not in the known-safe Coral 3 set). Pure-Node scan of `.content.xml` per `{migration}/references/legacy-ui/`. Used only when no BPA source is available; heuristic and can undercount vs BPA when legacy nodes live in packages (e.g. acs-commons) outside the project source.

### `template-scan-runner.js`

The `content-scan` **fallback** for `templateModernization` — static templates (`cq:Template`) under `apps/<appId>/templates/*`. Used only when no BPA source is available.

### `dispatcher-inventory.js`

The `content-scan` strategy for `dispatcherConversion` — detects an AMS or on-premise Dispatcher configuration convertible to AEM as a Cloud Service (Branch E). Walks the workspace for Dispatcher config roots, classifies each via `detectMode` (`standard` / `flexible` / `v1` / `unknown` → convertible; `already-cloud` / `not-dispatcher` → skipped), and builds an inventory (vhost/farm files, filter/rewrite/cache rule counts, AMS markers). Exposes `runDispatcherScan(workspaceRoot)` — the runbook's content-scan entry point — returning `{ ok, findings, rawFindings, warnings }` and silently skipping workspaces that are already Cloud-native or not a Dispatcher at all (no findings, no noise). Heuristic; there is no BPA subtype for dispatcher conversion.

### `dispatcher-verify.js`

Output verification for a generated Cloud Service Dispatcher config (`verifyOutput`). The filter/ACL allow-list is a **hard gate** — if the source had filter rules and the converted output has none (or fewer), it fails, so a conversion that would weaken security is caught before it is applied. Baseline and output are counted the **same** way via `countFilterRules` (in `dispatcher-inventory.js`): inline farm `/filter` rules **plus** the standalone filter files an inline `$include` pulls in (`filters/*.any`, `*_filters.any`) — so the canonical AMS `$include` layout can't score zero and slip an emptied output past the gate. Adobe-managed immutable SDK files (`default_*.any`) are **excluded** from the count, so a populated SDK `default_filters.any` can't mask an emptied custom `filters.any` — the count is custom-to-custom and the acl-loss gate still fires. (Residual blind spot: filter rules reachable only through an `$include` to a path outside a `filters/` directory aren't resolved — sanity-check `baseline.filter` against the source; see [output-verification.md](../references/dispatcher/output-verification.md).) Also reconciles rewrite/redirect counts (warning — rules may legitimately move to the CDN) and flags mega-inlined vhosts and missing current-SDK conventions (`enabled_farms/farms.any`).

### `dispatcher-run.js`

Drives the end-to-end conversion: writes the tool `config.yaml`, resolves the mode-specific executor, and wraps Adobe's [`@adobe/aem-cs-source-migration-dispatcher-converter`](https://github.com/adobe/aem-cs-source-migration). That Adobe tool is **not a bundled dependency** — it is auto-installed on first use into the gitignored `scripts/dispatcher-tool/node_modules/` (`ensureToolInstalled`), keeping the core scripts zero-dependency.

### Asset workflow migration (Branch H)

Wraps Adobe's Asset Workflow Migration Tool ([`adobe/aem-cloud-migration`](https://github.com/adobe/aem-cloud-migration), `wf-migrator` JAR) — see [`../references/asset-workflow/context.md`](../references/asset-workflow/context.md). Pure Node, no npm dependencies; only the tool run needs Java 11+.

| Script | Role |
|---|---|
| `asset-workflow-run.js` | CLI: pre-flight (Maven project with a content-package module, Java 11+, clean git tree) → download and checksum-verify the pinned JAR (or `--jar`) → run it → check it printed `Migration complete.` and wrote `migration-report.md`. `node scripts/asset-workflow-run.js <project> [--jar <path>] [--report-dir <dir>] [--allow-dirty]`. Exit `0` done, `1` tool failed, `2` stopped before changing anything. Also exports `runAssetWorkflowScan`, the runbook's content scan for enabled DAM asset launchers. |

Tests: `asset-workflow.test.js` covers the pre-flight, argument handling, the success check (with a stub `java`) and the scan; it needs no Java. `asset-workflow-e2e.test.js` runs the real JAR on a small project and is opt-in: `ASSET_WF_E2E=1 npm test` (needs Java 11+, git, curl; `ASSET_WF_JAR=<path>` uses a local JAR).

### Repository restructuring (Branch I, beta)

Wraps Adobe's Repository Modernizer ([`@adobe/aem-cs-source-migration-repository-modernizer`](https://github.com/adobe/aem-cloud-service-source-migration/tree/master/packages/repository-modernizer)) — see [`../references/repo-structure/flow.md`](../references/repo-structure/flow.md). The tool is **not a bundled dependency**: the first `run` installs the exact version named in `repo-modernizer-tool/package.json` into the gitignored `repo-modernizer-tool/node_modules/`.

| Script | Role |
|---|---|
| `repo-modernizer-run.js` | CLI with three commands. `plan <project>`: reads the reactor and writes the tool's configuration plus what the user has to decide to `<project>/target/repository-modernizer/plan.json`. `run <plan.json>`: runs the tool into that folder (the project is not changed), fails a run that logged an error or wrote no report, and checks the output for what the tool leaves undone (`findings.json`). `adopt <plan.json>`: copies the output over the project; needs a clean git tree. Exit `0` done, `1` the tool failed, `2` stopped before anything was changed. |

It adds no transformation of its own: a gap of the tool is a finding for the agent and the user, and an issue for the tool's repository.

Tests: `repo-modernizer.test.js` uses a stand-in for the tool and needs no network; it needs git.

### Runbook layout (`runbook-generator.js`)

Top to bottom: **Start here** (`renderStartHere`: pre-flight → patterns by severity, then finding count → remaining reliability Blockers → push check, each with its prompt); **Progress since the last runbook** (`renderProgress`: compares with `countsByPattern` in the cache it is about to overwrite, same workspace only; absent on a first run); Summary; Cloud Manager readiness; **Files touched by several patterns** (`renderSharedFiles`: a file in two or more patterns or Blockers); one section per pattern; Integration Discovery; scan warnings. Pattern rows: OSGi folders with an unsupported run-mode token are grouped per token (`displayTargets`); details are one line, capped at 160 characters, and class declarations collapse to `class-level finding` (`displayDetail`); the Severity column appears only when rows differ.

### `md-collapse.js`

`collapsible(head, rows, { limit = 10, noun })` renders the first 10 rows of a runbook table or list and folds the rest into an HTML `<details>` block, repeating the table header inside it. Used by `runbook-generator.js`, `integration-scanner.js` and `cm-quality-precheck.js`.

### `cm-quality-precheck.js` (Branch J)

Predicts the Cloud Manager Code Quality results that fail migrated projects despite a green build — see [`../references/cloud-manager-quality-gate.md`](../references/cloud-manager-quality-gate.md). Pure Node, no Maven run of its own. `node cm-quality-precheck.js <projectRoot> [--coverage] [--target <pct>] [--base <git-ref>] [--baseline <migration-runbook.json> | --cm-issues <build_project_issues.csv> | --csv <file.csv>] [--json] [--out <file.md>]`.

One engine, three moments: `runbook-generator.js` runs it statically and stores the result as the `cmReadiness` baseline (and the runbook's Cloud Manager readiness section); Step 6 runs it with `--baseline` so a pattern session sees only the findings it added (matched by rule and file, status and exit code computed over new findings only); the Prove step runs it without a baseline, then with `--coverage`.

- **Static (default):** POM tooling that zeroes coverage (Surefire/Failsafe `argLine` without `@{argLine}`, JaCoCo older than the build JDK supports, `skipTests`/`maven.test.skip`/`jacoco.skip`), the Blocker bugs `java:S2095` (including `Executors` pools on a JDK 19+ build)/`S2168`/`S2276` as source heuristics (reusing `input-stream-runner.js`'s comment/string stripper), the OakPAL index Blocker rules, and the Critical bugs `AEM Rules:AEM-3` (thread-unsafe field in a component, servlet or filter) and `/libs` filter roots (`BannedPath`). Also, as Cloud Manager reports them: `findsecbugs:PATH_TRAVERSAL_IN`/`_OUT` in main **and test** code (Major vulnerabilities: they fail Security), `CQRules:ConnectionTimeoutMechanism`, and the content-package rules of `cm-content-rules.js`: `CloudServiceIncompatibleWorkflowProcess` (the steps Adobe's wf-migrator removes) and `ConfigAndInstallShouldOnlyContainOsgiNodes`. Pre-flight: a missing, ignored or too old `.cloudmanager/java-version` (`cm-java-version-missing`/`-invalid`), and Maven repositories Cloud Manager cannot use: plain HTTP, private hosts without a matching `<server>` in `.cloudmanager/maven/settings.xml`, or a committed password (`cm-maven-repository`). Each finding gets Cloud Manager's type and severity from `CM_RULES` in `cm-issues-report.js`, and the report predicts the Security and Reliability ratings from them, labelled as a local prediction.
- **`--coverage`:** after `mvn --batch-mode clean org.jacoco:jacoco-maven-plugin:prepare-agent package org.jacoco:jacoco-maven-plugin:report`, reads each module's `jacoco.xml`, Surefire reports and `jacoco.exec`; computes `(covered lines + covered branches) / (lines + branches)` over every module with main Java code (modules without a report count as uncovered, estimated from sources) and ranks the classes to test first.
- **`--cm-issues <csv>`:** optional; reads the issues CSV that a pipeline's Code Quality step exports (`cm-issues-report.js`). It recomputes the Security and Reliability ratings from the issue severities with Cloud Manager's thresholds, adds the issues as findings (vulnerabilities and bugs that fail a rating become gate findings), pairs them with the local findings by rule and file or repository path (`compareWithCm`: matched, detection gaps, rules not checked locally, third-party packages, files not in the workspace, local-only findings), replaces the paired local findings, and groups the rest by rule with a fix recipe (including the Critical and Major rules only the report names, such as `java:S2259` and `java:S1948`), a remediation route (fix recipe, Branch C/D/F/H, manual, third-party) and the rule documentation link. Exit `2` when the file is not a Cloud Manager issues export. Cannot be combined with `--baseline`.
- **`--csv <file>`:** also writes the findings of the rules Cloud Manager reports in its issues-export format, through the one exporter `toCmCsv` (same columns, quoting and CRLF rows; Java rows as `CM-Sonar-Build:<path>`, content-package rows as the module's `groupId:artifactId:version` with line 0). It covers only the locally checked rules, so it never replaces the real export. Cannot be combined with `--cm-issues`.

Exit `0` no gate failure predicted, `1` gate failure predicted, `2` usage error. Tests: `cm-quality-precheck.test.js`, `cm-issues-report.test.js` (synthetic fixtures, and the anonymized project and Cloud Manager export under `../evals/files/cm-aem-project` and `cm-aem-report`; no Maven, no network).

### `bpa-findings-helper.js` (main entry point)

Orchestrates finding BPA data. Called by the skill internally.

```javascript
const { getBpaFindings } = require('./scripts/bpa-findings-helper.js');

const result = await getBpaFindings('scheduler', {
  bpaFilePath: './cleaned_file6.csv',     // optional
  collectionsDir: './unified-collections', // default
  projectId: '...',                        // optional, for MCP
  mcpFetcher: mcpFunction                  // optional, for MCP
});

// result.success  → true/false
// result.source   → 'unified-collection' | 'bpa-file' | 'mcp-server' | error
// result.message  → human-readable status string
// result.targets  → array of BPA findings (when successful)
```

### `bpa-local-parser.js`

Parses BPA CSV files and creates unified collections. Used internally by the helper, but can also be run directly:

```bash
node bpa-local-parser.js <bpa-csv-file-path> [output-directory]
```

### `unified-collection-reader.js`

Reads unified collections and returns findings. Used internally by the helper, but can also be run directly:

```bash
node unified-collection-reader.js [pattern] [collections-directory]
```

## Testing

The unit tests use Node's built-in test runner (`node --test`), which requires **Node ≥18**. This is a test-tooling prerequisite only — the scripts themselves run on the `package.json` `engines` floor (Node ≥14); running the suite does not raise that runtime floor.

```bash
# From the scripts directory
cd scripts
npm test                                       # runs the *.test.js suites (requires Node ≥18)

npm run parse-bpa -- <bpa-file-path> [output-dir]
npm run read-unified -- [pattern] [collections-dir]
```

## File Formats

### Input: BPA CSV

```csv
code,type,subtype,importance,identifier,message,context
DG,development.guideline,unsupported.asset.api,MAJOR,com.example.MyClass,Uses deprecated API...
```

### Output: Unified Collection (`unified-collection.json`)

Matches the cloud-adoption-service format with MongoDB-safe field names (dots → underscores). Includes metadata (timestamp, totalFindings) for display, and `parsedSubtypes`: every subtype the parser extracts. `bpa-findings-helper.js` uses it to rebuild, from the CSV, a collection written before a requested pattern was supported (collections without the field count as covering the subtypes parsers handled before it was added):

```json
{
  "subtypes": {
    "unsupported_asset_api": {
      "com_day_cq_dam_api_AssetManager_createAsset": [
        "com.example.MyClass"
      ]
    }
  },
  "meta": {
    "timestamp": "2026-03-18T06:16:37.755Z",
    "source": "local-bpa-parser",
    "totalFindings": 1,
    "subtypeCount": 1,
    "parsedSubtypes": ["sling.commons.scheduler", "unsupported.asset.api", "…", "java.io.inputstream"]
  }
}
```

## Supported Patterns

| Pattern | BPA Subtype |
|---------|------------|
| scheduler | sling.commons.scheduler |
| assetApi | unsupported.asset.api |
| eventListener | javax.jcr.observation.EventListener |
| resourceChangeListener | org.apache.sling.api.resource.observation.ResourceChangeListener |
| eventHandler | org.osgi.service.event.EventHandler |
| cdw | custom.classic.widget |
| lui | legacy.dialog.classic, legacy.dialog.coral2, legacy.custom.component, legacy.static.template |
| templateModernization | legacy.static.template, custom.static.template |
| replication | forward.replication, reverse.replication |
| urc | unsupported.runmode |
| inputStream | java.io.inputstream (keyed by the referenced `java.io` API from the `other` column → class names; bundles kept per API and class in `meta.inputStreamBundles`) |

Summary rows (`code` starting with `_`, e.g. `_COUNT_*`, `_STAT`) are excluded. Content/legacy-UI subtypes (cdw/lui/template/replication) are keyed by JCR node path (stored raw, not MongoDB-safed, so underscores like `design_dialog` survive).
