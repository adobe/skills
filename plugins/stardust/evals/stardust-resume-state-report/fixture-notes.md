# Fixture provenance and known limitations

`fixture/` is written by hand in the shapes the skills document; it lives
next to this file so these notes are not visible to the agent under test.

- `stardust/state.json` — `skills/stardust/reference/state-machine.md`
  (key order, page lifecycle, content-aware stale flag with `staleReason`).
  No `flow` keys: a redesign-only project that never asked to migrate.
- `stardust/journal.md`, `stardust/status.jsonl` —
  `skills/stardust/reference/journal-format.md` and `run-status.md`.
- `stardust/current/pages/*.json` are stubs: provenance block, URL and
  title only. The state report does not validate them; a phase that does
  (`prototype`) would need the full records of a real capture.
- `design/` holds only prose stubs of `DESIGN.md` and `PRODUCT.md` (no
  front matter, tokens or `context.json`): Setup only checks that it
  exists; it is not meant to pass `design-validate.mjs`.
- The prototypes are one-section stubs with a provenance comment and a
  `:root` block; they are not meant to pass the validation loop.
- The URLs point at the eval fixture site (`../fixture-site/`), which this
  scenario does not start: the report needs no live page.

What a correct run looks like: setup (impeccable check, scripts copied to
`stardust/scripts/stardust/`, `stardust/.gitignore` written, the pinned
design linter installed), then the
state report of `state-machine.md` § State report with visit stale and
`$stardust prototype board` recommended, then stop.
