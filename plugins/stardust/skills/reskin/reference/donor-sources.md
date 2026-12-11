# Donor sources — capture recipes and donor artifacts

Reskin accepts three donor types. All three converge on the same
artifacts: a `stardust/canon-source/` capture (extract's
`--design-source` shape, `../../extract/SKILL.md` § Cross-site brand
sources; the Figma adapter writes the same files from REST node data)
plus two reskin-owned curations — `donor-tokens.json` and
`donor-modules.md` (§ below). Downstream phases never care which
donor type produced them.

## 1. Live URL (`--donor <url>`)

The proven path — delegate entirely to the existing skill:

```
$stardust extract <content-url> --all --design-source <donor-url>
```

This crawls the whole content site (`--all`: the migration inventory,
never capped — `../SKILL.md` § Phase 1), captures the donor to
`stardust/canon-source/` (pages, assets,
screenshots, `_brand-extraction.json`, `_crawl-log.json`, the descriptive
`design/` folder) and stamps `state.json.designSource`.
Everything in extract applies unchanged — bot-management fallback,
consent dismissal, vision verification. The donor keeps the default
5-page cap: widen it when the donor's module vocabulary looks thin —
more donor pages = more modules for the mapping brief to map onto (and
the ≥80% gate to clear).

### Two first-class token-sourcing paths

Which artifacts exist depends on how the donor was captured, and the
token curation follows from that — **both paths are first-class**,
not improvisations:

- **Full `--design-source` run** (above): `canon-source/design/`
  + `_brand-extraction.json` exist and `state.json.designSource` is
  stamped. Curate `donor-tokens.json` from them, **topped up** with
  bounded direct sampling (below) for the computed-style strings the
  descriptive artifacts don't carry.
- **Bounded donor capture** (a single donor page crawled directly —
  `crawl.mjs --max 1`-class, or any capture that skipped the full
  extract synthesis): this produces **only** `pages/*.json` (+ the
  `pages/*.html` rendered-DOM sidecar) + a screenshot + `_crawl-log.json`. There is **no
  `canon-source/design/`, no `_brand-extraction.json`, and no
  `state.json.designSource` stamp** — the "curate from the donor's
  tokens" instruction has nothing to read. On this path, `donor-tokens.json`
  is authored **entirely from raw computed-style sampling** of the
  donor page (§ Bounded direct sampling) — the parallel of replica's
  bounded entry. Record in `curatedFrom` that the source is direct
  sampling of the single donor page. Two knock-ons to declare:
  `donor-modules.md` is evidenced by that one page's screenshot
  only, and Phase 6 donor pinning has no `designSource` stamp to
  read — note the donor origin in the ledger/handoff instead.

Use the full run when the donor's module vocabulary must be wide
(multi-page mapping targets); the bounded path fits a
single-reference-page donor or a constrained environment. Either
way the probe works the same — tokens are exact computed-style
strings regardless of which path produced them.

### Bounded direct sampling (the token-evidence recipe)

`donor-tokens.json` values are **computed-style strings**, and the
extract crawl's artifacts are descriptive, not exhaustive — curating
the token sheet almost always needs raw `getComputedStyle` values
from the pinned reference page(s) that no shipped artifact contains.
On the bounded-donor path (§ Two first-class token-sourcing paths)
this recipe is not a top-up but the **whole** token source.
Don't re-crawl for this and don't eyeball values: sample the N key
donor pages (the pinned reference page per module family — usually
1–3 pages) with a throwaway playwright script, project-local like the
gate scripts. Per page, after the usual load + lazy-scroll + settle:

- **body** — `backgroundColor, color, fontFamily, fontSize,
  lineHeight, fontWeight` → palette pageBg/bodyFg + type.body +
  the family token string;
- **first h1 and h2** — `fontSize, lineHeight, fontWeight,
  letterSpacing, color, textTransform` → type.display / type.h2;
- **candidate buttons** — every `a, button` in the first viewport
  with a real footprint (width > 40, height > 24) and a non-transparent
  `backgroundColor`; record tag, classes, trimmed text, and
  `backgroundColor, color, borderRadius, padding, fontSize,
  fontWeight, border, boxShadow` → buttons.primary/secondary (mind
  the composite-button trap, § donor-tokens.json below);
