# `personalization-inventory.json` (schema v1) and `report.md`

## Contents

- The file
- Region
- Dispositions
- Criterion → personalize clause
- `proposedSection`
- `report.md`

The file is the hand-off between this skill and the `personalize` skill. Additive changes keep
`schema: "personalization-inventory/v1"`.

## The file

```jsonc
{
  "schema": "personalization-inventory/v1",
  "tool": "detect-personalization",
  "generatedAt": "<ISO>",
  "source": {
    "origin": "https://www.example.com", "pages": [], "probed": [], "skippedByRobots": [],
    "blocked": [{ "page": "/", "client": "curl|browser", "reason": "HTTP/2 stream reset on the first request" }],
    "skippedVisitors": [{ "visitor": "campaign", "reason": "robots.txt disallows /*?*" }]
  },
  "visitors": ["base", "base-2", "mobile", "consent", "returning", "campaign", "search-referrer", "language", "vendor-off"],  // the ones that ran; [] when blocked
  "site": {
    "vendors": [{ "id": "adobe-web-sdk", "name": "…", "kind": "personalization", "pages": [], "signals": ["script alloy.min.js", "decision /ee/v1/interact"] }],
    "consentPlatform": "onetrust",          // null: none found; "unknown": nothing could be loaded
    "serverSignals": [{ "page": "/", "signal": "vary: cookie" }]
  },
  "regions": [],                          // below
  "findings": [{ "page": "/", "kind": "vendor-present|vendor-scope|server-signal|edge-signal|blocked|page-signal", "detail": "…", "disposition": "needs-owner-input" }],
  "openQuestions": ["…"]
}
```

## Region

