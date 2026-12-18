# Limits — what one vantage point cannot see

Detection observes the site from one network location with a fixed set of visitors (`probing.md`). What
it cannot observe it reports as `observability: unobservable-from-here` or as an owner question;
it never guesses.

| Blind spot | Why | What the skill does |
|---|---|---|
| Geo by IP | one egress country | a proxy or VPN the user gives per country adds a `geo-<CC>` visitor; otherwise an owner question. Never inferred from language or timezone |
| Specific campaign codes | the probe sends `utm_campaign=spring-sale` only | site scripts that read URL params near a slot's selector are findings; an owner question asks for the codes |
| Signed-in / account content | the probe never signs in | sign-in links or account areas are findings; owner question; `audience: logged-in` template |
| Server-side segments (Sitecore XP, HubSpot smart content, origin logic) | the HTML differs only for real visitor histories | `Vary: Cookie`, `Cache-Control: private`, segment cookies → server-signal findings |
| Audiences every visitor qualifies for (or none does) | Target/AJO decide by segments the probe cannot join | vendor decisions with selectors → `inferred` regions; scope-only decisions → `vendor-scope` findings; vendor installed with no decision → `vendor-present` |
| Behavioural sequences (Nth visit, cart, viewed products) | the visitors make one or two visits | `returning` covers the second session only; owner question |
| Consent-gated personalization | runs only after consent | the `consent` visitor accepts known consent banners and reloads; an unknown CMP leaves it unaccepted (reported) |
| Bot walls | the probe is refused (403, 429, a challenge, a reset connection, an HTTP/2 error) | `source.blocked` with the client and the reason; run from an allowed network or capture by hand. Never retry with another client or user agent |
| Query URLs disallowed by robots.txt | `Disallow: /*?*` rules out the `campaign` visitor | `source.skippedVisitors`; owner question about campaign codes |
| Company (ABM) | the probe is one company's IP | ABM tools are `vendor-present` findings unless their response names a slot; owner question |
| Pages without `<meta name="viewport">` | phones render them at 980 px too | mobile differences may not appear; that matches real devices |
| Lazy or interaction-triggered content | the probe scrolls once, does not click | exit-intent modals, tab content and quiz results stay unseen |

## What to tell the owner

Report the owner questions verbatim and, for each `inferred` or `unobservable-from-here` finding,
ask which audience it serves and whether EDS should take it over. Record their answers in the region's
`disposition` and `criteria`, with `confidence: high` and the evidence line `owner: <answer>`.
