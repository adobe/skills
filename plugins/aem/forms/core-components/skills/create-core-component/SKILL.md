---
name: create-core-component
description: "Create a new server-side Adaptive Forms Core Component (Java Sling Model, HTL, dialog, site/editor clientlibs, tests, examples) in a working copy of adobe/aem-core-forms-components, and wire it into that repo's build and runtime clientlibs. Use when asked to add, scaffold or build a new core form component or field in that repo. Not for Edge Delivery Services Form-block components (aem-forms-edge-delivery-services plugin), React headless components (create-headless-component), or AEM Sites HTL components (aem-cloud-service create-component)."
license: Apache-2.0
---

# Create a Core Form Component

Build a component across Java, HTL, dialog, clientlibs, tests and examples, wire it in, and prove it works before saying done. Run every command from the root of the `aem-core-forms-components` checkout (it has `bundles/af-core/` and `ui.af.apps/`). Paths below starting `scripts/` or `references/` are relative to this skill's directory: resolve them to absolute paths first.

## 1. Gather requirements

Ask only what the request does not answer.

| Need | Why |
|------|-----|
| Component name | Drives every path, class, category and BEM name (naming table in `references/component-anatomy.md`) |
| Kind: simple field, options field, container, display-only | Picks the Java base class and the closest sibling to copy |
| Custom JCR properties, widget markup, constraints | Dialog fields, Sling Model getters, HTL |
| Forms Core Components version and platform | Only needed if there is no checkout: see `references/core-components-artifact.md`. Never hardcode a version |

Stop if `ui.af.apps/.../components/form/<name>/` or a `FormConstants` entry for it already exists.

## 2. Copy a sibling, do not invent

Scripts below are relative to this skill's directory; resolve to absolute paths and run from the checkout root.

| Script | Step | Use |
|--------|------|-----|
| `scripts/find-sibling.mjs <name>` | 2 | Picks the closest sibling, prints its file tree and every file outside its folder that lists it (the registries to add to) |
| `scripts/scaffold-component.mjs <name> [--write]` | 2 | Optional. Creates the content-free boilerplate (clientlib definitions, `_cq_template.xml`) and adds the registry lines. Dry run unless `--write` |
| `scripts/validate-component.mjs <name>` | 4 | Static check against the checklist and the sibling. Prints a fix for every gap |
| `scripts/run-tests.mjs <name>` | 4 | Runs only tests that need no AEM: `<Pascal>ImplTest` (offline Maven) and Jest |

1. Run `node scripts/find-sibling.mjs <name>`. Open that sibling's `README.md`, its Java model, dialog and view class. Pass `--sibling <other>` if the kind is different (container: `panelcontainer`; options: `checkboxgroup`/`dropdown`; display-only: `text`).
2. Optionally run `node scripts/scaffold-component.mjs <name>` (dry run), then `--write`. Then set `fieldType` in both `_cq_template.xml` files.
3. Write the real files from the sibling following `references/templates.md` (read only the sections you need: the index at its top lists them) and the file list in `references/component-anatomy.md`. Order: `FormConstants` entry, interface, Sling Model impl, `ui.af.apps` files, tests, example proxy and page.
4. Copy the sibling's conventions, not just its files: folder layout, file names (`references/component-anatomy.md`, Naming conventions), dialog fields, test cases. Anything the sibling has that you leave out should be a decision, not an accident.

## 3. What a model gets wrong without this skill

- `@Model` adapters list the interface and `ComponentExporter`; `resourceType` uses the `FormConstants` constant; optional properties use `InjectionStrategy.OPTIONAL`.
- Model code must not throw on a bad authored value: parse leniently (`ComponentUtils.parseNumber`), return `null`/default. Do not hard-code defaults the sibling leaves unset. A numeric constraint gets a `PN_<X>` in `ReservedProperties` and a matching `<x>Message` dialog field.
- Site clientlib category is `core.forms.components.<name>.v1.runtime`, depends on `core.forms.components.runtime.base`, has `allowProxy`. The view class extends `FormView.FormFieldBase`, has `static selectors`, registers with `FormView.Utils.setupField`, and never throws.
- Root HTL `<div>` needs `data-cmp-is`, the four state attributes, `data-cmp-data-layer` and `id="${component.id}"`; the widget id is `<id>-widget`. Read-only means `aria-readonly` plus restoring the model value, not `disabled` (it leaves the tab order).
- Wiring outside the component folder is what gets missed. `find-sibling.mjs` lists it and `references/wiring-checklist.md` explains it:
  1. `ui.af.apps/pom.xml` `<replace ... token=".core-adaptiveform">` line, or the component lands in the wrong group.
  2. `core-forms-components-runtime-all/.content.xml` embed.
  3. `ui.tests/test-module/libs/commons/formsConstants.js` and the examples library index `adaptive-form/.content.xml`.
  4. `_cq_template.xml` in the component and in the example proxy; README; Cypress spec.
- Shared registries (`FormConstants.java`, `ReservedProperties.java`) take additions only. Never run the Maven formatter or an IDE reformat on them: the validator fails on removed or rewrapped lines there.
- A bug fix, including an accessibility fix, goes into the existing version. Bump `v1` to `v2` only when DOM, JS contract or authored properties break: follow `docs/architecture/component-versioning.md` in the checkout.

## 4. Validate (do not report done before this)

Run the validator as soon as the scaffold exists, then after each batch of changes. Treat every `Fix:` line as an instruction; WARN lines are decisions to take or justify in the report.

A. Static check. Exit 1 means fix and re-run:

```bash
node scripts/validate-component.mjs <name> --root .
```

B. Unit tests, no AEM needed: `node scripts/run-tests.mjs <name>`. It reports the real pass count and says when Maven or Jest dependencies are missing; quote that count, not an estimate. Do not run Maven online loops yourself if it reports missing dependencies; give the user the command.

C. Accessibility: walk `references/accessibility-checklist.md`.

D. Cypress runtime and authoring specs modelled on `ui.tests/test-module/specs/textinput/`. They need a running AEM with the IT content deployed, so they are written but not run here. Say so in the report.

If a gate cannot run (no Maven, no network, no AEM instance), do not claim it passed: say which one, why, and the exact command for the user.

## 5. Report

List files created and edited (including the wiring files), the validator summary with every WARN (fixed, or why kept), the `run-tests.mjs` result, and each gate not run with its command (Cypress is always "not run: no AEM").

## References

- `references/component-anatomy.md`: file list, naming conventions, class hierarchy
- `references/templates.md`: one template per file type
- `references/wiring-checklist.md`: registration steps outside the component folder
- `references/accessibility-checklist.md`: WCAG 2.1 AA with the AEM ARIA patterns
- `references/core-components-artifact.md`: reading source from the Maven artifacts when there is no checkout
