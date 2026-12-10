# Launcher Condition Patterns — AEM Cloud Service

## Glob Pattern Syntax

The `glob` property uses a glob/regex hybrid. AEM's `WorkflowLauncherListener` matches the path of the node resolved for `nodetype` (see [Glob-to-Payload Mapping](#glob-to-payload-mapping)) against the glob using the following rules:

| Pattern | Matches |
|---|---|
| `/content/dam(/.*)?` | `/content/dam` and all descendants |
| `/content/dam/.*` | All direct and indirect children of `/content/dam` (regex) |
| `/content/dam/brand1/.*` | Everything under `/content/dam/brand1` |
| `/content/dam/*/jcr:content` | `jcr:content` of any direct child of `/content/dam` |
| `/content/dam/**/jcr:content` | `jcr:content` at any depth under `/content/dam` |
| `/content/[^/]+/en(/.*)?` | `en` branch of any top-level site |

**Note:** The path matched is the **event node path**, not the asset or page path. For DAM assets, the event fires on `dam:AssetContent` (the `jcr:content` node of the asset), not on the `dam:Asset` node itself.

---

## Event Type Patterns

```xml
eventType="{Long}1"    <!-- Created: node added -->
eventType="{Long}16"   <!-- Modified: property added, changed or removed -->
eventType="{Long}2"    <!-- Removed: node removed -->
```

These are the only values that fire. They are matched exactly, not as a bit field, so combined values such as `3`, `6`, `7` or `17` never start a workflow. For more than one event type, deploy one launcher per value with the same `glob`, `nodetype` and `workflow`.

---

## Common Condition Patterns

### Match a Specific Property Value

Fire only when the node has `cq:type = "publicationevent"`:
```
property=cq:type,value=publicationevent,type=STRING
```

### Match a Boolean Property

Fire only when `dam:sha1Changed = true`:
```
property=dam:sha1Changed,value=true,type=BOOLEAN
```

### Match a Numeric Property Threshold

This is limited — conditions support equality only, not comparisons. For threshold logic, implement a `WorkflowProcess` step that validates and terminates early if the condition is not met.

---

## Common Node Type Patterns

| Use Case | `nodetype` |
|---|---|
| DAM asset upload | `dam:AssetContent` |
| Rendition file change | `nt:file` |
| Page edit | `cq:PageContent` |
| Generic content node | `nt:unstructured` |
| Any node (no filter) | *(omit the property)* |

---

## Glob-to-Payload Mapping

The payload is the node that matches the launcher's `nodetype`. The `glob` is matched against that node's path, not the event path.

- For property events (`eventType=16`), the event node is the parent of the property. If it isn't of `nodetype`, the launcher moves to the parent of the nearest `jcr:content` ancestor, repeating until a node matches `nodetype`; no match means no launch.
- For `eventType=1` there is no walk-up: the added node itself must be of `nodetype`.

| `nodetype` | Edit | Payload, and what `glob` must match |
|---|---|---|
| `cq:Page` | `<page>/jcr:content` or a component under it | `<page>` |
| `cq:PageContent` | `<page>/jcr:content` | `<page>/jcr:content` |
| `dam:Asset` | `<asset>/jcr:content/metadata` | `<asset>` |
| `dam:AssetContent` | `<asset>/jcr:content` | `<asset>/jcr:content` |
| `nt:file`, `eventType=1` | rendition `original` added | `<asset>/jcr:content/renditions/original` |

- A `cq:Page` launcher whose glob ends in `/jcr:content` never fires.
- A `dam:AssetContent` launcher doesn't fire on a `metadata` edit: the walk-up skips from `metadata` to the `dam:Asset`.
- A `cq:PageContent` launcher does fire on a component edit, because AEM writes `cq:lastModified` on the page's `jcr:content`.

---

## Run Mode Patterns

### Author Only (Most Common for Launchers)

```xml
runModes="[author]"
```

Launchers configured this way will not fire on publish tier, which is typical because content changes originate on Author.

### Both Author and Publish

```xml
<!-- omit runModes entirely -->
```

### Publish Only (Rare)

```xml
runModes="[publish]"
```

---

## Avoiding Infinite Loops

A launcher can cause a loop if:
1. Workflow step A modifies content at path X
2. The launcher watches path X and fires again
3. New workflow instance starts → modifies X again → loop

**Prevention strategies:**

1. **Add the workflow model to `excludeList`:** The launcher will not re-fire if the last write was by the same workflow model
2. **Set user data on the JCR session:** Use `session.setUserData(WorkflowLauncherListener.GLOBALLY_EXCLUDED_EVENT_USER_DATA)` in your process step to mark the session so the launcher ignores events from it
3. **Use a condition** to check a flag set by the workflow step that prevents re-triggering

```java
// In WorkflowProcess.execute() — mark this session so launchers ignore it
Session jcrSession = resolver.adaptTo(Session.class);
jcrSession.getWorkspace().getObservationManager()
    .setUserData("workflowmanager");
```

The string `"workflowmanager"` is the value of `WorkflowLauncherListener.GLOBALLY_EXCLUDED_EVENT_USER_DATA`.
