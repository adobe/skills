# Dynamic parity report

Lives at `stardust/dynamics/parity.json`, written by the implement step, replayed by
`scripts/dynamics-check.mjs` into `stardust/qa/dynamics-report.md` (+ `.json`), surfaced by the qa
`dynamics` check and the rollout report. It sits next to the pixel gate and answers "what does the
site *do* now?".

## Schema

```json
{
  "_provenance": { "writtenBy": "stardust:dynamics", "writtenAt": "<iso>" },
  "method": "one line: how features were fed / built",
  "fixed": [ { "value": "2.7k shares", "on": "/path", "source": "where the live page gets it" } ],
  "leftOut": [ { "service": "a name or address from services.md", "why": "one line for the owner" } ],
  "features": [
    {
      "id": "contact-modal", "feature": "contact modal", "class": "M", "pages": 49,
      "disposition": "rebuild-native", "reproducibility": "self",
      "status": "done | interim | scaffolded-awaiting-owner | decided-out | pending <phase> | skipped-source-broken",
      "updates": { "source": "nobody | author | <address>", "here": "nobody | author | <address>" },
      "outside": [ { "host": "maps.example.net", "kind": "embedded | data", "owner": "what the owner has to allow, and where", "page": "optional: the service's own page of this content, null = it has none", "noPage": "why", "refusedFiles": [ { "on": "/path", "address": "a silent film's own file, refused to us", "status": 403 } ] } ],
      "verifiedBy": "numbers: dialog 731px; heading; 22 fields; Escape closes",
      "owner": "optional: the exact decision the owner must take",
      "environmentLimit": "optional: what the test network cannot reach, egress region, why it is not a defect",
      "snapshot": "optional: date of the data snapshot the feature runs on",
      "checks": [ { "type": "click-dialog", "path": "/", "trigger": "a[href$='#modal']", "headingIncludes": "…", "minWidth": 700 } ]
    }
  ]
}
```

The cookie question of our own page is answered by the check where it lies over what is pressed: no step for it in the list.

Check types (closed set, all replayable): `fetch-json` · `dom-count` · `click-dialog` · `click-changes` ·
`new-entry` · `by-date` · `search-query` · `form-flow` · `video-plays` · `consent-gate` · `martech` (from the martech contract,
`martech.md`) · `no-page-errors` — fields in the
script header. A feature that works and that none of them can see stays failed, with `"cannotSee": { "test", "why" }`
(replica `SKILL.md`, "Done"). A film whose player takes the machine for a robot is started on the source's page by the
same check: `LOOK ONCE` when it is refused there too. If the player opens there only after a press (cookies, a poster),
name it in the check's `sourceTrigger`; no further run of the check is needed for it. A feature with no checks is listed under "features without checks" with its status
and owner; `decided-out` rows belong there.

`search-query` compares with what the SOURCE showed for the same term, read at detect time and
recorded on the check: `expectCount` (the visible result count — a mismatch FAILS), `expectTitles`
(the top ≤ 3 titles, compared as a set), `expectIncludes` (one known hit), optional
`titleSelector` / `countTolerance`; two results sharing title + text are duplicates and fail.
Example: `{ "type": "search-query", "path": "/search", "term": "bali", "resultSelector":
".search-results li", "expectCount": 3, "expectTitles": ["Bali Escape", "Bali by Bike", "Bali Food
Trail"], "expectIncludes": "/tours/bali" }`. A recorded hands-off run's check passed on presence
while the typeahead returned 10 entries for a source answer of 3.

## Rules

1. **Flows, not presence.** A check passes when the user-visible flow completes. "Block rendered",
   "iframe present" or "video element present" is not a pass (`video-plays` asserts playback); an
   empty submission that "succeeded" was the first real defect a replay found. Every feature marked `done`
   or `interim` has a check that uses it (`dynamics-check.mjs --require-operated`): `click-changes` for a carousel,
   tabs, accordion, filter, sort, load more or menu. `dom-count` only supports it. `updates` says what changes the
   feature on the source and here; a feature fed by an address has a `new-entry` or `search-query` check, and one that
   updates itself on the source but is typed here is `interim`, never `done`.
2. **Numbers, not adjectives.** `verifiedBy` carries counts and samples so a regression is diffed,
   not re-discovered.
3. **Secrets to the origin only.** The site token rides a `context.route` filter on the origin host,
   never context-wide headers: a credentialed cross-origin XHR fails the vendor's CORS and the probe
   reports a vendor error real users never see. The replay records **third-party request statuses
   next to every DOM assertion** so a probe-induced failure is distinguishable from a vendor
   restriction.
4. **Environment limits are rows, not failures.** Geo-fenced hand-off targets: fresh context, no
   referer, record the egress region, ask for verification from the right region.
5. **Decided-out is explicit.** Reason + production statement, here and in the inconsistency
   register.
6. **Other hosts by name.** A feature whose code (`embedded`) or data (`data`) comes from another host says so in
   `outside`; without it the feature is rebuilt. `dynamics-check.mjs --require-operated` finds the hosts by itself, fails
   the ones no feature names, and uses such a feature on the preview and on the published host, twice each. A service
   that refuses our address, and serves the source, is the owner's: the feature is not done and stands first in the
   report. The hole on the page is ours: without a visible link in that place to the service's own page of that content
   (`page`, where the address does not name it by an id) the row `service-link` fails. An answer that a cache may keep, with a permission that may not be the same for everyone, passes and "depends on
   the place": the owner reads that some visitors may see it empty. The check does not see a service that gives `*` on request
   only and shows no sign of it. A widget without a link to its service when its data is refused is `REPAIR`: listed, no
   failure. Everything else that does not answer is ours to repair. Nothing may come from the source's own address.
7. **A number that changes is not text.** What the live page changes by itself (a share count, places left) is loaded, or
   it stands in `fixed` and the owner reads that it gets old. The replay compares the frozen looks of each page and fails
   one that is in neither. The page's own text with another number at another width ("Slide 1 of 5") stands there as
   `{ "value", "on", "why": "by width" }` and is only listed. The replay cannot see a number of one digit, one hidden at a width, or a price or date that changes by the day.
8. **Owner decisions by name.** `scaffolded-awaiting-owner` lists the exact decision, so the report
   is honest about what runs.
9. **Re-run after every phase** and before the final report. The check is read-only.
10. **Every service of the live site by name.** `services.mjs` lists what the captured pages ask (`stardust/dynamics/services.md`):
    each is a feature, or a row of `leftOut` with its reason. It names what is missing and fails nothing.
