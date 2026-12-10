# The deployed leg — a reskin page on its aem.page preview

Phase 5 (e), any donor: what `deploy` made of the page, held to the local reskin page and the donor on
`https://<branch>--<repo>--<org>.aem.page`. It never publishes to aem.live. Bars and command lines: `gates.md` § (e).
Flags, evidence and exit codes: `deployed-gate.mjs --help`.

## When it runs

Only in an aem-boilerplate project: `stardust/runtime-contract.json` (`deploy`'s runtime probe), `head.html` and
`scripts/aem.js` at the repo root. Otherwise `deployed-gate preview` records a skip, exit 0, and every later step is
`not run: skipped`. It also needs a GitHub push right, a DA token for
`deploy-batch` (`da-auth`) and a branch whose host label `<branch>--<repo>--<org>` is at most 63 characters.

## Isolation

DA content is not branch-scoped. Either **`--sandbox`**, a repo of one's own (the safest; waives the rules below,
recorded), or **`--namespace <ns>`** in a shared repo: every path the leg writes starts with `/<ns>/` (the page, `/<ns>/nav`,
`/<ns>/footer`, DA media under `--scope <ns>`), the page's `metadata` block carries `nav` and `footer` rows naming
`/<ns>/nav` and `/<ns>/footer`, and both chrome documents are on the publish roster or the chrome 404s. `preview` enforces
the rows (read from the delivered head) and the path: rules in `deployed-gate.mjs --help`. One new page path in the
site's own repo on its existing chrome (`nav`/`footer` left at `/nav`, `/footer`, no chrome document written) is
`--sandbox`: `--namespace` refuses it for want of the `/<ns>/` path and rows. `--sandbox` waives those checks
(recorded in `preview.json`), so make sure the path is new.

## Recipe

