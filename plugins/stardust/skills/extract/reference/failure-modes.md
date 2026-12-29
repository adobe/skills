# Failure modes

Consumed by SKILL.md § Failure modes, whenever a page or the crawl fails.

- **Network failure mid-crawl.** Continue, record in `_crawl-log.json`,
  end with a partial state. State.json reflects only successfully
  extracted pages. User can re-run; already-extracted pages are
  skipped unless `--refresh <slug>`.
- **HTTP 4xx/5xx, non-HTML content, soft-404s, broken redirects.**
  One error class each in `_crawl-log.json#crawl.failures[]`
  (`playwright-recipe.md` § Response validation). `SoftNotFound` never
  needs `--headed`.
- **`OtherSite`.** A server that holds several sites answered with a
  sister site's page, three times more too. The page is not captured:
  crawl it again later (`--pages <url>`); never take its content from
  that page. One that rightly names another host:
  `../../replica/reference/check-once.md`.
- **No live page in a `--pages` list** (`crawl.mjs` exit 3,
  `NoLivePages`). Write its `detail` line as the phase's `blocked`
  line unchanged, give the person the listed URLs with their class,
  and stop: no Phase 2, and never the same list again
  (`../../stardust/reference/run-status.md` § Rules).
- **Redirects.** A redirect is a `crawl.redirects[]` row, never a page;
  rollout delivers it as a redirect (`seed-redirects.mjs`). A root that
  redirects to `/en/` writes no `index` record.
- **Login wall.** Do not attempt to authenticate. If the home page
  redirects to a login screen, capture that one page, mark the rest as
  unreachable, and ask the user how to proceed (cookies, another entry
  URL, or public pages only).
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
- **Synthesis attempt (forbidden).** A page no real Playwright render
  captured is a `ProvenanceMissing` failure, never a record built from
  other artifacts (`../SKILL.md` § Phase 2, Live-render evidence).
