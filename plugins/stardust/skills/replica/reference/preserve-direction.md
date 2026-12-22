# Preserve direction (mechanical promotion + inconsistency register)

Replica's Phase 2. Replaces the creative direction step (the stardust `direct` skill)
with a mechanical promotion: **the captured current state becomes the target
spec, verbatim.** No divergence roll, no anchor, no Mode A/B, no craft
re-direction. The phase makes exactly zero creative decisions — validated
(H3, UC1-E1): a full replica run needed only measurement-policy calls, never
taste calls.

Why not `direct` at all: `direct` Mode A pins palette + typography but still
re-designs surface; `ia-fidelity: verbatim` freezes IA, not surface. Neither
mode expresses "the target is the current state". Until `direct` grows a
native preserve mode (a recorded round-2 candidate), replica owns this step.

## 1. Promotion contract

Two branches, keyed on one observable fact: does
`stardust/current/design/` exist? (`extract --prep` writes the
descriptive synthesis; a bounded `--single`/`--pages` run does not —
crawl.mjs alone writes only `pages/*.json` (+ the `pages/*.html`
rendered-DOM sidecars), screenshots, and `_crawl-log.json`.) Never mix them: when the `--prep` artifacts exist,
promotion is verbatim and synthesis is forbidden. **Exception:** first page first's Track A always takes § 1a,
whatever `current/design/` holds (`first-page-first.md`).

### Full-prep branch — verbatim promotion

Copy the folder `stardust/current/design/` (written by extract) to
`design/` at the project root (read by downstream), byte for byte: `DESIGN.md`, `PRODUCT.md`,
`context.json`, `tokens/`, `components/`, then the root links (`ln -sfn design/DESIGN.md DESIGN.md && ln -sfn design/PRODUCT.md PRODUCT.md`; impeccable
reads only the root). `design/`, `DESIGN.md`, `PRODUCT.md` are listed in `.hlxignore`, so they are never
served; `design-validate.mjs design` exits 0.

Rules:

- **Verbatim means verbatim.** Do not "clean up", normalize, or fill gaps in
  the promoted files. A gap in the captured spec is a gap the recreation
  phase resolves from the source CSS (recreation-procedure.md), not
  something to invent at promotion time. Two layers are later re-derived
  from the delivered code, never edited by hand (§ 5): `tokens/` (with the
  front matter regenerated from it) and the contracts of the blocks built.
  The prose (DESIGN.md body, PRODUCT.md) and `context.json` stay as promoted.
- **No per-variant folders.** Replica has one target: the current state. Never
  write `stardust/candidates/` — its presence would trigger prototype's
  multi-variant machinery.
- **Refresh rule.** If extract re-runs (e.g. `--refresh <slug>` after a
  source-site change), re-promote. The promoted spec must never be older
  than `stardust/current/`. Once code exists, re-promotion copies all but
  `tokens/` and the built blocks' contracts (the code is their origin), then
  re-runs `design-tokens.mjs front-matter` and the validator.
- **No direction data in `design/`:** the target breakpoints (§ 4) live in
  `stardust/replica/sizing.json`.

### 1a. Bounded promotion branch (`--single` / `--pages` entry)

When `current/design/` is absent, there is
nothing to promote verbatim — and the verbatim rule must NOT be "satisfied"
by inventing prose that looks like an extract synthesis. Instead, replica
**synthesizes a minimal descriptive `design/`** from the two sources the
bounded run already has, once Phase 3 has lifted the CSS:

- the single page's captured JSON (`current/pages/<slug>.json` — title,
  metadata, headings, content structure, `customProps`);
- the Phase-3 CSS lift (palette, type ramp, container model, button specs —
  exactly the values `recreation-procedure.md` § CSS lifting produces
  anyway; the spec records them, it never invents beyond them).

