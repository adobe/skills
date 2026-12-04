# Component Selectors

The second control: style a component type the same way in every form, e.g. all dropdowns, all radio groups, all panels. The Form block renders every component in a predictable wrapper, so a rule on the wrapper class of a type applies to all fields of that type. Use it for what the form variables don't control; for one field or one form, see `named-fields-and-forms.md`.

Rules start with `.form`. Put them in `styles/styles.css` for every form on the site, or in a theme, prefixed with `.form.theme-<name>`, for the forms that select it.

## Wrapper classes

Every field wrapper carries three classes:

| Class | Meaning |
|---|---|
| `{type}-wrapper` | The field's base type, from its `fieldType` with any `-input` suffix removed: `text-input` → `text-wrapper`, `number-input` → `number-wrapper`, `email` → `email-wrapper`, `drop-down` → `drop-down-wrapper`. |
| `field-{name}` | The field name converted to a class name: lowercase, non-alphanumeric characters become `-`, repeated dashes collapse to one, and leading/trailing dashes are removed. A field named `firstName` becomes `field-firstname`. |
| `field-wrapper` | Present on every field wrapper. |

A custom component keeps the wrapper class of its base `fieldType`; the form block does not add a `{component-name}-wrapper` class. Style custom components through classes their `decorate()` adds (see the `create-custom-component` skill).

Selector guidance:

- `.form .{type}-wrapper input` — all fields of one type. Preferred for consistent restyling.
- `.form .field-{name} input` — one specific field: see `named-fields-and-forms.md`.
- Avoid `main .form form .{type}-wrapper` unless you must outrank an equally specific default rule (see `troubleshooting.md`).

## General fields (text, number, email, date, …)

```html
<div class="text-wrapper field-nickname field-wrapper" data-required="true">
  <label for="nickname" class="field-label">Nickname</label>
  <input type="text" placeholder="Enter a nickname" maxlength="30" id="nickname" name="nickname" aria-describedby="nickname-description">
  <div class="field-description" aria-live="polite" id="nickname-description">Shown on your public profile.</div>
</div>
```

```css
.form .text-wrapper input {
    border: var(--form-input-border-size) solid var(--form-input-border-color);
    padding: var(--form-input-padding);
    border-radius: 4px;
    width: 100%;
    font-size: var(--form-input-font-size);
    background-color: var(--form-input-background-color);
}

.form .number-wrapper input {
    text-align: center;
}

.form .field-nickname input {
    text-transform: capitalize;
}
```

## Dropdown

A dropdown renders a `select` instead of an `input`:

```html
<div class="drop-down-wrapper field-region field-wrapper" data-required="true">
  <label for="region" class="field-label">Region</label>
  <select id="region" name="region">
    <option value="">Select a region</option>
    <option value="north">North</option>
    <option value="south">South</option>
  </select>
  <div class="field-description" aria-live="polite" id="region-description">Choose your sales region.</div>
</div>
```

```css
.form .drop-down-wrapper select {
    border: var(--form-input-border-size) solid var(--form-input-border-color);
    padding: var(--form-input-padding);
    border-radius: 4px;
    background-color: var(--form-input-background-color);
    font-size: var(--form-input-font-size);
    color: var(--form-label-color);
}

.form .drop-down-wrapper .field-label {
    font-weight: var(--form-label-font-weight);
    font-size: var(--form-label-font-size);
}
```

## Radio and checkbox groups

Groups render as a `fieldset` with a `legend`; each option has its own `radio-wrapper` or `checkbox-wrapper`:

```html
<fieldset class="radio-group-wrapper field-plan field-wrapper" id="plan" name="plan" data-required="true">
  <legend class="field-label">Plan</legend>
  <div class="radio-wrapper field-plan">
    <input type="radio" value="basic" id="plan-basic" data-field-type="radio-group" name="plan">
    <label for="plan-basic" class="field-label">Basic</label>
  </div>
  <div class="radio-wrapper field-plan">
    <input type="radio" value="pro" id="plan-pro" data-field-type="radio-group" name="plan">
    <label for="plan-pro" class="field-label">Pro</label>
  </div>
</fieldset>
```

Checkbox groups use `checkbox-group-wrapper`, `checkbox-wrapper`, `type="checkbox"`, and `data-field-type="checkbox-group"` in the same structure.