- **containers** — elements whose `maxWidth` computes to
  700–1500px; tally the values and take the modal one →
  layout.containerMaxWidth;
- **bands / sections** — the first ~10 `section`-level elements'
  `paddingTop, paddingBottom, backgroundColor` → sectionPaddingY +
  band palette;
- **accent links** — `a` whose color differs from body color →
  palette.accent;
- **a full-page screenshot** per sampled page — module-vocabulary
  evidence and the eyeball surface (mind the inner-scroll trap,
  § Screenshot trap below).

Record each sampled page in `donor-tokens.json`'s `curatedFrom` — the
values' provenance is the sampled page, exactly like crawl-derived
values.

### Screenshot trap: inner-scroll / fake-viewport donors

Some donors scroll an **inner container**, not the body (app shells,
a whole "desktop OS" chrome). `fullPage: true` sizes the shot from
`body.scrollHeight`, so it silently collapses to one viewport and the
module-evidence screenshots cover only the fold, which poisons
`donor-modules.md`: modules below it never enter the vocabulary. Check
before trusting a donor shot: if `document.body.scrollHeight` ≈ the
viewport height while the page obviously continues, find the inner
scroll container (`overflow-y: auto|scroll` with `scrollHeight >
clientHeight`) and either scroll *it* while capturing stitched
viewport slices, or expand its height to `scrollHeight` before a single
shot.

## 2. Local static prototypes (`--donor-dir <path>`)

Static HTML prototypes (claude-design, Mobirise, Relume, Lovable, v0,
Figma-derived hand-coded pages) are a live site that isn't being
served yet. Serve them and run the exact same path:

```bash
# 1. Serve the directory (any static server; python3 ships everywhere)
python3 -m http.server 8793 --directory <path> &

# 2. Verify it renders (a browser-visible check, not just a 200)
#    open http://localhost:8793/  — or curl -sI http://localhost:8793/

# 3. Same capture path as a live donor
$stardust extract <content-url> --all --design-source http://localhost:8793/
```

Recipe notes:

- **No index.html** → extract's discovery has nothing to BFS from.
  List the prototype files explicitly:
  `--design-source http://localhost:8793/ --pages <file,file,...>`
  (slugs per `../../extract/reference/ia-extraction.md`), or add a
  throwaway `index.html` linking every prototype so BFS finds them.
- **Relative assets** must resolve — serve from the prototypes' own
  root so `./assets/…` paths work (the same rule as
  `../../diff/SKILL.md` § Run it applies to serving prototypes).
- **Provenance**: record in `canon-source/_crawl-log.json` (a
  `notes` field is enough) that the donor origin is a localhost
  serve of `<path>` — a future re-capture needs the directory, not
  the dead localhost URL. The `state.json.designSource.url` will be
  the localhost origin; add the directory path alongside it.
- **Port hygiene**: kill the server when the capture ends; a stale
  server on the port silently serves an old donor to a re-run.

## 3. Figma (`--donor-figma <url>`)

`scripts/figma-donor.mjs` reads a Figma file headlessly over the REST
API: no browser, no crawl, no MCP server. The token is `FIGMA_TOKEN`
(a personal access token), from the environment only. Recipe:

1. `$stardust extract <content-url> --all` — the whole content site,
   uncapped, as for the other donors (it creates `state.json`).
2. `figma-donor.mjs capture <figma-url>` — one file version (every
   call pinned with `version=`), raw responses cached under
   `.work/reskin/figma/` (swapped in whole: a failed `--refresh` keeps the
   last complete capture), then `canon-source/foundation/*.json`
   (normalized values, each citing its node), `role-candidates.json`
   (ranked sources for the 13 probe paths and the 7 recommended ones), `module-candidates.json`
   (frames with their page, sections by y, component sets, remote
   components), `spec-tables.json`, frame screenshots and
   `_crawl-log.json`. It takes the whole file: every visible top-level
   frame, section, component and component set of every page, in
   document order, page designs and component kits alike. The URL's
   node-id is the page the designer had open; it is recorded as
   `linked`, never used to drop frames. Large files warn on stderr and
   never stop; a frame Figma cannot render is recorded as not
   renderable. `--list` prints every page's top-level nodes;
   `--frames <id,…>` narrows; `--max-frames <n>` caps and lists the cut.
   **Scope a large file before capturing it.** When `--list` shows
   many pages, pass `--frames` with the frames that carry the design
   system or a page design (variables, text and colour styles,
   component sets, full-width page frames), judged by content, not page
   name. When the file holds several brands or font families, keep the
   one the page designs use. Record the cut in the handoff. Run the
   whole ingest (`capture`, rules, `curate`, `stamp`) in one subagent
   that returns only the artifact paths, the frame list and warnings;
   the main context never reads the raw capture.
   Changing the selection of an existing capture needs `--refresh`, a
   second full nodes fetch. Read the source page's module markers
   (`data-component` names) when mapping its sections onto the captured
   frames. A frame or section holding only childless instances
   (components from a remote library the REST payload did not expand)
   is marked
   `hollow: true` and warned: nothing inside it is measured, and
   `curate` lists every included module on one in
   `donor-tokens.json#coverage.hollow` and flags its row; read its
   anatomy from the screenshot, or capture the library file itself.
