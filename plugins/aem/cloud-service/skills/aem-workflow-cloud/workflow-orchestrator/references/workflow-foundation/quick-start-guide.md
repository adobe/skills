# Quick Start Guide — AEM Workflow Development (Cloud Service)

## Determine What You Need

```
User request
    ├── "How do I create a workflow model?"
    │       → workflow-model-design/guide.md
    │
    ├── "How do I write a custom process step / participant chooser?"
    │       → workflow-development/guide.md
    │
    ├── "How do I start a workflow programmatically / via API?"
    │       → workflow-triggering/guide.md
    │
    ├── "How do I auto-trigger a workflow when content changes?"
    │       → workflow-launchers/guide.md
    │
    └── "I need end-to-end help designing + building + deploying a workflow"
            → workflow-orchestrator/guide.md
```

## Minimum Viable Workflow (3 steps)

1. **Create** a model XML at `/conf/global/settings/workflow/models/my-workflow/jcr:content/model`
2. **Implement** a `WorkflowProcess` class registered with `process.label=My Step`
3. **Deploy** via Cloud Manager pipeline (model in `ui.content`, bundle in `ui.apps`)

## Prerequisite Checklist

```
Before starting:
- [ ] AEM Cloud Service SDK installed locally
- [ ] Maven project with ui.apps + ui.content modules
- [ ] Service user configured (or use existing workflow-process-service)
- [ ] Bundle deployed and process.label visible in Workflow Model Editor
```

## Verify Deployment

> `admin:admin` on `localhost` is for an isolated local AEM SDK only. Never use those credentials or direct repository writes on hosted AEM Cloud Service; use its supported hosted authentication and APIs.

```bash
# Check OSGi bundle active
curl -u admin:admin http://localhost:4502/system/console/bundles/<bundle-name>.json

# Verify process.label registered
curl -u admin:admin "http://localhost:4502/libs/cq/workflow/admin/console/content/models.json"

# Check model synced to /var
curl -u admin:admin "http://localhost:4502/var/workflow/models/my-workflow.json"
```

## Start a Test Workflow via API

> `admin:admin` on `localhost` is for an isolated local AEM SDK only. Never use those credentials or direct repository writes on hosted AEM Cloud Service; use its supported hosted authentication and APIs.

```bash
# POST to /var/workflow/instances — NOT /api/workflow/instances (posting there silently
# writes stray JCR nodes and returns a misleading 2xx without starting any workflow).
# Returns HTTP 201 with an HTML body linking to the new instance path.
curl -u admin:admin -X POST \
  "http://localhost:4502/var/workflow/instances" \
  --data-urlencode "_charset_=utf-8" \
  --data-urlencode "model=/var/workflow/models/my-workflow" \
  --data-urlencode "payloadType=JCR_PATH" \
  --data-urlencode "payload=/content/test-page"

# Follow the exact instance path from the returned <a id="Location"> link.
INSTANCE_PATH="/var/workflow/instances/server0/<date>/<workflow-instance>"
curl -u admin:admin "http://localhost:4502${INSTANCE_PATH}.json"
```

Monitor at: **Tools → Workflow → Instances** → filter by model or status.
