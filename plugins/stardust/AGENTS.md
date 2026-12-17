# Working on the stardust plugin source

Checks: `npm run lint:stardust` from the repo root (CI runs the same), plus the test file of every
script you touch — playwright scripts from a project copy, the plugin tree ships no `node_modules`.

- **Skill prose dilutes attention.** When you add to `skills/**/*.md`, fold something elsewhere —
  duplicated rationale, a twice-told anecdote, a superseded rule — and quote
  `evals/lint/prose-delta.mjs` in the PR. Scripts are the relaxed budget; one shared instrument
  beats three copies.
- **A rule has one home.** State it once, where the agent acts on it (the ENCODE contract, a
  step, an anti-pattern). Every other mention — a reference table, a checklist row, a JSDoc, a
  CHANGELOG entry — is a pointer (`#N`) plus only what that file owns (the enforcement column
  says which lint and which tier, not why). A second telling in a reference file is the first
  thing to fold.
- **No site names anywhere**, evidence included: role names ("a commerce home page") and
  placeholders (`<site>`, `main > div.<cms-list>`). `evals/lint/site-names.mjs` fails otherwise;
  extend its allowlist only with a reason on the line.
- **Every CLI script** answers `--help` before any I/O, runs through a symlink (its main-module
  check compares real paths: `evals/lint/main-guard.mjs`), has one `scripts-index.md` row and a
  `scripts/test/<name>.test.mjs` whose pure part needs no browser; resolve sibling-skill imports
  in both layouts (plugin tree, `stardust/scripts/<skill>/` copy). A pure library (exports only,
  no argv) gets no row and no `--help`: list it in `evals/lint/libraries.mjs` instead.
- **Harness-neutral text**, and docs name only paths that exist (the existing lints).
- **Field learnings** = the rule in the skill doc, with the next deploy-improvement number and
  the numbers it touches, and the anonymised evidence in the description of the pull request.
- **Releases** are made by CI after the merge: the version comes from the title of the pull
  request (`fix` and the like for follow-ups, a patch; `feat` for a new skill or a changed
  contract, a minor), goes into `plugins/stardust/plugin.json`, and the manifests and the
  marketplace entry are built from it. Don't put a version into a pull request, and don't edit
  `CHANGELOG.md`: the release writes its entry, the title of the pull request with a link to it.
  Say in that title what changed for someone who uses the skill.