| Field | Meaning |
|---|---|
| `id` | `<page>--<slot>`, stable, for example `home--hero` |
| `page`, `selector` | the source page path and a CSS selector of the section or block |
| `sectionId` | the proposed `Personalization` id: `<page>-<role or slot>`, lowercase, digits, `-` or `_`, at most 64 characters, unique on the page |
| `side` | `server` · `edge` · `client` (`reference/probing.md` § Server, edge or client) |
| `mechanism` | `client-vendor` · `custom-js` · `site-rules` (the site's own rule engine, such as MEP manifests, even when a vendor feeds it) · `cms` · `cdn-or-edge` |
| `vendors`, `activity` | the vendors whose decision names the slot; the activity and experience when the decision exposed them |
| `nature` | `personalization` · `experiment` · `rotation` · `recommendation` · `locale` · `time_based` · `session_state` · `ads` · `static` |
| `criterion` | `geo` · `device` · `visitor` · `campaign_param` · `referrer` · `logged_in` · `segment` · `company` · `time` · `random` · `unknown` |
| `observability` | `observed` (you saw the variants) · `inferred` (a vendor decision or the site's rules name the slot, but no variant was seen) · `unobservable-from-here` (only a signal: a server marker, a vendor that loads) |
| `disposition`, `alternatives` | see below |
| `confidence` | `high` · `medium` · `low` (SKILL.md Step 4) |
| `aboveFold` | the region starts within the first 900 px of the `base` load |
| `flags` | `above-the-fold`, `variants-not-equivalent` (a variant says something the default doesn't, a cloaking risk), `late-client-change`, `differs-between-identical-loads`, `cache-unsafe` (varies on the same URL without a matching `Vary`), `whole-page` (a rewrite of the page, sections unknown), `in-nav` (in the header, nav or footer, which EDS loads as fragments: the owner decides where the section lives) |
| `evidence` | short lines: `differs: mobile vs base`, `same in base-2`, `raw HTML differs`, `Web SDK decision, selector #promo, activity 111` |
| `default` | `{ visitor, text, html }`: the `vendor-off` capture for vendor slots, else `base`. `null` when nothing renders for a first visit. `{ "unknown": true }` when every visitor got a variant (a server variant served to all), with an owner question |
| `variants` | `[{ name, visitor, text, html }]`: the **source copy** each variant showed |
| `criteria` | `[{ criterion, clause, variant, visitor, needsInput }]`: one per condition |
| `proposedSection` | for `rules`, `api`, `split` and `target` (below) |

The `html` fields point to `variants/<sectionId>/<name>.html` and `default.html`: the
rendered source DOM of the slot, without its scripts. Convert it to EDS block markup for the
fragments; never publish it as is. Variant names are lowercase slugs and never `default`
(`mobile`, `returning`, `campaign`, `from-search`, `in` for a country).

## Dispositions

The first four are personalize's `Personalization Source` values.

| Disposition | When | What personalize does |
|---|---|---|
| `rules` | a criterion the rules evaluate: geo, device, visitor, param; referrer, time and signed-in as custom audiences | a `rules` section with Rule rows |
| `api` | an opaque segment decided by an engine or a vendor, with no observed axis | an `api` section, with the Rule rows as the written fallback |
| `split` | random assignment by the site's own script, or a vendor experiment the owner chose to restart on EDS | a `split` section with the owner's weights |
| `target` | an Adobe Target / Web SDK slot the owner keeps with Target | a `target` section; the Target user points the offers at the fragments |
| `keep-vendor` | another vendor keeps controlling the slot on EDS | leaves the region alone |
| `recommendation` | algorithmic recommendations | out of scope: the decision API or the vendor's widget |
| `locale` | language or country-site content | i18n, the locale tree: not personalization |
| `noise` | rotation, countdowns, timestamps, ads | nothing |
| `needs-owner-input` | not observable, or the evidence does not settle it | the owner answers first |
| `not-personalized` | no meaningful difference | nothing |

A vendor region with a rule criterion has the alternatives `api` and `target` (Adobe) or
`keep-vendor` (others). The owner chooses. A vendor experiment (random assignment) stays with
its vendor: `target` (Adobe) or `keep-vendor` (others), with the alternative `split`. The
observation doesn't decide who owns it after the migration (`reference/vendors.md`). A `split`
proposal always has a `Personalization Split | <weights>` row: the weights seen are not the
weights set. A scheduled campaign (content that starts or ends
at a date) is `rules` with `audience: <window>`, or published as a content swap; ask the owner.
It isn't noise. When one section mixes observed rules with segments a vendor decides, use one
section: `api` with the observed conditions as its Rule rows (the fallback), or `target` when
Target keeps it.

## Criterion → personalize clause

| Criterion | Clause | Needs input when |
|---|---|---|
| `device` | `device: mobile` | — |
| `visitor` | `visitor: returning` (or `!visitor: returning` for new-visitor content) | — |
| `campaign_param` | `param: utm_campaign=<value>` | the value wasn't the probe's |
| `geo` | `geo: <CC>` | always, unless probed through a proxy for that country |
| `referrer` | `audience: from-search` (a custom audience) | always: the audience function is the site's |
| `logged_in`, `time` | `audience: logged-in`, `audience: <window>` | always |
| `segment`, `company` | `audience: <segment>`, in an `api` section | always |

`needsInput` rows keep their `<…>` values. personalize asks for them before authoring.

## `proposedSection`

```jsonc
{
  "id": "home-hero", "source": "rules", "placement": "existing-section", "needsInput": false,
  "variants": ["/fragments/personalization/home-hero/mobile"],
  "rows": [
    ["Personalization", "home-hero"],
    ["Personalization Variants", "/fragments/personalization/home-hero/mobile"],
    ["Personalization Rule Mobile", "device: mobile"]
  ]
}
```

- Variants are `/fragments/personalization/<sectionId>/<variant>`, one per line in the
  Variants cell.
- `Personalization Source` is left out for `rules`.
- `rules` and `api`: one `Personalization Rule <Variant>` row per condition, most specific
  first. `<Variant>` is the variant name in words, `large-enterprise` → `Large Enterprise`. A second condition for the same variant is `Personalization Rule <Variant> 2`. One
  condition per row; clauses are joined with `&` (AND).
- `split` and `target` have no Rule rows. `target` adds `Personalization Location | <mbox>`
  when the decision named a location other than the section id.
- A slot whose variant copy was not seen (`inferred`) gets one placeholder variant (`offer`,
  or `b` for `split`) and `needsInput: true`. When the site's rules name the segments, use one
  variant per segment, named after it (`edu`), with `audience: edu`: the name is known, so no
  `<…>`. Drop vendor prefixes (`target-edu_pzn` → `edu`), and keep the full name in `evidence`.
- A region token that isn't a country code (`mena`, `apac`, `hk_en`) becomes country codes only
  when the site's own rules define it. Otherwise it is `geo: <mena countries>`, with `needsInput`.
- `placement`: `existing-section` puts the rows on the section that holds the default.
  `new-section`, used when nothing renders for a first visit, means a section with only the
  rows.

## Check

The `personalize` skill sits next to this one in the plugin, and its `section-spec.js` is the
grammar code its runtime, its edge worker and its validator share. Run this from the folder
that holds `personalization-detect/`, with `SKILL` set to the absolute path of this skill's
folder:

```bash
SPEC="$SKILL/../personalize/assets/runtime/scripts/personalization/section-spec.js" node --input-type=module -e '
import { readFileSync } from "node:fs";
const { parseSection } = await import(process.env.SPEC);
const inv = JSON.parse(readFileSync("personalization-detect/personalization-inventory.json", "utf8"));
let bad = 0;
for (const r of inv.regions.filter((x) => x.proposedSection)) {
  const rows = r.proposedSection.rows.filter(([, v]) => !/<[^>]*>/.test(v));   // <…> values wait for the owner
  const spec = parseSection(rows.map(([k, v]) => [`data-${k.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-$/, "")}`, String(v).split("\n").join(", ")]));
  const pending = r.proposedSection.rows.length - rows.length;
  const errors = spec.errors.filter((e) => !(pending && /needs at least one "Personalization Rule/.test(e)));
  r.proposedSection.rows.filter(([, v]) => /<[^>]*[|,][^>]*>/.test(v))
    .forEach(([k, v]) => errors.push(`${k} | ${v}: known values go outside <…> (geo: AE, SA)`));
  if (r.proposedSection.source === "rules") {
    const named = r.proposedSection.rows.filter(([k]) => /^Personalization Rule /.test(k)).map(([k]) => k.slice(21).replace(/ \d+$/, "").toLowerCase().replace(/[^a-z0-9]+/g, "-"));
    spec.variants.filter((v) => !named.includes(v.name)).forEach((v) => errors.push(`variant ${v.name} has no Rule row`));
  }
  if (errors.length) bad += 1;
  console.log(`${errors.length ? "FAIL" : (pending ? "wait" : "ok  ")} ${r.id}${pending ? ` (${pending} row(s) wait for input)` : ""}${errors.map((e) => `\n     ${e}`).join("")}`);
}
process.exit(bad ? 1 : 0);'
```

A row with a `<…>` value is skipped until the owner gives it a value, and its section prints
`wait`. Everything else must parse without errors, and every variant of a `rules` section needs
a Rule row. A country list is `geo: AE, SA`, never `geo: <AE|SA>`. "Everywhere but the US" is
`!geo: US`.

## `report.md`

Keep it short (under 150 lines). It contains:

- a header with the pages scanned, the pages probed, the blocked pages, and the visitors used;
- the vendors (name, kind, pages, strongest signal) and the server and edge signals;
- one region row each: page, selector, side, criterion or nature, disposition, confidence,
  flags;
- the findings without a region, and the owner questions;
- the next step: the hand-off to personalize.
