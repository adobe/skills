# Phase 4 — Seeding the current-state design context

Consumed by SKILL.md § Phase 4 (which holds the command sequence).

`stardust/current/design/` is **descriptive, not authored** — there is
no interview to run because the user is not defining intent here, the
agent is describing the existing site. The scripts write the
mechanical layers; the agent writes only prose.

## What each step leaves

- `design-seed.mjs current` (defaults `--from stardust/current
  --state stardust/state.json --migration stardust/migration.json
  --out stardust/current/design`) writes `tokens/tokens.json` from
  `_brand-extraction.json` (palette with roles, font stacks,
  typography per level, spacing, radii, shadows, the observed button /
  card / input styles as the `components` token group),
  `context.json` (the page types of `state.json`) and, after `--prep`,
  one `components/<id>.json` per `stardust/migration.json` module
  (its slots as author fields). It overwrites what it generates and
  lists every value it left out; never hand-edit those files — fix the
  capture and reseed.
- `design-tokens.mjs front-matter … --name "<site>"` creates
  `DESIGN.md` with the Stitch front matter generated from the tokens.
  Rounded values that are not px/rem/em (`%` radii) are left out and
  listed — Stitch 0.4.0 rejects them; describe them in § Shapes, never
  add them to the front matter.

## The prose the agent writes

Impeccable's skill directory is what
`node <plugin>/skills/stardust/scripts/impeccable-version-check.mjs --where`
prints; read each spec by section, not whole.

- **DESIGN.md** — below the generated front matter: stardust's
  `<!-- stardust:provenance … -->` block (per
  `../../stardust/reference/artifact-map.md` § Provenance; never in the
  front matter), then the body sections of impeccable's `document.md`
  (Overview, Colors, Typography, Layout, Elevation & Depth, Shapes,
  Components, Do's and Don'ts). The captured motifs and voice go in
  § Overview and § Do's and Don'ts; the system-component roles in
  § Components. Do not restate token values the front matter holds.
- **PRODUCT.md** — follow impeccable's `init.md` § Write PRODUCT.md.
  File order: the provenance block first, then `# Product`, then the
  `<!-- impeccable:product-schema 1 -->` comment verbatim, then
  `Platform` (`web`), `Users`, `Product Purpose`, `Positioning`,
  `Capabilities and Constraints`, `Brand Commitments`, `Evidence on
  Hand`, `Product Principles`, `Accessibility & Inclusion`; omit a
  section rather than pad it. Under `Brand Commitments` record the
  register guess from the brand surface (sites that read as
  marketing/landing → `brand`; tools/dashboards → `product`; ambiguous
  → `brand` with a note), the observed brand personality and the
  observed anti-references. `Evidence on Hand` lists what was captured
  under `stardust/current/` with paths. Populate `Users`, `Product
  Purpose`, `Positioning` and `Product Principles` from the captured
  copy and the brand surface. Where the agent must infer, mark the
  section with `_provenance: inferred` and a one-line basis sentence.

Nothing else goes in `stardust/current/design/` — the validator fails
on unknown files and on `_provenance` in tokens or contracts. The
content-cap sizing model lives in `stardust/replica/sizing.json`.
