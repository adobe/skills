# Hard constraints — where each is enforced

The skill or reference that enforces each hard constraint of `uplift`, and what `direct` owns in Phase 4, for reading a refusal surfaced in Phases 4 and 5.

Inherited from the underlying skills — `uplift` does not re-state
them but relies on them being enforced:

- **Mode A pinning** — palette + typography from captured brand
  surface. Enforced by `direct/reference/phase-2-divergence-inputs.md` § Mode A.
- **IA priority preservation** — configurator stays above the
  fold, crisis affordances stay first-viewport, etc. Enforced
  by `direct/reference/phase-4-design-authoring.md` § IA-priority preservation audit.
- **Density floor** — brand-register pages with > 5 sections cap
  `sectionPadding.desktop` at ≤ 64px. Enforced by
  `direct/reference/phase-4-design-authoring.md` § Hard floor enforcement.
- **Variant differentiation** — each variant differs from the
  others by ≥ 2 changes. Enforced by `direct/reference/multi-variant.md` § Variant
  differentiation contract.
- **Captured images reused in semantic positions** — hero stays
  hero, story image stays story image. Enforced by
  `prototype/reference/proposed-file-shell.md` § Content sourcing
  hierarchy.
- **No fabricated content** — stats, addresses, quotes, named
  persons rendered as `[data-placeholder]` not invented. Enforced
  by `prototype/SKILL.md` Phase 2 § Content sourcing scan.
- **Site favicon in every variant's head** — when
  `stardust/current/assets/favicon.<ext>` exists, each variant page
  inlines it as a data: URI `<link rel="icon">`. Enforced by
  `prototype/reference/proposed-file-shell.md` § Hard
  requirements #8.
- **C-cliff refusal for variant C** — variant C bets on motion,
  not on "everything from B but more." Enforced by
  `prototype/reference/motion-validation.md` § Pass 6f motion
  C-cliff detector.
- **Reduced-motion fallback for variant C** — every motion
  element is neutralized under `prefers-reduced-motion: reduce`.
  Enforced by `prototype/reference/motion-validation.md` § Pass 6b.

When any of these gates refuses, `uplift` surfaces the refusal
verbatim from the underlying skill — the user sees the specific
violation, not a generic "uplift failed" message.

## What direct owns

Direct owns:

- Mode A authoring of PRODUCT.md, DESIGN.md, DESIGN.json (root).
- Per-variant DESIGN-A / DESIGN-B / DESIGN-C files.
- The motion register in `stardust/candidates/C/direction.json` (read from the
  direction.md declaration).
- IA-priority preservation audit.
- Density floor enforcement.
- Anti-toolbox audit.
- Variant differentiation contract.
