# Phase 2 artifacts

The category tags and file format of `stardust/uplift-improvements.md` (Phase 2a), the fields of each candidate in `stardust/uplift-questions.md` (Phase 2b), and the reference groundings of Phase 2.5.

## Category tags

Category tags (MAY repeat across
items when the evidence supports it):

- `[dated-pattern]` — patterns the design world has moved past (be
  specific: "centered hero with stock photo + double CTA in primary
  blue reads as the SaaS template circa 2019")
- `[ia-clutter]` — cluttered IA / unclear hierarchy / weak CTAs /
  redundant sections
- `[contrast-or-density]` — contrast failures, accessibility gaps,
  density issues
- `[cliché]` — conventions the brand could move past while staying
  recognisably itself
- `[missed-opportunity]` — the captured surface doesn't capitalise
  on its own strengths ("captured photography is excellent but the
  layout crops it to thumbnail-size")

## Format

Format (mirrors the provenance shape used by the rest of stardust):

```markdown
---
_provenance:
  writtenBy: stardust:uplift
  writtenAt: <ISO-8601>
  againstInput: <URL>
  readArtifacts:
    - stardust/current/_brand-extraction.json
    - stardust/current/pages/<slug>.json
    - stardust/current/brand-review.html
---

# Improvements — <URL>

1. **[<category-tag>]** <one-line headline> — <measurement /
   tension ID / screenshot observation> · <pattern at fault> ·
   fix: <one concrete fix>.
2. **[<category-tag>]** … (≥ 3 items; tags may repeat)
```

The bracketed tag preceding each weakness is a category from the
list above. The headline is the one-sentence summary the agent will
restate when variant A's shape brief applies the fix.

## Candidate fields

For each candidate the agent generates: a one-line "what if…"
phrasing, the captured evidence that makes the candidate concrete,
the variant role it best serves (B's composition bet vs C's
cinematic bet), and whether the candidate is **disqualified** for
this brand (e.g. "Photography re-foregrounding disqualified — the
captured photography is generic stock; amplifying it would expose
the weakness").

## Phase 2.5 groundings

When reference research is available (per
`../../stardust/reference/reference-research.md`):

(a) **Ground each `[dated-pattern]` claim** in
    `uplift-improvements.md` with a named contemporary
    counter-example — a real site / screen citation showing what
    the pattern's world moved to.
(b) **Anchor variant B's composition bet** with a named real-world
    compositional anchor — a real screen whose composition the bet
    resembles.
(c) **Verify C's register pick** against how motion is actually
    used in the vertical — does the register match observed
    contemporary practice for this kind of brand?

Record the references per reference-research.md's provenance
contract (`_provenance.referencesUsed[]` on the artifact each
grounding serves).
