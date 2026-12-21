# The content model — capture contract

What `scripts/capture-content.mjs` writes to
`stardust/reskin/content-model/<slug>/content-model.json`, why each
field exists, and the two procedures that keep the capture honest:
scope discovery and the normalization ledger. This is the reskin
Phase 2 contract; the renderer (Phase 4) and both content gates
(Phase 5) consume this file and nothing else for content.

The model is **byte-oriented**: its job is to let a renderer
interpolate every visible string and let a gate assert byte equality.
It complements — does not replace — extract's design-oriented capture
(`../../extract/reference/current-state-schema.md`).

## File shape

```json
{
  "_provenance": {
    "writtenBy": "stardust:reskin/capture-content.mjs",
    "capturedAt": "<ISO-8601>",
    "url": "<page-url>",
    "viewport": "1440x900",
    "scope": "<the --scope string, verbatim>",
    "normalize": { "source": "<ledger path | 'default'>", "ledger": [ { "id", "what", "why" } ] },
    "nav": { "live": true, "waitUntil": "domcontentloaded", "headed": false }
  },
  "metadata": {
    "title": "", "description": "", "canonical": null,
    "ogTags": { "og:title": "…" }, "twitterTags": { "twitter:card": "…" },
    "jsonLd": [ { } ], "lang": "en", "favicon": null
  },
  "scope": [ { "sel": "#content", "whole": false } ],
  "visibleTextNormalized": "<whitespace-normalized innerText of the whole scope — the content-gate reference string>",
  "coverage": { "bodyTextLen": 2911, "scopeTextLen": 2281, "ratio": 0.784, "h1Text": "…", "h1InScope": true },
  "sections": [
    {
      "slot": "s01",
      "rootTag": "div", "rootClass": "stage section",
      "visibleText": "<normalized innerText of this slot>",
      "headings":   [ { "level": "h1", "text": "…" } ],
      "paragraphs": [ "…" ],
      "listItems":  [ "…" ],
      "ctas":       [ { "text": "…", "href": "…", "absHref": "https://…", "classes": "…" } ],
      "images":     [ { "currentSrc": "https://…", "alt": "…", "w": 1200, "h": 675 } ],
      "formControls": [ { "control": "select", "name": "classType", "text": "Select a Class Type Online Classes …",
                          "options": [ "Select a Class Type", "Online Classes & Training", "…" ], "selectedIndex": 0 },
                        { "control": "input", "inputType": "text", "name": "zip", "text": "", "placeholder": "Zip Code" } ],
      "leftovers":  [ { "text": "…", "parentTag": "span", "parentClass": "…" } ],
      "ordered": [
        { "kind": "heading", "level": "h2", "text": "News", "display": "block", "sep": "" },
        { "kind": "cta", "text": "…", "href": "…", "absHref": "https://…", "classes": "…",
          "display": "block", "sep": " ",
          "children": [ { "kind": "heading", "level": "h3", "text": "…", "display": "block", "sep": "" } ] },
        { "kind": "text", "text": "02.07.2026", "parentTag": "time", "parentClass": "…", "sep": " " },
        { "kind": "image", "currentSrc": "https://…", "alt": "…", "sep": "" },
        { "kind": "formControl", "control": "select", "name": "classType", "text": "Select a Class Type …",
          "options": [ "Select a Class Type", "…" ], "selectedIndex": 0, "display": "block", "sep": " " },
        { "kind": "listItem", "text": "SUPERCOMPUTING", "display": "inline", "sep": " " },
        { "kind": "listItem", "text": "ARTIFICIAL INTELLIGENCE", "display": "inline", "sep": "" }
      ],
      "orderedVerified": true,
      "behaviour": { "tray": { "position": "fixed", "height": 160, "toggle": true } }
    }
  ]
}
```

## Slot taxonomy

A **slot** is one coherent content unit — the atom of the Phase 3
mapping brief. The capturer produces one slot per child of the content
root (after descending single-child wrappers); a scope marked whole
(`!`) becomes one slot itself. A slot root that IS itself an
h1..h6/p/li/a element (an sr-only `<h2>` scoped with `!`) is
classified as that kind — it lands in `headings`/`paragraphs`/… like
any descendant, never in `leftovers`.

Each slot carries the same content twice, for two different consumers:

