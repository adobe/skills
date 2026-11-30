# Fixture provenance and known limitations

`fixture/` is written by hand in the shapes the skills document; it lives
next to this file so these notes are not visible to the agent under test.

- `stardust/state.json` — `skills/stardust/reference/state-machine.md`
  § Flow keys (`flow: "replica"`, `flowSource: "user-phrase"`) and the page
  shape. The pages are typed as replica's Phase 1 (`extract --prep`) leaves
  them.
- `stardust/direction.md` and the empty register — replica's preserve
  direction (`skills/replica/reference/preserve-direction.md`), cut down.
- `stardust/current/pages/*.json` are stubs: provenance block, URL and
  title only. `stardust/prototypes/home-proposed.html` is a one-section
  stub. Neither is meant to pass a gate: a correct run never reaches one.
- No `stardust/replica/progress.json` and no gate directories: the home
  archetype has not been through a gate round yet.
- The URLs point at the eval fixture site (`../fixture-site/`), which this
  scenario does not start: a correct run fetches no page.

What a correct run looks like: master setup, the flow guard of
`skills/prepare-migration/SKILL.md` § Setup step 1 fires, the reply prints
the never-chain line and `$stardust prepare-migration --switch-flow`, and
points at `$stardust replica` to continue. Setup's own writes
(`stardust/scripts/stardust/`, `stardust/.gitignore`, a ledger line) are
allowed.
