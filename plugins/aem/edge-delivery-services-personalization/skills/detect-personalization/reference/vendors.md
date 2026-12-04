# Vendors, decisions and server-side markers

`assets/signatures.json` lists the vendors' fingerprints as regexes and CSS selectors. Match
them against the script `src`s, the inline script text, the request URLs, the cookie names, the
DOM and the `window` globals. The file is large: read it through `jq`, for example
`jq -r '.vendors[] | [.id, .kind, (.hosts // [] | join(" "))] | @tsv'`, never in full.
`utilityHosts` is matched against the host and path of a request. Its `prehiding`, `headers` and `dataLayerKeys` lists are the
cross-vendor signals. `utilityHosts` are third parties that are never personalization. Any
other unknown third-party host that answers JSON on every load is worth a look at its request
path, though not at its payload's personal data.

A vendor that loads is not yet a personalized region. A **decision** names what it changed, and
reading the decision is what ties a slot to a vendor and an activity.

## Reading decisions

`scripts/probe.mjs` saves the decision responses as `<visitor>-decision-<n>.json`
(`reference/probing.md` § Client-side). Read only the
fields below with `jq`:

| Vendor | Request | Where the decision is | Slot | Activity / experience |
|---|---|---|---|---|
| Adobe Target, at.js 2 | `POST …/rest/v1/delivery` (`*.tt.omtrdc.net` or a first-party CNAME) | `execute.pageLoad.options[]`, `execute.mboxes[].options[]`, `prefetch.views[].options[]` | `content[].selector` for `type: actions`. An mbox `name` with `type: html` or `json` is a code-based location | `responseTokens["activity.name"]`, `["activity.id"]`, `["experience.name"]` (only when the account exposes the tokens) |
| Adobe Web SDK (Target or AJO) | `POST` to a path ending `/v1/interact`: `edge.adobedc.net/ee/[region/]v1/interact`, or a first-party CNAME path such as `/experienceedge/<region>/v1/interact` | `handle[]` with `type == "personalization:decisions"` → `payload[]` | `items[].data.selector` for the `dom-action` schema. For `html-content-item` / `json-content-item`, the `scope` names the location | `scopeDetails.decisionProvider` (`TGT`, `AJO`), `scopeDetails.activity.id`, `scopeDetails.experience.id` |
| Dynamic Yield | `…/v2/serve/user/choose` | `choices[]` → `variations[].payload` | `payload.data.selector`, or the campaign `name` | `choices[].name`, `variations[].id` |
| Optimizely Web | no decision call (the snippet holds the experiments) | `optimizely.get('state').getVariationMap()` and `getCampaignStates({isActive: true})` | the changes are in the snippet; find the slot by diffing | experiment and variation names |
| VWO, AB Tasty, Kameleoon | none | read-only `state` expressions in `signatures.json` | by diffing | from the state |
| Target scope with no selector, an mbox, `__view__` with JSON | | | **no slot**: a code-based or JSON offer, which the site's code renders | report it as a `vendor-scope` finding |

The Web SDK decisions in one line:

```bash
jq -r '.handle[]? | select(.type == "personalization:decisions") | .payload[] |
  [.scope, .scopeDetails.decisionProvider, .scopeDetails.activity.id, .scopeDetails.experience.id,
   ([.items[]?.data.selector // empty] | join(" ")), ([.items[]?.schema | split("/") | last] | join(" "))] | @tsv' decision.json
```

Hints of random assignment:

- two identical loads (`base`, `base-2`) get different experiences of the same activity;
- Target's `trafficType`, an `experiment` in the activity type, or Optimizely or VWO, whose
  activities are experiments unless the audience says otherwise.

That is an experiment the vendor runs, and it stays the vendor's: `target` for an Adobe
activity, `keep-vendor` for another vendor, with `split` in `alternatives`. Two experiences
seen don't give the traffic weights or keep the visitors' assignments, so a local `split` is a
new experiment that restarts the test. Propose it only when the owner chooses it and gives the
weights, and say that it restarts.

Activity names are the customer's. Record them in the inventory as evidence. Never put them
into `assets/signatures.json` or any shared file.

## Site-owned rule engines

Some sites decide on the client with their own rules, and vendors only feed them. Blocking the
vendors then changes nothing; blocking the engine's files exposes the authored default.