```css
.form .radio-group-wrapper,
.form .checkbox-group-wrapper {
    display: flex;
    flex-direction: column;
    margin-bottom: var(--form-field-vert-gap);
    border: var(--form-fieldset-border);
}

.form .radio-group-wrapper legend,
.form .checkbox-group-wrapper legend {
    font-weight: var(--form-title-font-weight);
    font-size: var(--form-fieldset-legend-font-size);
    color: var(--form-fieldset-legend-color);
}

.form .radio-wrapper label,
.form .checkbox-wrapper label {
    color: var(--form-label-color);
    font-size: var(--form-label-font-size);
    cursor: pointer;
}

.form .field-plan .radio-wrapper label {
    /* styles for this group only */
}
```

**Custom radio and checkbox visuals.** Visually hide the native input (keep it focusable and accessible) and draw the control with `::before` on the label:

```css
.form .radio-group-wrapper input[type="radio"],
.form .checkbox-group-wrapper input[type="checkbox"] {
    opacity: 0;
    position: absolute;
    width: 1px;
    height: 1px;
}

.form .radio-group-wrapper input[type="radio"] + label::before,
.form .checkbox-group-wrapper input[type="checkbox"] + label::before {
    content: '';
    display: inline-block;
    width: 16px;
    height: 16px;
    margin-right: 8px;
    border: 2px solid var(--form-input-border-color);
    background-color: var(--form-input-background-color);
    transition: all 0.2s ease;
}

.form .radio-group-wrapper input[type="radio"] + label::before {
    border-radius: 50%;
}

.form .radio-group-wrapper input[type="radio"]:checked + label::before,
.form .checkbox-group-wrapper input[type="checkbox"]:checked + label::before {
    background-color: var(--button-primary-color);
    border-color: var(--button-primary-color);
}

.form .radio-group-wrapper input[type="radio"]:focus-visible + label::before,
.form .checkbox-group-wrapper input[type="checkbox"]:focus-visible + label::before {
    outline: 2px solid var(--button-primary-color);
    outline-offset: 2px;
}
```

## Panels

Panels render as a `fieldset` with `panel-wrapper`; child fields keep their own wrappers:

```html
<fieldset class="panel-wrapper field-shipping field-wrapper">
  <legend class="field-label" data-visible="false">Shipping details</legend>
  <div class="text-wrapper field-street field-wrapper">…</div>
  <div class="text-wrapper field-city field-wrapper">…</div>
</fieldset>
```

```css
.form .panel-wrapper {
    border: 1px solid #ccc;
    padding: 15px;
    border-radius: 4px;
    margin-bottom: 20px;
}

.form .panel-wrapper legend {
    font-weight: bold;
    border-bottom: 1px solid #ddd;
}

.form .field-shipping .text-wrapper {
    margin-bottom: 10px;
}
```

`data-visible="false"` hides an element outside the editor; do not override it to show hidden titles.

## Repeatable panels

Each instance of a repeatable panel carries `data-repeatable="true"` and indexed field names (`items[0].sku`, `items[1].sku`):

```css
.form .panel-wrapper[data-repeatable="true"] {
    border: 1px solid #ccc;
    padding: 15px;
    border-radius: 4px;
}

.form .panel-wrapper[data-repeatable="true"] .field-wrapper {
    margin-bottom: 10px;
}
```

## File attachment

```html
<div class="file-wrapper field-receipt field-wrapper">
  <legend class="field-label">Receipt</legend>
  <div class="file-drag-area">
    <div class="file-dragIcon"></div>
    <div class="file-dragText">Drag and Drop To Upload</div>
    <button class="file-attachButton" type="button">Attach</button>
  </div>
  <input type="file" id="receipt" name="receipt" multiple>
  <div class="files-list">
    <div data-index="0" class="file-description">
      <span class="file-description-name">receipt.pdf</span>
      <span class="file-description-size">26 kb</span>
      <button class="file-description-remove" type="button"></button>
    </div>
  </div>
</div>
```

`files-list` entries are added dynamically as files are attached.

```css
.form .file-wrapper .file-drag-area {
    background-color: #f0f0f0;
    border: 1px dashed #ddd;
    padding: 10px;
    text-align: center;
}

.form .file-wrapper .files-list .file-description {
    display: flex;
    justify-content: space-between;
}

.form .file-wrapper .file-description-name {
    font-weight: bold;
}
```

## Buttons

```css
.form .button-wrapper button {
    background-color: var(--form-button-background-color);
    color: var(--form-button-color);
    padding: var(--form-button-padding);
    border: var(--form-button-border);
    font-size: var(--form-button-font-size);
    border-radius: 4px;
    cursor: pointer;
}

.form .button-wrapper button:hover {
    background-color: var(--form-button-background-hover-color);
}

.form .button-wrapper button[type="reset"] {
    background-color: transparent;
    color: var(--form-label-color);
    border: 1px solid var(--form-input-border-color);
}
```