1. **Deploy, preview-only.** `deploy` Steps 1–9 with `stardust/reskin/pages/<slug>.html` (the page Phase 5 gated) as
   the prototype: the content page `content/<ns>/<slug>.html`, in a shared repo both chrome documents, and
   `eds-schema/<slug>.json` (Step 2b, `qa-gate`'s input). The content page is `deploy`'s own conversion of that page's
   `<main>`, no custom converter: one block per `section[data-slot]` in page order, named for its `mapping.json`
   module — `blocks.<module id>`, else the module's EDS block in `donor-modules.md` (`deploy` Step 2,
   [`../../deploy/SKILL.md` § 2](../../deploy/SKILL.md#2-decide-names--reuse--lock-before-writing-any-code)), else the id lower-cased (`mapping-json.md` § `blocks`); a slot with no
   module, or whose module Step 2 makes default content, is default content. What still differs from the source is declared in the delta file. This leg replaces only
   Step 10's automated reconciliation, the reskin page its reference (step 7 keeps the rest).
   `block-roundtrip`'s default `--map` (`section.<name>`, `[data-section]`, `.<name>`) cannot pair a reskin page
   (`.cards` matches the inner grids, `.tabs` the tab row); pass the arguments
   `node stardust/scripts/reskin/stream-render.mjs <slug> --deploy-map` prints — one
   `--map '<block>=section[data-slot="sNN"],…'` per block, its instances in page order. It compares CTA text by
   `textContent`: a block that moves children into wrappers keeps a whitespace text node between them.
   **A design change found in review** (the eyeball, a gate, the preview) is made in `mapping.json` or
   `donor-tokens.json`, then the page re-rendered (`stream-render --register`), re-gated (Phase 5, `reskin-ledger
   record`) and re-deployed — never in the EDS blocks or CSS alone: the reskin page is the reference every sibling
   renders from, and `reskin-preflight` fails deployed evidence whose `codeStamp` no longer matches the code. A
   block or CSS fix that makes EDS match the unchanged reskin page is a fix round (§ The fix budget).
2. **Push the branch, force Code Sync** and poll until an edited block file is served
   (`../../deploy/da-deploy-protocol.md` § Deploy, step 0). The push and step 3's DA write are externally visible:
   confirm each with the user first, naming the repo, the branch and the paths.
3. **Localize the links, then write the documents to DA and preview them, never publish.** A generator carries every
   captured href as the source URL; before every `deploy-batch` (and after any regeneration of a page), run
   `node stardust/scripts/deploy/localize-links.mjs --source-host <source host> --content content --prefix /<ns>`
   (`--prefix` only with `--namespace`: the source page `/x` is served at `/<ns>/x`), then `--check` must exit 0.
   `inherited`'s `internal links` row FAILs a delivered page, nav or footer that still links to the old site. Then:
   `DA_TOKEN=… node skills/deploy/scripts/deploy-batch.mjs --org <o> --repo <r> --branch <b> --content content --paths <paths.txt> --no-publish --force --ledger stardust/.work/reskin/deploy-ledger.json`.
   `<paths.txt>` is a file, one web path per line (the page and both namespaced chrome documents; in a sandbox the
   page), each without extension, like `/<ns>/<slug>`; `--force` because a page already live is skipped; the
   dedicated ledger keeps the run apart from `content/.deploy-ledger.json`. Exit 3 is a token halt: refresh the
   token, re-run the same command; never a FAIL.
4. **`deployed-gate preview`** polls until the preview answers, checks isolation and writes `preview.json`.
5. **The delta file.** Run `deployed-gate content` with none, then write `reskin/deltas/<slug>.json` from what fails,
   one entry per real difference with its why, starting with `"blocking": false`: the text check stays advisory until
   the page's differences are measured. A Figma-only page starts from the file `figma-donor.mjs content` seeded
   (`metadata.absent`); its `content` step runs `figma-text-gate` in place of `dom-equality` (no live source),
   with `text-ops.json` beside the model. On the preview EDS may emit a description or canonical the design has
   none of: move such a key from `metadata.absent` to `metadata.ignore`, with the why in `mapping.md`.
6. **`deployed-gate all` under `run-bg`;** copy `summary.json`'s `ledgerFragment` into the ledger. `all` runs
   **gate (a′) on the preview** as its `coverage` step (`source-coverage.mjs --target <preview-url>` with the page's
   model and `coverage/<slug>.json`; `gates.md` § (a′)), blocking: a breadcrumb or section sidebar that EDS builds as
   page chrome, a feed block that renders client-side, or a rail EDS stacks after the content (S4) exists only here;
   the local page cannot prove it.
7. **Step 10's deployed checks stay mandatory before handoff**, run as `deploy` specifies, not re-built here: the
   desktop and mobile eyeball, the delayed-font/nav CLS probe (CLS < 0.1; `deployed-gate` and `qa-gate` measure settled
   pages) and the header-behavior checks `chrome` (A6) does not cover. Record each result, or `unresolved: <why>`, under
   `gates.step10` with `reskin-ledger.mjs step10` (§ The ledger). An eyeball `pass` is refused while `deployed.chrome` fails.

The preview must be reachable without auth: a protected preview is out of scope. `preview` stops with exit 2 on a
401 or 403 rather than poll, and the gates send no Authorization header. A sandbox repo's preview is public by
default.

## Rails

A slot mapped `"rail"` stays a rail on EDS. Author it as its own section with a section-metadata `style` value
(`section-nav`, `rail`), and lay the page out in the project CSS/JS the way the reskin page does: on `main`
holding that section, a grid at > 900px (the rail column at its `railWidth`, the other sections in a content
column on explicit rows in document order, a band section such as the breadcrumb across both), one column at
≤ 900px in normal flow with the rail per its `railMobile`. A slot mapped `"rail": "top"` is a full-width section
above the content instead: `main` a flex column, the breadcrumb first, the rail next, the rest in document order
(`order`), the authored order unchanged. A heading the reskin page renders `.sr-only` (a sidebar's
"Section navigation") stays visually hidden on EDS (the section style's CSS), its text in the document. Keep every section a direct child of `main` (the joins and parity pair
`main > .section`). Gate (a′) S4 on the preview (`--target <preview url>`) FAILs a rail EDS renders after the
content, which parity cannot see when the reskin page shares the mistake.

## The delta file

`reskin/deltas/<slug>.json` (tracked): the page's declared source → preview differences (`mapping.md`'s Deltas block
declares source → local render changes: `mapping-brief.md` § Deltas block), read by `dom-equality` and
`slot-coverage` through `--deltas`. An invalid file or an unknown key is exit 2, every problem listed.

```json
{
  "version": 1,
  "blocking": false,
  "text": { "allow": [ { "id": "t1", "from": "Contact us", "to": "Contact", "why": "deploy retitled the CTA" } ] },
  "images": "count+alt+width",
  "links": { "localize": { "sourceHost": "src.test" } },
  "metadata": { "ignore": ["canonical", "og:url"], "jsonLd": "count-only", "absent": [] }
}
```

- `version`: required, `1`; any other value, or none, is an invalid file.
- `blocking`: `false` makes a failed check advisory (exit 0, `ADVISORY`); left out it is `true`, as with no file.
- `text.allow`: `id` (unique), `from` and `why` required, `to` defaults to `""`. Each entry replaces its literal
  `from` on the source side (slot text and CTA text), in file order, every occurrence. Only these entries carry a
  `why`: record the why of an `images`, `metadata` or `jsonLd` choice in the page's ledger `residuals[]` (`detail`,
  verdict `accepted`).
