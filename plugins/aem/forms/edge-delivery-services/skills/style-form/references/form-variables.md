# Form CSS Variables

The first control, and the one that sets most of a form's look: field look and feel, labels, error messages, buttons and other controls. The Form block defines these variables on `:root` in `blocks/form/form.css`, and its rules read them, so one override restyles every component that uses it.

The `--form-*` variables build on page-style variables: `--background-color-primary`, `--label-color`, `--border-color`, `--button-primary-color` and `--button-secondary-color`. Map those to the site's own variables so forms follow the page:

```css
/* styles/styles.css */
:root {
    --background-color-primary: var(--background-color);
    --label-color: var(--text-color);
    --button-primary-color: var(--link-color);
    --button-primary-hover-color: var(--link-hover-color);
}
```

Overrides on `:root` apply to every form on the site. To restyle only the forms that use a theme, override the variables on `.form.theme-<name>` instead: see `themes.md` for which ones a theme has to set itself.

Check the project's own `blocks/form/form.css` for the exact list before overriding; projects may have added or renamed variables. Variables that are not defined there have no effect.

## Default variables

### Color

```css
:root {
    --background-color-primary: #fff;
    --label-color: #666;
    --border-color: #818a91;
    --form-error-color: #ff5f3f;
    --button-primary-color: #5F8DDA;
    --button-secondary-color: #666;
    --button-primary-hover-color: #035fe6;

    --form-background-color: var(--background-color-primary);
    --form-input-border-color: var(--border-color);
    --form-input-background-color: var(--background-color-primary);
    --form-input-disable-color: #ebebe4;
    --form-invalid-border-color: #ff5f3f; /* defined, but no rule in form.css reads it */
    --form-label-color: var(--label-color);
    --form-paragraph-color: var(--label-color);
}
```

### Typography and spacing

```css
:root {
    --form-font-size-m: 22px;
    --form-font-size-s: 18px;
    --form-font-size-xs: 16px;

    --form-label-font-size: var(--form-font-size-s);
    --form-label-font-weight: 400;
    --form-title-font-weight: 600;
    --form-input-font-size: 1rem;

    --form-field-horz-gap: 40px;
    --form-field-vert-gap: 20px;
    --form-field-gap: 5px;
    --form-input-padding: 0.75rem 0.6rem;
    --form-input-border-size: 1px;
    --form-padding: 0 10px;
}
```

### Layout, panels and buttons

```css
:root {
    --form-width: 100%;
    --form-columns: 12;
    --form-submit-width: 100%;

    --form-fieldset-border: 0;
    --form-fieldset-columns: 1;
    --form-fieldset-legend-color: var(--form-label-color);
    --form-fieldset-legend-font-size: var(--form-label-font-size);
    --form-fieldset-legend-font-weight: var(--form-title-font-weight);
    --form-fieldset-legend-border: none;
    --form-fieldset-legend-padding: 0;

    --form-button-color: var(--background-color-primary);
    --form-button-font-size: var(--form-font-size-s);
    --form-button-background-color: var(--button-primary-color);
    --form-button-background-hover-color: var(--button-primary-hover-color);
    --form-button-border: 2px solid transparent;
    --form-button-padding: 15px 50px;

    --form-card-border-radius: 4px;
    --form-card-padding: 0.6rem 0.8rem;
    --form-card-shadow: 0 1px 2px rgb(0 0 0 / 3%);
    --form-card-hover-shadow: 0 2px 4px rgb(0 0 0 / 6%);
}
```

## Override patterns

For one look on every form of the site, override variables at `:root` in `styles/styles.css`. There, base variables (`--background-color-primary`, `--label-color`, `--border-color`, `--button-primary-color`) cascade into the derived `--form-*` variables, because both are resolved on `:root`. Inside `.form.theme-<name>` they don't: set the `--form-*` variables themselves (`themes.md`).

**Compact layout**

```css
:root {
    --form-font-size-m: 18px;
    --form-font-size-s: 14px;
    --form-font-size-xs: 12px;
    --form-field-horz-gap: 20px;
    --form-field-vert-gap: 15px;
    --form-input-padding: 0.5rem 0.4rem;
}
```

**Card around the form.** `form.css` already draws a card: `main div.form-wrapper` has a white background, `40px` padding, `12px` rounded corners and a shadow, set as plain values rather than variables. Restyle that rule instead of adding a second card on `.form`. (The `--form-card-*` variables style radio and checkbox options shown as cards, not this container.)

```css
main div.form-wrapper {
    background: #f8f9fa;
    padding: 1.5rem 2rem;
    max-width: 600px;
    margin: 2rem auto;
}
```

**Brand theme.** Define brand tokens once, then map them onto the form variables:

```css
:root {
    --brand-primary: #2563eb;
    --brand-primary-hover: #1d4ed8;
    --brand-secondary: #64748b;
    --brand-error: #dc2626;
    --brand-background: #f8fafc;

    --button-primary-color: var(--brand-primary);
    --button-primary-hover-color: var(--brand-primary-hover);
    --form-error-color: var(--brand-error);
    --form-background-color: var(--brand-background);
    --label-color: var(--brand-secondary);
    --border-color: #d1d5db;
    --form-input-padding: 1rem;
    --form-field-vert-gap: 1.5rem;
    --form-label-font-weight: 500;
}
```

## State patterns

The form block adds `.field-invalid` to a field wrapper (or to the enclosing radio/checkbox group fieldset) while it shows a validation error, and removes it when the error clears. Use this class for error styling. There is no success class: absence of `.field-invalid` does not distinguish an untouched field from a valid one.

```css
.form .field-invalid input,
.form .field-invalid select,
.form .field-invalid textarea {
    border-color: var(--form-error-color);
    box-shadow: 0 0 0 2px rgb(255 95 63 / 10%);
}

.form .text-wrapper input:focus,
.form .email-wrapper input:focus {
    outline: none;
    border-color: var(--button-primary-color);
    box-shadow: 0 0 0 2px rgb(95 141 218 / 20%);
}

.form input:disabled {
    background-color: var(--form-input-disable-color);
    cursor: not-allowed;
}
```

When removing the default `outline` on focus, always replace it with another clearly visible focus indicator.

## Responsive patterns

Change variables inside media queries so every component responds consistently:

```css
@media (width <= 768px) {
    :root {
        --form-input-padding: 0.875rem;
        --form-field-vert-gap: 1rem;
        --form-padding: 1rem;
    }
}
```
