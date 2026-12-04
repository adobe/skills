# Form Themes

A theme is a stylesheet that authors pick per form in the Universal Editor. Check that the project supports themes first (`SKILL.md`, Step 1).

## How a form gets its styles

`loadFormCustomStyles` in `blocks/form/form.js` reads the form's properties when the form renders:

| Theme property (`theme`) | Class on the form block | Stylesheet loaded |
|---|---|---|
| A theme name, e.g. `acme` | `theme-acme` | `blocks/form/themes/acme/acme.css` |
| `custom` ("Custom path…") | `theme-<themeName>` when the optional "Theme name" is set | The "Form Specific styles path" (`style`) |
| Not set (forms made before themes) | none | The `style` path, if set |

- Paths are relative to the code base (`window.hlx.codeBasePath`); a leading `/` is optional.
- Theme names must match `^[a-z0-9][a-z0-9-]*$`. A name that doesn't match is ignored, with a console warning.
- The stylesheet loads in addition to `form.css`, never instead of it.
- In the Universal Editor, a change of theme, theme name or stylesheet path is applied without a reload. A stylesheet that was loaded stays loaded until the page reloads, so a theme that isn't scoped to its class keeps applying after an author switches away.

## Create a theme

A theme uses the three controls, in this order, all scoped to `.form.theme-<name>`:

1. Create `blocks/form/themes/<name>/<name>.css`. Put fonts and images next to it, and reference them with relative `url()`s.
2. Form variables: override them on `.form.theme-<name>` (see the tokens below).
3. Component selectors: `.form.theme-<name> .<type>-wrapper …`, only where a variable can't do it.
4. Named fields, if the theme is for one form: `.form.theme-<name> .field-<name> …`.
5. Restyle anything outside the block that the theme changes (below).
6. Register it: add `{ "name": "<Label>", "value": "<name>" }` to the `theme` select of the `form` model in `blocks/form/_form.json`, before "Custom path…". Run `npm run build:json` and keep the regenerated `component-models.json`.

```css
/* blocks/form/themes/acme/acme.css */

@font-face {
    font-family: acme-sans;
    src: url('fonts/acme-sans.woff2') format('woff2');
    font-display: swap;
}

/* Variables */
.form.theme-acme {
    /* base variables: read directly by a few rules in form.css */
    --button-primary-color: #c8102e;
    --form-error-color: #b00020;

    /* --form-* tokens: set them even when they derive from a base variable */
    --form-label-color: #1f2a44;
    --form-paragraph-color: #3d4660;
    --form-fieldset-legend-color: #1f2a44;
    --form-input-border-color: #b8bfcc;
    --form-button-background-color: #c8102e;
    --form-button-background-hover-color: #9e0c24;
    --form-card-selected-border-color: #c8102e;

    font-family: acme-sans, sans-serif;
}

/* Component selectors */
.form.theme-acme .button-wrapper button {
    border-radius: 999px;
}

/* Named fields */
.form.theme-acme .field-policynumber input {
    font-family: monospace;
}
```

## Tokens a theme must set itself

These tokens are defined on `:root` from other variables, so they keep the default value when only the variable they come from is set on `.form.theme-<name>`:

| Token | Defined from |
|---|---|
| `--form-background-color`, `--form-input-background-color`, `--form-button-color`, `--form-upload-background-color`, `--form-card-background` | `--background-color-primary` |
| `--form-label-color`, `--form-paragraph-color` | `--label-color` |
| `--form-fieldset-legend-color`, `--form-upload-color` | `--form-label-color` |
| `--form-input-border-color` | `--border-color` |
| `--form-button-background-color`, `--form-card-selected-border-color`, `--form-card-selected-shadow` | `--button-primary-color` |
| `--form-button-background-hover-color` | `--button-primary-hover-color` |
| `--form-label-font-size`, `--form-paragraph-font-size`, `--form-button-font-size`, `--form-upload-font-size`, `--form-fieldset-legend-font-size` | `--form-font-size-*` |

A few rules in `form.css` read `--background-color-primary`, `--border-color`, `--button-primary-color`, `--button-secondary-color` and `--form-error-color` directly. Set those on the theme too when it changes those colors. Check the project's `form.css`: it may define more.

## Outside the block

The form block sits in a section. `form.css` styles two of its ancestors, which a `.form.theme-<name>` rule doesn't reach:

- `main div.form-wrapper`: a white card with padding, rounded corners and a shadow.
- `main .form-container` (the section): `--form-background-color` and `--form-padding`, resolved on that element.

A theme that changes the background restyles them:

```css
main div.form-wrapper:has(> .form.theme-acme) {
    background: #f4f6fa;
    box-shadow: none;
}
```

## A stylesheet for one form

When a look belongs to one form and shouldn't be in the Theme list:

- **Project with themes:** put the stylesheet anywhere in the code, for example `styles/acme-form.css`. The author chooses "Custom path…", sets the path and a Theme name such as `acme`, and the stylesheet scopes its rules to `.form.theme-acme` like a theme.
- **Project without themes:** the author sets the path in "Form Specific styles path"; in a document-based form, a block row `style: <path>` does the same. No class is added, so scope rules to `.form`, and keep to one styled form per page, or the rules apply to every form on it.
