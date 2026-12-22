# Direct build: blocks and documents first, no prototype

A page type is built once, as the blocks and the document that ship. There is no `stardust/prototypes/`, no
prototype gate and no `migrate` render. This page owns Phases 3 to 5; where `recreation-procedure.md`,
`handoff-contract.md` or another skill speaks of a prototype, a migrated page or a preview gate, this page wins. Their
rules on content, fonts, sizing, the editability contract, David's Model, the DA protocol and the ledger stay.

## Order

**1. Foundation (once).** Measure the first page type (`source-spec.mjs capture … --widths 1440,1024,768,360`; the
header and footer inventory comes with it). Write `styles/`, `fonts/`, the header and footer blocks and their
documents from those values. Commit and push. The code branch is live within seconds.

**2. One page per type,** the shared ones first. For each:

1. Measure it at the four widths before any CSS. Read the spec by section. The capture takes minutes:
   run it through `run-bg.mjs`.
2. Decide the document before the blocks: what an author would write. Default content wherever it can hold it;
   a block only for a composition; an existing block or a variant before a new one; one block per pattern, one name
   per block. Rules: deploy § The ENCODE contract, David's Model. Exactly one `h1`: if the source has none, its main
   visible heading becomes the `h1` and keeps its look.
3. Write the **importer** `stardust/importers/<type>.mjs`: it reads `stardust/current/pages/<slug>.{json,html}` and
   writes `content/<path>.html`. The first page goes through it too, so the siblings inherit what was proven. It
   copies strings, never types them.
4. Write the blocks from the spec: all four widths and every state in one pass. Serve each image at the size the
   source serves at that width (`recreation-procedure.md` § Image renditions). CSS the spec cannot name comes from
   the source through `css-rules.mjs`. Build each dynamic feature with its block, not later;
   `dynamics-detect.mjs` misses some, so use the page yourself at 1440 and 360.
5. `davids-model-lint.mjs`, `delivery-lint.mjs --file content/<path>.html --path /<path>`, `media-reconcile.mjs`,
   then `deploy-batch.mjs` for the page, with publish. Push the code.
6. `source-spec.mjs compare <spec> <live-host url>` for the four widths: it names wrong boxes and type in one read. Fix
   them in one edit.
7. `check-once.mjs --only <slug> --eds-host <live host>` (`check-once.md`). Fix, push, check again.

**3. Siblings.** `sibling-variance.mjs` on the type once, then the importer over every page of the type. Deltas become
variants of the block. Lint, deploy, one check per type. A cause shared by several pages is fixed in the block or the
importer, never in a document.

**4. The rest of rollout.** Check the whole roster (`check-once.mjs --eds-host <live host>`), then `record-delivery.mjs
--source <url> --live <live host> --archetypes <the first page of each type>`: it writes every record rollout reads
(inventory, blocks, coverage, verify, optimize, sitemap) and prints what is left. Close each line, run it again. Then the
parts of phases D to I it does not do: redirects, dynamic features, link audit, library, site index, report, dashboard
(`handoff-contract.md` § 3).

Page types that share nothing may be built by parallel subagents once step 1 is pushed. The foundation is then frozen
(`foundation-freeze.mjs`), and a change to it goes through the main agent.

## Ledger and units

| Work | Ledger phase | Unit |
|---|---|---|
| Steps 1 and 2 | `replica recreate` start … end | `stardust/replica/progress.json`: `foundation`, then one per type, `done` when its page passes |
| none (no prototype) | `replica source-fidelity-gate` start + end, detail `direct build: gated on the live host` | |
| Step 3 | `rollout C-deliver` | `stardust/rollout/progress.json`: one `cluster` unit per type, then `check-once` |
| Step 4 | `rollout A-inventory`, `B-block`, then D to I | |

`rollout A-inventory` and `B-block` are written after `C-deliver` here: their input is the delivered documents.
Page status: `state.mjs advance <slug> --to approved --by hands-off` when the type's page passes, siblings to
`migrated` when published. Not used: `migrate.mjs`, `gate-evidence.mjs`, `block-roundtrip.mjs`, `section-schema.mjs`,
`gate-all.mjs --stage prototype`.
