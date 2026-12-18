---
name: aem-workflow-cloud
description: |
  Single entry point for all AEM as a Cloud Service Workflow skills. Covers workflow model design,
  custom process step and participant chooser development, launcher configuration, workflow triggering,
  and production support including debugging stuck/failed workflows, triaging incidents with Cloud Manager
  logs, thread pool analysis, and Sling Job diagnostics for the Granite Workflow Engine.
license: Apache-2.0
compatibility: Requires AEM as a Cloud Service. Maven project structure with core and ui.apps modules.
metadata:
  version: "1.0.2"
  aem_version: "Cloud Service"
---

# AEM Cloud Service Workflow

Route user requests to the appropriate specialist guide based on intent.

## Intent Router

| User Intent | Guide | Path |
|---|---|---|
| Create a workflow model, add steps, design OR/AND splits, configure variables | Model Design | [workflow-model-design/guide.md](./workflow-model-design/guide.md) |
| Implement a custom WorkflowProcess step, ParticipantStepChooser, OSGi service registration | Development | [workflow-development/guide.md](./workflow-development/guide.md) |
| Start a workflow from code, HTTP API, Timeline UI, Manage Publication | Triggering | [workflow-triggering/guide.md](./workflow-triggering/guide.md) |
| Configure a launcher, auto-start on asset upload, overlay OOTB launcher | Launchers | [workflow-launchers/guide.md](./workflow-launchers/guide.md) |
| Workflow stuck, failed step, missing Inbox task, stale instances, thread pool exhaustion, purge | Debugging | [workflow-debugging/guide.md](./workflow-debugging/guide.md) |
| Classify a workflow incident, determine required logs, Splunk queries, data gathering checklist | Triaging | [workflow-triaging/guide.md](./workflow-triaging/guide.md) |
| End-to-end lifecycle or requests spanning multiple concerns | Orchestrator | [workflow-orchestrator/guide.md](./workflow-orchestrator/guide.md) |

## How to Use

1. Match the user's request to one row in the Intent Router table above.
2. Read the linked guide and follow its workflow, references, and output contract.
3. For broad or ambiguous requests that span multiple concerns, use the **Orchestrator** to coordinate across guides and load foundation references.

## Cloud Service Constraints

| Constraint | Detail |
|---|---|
| No JMX | No `retryFailedWorkItems`, `countStaleWorkflows`, `restartStaleWorkflows`, `purgeCompleted` via JMX |
| `/libs` is immutable | Never write to `/libs`; use `/conf/global/` or `/apps/` overlays |
| Model design-time path | `/conf/global/settings/workflow/models/<id>` |
| Model runtime path (for API calls) | `/var/workflow/models/<id>` |
| Launcher config path | `/conf/global/settings/workflow/launcher/config/` |
| Service users | Always use `workflow-process-service` sub-service; never admin credentials |
| Local SDK examples | `admin:admin` + `localhost` is only for an isolated local AEM SDK. Never reuse it against hosted Cloud; use supported authentication, and never perform direct repository/index writes on hosted environments. |
| OSGi annotations | DS R6 (`@Component`, `@Reference` from `org.osgi.service.component.annotations`) |
| Deploy via | Cloud Manager pipeline — no Package Manager in production |
