# `:root` token contract

Every prototype and every migrated page renders against the design
tokens (`design/tokens/`, or a candidate's), exposed as CSS custom
properties on `:root`. The contract below is the **interface** between
stardust's renderers and any downstream consumer (the stardust
`deploy`/`rollout` skills for EDS, a framework component library, a
design handoff).

## The block

Every prototype's `<style>` block must start with the `:root` block
the tokens generate — the default-mode output of
`node stardust/scripts/stardust/design-tokens.mjs css --tokens <design>/tokens --out -`
(EDS: the same command writes `styles/tokens.css`). Inline the
generated text; never hand-write a value. It must hold at least these
names (values illustrative):

```css
:root {
  --heading-font-family: 'Brand Heading', serif;
  --body-font-family:    'Brand Body', sans-serif;

  --heading-xxl: 72px;
  --heading-xl:  56px;
  --heading-lg:  40px;
  --heading-md:  28px;
  --body:        18px;
  --body-sm:     15px;

  --line-height-heading: 1.1;
  --line-height-body:    1.55;

  --color-bg:     var(--color-<ground-role>);
  --color-fg:     var(--color-<text-role>);
  --color-accent: var(--color-<accent-role>);

  --spacing-xs:  4px;
  --spacing-sm:  8px;
  --spacing-md:  16px;
  --spacing-lg:  24px;
  --spacing-xl:  48px;
  --spacing-2xl: 96px;

  --section-padding: 96px;
  --max-width:       1200px;
  --radius:          8px;
}
```

The block above is the **minimum**. The generated block also carries
every other token (brand-native colours, `--shadow-*`, breakpoints);
a name missing here is a missing token — add it to `tokens.json` and
regenerate.

## Optional: motion tokens (cinematic prototypes only)

When a motion register is selected, the tokens hold `motion.*` tokens
(`cubicBezier`, `duration`, `number`) whose
`$extensions["com.stardust"].cssName` is the fixed motion name, so the
generated `:root` also exposes:

```css
:root {
  /* ...static tokens... */

  /* Motion (cinematic only) */
  --ease-out-cubic: cubic-bezier(0.25, 0.46, 0.45, 0.94);
  --ease-out-quart: cubic-bezier(0.42, 0, 0, 1);
  --ease-expo:      cubic-bezier(0.16, 1, 0.3, 1);
  --enter-duration: 700ms;
  --enter-stagger:  90ms;
  --parallax-translate: 35;          /* used as `<value>vh` in transforms */
  --parallax-fade:      0.55;
  --parallax-progress:  0;           /* JS-driven; 0–1 */
}
```

When `stardust/direction.json#motion.register` is absent (static
prototype), there are no motion tokens and none on `:root`. A future
consumer that needs to detect "is this a cinematic file" can probe
for `--ease-out-cubic` on `:root`.

The motion vocabulary is **register-specific** — values vary per
the active register (per `skills/prototype/reference/motion-registers.md`
§ The five registers § Token defaults). The names stay constant.

## The token behind each name

A token's CSS name is its path with dashes, or its
`$extensions["com.stardust"].cssName` where that cannot derive. The
`DESIGN.md` front matter is generated from the same tokens
(`design-tokens.mjs front-matter`), never the other way round.

| Token path                          | CSS name                              |
|-------------------------------------|---------------------------------------|
| `heading.font-family`, `body.font-family` | `--heading-font-family`, `--body-font-family` |
| `heading.xxl` … `heading.md`        | `--heading-xxl` … `--heading-md`      |
| `font-size.body`, `font-size.body-sm` (`cssName`) | `--body`, `--body-sm`   |
| `line-height.heading`, `line-height.body` | `--line-height-heading`, `--line-height-body` |
| `color.bg`, `color.fg`, `color.accent` — aliases of the brand-native `color.<role>` | `--color-bg`, `--color-fg`, `--color-accent` |
| `spacing.xs` … `spacing.2xl`        | `--spacing-xs` … `--spacing-2xl`      |
| `section.padding`                   | `--section-padding`                   |
| `max.width`                         | `--max-width` (§ Sizing `--max-width`) |
| `radius.primary` (`cssName`)        | `--radius`                            |
| `motion.*` (`cssName`)              | `--ease-out-cubic`, `--enter-duration` … |

Color role names are **brand-native** per the divergence-toolkit § 4
rule (`color.pomodoro`, `color.vault`); the fixed colour names alias
them, so the generated block shows the role behind each.

## Sizing `--max-width`

