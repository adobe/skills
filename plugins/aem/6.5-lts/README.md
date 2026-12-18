# AEM 6.5 LTS Plugin

Skills for developing and operating AEM 6.5 LTS and Adobe Managed Services (AMS) projects — Dispatcher configuration, workflows, replication, and project bootstrap.

---

## Installation

**Claude Code:**

```bash
/plugin marketplace add adobe/skills
/plugin install aem-6-5-lts@adobe-skills
```

> **Copilot CLI users:** skill names are loaded globally across installed plugins. No top-level skill name is shared with `aem-cloud-service` today (the past collision was cleared in [#1012](https://github.com/adobe/skills/pull/1012)) — keep it that way — and see the [root README](https://github.com/adobe/skills/blob/main/README.md) before installing both.

---

## Skills

### Bootstrap

| Skill | Description | Try it |
|-------|-------------|--------|
| [ensure-agents-md](skills/ensure-agents-md/SKILL.md) | Auto-generates `AGENTS.md` and `CLAUDE.md` for AEM 6.5 LTS projects when missing — tailored to discovered modules, add-ons, and Dispatcher layout. Runs first, before any other work. | `Set up my AEM 6.5 project for AI agents` |

### Dispatcher

Config authoring, advisory, performance, security, and incident response. No AMS Dispatcher MCP is available; tool-dependent checks are reported as `NOT VERIFIED`.

Use the [aem-6-5-lts-dispatcher entrypoint](skills/aem-6-5-lts-dispatcher/SKILL.md) to route requests to the specialist guides below.

Migration: the direct skill moved from `skills/dispatcher/SKILL.md` (`dispatcher`) to `skills/aem-6-5-lts-dispatcher/SKILL.md` (`aem-6-5-lts-dispatcher`); specialist guides moved from `skills/dispatcher/<specialist>/SKILL.md` to `skills/aem-6-5-lts-dispatcher/references/<specialist>/GUIDE.md`.

| Skill | Description | Try it |
|-------|-------------|--------|
| [config-authoring](skills/aem-6-5-lts-dispatcher/references/config-authoring/GUIDE.md) | Create, modify, review, and harden Dispatcher config files (`.any`, vhost, rewrite, cache, filter) for AEM 6.5 LTS and AMS | `Add a new vhost for my AMS site` |
| [technical-advisory](skills/aem-6-5-lts-dispatcher/references/technical-advisory/GUIDE.md) | Conceptual guidance on `statfileslevel`, filter rules, URL decomposition, cache invalidation, rewrite behavior, and security headers | `Explain statfileslevel for my AMS setup` |
| [incident-response](skills/aem-6-5-lts-dispatcher/references/incident-response/GUIDE.md) | Investigate runtime incidents, failures, and cache anomalies on AMS Dispatcher | `My pages are returning 403 on the AMS dispatcher` |
| [performance-tuning](skills/aem-6-5-lts-dispatcher/references/performance-tuning/GUIDE.md) | Optimize Dispatcher cache efficiency, latency, and throughput for AMS environments | `Tune my AMS dispatcher cache` |
| [security-hardening](skills/aem-6-5-lts-dispatcher/references/security-hardening/GUIDE.md) | Security audits, threat models, exposure control, and header hardening for AMS Dispatcher | `Harden my AMS dispatcher security headers` |
| [workflow-orchestrator](skills/aem-6-5-lts-dispatcher/references/workflow-orchestrator/GUIDE.md) | Orchestrate complete Dispatcher lifecycle from design through validation and incident troubleshooting | `Walk me through AMS dispatcher setup end-to-end` |

### Workflow

Granite Workflow Engine lifecycle with JMX, Felix Console, and direct log access.

| Skill | Description | Try it |
|-------|-------------|--------|
| [workflow-model-design](skills/aem-workflow/workflow-model-design/SKILL.md) | Design workflow models — step types, variables, OR/AND splits | `Design an approval workflow with OR split` |
| [workflow-development](skills/aem-workflow/workflow-development/SKILL.md) | Implement custom WorkflowProcess steps, ParticipantStepChooser, OSGi service registration | `Create a custom workflow process step` |
| [workflow-triggering](skills/aem-workflow/workflow-triggering/SKILL.md) | Start workflows via Timeline UI, WorkflowSession API, HTTP API, Manage Publication, or replication triggers | `How do I trigger a workflow on content activation?` |
| [workflow-launchers](skills/aem-workflow/workflow-launchers/guide.md) | Configure Workflow Launchers that auto-start workflows on JCR content changes | `Set up a launcher for asset uploads` |
| [workflow-debugging](skills/aem-workflow/workflow-debugging/SKILL.md) | Debug stuck workflows, failed steps, missing Inbox tasks, thread pool exhaustion, queue backlogs — with JMX and direct log access | `My workflow is stuck — help debug` |
| [workflow-triaging](skills/aem-workflow/workflow-triaging/SKILL.md) | Classify workflow incidents, gather JMX/Splunk data, and map to runbooks | `Triage this workflow failure` |
| [workflow-orchestrator](skills/aem-workflow/workflow-orchestrator/guide.md) | End-to-end workflow lifecycle orchestration across all sub-skills | `Build a complete content approval workflow` |

### Query & indexing

| Skill | Description | Try it |
|-------|-------------|--------|
| [tuning-oak-query-indexes](skills/tuning-oak-query-indexes/SKILL.md) | Diagnose and tune Oak query performance with property and Lucene index definitions, plus query plans from `explain` or the AEM Query Performance tool | `Why is this query slow in my AEM 6.5 author?` |

### Replication

Content distribution lifecycle from agent configuration to troubleshooting.

| Guide | Description | Try it |
|-------|-------------|--------|
| [configure-replication-agent](skills/aem-replication/references/configure-replication-agent.md) | Configure replication agents for publishing, dispatcher flush, and reverse replication | `Set up a dispatcher flush agent` |
| [replicate-content](skills/aem-replication/references/replicate-content.md) | Activate and deactivate content using UI, workflows, and package manager | `How do I activate a page tree?` |
| [replication-api](skills/aem-replication/references/replication-api.md) | Use the Replication API programmatically in custom code — 57 Java examples for OSGi services, servlets, and workflow steps | `Publish content programmatically from a servlet` |
| [troubleshoot-replication](skills/aem-replication/references/troubleshoot-replication.md) | Diagnose and fix blocked queues, connectivity failures, and distribution problems — 12+ troubleshooting scenarios | `My replication queue is blocked` |
| [replication-orchestrator](skills/aem-replication/references/replication-orchestrator.md) | End-to-end replication lifecycle orchestration across all bundled guides — new environment setup, production incidents, performance optimization, and migration preparation | `Set up replication for a new AEM 6.5 environment end-to-end` |