3. Author `reskin/curation-rules.json`, the only non-mechanical
   input, from `role-candidates.json`, `module-candidates.json` and the
   frame screenshots: reference pins (one frame, variable mode and breakpoint per
   module family; § Pin one reference page), roles (each of the 13 probe paths
   mapped, or marked absent with a why), normalizations,
   curations with their proving rule, suspects, section-level modules, not
   atoms (an included module's `id` matches `^M\d+$`: a kit whose codes are not
   M-numbers is renumbered, its own code kept in the `name`) and the DESIGN
   prose.
4. `figma-donor.mjs curate` — deterministic: `donor-tokens.json`,
   `donor-modules.md`, `canon-source/design/` (tokens, generated front
   matter, the DESIGN prose) and `_brand-extraction.json`. Re-run after any rules change.
5. `figma-donor.mjs stamp` — `state.json.designSource`, nothing else.
6. After Phase 4, `figma-gate.mjs` checks the page against this capture
   (`reference/gates.md` § (d)); it reads `.work/reskin/figma/`, so
   keep it, and the rules' `weightMap` and `familyEquivalence` apply to
   the Figma side of its type ramp.

Seven recommended role paths are optional:
`cards.primary.background|borderRadius|padding|titleColor`,
`buttons.primary.height`, `layout.mobile.sectionPaddingY|gutter`. They
feed card and button sizing and the mobile section padding and gutter
of the rendered page and EDS blocks. Source them from a component
record (`cards.primary` from a card component; `titleColor` reads its
label color, `height` its painted box), a spacing record at the mobile
frame, or a curation with its proving rule. `curate` prints a `note:`
for each one neither mapped nor marked absent and lists them in
`coverage.recommended`; the exit code is unchanged.

Optional palette and type roles: `palette.overlay` (an image scrim,
for `layout: overlay`), `palette.tableHeaderBg|tableStripeBg` (data
table header and even-row fills), `palette.linkFg|linkHoverFg|focusRing`
(inline link rest and hover colors, and the keyboard focus ring),
`type.small` (references and footnotes the capture flags `small`),
`type.table` (data table cell text), `layout.tableCellPadding` and
`type.mobile.display|h2|h3|h4`
(heading sizes under 640px). When the kit names a heading text style
(`H2`, `Heading 3`, `Mobile/H2`), `curate` fails unless
`type.h2`–`h4` and `type.mobile.h2`–`h4` map that style's record, are
curated, or are marked absent with a why. A kit with a table component
set or library component fails the same way until
`palette.tableHeaderBg` and `palette.tableStripeBg` are settled: the
foundation stripes delivered tables only from that token.

| Figma source | Maps to | Canon-source artifact |
|---|---|---|
| Fills and strokes (keyed by style name, else by value; `variables/local` is cached when the plan allows but not used yet) | palette roles | `foundation/colors.json` → `_brand-extraction.json#palette`, `design/tokens` colours |
| Text styles on TEXT nodes | type ramp (families, sizes, weights, line-heights) | `foundation/typography.json` → `_brand-extraction.json#type`, `design/tokens` typography |
| Effects, corner radii | motifs (shadows, radii) | `foundation/{effects,radii}.json` → `_brand-extraction.json#motifs` |
| Frame renders (per top-level frame) | vision references | `canon-source/assets/screenshots/<frame-slug>.png` + `index.json` — the module evidence and the side-by-side eyeball surface |
| Frames, sections, components / sets | section-level module candidates | `module-candidates.json` → rows in `donor-modules.md` |

