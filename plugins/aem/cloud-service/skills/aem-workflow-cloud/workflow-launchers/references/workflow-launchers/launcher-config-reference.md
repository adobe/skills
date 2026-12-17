# Launcher Configuration Reference — AEM Cloud Service

## Node Type: `cq:WorkflowLauncher`

A launcher node at `/conf/global/settings/workflow/launcher/config/<name>` must have `jcr:primaryType="cq:WorkflowLauncher"`.

## Property Reference

### `eventType` (Long, required)

Each launcher configuration selects exactly one triggering event. Use separate launcher nodes when the same workflow must react to multiple event types.

| Value | Launcher event | Use |
|---|---|---|
| `16` | `Event.PROPERTY_CHANGED` | Modified, including property additions and removals |

Do not use JCR's `PROPERTY_ADDED`, `PROPERTY_REMOVED`, `NODE_MOVED`, or `PERSIST` constants, or combine bit values, in a launcher configuration.

### `glob` (String, required)

A glob pattern matched against the **absolute path** of the node resolved for `nodetype`, which is also the workflow payload. See `condition-patterns.md` → Glob-to-Payload Mapping.

The value is compiled as a Java regex, not a shell glob.

Examples:
```
/content/dam(/.*)?           → any path under /content/dam
```

### `nodetype` (String, required)

JCR node type of the node resolved by the launcher. The glob and workflow payload use this resolved node; it can be an ancestor of the original event node.

Common node types:
- `dam:AssetContent` — content node of a DAM asset
- `nt:file` — file node (e.g., rendition files)
- `cq:Page` — a page
- `cq:PageContent` — a page's jcr:content
- `nt:unstructured` — generic node (broad match)

### `conditions` (String[], optional)

Array of conditions that must all be true on the resolved node.

Use `<property-name>==<regex>` or `<property-name>!=<regex>`. Use `||` for alternatives in one entry.

Example — fire only if the resolved node has property `cq:type` equal to `publicationevent`:
```
cq:type==publicationevent
```

Multiple conditions use multiple array entries — all must match (AND logic).

### `workflow` (String, required)

**Runtime path** of the workflow model. Must be under `/var/workflow/models/`.

```
/var/workflow/models/dam/update_asset
/var/workflow/models/my-custom-workflow
```

Do **not** use the design-time path (`/conf/global/settings/workflow/models/...`).

### `enabled` (Boolean)

`true` to activate the launcher. `false` to deactivate it without deleting the configuration. Defaults to `true`.

### `description` (String, optional)

Free-text description visible in the Launchers UI.

### `excludeList` (String[], optional)

List of workflow model IDs. If the content's `cq:lastReplicatedBy` or similar metadata indicates one of these models triggered the last change, the launcher will not re-fire.

### `runModes` (String, optional)

Restricts the launcher to specific run modes. Leave empty to apply to all run modes.

Common values: `author`, `publish`.

### `disabledFeatures` (String[], optional)

Internal — do not set in custom launchers.

---

## Complete `.content.xml` Templates

The `<!-- launcher-event: ... -->` markers below are a check of this repository: `scripts/check-launcher-events.mjs` fails CI when a marker disagrees with the template's `eventType`, so keep them in sync when you edit a template. Do not copy the markers into the `.content.xml` of a launcher you write.

### Template 1: DAM Asset Upload

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!-- launcher-event: expect 1 (NODE_ADDED) -->
<jcr:root
    xmlns:jcr="http://www.jcp.org/jcr/1.0"
    xmlns:cq="http://www.day.com/jcr/cq/1.0"
    jcr:primaryType="cq:WorkflowLauncher"
    eventType="{Long}1"
    glob="/content/dam(/.*)?/jcr:content/renditions/original"
    nodetype="nt:file"
    workflow="/var/workflow/models/dam/update_asset"
    enabled="{Boolean}true"
    description="DAM Update Asset on original rendition upload"
    runModes="author"/>
```

### Template 2: Page Content Modification

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!-- launcher-event: expect 16 (PROPERTY_CHANGED) -->
<jcr:root
    xmlns:jcr="http://www.jcp.org/jcr/1.0"
    xmlns:cq="http://www.day.com/jcr/cq/1.0"
    jcr:primaryType="cq:WorkflowLauncher"
    eventType="{Long}16"
    glob="/content/my-site(/.*)?/jcr:content"
    nodetype="cq:PageContent"
    workflow="/var/workflow/models/my-review-workflow"
    enabled="{Boolean}true"
    description="Request review whenever site page content is modified"
    runModes="author"/>
```

### Template 3: Disabled Overlay (suppress OOTB launcher)

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!-- launcher-event: expect 1 (NODE_ADDED) -->
<jcr:root
    xmlns:jcr="http://www.jcp.org/jcr/1.0"
    xmlns:cq="http://www.day.com/jcr/cq/1.0"
    jcr:primaryType="cq:WorkflowLauncher"
    eventType="{Long}1"
    glob="/content/dam(/.*)?/jcr:content/renditions/original"
    nodetype="nt:file"
    workflow="/var/workflow/models/dam/update_asset"
    enabled="{Boolean}false"
    description="OVERLAY: disabled OOTB dam_update_asset_create"/>
```