- `images`: `"count+alt+width"`, the only mode, replaces the host+path comparison: same count, same alt in order,
  every rendered width above 0. `slot-coverage` attributes images to slots positionally by cumulative count, so an
  image moved across a slot boundary with the order kept, or replaced by one with the same alt, goes undetected; its
  `images total` check counts every visible image in scope, so an image the delivered page adds fails it, and the
  schema cannot declare one.
  `dom-equality`'s image-crop check still runs under it (images pair by order, not src): an EDS block that crops an
  image to another area than the source shows fails on the preview (`gates.md` § Image crop).
- `links.localize.sourceHost`: a bare host; a CTA's href also matches as `deploy` localizes it onto the preview origin.
  `links.localize.prefix` (`/<ns>`): under it too; `content` fills it from `preview.json`'s namespace when absent.
- `metadata`: `ignore` keys (`title`, `description`, `canonical`, `og:…`, `twitter:…`) skip their check, `absent` keys
  must not be carried, `jsonLd` is `"count-only"` (the default: the block count) or `"ignore"`.

Applied entries are reported (a "Declared deltas" section, a `deltas applied:` line); one that matched nothing is
`WARNING unused delta <id>`: stale or aimed at the wrong string, fix or remove it.

## The ledger

`pages.<slug>.gates.deployed`, copied from `summary.json`'s `ledgerFragment`:

```json
{ "regime": "preview", "url": "<preview url>", "content": "PASS", "tokens": "PASS", "parity": "FAIL 1/8",
  "sanity": { "verdict": "PASS", "hard": true }, "inherited": "PASS", "chrome": { "verdict": "PASS", "hard": true, "navDepth": "PASS" },
  "coverage": "PASS", "figma": { "regime": "preview" },
  "codeStamp": "<16 hex>", "invocation": "deployed-gate.mjs all --page <slug> …" }
```

`chrome.navDepth` is `PASS`, `FAIL source N nav groups, delivered M[, K open at load]` (also counted in `parity`),
`n/a: <why>` (no source nav groups, header or content model), `ERROR (exit 124): …` or `not run: …`.

`codeStamp` hashes the project's `blocks/`, `styles/`, `scripts/` and `head.html` as the run starts. Before handoff,
`deployed-gate stamp --page <slug>` prints `current`, or `stale: summary <a>, now <b>` (exit 1): a block or CSS change
after review invalidates the evidence, so re-run the leg (step 6). In a rollout, C-final's applied foundation queue
stales every archetype: re-run `all` on each before `gate-all`. Under the freeze, `all` queues a tokens or header /
footer / nav-depth FAIL in `foundation-requests.md` itself: never a residual the agent accepts.

The test hook `DEPLOY_VERIFY_ORIGIN` is recorded as `originOverride: { env, origin }` in `preview.json`, `summary.json` and
the fragment.

