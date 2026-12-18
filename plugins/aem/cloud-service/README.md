# AEM as a Cloud Service Plugin

Skills for developing, assessing, migrating, and operating AEM as a Cloud Service projects — component development, Dispatcher configuration, workflows, code assessment, content distribution, migration from legacy AEM, and Rapid Development Environments.

---

## Installation

**Claude Code:**

```bash
/plugin marketplace add adobe/skills
/plugin install aem-cloud-service@adobe-skills
```

Copilot CLI exposes skills under their bare name, so same-named skills from two installed
plugins are ambiguous there. No top-level skill name is shared with `aem-6-5-lts` today —
the past collision was cleared by renaming the Cloud workflow skill in
[#1012](https://github.com/adobe/skills/pull/1012); keep it that way: skill names are
global. Install the plugin that matches your runtime. See the
[root README](https://github.com/adobe/skills/blob/main/README.md) for the tested
installation paths per client and version.

---

## Skills

### Bootstrap & scaffolding

| Skill | Description | Try it |
|-------|-------------|--------|
| [ensure-agents-md-cloud-service](skills/ensure-agents-md-cloud-service/SKILL.md) | Auto-generates `AGENTS.md` and `CLAUDE.md` from `pom.xml` when missing — tailored to the project's modules and add-ons (CIF, Forms, SPA, precompiled scripts). Runs first, before any other work. | `Set up my AEM project for AI agents` |
| [create-component](skills/create-component/SKILL.md) | Create complete AEM components following Adobe best practices: component definition, dialog XML, HTL template, Sling Model, unit tests, clientlibs (component and dialog), and optional Sling Servlet for dynamic content. | `Create a hero banner component with title, description, and CTA` |

### Dispatcher

Config authoring, advisory, performance, security, and incident response. Requires [Dispatcher MCP](https://github.com/AdobeDocs/aem-dispatcher-mcp) (`AEM_DEPLOYMENT_MODE=cloud`).

The entry skill is now named `aem-cloud-service-dispatcher` (formerly `dispatcher`); update references to the old skill name.

| Specialist guide | Description | Try it |
|-------|-------------|--------|
| [config-authoring](skills/aem-cloud-service-dispatcher/references/config-authoring/GUIDE.md) | Create, modify, review, and harden Dispatcher config files (`.any`, vhost, rewrite, cache, filter) | `Add a new vhost for my site` |
| [technical-advisory](skills/aem-cloud-service-dispatcher/references/technical-advisory/GUIDE.md) | Conceptual guidance on `statfileslevel`, filter rules, URL decomposition, cache invalidation, rewrite behavior, and security headers — with public-doc citations | `Explain statfileslevel for my site` |
| [incident-response](skills/aem-cloud-service-dispatcher/references/incident-response/GUIDE.md) | Investigate runtime incidents, failures, probe regressions, and cache anomalies using Dispatcher MCP evidence | `Why are my pages returning 403?` |
| [performance-tuning](skills/aem-cloud-service-dispatcher/references/performance-tuning/GUIDE.md) | Optimize Dispatcher cache efficiency, latency, and throughput with cloud-specific baselines | `Tune my dispatcher cache for better hit ratios` |
| [security-hardening](skills/aem-cloud-service-dispatcher/references/security-hardening/GUIDE.md) | Security audits, threat models, exposure control, and header hardening | `Harden my dispatcher security headers` |
| [workflow-orchestrator](skills/aem-cloud-service-dispatcher/references/workflow-orchestrator/GUIDE.md) | Orchestrate complete Dispatcher lifecycle from design through validation, release readiness, and incident troubleshooting | `Walk me through setting up dispatcher for a new site end-to-end` |

### Workflow

Granite Workflow Engine lifecycle: design, develop, deploy, debug.

The entry skill is [aem-workflow-cloud](skills/aem-workflow-cloud/SKILL.md) (formerly `aem-workflow`). It routes to these specialist guides:

| Specialist guide | Description | Try it |
|-------|-------------|--------|
| [workflow-model-design](skills/aem-workflow-cloud/workflow-model-design/guide.md) | Design workflow models — step types, variables, OR/AND splits, deployment through Cloud Manager pipeline | `Design an approval workflow with OR split` |
| [workflow-development](skills/aem-workflow-cloud/workflow-development/guide.md) | Implement custom WorkflowProcess steps, ParticipantStepChooser, OSGi DS R6 registration | `Create a custom workflow process step` |
| [workflow-triggering](skills/aem-workflow-cloud/workflow-triggering/guide.md) | Start workflows via Timeline UI, WorkflowSession API, HTTP API, or Manage Publication | `How do I trigger a workflow programmatically?` |
| [workflow-launchers](skills/aem-workflow-cloud/workflow-launchers/guide.md) | Configure Workflow Launchers that auto-start workflows on JCR content changes | `Set up a launcher for asset uploads` |
| [workflow-debugging](skills/aem-workflow-cloud/workflow-debugging/guide.md) | Debug stuck workflows, failed steps, missing Inbox tasks, thread pool exhaustion, queue backlogs, purge failures | `My workflow is stuck — help debug` |
| [workflow-triaging](skills/aem-workflow-cloud/workflow-triaging/guide.md) | Classify workflow incidents, determine required logs, and map to Splunk queries | `Triage this workflow failure from Cloud Manager logs` |
| [workflow-orchestrator](skills/aem-workflow-cloud/workflow-orchestrator/guide.md) | End-to-end workflow lifecycle orchestration across all guides | `Build a complete content approval workflow` |

### Code quality & migration

| Skill | Description | Try it |
|-------|-------------|--------|
| [code-assessment](skills/code-assessment/SKILL.md) | Detect and fix AEM CS code-quality issues locally — Sling Model patterns (`@Inject` to injector-specific), deprecated APIs, scheduler, replication, resource listeners, unbounded queries, outbound call timeouts, event migration, asset manager API, outdated Maven dependencies. Verifies with `mvn compile`. | `Scan this AEM project for code issues` |
| [migration](skills/migration/SKILL.md) | Migrate legacy AEM (6.x, AMS, on-prem) to AEM CS using BPA CSV/cache or CAM/MCP discovery. Covers scheduler, ResourceChangeListener, replication, EventListener, OSGi EventHandler, DAM AssetManager, HTL lint, Classic UI dialog migration, Custom Design Widgets, static to editable template modernization, DAM asset workflows to processing profiles and post-processing workflows, and OSGi config to Cloud Manager. One pattern per session; delegates refactors to `code-assessment`. Also validates migrated code on a local Cloud SDK via the AEM Quickstart MCP (Branch G, beta), and restructures a legacy project into the Cloud Service package layout (`ui.apps`, `ui.apps.structure`, `ui.config`, `ui.content`, `all`) with Adobe's Repository Modernizer (Branch I, beta). | `Review my code for AEMaaCS migration` |

The Oak query/index tuning guide ships nested under `code-assessment`
(`skills/code-assessment/tuning-oak-query-indexes/`), reached through that skill, not as an
independently installed top-level skill.

Already covered, do not rebuild: OSGi config → Cloud Manager variables and secrets
(migration [Branch A](skills/migration/references/osgi-cfg-json-cloud-manager.md)), Repoinit and
least-privilege service users
([code-assessment resource-resolver-logging](skills/code-assessment/references/resource-resolver-logging.md),
[admin-resource-resolver](skills/code-assessment/admin-resource-resolver/guide.md)), wcm.io
`AemContext` test patterns ([create-component test-patterns](skills/create-component/references/test-patterns.md)),
Core Component extension and template modernization
([create-component](skills/create-component/SKILL.md),
[migration template modernization](skills/migration/references/template-modernization/)), and Oak
index definition conversion (migration Branch F, beta — see
[`migration/references/oak-index.md`](skills/migration/references/oak-index.md)).

### Content distribution

| Skill | Description | Try it |
|-------|-------------|--------|
| [content-distribution](skills/content-distribution/SKILL.md) | Programmatic content publishing via the Replication API (single-path, bulk, preview-tier, async) and distribution event monitoring via Sling Distribution events | `Publish content programmatically` |

### Rapid Development Environment

| Skill | Description | Try it |
|-------|-------------|--------|
| [aem-rde](skills/aem-rde/SKILL.md) *(beta)* | Expert assistance for `aio aem rde` — deploy bundles/configs/content/frontend, inspect artifacts, tail logs, create/restore snapshots, and troubleshoot RDE issues. Activates only on explicit RDE references. | `Deploy my bundle to the RDE` |
