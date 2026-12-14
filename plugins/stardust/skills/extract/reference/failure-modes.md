# Failure modes

Consumed by SKILL.md § Failure modes, whenever a page or the crawl fails.

- **Network failure mid-crawl.** Continue, record in `_crawl-log.json`,
  end with a partial state. State.json reflects only successfully
  extracted pages. User can re-run; already-extracted pages are
  skipped unless `--refresh <slug>`.
- **HTTP 4xx/5xx, non-HTML content, soft-404s, broken redirects.**
  One error class each in `_crawl-log.json#crawl.failures[]`
  (`playwright-recipe.md` § Response validation). A `SoftNotFound` is
  no bot wall: do not escalate it to a window.
- **Redirects.** A redirect is a `crawl.redirects[]` row, never a page,
  and rollout delivers it as a redirect (`seed-redirects.mjs`). The
  entry page too: a root that redirects to `/en/` writes no `index`
  record, and `/en/` is captured instead.
- **Login wall.** Do not attempt to authenticate. If the home page
  redirects to a login screen, capture that one page, mark the rest as
  unreachable, and ask the user how to proceed (provide cookies via
  Playwright config, change the entry URL, or scope to public pages).
  An inner `AuthWall` page goes in the report for the same decision.
- **Bot-management block (Akamai / Cloudflare / F5 / Imperva / CloudFront).**
  `crawl.mjs` runs the fallback itself and names the wall in
  `_crawl-log.json` (`discovery.botBlock`, per-page `BotChallenge`
  failures), never capturing it as content (`node crawl.mjs --help`;
  a hand-rolled recipe follows `playwright-recipe.md` § Bot-management
  fallback). Note for asset harvest: a page-level bot wall usually
  does NOT gate assets — media/CSS/font URLs commonly return 200 to
  a plain browser-UA curl even while every page navigation is
  challenged (Cloudflare challenge, field-confirmed). Probe one
  asset with curl BEFORE reaching for in-page-fetch machinery; the
  in-page harvest is the fallback, not the default.
- **JavaScript-only content.** When the wait condition never fires
  within the mode's hard cap (`playwright-recipe.md` § Wait modes),
  the `domcontentloaded` fallback is recorded in the per-page
  `_provenance.waitMode` and in the wait-summary line of the final
  report.
- **Synthesis attempt (forbidden).** When the agent (or a delegated
  sub-agent) cannot run a real Playwright render for a page —
  whether due to time pressure, token budget, or a tool/network
  failure — the only correct outcome is to record the page as a
  Phase 2 failure (`errorClass: "ProvenanceMissing"` in
  `_crawl-log.json#crawl.failures[]`) and continue. **Synthesizing
  a page record from `_brand-extraction.json` plus URL patterns
  plus captured photos at "semantically matching" template
  positions is forbidden.** The shortcut produces output
  indistinguishable from a successful run and propagates
  fabricated content through every downstream phase
  (2026-04-30 e-commerce run: 20 of 25 pages synthesized, caught
  four phases later).
