# Phase 5 — Prototype × 3

How Phase 5 renders the variants through the stardust `prototype` skill: ordering, parallel rendering, variant detection, cinematic motion and what prototype owns.

Render **A first, then B and C**:

1. **Render A** — invoke `$stardust prototype <slug>` scoped to
   variant A. A establishes and **freezes the canon** (tokens,
   chrome, module renderings) that B and C inherit; rendering it
   first removes the ordering race.
2. **Render B, then C** (default: sequential; parallel only where the
   harness offers a subagent primitive, such as Claude Code's Agent
   tool or Copilot CLI's `task` tool). B and C prototype
   the *same slug*, and same-slug concurrent runs are last-write-
   wins on `state.json` per
   `../../stardust/reference/state-machine.md` § Concurrency — so
   in-place parallel rendering is unsafe. **Parallel is permitted
   only via isolated workspace copies**: each subagent gets a copy
   of the project (git worktree or directory copy) containing only
   its own `DESIGN-<id>.json` at the root (siblings stashed), so
   prototype's file-presence detection renders exactly that
   variant. The subagent returns its `<slug>-<id>-shape.md`,
   `<slug>-<id>-proposed.html` (and C's `-cinematic.html`) plus
   provenance; the parent copies the artifacts back and performs
   the **single** `state.json` update for both variants.
3. **Open each prototype as it completes** (via the `open`
   mechanics in Phase 6 step 1) rather than waiting for all three.

Prototype detects the variant set from the per-variant `DESIGN-A`,
`DESIGN-B`, `DESIGN-C` files that `direct` wrote in Phase 4 —
authoring `<slug>-A-shape.md` / `-B-shape.md` / `-C-shape.md` and
emitting `<slug>-A-proposed.html` / `<slug>-B-proposed.html` /
`<slug>-C-proposed.html` per the variant-convergence detector
contract (`../../prototype/SKILL.md` § Phase 2.5 / Discipline 10).

**Cinematic motion fires per-variant from the per-variant direction
file**, not from a CLI flag. **Never pass `--cinematic` to
prototype from uplift.** Because Phase 4 wrote
`motion.register` into `stardust/candidates/C/direction.json` only
(A and B omit it), prototype's Phase 2.4 (motion application) fires only
for variant C. Variant C emits both `<slug>-C-proposed.html`
(the static reference) and `<slug>-C-cinematic.html` (the
register-applied surface). Variants A and B render static, never
acquiring the motion runtime.

Prototype owns:

- Page-shape brief authoring per Phase 1 of prototype.
- Render via `$impeccable craft` delegation, per variant.
- Phase 2.4 motion application for variants whose
  `stardust/candidates/<id>/direction.json` declares a `motion.register`.
- Phases 2.5–2.8 quality gates (critique, audit, adapt, motion)
  per variant.
- Variant C's cinematic-mode gates (Pass 6) per
  `../../prototype/reference/motion-validation.md`.
- Variant-convergence detector (≥ 2 structural changes per pair)
  per Discipline 10.

Multi-variant rendering is driven by the presence of multiple
`DESIGN-<id>.json` files at the project root, not by a CLI selector
— prototype has no `--variant <id>` input. That is exactly why the
parallel path in step 2 requires isolated workspace copies with a
single pinned `DESIGN-<id>.json` each: file presence is the only
variant selector prototype has. The A-first ordering above is what
keeps canon consistent across the B and C runs in either path.
