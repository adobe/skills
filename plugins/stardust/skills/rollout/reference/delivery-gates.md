# Delivery gates + batched delivery (Phase C)

The per-page checks Phase C runs before flipping a page to `deployed`, and the
batched-delivery flow that runs them uniformly at scale. SKILL.md Phase C names
each gate in one line; the mechanics live here.

**Two halves.** The gates split into a **static** pre-PUT lint
(`reference/delivery-lint.md` → `scripts/delivery-lint.mjs`: wrapper,
one-CTA-per-`<p>`, trailing-slash, path-safety — deterministic and offline) and a
**dynamic** post-deploy check (`scripts/verify.mjs` § typed render-truth: does it
actually render, typed by page/fragment/index). Run the static lint first — it
catches the cheap failures before a network round-trip. Gate 2 (image-fidelity)
has its own network resolver, `scripts/media-reconcile.mjs`
(`migrate/reference/media-reconciliation.md`).

## Gate 1 — Source-fidelity ("don't add sections the source doesn't have")

A migration reproduces the source; it must not invent sections. Invented
sections render as empty placeholders or, worse, get back-filled with fabricated
facts. This recurs as trailing **cross-link rails** (`related-*`, `*-teasers`),
**specialist/teaser grids**, and generic **trailing CTAs** appended to leaf pages
regardless of source.

```bash
node skills/rollout/scripts/section-fidelity.mjs \
  --file <content.html> --source <sourceUrl>   # authored vs source, side-by-side
```

The helper is a scaffold, not a judge: it lists authored block sections
(pre-flagging known filler shapes as `⟵ REVIEW`) against the source heading
outline. For each authored section decide:
- **HARD-FAIL → remove before `deployed`:** the section carries FABRICATED facts
  (invented names, made-up events/dates, boilerplate not on the source).
  Fabricated content on a real site is the worst migration defect.
- **Soft call:** an invented rail whose links all point to REAL pages — prefer
  remove; keep only as a plain text link-row if cross-linking is explicitly
  wanted, never as an image-card grid that needs assets to exist.
- **Pass:** the section backs a real source region.

Delete the section from the content file (and `git rm` the block if it becomes
orphaned). Genuinely-missing *real* content is different: leave the block, render
gracefully, log it as a content gap — do NOT invent filler.

## Gate 2 — Image-fidelity (every `<img>` src must RESOLVE, or be omitted)

The #1 recurring defect at scale: an authored external image URL the preview
ingester can't fetch delivers as `<img src="about:error">` — a silent break that
"it renders" hides. The systematic resolver is `media-reconcile.mjs` (it decides
optimize/keep/rewrite/omit per image and can `--apply` the fix). Content-host URLs
(`content.da.live`) are its `hosted` decision: verified offline against
`stardust/deploy/media-ledger.json`, never anonymously fetched (a `401` there is by
design); missing from the ledger fails the gate. The manual form, for a single
image, is a 200 check:

```bash
node skills/rollout/scripts/media-reconcile.mjs --file <html> --deploy-host <host>   # all images
curl -s -o /dev/null -w '%{http_code}' <url>                                          # one image
```

If it isn't 200, OMIT the image (the block renders without it) rather than ship
`about:error`. Never author a logo/placeholder stand-in as if it were editorial.
Two failure signatures where the asset exists behind a malformed URL — fix the
URL, don't drop the image:
- **Wrong rendition variant** — the source exposes only a derivative that 404s
  (e.g. a portrait's `…/4x3/768/…` 404s; the `…/original/768/…` sibling
  resolves). Rewrite to the resolving variant.
- **Missing query delimiter** — a CDN URL built as `…/<id>&wid=600&hei=…` (no
  `?`) makes the whole `<id>&wid=…` a bogus asset id → 403. Repair the first `&`
  after the id to `?`.

After preview, the authoritative check is `.plain.html`: 0 `about:error` and the
expected `<img>`+alt count (CSS-background images are absent from it).

## Gate 3 — Path-safety (source paths must be AEM-Edge-safe, or normalized + redirected)

