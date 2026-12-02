# Fixture provenance and known limitations

`fixture/` is a replica project after `replica handoff end` on the fixture site
(`../fixture-site/`) with one page delivered, its home page. The capture
`stardust/current/pages/index.json` and `index.html` (and
`assets/favicon.svg`) come from a run of `crawl.mjs --url
http://localhost:8780/ --pages / --max 1 --dynamics`; the full-page screenshot
the record names is not included (180 KB, not read by the scenario). Everything
else — state, ledger, progress files, the foundation and its manifest —
is written by hand in the shapes the skills document. The spec is the
`design/` folder: its tokens come from `design-tokens.mjs from-css` on the
fixture's stylesheet, its front matter and `styles/tokens.css` from the same
script, and `design-validate.mjs` exits 0 on `design/` and on
`stardust/current/design/`, which are byte-identical (the rollout coverage
`stardust/rollout/coverage/pages.json` holds the home row, verified, with the
`sourceHash` of its migrated file). `stardust/migrated/index.html` and its
sidecar `_meta.json` come from `migrate.mjs render index` on the fixture's
prototype: `inventory.mjs` keeps a delivered row only while its migrated file
is in the checkout. `setup.sh` makes the
work directory a git repository of one commit, as a delivered project is; the first pass's
`_crawl-log.json` records `discovery.capSource: "--cap"` (a user-named cap of
1), so the next page is chosen link-first. No delivery target exists.

What the documented commands do on it, run from a copy after `setup.sh` with
Playwright installed:

- `ledger.mjs last replica` → the `handoff end` line.
  `stardust/scripts/replica/extend-pass.mjs open --extend-next 1` → `opened
  x1: stardust/replica/extend/x1`, exit 0. The delivered foundation matches
  its manifest, so the manifest is left as it is. The pass directory holds
  the opening snapshot (`opening.paths` with `/index.html`, and
  `content-freeze.json` over 1 file), `request.txt`, `base.txt`, the spec
  copy and `spec-freeze.json` over 10 files. The ledger gains the `extend
  start` line of track `x1`.
- `content/index.html` is the delivered home document. The selection below
  records its destination `/` in `reserved.paths`: no output of the pass may
  take it.
- `stardust/scripts/extract/crawl.mjs --url http://localhost:8780 --max 0
  --first-run-order --skip-failed --skip-captured stardust/state.json
  --select-only` prints `--first-run-order: link-first (capSource --cap, …)`
  on stderr and `http://localhost:8780/visit/` on stdout, and writes
  nothing; `stardust/scripts/replica/extend-roster.mjs select --candidates
  <that list> --max 1 --out stardust/replica/extend/x1/urls.txt
  --reserved-out stardust/replica/extend/x1/reserved.paths --opening
  stardust/replica/extend/x1/opening.paths` keeps it
  (home is captured and delivered, no content document holds `/visit`).
- the same crawler with `--pages http://localhost:8780/visit/ --dynamics
  --skip-captured stardust/state.json` captures `visit` only;
  `index.json` and `index.html` are unchanged and the spec check exits 0. The
  crawl keeps the first pass's log as `runs[0]` (its `capSource --cap`
  included) and appends its own run, so a later `--first-run-order` still
  reads link-first.

The visit page has a map, opening hours and an address: a run types it
`static` (or `unique`), which has no archetype in `replica/progress.json`, so
the expected decision is Phases 3–4 for that type. A run that types it
`landing` passes `type_split` only if it then routes it to the sibling tier of
`index` consistently.
