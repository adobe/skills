# Probing: the visitor matrix

## Contents

- Visitors
- Server-side (curl)
- Client-side (browser)
- Comparing
- Server, edge or client

Every page is loaded as several visitors. A visitor differs from the one it is compared with in
exactly one attribute, so a difference names its criterion.

## Visitors

| Visitor | Differs by | Compared with | Criterion → clause |
|---|---|---|---|
| `base` | desktop, first visit, consent untouched, `Accept-Language: en-US` | — | — |
| `base-2` | a second, identical `base` load in a new session | `base` | **noise** (subtract it everywhere) |
| `mobile` | mobile UA (and in the browser a 390×844 touch viewport) | `base` | `device: mobile` |
| `consent` | consent banner accepted, then reloaded (browser only) | `base` | a gate, not a criterion |
| `returning` | a new session that keeps the earlier visit's persistent cookies and storage | `base` (curl), `consent` (browser) | `visitor: returning` |
| `campaign` | `?utm_source=newsletter&utm_medium=email&utm_campaign=spring-sale` | `base` | `param: utm_campaign=spring-sale` |
| `search-referrer` | `Referer: https://www.google.com/` | `base` | `audience: from-search` (custom audience) |
| `language` | `Accept-Language: de-DE,de;q=0.9` (and in the browser the `de-DE` locale) | `base` | **locale**: i18n, not personalization |
| `geo-<CC>` | the user's proxy or VPN for country CC | `base` | `geo: CC` |
| `vendor-off` | `base` with the personalization vendors' hosts blocked (browser only) | — | the authored default of vendor slots |

A difference in a visitor that also shows up in `base-2` is noise. A difference that `language`
alone causes is locale content. When a comparison shows a change, load that visitor once more:
a change that does not come back is noise.

## Server-side (curl)

One directory per page under `personalization-detect/evidence/<page>/`. For `base`, use the
desktop Chrome UA with the current stable major version (`Mozilla/5.0 (Macintosh; Intel Mac OS
X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/<major>.0.0.0 Safari/537.36`). Use an
iPhone Safari UA for `mobile`. Every request takes `--max-time 30`, the robots.txt and sitemap
fetches included. A sitemap index lists more sitemaps: take the one for the site's main locale,
not every country's.

```bash
E=personalization-detect/evidence/home; mkdir -p "$E"
fetch() { # fetch <visitor> <url> [curl options…]; fails on a refusal, so the && chain stops
  local v=$1 u=$2 code rc=0 why=; shift 2
  code=$(curl -sS -L --compressed --max-time 30 -A "$UA" -H 'Accept-Language: en-US,en;q=0.9' \
    -D "$E/$v.headers" -o "$E/$v.html" -w '%{http_code}' "$@" "$u") || rc=$?
  # cookie names, never values: also when curl failed after the headers arrived
  [ -f "$E/$v.headers" ] && perl -pi -e 's/^(set-cookie:\s*[^=]+)=.*/$1=…/i' "$E/$v.headers"
  if [ "$rc" != 0 ]; then why="curl error $rc"
  elif [ "$code" = 403 ] || [ "$code" = 429 ] || [ "$code" = 503 ]; then why="HTTP $code"
  else why=$(grep -i -m1 -E '^(cf-mitigated: *challenge|x-amzn-waf-action: *(challenge|captcha))' "$E/$v.headers" | tr -d '\r')
  fi
  if [ -n "$why" ]; then
    rm -f "$E/jar.txt"   # holds cookie values
    echo "REFUSED $v: $why. Stop the probe: no other client or user agent" >&2; return 1
  fi
  sleep 1
}
fetch base "$URL" -c "$E/jar.txt" &&        # keeps the cookies the first response set
fetch base-2 "$URL" &&
fetch returning "$URL" -b "$E/jar.txt" &&   # second visit: replays those cookies
fetch mobile "$URL" -A "$UA_MOBILE" &&
fetch campaign "$URL?utm_source=newsletter&utm_medium=email&utm_campaign=spring-sale" &&
fetch search-referrer "$URL" -e https://www.google.com/ &&
fetch language "$URL" -H 'Accept-Language: de-DE,de;q=0.9'
# per country, only with the user's proxy:  fetch geo-IN "$URL" -x "$PROXY_IN"
```

A `REFUSED` line ends the probe of the whole site: record the page in `source.blocked` (SKILL.md
Critical Rules). A challenge header (`cf-mitigated: challenge`, `x-amzn-waf-action: challenge`
or `captcha`) is a refusal even with a 200, 202 or 405.

Grep the raw HTML of `base` before you normalize it. It holds the markers that comments and
scripts carry (`reference/vendors.md` § Server and edge markers), and data-layer keys such as
`segment`, `audience`, `persona` or `experienceName`.

Then turn each capture into normalized text, one line per block, and diff it against `base`:

```bash
norm() {   # text per block, plus link and media targets (a variant may change only a link)
  perl -0pe 's/<(script|style|noscript|template)\b.*?<\/\1>//gis; s/<!--.*?-->//gs;
             s/<(?:a|img|source|iframe)\b[^>]*?\b(href|src)="([^"?#]*)[^"]*"[^>]*>/ [$1=$2] /gi' "$1" |
  perl -pe 's/<\/(div|section|p|h[1-6]|li|header|footer|main|nav|article|aside|a|button)>/\n/gi; s/<[^>]+>/ /g;
            s/&nbsp;/ /g; s/\b[0-9a-f]{16,}\b/<hex>/gi; s/\b\d{6,}\b/<n>/g; s/\b\d{1,2}(:\d{2}){1,3}\b/<time>/g;
            s/[ \t]+/ /g; s/^ //' |
  grep -v '^\s*$'
}
for v in base base-2 returning mobile campaign search-referrer language; do norm "$E/$v.html" > "$E/$v.txt"; done
for v in base-2 returning mobile campaign search-referrer language; do echo "== $v"; diff "$E/base.txt" "$E/$v.txt" | head -40; done
grep -i -E '^(vary|cache-control|set-cookie|server-timing|x-|cf-|akamai|fastly|age):' "$E/base.headers" | sed -E 's/(set-cookie: *[^=]+)=.*/\1=…/I'
```