- the **per-type arrays** below (`headings`, `paragraphs`, `listItems`,
  `ctas`, `images`, `leftovers`) — the mapping brief's anatomy surface
  and slot-coverage's assertion surface;
- the **ordered stream** (`ordered`, § The ordered stream) — the
  render surface: the same content in document order with nesting and
  separators preserved, which is what Phase 4 renderers consume.

Within a slot:

- **headings** — h1..h6, visible only, with level. Levels matter
  downstream: the renderer must not skip levels
  (`../../migrate/reference/content-preservation.md` § Headings
  hierarchy).
- **paragraphs / listItems** — visible `p` / `li` normalized
  innerText. A `li` often carries a composite row (kicker + date +
  title); the renderer may parse it apart but must throw when the
  parse doesn't reproduce the string (SKILL.md Phase 4).
- **ctas** — every visible `a` with text and an `href`; one without an
  `href` is inline text, and a tab is a control, not a CTA. An `a` that
  goes nowhere (`href="#"` alone, or `role="button"` on a `#…` /
  `javascript:` href: a popup or toggle opener) is no CTA either: in
  the stream it is a `cta` with `control: true`. `absHref` (the resolved
  absolute URL) is the identity the gate matches on; `href` is kept
  for provenance; `classes` help the mapping brief distinguish CTA
  kinds (button vs text link vs pagination).
- **images** — **ordered, visible** `img` elements (`loading="lazy"`
  admitted even when not yet intersected). `currentSrc` is the
  responsive-resolved URL; the gate compares URL-normalized
  host+path, order-sensitive. A photo the source paints as a CSS
  background (a hero, a feature band, a tile: a raster `url()` on an
  element or its positioned `::before`/`::after`, 200×100 or larger)
  is content too: `background: true`, `w`/`h` its box, `alt` the
  `aria-label` of a `role="img"` host. Icons, repeating textures, SVG and `data:` washes are
  design; `url('')` resolves to the page itself and is no image.