The `1200px` in the example block is illustrative, not normative —
stardust ships **no default container width**. The replica flow MEASURES
it — `cap-probe.mjs --write-sizing` (#124) writes `containerMaxWidth` (null
when fluid) and `probeWidth` to `stardust/replica/sizing.json`; inherit both
as-is (the lifted CSS carries the width, and `design-tokens.mjs from-css`
records it as the `--max-width` token). Redesign derives it:

1. **Captured surface first** (Mode A, per `direct/reference/phase-2-divergence-inputs.md`).
   Inherit the captured container when it holds up. When it reads
   dated at modern viewports (≤1024px is the usual smell), widen
   **one step within the site's own framework vocabulary** —
   Bootstrap 960 → 1140, Tailwind `max-w-5xl` → `max-w-6xl`/`7xl` —
   never jump to a generic number.
2. **Measure-first when the capture has no measurable container**
   (rebrand / signal-thin capture without one). Body prose caps at
   65–75ch regardless of container, so grids and heroes size it: a
   3-up card grid wants ~1100–1300px (cards at 340–400px), converging
   on **1200–1280px** for marketing surfaces. Widths past ~1320px
   need deliberate inner columns, not a wider text block.
3. **Record the choice.** Persist the derived value as the
   `max.width` token so `migrate` re-derives the same width. A change from the
   captured value needs no divergence justification, but it must be
   visible: flag it in the page-shape brief's `## Layout strategy`
   (and `## Open questions for craft` when the step-up is debatable)
   so the reviewer can veto it before render.

## Why these names

The `--heading-*` / `--body-*` / `--color-*` / `--spacing-*` token
families predate impeccable's DESIGN.md format and are familiar to
designers across multiple Adobe-internal redesign projects. Stardust
preserves them for continuity. The design tokens are the *source*;
the `:root` block is the *interface*.

A future tool that wants to consume stardust's output reads the `:root`
block (or `styles/tokens.css`), not `DESIGN.md`, because it is one
stable vocabulary across all prototypes and migrated pages.

## Per-section overrides

Local tokens may override the root for a single section:

```css
section[data-section="hero"] {
  --color-bg: var(--color-accent);   /* hero uses the accent as ground */
  --color-fg: var(--color-bg);       /* and the ground as text — check this contrast passes */
}
```

Per-section overrides must respect impeccable's contrast rules (WCAG
AA min) and be reasoned in the prototype's provenance comment. They
are normal — the token contract is the **inheritance default**, not a
ceiling.

## Editability

Designs are rendered to be **edited in place** inside the prototype's
HTML file. When the user gives feedback during iteration:

- Change `:root` values for global tweaks (type scale, spacing,
  radius). Re-render and refresh.
- Change per-section style for local tweaks. Re-render and refresh.
- A change persists into the tokens when the user approves the
  prototype (during the approval step, the agent diffs the prototype's
  `:root` against the generated block and proposes token patches; the
  user accepts or rejects per token; accepted ones are edited in
  `tokens/tokens.json`, then the front matter and `:root` are
  regenerated).

## What this contract is **not**

- It is not the entire visual system. It is the **token interface**.
  Component styles, block contracts and the design's prose live in the
  rest of the design context (`components` tokens, `components/`,
  `DESIGN.md`).
- It is not a framework choice. Tokens render fine in any framework
  that supports CSS custom properties (every modern one).
- It is not negotiable. A prototype without the `:root` block above
  is non-compliant; `prototype` refuses to mark such a page
  `prototyped`.

## Who reads, who writes

- **`prototype`** writes the generated `:root` block as the first child
  of the proposed page's `<style>`. Refuses without it.
- **`migrate`** writes the same block on every migrated page, from
  canon, so token edits propagate.

**Changing a token** happens in one place: edit `design/tokens/tokens.json`,
then regenerate every copy — `design-tokens.mjs front-matter`, `css`
(where `styles/tokens.css` exists), and
`design-tokens.mjs sync-root stardust/prototypes/*.html stardust/canon/canon.css`
— then `design-validate.mjs design` and `migrate` (the changed `design/`
hash re-renders the pages). Never hand-edit a value in a copy;
`sync-root --check` lists stale ones.
- **`deploy`** / **`replica`** write `styles/tokens.css` with
  `design-tokens.mjs css`; `design-tokens.mjs check` fails when it is
  out of step with the tokens.
- **`reskin`** writes the block on every Figma-donor page from
  `donor-tokens.json` through `rootTokens`
  (`reskin/scripts/render/root-tokens.mjs`), first in the first
  `<style>`; names the donor does not supply are left out and flagged.
- **`extract`** does not touch this block (extract describes the
  current site, which has its own arbitrary tokens).
- Downstream consumers (e.g., the stardust `deploy` skill) read the block from
  migrated pages as the canonical token interface.
