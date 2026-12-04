---
name: style-form
description: "Style and theme AEM Forms Edge Delivery Services (Form block) forms: create a theme authors can pick per form, change colors, fonts, spacing and layout through the form's --form-* CSS variables, restyle fields, panels and buttons, and fix form CSS that doesn't apply. Use when asked to style, theme, brand, restyle or make a dark mode for a form in an aem-boilerplate-forms project. For a custom component's own stylesheet, use create-custom-component."
license: Apache-2.0
---

# Style a Form

Styling is a CSS change in the user's form project, based on [`aem-boilerplate-forms`](https://github.com/adobe-rnd/aem-boilerplate-forms). The defaults are in `blocks/form/form.css`: design tokens as CSS custom properties on `:root`, and rules scoped to `main .form`.

Source: [Customize the look of your forms](https://experienceleague.adobe.com/en/docs/experience-manager-cloud-service/content/edge-delivery/build-forms/universal-editor/style-theme-forms) (Experience League).

## References (read as needed)

| File | Read when |
|------|-----------|
| `references/themes.md` | Creating or changing a form theme, or a custom stylesheet scoped to one form |
| `references/css-custom-properties.md` | Choosing which variables to override; state and responsive patterns |
| `references/component-structure.md` | Writing selectors for a field type, one field, panels, file attachments or buttons |
| `references/troubleshooting.md` | A rule or variable override has no effect |

## Workflow

### Step 1: Inspect the project

Read `blocks/form/form.css`, `styles/styles.css` and the files under `blocks/form/themes/` if that folder exists. Use the variable names the project defines: a variable that `form.css` never reads has no effect.

The project supports themes when `blocks/form/form.js` exports `resolveFormTheme` and the `form` model in `blocks/form/_form.json` has a `theme` select. Older projects only have the "Form Specific styles path" (`style`) property.

### Step 2: Choose where the change goes

| Request | Where |
|---|---|
| A look authors can pick per form (brand, dark, compact) | A theme: `blocks/form/themes/<name>/<name>.css`, scoped to `.form.theme-<name>`, and an option in the `theme` select. See `references/themes.md` |
| One look for every form on the site | Variable overrides on `:root` in `styles/styles.css` |
| One form, in a project without themes | A stylesheet set in that form's "Form Specific styles path". See `references/themes.md` |
| Restyle a field type, one field, panels or buttons | Selectors from `references/component-structure.md`, in whichever file above fits the scope |
| A custom component's own look | The component's `<name>.css`, with the `create-custom-component` skill |

Don't edit the defaults in `blocks/form/form.css` when an override does the job, and don't use `!important`.

### Step 3: Write the CSS

- In a theme, set the `--form-*` tokens themselves. Tokens such as `--form-label-color: var(--label-color)` are resolved on `:root`, so setting `--label-color` on `.form.theme-<name>` doesn't change them. Set the base variable as well when a rule in `form.css` reads it directly.
- Start every theme rule with `.form.theme-<name>`, so it can't leak into other forms on the page.
- Some styling sits outside the block: the section's `main div.form-wrapper` card (white background, shadow) and `main .form-container`. A theme that changes the background restyles them with `:has(> .form.theme-<name>)` or `:has(.form.theme-<name>)`.
- A dark theme sets `color-scheme: dark` on `.form.theme-<name>`, so checkboxes, radios, date pickers and dropdowns render dark too.
- Error styling uses `.field-invalid` on the field wrapper. Field classes are lowercased (`postalCode` renders `field-postalcode`), and dropdowns are `select`, not `input`.

### Step 4: Register a new theme

Add `{ "name": "<Label>", "value": "<name>" }` to the options of the `theme` select in `blocks/form/_form.json`, before "Custom path…". Then run `npm run build:json` and keep the regenerated `component-models.json`. The theme name must match `^[a-z0-9][a-z0-9-]*$`; any other name is ignored.

### Step 5: Validate

1. `npm run lint`.
2. Look at the form in a browser at desktop and mobile widths: text contrast, a visible keyboard focus, error state, disabled fields, and the card around the form.
3. For a theme, pick it in the form's properties in the Universal Editor and switch back to Default: the form updates without a reload.

### Step 6: Report

List the files changed, which forms the change applies to and how authors select it, and anything you couldn't check.
