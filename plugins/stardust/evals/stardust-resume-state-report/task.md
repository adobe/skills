# Eval: resuming a redesign — the state report

## Setup

A redesign project picked up in a new session: no migration, no `flow`
key. The fixture is the project directory.

- `stardust/state.json`: three pages of a small store site — `home`
  `approved`, `visit` `prototyped` and stale (the direction changed after it
  was prototyped), `board` `directed` with no prototype.
- `stardust/direction.md`, `stardust/journal.md` (two entries),
  `stardust/status.jsonl`, `stardust/current/pages/*.json`, the two
  prototypes, and the target `PRODUCT.md` / `DESIGN.md` at the root.
- No `stardust/.gitignore` and no `stardust/scripts/`: the setup steps that
  write them have not run in this project yet. Not a git repository.
- Impeccable installed.

## User prompt

"$stardust"
