# Outputs and the three-pitch summary

The chat summary Phase 6 prints, and the files a complete run leaves on disk.

## Three-pitch summary (Phase 6 step 2)

```
uplift complete — three variants for <URL>

A · Tomorrow's version of the site you have today.
   Improvements applied: <count>.
   File: stardust/prototypes/<slug>-A-proposed.html
   Pitch: "yes, that's us, fixed."

B · What if we amplified <captured trait>?
   Trait: <name>.
   Composition bet: <one-line summary>.
   File: stardust/prototypes/<slug>-B-proposed.html
   Pitch: "the brand's underused capability, foregrounded."

C · What if motion was part of the identity?
   Cinematic register: <register>.
   Motion bet: <one-line summary>.
   File: stardust/prototypes/<slug>-C-cinematic.html
   Pitch: "the brand's third dimension."

Differentiation: A vs B ≥ 2 changes (✓), A vs C ≥ 2 changes (✓),
B vs C ≥ 2 changes (✓).

Validation: all three pass critique + audit + adapt; C additionally
passes motion validation Pass 6.

Next: iterate any variant via chat ("make B's hero quieter") or
approve via the standard prototype approval flow (records the
approval in state.json).
```

The summary is the user's only direct touchpoint with the three
variants. Keep it short — the work is on disk and openable.

## Outputs

```
stardust/
├── state.json                              ← extracted + 3× prototyped
├── direction.md                            ← resolved direction + 3 variant declarations
├── uplift-improvements.md                  ← load-bearing weakness list (≥ 3 items)
├── uplift-questions.md                     ← 6–8 "what if…" candidate list with disqualifications
├── current/                                ← from extract
│   ├── PRODUCT.md
│   ├── DESIGN.md
│   ├── DESIGN.json
│   ├── brand-review.html
│   ├── _brand-extraction.json
│   ├── _crawl-log.json
│   ├── pages/<slug>.json
│   └── assets/
└── prototypes/
    ├── <slug>-A-shape.md
    ├── <slug>-A-proposed.html              ← faithful + improvements
    ├── <slug>-B-shape.md
    ├── <slug>-B-proposed.html              ← "what if amplifying <trait>"
    ├── <slug>-C-shape.md
    ├── <slug>-C-proposed.html              ← static fallback for C
    ├── <slug>-C-cinematic.html             ← cinematic variant C
    ├── lenis.min.js                        ← copied from skill assets
    └── lenis.min.css

PRODUCT.md                                  ← shared (Mode A)
DESIGN.md / DESIGN.json                     ← shared
DESIGN-A.md / DESIGN-A.json
DESIGN-B.md / DESIGN-B.json
DESIGN-C.md / DESIGN-C.json
stardust/candidates/{A,B,C}/direction.json  ← C's carries motion.register
```