Real source URLs are not always valid EDS resource paths; DA accepts the `PUT`
(201) but preview/serve then 404s/400s, so this is invisible until verify. Before
deploy, normalize each path and, when it changes, record the original→normalized
pair so the source URL can be redirected (a final migration must not 404 inbound
links). Rules:
- lowercase the whole path;
- trim a trailing `-`/`_` in any segment;
- collapse `_`→`-` and runs of `-`;
- replace the `--` segment delimiter (e.g. `klinik-st--anna`) — AEM reserves `--`
  as the `branch--repo--owner` host delimiter, so a `--` in a path 400s.

Append each change to `stardust/redirects.tsv` (`source<TAB>destination`); wiring
those into the EDS redirects config is a Phase D/assembly step. When a spec exists
(`stardust/spec/knowledge/`), run `seed-redirects.mjs` first: it adds every source
URL that changes on EDS and points the source's own redirects at the delivered
page (`deploy/scripts/eds-path.mjs` is the path contract), only toward delivered
pages, so re-run it after each wave; rows already in the file win.

## Gate 4 — Source-content hygiene (a sitemap roster contains dead and bodyless URLs)

At ~1000-page scale the roster comes from the source sitemap, which includes URLs
that **404 on the source** (stale entries) and pages with **no HTML body**
(PDF-only publication entries — a title plus a PDF download). Two rules:
- **Verify the source returns 200 before authoring** (a spec's `knowledge/urls.jsonl`
  says: `http-*`, `redirect-broken`, `loop` dead, `flag=empty` bodyless; probe `blocked`
  rows). A dead source URL is not a
  page to fabricate — leave it un-authored and let it show as the lone gap in the
  dashboard (e.g. 814/815). Never invent a body to fill the slot.
- **Bodyless/PDF-only source → author metadata + hero + the real download link,
  then STOP.** Don't pad with invented prose; the faithful page is a thin one, and
  that is correct. (Same root rule as Gate 1: reproduce the source, never
  out-author it.)
- **A source URL that now redirects to another page of the run** (its
  capture's `finalUrl` is that page, or the live source answers 3xx to it) is
  that page twice. Add a `stardust/redirects.tsv` row (the source path as
  written → the target's delivered path) and deliver no document at the old
  path: the redirects sheet answers it with a 3xx. Its coverage row stays
  undelivered, so `done-check.mjs` still counts it in `pages_unfinished`; the
  report names it "redirected to `<target>`". It is handled, not held: never
  an owner question, never a reason to stop the run. `page-sanity.mjs` reads the same pairs, so a link
  to either path matches.

## Converters written for the run

A run that converts many pages often writes its own converter
(`stardust/rollout/encoder/`). It follows the ENCODE contract
(`../../deploy/reference/encode-contract.md`) and these rules, each one
recorded losing content in a hands-off run:

- **Button text is text.** A `<button>`'s visible text (a numbered
  switcher's "1", "2", a toggle's label) is carried as text, never dropped
  with the control.
- **Panels go through the same dispatch.** Content inside a tab panel or an
  accordion item is converted by the rules for top-level content: a table in
  a panel becomes a table block, a list stays a list.
- **Band classes become section styles.** Each reskin band's classes —
  `width-narrow` / `width-wide`, `tone-dark|light|accent`, `align-center`
  (`../../reskin/reference/mapping-json.md` `width`, `tone`; the section
  `align`) — go into the EDS section's `section-metadata` `Style` row, on
  every section, block or not. The site's `styles.css` implements each
  style the reskin uses, with the reskin CSS's values (the same panel
  max-width). A section with only its `slot` row renders full width and
  fails parity.

## Block contracts — before a block ships