Tokens come from the lift (`design-tokens.mjs from-css <the shared canon CSS>
--out design/tokens`, § 5's step, until `styles/styles.css` exists);
`design-tokens.mjs front-matter --name "<site>"` creates `DESIGN.md`; then the
minimal prose of `DESIGN.md` and `PRODUCT.md`, `context.json` with the one page
type, and the validator. Provenance is a body comment below the front matter
of both files (the front matter holds only Stitch keys):

```markdown
<!-- stardust:provenance writtenBy: stardust:replica · mode: bounded-single ·
     synthesizedFrom: stardust/current/pages/<slug>.json, <the lifted CSS file> -->
```

Rules:

- **Descriptive, not creative.** Every value in the synthesized spec traces
  to the captured JSON or a lifted CSS value. A value with no source is a
  fidelity bug, exactly as in recreation.
- **Minimal means minimal.** The spec covers what the single archetype
  needs (palette, type ramp, container, buttons, the page's own structure);
  it does not speculate about page types, module catalogs, or site-wide
  voice — those are `--prep` products.
- **`direction.md` records the branch** (see § 2): downstream skills and a
  later site-scope re-run must be able to tell a `bounded-single` spec from
  a promoted one. When the pilot grows to site scope and Phase 1 re-runs
  with `--prep`, the verbatim promotion REPLACES the synthesized spec
  (the refresh rule's exceptions apply).

## 2. `stardust/direction.md` — the preserve-mode record

Downstream skills use `direction.md`'s existence as "the direction step
happened". Write it with the standard provenance shape:

```markdown
---
_provenance:
  writtenBy: stardust:replica
  writtenAt: <ISO-8601>
  againstInput: <URL>
  readArtifacts:
    - stardust/current/design/
---

# Direction — preserve mode (same-design migration)

Mode: PRESERVE. The target spec is the captured current state of <URL>,
promoted verbatim (no direct invocation, no creative decisions).

Promoted: stardust/current/design/ → design/ (at <ISO-8601>).

Permitted deltas: ONLY the entries of stardust/replica/inconsistency-register.md
(<N> entries / empty — pure replica).

Fidelity: ia verbatim · design verbatim · content verbatim.
```

With `--target-breakpoints`, append one line: `Breakpoints: target <list>
(stardust/replica/breakpoint-map.md).`

On the bounded branch (§ 1a), the `Promoted:` line instead reads
`Synthesized (bounded-single): current/pages/<slug>.json + Phase-3 CSS lift
→ design/ (at <ISO-8601>)` and the register
statement is unchanged — the branch changes where the spec came from, never
what is allowed to diverge from it.

## 3. The inconsistency register

`stardust/replica/inconsistency-register.md` — the ONLY permitted design
deltas; the "almost" in almost-pixel-perfect. Everything not listed here is
frozen. The register exists so the improvement scope is an explicit,
reviewable artifact instead of a per-section judgment call during recreation.

**Sources (both optional):**

1. **Design findings from the stardust `audit` skill.** Run audit only when the user wants
   improvement candidates surfaced. Consume
   `stardust/audit/<domain-slug>/audit.json` design findings; each adopted
   finding becomes one register entry citing the finding ID. Adopt
   selectively — an audit finding is a *candidate*, not an automatic entry;
   the user (or hands-off policy: adopt none) decides.
2. **User-supplied items** (`--register <file>` or named in chat). Each must
   still be evidenced before it enters the register: capture the
   inconsistency (screenshot crop, measured values) first.

**Empty register = pure replica.** Valid, common, and the default when the
user asked only to re-platform. A valid empty register is the header plus
the freeze statement — this template, verbatim:

```markdown
# Inconsistency register — <site> replica

No entries — pure replica. Everything not listed here is frozen; any design
delta found by the gate is a defect, not an improvement.
```

### Entry schema

One entry per inconsistency. Every field is mandatory:

```markdown
## R-<nn> — <one-line title>

- **Evidence:** <captured proof: screenshot path / measured values /
  audit finding ID. e.g. "footer link color #7a7a7a on #333 = 2.6:1
  contrast (audit finding D-04; capture/crop-footer.png)">
- **Finding:** <what is inconsistent, in the site's own terms — an
  internal inconsistency or a defect, never a taste preference>
- **Minimal change:** <the smallest change that resolves it. e.g.
  "lift footer link color to #9e9e9e (4.5:1); no other footer change">
- **Status:** applied | deferred
- **Where:** <page types / sections affected>
```

A reference substitution (gate doc § Hardening rule 13) adds one field,
`- **Reference substitution:** <alternate URL> for <inventory URL>: <which
rendering, the first-viewport comparison, the user's acceptance>`;
`reference-url.mjs` reads both URLs from it.

Rules:

- **Findings are inconsistencies, not preferences.** "The two card grids use
  different gutters (24px vs 28px) with no responsive cause" qualifies.
  "The hero would look better with more whitespace" does not — that is a
  redesign item; refuse it or send the user to the core pipeline.
- **Minimal change only.** The change resolves the named inconsistency and
  nothing else. If resolving it forces a second change, that second change
  is its own entry.
- **`applied` vs `deferred`:** `applied` entries are exempted zones in the
  source-fidelity gate — the expected delta is documented per entry so a
  gate flag over that zone is *justified*, not a defect. `deferred` entries
  change nothing in this run; they ride along as a handover list.
- **The register is append-only during recreation.** A new inconsistency
  discovered mid-recreation gets an entry (usually `deferred`) — it never
  gets silently fixed.

### Gate interaction

Each `applied` entry adds one expected, bounded delta. When a gate probe
flags inside an applied entry's zone, cross-reference the entry ID in the
gate log and mark the flag justified. When the pixel diff in that zone
exceeds what the minimal change explains, the entry leaked — the recreation
changed more than registered; fix the leak, not the register.


## 4. Target breakpoints (`--target-breakpoints` only)

Absent flag → skipped; source breakpoints kept. Present → done here,
before Phase 3 and C0 author any CSS, so `deploy` only converts target steps:

1. **Persist** the list as `target` (px integers, ascending) in
   `stardust/replica/sizing.json`. The content cap (`containerMaxWidth`,
   `caps[]`) beside it is a separate concern and never changes.
2. **Inventory** the source's switch points: fetch the live stylesheets now
   (Phase 3 lifts from the same files), then
   `node stardust/scripts/replica/breakpoint-lint.mjs --inventory <css dir>`
   — one row per switch width; a complementary 1px pair is one row.
3. **Map** each row in `stardust/replica/breakpoint-map.md`:

   | Source px | Layout switch it drives | Target step | Reason |
   |---|---|---|---|

   - By **intent**, never nearest number: name the tier the switch belongs
     to (mobile / tablet / desktop) and take that tier's step.
     Desktop-chrome and listing switches typically land on the middle step.
   - Output is mobile-first `min-width` (`width >= N`); `max-width` rules are
     rewritten, rules that collapse onto one step merge, redundant ones drop.
   - Reused library or boilerplate blocks are not mapped — the lint checks
     them against the target set.
4. **Seed ONE register entry**, status `applied`: "Layout tiers switch at the
   target breakpoints <list> instead of the source's <list>". Evidence = the
   map + one strip at a shifted-band width from the gate's own captures:
   `crop-compare.mjs <source.png> <build.png> --strip <out.png>` (`--c` adds
   the after column on a retrofit: source | before | after). The customer
   approves the image, not a pass count. Tier-shift gate failures log
   against this entry; no other breakpoint entry is added.

**Retrofit** (a site already delivered on source breakpoints): the same
four steps on the existing code, then rewrite the CSS and JS, lint to 0, and
re-gate the before and after builds on the same harness, the same day, at
the same widths. State the cost first: a recorded retrofit moved about 250
rules quickly, then re-gated about 105 pages × 6 widths × 2 builds overnight
against a live CDN, with several retry rounds.

## 5. The design context follows the code (tokens, contracts, debt, drift)

The promoted `design/` describes the source; once replica has code, the code
is the origin of two layers. `D=stardust/scripts/stardust` below.

### Tokens from the lifted CSS — one origin

The first time `styles/styles.css` carries Phase 3's lifted source CSS (C0's
foundation; on first page first, Track A's deploy), its custom properties move
into tokens, losslessly (CSS → tokens → CSS; measured: 0 computed-style
differences on real archetypes), with the foundation they lack derived from
the lift's rules and the census (`design-tokens.mjs --help`). Replica's tokens
are the lift's, not the capture's: `--force` overwrites the promoted `tokens/`.

```bash
node $D/design-tokens.mjs from-css styles/styles.css --computed stardust/current/_computed-styles.json --out design/tokens --force   # --computed only when the census exists
node $D/design-tokens.mjs css          # design/tokens → styles/tokens.css, loaded before styles.css (deploy Step 3)
# delete the :root custom-property blocks (their @media re-declarations too) from styles/styles.css
node $D/design-tokens.mjs front-matter # design/DESIGN.md's token keys, from the tokens; the prose is untouched
node $D/design-validate.mjs design     # exit 0; never skip
```

From here a value changes in `design/tokens/`, never in `styles/tokens.css`
(`skills/stardust/reference/token-contract.md`). The step runs before the foundation commit and freeze;
after fan-out a token change is a foundation request like any `styles/` change.

### Contracts for the project's blocks

Every block replica builds (C0's header and footer, each archetype's and
cluster's new blocks) gets its contract in the same unit, before delivery:

1. `node $D/design-seed.mjs blocks` drafts `design/components/<block>.json`
   (looks from the block CSS's `.<block>.<class>` rules and the `@variants`
   header) and `<block>.md` (`lifecycle: interim`; the rest of the header
   comment under § 2 Rules and reasons). An existing contract is never touched.
2. Fill `anatomy` and `properties` (one author field per authoring row).
3. Shrink the block JS header comment to its first line (block name —
   purpose) plus `Contract: design/components/<block>.json`.
4. `node $D/design-validate.mjs design --new-blocks <block,…>` exits 0.

### One-off looks are migration debt, never a contract look

A look class that only reproduces a one-page deviation of the source (a
sibling-variance delta one page needs, a source inconsistency the register
keeps) is not declared in the contract's `looks`. Register it in
`stardust/replica/design-debt.json`:

```json
{ "looks": [{ "block": "<block>", "class": "<class>", "pages": ["/<path>"], "reason": "<the source deviation it reproduces>" }] }
```

New content may not use a debt class. A look class shared by 3+ blocks is
likely a section style (`.section.<style>`), not a block look (the validator
warns).

### Drift — advisory in replica

After an archetype's blocks pass their gate row (unit `C-archetype`), and once
more at C-final:

```bash
node $D/design-validate.mjs design --drift --content content
```

It warns on a look class the CSS styles that is neither declared nor debt, a
declared look nothing uses, and a debt class on a page the register does not
list. Its warnings are listed in the unit's journal section and rollout's
report — never a gate, and never a reason to change code that passed the
source-fidelity gate: the fix is the contract or the debt register.
