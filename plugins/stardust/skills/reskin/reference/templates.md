# Page templates — Figma donor

A Figma file often holds whole page designs: a frame with a header first,
a footer last and kit components between. When a page type has one, the
page is built on it and gated against it. A type without one keeps the
section approach (each source section onto its closest module).

## Detect and bind (automatic)

`figma-donor.mjs capture` writes `canon-source/templates.json`: every
full-page frame in the file, wherever it is nested, with its paired
mobile frame and its sections in order. After the first mapping pass
(each archetype has its `reskin/mapping.json` entry), run:

```bash
node stardust/scripts/reskin/figma-donor.mjs templates
```

It binds each page type in `state.json` to the template it fits best and
writes `reskin/template-binding.json`. With `curation-rules.json` and the
archetype's mapping entry, score = 0.2 name + 0.4 modules (the kit
modules the archetype maps to against those the template holds, a
variant counted as its base) + 0.4 order; otherwise score = 0.4 name +
0.3 section kinds + 0.3 order, against the archetype's content model. A
type below 0.5 binds `null` and keeps the section approach; when the file
has templates, its page gate is `needs-review`. With no templates every
type keeps the section approach. No user input: never ask which template
a type uses. Several types may share a template. Then fit each bound
type's mapping to its template (below).

## Map a templated page

- **The template's section sequence is the skeleton.** Map each source
  section onto the template section it fills, and write that section's
  node in the slot's `templateSection` (`reference/mapping-json.md`).
  The module is the one the template section uses (`module` in the
  binding, or one of `modules` for a wrapper) unless the content cannot fit it or a kit component is made
  for its shape (`mapping-brief.md` § Content fit): the template places
  the section, the component builds it.
- **Source order wins.** Never reorder source content to follow the
  template; the content gate checks order, the page gate scores it.
- **Nesting and repetition are fine.** Cards inside tabs, a list as a
  grid: keep the template's container and put the source items in it.
- **Extra source sections** map to the closest kit module in their
  source position. They are left out of the page score and pass their
  own (d) checks.
- **A template section with no source content is left out**, never
  filled. It counts against the page score.
- **Content only from the source.** `page-sanity.mjs`'s `added` check
  fails any text, link or image the source doesn't have, header and
  footer included (`gates.md` § (c) Sanity).

## Page gate

`figma-gate.mjs page` (and `all`, which runs it) scores the rendered
page against the bound template: 0.6 structure (template sections
present, in order) + 0.4 visual (each matched section against the
template's at desktop and mobile). **Pass is 0.80.** A type with no
template is `SKIP`, or `needs-review` (a FAIL) when the file has templates
and none fit it. Below 0.80, fix the mapping it names (`missing:`,
`order:`) within the two fix iterations; then it is a `figma.page`
residual like any (d) failure (`reference/gates.md` § Fallback ladder).
Every page is gated, siblings included (`reference/handoff.md` §
Sibling gate). The weights and the bar are starting values.

## Page sanity

`page-sanity.mjs` runs on every page, templated or not
(`reference/gates.md` § (c)): nothing added anywhere on the page, the
page's language, tables kept as tables, footnote markers inline,
unbroken headings, no empty grid cells, no clipped or broken media;
text over an image is advisory.