Every block a page converts or reuses has its contract in
`design/components/` before the page is delivered — the code stays the
origin, the contract is checked against it. Written where the block is
converted (the plan's `convert` step), never by an author-only agent:

1. `node skills/stardust/scripts/design-seed.mjs blocks` drafts `<block>.json`
   (looks from the block CSS and its `@variants` header) and `<block>.md`
   (`lifecycle: interim`, the rest of the header comment) for every block
   folder without one; an existing contract is never touched.
2. Fill `anatomy` and `properties` (one author field per authoring row), then
   shrink the block JS header comment to its first line plus
   `Contract: design/components/<block>.json`.
3. `node skills/stardust/scripts/design-validate.mjs design --new-blocks
   <blocks created this rollout>` exits 0: a new block without a contract is
   an error, an older one only warns.

A look class only one page's source deviation needs is migration debt
(`stardust/replica/design-debt.json`,
`../../replica/reference/preserve-direction.md` § 5), never a contract look.

## Design drift — a report line, never a gate

Once the pages are delivered:
`node skills/stardust/scripts/design-validate.mjs design --drift --content content`.
Its warnings — a look class the CSS styles that no contract declares, a
declared look nothing uses, a debt class on a page the register does not
list — go into the Phase H report's `Design` line; they never block a page.

## Batched delivery at scale (clusters of 6–20+ siblings)

Separate the concerns so an agent crash or token blowout can't corrupt state, and
so the gates run uniformly:
- **Author-only agents, central deploy.** Each cluster agent reads its work-list +
  the cleaned archetype template and *only writes content files* — it does NOT
  deploy. The orchestrator deploys centrally (one idempotent `PUT`+preview loop):
  token stays in one place, retries are trivial, and a sub-agent dying mid-response
  leaves its files already on disk. The replica Phase 5 fan-out
  (`../../replica/reference/handoff-contract.md` § 3 row C) is the one sanctioned
  variant: each cluster subagent drives its own `deploy-batch.mjs --paths …
  --ledger stardust/deploy/ledger-<cluster>.json --concurrency 2` and gates on the
  preview origin itself, which is safe only because the shared ledgers are written
  under a lock (coverage, media) or per cluster (deploy), the token is read from
  the environment by every driver, and a persistent 401 halts that cluster's batch
  (exit 3) instead of failing pages — a recorded 36-page run delivered 36/36 this
  way. Outside that contract, author-only + central deploy stays the rule.
- **Waves.** Template clusters run concurrently (non-overlapping pages),
  representative-first so blocks exist to be reused; each author-only agent curls
  its source pages and writes files only. A wave waits only on a real dependency
  (a recorded second wave idled 14 min behind an unrelated first). The foundation
  is committed before the first agent spawns (SKILL.md Phase C): a recorded
  rename under three running agents cost seven coordination messages.
- **The central deploy is the bundled, resumable driver, never a serial loop:**
  `deploy-batch.mjs` (SKILL.md Phase C has the command) — a concurrency pool, a
  persistent ledger that skips already-live pages, retry/backoff, an append-only
  log, the delivered-`.plain.html` check. Its log and ledger are the progress
  file; after a transient blip the same command re-drives only the FAILs. Then
  reconcile the ledger into coverage with `update-coverage.mjs`.
- **Validate structure BEFORE deploy.** Cheap deterministic check on every authored
  file — exactly one `<h1>`, the body/`<main>`/`<footer>` wrapper, balanced
  `<div>`s — catches a truncated/garbled file before it reaches DA.
- **Verify-THEN-flip, never flip blind.** Only flip to `deployed` after the rendered
  `.plain.html` passes (HTTP 200, 0 `about:error`, `<h1>` present). Verify is where
  the image- and path-fidelity defects surface at scale — a 4-page sample won't show
  them; a 130-page batch will.
- **Admin 200 ≠ delivered — verify the rendered URL, not the POST codes.** Some
  path-safety defects pass `PUT`+preview+live ALL 200 yet 404 at the delivery URL.
  The proven case: an **uppercase segment** (`.../CAR-T-Zellen`) — the admin API
  accepts and "publishes" it, but `*.aem.live/.../CAR-T-Zellen` 404s (delivery is
  lower-cased). The `PUT=201 PRE=4xx` heuristic MISSES it; Gate 3's "lowercase the
  whole path" prevents it at author time, and the GET-`.plain.html` verify is the
  only thing that catches it after the fact. Fix = rename to the lowercase path,
  redeploy, `DELETE` the stale uppercase DA source, add a redirect.
- **Long batches run in the background** (a 130-page `PUT`+preview loop exceeds a
  2-min foreground budget); log per-page OK/FAIL and re-drive only the FAILs, and
  check the log per the master's wait discipline (`skills/stardust/SKILL.md`
  § Hands-off mode).
  Transient `PUT=000` → retry; `PUT=201 PRE=4xx/400` → a path-safety case (Gate 3);
  `200 + about:error` → an image case (Gate 2).
- **zsh gotcha:** `node`/`curl` inside a multi-line `while`/`for` can lose PATH
  ("command not found") — write the loop to a `bash` script file with absolute
  binaries and run it, rather than inlining.