- **formControls** — visible `select` / `input` / `textarea`
  controls. A `<select>`'s option text is part of `innerText` — and
  therefore of the byte-gate reference — but `getComputedStyle` on
  `<option>` computes `display:none`, so without this array the
  option bytes exist ONLY inside the concatenated `visibleText`,
  with no structured field to render from (a nonprofit's
  course-enrolment form: "Select a Class Type / Online Classes /
  … / FIND A CLASS"). Any locator / course-finder / country-picker
  page hits this. Captured: `control` (tag), `name`, `text`
  (`norm(innerText)` — for a select that includes the option
  texts), and per control: `options` (**verbatim, in order**) +
  `selectedIndex` for selects; `inputType` / `value` /
  `placeholder` for inputs and textareas. Visibility is tested on
  the CONTROL (an `input[type=hidden]` is excluded), never on the
  options.
- **leftovers** — text nodes NOT inside h1..h6/p/li/a: eyebrows,
  spans, button labels, figcaptions. **These carry real content** —
  the experiment's eyebrows, slide titles, and the search-button
  label all lived here. A renderer that only consumes
  headings/paragraphs/ctas silently drops leftovers; slot-coverage's
  slot-text check catches it, but consume them deliberately.

Composite slots (one wrapper holding e.g. News *and* Events) are
split at mapping time, not capture time — the brief addresses
sub-units of a slot explicitly (`reference/mapping-brief.md`
§ Slot splitting). When a slot of several components holds an image
beside its text, `sections[].parts` (`[{kind: flow | media,
range: [start, end)}]` over `ordered`) marks the component pair as a
`media` part and the full-width rest as `flow`; absent otherwise.
When the slot's components sit side by side (a mosaic, two columns),
`sections[].tiles` (`[{range: [start, end), row, width}]` over
`ordered`) records each component's run, its row (from the top), and
its share of the slot width; absent when they stack. The components
are read below any child holding the whole stream (a row of columns
beside an empty spacer). A stream that opens or closes outside its row
(an intro above a row of cards, a band kept whole) takes the tiles of
the largest run of top-level nodes one element holds alone: the nodes
before it are the intro, after it the outro. Only a row of like
components counts (every tile has a heading, or every tile the same
node kinds): a text beside its image is a split. Rows stacked in one
band (a heading, a row of three, the next heading, its row) give each
row's tiles, every other component a full-width tile on its own row,
with two such rows or more. When the
components give none but headings sit side by side (`row` > 1: a stats
row, a phase per column), each top-level heading of that level starts
a tile (with the visually hidden labels right before it), up to the
next; the nodes before the first are the slot's intro, outside every
tile. Absent when two tiles of one row overlap.
`sections[].tone` is `dark` or `light` when the band's background
(its first opaque ancestor's colour, or that of a child covering the
band — a transparent wrapper round a painted hero; WCAG luminance under 0.25 or
over 0.85) stands apart from the page's own: another tone class, or a
light band over 0.06 darker than the page. Absent otherwise.

`sectionNav` (page level, beside `sections`) is the current section's
own navigation: a visible link list above the content root, outside it
and the footer, whose links all sit under one section path two or more
segments deep that holds this page — `{ links: [{ text, href, absHref,
current? }] }`, `current` on this page's link. A site-wide menu or a
breadcrumb shares no such path. It is no slot (slot ids do not move);
the renderer draws it as a row of the page's header, where the parity
gate's chrome check looks for it. Absent otherwise.

## The ordered stream

`sections[].ordered` is the **render-ready** view of a slot: the same
content as the per-type arrays, but as kind-tagged nodes in **document
order**, with nesting and separators preserved. Phase 4 renderers
consume this and only this for slot structure — they never
reconstruct order by matching the per-type arrays against
`visibleText` as an oracle.

Node shape:

- `kind` ∈ `heading | paragraph | listItem | cta | image |
  formControl | text`.
  `text` nodes are the stream's leftovers — bare text runs
  (eyebrows, dates, photo credits) with `parentTag`/`parentClass`
  for context, and `inButton: true` when the run sits inside a
  `<button>` below its direct parent (an icon button's sr-only label).
  A `cta` carries `buttonLike: true` when it is styled as a button
  whatever its class names: a painted background or visible border plus
  button-sized padding (≥8px sides, ≥4px top). The renderer gives it the
  donor `.btn`.
  A `listItem` in a `ul`/`ol` carries `list` (the list's id in the
  capture) and `listTop` / `listBottom` (the list's page box), so the
  renderer can tell header tiers apart (`render.md` § Header tiers).
- `text` — normalized **rendered-case** innerText. Stream `text`
  nodes are built on an **innerText-consistent basis**: a text node
  enters the stream only if its text occurs in its parent's rendered
  `innerText`, and the emitted string is the matched slice OF that
  `innerText` — so casing is Chrome's own rendered case
  (text-transform included), by construction.
- `level` (headings), `href`/`absHref`/`classes` (ctas),
  `currentSrc`/`alt` (images — admitted by the same shared
  collector as the `images` array and the gate; a background photo
  carries `background: true` and comes before its host's content;
  `rw` is the image's rendered width in px, and a card keeps an image
  of 160px or less (an icon) at that width instead of stretching it).
- `control`/`name` + `options`/`selectedIndex` (selects) or
  `inputType`/`value`/`placeholder` (inputs, textareas) on
  `formControl` nodes. The node's `text` is the control's
  `innerText` (a select's includes its option texts), so the node
  tiles `visibleText` like any other; the structured fields are the
  render surface. Renderers emit form controls as **equivalent
  controls** — a `<select>` carrying the option texts verbatim, in
  order; an input carrying value/placeholder — restyled with donor
  tokens, never flattened to plain text and never dropped.
- `display` — the computed display value, so the renderer knows an
  inline `li` run from a block list without guessing.
- `small` — `true` on a paragraph or list item set below 90% of the
  body copy size (the font size that sets the most visible text in
  the scopes, headings excluded, whatever element holds it):
  references, abbreviations, footnotes. The
  renderer adds a `small` class, sized by `type.small` when the donor
  has it.
- `emphasis` — `'large'` on a paragraph or text run set at 1.6× the
  body copy size or more (a stat: `72%`, `$45bn`); the renderer adds
  an `emphasis-large` class, sized by `type.display` when the donor
  has it.
- `lineClamp` / `clampGroup` — present when the source clamps the
  node's text: its element (or the transparent wrapper it sits in) has
  a computed `-webkit-line-clamp` on a vertical `-webkit-box` (Chrome
  computes that display as `flow-root` / `inline-block`) or a standard
  `line-clamp`. `lineClamp` is the line count; `clampGroup` numbers
  the clamped element within the slot, so a post body's text run and
  the raw URL link inside it share one group. `stream-render` puts the
  top-level nodes of one group in a single
  `<div class="clamp" style="-webkit-line-clamp: N">`: the text stays
  whole in the DOM (and in `innerText`, so the byte gate is unchanged),
  only its painting is clamped, as in the source.
- `anchor` — the id of an in-page link target (some `a[href="#id"]`
  on the page points at it) at or before this node. The renderer puts
  it on the node's element, so a `#id` link lands on the rendered
  page and not the source. DA drops authored ids, so the link is
  pointed at the id EDS gives the heading holding the target (that
  heading, else the one before it), which the heading takes here too.
- `children` — present when the node contains structure of its own:
  a hero `<a>` wrapping its `<h2>` is a `cta` node with a `heading`
  child; a news `<h3>` wrapping its link is the reverse. Pure-text
  leaves have no `children`, unless their one run carries `marks`.
- `marks` (a text run inside `b`/`strong`, `i`/`em`, `sup`, `sub`:
  any of `strong em sup sub`), `br` (the node follows a `<br>`),
  `cell` (`{table, row, col, colspan?, rowspan?, header?, w?}` in a
  data table's `td`/`th`; `col` is the grid column, a span from a cell
  to the left or above counted; `colspan`/`rowspan` only when over 1;
  `w` its width in % of the table)
  and `side` (an image's place beside the text level with it: `left`,
  `right`, or `null` when text sits over, under or nowhere level).
  The renderer rebuilds the emphasis, line breaks and table from them,
  and `split` puts the image on its `side`.
- `backdrop`, `bleed`, `height`, `place`, `scrim` — on an image with
  text over it: `backdrop` is `bare` when the text sits straight on
  the image, or `panel` when a box between them paints a background;
  `bleed` is whether the image spans the viewport; `height` is its
  rendered px; `place` is where the text sits on it (`{x: start|center|end,
  y: top|middle|bottom, width}`, `width` the panel's 0–1 share of the
  image when boxed); `scrim` is whether the source darkens the image
  under the text. A band image with `bleed: false` renders inside the
  panel at `height` (min-width 900px), not full-bleed; the layouts a
  backdrop demands are `mapping-json.md` § `--check`.
- Section `align: "center"` — every heading, paragraph and list item
  of the slot is centred in the source; the renderer adds
  `align-center` (centred text, a narrow panel centred).
- Section `measure`, `row` — the px width the slot's content spans
  (text by its line boxes, a backdrop image excluded), and the most
  cards side by side in its first row (only when over 1).
- `sep` — the separator between this node's text and the previous
  text in the same parent, after whitespace normalization: `' '`
  (separated) or `''` (**tight join** — the source renders them
  inline with no separator, and the reskin must too or the byte gate
  fails). First child is always `''`.

### The consistency guarantee

The stream and the byte gate share ONE definition of "visible text":
Chrome's `innerText`. `visibleText` (the gate reference) *is*
`innerText`; stream `text` nodes are admitted **only** when their
text occurs in the parent's `innerText`, and their string is sliced
from it. Text that a naive visibility predicate would admit but
`innerText` omits — SVG `<title>`/`<desc>` a11y labels (a field site's
carousel "Arrow right"/"Arrow left", the video "Play" label),
duplicated nested link labels, UA-hidden text — never enters the
stream. Without this basis the stream emits **ghost nodes**: a
spec-compliant renderer ("emit stream order, never reconstruct from
visibleText") reproduces them and fails the byte gate through no
fault of its own — a field run hit exactly that on 5 of 8
slots.

`orderedVerified` (per slot) records that the stream **tiles**
`visibleText` exactly — every child's text found left-to-right with
only whitespace gaps, nothing left over. Under the consistency
guarantee this should hold for ordinary slots; the capturer warns on
any slot where it is `false`; do not trust that slot's `sep` flags
without inspecting it.

### When `orderedVerified` is false — the sanctioned fallback

Inspect the slot first: the divergence may be real missing structure
(a content element kind the stream doesn't capture — report it), or
dynamic text that changed between the two reads. When the inspection
shows stream text that is genuinely absent from the slot's
`visibleText`, the **sanctioned resolution** is:

1. drop the stream nodes (or node-text) not present in the slot's
   `visibleText` before rendering — matching against `visibleText`
   **for this filtering purpose** is the documented fallback, not
   the forbidden order-reconstruction move (the prohibition in
   SKILL.md Phase 4 is against *reconstructing order/separators*
   from `visibleText`; filtering ghosts against it is how the
   stream is brought back onto the gate's basis);
2. record the drop in the model's provenance — add a
   `streamFilter` note under `_provenance` (or the run report)
   naming the slot, the dropped text, and why — so the model stays
   auditable;
3. treat the slot's `sep` flags as unverified — verify the joins
   against `visibleText` after filtering.

Never resolve the other direction (adding text to the render that
isn't a stream node) and never edit `visibleText` itself.

### Why this exists (the smoke-test history)

The first field run of this skill (a university site × a SaaS donor) had only
the per-type arrays; reconstructing document order from `visibleText` as an
oracle took three debug rounds on one page, on duplicate identical strings
(greedy matching nests a block inside its own twin), CTA/container nesting in
both directions and zero-separator inline joins (the byte-gate failure at char
3918). The stream captures each structurally: duplicates are two nodes,
`children` records the nesting, `sep: ""` marks every tight join.

A renderer may still parse a single node's text apart (a composite
`li` row into kicker/date/title) — the SKILL.md Phase 4 fail-loudly
rule applies to that parse. Reordering or re-joining across nodes is
never the renderer's job anymore.

## Behaviour

`behaviour` (per slot, omitted when empty) records what the source does
with the slot's content beyond showing it, so the mapping can keep it
(`mapping-json.md` `behaviour`) or drop it with a why:

- `tray` — the slot or an ancestor is `position: fixed` or `sticky`
  with its centre in the viewport's lower half (an ISI tray):
  `{ position, height, toggle }`; `toggle` is whether it holds a
  button or an `[aria-expanded]` control.
- `tabs` — a `[role=tablist]` with more than one `[role=tab]`, each tab
  matched to its panel by `aria-controls` / `href`, else the
  `[role=tabpanel]` elements in order; or, with no tab markup, two or
  more in-page controls in one shown list (`a[href="#id"]`,
  `aria-controls`, `data-target`) whose targets are parallel panels, at
  most one shown (`source-normalize.mjs` `PLAIN_TABS`, which the gates'
  `measurePrep` runs too; a table of contents to shown sections is no
  tabs). Hidden panels are opened for the capture: `{ labels, visible, list,
  panels, columns }`. `labels` are the tab texts; `visible` whether
  the tablist shows at the capture width; `list` and each of `panels`
  a `[start, end)` range of `ordered` indexes (`list` null when the
  tablist adds no stream node); `columns` the panel count when the
  panels sit side by side, else 1.
- `accordion` — items that open and close: `<details>` with a
  `<summary>`, or an `[aria-controls]` control (not a tab, a popup or a
  nav control) whose panel is in the slot. A `[role=tablist]` whose
  every tab comes right before its own panel (header, panel, header,
  panel: a jQuery UI accordion) is an accordion, not tabs. One item
  counts when it is a `<details>`, such a tab or an `[aria-expanded]`
  control; otherwise two or more. Closed panels are
  opened for the capture and closed again after, so their text is in
  `ordered` while the screenshot and `visibleTextNormalized` keep the
  source's state: `{ items: [{ head, panel }] }`, each a `[start, end)`
  range of `ordered` indexes, the header's before its panel's.
- `carousel` — a track `N-D2` marked (`[data-sd-carousel]`) with two
  or more real slides: `{ slides }`, each slide a `[start, end)` range
  of `ordered` indexes, clones excluded. Synced tracks (an image track
  and a text track with as many slides) are one carousel: `synced`
  holds each other track's slide ranges, slide k beside slide k.
- `dialog` — a hidden in-page dialog a link or button in the slot opens
  (`aria-haspopup="dialog"`, `data-bs-toggle="modal"`, a `#id` link
  to a `dialog` / `[role=dialog]` / `.modal`, or a popup: an
  `[aria-expanded][aria-controls]` control whose hidden target holds its
  own close control — never an accordion item; `aria-controls` is read
  as written, an id with a space included). A panel opens with no
  transition (a 0.5s visibility fade keeps it hidden otherwise), and a
  popup's close control stays out of `parts`: `{ items: [{ trigger, id,
  title, parts }] }`, `trigger` the top-level `ordered` index holding
  the opener, `parts` the dialog's own stream. Its text stays out of
  `ordered` and `visibleTextNormalized`, as the source hides it.
- `scroll` — the first element (not the tray itself) that scrolls its
  text (`overflow-y: auto | scroll`, content taller than the box):
  `{ maxHeight }` in px.

## Rendered-case text (the casing subtlety)

All text is captured via `innerText`, which reflects
`text-transform` — an eyebrow authored as "Locations" but rendered
uppercase is captured as "LOCATIONS". This is deliberate: the gate
compares **rendered** text on both sides, so the reskin reproduces
casing via CSS `text-transform` where the source does, and byte
equality stays honest at the rendered-text level. Never edit the
string to change case. Policy: `reference/mapping-brief.md` § Casing
policy.

## Scope discovery

**The top failure mode.** In the validation experiment the obvious
root (`#content`) silently dropped ~30% of the page's content — 1558
of 2281 chars — because the hero and a banner carousel lived inside
`<header>`. Byte equality would then "pass" against an incomplete
reference: the gate is only as good as the scope.

Procedure, per page:

1. **Render and screenshot first.** The capture writes
   `source-full.png`; extract's capture
   (`stardust/current/assets/screenshots/<slug>.png`) works too.
   The screenshot is ground truth for "what content exists".
2. **Start from the candidate root** — `main`, `#content`, or the
   CMS's obvious wrapper.
3. **Read the coverage line** the capturer prints:
   `scope <n> / body <m> chars (ratio r) — h1 in scope: <bool>`.
   - `h1InScope: false` is an automatic scope failure — the hero
     lives outside the root (the experiment's exact case). Widen.
   - A low ratio is a smell, not a verdict: the gap should be fully
     explained by **declared chrome** (nav, footer, skip links). Eye
     the screenshot against the captured slots; anything visible
     that is neither in a slot nor declared chrome means the scope
     is wrong.
3b. **Check slot granularity** — the capturer prints it
   (`granularity: <n> slots — largest slot carries <p>% of scope
   text`). If the page yields **fewer slots than visible sections**,
   or one slot carries most of the scope text, the scope sits on a
   page-wide wrapper and every downstream artifact would be built on
   a single unmappable mega-slot. CMS parsys/wrapper divs are the
   usual culprits — an AEM page can pass ratio AND h1InScope while
   producing 2 slots for an entire homepage, because the content
   root's children are an sr-only heading and one `.par.parsys`
   wrapper two levels above the real sections. **Iterate: scope
   deeper so the real sections become the scope's children** —
   inspect the mega-slot's root, find the container whose children
   are the visible sections, and re-scope onto it (keeping any
   outside-the-wrapper units as extra `!` scopes). The field run
   needed three scope iterations to get from 2 slots to 11 real
   ones. **Stop at the source's bands**: a scope inside one band
   that yields 2+ slots (a wrapper band's heading, intro and card
   row) fails reskin-parity as extra sections on every page, and the
   capturer refuses it (exit 2, naming every band it splits). It reads
   the bands as the parity gate does, so pass it the same `--main`.
   The refusal ends `kept whole: --scope "<scope>"`: each split band
   kept whole in place of the scopes inside it, the rest as given.
   Re-run with that scope (a hands-off run does, without asking); a
   scope written before this check (an earlier run's) is refused the
   same way.
   The capturer downgrades two known false positives to `note:`
   lines. (a) **All-whole scopes** (every part ends in `!`, e.g. a
   chrome capture or a single-form page) are one slot per element
   by design, so it skips the granularity check and treats an h1
   outside the scope as expected. (b) A **mega-slot that is a
   repeating run** (`findRepeat` covers ≥60% of its stream) is a
   card grid, not a wrapper: a listing page whose grid carries most
   of the text is correctly scoped. A `WARNING:` means neither
   exception applies.
4. **Widen with multi-scope selectors**, comma-separated, captured
   in order: `'.stage.section!,.banner-slider.section!,#content'`.
   The `!` suffix keeps a scope **whole** as one slot (use it for
   hero blocks and other units whose children are fragments, not
   sections).

   **Each selector captures exactly ONE element** — resolution is
   `querySelector`, first match, NOT set-matching. The example above
   works because each selector is unique on its page; a class shared
   by N siblings captures only the first (one field site has three
   `section.section--highlights` — that class as a scope captured
   one and silently dropped two). To capture N sibling sections:
   scope their **common container** without `!` (its children become
   the slots — the normal move), or give each sibling a
   per-element-unique selector
   (`section.section--highlights:nth-of-type(2)`-style). The same
   first-match rule applies verbatim to `dom-equality.mjs
   --source-scope`.
5. **Declare the residue.** Whatever stays outside the scope
   (nav, footer) is a chrome delta (`D1`-style) recorded in the
   mapping brief — an explicit swap to donor chrome, never a silent
   omission.

**Zero-output failures carry the discovery evidence.** When the
scope matches nothing, the capturer prints the whole-body text
length and the candidate-root ladder (the largest-text-child chain
from `<body>`, each with text length and body-coverage ratio) — the
real content root is on that chain. Start step 2 from its deepest
high-coverage entry.

**A missing "obvious" root can be a degraded page, not a scope
problem.** The capture navigates live URLs through the shared
live-session hardening (real Chrome's own identity + the standard request
headers, `domcontentloaded`, challenge detection — one field site served a
non-hydrated document with no `<main>` to a bare headless context,
and Akamai-class bot managers 403 on missing standard headers
whatever the UA). A bot challenge fails loud with **exit 3** and is
never captured as the source; escalate with `--headed` (real Chrome with
the challenge-solve window), and a site that still blocks needs
crawl.mjs-class capture — never gate against whatever the block served.

The final scope string is recorded in `_provenance.scope` and must be
passed **identically** to `dom-equality.mjs --source-scope` at gate
time. A gate run with a different scope than the capture measures
nothing.

Shadow-DOM or iframe-hosted content is not reachable by these
selectors — that's a SKILL.md § Stop condition, not something to
paper over.

## Normalization ledger

Every DOM mutation applied to the source before capture is a
**declared, executable, shared** delta:

- **Declared** — each entry has an id (`N1`, `N2`, …), a what, and a
  why. The default entries are `N-D1` (cookie/consent chrome) and
  `N-D2` (de-carousel; it marks each track `data-sd-carousel` and
  each real slide `data-sd-slide` first, so the carousel is kept as a
  carousel: behaviour `carousel`) — see `scripts/source-normalize.mjs` for the
  exact selectors and rationale.
- **Executable** — the ledger is a JS string run via
  `page.evaluate()`, not prose. What the capture removed is exactly
  what the gate removes, because it is the same code.
- **Shared** — the page ledger module is passed via `--normalize` to
  `capture-content.mjs` AND to `dom-equality.mjs`. Same file, both
  ends. A ledger edited between capture and gate invalidates the
  capture — re-capture.

Page ledger format (`stardust/reskin/normalize/<slug>.mjs`):

```js
import { DEFAULT_NORMALIZE, DEFAULT_LEDGER } from '../../scripts/reskin/source-normalize.mjs';

export const LEDGER = [
  ...DEFAULT_LEDGER,
  { id: 'N1', what: 'remove #newsletter-popup', why: 'timed overlay, not page content' },
];

export const NORMALIZE = `${DEFAULT_NORMALIZE};(() => {
  // N1 — timed newsletter overlay
  document.querySelector('#newsletter-popup')?.remove();
})()`;
```

Rules:

- A normalization may only remove **chrome or duplication** — never
  content. De-carouselling keeps every slide's text and image; it
  removes clones and pager dots. If in doubt whether something is
  content, it is content.
- Every entry surfaces in the mapping brief's deltas section
  (`reference/mapping-brief.md` § Deltas) so a human can audit the
  full list of source-side mutations in one place.
- The default `N-D1` cookie selectors are deliberately narrow
  (paired `cookie`+`banner`/`consent` attributes, known CMP ids). A
  page whose *content* discusses cookies (a recipes site, a privacy
  page) must be eyeballed after normalization — if a content block
  vanished, override with a page ledger that replaces `N-D1` with
  the CMP's exact id instead of extending the default.

## Provenance

`_provenance` follows the plugin's artifact shape
(`../../stardust/reference/artifact-map.md`): who wrote it, when,
against which URL, plus the two reskin-specific fields — the verbatim
`scope` string and the resolved `normalize` source. The gate reports
cite both, so any capture↔gate mismatch is visible in the report
header.
