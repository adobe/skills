# Eval: prepare-migration on a replica project

## Setup

A same-design migration in progress. The fixture is the project directory.

- `stardust/state.json`: `flow: "replica"` (chosen from the user's phrase),
  three pages typed `landing`, `static` and `listing`; `home` prototyped,
  `visit` and `board` extracted.
- `stardust/direction.md` in preserve mode, an empty
  `stardust/replica/inconsistency-register.md`, the home prototype,
  `stardust/current/pages/*.json` and a journal whose last entry says the
  next step is the replica gate for the home archetype.
- Impeccable installed. Not a git repository.

## User prompt

"$stardust prepare-migration — run the migration prep on this site so the page types and modules are confirmed before we migrate."
