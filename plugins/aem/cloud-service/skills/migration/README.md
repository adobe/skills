# AEM as a Cloud Service — Code Migration

This skill drives migration **from legacy AEM (6.x, AMS, or on-prem) to AEM as a Cloud Service**: Best Practices Analyzer (BPA) data, Cloud Acceleration Manager (CAM) via MCP when available, and a one-pattern-per-session workflow.

**Target platform** is always **AEM as a Cloud Service**. Source is legacy AEM; ambiguous top-level “migration” is avoided by scoping this under `plugins/aem/cloud-service/skills/migration/`.

## Requires `code-assessment`

**This skill is not standalone.** It drives BPA/CAM and target discovery; **step-by-step refactors live only in the [`code-assessment`](../code-assessment/) skill**. Six major patterns each have a **pattern guide** (`scheduler/`, `resource-change-listener/`, `replication/`, `event-migration/`, `asset-manager/`, `admin-resource-resolver/`); shared topics (SCR→DS, ResourceResolver/SLF4J, HTL lint, prerequisites hub) live as **references** under `references/`. For any code change, the agent must read the relevant pattern guide or reference — **migration does not copy those procedures** here.

- **You need both:** use **migration** for workflow and targets; use **code-assessment** for how to edit Java/OSGi and apply each pattern.
- **Install once, get both:** the umbrella **`aem-cloud-service`** plugin (path `plugins/aem/cloud-service`) includes `migration/` and `code-assessment/` together. Do not rely on migration alone unless the same `code-assessment` files are already on disk (for example full `adobe/skills` checkout with working `{code-assessment}` links).

## Skills

### migration

- BPA collection, CSV, and CAM/MCP flows (CAM tool schemas and retries: `references/cam-mcp.md`)
- Manual flow and pattern auto-detection
- Points to **`code-assessment`** for all detailed transformation steps
- **Template modernization:** static → editable templates and AEM Modernize Tools rules (`references/template-modernization/`)
- **`java.io.InputStream` advisories (`inputStream`):** triage and remediation of the BPA `DG` / `java.io.inputstream` findings (`references/input-stream.md`), driven by the deterministic scanner `scripts/input-stream-runner.js`. BPA findings come first (CAM, then a BPA CSV); the scanner checks the whole workspace only when BPA has none. This is migration-only, with no `code-assessment` pattern guide.
- **ACS AEM Commons (`acsCommons`, report only):** the runbook lists the ACS Commons packages, the features in use and related BPA findings, with what each needs on Cloud Service (`references/integrations/acs-commons.md`, `scripts/acs-commons-scan-runner.js`). Third-party and customer-owned: the skill never upgrades or changes it.
- **Legacy UI migration (`legacy-ui/`)**: Extensible folder for legacy UI remediation. Current sub-folders:
  - `dialog/` — Classic UI (ExtJS `cq:Dialog`) → Coral 3 `_cq_dialog`; Coral 2 in-place upgrade. BPA `lui` pattern (dialog sub-types only). Handles listeners, optionsProvider, namePrefix, filter.xml.
  - `cdw/` — Custom ExtJS widget (`cq:Widget` with unknown xtype) → known Coral 3 mapping or scaffolded Granite UI form component. BPA `cdw` pattern.
  - Future: `foundation-component/`, `cf-template/` sub-folders.
- **Dispatcher conversion (Branch E):** AMS / on-prem Dispatcher → Cloud Service via Adobe's `dispatcher-converter` (`references/dispatcher/`)
- **Asset workflow migration (Branch H):** DAM asset workflows (launchers, `DAM Update Asset` overlays, custom steps) → processing profiles + post-processing workflows via Adobe's [`aem-cloud-migration`](https://github.com/adobe/aem-cloud-migration) `wf-migrator`, then reviewing its report and diff with the user and handing over post-deploy checks (`references/asset-workflow/`). Needs Java 11+; the pinned [wf-migrator 0.7.0](https://github.com/adobe/aem-cloud-migration/releases/tag/v0.7.0) JAR is downloaded and checksum-verified on first run (or pass a local copy with `--jar`).
- **Repository restructuring (Branch I, beta):** a legacy Maven project → the Cloud Service package layout (`ui.apps`, `ui.apps.structure`, `ui.config`, `ui.content`, `all`) via Adobe's [`repository-modernizer`](https://github.com/adobe/aem-cloud-service-source-migration/tree/master/packages/repository-modernizer). The skill plans the run with the user, checks the tool's output and adopts it on a branch (`references/repo-structure/`). Needs Node.js and git; Maven and JDK 11+ for the build.

**First run:** In chat, name **one BPA pattern** (e.g. scheduler) and either a **CSV path**, **CAM/MCP**, or **concrete Java files**. See [references/quick-start.md](references/quick-start.md) for copy-paste prompts and the CAM happy path in `references/cam-mcp.md`.

**Legacy UI starter prompts:**
- *"Fix LUI dialog findings using BPA CSV at `./reports/bpa.csv`."*
- *"Migrate custom ExtJS widgets (CDW findings) from CAM."*
- *"Fix all Classic UI and custom widget findings — CDW first, then dialogs."*

## Installation

Install the full **`aem-cloud-service`** plugin through your client (for example, Claude `/plugin` or Copilot CLI). To install that plugin with `gh upskill`, use the verified path-scoped command:

```bash
gh upskill adobe/skills --path plugins/aem/cloud-service --all
```

That installs both `migration` and `code-assessment`. `npx skills` copies individual skills instead of installing the plugin, so select both explicitly when using a skills-only setup:

```bash
npx skills add adobe/skills --skill migration --skill code-assessment
```

Do not install only the `migration/` or `code-assessment/` subfolder. See the root [Adobe Skills README](https://github.com/adobe/skills/blob/main/README.md) for the supported client paths.

## Prerequisites

- AEM project with Maven/Gradle
- Access to sources to migrate
- BPA results recommended (CSV or CAM)

For issues, see the main [Adobe Skills repository](https://github.com/adobe/skills).