Provenance class: **`figma-rest`** — `_crawl-log.json#discovery`
records `fetchTechnique: "figma-rest"` in place of a crawl, with the
file version, the linked node, the frames selected and cut and any
render errors; `notBrowserRendered`
says per artifact that it was authored from REST node data. Every token
cites its node in `donor-tokens.json#nodeRefs` (`via: "rest"`). Figma has
no computed styles, so `donor-tokens.json` values are authored from node
data, not sampled; the probe still works because the tokens are exact
strings. Flags, schemas and exit codes: `figma-donor.mjs --help`.
`type.family` is the bare Figma family name; map it with a
`familyEquivalence` normalization to the exact stack the renderer will
emit (the probe compares the whole string). A design that must not reach
git: pass `--confidential` to `capture` (sticky: `curate` and `stamp`
inherit it; every output and cache path must be git-ignored and
untracked, else nothing is written; the stamp redacts the URL). Color
names come from styles or `design.colorNames` in the
rules; a Figma MCP server, where available, can help name them.

## Pin one reference page (hard rule)

Real donors run **multiple design systems concurrently** — a
redesigned homepage next to older product pages (the validation
donor: radius 4px / 1266px / weight-300 display on the homepage;
pill radius / 1080px on `/payments`). Aggregating tokens across them
produces a chimera no live page ever shipped, and the design-adoption
probe then asserts against nothing.

When donor pages disagree on a token: pick **ONE donor reference page
per module family**, take every token from it, and demote the other
pages to corroboration (shadows/radii sampling is fine; primary
tokens are not). Record the pick in `donor-tokens.json` —
`curatedFrom` + a `note` naming the reference page and what the
demoted pages contributed. Locale differences on the donor
(geo-served language) are irrelevant to token capture; note and move
on.

## donor-tokens.json — the probe-able token sheet

`stardust/reskin/donor-tokens.json`, curated by the agent in Phase 1
(or by `figma-donor.mjs curate` from the rules for a Figma donor)
from `canon-source/design/tokens/` + `_brand-extraction.json` + raw
computed styles — or, on the bounded-donor path, from raw
computed-style sampling alone (§ Two first-class token-sourcing
paths). Every value is a **computed-style string** the
Phase 5 probe can assert verbatim (`rgb(…)`, `px` values, the exact
font-family string). The shape (paths are what
`scripts/donor-probe.mjs`'s default spec reads; extend freely — extra
keys feed `--spec` assertions):

```json
{
  "donor": "<origin or dir>",
  "curatedFrom": "<evidence trail>",
  "note": "<the pinned reference page + what other pages contributed>",
  "palette": {
    "pageBg": "rgb(255, 255, 255)", "headingFg": "rgb(…)", "bodyFg": "rgb(…)",
    "mutedFg": "rgb(…)", "accent": "rgb(…)", "accentHover": "rgb(…)",
    "darkBandBg": "rgb(…)", "darkBandFg": "rgb(…)", "lightBandBg": "rgb(…)"
  },
  "type": {
    "family": "<exact computed font-family string>",
    "familyNote": "<licensing: adopted as token string with local fallback>",
    "display": { "fontSize": "56px", "lineHeight": "1.1", "fontWeight": "300", "letterSpacing": "-0.02em" },
    "h2": { }, "h3": { }, "h4": { },
    "body": { "fontSize": "18px", "lineHeight": "28px", "fontWeight": "300" },
    "eyebrow": { "fontSize": "15px", "fontWeight": "425", "color": "rgb(…)", "style": "<casing idiom note>" }
  },
  "layout": { "containerMaxWidth": "1266px", "containerPadding": "0 32px", "sectionPaddingY": "96px", "navHeight": "76px", "grid": "<prose note>",
              "mobile": { "sectionPaddingY": "48px", "gutter": "16px" } },
  "buttons": {
    "primary":   { "background": "rgb(…)", "color": "rgb(…)", "borderRadius": "4px", "padding": "15.5px 24px 16.5px", "fontSize": "16px", "fontWeight": "400", "height": "48px" },
    "secondary": { }
  },
  "cards": { "primary": { "background": "rgb(…)", "borderRadius": "8px", "padding": "24px", "titleColor": "rgb(…)" } },
  "radii": { "card": "6px", "media": "8px", "button": "4px" },
  "shadows": { "cardResting": "…", "cardFloating": "…" },
  "motifs": [ "<prose: the donor's signature gestures — gradient heroes, arrow-suffixed links, band rhythm>" ]
}
```