Step 7's results go beside the fragment, in `pages.<slug>.gates.step10`, written by
`node stardust/scripts/reskin/reskin-ledger.mjs step10 <slug> --eyeball pass|fail --cls <n> --header pass|fail|"n/a: <why>" [--note "…"] [--by <who>]`
(`--header-toggle` is an alias of `--header`), e.g.
`{ "eyeball": "pass", "cls": "0.04", "header": "n/a: no header contract", "verdict": "PASS", "note": null, "by": "user", "at": "…" }`.
A check not run is `unresolved: <why>` (any of the three): the verdict is NOT-RUN and the command adds a
`residuals[]` entry on `step10` (`needs-owner`, `source: "step10"`), which a later `step10` with nothing unresolved
removes. `verdict` is FAIL on an eyeball `fail`, a CLS ≥ 0.1 or a header `fail`, else NOT-RUN on an unresolved check,
else PASS; like any gate it blocks the predicate unless PASS or covered by a residual accepted `--by user`. An agent
(any `--by` but `user`, or none in a hands-off run) cannot pass `--header` (`pass` or `n/a`) unless `gates.deployed`
shows the chrome measured and PASS; a header it could not check is `unresolved: <why>`, left for the user. Each call counts `attempts`; a hands-off
run that still fails after the second may record a `step10` residual `--verdict fallback` (gates.md § Fallback ladder). `record` keeps an
existing `gates.step10` (it is entered, never read from a report).

A value is `PASS`, `PASS (n/a: <checks>)` (passed, those checks not measured; the reasons are in `summary.json`'s
`steps.<step>.detail`), `FAIL k/n`, `FAIL stalled decoration: <what>` (a gate stalled on the preview's decoration and
measured nothing: the step fails and the run goes on, `sanity` records its own hard decoration FAIL),
`ADVISORY <gates> (deltas.blocking false)`, `not run: <why>` or
`ERROR (exit N): <why>`; `figma` is figma-gate's own fragment, or one of those (`not run: no figma checks`).
`invocation` is the exact argument list. A residual's `class` is
`deployed.content`, `.tokens`, `.parity`, `.sanity`, `.inherited`, `.chrome` or `.coverage` (M2b's are `figma.*`; a font declared
but not served — `tokens`' `font.unserved` line or an UNSERVED ramp result — has the cause `font.unserved`, gates.md
§ Unserved donor font); a `deployed.sanity` or `deployed.chrome` residual is never `accepted`, and a header or footer
one (`step10.header`, …) only with `--by <owner>`, never an agent's name (`reskin-ledger.mjs` refuses; a hands-off run
records `needs-owner`).

## The fix budget

Two reconcile rounds per family on the preview: content (`content`, `inherited`), design (`tokens`, `parity`,
`sanity`, `chrome`), Figma fidelity. A round costs a push, a Code Sync, a re-preview and a propagation poll, so a fix re-runs
only what it can move; what still fails afterwards is logged as a residual.

| Fix | Re-run |
|---|---|
| CSS or block | push, Code Sync, then `parity`, `tokens`, `sanity`, `chrome`, `figma` |
| content page | `deploy-batch`, then `content`, `inherited`, `figma` |

Each step is `deployed-gate <step> --page <slug>`; `figma` is `node stardust/scripts/reskin/figma-gate.mjs all --page <slug> --url <preview url>
--target preview --reskin stardust/reskin/pages/<slug>.html`, where
`<preview url>` is `preview.json`'s `url` (it needs `figma-checks/<slug>.json`; `deployed-gate all` runs it too).

The matrix is for iterating: close each round with one `deployed-gate all` (step 6); a single step's verdict is never what
the ledger records.
A fix counts only once served: `curl --compressed <css url> | grep <marker>` finds it on the preview. A run with no
verdict (exit 124, or an instrument that did not run) does not count: re-run once; the same 124 twice is a
`needs-owner` residual; exit 3 is neither a FAIL nor an iteration.

## Defaults

- **Base CSS.** `node stardust/scripts/reskin/foundation-css.mjs` writes the rules `tokens` asserts from the sheet into
  `styles/styles.css` (one marked block, last); fix the sheet and re-run it, never the rules by hand.
- **Fonts.** A Figma donor supplies no font files, so nothing is metric-matched: `<brand>-fallback` is the token's
  second family at `size-adjust: 100%`, unless the user supplies files (`deploy`'s own rule). `tokens` compares a
  `--*family*` token on its first family, so `--body-font-family` may carry the rendered stack
  (`"<Brand>", "<brand>-fallback", <generic>`). "Font not served" is a
  declared difference, never a failure, and never a silent pass: `tokens` compares the first family and prints an
  `ADVISORY tokens font.unserved` line when the preview renders it from a fallback, the Figma ramp makes it `UNSERVED`
  and the pixel check records `served: false`; each is a `font.unserved` residual (`gates.md` § Unserved donor font).
