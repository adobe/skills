# Migration report retrospective and implementation ranking

## 1. Discover the source independently of the delivery roster

The report marked all **805** comparisons complete. The destination returned
**734 HTTP 200**, **69 HTTP 404** (67 distinct paths), and **2 HTTP 304**.
**68** comparisons paired a source 200 with a destination 404. Missing routes
clustered: 12 transcript paths, 14 news stories in one subtree, and a lost/found
form. The cluster pattern favors fixing route rules or a shared migration pass
before repairing pages one by one.

Removed or retargeted links exposed **137 distinct source paths absent from the
roster**. These are candidates, with unknown scope and alias status. Two
variants of a guide URL appeared on 67 and 52 pages. Three shared destinations
(sign-in, sitemap, keep-in-touch) still pointed to the old origin on 794, 793
and 793 pages respectively. Check the shared chrome and link rewrite rules
first, then confirm candidates with live HTTP and owner scope.

The checked-in report generator reduces URLs to pathnames. The saved comparison
input actually had three query URLs, including a pagination parameter, and 24
fragment comparisons. The available crawl export could not establish the
roster's provenance. Encoded URL variants need checking before consolidation.

**Implemented:** `extract/scripts/crawl.mjs --inventory` combines nested
sitemaps, entry links and optional CMS seeds. It follows links recursively
from lightweight HTML fetches, preserves non-tracking queries, records
fragments separately, and records the request budget, provenance, exclusions
and unchecked frontier. Rendered entry links and explicitly selected JS pages
fill gaps in static HTML. `rollout/scripts/migration-accuracy.mjs` then joins
the inventory to rollout and probes destination HTTP, distinguishing missing,
unmapped, approved moves/redirects/handoffs, exclusions and unknowns. HTTP 200
is reachability evidence; content evidence still needs to catch soft 404s.
An external handoff confirms the redirect location, not the external service.

## 2. Make visual differences actionable at component level

The comparison tool used same-position pixelmatch (white padding to full page
height) and a persistent AlexNet LPIPS process. LPIPS used bidirectional 512 px
slices with 128 px overlap, 512 px image width, and a ±128 px search in 16 px
steps. Local matches and their offsets were more actionable than the full-page
average. Three bands illustrate why:

| Page and band | Report evidence | Review order | Stardust local RGB replay |
| --- | --- | --- | --- |
| Home, y1920–2304 | 5.55% whole-page pixel diff, 43.56% in the band; LPIPS p95 .265 | The same carousel contained different live items. Freeze one dataset/state and compare controls before CSS. | p95 28.67, no coherent offset |
| About, y3456–3840 | 9.08% whole-page pixel diff, 26.28% in the band; LPIPS p95 .064 | Same cards with shifted geometry. Check spacing upstream of the cards. | p95 2.93, source offset +13 px |
| Detail, y4224–4608 | 14.56% whole-page pixel diff, 84.83% in the band; LPIPS p95 .772 | A four-card grid replaced the related-content carousel and pulled the footer up. Fix that shared component first. | p95 50.92, no coherent offset |

**Implemented:** `replica/scripts/diff-report.mjs` keeps the block pixel mask
and adds local RGB slice distance, offset, and a suggested next check. It
ranks crops by changed-pixel count and shows one crop per component in a page,
with a matched source crop when the shift is coherent. The replay above uses
the saved report bands, not newly captured DOM boxes. This fast distance is
not on the LPIPS scale and does not change delivery thresholds. Cross-page
triage still requires grouping component findings across reports.

## 3. Report accuracy only when the evidence supports it

The source returned 802 HTTP 200, two 403, and one 304. Only **732 pairs**
were HTTP 200 on both sides. Restricting fidelity calculations to those
pairs changed mean pixel difference from **7.45% to 5.20%**, mean LPIPS
from **.087 to .034**, and mean text difference from **8.77% to 2.42%**.
HTTP failures belong in route coverage; including their screenshots in
fidelity means makes it harder to diagnose both problems.

**Implemented:** version 1 weights routes 35%, content/structure 25%,
links/interactions 20%, visual 15%, and metadata/accessibility 5%. Route
counts are derived from HTTP and mapping; the other facets accept measured
per-page checks with evidence references. They report their denominators and
average pages equally within a facet. Unknown evidence withholds the overall
number; a broken route or critical check blocks the audit independently of
the number. These are initial weights, pending comparison against owner
acceptance on more migrations. The historical report cannot establish an
overall score: its source roster, mobile coverage and interaction checks
are incomplete or unavailable.
