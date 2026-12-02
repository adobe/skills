# Site index and guide — analysis and design

A delivered migration is large, and no person watched the whole run. The site owner will ask a coding
agent about it: what is left before go-live, why a block works the way it does, what differs from the
old site. This note records what stardust delivered for that before `rollout/scripts/site-index.mjs`
existed, how a fresh agent fared on it, and why the fix is a generated index and entry point rather
than a knowledge service. It began as a one-off "handover"; the data turned out to matter for the
whole life of the site, during the run as much as after it.

## What a delivered repo held (2026-11, production replica runs)

Five recent production workspaces all had the same shape. The one measured below is a 75-page
same-design run, 31 blocks, with these sizes:

- `stardust/` was about 3,900 files and 136 MB: replica gates were 81 MB, captures 39 MB, and the
  vendored scripts 4.7 MB. All of it was committed and kept out of serving by `.hlxignore`.
- The material an owner needs was there: owner actions (`rollout/report.md`), the inconsistency
  register, accepted residuals, dynamic features with dispositions, the martech handoff, the font
  licensing alert, the link-audit decision and authoring contracts in the block JS headers.
- Nothing pointed at it. `AGENTS.md` was the generic boilerplate one and `README.md` was the
  boilerplate placeholder. The records use pipeline words: archetype, Path A′, residual, Δh, iter3,
  interim, EW1.
- One ledger misleads. `rollout/coverage/pages.json` gives each page its template's planned
  blocks, not the blocks the page has. For example, one page is listed with two blocks it does
  not have, and without the four instances of a block it does have.
- Block documentation drifts. 165 of the 258 block and variant pairs used in `content/` are not
  named in the block's `@variants` header (an earlier count found 150 by another parse); 9 blocks
  have no `@variants` at all.
- Repo hygiene:
  - `replica/scripts/crop-compare.mjs` wrote `crop-diff.png` to the project root, which is served.
  - `npm run lint` calls `stardust/scripts/replica/breakpoint-lint.mjs`, so deleting `stardust/`
    breaks CI.

## Measurement

Five realistic owner questions were each asked of a fresh agent (sonnet, read-only, no plugin)
on the delivered repo, once as delivered and once with the guide and index added (the first version,
named handover). In the second
condition, the agent was told to start by reading the repo's agent instructions; Claude Code
loads `CLAUDE.md`, and through it `AGENTS.md`, on its own.

| Question | As delivered | With guide and index |
|---|---|---|
| What is left before go-live? | complete, plus 3 hygiene finds; 4 calls | same owner actions, plus the 13 source 404s and the CTA choice; the hygiene finds were dropped (anchoring); 5 calls |
| Why does the form send nothing? | correct; 8 calls | correct; 10 calls |
| Why do links go to the old host; what was not migrated? | intent right; the unmigrated list was guessed | intent right; redirects, 404s and the app route named from data |
| Which pages use block X; variants; re-run the check? | pages right only by ignoring the ledger; re-run unclear | pages right, cross-checked against the index; variant-to-page map; undocumented variants named; re-run answered |
| Why did the CTA change; what differs on purpose? | correct; 6 calls | correct and complete; 3 calls |

The records were already good and greppable, so a strong agent answers most questions without
help. The gains are in completeness (what was not migrated, deliberate differences), in
correctness where a ledger misleads (block usage), and in fewer calls. The risk is anchoring: a
tidy summary makes an agent stop looking. The README now says that its lists hold only what the
run recorded.

## Design

- **`site-index.json` holds only what no other record holds:**
  - the blocks and variants each delivered page in `content/` really uses, and the reverse per block,
    with each variant classed against the block's contract in `design/components/` (declared, migration
    debt, or undeclared) and debt looks used on pages the debt register does not list;
  - the repo's ties to `stardust/`: npm scripts, workflows and `.hlxignore`.

  An earlier draft copied owner actions, the register and the coverage fields into the JSON. They are
  now quoted and linked from the guide instead.
- **`--pages-using <block> --slugs`** answers "which delivered pages does a change to this block
  touch", in the form `gate-all.mjs --only` takes. Rollout now re-gates exactly those pages after a
  block edit on delivered pages. Coverage's `blocks` stay the template's plan for conversion.
- **`README.md` is the site guide.** It quotes and links the records an owner needs and explains
  their vocabulary. When the project has a design context, its "Building something new" section
  sends new pages and blocks to `design/`: tokens through `styles/tokens.css`, declared looks only,
  never a debt look, a contract for every new block, and the drift check before shipping. A marked
  block in `AGENTS.md` sends a coding agent to the guide first.
- **Kept current.** `deploy` refreshes it after every delivery; the run takes milliseconds and no
  network. Rollout Phase H refreshes it too. `done-check` reports `site_index_missing` when a page was
  delivered after the last run.
- **What stays out:**
  - No RAG, MCP server or hosted docs. The repo is the knowledge base, and the agent the owner
    already uses reads it.
  - Nothing under `stardust/` is pruned. The evidence is what answers "why".
  - No second contract. Declared looks live in `design/components/`; the index only reads them, the way
    `design-validate.mjs --drift` does, and adds the content side the validator does not see.

## Not done here

- The `blocks` field in `rollout/coverage/pages.json` should be derived from the delivered page,
  or renamed to say it is the plan. `inventory.mjs` owns it.
- `tools/replica/progress.html` in one workspace is served, and comes from the lab runner, not
  this plugin.
- The site living in the vendor's GitHub org, DA org and Code Sync app is an operational
  handover step outside the plugin.
