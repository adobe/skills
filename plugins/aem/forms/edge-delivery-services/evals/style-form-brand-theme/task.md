# Coastal — A Brand Theme Authors Can Pick

## Problem/Feature Description

Acme Insurance builds its forms with the AEM Forms Form block on Edge Delivery Services. Its new claims campaign uses the "Coastal" brand, and the claims forms must match it. Other forms, including other forms on the same page, must keep their current look.

The brand team wants a theme called **Coastal** that a form author can choose per form in the Universal Editor:

- Colors: form background `#f4f6fa`, labels and text `#14324a`, input borders `#9fb3c8`, primary buttons `#0b7a75` (hover `#085e5a`), errors `#c0392b`. The card around the form uses the same background, without a shadow.
- Every button in a Coastal form is pill-shaped (fully rounded corners).
- The `policyNumber` field, used in all claims forms, shows its value in a monospace font and in uppercase.

## Output Specification

Add the Coastal theme to the project so authors can select it in the form's properties, with all the files it needs. Explain in a short summary which files you changed, how an author selects the theme, and what you verified.

## Input Files

The following files are provided as inputs and form the project root of an AEM Forms Edge Delivery Services project (based on aem-boilerplate-forms). Extract them before beginning. `node_modules` is not installed and there is no network access, so `npm run build:json` and `npm run lint` may not be runnable; if a command cannot run, say so instead of claiming it passed.

=============== FILE: package.json ===============
{
  "name": "acme-forms",
  "private": true,
  "type": "module",
  "scripts": {
    "lint:js": "eslint .",
    "lint:css": "stylelint blocks/**/*.css styles/*.css",
    "lint": "npm run lint:js && npm run lint:css",
    "build:json": "npm-run-all -p build:json:models build:json:definitions build:json:filters",
    "build:json:models": "merge-json-cli -i \"models/_component-models.json\" -o \"component-models.json\"",
    "build:json:definitions": "merge-json-cli -i \"models/_component-definition.json\" -o \"component-definition.json\"",
    "build:json:filters": "merge-json-cli -i \"models/_component-filters.json\" -o \"component-filters.json\""
  }
}

=============== FILE: blocks/form/_form.json ===============
{
  "definitions": [
    {
      "title": "Adaptive Form",
      "id": "form",
      "plugins": {
        "xwalk": {
          "page": {
            "resourceType": "fd/franklin/components/form/v1/form",
            "template": {
              "fieldType": "form"
            }
          }
        }
      }
    }
  ],
  "models": [
    {
      "id": "form",
      "fields": [
        {
          "component": "select",
          "name": "theme",
          "label": "Theme",
          "valueType": "string",
          "options": [
            { "name": "Default", "value": "" },
            { "name": "Custom path…", "value": "custom" }
          ]
        },
        {
          "component": "text",
          "name": "style",
          "label": "Form Specific styles path",
          "valueType": "string",
          "condition": { "===": [{ "var": "theme" }, "custom"] }
        },
        {
          "component": "text",
          "name": "themeName",
          "label": "Theme name",
          "valueType": "string",
          "condition": { "===": [{ "var": "theme" }, "custom"] }
        }
      ]
    }
  ],
  "filters": []
}

=============== FILE: blocks/form/form.js ===============
import { loadCSS } from '../../scripts/aem.js';

// ... rendering code omitted from this fixture ...

const THEME_NAME_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const CUSTOM_THEME = 'custom';

export function resolveFormTheme(properties = {}) {
  const theme = typeof properties?.theme === 'string' ? properties.theme.trim().toLowerCase() : '';
  if (theme && theme !== CUSTOM_THEME) {
    if (!THEME_NAME_PATTERN.test(theme)) return {};
    return { themeClass: `theme-${theme}`, cssPath: `/blocks/form/themes/${theme}/${theme}.css` };
  }
  const result = {};
  const style = properties?.style;
  if (style) result.cssPath = style.startsWith('/') ? style : `/${style}`;
  const themeName = typeof properties?.themeName === 'string' ? properties.themeName.trim().toLowerCase() : '';
  if (theme === CUSTOM_THEME && THEME_NAME_PATTERN.test(themeName)) result.themeClass = `theme-${themeName}`;
  return result;
}

export function loadFormCustomStyles(formDef, block) {
  const { themeClass, cssPath } = resolveFormTheme(formDef?.properties);
  [...block.classList].filter((cls) => cls.startsWith('theme-')).forEach((cls) => block.classList.remove(cls));
  if (themeClass) block.classList.add(themeClass);
  if (cssPath) loadCSS(`${(window.hlx?.codeBasePath || '').replace(/\/$/, '')}${cssPath}`);
}

=============== FILE: blocks/form/form.css ===============
:root {
    --background-color-primary: #fff;
    --label-color: #666;
    --border-color: #818a91;
    --form-error-color: #ff5f3f;
    --button-primary-color: #5F8DDA;
    --button-primary-hover-color: #035fe6;
    --form-background-color: var(--background-color-primary);
    --form-input-border-color: var(--border-color);
    --form-input-background-color: var(--background-color-primary);
    --form-input-disable-color: #ebebe4;
    --form-paragraph-color: var(--label-color);
    --form-label-color: var(--label-color);
    --form-fieldset-legend-color: var(--form-label-color);
    --form-button-color: var(--background-color-primary);
    --form-button-background-color: var(--button-primary-color);
    --form-button-background-hover-color: var(--button-primary-hover-color);
}

main .form-container {
    background-color: var(--form-background-color);
}

main .form {
    background-color: var(--form-background-color);
}

main .form form .field-wrapper .field-label {
    color: var(--form-label-color);
}

main .form form fieldset legend {
    color: var(--form-fieldset-legend-color);
}

main .form form input,
main .form form select,
main .form form textarea {
    border: 1px solid var(--form-input-border-color);
    background-color: var(--form-input-background-color);
}

main .form form .field-invalid input {
    outline: 1px solid var(--form-error-color);
}

main .form form .field-wrapper .field-description {
    color: var(--form-paragraph-color);
}

main .form form .button-wrapper button {
    color: var(--form-button-color);
    background-color: var(--form-button-background-color);
}

main .form form .button-wrapper button:hover {
    background-color: var(--form-button-background-hover-color);
}

main .form form .checkbox-wrapper input:checked {
    border-color: var(--button-primary-color);
}

main div.form-wrapper {
    background: white;
    padding: 40px;
    border-radius: 12px;
    box-shadow: 0 4px 24px rgb(0 0 0 / 8%);
}

=============== FILE: styles/styles.css ===============
:root {
    --body-font-family: roboto, sans-serif;
}

body {
    font-family: var(--body-font-family);
}
