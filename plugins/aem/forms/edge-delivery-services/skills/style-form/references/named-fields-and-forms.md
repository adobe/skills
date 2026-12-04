# Named Fields and Forms

The third control: style one field or one form. A named rule inherits the form variables and component selectors, and overrides only what is specific to that field or form. Keep it small: when the same override is needed on several fields, it belongs in a component selector or a variable.

## One field

Every field wrapper has the class `field-<name>`, from the field's name: lowercase, other characters turned into `-`, repeated dashes collapsed, leading and trailing dashes removed. `postalCode` renders `field-postalcode`, `items[0].sku` renders `field-items-0-sku`.

```css
.form .field-policynumber input {
    font-family: monospace;
    letter-spacing: 0.1em;
}
```

- The name class is on the wrapper, so target the control inside it: `input`, `select`, `textarea`, `.field-label`, `.field-description`.
- In a radio or checkbox group, the group `fieldset` and each option wrapper carry the class: `.form .field-plan .radio-wrapper label`.
- A field with the same name in another form gets the same class. Scope the rule to the form (below) when that matters.

## A group of fields: Style class

When the form definition sets `appliedCssClassNames` on a field, those classes are added to the field wrapper. In a document-based form, that is the `Style` column. Use it to style a set of fields chosen by the author, without listing their names:

```css
.form .highlight input {
    background-color: #fff8e1;
}
```

## One form

A form has no class from its name. Target it by:

| Selector | When |
|---|---|
| `.form.theme-<name>` | The form selects a theme, or "Custom path…" with a Theme name |
| `.form form.<class>` | The form definition sets `appliedCssClassNames` on the form: the classes go on the `<form>` element |

```css
/* Same theme as other forms, wider gaps in this one */
.form.theme-acme-claims {
    --form-field-vert-gap: 32px;
}

.form.theme-acme-claims .field-policynumber input {
    font-family: monospace;
}
```

In a project without themes, the "Form Specific styles path" loads a stylesheet for one form but adds no class: rules start with `.form` and apply to every form on the same page.
