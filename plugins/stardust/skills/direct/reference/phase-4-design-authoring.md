# direct Phase 4 — author the target design context

Consumed by the stardust `direct` skill `SKILL.md` § Phase 4: the system-vs-deployment boundary, the tokens and their CSS names, the DESIGN.md prose, the checks, the direction-file fields, the IA-priority audit, and variant folders. `<design>` is `design/` (single candidate) or `stardust/candidates/<id>/design/` (N > 1).

`direct` authors the design **system**, never page-level deployments: page composition lives in `stardust/prototypes/<slug>-shape.md`, written by `prototype` Phase 1 (`skills/prototype/reference/page-shape-brief.md`). The boundary is **abstract role vs literal deployment**:

| In `<design>` (site system) | In `<slug>-shape.md` (page deployment) |
|---|---|
| Token vocabulary (colors, typography, spacing, radii) | Per-page section list and order |
| Voice rules ("Mixed-Case-Headlines"), anti-refs | Literal copy per section (sourced from current/pages/<slug>.json) |
| Anti-toolbox audit, divergence trace (`stardust/direction.json`) | Page-specific layout decisions ("hero is 5/3 split on home") |
| Abstract component vocabulary: `button-primary`, `button-secondary`, `card`, `input`, `badge`, `link` (default treatment, density, sizing — NO page-specific dimensions or content) | Section-level component dimensions (`the211Panel` at 320×260 with dock points per viewport) |
| Named system-component **roles** (a `header` exists, a `footer` exists, a `cta-band` pattern exists) | System-component **deployment** (literal tile labels in fixed order, link targets, copy variants) |
| Default visual treatment for each abstract component | Per-page composition (statRow with literal "100 YEARS · 18,400 PEOPLE HOUSED · …") |
| Voice samples (do/don't, tone exemplars) | Per-page interaction model and key states |

Concrete examples of items that **must not** appear in `<design>`:

- Literal tile labels for any system-component pattern.
- Section-level pixel dimensions, dock points, breakpoint-specific
  widths.
- Stat numbers, addresses, quotes, named-person references.
- "On home, the hero is X" — that's a home-page deployment.
- Per-page copy variants ("on the donate page the CTA reads Y").

If a redesign demands a section-level dimension or a literal label
that feels site-wide ("every page has a 211 panel docked at the
bottom-right"), encode it as an **abstract role** in DESIGN.md
§ Components (e.g. `persistent-help`: purpose and position class, no
literal copy or dimensions) and let each page's shape brief specify
the deployment.

## 1. Tokens — `<design>/tokens/tokens.json`

The tokens (DTCG 2025.10) are the origin of every value: the DESIGN.md
front matter, `styles/tokens.css`, every prototype's `:root` and
impeccable's sidecar are generated from them. Under Mode A copy
`stardust/current/design/tokens/tokens.json` and change only what the
direction moves; rebrand writes them fresh. No `_provenance` in
tokens.

**The fixed `:root` names are CSS names.** Every name of
`skills/stardust/reference/token-contract.md` is a token (its table gives
the path, or the `$extensions["com.stardust"].cssName` where the name
cannot derive), aliasing the brand-native token where one exists.

A token is `{ "$type", "$value" }` or an alias `{ "$value": "{color.ink}" }`;
groups may set `$type` for their children; `$description` and
`$extensions["com.stardust"]` (`role`, `cssName`, `raw`) are optional:

```json
{
  "color": { "$type": "color",
    "ink": { "$value": { "colorSpace": "srgb", "components": [0.1, 0.1, 0.12], "hex": "#1a1a1f" }, "$extensions": { "com.stardust": { "role": "text-primary" } } },
    "fg": { "$value": "{color.ink}" } },
  "heading": { "xl": { "$type": "dimension", "$value": { "value": 48, "unit": "px" } },
    "font-family": { "$type": "fontFamily", "$value": "Georgia, serif", "$extensions": { "com.stardust": { "raw": true } } } },
  "radius": { "primary": { "$type": "dimension", "$value": { "value": 4, "unit": "px" }, "$extensions": { "com.stardust": { "cssName": "--radius" } } } },
  "components": { "button-primary": { "backgroundColor": { "$value": "{color.fg}" } } }
}
```

A value DTCG cannot type (`clamp()`, `%`, a font stack, `oklch()`) is a
string with `"raw": true`. Author the file directly; no generator.

Token sources:

- **Colours** — `color.<role-name>` from the picked palette
  (`palette-picker.md`) or the inherited one with role-renaming. Role
  names are brand-native (toolkit § 4; no `Primary` / `Secondary` /
  `Alarm` as sole names); the display name is `$description`, the
  role `$extensions["com.stardust"].role`.
- **Typography** — `font.*` families and `typography.<role>`
  composites from the chosen font deck, `fontSize` aliasing the
  `heading.*` / `font-size.*` tokens. Scale by the resolved
  expressive axis (drenched → ratio ≥ 1.333; committed → 1.25;
  restrained → 1.125–1.2); heading vs body assignments inherit from
  the deck.
- **Radii** — `radius.*` from the captured `borderRadius.primary`
  mode, unless the direction moves distinctiveness toward `singular`
  (then re-derive from the font deck's tonal cousins). `%` radii
  stay out of the front matter (Stitch rejects them; the generator
  lists them).
- **Spacing** — 4pt base scale; section padding from the density tier
  stamped in Phase 1 (`skills/stardust/reference/intent-dimensions.md`
  § 4), desktop / tablet / mobile:
  - `airy` → 96 / 72 / 48px
  - `balanced` → 64 / 48 / 32px ← brand-register default
  - `packed` → 48 / 36 / 24px ← product-register default

  Do **not** re-ask density here; pick the value deterministically
  from the stamp.

  **Hard floor enforcement.** When the captured page inventory shows
  >5 sections OR >2 audience tracks (per
  `skills/stardust/reference/intent-dimensions.md` § 4 → "Hard floor for
  brand-register multi-audience sites"), the desktop section padding
  is bounded at ≤ 64px and ≥ 40px on every variant including the
  highest-divergence one. If Phase 1 stamped `airy` despite the
  trigger conditions firing, surface the conflict before writing
  tokens — *"density tier `airy` was selected but the captured
  inventory triggers the multi-audience hard floor; pick (a) override
  floor (`density: airy (user-pinned)` in direction.md) or (b) accept
  the floor (section padding capped at 64px)."* Default to (b) when
  the user does not respond.
- **Container** — `max.width` per `token-contract.md` § Sizing
  `--max-width`.
- **Shadows, breakpoints** — `shadow.<name>` (`shadow`),
  `breakpoint.<name>` (`dimension`).
- **Motion** — when a register is selected (§ 4), its token defaults
  as `motion.*` tokens (`cubicBezier`, `duration`, `number`), each
  with `cssName` set to its fixed motion name (`--ease-out-cubic`,
  `--enter-duration`, `--parallax-translate` …).
- **Components** — 4–6 canonical style entries
  (`components.button-primary`, `button-secondary`, `card`, `input`,
  `badge`, `link`), sub-tokens `backgroundColor`, `textColor`,
  `typography`, `rounded`, `padding`, `size`, `height`, `width`,
  aliasing colour and radius tokens. Default treatment from the
  captured `componentStyle`, adjusted for the direction's movements;
  no per-page dimensions or literal copy.

Values respect impeccable's hard rules (OKLCH for new colours, no
pure black/white, ≥ 1.25 type ratio for brand register) unless
`direction.json#divergence` logs an inversion.

## 2. Front matter, prose, PRODUCT.md, context

- **Front matter** — `node stardust/scripts/stardust/design-tokens.mjs front-matter --tokens <design>/tokens --design <design>/DESIGN.md --name "<site>"`
  generates `colors`, `typography`, `rounded`, `spacing` and
  `components`; `name` and `description` stay the file's own. Never
  edit those keys by hand: change a token and re-run.
- **DESIGN.md prose** — below the front matter: the
  `<!-- stardust:provenance … -->` comment (never above the front
  matter), then impeccable's `reference/document.md` sections:
  Overview (creative north star, key characteristics, the voice and
  tone), Colors (each role and its named rules), Typography, Layout,
  Elevation & Depth, Shapes, Components (the abstract roles of
  named cross-page patterns such as `header`, `footer`, `cta-band`,
  `persistent-help`: purpose, position class, site-wide constraint),
  Do's and Don'ts (the voice samples from `_brand-extraction.json`
  plus the resolved tone; toolkit § 7 Optional House Standards land
  here).
- **`<design>/PRODUCT.md`** — Phase 3's sections
  (`phase-3-product-md.md`).
- **`<design>/context.json`** — `{ "schemaVersion": 1, "pageTypes": […] }`,
  the page types copied from `stardust/current/design/context.json`.

## 3. Checks

1. `node stardust/scripts/stardust/design-validate.mjs <design>`
   exits 0 (warnings never fail). Exit 2 is setup: install the pinned
   linter from the project root
   (`npm i -D --save-exact @google/design.md@0.4.0 --legacy-peer-deps`)
   and re-run; never skip the check.
2. `node stardust/scripts/stardust/design-tokens.mjs sidecar --tokens <design>/tokens`
   writes impeccable's `.impeccable/design.json` (its live panel
   only; with N > 1, from variant A).
3. Root target only: the root links exist (`ln -sfn design/DESIGN.md DESIGN.md && ln -sfn design/PRODUCT.md PRODUCT.md`) and
   `.hlxignore` lists `design/`, `DESIGN.md`, `PRODUCT.md` (create it
   when absent) — `skills/stardust/reference/artifact-map.md` § Project root.

## 4. Direction decisions — `stardust/direction.json`

- `motion.register` and `motion.registerRationale` — the **register
  selection** (when cinematic motion may be applied at prototype time):

  ```json
  "motion": {
    "register": "arrival | kinetic-display | live-systems | editorial | kinetic-grid",
    "registerRationale": "<one-line citation back to the resolved PRODUCT.md Brand Personality trait that selected this register>"
  }
  ```

  Picked per the **register selection heuristic** in
  `skills/prototype/reference/motion-registers.md` § Selection
  heuristic, reading the Brand Personality resolved in Phase 3:

  | Personality traits (any match)                                            | Register          |
  |---------------------------------------------------------------------------|-------------------|
  | `civic-formal` + (`institutional` OR `place-led`)                         | `arrival`         |
  | `signage-led` OR `wayfinding-first` OR `display-typography-signature`     | `kinetic-display` |
  | `operationally-transparent` OR `data-led` OR `dashboard-register`         | `live-systems`    |
  | `editorial` OR `slow-paced` OR `publication-register`                     | `editorial`       |
  | `product` OR `SaaS` OR `transactional` OR `modular-catalogue`             | `kinetic-grid`    |
  | (ambiguous / no clear match)                                              | `arrival`         |

  Token defaults per register are sourced from
  `skills/prototype/reference/motion-registers.md` § The five
  registers; `direct` copies them verbatim into the `motion.*`
  tokens (§ 1) unless the user has provided overrides during intent
  reasoning. The `registerRationale` field records the one-line
  justification so reviewers can audit the choice. **`direct`
  does not apply the motion** — that happens at prototype time
  under `--cinematic`. `direct` only **selects** the register.
  Pages whose redesign does not need motion can leave
  `register` absent; cinematic prototype will then either ask or
  pick from the heuristic at render time.

  **Per-variant placement (when N > 1 variants).** The register goes
  into the variant's `stardust/candidates/<id>/direction.json` (its
  tokens into `stardust/candidates/<id>/design/tokens/`), not the
  site-level files — variants without a `register` render static.
  See `multi-variant.md` § Per-variant motion placement.

  When the user's intent phrase contains explicit motion direction
  ("make it cinematic", "feel alive", "move like signage"),
  `direct` picks the register and notes the source in
  `registerRationale` as `"user-phrase: <verbatim>"`.
- `divergence` — full audit trail per the v2 storage shape
  in `divergence-toolkit.md`. Includes the brand-faithful inversion
  log (per `direction-format.md` § Divergence inputs)
  capturing pure-color or hex-format retentions.
- `iaPriorities[]` — the IA-priority audit below.
- `capOverrides[]` — surface forks only (`add-variant.md`).

## IA-priority preservation audit (Mode A)

After tokens are drafted but before the front matter is generated,
run the IA-priority preservation audit per
`skills/stardust/reference/intent-dimensions.md` § 8. For each captured signal that
fires a trigger condition (commercial conversion, search-led IA,
donation funnel, crisis affordance, audience routing), record an
`iaPriorities[]` entry in `stardust/direction.json`:

```json
[
  {
    "signal": "crisis-affordance",
    "evidence": "pages/home.json#landmarks[hero] contains heading 'Looking for immediate shelter?' + phone 801-990-9999",
    "preserveAs": "first-viewport",
    "scope": "site-wide",
    "mutability": "movable"
  }
]
```

Each entry is a constraint that downstream `prototype` and `migrate`
must honor — a variant whose home shape brief omits the crisis
affordance from the first viewport fails the audit and is rejected.
The audit is the structural enforcement of § 8; without it, IA-
priority preservation is a guideline rather than a contract.

The `mutability` field reflects the `ia-fidelity` stamp from Phase 1
(per `skills/stardust/reference/intent-dimensions.md` § 9): `locked` under verbatim
(variants may not move the priority at all — A1/A2/A3 are surface
forks), `movable` under reimagined (variants may demote / promote /
re-shape the priority's deployment, but the § 8 floor still fires).
The field is stamped once at Phase 4 and is the source of truth
prototype reads.

## Variant folders (when N > 1)

Every step of `SKILL.md` § Phase 4, the checks included, runs once
per `stardust/candidates/<id>/design/`; layout, the shared
`PRODUCT.md` and the shared `iaPriorities[]` audit per
`multi-variant.md` § Multi-variant design folders.