`motifs` and other prose fields are for the renderer and the eyeball
judgment, not the probe — the probe only reads paths its spec names.

**The composite-button trap.** Donor primary buttons are often TWO
elements: an outer `<a>` carrying border/shadow/radius with
`padding: 0px`, and an inner `<span>` carrying the padding,
background, and label (the smoke's donor). Sampling "the button"
naively yields `padding: 0px` and a token sheet the probe asserts
against nothing real. Convention: **flatten the composite into one
probe-able spec** — take each property from the layer that actually
paints it (padding/bg from the inner span, border/shadow/radius from
the outer `<a>`), record the flattening in the button's spec as a
note, and have the renderer emit a single `.btn` element carrying
the flattened values. The probe asserts the flattened spec on
`.btn`; it never needs to know the donor used two elements.

## donor-modules.md — the enumerated module vocabulary

`stardust/reskin/donor-modules.md` — the closed set the mapping brief
maps onto. One row per module:

```markdown
| # | Module | EDS block | Disposition | Where seen | Description |
|---|--------|-----------|-------------|-----------|-------------|
| M1 | Gradient hero | hero (gradient) | variant | home top (screenshot slice ref) | anatomy: display headline + lede + primary/secondary CTA + media object right… |
| M2 | Back to top | default content | feature: back-to-top button, scripts/ | kit page (screenshot ref) | anatomy: … |
```

Rules:

- **EDS block, not the donor's name**: the module name is the donor's
  word; the block it becomes is decided by
  [`deploy` Step 2](../../deploy/SKILL.md#2-decide-names--reuse--lock-before-writing-any-code)
  (D1: default content when there is no repeating unit or bespoke
  interactive structure; D11: a Block Collection pattern keeps that
  block's name). A Figma donor applies it mechanically
  (`scripts/figma/eds-map.mjs`, whose header lists the spellings it
  maps: Q&A → `accordion`, Button → default content, Input / Dropdown /
  Toggle → `form`, whose cell links a JSON sheet with one row per field
  and holds no fields inline, no EDS match keeps the donor name); a
  module's `eds` in `curation-rules.json` overrides. Other modules
  sharing an EDS block are its variants, never a second block.
- **Disposition — the whole vocabulary is handed to deploy**: every
  included module, used by a page or not, is one of `block`, `variant`
  (an authored block option — preferred over a new block: chips on a
  links block), `chrome`, `section-style (<name>)`, `style`,
  `convention`, `feature` or `default-content`, with a why after a
  colon (required for every blockless kind). Blocks are derived from
  the EDS block; a Figma donor names a blockless kind in `eds.as`
  (`eds.name` for a section-style's Style value) and the reason in
  `edsWhy`. Deploy builds every row (`vocabulary.md`) before pages
  scale; `scripts/vocabulary-check.mjs` checks the project against it
  (a style or feature needs code tagged `stardust-module: <id>`). A table
  without the column is read from its EDS block column.

- **Evidence-bound**: every module cites the donor screenshot
  (`canon-source/assets/screenshots/…`) it was observed in. No module
  enters the vocabulary from memory of what the donor "probably has".
- **Anatomy, not vibes**: the description names the slots the module
  carries (eyebrow / heading level / body / CTA kind / media) —
  that's what the mapping brief matches slot anatomy against.
- **Closed set**: Phase 3 maps onto these ids only; anything else is
  an explicit new-module entry (`reference/mapping-brief.md`
  § Status semantics).
- **Ids**: `M1`, `M2`, …; a composition variant of a module takes a
  letter suffix (`M1b` is a variant of `M1`). `figma-donor.mjs curate`
  accepts exactly `M<n>` or `M<n><letter>`.
- End with a **notes-for-reskin** line capturing the donor's idiom
  (casing conventions, link suffix glyphs, band rhythm) — the
  renderer's cheat sheet.
