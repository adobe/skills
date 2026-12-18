# Run status — `stardust/status.jsonl`

A deterministic progress surface for a stardust run. Every stardust
skill appends one JSON line to `stardust/status.jsonl` at each phase
start and end, so any harness — a Claude Code session, the stardust
app, CI — can tail the run without parsing model output. Progress is
a file contract, not a model milestone.

## Reading progress

From the project root:

```sh
node stardust/scripts/stardust/ledger.mjs tail -n 10
node stardust/scripts/stardust/ledger.mjs last replica
node stardust/scripts/stardust/state.mjs summary
```

`tail` shows recent phase transitions; `last [<skill>]` returns the
latest matching transition as JSON, not the status of every phase.
`state.mjs summary` reports page states. Any other ledger verb exits 2
naming these readers. An event records a start, end or blocker; it does not prove process liveness.

## Line shape

One JSON object per line (JSONL — no wrapping array, no pretty-print):

```json
{ "ts": "2026-07-02T14:03:11Z", "skill": "stardust:migrate", "phase": "render", "event": "start" }
{ "ts": "2026-07-02T14:09:47Z", "skill": "stardust:migrate", "phase": "render", "event": "end", "detail": "12 pages rendered", "artifact": "stardust/migrated/" }
{ "ts": "2026-07-02T14:11:02Z", "skill": "stardust:rollout", "phase": "C-deliver", "event": "blocked", "detail": "DA_TOKEN expired (401) — ledger checkpointed, awaiting re-auth" }
```

| field | required | contents |
|---|---|---|
| `ts` | yes | ISO 8601 timestamp |
| `skill` | yes | the skill writing the line (`stardust:extract`, `stardust:deploy`, …) |
| `phase` | yes | the skill's own phase name, as its SKILL.md names it |
| `event` | yes | `start` \| `end` \| `blocked` |
| `track` | no | the writing track, when two run at once (replica's first page first: `first-page`, `site-scope`); `start`/`end` pair per track |
| `detail` | no | one human-readable line (counts, blocker reason) |
| `artifact` | no | path to the phase's primary output, when one exists |

**Phase names.** A `Phase N — Title` heading uses the title's descriptive
word in lower-case kebab form (`render` for "Phase 2 — Per-page render"); a
`Letter —` or `N.` step heading uses `<Letter or N>-<first word>`
(`C-deliver`, `I-dashboard`, deploy's `1-audit`). The reference list per skill is the `PHASES` table in
`skills/stardust/scripts/ledger.mjs`, which writes the line
(`node skills/stardust/scripts/ledger.mjs <skill> <phase> <start|end|blocked>
[--detail "…"] [--artifact <path>] [--strict]`), writes a known phase in the
table's own form (an alias or a differently-cased name is normalised) and
warns on a name outside the table. Supervising runners key on these strings,
so a skill's final phase must appear exactly as listed.

## Rules

- **Append-only, never rewritten.** A correction is a new line, not an
  edit of history.
- **Absent file = created on first write.** No setup step owns
  creation; the first skill to reach a phase boundary creates it.
- **Failures still emit.** A phase that halts appends
  `event: "blocked"` with the reason in `detail` *before* stopping —
  the ledger never goes silent on the failure path.
- **`NoLivePages:` is terminal.** A `blocked` line whose `detail`
  starts `NoLivePages:` lists page URLs with no live page, each with
  its class. The same request never succeeds: whoever named the URLs
  replaces them.
- **One line per phase start, one per end.** No intermediate spam;
  per-page progress lives in each phase's own ledgers (e.g., rollout's
  `coverage/pages.json`).
- **The `start` line is the FIRST command of a phase** — written
  before any script of the phase runs, never beside `end` once the
  work is done, or a supervisor tailing the ledger sees an idle run
  (`ledger.mjs` keeps the recorded case). `ledger.mjs` warns on an `end` with no open `start` — no earlier `start` for the
  same skill + phase without a later `end` — and refuses it under
  `--strict` (exit 2, nothing written, one stderr line naming the
  missing start command).
- **Every `end` has a journal section.** `ledger.mjs … end` also warns
  when `stardust/journal.md` (beside the ledger) has no `## ` heading
  naming the phase (case-insensitive) — a warning only, never an
  exit-code change; an absent journal is not checked.
- **A script you write uses `browser.mjs`** (`../SKILL.md` § Setup,
  step 7). `ledger.mjs … end` names those written in the phase that
  import `playwright` themselves — a warning only.
- **Harness-agnostic.** Plugin skills must never reference
  harness-specific progress mechanisms (no `emit_milestone`, no
  session APIs). `stardust/status.jsonl` is the only progress
  contract; anything that wants milestones tails this file.

Unlike other stardust artifacts, `status.jsonl` carries no provenance
block — each line is self-describing via `ts` + `skill`, and the
append-only rule replaces the overwrite protection provenance
normally provides.
