---
name: replica
description: Same-design migration — re-platform a site to AEM Edge Delivery (or any clean front end) keeping its current design near pixel-perfect. Builds each page type directly as EDS blocks and documents (never DOM copies), imports the other pages with scripts, and checks every page once against the live site at four widths (subsumes prepare-migration's prep cascade — never chain the two). The only permitted design changes are entries in an explicit inconsistency register. Use when the user says "migrate this site keeping its current design", "same-design migration", "pixel-perfect replatform to AEM", or "keep the design, change the platform". NOT for redesigns — those are the stardust core pipeline (direct/prototype) or uplift.
license: Apache-2.0
compatibility: Requires Node 22+, Playwright with Chromium resolvable from the project, and the impeccable skill (github.com/pbakaus/impeccable) installed alongside stardust.
metadata:
  version: "1.16.1"
---

# stardust:replica — same-design migration

Same pages, same content, same design — new platform. The target spec IS
the captured current state, the only permitted deltas are the entries of an
explicit **inconsistency register**, and every page passes a **measured
check** against the live site.

1. **No creative decisions.** The direction step is mechanical promotion of
   the captured spec: the stardust `direct` skill is never invoked and
   impeccable craft is never delegated to (its redesign gates do not apply —
   a "tastefully improved" section is a failing section).
2. **Recreation, not copying.** Blocks are clean semantic HTML/CSS
   authored from captured content and from values MEASURED on the source —
   never DOM copies, never ported page-level stylesheets. Fidelity is proven
   by instruments, not asserted.

## Inputs

- `<URL>` — required. The site to migrate.
- `--breakpoints <list>` — optional. Gate widths, default `1440,360`; each
  gets its own gate pass (mobile is not free — gate doc § Per-breakpoint).
- `--target-breakpoints <list>` — optional. Mobile-first `min-width` steps
  (e.g. `600,900,1200`) the delivered site switches layout at instead of the
  source's. Absent = source breakpoints kept, every target step below
  skipped. Persisted as `target` in `stardust/replica/sizing.json`.
- `--register <file>` — optional. Inconsistency items to seed the register
  (Phase 2). Without it and without an audit the register is empty.
- `--first-page <url|home>` — optional; hands-off `home`. The page a
  full-site run delivers first (`reference/first-page-first.md`).
- `--extend <url,...>` / `--extend-next <n>` — optional, a delivered run
  only. One more pass of named pages, or the next `n` (Setup step 0).

## Setup

0. **A delivered or extending run first, read-only.** With
   `stardust/status.jsonl` present, its last replica line (`node
   <plugin>/skills/stardust/scripts/ledger.mjs last replica`, the installed
   plugin's copy) decides before this skill installs, copies or stamps anything. A line of track `x<N>` other
   than `extend end` — `handoff end --track x<N>` included — resumes that
   pass, flags or not. After an UNTRACKED `handoff end`, or an `extend
   end`, a session without `--extend*` renders the state report and stops:
   nothing re-runs from Phase 1, the spec is never re-promoted; with them
   it opens a pass. Both: `reference/extend-pass.md` (new pages only, spec
   and foundation frozen; never a `bounded-single` pilot, which re-runs
   Phase 1 with `--prep`).
1. Run the master skill's setup (`../stardust/SKILL.md` § Setup). **Flow
   guard:** if `state.json.flow` is `redesign`, refuse — print the never-mix
   line and the switch command (`$stardust replica --switch-flow`; master
   skill § Two migration flows). If `flow` is absent, stamp
   `flow: "replica"`, `flowSource: "user-phrase"`.
2. Probe the gate's deps from the project root —
   `node -e "import('pixelmatch').then(()=>process.exit(0))"` (and
   playwright, pngjs, cheerio) — and only on failure install them AS
   devDependencies, never `--no-save` (`npm i -D playwright pixelmatch pngjs
   cheerio --legacy-peer-deps`): ESM resolves from the project root, and the
   delivered repo carries what is installed.
3. Copy scripts into the project and run them from there: this skill's
   `scripts/` to `stardust/scripts/replica/`, `../stardust/scripts/` to
   `stardust/scripts/stardust/`, `../migrate/scripts/` to
   `stardust/scripts/migrate/` and `../diff/scripts/` to
   `stardust/scripts/diff/` (siblings — the gates import across them). Never
   into the project-root `scripts/`: that is the EDS boilerplate's.

**The context is the budget** — read `reference/reading-discipline.md` once
at Setup. Reference docs by section (`section.mjs <doc> --list`, then one
heading per call); captures through `css-rules.mjs`, `json-query.mjs` and
`html-slice.mjs`; instrument output through `run-bg.mjs wait` and
`log --grep`, never `cat`; script flags from
`../stardust/reference/scripts-index.md`, then `--help`, never the source.

## Procedure

Five phases. 1 and 5 delegate to existing skills unchanged; 2–4 are
replica's. A full-site run opens first page first
(`reference/first-page-first.md`). Every phase opens with
`node stardust/scripts/stardust/ledger.mjs replica <phase> start` as its
FIRST command and closes with the `end` line plus its section in
`stardust/journal.md` (`../stardust/reference/run-status.md`).

### Phase 1 — EXTRACT (delegate to `$stardust extract --prep --dynamics`)

Invoke `$stardust extract <URL> --prep --dynamics`, unchanged. Replica
consumes the full migration inventory: `stardust/current/pages/<slug>.json`
(the verbatim source of every string), the per-page screenshots, the
captured fonts and media, the descriptive `stardust/current/design/`,
`state.json.pages[].type` (each type becomes one archetype)
and `stardust/migration.json#modules[]` (block candidates).

Surface extract's summary with the flow line first — "Flow: replica — the
design is kept. Say `switch to redesign` now if it is to change."
(`switch to redesign` runs `$stardust prepare-migration --switch-flow`; the
extract is reused, nothing else is.)

**Bounded entry (one page, or a pilot):** `$stardust extract <URL> --single
--dynamics` (or `--pages <slug,...> --dynamics`) is a first-class way in: what recreation needs per page,
without page typing, module detection (needed only when Phase 5 fans out)
or the descriptive synthesis (Phase 2 takes the bounded branch). If no
`stardust/state.json` exists afterwards, write it with one row per page
(`slug`, `url`, `title`, `type`, `status: "extracted"`); if
`assets/fonts/` is missing, download the files the page's `@font-face`
rules name.

If extract fell back to headed Chrome, the gate captures need `--headed` too.

**As soon as the roster is in `state.json`, start `check-once.mjs freeze`
through `run-bg.mjs`** (`reference/check-once.md`): it captures the live side
of every page at the four widths while you build, one to several minutes per page.

### Phase 2 — PRESERVE DIRECTION (mechanical — never invoke the stardust `direct` skill)

Full contract: `reference/preserve-direction.md`.

1. **Promote** `stardust/current/design/` byte for byte to `design/` as the
   target spec — no divergence roll, no re-direction. Bounded entry: it does
   not exist; take the bounded promotion branch (§ 1a, provenance
   `bounded-single`). Never mix the two.
2. **Write `stardust/direction.md`** — what tells downstream skills the
   direction step happened.
3. **Build the inconsistency register** at
   `stardust/replica/inconsistency-register.md` — the ONLY permitted design
   deltas. Sources: `audit` design findings (only when the user wants
   improvement candidates) and `--register` items; every entry carries
   captured evidence, the minimal change and a status. An empty register is
   a pure replica, a valid and common outcome.
4. **Target breakpoints** (only with `--target-breakpoints`), before any CSS
   exists (§ 4): persist the list, map each source breakpoint to a step in
   `stardust/replica/breakpoint-map.md`, seed the ONE register entry.
5. **Dynamic surface** (the stardust `dynamics` skill, Phases 1–3): run the
   detector on the archetypes, draft the triage, curate
   `stardust/dynamic-features.md` and its plan — every row gets a
   disposition (`skills/dynamics/reference/triage.md`). This is what
   surfaces the modals, forms, search and host-bound APIs a pixel gate
   certifies as correct.

Anything not in the register is out of scope for change: a recreation
choice that "improves" something unregistered is a fidelity bug.

### Phase 3 — BUILD (one page per page type, directly in EDS)

**Read `reference/direct-build.md` first: it owns Phases 3 to 5.** The blocks
and documents that ship are the first and only build; no prototype is made.

1. **Measure the source first, at every width, before any CSS:**
   `node stardust/scripts/replica/source-spec.mjs capture <live-url> --slug
   <slug> --widths 1440,1024,768,360` writes a spec per width and the header and
   footer inventory. Author from them.
2. **Document before blocks:** the document is what an author would write
   (deploy § The ENCODE contract, David's Model); an importer per page type
   writes it from the capture, verbatim.
3. **The source's CSS for what the spec cannot name** (states, media-query
   structure, tokens), read through `css-rules.mjs`. The container model is
   measured (`stardust/replica/sizing.json`; a bounded entry runs
   `cap-probe.mjs <live-url> --write-sizing` first).
4. **Dynamic features are built with their block** and used by a check
   (`dynamics-check.mjs --require-operated`), not left for later.

**Fonts** (`reference/recreation-procedure.md` § Fonts policy): the captured
faces are self-hosted as-is, proprietary ones with deploy's licensing alert
and one register entry; a substitute renders only a face with no captured
file, declared in `stardust/replica/font-subst.txt`.

**With a target set**, every `@media` rule and JS width threshold is
authored on the target steps from the first line per `breakpoint-map.md`.

### Phase 4 — THE CHECK (measured, on the live host)

**Read `reference/check-once.md`.** Per page type, after publish:

```bash
C=stardust/scripts/replica/check-once.mjs
HOST="https://<branch>--<repo>--<org>.aem.live"
node stardust/scripts/replica/run-bg.mjs start --name <slug> -- node $C --only <slug> --eds-host "$HOST"
node stardust/scripts/replica/run-bg.mjs wait   # exit 75 = still going → wait again as the NEXT step
# once per type after it passes, at the sizing model's derived probeWidth
node stardust/scripts/replica/cap-probe.mjs "<live-url>" --against "$HOST/<path>" --slug <slug> --main "<content-root>"
```

The **pass bar**, at every width: at most 1 % of the pixels differ after
alignment, height within 5 %, no horizontal overflow, no missing text; and
`cap-probe: PASS`. An error row (blocked, unstable reference, deadline) is
never a verdict: fix the capture and re-run.

- **Reading a flagged page:** the output names the cause; fix every one in
  ONE edit, off an instrument line, never the eye. A detailed instrument runs
  only for a flagged page whose cause is still unknown (`source-fidelity-gate.md`,
  "gate doc", by section).
- **Round cap:** three failed checks per page and width, then
  `check-once.mjs accept` or a rebuild of the block; never iterated past it.
- **No step waits longer than the context cache lives:** a long instrument
  goes through `run-bg.mjs` (`start`, then `wait` in ≤ 100-second slices) —
  never in the foreground, never behind a `sleep`.
- **Capture traps** are the scripts' flags, the same on both sides
  (`--consent`, `--dismiss`, `--locale`); a project copy with hand-edits is a
  defect. The list: gate doc § Hardening rules.

**Interaction parity, per page type:** motion is OBSERVED with
`motion-observe.mjs`, never inferred from classes or CSS; only what fired is
implemented; the build is observed the same way and compared with
`motion-compare.mjs` (it matches by class name: confirm a `MISSING` on both
pages). Record `motion: {observed, implemented, dead[]}` in
`progress.json`.

### Phase 5 — SIBLINGS AND SITE

`reference/direct-build.md` steps 3 and 4: the type's importer over its
pages, one check per type, then the whole roster and rollout's phases D to I
(`reference/handoff-contract.md` § 3, read by section). It ends with
`update-coverage.mjs --gate stardust/replica/gates/check/summary.json` and the
ledger's `rollout I-dashboard end`.

## What replica never does

- **No redesign.** No new palette, type, spacing, composition, motion; a
  change without a register entry is a defect, however tasteful.
- **No content rewriting.** Captured strings are verbatim; placeholders and
  hydration states are replicated as captured, not "fixed".
- **No DOM copying.** Never paste the live DOM or port page-level CSS:
  clean re-authoring is the point.

## Outputs

```
stardust/
├── state.json, direction.md, journal.md   ← core state, the preserve-mode record, the run journal
├── current/                               ← from extract
├── importers/<type>.mjs                   ← capture → document, one per page type
├── replica/
│   ├── inconsistency-register.md          ← the ONLY permitted design deltas
│   ├── breakpoint-map.md                  ← only with --target-breakpoints
│   ├── spec/<slug>-<width>.json           ← the measured source (Phase 3)
│   ├── progress.json                      ← per page type: rounds, gate results, residuals, motion
│   ├── motion/<slug>.json                 ← motion-observe evidence
│   ├── design-debt.json                   ← one-off looks (migration debt)
│   └── gates/                             ← <slug>-<width>/ per round; check/ and check-prototype/ (the verdicts), prototypes-<width>/ and all-<width>/
├── migrated/                              ← records for rollout, written by content-tree.mjs
└── rollout/                               ← from rollout: progress.json (C-deliver units), foundation-freeze.json, foundation-requests.md
design/                                    ← promoted (Phase 2); then follows the code (Phase 5)
```

## References

- `reference/preserve-direction.md` — promotion contract, register schema,
  tokens, contracts and debt.
- `reference/recreation-procedure.md` — Phase 3; `reference/source-fidelity-gate.md`
  — the gate, through the delivery gates and residual logging.
- `reference/direct-build.md` — how pages are built; `reference/check-once.md` —
  when and how they are judged.
- `reference/handoff-contract.md` — Phase 5 contract card.
- `reference/reading-discipline.md`, `reference/first-page-first.md`,
  `reference/extend-pass.md`.
- `../diff/SKILL.md` — the probes replica reuses, the header contract.
- `../migrate/reference/fidelity-tiers.md` — the archetype / sibling model.