Lines that also differ in `base-2` are noise. Map each remaining line to its block in the
browser pass (the same text), or by its nearest heading when there is no browser.

Compare the **headers** across visitors too, not only the HTML. A rewrite header whose value
differs per visitor names a server or edge variant even when the text is the same:
`x-matched-path`, `x-middleware-rewrite`, `x-nextjs-*`, `x-vercel-*` or `server-timing`. Look
for variant data in a framework's data with a bounded match, never the whole payload:

```bash
perl -ne 'while (/(.{0,60}(?:variant|experiment|segment|audience|persona)[^,]{0,80})/gi) { print "$1\n" }' "$E/base.html" | sort -u | head -20
```

Delete `$E/jar.txt` when the pass is done: it holds cookie values.

## Client-side (browser)

Run `scripts/probe.mjs` once per probed page (`node scripts/probe.mjs --help` lists the options):

```bash
node "$SKILL/scripts/probe.mjs" --url https://www.example.com/ --out personalization-detect \
  [--visitors base,base-2,mobile,consent,returning,campaign,search-referrer,language,vendor-off] \
  [--block '/manifests/.*\.json'] [--second-view] [--proxy IN=http://host:port]
```

It loads the page once per visitor, each in a fresh browser context. The only exception is
`returning`, which reuses `consent`'s persistent cookies and storage in a new session. The
`consent` visitor clicks a known consent banner's accept button and reloads. Without a banner,
that reload is a second page view, and some vendors load only then.

Per visitor it writes these to `evidence/<page>/`:

| File | Holds |
|---|---|
| `<visitor>.json` | the regions: `selector`, `top`, `text`, `media`, `late` |
| `<visitor>-html/` | every region's markup without scripts; `index.json` maps a selector to its file |
| `<visitor>-decision-<n>.json` | the vendor decision responses, with identity handles and cookie values removed |
| `<visitor>-meta.json` | status, the consent button clicked, cookie **names**, storage keys, vendor globals, request hosts, blocked requests, `incomplete` |
| `<visitor>.jpg` | the fold screenshot |

Choose the options for the site:

- `-off` visitors (`vendor-off` is `base-off`) block the decision sources. By default those are
  the vendors' hosts and decision URLs from `assets/signatures.json`. Add a site's own
  rule-engine files with `--block <URL regex>`, matched by path: sites often fetch them from
  their own origin, even when their metas name another host.
- `--second-view` loads the `-off` visitors twice, for vendors that load only from the second
  page view.
- When a difference shows up only for one visitor, add that visitor blocked (`mobile-off`).
  That proves the engine made it, not CSS.
- Leave `campaign` out when robots.txt disallows query URLs.
- Add `geo-<CC>` visitors only with a proxy the user gives (`--proxy CC=url`).

The script stops with exit 3 on a refusal (403, 429, 503, a challenge header, a reset
connection). Don't retry with another client or user agent. `incomplete` in a visitor's meta
means the scroll stopped at its cap (an infinite-scroll page), or the page stopped responding
and the rest of its capture was skipped. Regions missing from it weren't captured: say so in the
report rather than reading their absence as a difference. On a heavy site, expect about 20 to 60 s per visitor, and tell the
user how long it will take. Copy the markup of the regions that differ from `<visitor>-html/`
to `variants/<sectionId>/<variant>.html` and `default.html`.

Without Node or Playwright, a browser MCP server can do the same steps by hand. The script
is the reference for what to capture.

`late: true` separates client-side changes only on pages that render on the server. Pages that
EDS or a framework decorates or hydrates after `DOMContentLoaded` mark every region late.

## Comparing

Compare region by region, on the `selector`, then `text` and `media`. Ignore a region whose
only difference is a child region's: report the smallest region that explains the change, then
lift it to the nearest section or block, the unit personalize works with. Turn both captures
into normalized lines, then diff them. Don't read whole captures.

```bash
tsv() { jq -r '.[] | "\(.selector)\t\(.text)\t\(.media | join(" "))"' "$1" |
  perl -pe 's/\b\d{1,2}(:\d{2}){1,3}\b/<time>/g; s/\b\d{6,}\b/<n>/g' | sort; }
diff <(tsv base.json) <(tsv mobile.json)
```

Ids that a page numbers in DOM order (`#list-1`, `#list-2`) can swap between loads. When a
difference has the same texts under swapped selectors, compare the sorted texts instead: same
texts means noise. Content present for both visitors but hidden by CSS for one is responsive
layout, not personalization.

## Server, edge or client

| Seen in | Side |
|---|---|
| The visitor's raw HTML already differs from `base`'s raw HTML | `server`; `edge` when edge markers or a CDN-varying header accompany it |
| The raw HTML is the same and the rendered region differs, usually with `late: true` | `client` |
| Both: the HTML differs and a script rewrites it again | report both, with the server side first |

A server-side difference with `Cache-Control: public` and no `Vary` on what changed would be
served to the wrong visitors by a cache. Note it as a finding (`cache-unsafe`). It doesn't
apply when the server or edge rewrites to a distinct path per variant, since each path has its
own cache key.