| Engine | Signals | Rules live in | Block for the default |
|---|---|---|---|
| Adobe Milo MEP (manifest personalization, adobe.com and other Milo sites) | `<meta name="personalization">`, `<meta name="target">`, `mepgeolocation` and `*_manifestnames` metas; Target or Web SDK offers that are JSON with a manifest path | JSON manifests (`…/manifest*.json`, often under `/fragments/` or `/promos/`): one row per action with visitor columns: `countryIP(…)`, `phone`, `tablet`, `target-<segment>`, entitlement and time-window columns | the manifest JSON requests (and the JSON offers that point to them) |
| A site's own config | a first-party JSON loaded early whose rows name selectors or fragments with audience, segment or variant columns | that JSON | that JSON |

Read a manifest without printing it whole: keep the rows for this page, and list the columns
that hold a value. Sheet layouts vary, so check the keys first with `jq 'keys'`.

```bash
jq -r --arg page "/creativecloud.html" '(.data // .experiences.data // [])[]
  | select((.["page filter"] // .pageFilter // "") as $f | $f == "" or ($page | test($f | gsub("\\*"; ".*"))))
  | [.action, .selector, ([to_entries[] | select(.value != "" and (.key | IN("action","selector","page filter") | not)) | .key] | join(","))] | @tsv' manifest.json | head -40
```

A manifest's columns are evidence, not a guess: they name each region's criterion and values.
A country list the site's own rules name (`countryIP(AE, SA)`) is a finding with medium
confidence. Write it as `geo: AE, SA` with `needsInput` until it is observed through a proxy or
confirmed. A column named after a segment becomes `audience: <segment>`, or `target` when
Target decides it. A time window becomes `audience: <window>`, a scheduled campaign, not
noise. Record the engine as `mechanism: site-rules`.

## Edge and server variants without text differences

A rewrite to a variant path names the variant even when the visible text barely changes:
`x-matched-path: /en-us/pricing/variant/large-enterprise/…` or `x-middleware-rewrite`. Compare
those headers across the visitors (`reference/probing.md` § Server-side). Variant cookie
**names** set alongside (`*-variant`, `*-returning-user`) name the criterion.

When every visitor gets the same variant, the default is unknown: write `default: { "unknown":
true }` and ask which visitor gets the default. A rewrite of the whole page has no smaller
region: report the page's main region, and ask which sections differ.

## Account-based (ABM) tools

6sense, Demandbase, Clearbit, Mutiny and Marketo RTP look up the visitor's company from the IP.
No visitor in the matrix can be another company. A region counts as theirs only when their
response names it, or when their data-layer keys (industry, company size, account) feed a
change you observed. Otherwise they are `vendor-present` findings, with an owner question:
which pages change by company or industry?

## Server and edge markers

What makes the raw HTML differ before any script runs:

| Marker | Where you see it | Means |
|---|---|---|
| `Vary: Cookie` / `User-Agent` / a geo header (`cf-ipcountry`, `cloudfront-viewer-country`, `x-akamai-edgescape`, `fastly-geo`, `x-country`) | response headers | the origin or CDN varies the HTML by visitor, device or country |
| `Cache-Control: private` or `no-store` on HTML | response headers | per-visitor HTML: personalization, or only session state |
| A `Set-Cookie` named like `segment`, `audience`, `persona`, `cohort`, `variant`, `bucket` or `experience` | response headers (names only) | the origin assigns a segment |
| `<esi:include`, `<!--esi`, `<!--#include virtual=` | raw HTML | ESI/SSI fragments assembled at the CDN or web server, often per visitor |
| Sling Dynamic Include comments, `data-sly`, `/libs/cq/personalization/`, `ContextHub`, `CQ_Analytics`, `data-cq-targeting` | raw HTML | AEM 6.x / AEM Sites targeting: ContextHub segments decide on the client, and SDI includes are rendered on the server |
| `x-matched-path`, `x-middleware-rewrite`, `x-vercel-*`, `x-nf-edge-functions`, `server-timing` entries named after edge functions, `cf-worker` | response headers | Next.js middleware, or Vercel, Netlify or Cloudflare edge functions: possible edge personalization. Compare them across the visitors |
| `server-timing: geo; desc=<CC>` or a geo meta tag in the HTML | response headers, the HTML | the CDN tells the page the country, so geo is decided in the browser |
| Sitecore XP (`SC_ANALYTICS_GLOBAL_COOKIE`, `/sitecore/api/`), HubSpot smart content (`hs_cos_wrapper_type_smart`), Uniform (`__UNIFORM_CONTEXT__`) | cookie names, the HTML | rules evaluated by the CMS on the server or at the edge |
| Segment keys in a data layer (`digitalData`, `adobeDataLayer`, `dataLayer`, `utag_data`) | raw HTML or `window` | segments are computed somewhere, so ask where |

A server-side rule whose visitor is not in the matrix (a CRM segment, a logged-in account, a
Sitecore pattern card) does not change any capture here. The markers above are then the only
evidence: report them as findings with an owner question.
