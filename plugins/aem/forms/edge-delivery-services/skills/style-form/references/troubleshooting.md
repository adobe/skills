# Troubleshooting Form Styles

## Styles do not apply: specificity

The default rules in `blocks/form/form.css` are mostly scoped as `main .form …` or `main .form form …`. A custom rule must match or exceed the specificity of the default rule that sets the same property, or load after it with equal specificity.

```css
/* Too weak: loses to the default form block rules */
.text-wrapper input { color: red; }

/* Preferred: block-scoped */
.form .text-wrapper input { color: red; }

/* Only when a default `main .form form …` rule still wins */
main .form form .text-wrapper input { color: red; }
```

Find the default rule that sets the property (search `blocks/form/form.css`) and compare. Prefer overriding the variable it uses instead of raising specificity. Do not use `!important`.

## Variable overrides do not apply: scope

Derived variables such as `--form-label-color: var(--label-color)` are resolved on `:root` in `form.css`. Setting the base variable on a narrower element doesn't change them.

```css
/* No effect on labels: --form-label-color was already resolved on :root */
.form.theme-acme { --label-color: #1f2a44; }

/* Works: set the variable that the rules read */
.form.theme-acme { --form-label-color: #1f2a44; }

/* Also works, but for every form on the site */
:root { --label-color: #1f2a44; }
```

`themes.md` lists the derived variables. Also confirm that the variable exists and is read in the project's `form.css` (e.g. `--form-input-border-color`, not `--form-border-color`; `--form-invalid-border-color` is defined but not read).

## Theme does not apply

- The form block has no `theme-<name>` class: the name in the `theme` select doesn't match `^[a-z0-9][a-z0-9-]*$`, or the form uses "Custom path…" without the Theme name its stylesheet is scoped to.
- The stylesheet isn't requested: the file isn't at `blocks/form/themes/<name>/<name>.css`, with the folder and file named exactly as the theme.
- The new theme isn't in the Theme list: `npm run build:json` wasn't run after editing `blocks/form/_form.json`, or `component-models.json` wasn't committed.
- The background is themed but a white box remains around it: restyle `main div.form-wrapper` (see `themes.md`).

## Selector matches nothing: structure

```css
/* Assumes inputs are direct children of form; most are inside wrappers */
.form form > input { … }

/* Targets the generated structure */
.form .text-wrapper input { … }
```

- Field name classes are lowercased: a field named `postalCode` renders `field-postalcode`.
- Dropdowns use `select`, not `input`.
- Custom components keep their base type's wrapper class, not `{component-name}-wrapper`.
- Validation errors use `.field-invalid`; there is no `data-valid` attribute or `.error`/`.success` wrapper class.

Inspect the rendered page (or `blocks/form/util.js` and `blocks/form/form.js`) to confirm the real classes before writing selectors.

## Best practices

1. Theme with CSS custom properties first; add selectors only for what variables cannot express.
2. Scope rules with `.form` as the block namespace, or `.form.theme-<name>` in a theme.
3. Avoid `main .form form` unless needed to outrank an equally specific default.
4. Target `.{type}-wrapper` for consistent component styling; use `.field-{name}` for one-off fields.
5. Keep selector patterns consistent across the project.
6. Test on mobile, tablet and desktop widths.
7. Preserve accessibility: visible focus indicators, sufficient contrast, and no hiding of labels or error messages from assistive technology.
