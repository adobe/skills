#!/usr/bin/env node
/**
 * crawl.mjs — reference Playwright crawler for stardust:extract.
 *
 * Solves two stardust multitest findings:
 *   #4  extract ships no runnable crawler — every migration re-implements the
 *       Playwright recipe by hand (expensive, inconsistent). This is the bundled
 *       `extract/scripts/crawl.mjs` the recipe always implied.
 *   #7  capture hardening — the hand-rolled crawls captured hidden / transient /
 *       modal DOM as real content (consent banners and "temporarily unavailable"
 *       overlays became headings; AJAX-modal detail pages captured byte-identical
 *       to their listing; SPA shells captured a tracking pixel + global h1 as a
 *       "page"). This crawler filters those at capture time.
 *
 * It implements the CORE of reference/playwright-recipe.md (browser config +
 * bot-management fallback, consent dismissal, wait+scroll, the capture list,
 * response validation) plus the finding-#7 hardening below. The recipe remains
 * the authoritative field spec; extend the in-page capture() to match it fully.
 *
 * Hardening (#7), all applied inside the page context:
 *   - VISIBILITY FILTER: headings/body/CTAs skip nodes that are display:none,
 *     visibility:hidden, aria-hidden, [hidden], or off-screen / zero-area.
 *   - INTERSTITIAL/ERROR heuristic: nodes matching known consent / language-gate
 *     / "temporarily unavailable" patterns are dropped from content and counted
 *     in `_filtered`.
 *   - MODAL/AJAX capture: [role=dialog] / .modal / [aria-modal] containers are
 *     read via textContent even when display:none (XHR-populated detail), so a
 *     URL-addressable modal route is not captured as its listing page.
 *   - TRACKING-PIXEL = zero media: a lone off-origin <=2px img doesn't count as
 *     "has media" (so the low-media flag fires on an SPA shell).
 *   - SUBSTANCE check: a page with <2 distinct in-main headings AND tiny main
 *     innerText AND no real media is flagged `spaShellSuspect`.
 *   - DUPLICATE check (cross-page, after the crawl): a page whose main-content
 *     hash equals another page's is flagged `duplicateOf` (catches detail==listing).
 *     Attribution is deterministic by discovery order: the earliest-queued page
 *     per hash is canonical, regardless of pool completion order.
 *   - RENDERED DOM: the settled page's `page.content()` is saved verbatim as
 *     <out>/pages/<slug>.html next to the JSON (path in the record's
 *     `renderedHtml` field). Capture once, parse offline: importers and sibling
 *     generators iterate their extraction against this artifact (free,
 *     reproducible, and provenance) instead of re-running live probes per
 *     selector guess. Live probes stay for what the static DOM cannot answer
 *     (geometry, computed styles).
 *   - RUN HISTORY: _crawl-log.json keeps the latest run's fields at the top level (the readers' contract) and
 *     appends every run to runs[] ({ at, discovery, crawl }); a log written before runs[] existed becomes
 *     runs[0] on the next write, so the first run's selection survives later crawls.
 *   - SCREENSHOT: a full-page PNG per page under <out>/assets/screenshots/<slug>.png
 *     (the page is measured first — screenshotPage: capped at 30000px, viewport-only when
 *     the page's own CSS overflowed to Chrome's layout maximum; mode in _signals.screenshotMode,
 *     relative path in the page record's `screenshot` field) — feeds the extract
 *     SKILL.md Phase 2.5 vision gate. A page with no screenshot or a layout overflow is a
 *     `[crawl] WARN` line and an entry in _crawl-log.json#crawl.degraded with the reason.
 *   - LOCALE-ROOT CAPTURE GAPS (cross-page, after the crawl): for every captured
 *     locale root — a one- or two-segment path of locale codes, such as /en, /fr-ca,
 *     /ca/en — the same-origin links ON that page under its own path are listed and
 *     the ones the crawl never captured are written to _crawl-log.json#captureGaps
 *     ({ roots: [{ root, slug, linked, uncaptured[] }], detail }) and summarised on
 *     stderr. `detail` is the ready ledger string ("uncaptured first-level targets:
 *     ca/en 15, fr/fr 0") for the extract `end` line, so the owner sees the gap
 *     before Phase 2. Two recorded hands-off runs captured a locale root whose
 *     15-page subtree discovery never listed, and learned it six hours later from
 *     the rollout link audit (15 × 404, then repointed to the source).
 *   - DISCOVERY = SITEMAP + ENTRY LINKS: /sitemap.xml and every sitemap robots.txt declares are united; the
 *     entry page's same-origin page links the sitemap does not list follow its pages (_crawl-log.json
 *     discovery.linkOnly) — a valid but incomplete sitemap no longer hides what the navigation links to, and a
 *     cap the sitemap fills keeps its pages. No sitemap → the entry page's links, as before.
 *   - DISCOVERY GAPS (cross-page, after the crawl): the same-origin pages linked from any captured page that
 *     discovery never listed and the crawl never captured → _crawl-log.json#discoveryGaps ({ source, total,
 *     targets: [{ url, inbound, from[] }], detail }), most-linked first, and one stderr line. Reported, never
 *     captured: harvesting links from pages already loaded costs nothing; capturing them is the owner's call.
 *
 * Usage:
 *   node crawl.mjs --url https://example.com [--pages a,b,c | --pages-file <file>] [--max 25] [--link-first] \
 *     [--out stardust/current] [--wait medium] [--no-consent-dismiss] \
 *     [--concurrency 4] [--dynamics] [--page-timeout 60] [--consent-overlays] \
 *     [--skip-captured stardust/state.json] [--reserve-slugs <file>] [--skip-failed] [--first-run-order] \
 *     [--select-only] [--knowledge stardust/spec/knowledge]
 *     --url <url>             required; the entry page — its origin scopes discovery
 *     --pages a,b,c           crawl exactly these paths/URLs (resolved against --url; the entry
 *                             is added) instead of discovering via sitemap / same-origin nav links.
 *                             Discovery keeps a sitemap <loc> or link only when it is absolute, on the
 *                             --url origin and its path is not itself a URL (lib/same-page.mjs sitePage);
 *                             the rest are one WARN line and _crawl-log.json discovery.malformed[]
 *                             ({ url, reason }). A listed page whose path is a URL is kept, with a WARN
 *     --pages-file <file>     the same list, one url per line, taken whole — a url may hold a comma
 *                             (`?tags=a,b`); a roster a script wrote replays exactly. Not with --pages
 *     --max <n>               discovery cap (default 25; 0 = no cap; listed --pages are never dropped)
 *     --site-list <file>      every page of the site, one url per line, when this run takes only the first part of them: none
 *                             is captured by it. Their number is written to stardust/site-size.json where they are more
 *                             than 150 (--pages-file does that too): every script works as on a large site from then on
 *     --link-first            the user named the page count: entry page, then its own same-origin page
 *                             links in document order, then the other discovered pages, up to --max
 *     --out <dir>             output root (default stardust/current)
 *     --wait fast|medium|slow settle after load: 1200 / 2500 / 5000 ms (default medium)
 *     --no-consent-dismiss    do not auto-dismiss consent overlays before capture
 *     --consent-overlays      also remove any element named cookie/consent/gdpr inside a fixed,
 *                             sticky or z-index >= 100 overlay (opt-in; reskin passes it)
 *     --concurrency <n>       parallel browser contexts (default 4)
 *     --dynamics              also record each page's dynamic surface (network endpoints, forms,
 *                             hydration hints) — set by the calling skill, off by default
 *     --page-timeout <s>      per-page deadline (default 60; 0 = none): a page that never settles is
 *                             recorded as TimeoutError instead of eating the run's cap. The wait for a
 *                             shared navigation slot does not count, up to 5 times the deadline in all
 *     --skip-captured <file>  a later pass over a captured site (replica's extend pass): every page
 *                             whose url is a `pages[]` row of this state.json (a relative url resolved
 *                             against its site.originUrl), or a record already under <out>/pages/ (a
 *                             run interrupted before its state was written), is dropped BEFORE the cap
 *                             — from discovery and from --pages, the entry included; urls match with
 *                             or without `www.`, `/index.html` as its folder; a query string stays part
 *                             of the identity (some sites serve distinct pages at `?` values); two
 *                             new urls of one source page take one slot. A redirect source a run recorded
 *                             (site.redirects, the log's crawl.redirects) counts as captured until that row is
 *                             removed. So --max n is the next n
 *                             pages in the same order, assets and other hosts never taking a slot; a
 *                             new page never takes a slug either holds (it gets the -<hash4> suffix).
 *                             --pages is then the exact list: the entry is never added to it. A file
 *                             without a pages[] array, or a --pages entry off the --url site, exits 2
 *                             before any browser starts. Nothing new → one line, exit 0, nothing
 *                             written (a --pages list that is all captured is known before launch)
 *     --reserve-slugs <file>  with --skip-captured: slugs, one per line, no new page may take (pages
 *                             that exist outside state.json — a caller's delivered pages); a taken slug
 *                             gets the -<hash> suffix as with a captured one
 *     --skip-failed           with --skip-captured: also drop every url a run recorded in
 *                             <out>/_crawl-log.json failed to capture (its runs[] and latest crawl)
 *     --first-run-order       with --skip-captured: take --link-first from the FIRST run that log
 *                             records — selection link-first, or capSource --cap / prompt-intent —
 *                             else the discovered order; prints the order and its evidence
 *     --knowledge <dir>       a spec's knowledge (default stardust/spec/knowledge; skipped when it holds no
 *                             urls.jsonl): every url spec recorded is known, never a discovery gap, and its
 *                             Q-SCOPE-3 answer picks the off-sitemap pages that join discovery (specDiscovery)
 *     --select-only           discover and select as above, print the selected urls on stdout, one
 *                             per line, and stop: nothing captured, nothing written — the roster a
 *                             caller records before the capture (replica's extend pass)
 *
 * Browser and bot walls: real Chrome headless (channel: chrome — the installed browser's own identity,
 * no launch flags) first, bundled Chromium only when Chrome is missing (technique chrome |
 * chromium-fallback). A wall is NAMED within seconds, never captured as content: an edge challenge
 * (cf-mitigated, or a 403/429/503 with a Cloudflare / Akamai / F5 / Imperva signature, a 403 from
 * CloudFront / AWS WAF), or a 2xx VERIFICATION INTERSTITIAL served as a normal page ("One moment,
 * please…" reloading itself, "Just a moment…", CloudFront's "Request blocked" body — read from the
 * page, not the headers: this script's title rule, then the vendor list in
 * stardust/scripts/browser.mjs). On the ENTRY page → one relaunch (technique chrome-escalated;
 * the existing launch flags and webdriver spoof stay on, STARDUST_STEALTH=0 turns them off;
 * STARDUST_HEADED_WINDOW=1 is not read here) with the
 * challenge-solve window, then a fatal `bot-management … not cleared` error naming the wall; on an
 * inner page → the page is recorded as failed with errorClass BotChallenge and the marker. A 2xx interstitial on
 * an inner page that names a vendor or a verification (not an edge challenge, not a small page under a mere error
 * heading) is also one shared bot signal, the host's cookies leave the shared jar (a
 * Cloudflare clearance cookie stays) and no browser context made before that saves again, and the page gets ONE
 * retry after the main pass (a 180 s cool-down, then one page at a time): a rate limit lifts on its own. A wall of
 * either kind in that retry, a 429, or a 403 or 503 with Retry-After ends it: that page fails with the pace tried,
 * the pages after it are not requested again; `crawl.walls` in _crawl-log.json has the counts. Live
 * navigations to one host are paced across processes — STARDUST_LIVE_PACE_MS apart (default 1000; 0 disables),
 * at most STARDUST_LIVE_MAX_PARALLEL in flight (default 2), backing off on bot signals — by the shared throttle
 * (runLiveNavigation) in stardust/scripts/browser.mjs.
 *
 * Writes capture artifacts under --out. The shared helper (stardust/scripts/browser.mjs)
 * keeps its repository-scoped throttle and browser state under OS temp:
 *   pages/<slug>.json              one record per captured page — slug, url, finalUrl, title,
 *                                  description, og, headings, body, codeBlocks, ctas, links,
 *                                  media {imgs, allImgCount, cssBackgrounds, modals, videos,
 *                                  iframes}, customProps (CSS custom properties resolved on
 *                                  :root), _signals, _provenance, renderedHtml, screenshot
 *                                  (+ `dynamic` with --dynamics; `_signals.duplicateOf` marks a
 *                                  page whose main content hashes equal to an earlier page's)
 *   pages/<slug>.html              the settled rendered DOM, verbatim (parse offline — never re-scrape)
 *   assets/screenshots/<slug>.png  full-page screenshot (`_signals.screenshotMode`: fullPage |
 *                                  capped | viewport | failed; `screenshotReason`, `pageSize`,
 *                                  `layoutOverflow` say why)
 *   assets/favicon.<ext>           the site icon from <link rel~=icon> or /favicon.ico, <ext> from
 *                                  its content-type — the ONLY media file this crawler downloads
 *   _crawl-log.json                discovery technique + page count, consent mode, favicon result,
 *                                  per-URL failures, `crawl.redirects` (below), `crawl.notFound` (the
 *                                  soft-404 probe), `crawl.degraded` (pages captured without a
 *                                  usable screenshot, or with a layout overflow), slash retries, `captureGaps` (pages a locale root
 *                                  links that were not captured), `discovery.source` / `sitemaps` / `linkOnly` and `discoveryGaps` (linked pages never listed)
 *                                  (+ `dynamicSurface` with --dynamics); merged into an
 *                                  existing log, never replaced
 * A page that names another host (canonical, og:url) than the site's others came from a sister site on the same server: loaded again after all others, three times at most and five
 * minutes apart; when it stays, its files go, it is a crawl.failures row (OtherSite) and a row of <out>/other-site.json. Only for a page that lives on the other site, and names no
 * other: `otherHost` in its state.json row.
 * Every url is classified at capture time (redirect, AuthWall, SoftNotFound): playwright-recipe.md § Response validation.
 * Not captured here: page images and videos (recorded as URLs under `media`, never downloaded),
 * stylesheets, font files, the logo and the rest of the brand surface — those belong to the
 * extract skill's Phase 3 (brand-surface extraction), not to the crawl; do not look for them
 * under --out after a crawl. Progress lines go to stderr. Exit 0 on completion, 2 on a fatal
 * error (unknown or missing arguments included), 3 when no page of a --pages list is live (NoLivePages:
 * each listed url a redirect-broken, auth-wall, soft-404, http-<4xx> or redirect-external; a 5xx, 429 or 408
 * is retried later, never NoLivePages; the entry the crawl adds does not count). The log then has
 * `crawl.outcome: "NoLivePages"` and `crawl.noLivePages` { pages: [{ requested, chain, finalUrl, finalStatus,
 * class }], detail }; `detail` is the ready ledger line.
 *
 * Needs playwright importable from the project (see extract/SKILL.md Setup —
 * `npm i -D playwright` or the Playwright MCP server; the `npx playwright`
 * availability probe alone does NOT make the ESM module importable).
 */
import { mkdir, writeFile, readFile } from 'node:fs/promises';
import { existsSync, readdirSync, readFileSync, realpathSync, rmSync } from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

// Compare by real path: a symlinked checkout or temp dir must not turn the CLI into a silent no-op — and
// a test that imports the pure helpers below (captureGaps, localeRootPath) must not start a crawl.
const SELF = fileURLToPath(import.meta.url);
function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
const IS_MAIN = Boolean(process.argv[1]) && SELF === safeRealpath(process.argv[1]);

// --help prints this file's header from "Usage:" on, so an agent never reads the source to learn the flags; why the crawler does what it does stays here.
if (IS_MAIN && (process.argv.includes('--help') || process.argv.includes('-h'))) {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  const said = header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header';
  console.log(`${said.split('\n')[0]}\n\n${said.slice(Math.max(0, said.indexOf('\nUsage:') + 1))}`);
  process.exit(0);
}

const WAIT_MS = { fast: 1200, medium: 2500, slow: 5000 };

// One context config for probe, headed fallback, and workers — a tweak (locale,
// UA, colorScheme) must land everywhere or discovery renders under different
// conditions than capture. Viewport here also saves a per-page CDP round-trip.
const CRAWL_CONTEXT = { reducedMotion: 'reduce', viewport: { width: 1440, height: 900 } };

const sharedHookWarningHosts = new Set();
function warnSharedHook(url, error) {
  let host;
  try { host = new URL(url).host; } catch { host = 'unknown host'; }
  if (sharedHookWarningHosts.has(host)) return;
  sharedHookWarningHosts.add(host);
  console.error(`[crawl] WARNING: shared live-session bookkeeping unavailable for ${host}: ${String(error && error.message ? error.message : error).split('\n')[0]} — continuing without it`);
}
async function callSharedHook(hook, args, url) {
  try { return await hook(...args); }
  catch (error) { warnSharedHook(url, error); return false; }
}

/** The front door's live-session helpers; a hook that throws is reported once per host and the crawl goes on. */
export function crawlerLiveBindings(shared) {
  return {
    newLiveContext: shared.newLiveContext,
    runLiveNavigation: async (page, url, navigate) => {
      let operation;
      const run = () => {
        if (!operation) {
          operation = Promise.resolve().then(navigate);
          operation.catch(() => {});
        }
        return operation;
      };
      try {
        return await shared.runLiveNavigation(page, url, run);
      } catch (error) {
        if (!operation) { warnSharedHook(url, error); return run(); }
        const response = await operation; // the navigation's own rejection still escapes unchanged
        warnSharedHook(url, error);
        return response;
      }
    },
    persistLiveStorageState: (page, url) => callSharedHook(shared.persistLiveStorageState, [page, url], url),
    dropLiveStorageState: (url) => callSharedHook(shared.dropLiveStorageState, [url], url),
    recordLiveBotSignal: (url) => callSharedHook(shared.recordLiveBotSignal, [url], url),
    recordLiveNavigationSuccess: (url) => callSharedHook(shared.recordLiveNavigationSuccess, [url], url),
    liveResponseSignalRecorded: shared.liveResponseSignalRecorded,
  };
}

/** The discovery cap from --max: 0 means no cap (--all, --prep), a missing or bad value the default 25. Pure. */
export const maxPages = (v) => (String(v).trim() === '0' ? Infinity : Math.max(1, Math.floor(+v) || 25));
/** The per-page deadline from --page-timeout <s> in ms: 0 means none, a missing or bad value the default 60 s. Pure. */
export const PAGE_TIMEOUT_MS_DEFAULT = 60000;
export function pageTimeoutMs(v) {
  if (v === undefined || v === null || String(v).trim() === '') return PAGE_TIMEOUT_MS_DEFAULT;
  const n = Number(v);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n * 1000) : PAGE_TIMEOUT_MS_DEFAULT;
}

export function parseArgs(argv) {
  const a = { out: 'stardust/current', knowledge: 'stardust/spec/knowledge', max: 25, linkFirst: false, wait: 'medium', consent: true, consentOverlays: false, concurrency: 4, dynamics: false, pageTimeoutMs: PAGE_TIMEOUT_MS_DEFAULT };
  for (let i = 2; i < argv.length; i += 1) {
    const k = argv[i];
    if (k === '--url') a.url = argv[(i += 1)];
    else if (k === '--pages') {
      if (a.pagesFile !== undefined) throw new Error('--pages-file and --pages are exclusive');
      a.pages = argv[(i += 1)].split(',').map((s) => s.trim()).filter(Boolean);
    }
    else if (k === '--pages-file') {
      const f = argv[(i += 1)];
      if (!f || !f.trim() || f.startsWith('--')) throw new Error('--pages-file needs a file of urls, one per line');
      if (a.pagesFile !== undefined || a.pages) throw new Error('--pages-file and --pages are exclusive');
      let text;
      try { text = readFileSync(f, 'utf8'); } catch (e) { throw new Error(`--pages-file: cannot read ${f} (${e.code || e.message})`); }
      a.pagesFile = f;
      a.pages = text.split('\n').map((s) => s.trim()).filter(Boolean);
      if (!a.pages.length) throw new Error(`--pages-file: ${f} lists no url`);
    }
    else if (k === '--site-list') {
      const f = argv[(i += 1)]; if (!f || !f.trim() || f.startsWith('--')) throw new Error('--site-list needs a file of urls, one per line');
      try { a.siteList = { file: f, urls: readFileSync(f, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean) }; } catch (e) { throw new Error(`--site-list: cannot read ${f} (${e.code || e.message})`); }
    }
    else if (k === '--out') a.out = argv[(i += 1)];
    else if (k === '--max') a.max = maxPages(argv[(i += 1)]);
    else if (k === '--link-first') a.linkFirst = true;
    else if (k === '--wait') a.wait = argv[(i += 1)];
    else if (k === '--no-consent-dismiss') a.consent = false;
    else if (k === '--consent-overlays') a.consentOverlays = true;
    else if (k === '--concurrency') a.concurrency = Math.max(1, +argv[(i += 1)] || 4);
    else if (k === '--dynamics') a.dynamics = true; // migration-bound: set by prepare-migration / replica / migrate, never by default
    else if (k === '--page-timeout') a.pageTimeoutMs = pageTimeoutMs(argv[(i += 1)]);
    else if (k === '--select-only') a.selectOnly = true;
    else if (k === '--deadline-hint') a.deadlineHint = true;
    else if (k === '--knowledge') {
      a.knowledge = argv[(i += 1)];
      if (!a.knowledge || a.knowledge.startsWith('--')) throw new Error('--knowledge needs a spec knowledge directory');
    }
    else if (k === '--reserve-slugs') {
      a.reserveSlugs = argv[(i += 1)];
      if (!a.reserveSlugs || !a.reserveSlugs.trim() || a.reserveSlugs.startsWith('--')) throw new Error('--reserve-slugs needs a file of slugs');
    }
    else if (k === '--skip-failed') a.skipFailed = true;
    else if (k === '--first-run-order') a.firstRunOrder = true;
    else if (k === '--skip-captured') {
      a.skipCaptured = argv[(i += 1)];
      if (!a.skipCaptured || a.skipCaptured.startsWith('--')) throw new Error('--skip-captured needs a state.json path');
    }
    else throw new Error(`unknown arg: ${k}`);
  }
  if (!a.url) throw new Error('--url is required');
  for (const [flag, on] of [['--reserve-slugs', a.reserveSlugs], ['--skip-failed', a.skipFailed], ['--first-run-order', a.firstRunOrder]]) {
    if (on && !a.skipCaptured) throw new Error(`${flag} goes with --skip-captured`);
  }
  a.origin = new URL(a.url).origin;
  return a;
}

const slugify = (u) => {
  const { pathname } = new URL(u);
  const s = pathname.replace(/^\/|\/$/g, '').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
  return s || 'index';
};

// Slugs key the output FILES (pages/<slug>.json, screenshots/<slug>.png), but
// distinct pages can collide on one slug: dedupeKey keeps url.search (so
// /p?a=1 and /p?a=2 are two pages) while slugify reads pathname only, and
// /about-us vs /about/us flatten identically. Without disambiguation two
// concurrent workers write the same files (silent last-writer-wins) and the
// duplicate post-pass can mark a page duplicateOf itself. Assign slugs once,
// up front: first claimant keeps the clean slug, later distinct pages get a
// deterministic -<hash4> suffix.
// `taken` holds the slugs an earlier pass already wrote (--skip-captured): those files belong to other pages,
// so a new page whose clean slug is taken gets the suffix too (8 hex when the 4-hex form is taken as well).
export function assignSlugs(urls, taken = new Set()) {
  const bySlug = new Map(); // slug -> dedupeKey of first claimant
  for (const s of taken) bySlug.set(s, null);
  return urls.map((u) => {
    const base = slugify(u);
    const key = dedupeKey(u);
    if (!bySlug.has(base)) { bySlug.set(base, key); return base; }
    if (bySlug.get(base) === key) return base; // same page (shouldn't recur post-dedupe)
    const digest = crypto.createHash('sha1').update(key).digest('hex');
    const alt = [`${base}-${digest.slice(0, 4)}`, `${base}-${digest.slice(0, 8)}`].find((s) => !bySlug.has(s) || bySlug.get(s) === key)
      || `${base}-${digest}`;
    bySlug.set(alt, key);
    return alt;
  });
}

/**
 * What an earlier pass captured, from a state.json object (--skip-captured): `keys`, the dedupe keys of every
 * `pages[]` row's url (and finalUrl when recorded; a relative one resolved against `site.originUrl`) and of every
 * `site.redirects[]` source url (a redirect is handled, not crawled again), `urls`, those urls as parsed (for the
 * capture-gap post-pass), and `slugs`, the slugs the pages rows hold. A row without a resolvable url still reserves its
 * slug. Throws when `pages` is not an array: a wrong file must not turn the exclusion off. Pure.
 */
export function capturedFromState(state) {
  if (!Array.isArray(state?.pages)) throw new Error('has no pages[] array — not a stardust state.json');
  const keys = new Set(); const slugs = new Set(); const urls = [];
  const base = state.site?.originUrl || undefined;
  const redirects = Array.isArray(state.site?.redirects) ? state.site.redirects : [];
  for (const p of [...state.pages, ...redirects.map((r) => ({ url: r?.url }))]) {
    if (p?.slug) slugs.add(String(p.slug));
    for (const u of [p?.url, p?.finalUrl]) {
      if (!u) continue;
      try { const n = normalizeUrl(u, base); keys.add(captureKey(n)); urls.push(n); } catch { /* unresolvable: the slug still counts */ }
    }
  }
  return { keys, slugs, urls };
}

/**
 * Page records an interrupted run already wrote under <out>/pages/ (`{ slug, url, finalUrl }` each), merged into
 * a captured set from capturedFromState: their urls are captured and their slugs taken, so a resumed run neither
 * fetches them again nor writes over them. Returns the number of records added and lists them ({ slug, url }) in
 * `captured.recovered`. A record whose slug the state already holds only adds its urls (a redirect's final url is an
 * alias of that row, not a missing row). Pure (mutates `captured`).
 */
export function addCapturedRecords(captured, records) {
  let n = 0;
  for (const r of records) {
    const inState = Boolean(r?.slug) && captured.slugs.has(String(r.slug));
    if (r?.slug) captured.slugs.add(String(r.slug));
    let hit = false;
    for (const u of [r?.url, r?.finalUrl]) {
      if (!u) continue;
      try { const k = captureKey(normalizeUrl(u)); if (!captured.keys.has(k)) { captured.keys.add(k); captured.urls.push(normalizeUrl(u)); hit = true; } } catch { /* not a url */ }
    }
    if (hit && !inState) { n += 1; (captured.recovered ||= []).push({ slug: r?.slug ?? null, url: r?.url ?? r?.finalUrl ?? null }); }
  }
  return n;
}

// The identity --skip-captured matches on — the SOURCE page: dedupeKey with a `www.` prefix folded (a capture
// recorded on the apex host and a roster that followed the redirect to `www.` name one page; `http:` read as
// `https:` likewise) and a folder's
// `index.html` folded into the folder (`/visit/index.html` is `/visit/`). The query string stays: some sites serve
// distinct pages at `?` values (ia-extraction.md § URL normalization).
export function captureKey(href) {
  const u = new URL(href);
  const p = u.pathname.replace(/\/index\.html?$/i, '/').replace(/\/+$/, '');
  return `${u.protocol === 'http:' ? 'https:' : u.protocol}//${u.host.toLowerCase().replace(/^www\./, '')}${p}${u.search}`;
}

// Every url of one crawl.<field> list across the runs of a crawl log: runs[] and the latest crawl. Pure.
const loggedUrls = (log, field) => {
  const runs = [...(Array.isArray(log?.runs) ? log.runs : []), log || {}];
  return [...new Set(runs.flatMap((r) => (Array.isArray(r?.crawl?.[field]) ? r.crawl[field] : []).map((f) => f?.url).filter(Boolean)))];
};
/** Every url a run of this crawl log failed to capture: runs[].crawl.failures and the latest crawl.failures. Pure. */
export const failedUrls = (log) => loggedUrls(log, 'failures');
/** Every source url a run of this crawl log recorded as a redirect (crawl.redirects, every run). Pure. */
export const redirectSources = (log) => loggedUrls(log, 'redirects');

/**
 * The selection order of the FIRST run a crawl log records (runs[0], or the top-level discovery of a log written
 * before runs[] existed): `link-first` when it says selection link-first or a user-named cap (capSource --cap /
 * prompt-intent), else `discovered` — a numeric cap alone is no evidence. Returns { order, evidence }. Pure.
 */
export function firstRunOrder(log) {
  const first = Array.isArray(log?.runs) && log.runs.length ? log.runs[0] : log;
  const d = first?.discovery || {};
  if (d.selection === 'link-first') return { order: 'link-first', evidence: 'selection link-first' };
  if (['--cap', 'prompt-intent'].includes(d.capSource)) return { order: 'link-first', evidence: `capSource ${d.capSource}` };
  return { order: 'discovered', evidence: d.selection ? `selection ${d.selection}` : d.capSource ? `capSource ${d.capSource}` : 'no first run recorded' };
}

/**
 * The log to write: the latest run's fields at the top level, over the previous log, and every run appended to
 * runs[] as { at, discovery, crawl }. A previous log without runs[] (written before it existed) becomes runs[0].
 * Pure.
 */
export function appendRun(prev, log, at) {
  const runs = Array.isArray(prev?.runs) ? prev.runs
    : (prev?.discovery || prev?.crawl ? [{ at: prev._provenance?.writtenAt ?? null, discovery: prev.discovery ?? null, crawl: prev.crawl ?? null }] : []);
  return { ...prev, ...log, runs: [...runs, { at, discovery: log.discovery, crawl: log.crawl }] };
}
// http and https are one site (a stored http entry whose site upgrades to https keeps its roster), as are `www.` and
// the apex; another host, or another scheme than these two, is not.
const webScheme = (p) => (p === 'http:' || p === 'https:' ? 'https:' : p);
const sameSite = (a, b) => { const x = new URL(a); const y = new URL(b); return webScheme(x.protocol) === webScheme(y.protocol) && x.host.toLowerCase().replace(/^www\./, '') === y.host.toLowerCase().replace(/^www\./, ''); };

/**
 * The --pages check that needs no browser (--skip-captured): `offOrigin`, the listed urls outside the entry's
 * site (a `www.` prefix folded), and `fresh`, the listed urls not captured — the exact list, never the entry;
 * empty means the run has nothing to capture. Pure.
 */
export function precheckPages(args) {
  const listed = args.pages.map((p) => normalizeUrl(p, args.url));
  const offOrigin = listed.filter((u) => !sameSite(u, args.url));
  const exclude = args.captured.keys;
  const fresh = listed.filter((u) => sameSite(u, args.url) && !exclude.has(captureKey(u)));
  return { offOrigin, fresh };
}

// ---- the shared browser module (stardust/scripts/browser.mjs, the front door), beside this script ----
// Three layouts: plugin tree, project copy (stardust/scripts/<skill>/), flat (stardust/scripts/). It lends
// the crawler the browser, the consent vendor list, the denial-page reader, the per-host pacing and the
// deadline helper. Without it the crawler stops (exit 2, its fatal-error code); a hook that fails at run time is tolerated below.
const BROWSER = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs', './stardust/browser.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
// The same-page rule (landedOn, TRACKING) is the master skill's lib/same-page.mjs, beside browser.mjs in every layout:
// pure, so imported up front. Without the front door it stays unloaded and liveSession() below names the fix.
const SAME_PAGE = BROWSER && new URL('lib/same-page.mjs', BROWSER);
if (SAME_PAGE && !existsSync(SAME_PAGE)) { console.error(`crawl: ${fileURLToPath(SAME_PAGE)} not found: the master skill's scripts dir is older than this crawler. Copy it again to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).`); process.exit(2); }
const { landedOn, TRACKING, sitePage, pathIsUrl } = SAME_PAGE ? await import(SAME_PAGE.href) : {};
if (SAME_PAGE && typeof sitePage !== 'function') { console.error(`crawl: ${fileURLToPath(SAME_PAGE)} has no sitePage: the master skill's scripts dir is older than this crawler. Copy it again to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).`); process.exit(2); }
// Which site answered (own-page.mjs, same place): asked for now, not after the pages are captured
const OWN_JOB = BROWSER && new URL('own-job.mjs', BROWSER);
const OWN_PAGE = BROWSER && new URL('own-page.mjs', BROWSER);
const DIRECT_MAX = 40; // pages crawled in one step: up to 4.5 s each
if (OWN_PAGE && !existsSync(OWN_PAGE)) { console.error(`crawl: ${fileURLToPath(OWN_PAGE)} not found: the master skill's scripts dir is older than this crawler. Copy it again to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).`); process.exit(2); }
let liveSessionModule;
// the loaded document's URL (live-session documentUrl, #980), else the address bar: a front door older than it lacks it
const docUrlOf = async () => { const m = await liveSession(); return typeof m.documentUrl === 'function' ? m.documentUrl : async (page) => page.url(); };
async function liveSession() {
  if (liveSessionModule === undefined) {
    if (!BROWSER) {
      console.error('crawl: browser.mjs not found (looked in ../../stardust/scripts/, ../stardust/ and ./stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
      process.exit(2);
    }
    liveSessionModule = await import(BROWSER.href);
  }
  return liveSessionModule;
}

// ---- the browser: real Chrome headless first, its own identity; bundled Chromium only when Chrome is missing ----
// The default tier presents itself as what it is — the installed Chrome, headless, under automation: no user agent
// is set, no identity flag is passed (on macOS openBrowser adds withInstalledChromeFlags, here and to the escalation);
// the real binary is what clears TLS/H2-fingerprint blocks (not a window — the container has no display). The
// escalation below keeps the launch flags and the navigator.webdriver spoof the
// crawler always had; STARDUST_STEALTH=0 turns them off.
const stealthEnabled = () => process.env.STARDUST_STEALTH !== '0';
const STEALTH_ARGS = ['--disable-blink-features=AutomationControlled'];
async function launchWithFallback() {
  const { openBrowser, browserTier } = await liveSession();
  const browser = await openBrowser({ mode: 'chrome' });
  return { browser, technique: browserTier(browser) };
}
// The one escalation after an entry-page block: a fresh real Chrome, window-free (the container has no display),
// with the existing launch flags unless STARDUST_STEALTH=0. A launch failure is one stderr line and null — the
// crawl continues with the browser it has.
async function launchEscalated() {
  const stealth = stealthEnabled();
  const opts = { headless: true, channel: 'chrome', ...(stealth ? { args: [...STEALTH_ARGS], ignoreDefaultArgs: ['--enable-automation'] } : {}) };
  const { openBrowser } = await liveSession();
  try {
    return await openBrowser({ mode: 'plain', launchOptions: opts, tier: 'chrome-escalated' });
  } catch (e) {
    console.error(`[crawl] WARN real Chrome relaunch failed (${String(e.message).split('\n')[0]}) — continuing with the browser already running`);
    return null;
  }
}
// A context factory so the webdriver spoof lands on EVERY context (probe + workers) once the run escalated — the
// challenge re-fires per context (no cross-context cookie sharing). Before the escalation, and under
// STARDUST_STEALTH=0, no init script: navigator.webdriver stays true.
async function newContext(browser, stealth, stateUrl) {
  const { newLiveContext } = crawlerLiveBindings(await sharedLiveSession());
  const ctx = await newLiveContext(browser, { ...CRAWL_CONTEXT, stateUrl });
  if (stealth) {
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });
  }
  return ctx;
}
// Network-level fingerprint reject: navigation THROWS before any JS runs.
export function isFingerprintBlock(err) {
  const m = String(err && err.message || err);
  return /ERR_HTTP2_PROTOCOL_ERROR|ERR_QUIC_PROTOCOL_ERROR|ERR_CONNECTION_RESET|net::ERR/.test(m);
}
// Bot-management CHALLENGE / block: navigation SUCCEEDS (domcontentloaded fires,
// no throw) but the response is a 403/429/503 interstitial, not the page. The
// original fallback only caught isFingerprintBlock() throws, so a Cloudflare
// managed challenge (cf-mitigated: challenge, HTTP 403) sailed past the probe
// and only blew up at capture-time as a fatal HTTPError. Validate the RESPONSE,
// not just DOM-ready. Returns the marker naming the signature, or null — the same
// rules as live-session.mjs challengeMarker (keep the two in step).
export function challengeMarker(resp) {
  if (!resp) return null;
  const status = resp.status();
  const h = resp.headers();
  // Cloudflare stamps this header specifically on managed/JS-challenge responses.
  if ((h['cf-mitigated'] || '').toLowerCase() === 'challenge') return 'cf-mitigated: challenge';
  // AWS WAF stamps its action (captcha / challenge) on the response it intercepts, whatever the status.
  if (h['x-amzn-waf-action']) return `HTTP ${status} + CloudFront/AWS WAF edge signature (x-amzn-waf-action: ${h['x-amzn-waf-action']})`;
  // A hard 403/429/503 that ALSO carries an edge/CDN signature is an edge
  // interstitial (Cloudflare / Akamai / F5 / Imperva / CloudFront) — the escalation is
  // the correct response regardless of vendor. Requiring the edge signature (not the
  // bare status) is deliberate: the marker gates clearChallenge() on EVERY page, so a
  // legitimate app-level 403 (e.g. an auth-gated deep page with no CDN header) must
  // fail fast, not eat the ~12s challenge-solve retry loop.
  const server = (h.server || '').toLowerCase();
  if (status === 403 || status === 429 || status === 503) {
    if (h['cf-ray'] || server.includes('cloudflare')) return `HTTP ${status} + Cloudflare edge signature (cf-ray/server)`;
    if (h['x-akamai-transformed'] || server.includes('akamai')) return `HTTP ${status} + Akamai edge signature`;
    if (server.includes('big-ip') || server.includes('bigip') || server.includes('imperva') || h['x-iinfo']) return `HTTP ${status} + F5/Imperva edge signature`;
    // CloudFront answering 403 itself after a burst of requests ("The request could not be satisfied. Request blocked.")
    // is the AWS WAF block (recorded on a CloudFront-fronted site); an origin 403 relayed by CloudFront carries the same
    // headers, so the label names the edge, not a verdict on the origin.
    if (status === 403 && (server.includes('cloudfront') || (h['x-cache'] || '').toLowerCase().includes('error from cloudfront'))) return 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)';
    // no edge signature — treat as a genuine app-level status, not a challenge.
  }
  // Akamai escalates to HTTP 400 {"result":"Bad Request"} after a burst of probes.
  if (status === 400 && (server.includes('akamai') || h['x-akamai-transformed'])) return 'HTTP 400 + Akamai edge signature (bot-management escalation)';
  return null;
}
export const isChallengeResponse = (resp) => challengeMarker(resp) !== null;
/** A challenge its own headers name (Cloudflare's cf-mitigated, an AWS WAF action), not only an error status from an edge. */
const namesChallenge = (resp) => (resp.headers()['cf-mitigated'] || '').toLowerCase() === 'challenge' || Boolean(resp.headers()['x-amzn-waf-action']);

// ---- the 2xx verification interstitial: a wall served as a normal page ----
// A site served "One moment, please…" (HTTP 200, reloading itself every few seconds) to every client and the crawler
// waited out the run's whole cap without naming it. The headers say nothing; the PAGE is read. The inline rule below
// reads first: a <title> or <h1> that names a wall on a page under 2 KB of visible text, or one that reloads itself
// (<meta http-equiv=refresh> / location.reload) under such a title. The shared reader (live-session pageDenial: vendor
// signatures, the tiny one-error-heading page) reads after it.
// "verify" alone is no wall word: an age or e-mail verification page is a page, and a small single-page-app entry page
// under such a title would abort the crawl; the verification interstitials name the visitor ("verify you are human",
// "verifying your request / browser", "human verification", "checking your browser").
export const WALL_TITLE = /one moment|just a moment|verify (?:that )?you(?:'re| are)|verifying (?:(?:that )?you(?:'re| are)|your (?:request|browser|connection))|human verification|are you (?:a )?human|checking your browser|pardon our interruption|access denied|request blocked|attention required/i;
export const WALL_TEXT_MAX_BYTES = 2048;
/* eslint-disable no-undef */
/**
 * page.evaluate(wallProbeInPage) → { title, h1, headings, bytes, selfReload, password } (self-contained: playwright
 * serialises it). `headings` = the visible h1–h6 count, `heading` the first visible one's text.
 * `password`: a visible password field outside the header, nav, footer, aside and dialogs (a login form, not a menu).
 */
export function wallProbeInPage() {
  const collapse = (s) => String(s || '').replace(/\s+/g, ' ').trim();
  const text = collapse(document.body ? document.body.innerText : '');
  const h1 = document.querySelector('h1');
  const metaRefresh = Boolean(document.querySelector('meta[http-equiv="refresh" i]'));
  const scriptReload = [...document.scripts].some((s) => /location\.reload\(|location\.href\s*=\s*(?:window\.)?location|window\.location\s*=\s*window\.location/.test(s.textContent || ''));
  const password = [...document.querySelectorAll('input[type="password" i]')]
    .some((i) => i.getClientRects().length && !i.closest('header, nav, footer, aside, dialog, [role="dialog"]'));
  // a heading a person cannot see (opacity, visibility, display, a zero box or a far off-screen position) is not on the
  // page; aria-hidden is no such hiding (a decorative "Page not found" on screen is seen, as the shared reader counts it)
  const shown = (el) => {
    // visibility is inherited and a child may restore it: the heading's own value decides; display and opacity of any
    // ancestor hide it for good
    if (getComputedStyle(el).visibility === 'hidden') return false;
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      const cs = getComputedStyle(e);
      if (cs.display === 'none' || +cs.opacity === 0) return false;
    }
    const r = el.getBoundingClientRect();
    return r.width >= 2 && r.height >= 2 && r.bottom >= -2000 && r.right >= -2000 && r.left < innerWidth + 2000;
  };
  // the shared reader's heading set (live-session denialProbeInPage): h1–h6 and ARIA headings
  const visible = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')].filter(shown);
  return { title: document.title, h1: h1 ? collapse(h1.innerText) : '', headings: visible.length, heading: visible.length ? collapse(visible[0].innerText) : '', shownHeadings: visible.slice(0, 10).map((h) => collapse(h.innerText)), bytes: new TextEncoder().encode(text).length, selfReload: metaRefresh || scriptReload, password };
}
/* eslint-enable no-undef */
/** The inline wall marker of a wallProbeInPage probe, or null (pure). */
export function inlineWallMarker(probe) {
  if (!probe || typeof probe !== 'object') return null;
  const title = String(probe.title || '').replace(/\s+/g, ' ').trim();
  const h1 = String(probe.h1 || '').replace(/\s+/g, ' ').trim();
  const hit = [title, h1].find((t) => t && WALL_TITLE.test(t));
  if (!hit) return null;
  const small = Number.isFinite(probe.bytes) && probe.bytes < WALL_TEXT_MAX_BYTES;
  if (!small && !probe.selfReload) return null;
  return `interstitial page — "${hit.slice(0, 80)}"${probe.selfReload ? ' (self-reloading)' : ''}`;
}
// One wall read's deadline: page.evaluate has no timeout of its own, and a renderer stuck in a busy loop never answers it.
const WALL_PROBE_MS = 10000;
// → { marker, skipped, probe, notFound }: this script's own rule first (wallProbeInPage + inlineWallMarker — a wall named
// by its title or h1 on a small or self-reloading page), then the shared reader (live-session pageDenial: the vendor
// signature list and the error-heading rule). A page no reader could read is `skipped` with the error's first line
// (the caller logs it — never a silent pass, never a false wall). A page whose only signal is the error-heading
// rule under a not-found heading is no wall: `notFound` holds that heading (a soft 404). `probe` = the title probe.
async function pageWall(page) {
  const { withDeadline, pageDenial, botChallengeError } = await liveSession();
  const captcha = (d) => { if (d.captcha) throw Object.assign(botChallengeError(page.url(), d.marker, d), { errorClass: 'BotChallenge' }); return d; }; // nothing of the site is loaded any more
  let skipped = null; let probe = null; let named = null;
  try {
    probe = await withDeadline(page.evaluate(wallProbeInPage), WALL_PROBE_MS, 'wall probe');
    named = inlineWallMarker(probe);
  } catch (e) {
    skipped = String(e && e.message ? e.message : e).split('\n')[0];
  }
  const shared = captcha(await pageDenial(page));
  if (named) return { marker: named, skipped: null, probe };
  // the shared reader's one-error-heading rule under a not-found heading: a soft 404 only when that heading is one a
  // person sees (this probe's visibility test); a hidden placeholder above real content is the page. Without a heading
  // the shared rule reads the title: nothing to see but the title, so that verdict stands
  if (shared.marker && shared.errorHeading && NOT_FOUND_HEADING.test(shared.errorHeading)) {
    const named = String(shared.errorHeading).replace(/\s+/g, ' ').trim();
    const titled = probe && !probe.headings && named === String(probe.title || '').replace(/\s+/g, ' ').trim();
    const seen = !probe || titled || !Array.isArray(probe.shownHeadings) || probe.shownHeadings.includes(named);
    return seen ? { marker: null, skipped: null, probe, notFound: shared.errorHeading } : { marker: null, skipped: null, probe };
  }
  if (shared.marker) return { ...shared, probe };
  // the shared rule's heading list lacks a bare "404" or "this page does not exist": a small page under one such h1 is
  // a soft 404 too (no vendor marker matched above)
  if (smallNotFound(probe)) return { marker: null, skipped: null, probe, notFound: probe.heading };
  return { marker: null, skipped: skipped && shared.skipped ? skipped : null, probe };
}
/** A wallProbeInPage probe of a small page whose one visible heading, at any level, reads as not-found. Pure. */
export const smallNotFound = (probe) => Boolean(probe) && probe.headings === 1 && Number.isFinite(probe.bytes) && probe.bytes < WALL_TEXT_MAX_BYTES && NOT_FOUND_HEADING.test(String(probe.heading || ''));
const ENTRY_SETTLE_MS = 1200;
/**
 * The entry-page probe: navigate, then classify — null (the page), or { kind, marker } with kind 'fingerprint' (the
 * goto threw a network-level reject), 'challenge' (an edge signature on the response) or 'interstitial' (a 2xx wall
 * read from the page after a short settle). With `solve` (the escalated probe) a challenge gets clearChallenge's
 * wait+reload window and an interstitial up to three settled reloads before it counts. Any other goto error throws.
 */
export async function probeEntry(page, url, { timeout = 30000, solve = false } = {}) {
  let resp;
  const { goto } = await liveSession();
  try {
    resp = await sharedNavigate(page, url, () => goto(page, url, { waitUntil: 'domcontentloaded', timeout }));
  } catch (err) {
    // a network-level reject is not a pacing matter (the relaunch answers it) — no shared signal for it
    if (isFingerprintBlock(err)) return { kind: 'fingerprint', marker: String(err.message || err).split('\n')[0] };
    throw err;
  }
  if (solve) resp = await clearChallenge(page, resp); // records the challenge signal itself, once per response
  const edge = challengeMarker(resp);
  if (edge) {
    // the first probe's verdict slows every process pacing this host; a 429 the shared navigation already counted is
    // not counted twice, and the escalated probe's clearChallenge has recorded its own
    if (!solve) await recordSharedBotSignal(url, resp).catch(() => {});
    return { kind: 'challenge', marker: edge };
  }
  if (!resp || resp.status() >= 400) return null; // an app-level status: not a wall; the capture reports it as HTTPError
  await page.waitForTimeout(ENTRY_SETTLE_MS);
  let wall = await pageWall(page);
  for (let attempt = 0; solve && wall.marker && attempt < 3; attempt += 1) {
    await page.waitForTimeout(4000);
    const reloaded = await sharedNavigate(page, url, () => page.reload({ waitUntil: 'domcontentloaded', timeout })).catch(() => null);
    if (!reloaded || challengeMarker(reloaded) || reloaded.status() >= 400) break; // not cleared
    await page.waitForTimeout(ENTRY_SETTLE_MS);
    const next = await pageWall(page);
    if (!next.skipped) wall = next; // only a verdict replaces the confirmed wall (fail closed)
  }
  if (wall.skipped) console.error(`[crawl] wall check skipped on the entry page: ${wall.skipped}`);
  if (!wall.marker) return null;
  await recordSharedBotSignal(url, resp).catch(() => {}); // a 2xx wall: no header layer counted it
  return { kind: 'interstitial', marker: wall.marker };
}

// ---- the per-page deadline (--page-timeout): a page that never settles is a TimeoutError, not the run's cap ----
// The clock stops while the page waits for a shared navigation slot: after a bot signal the throttle lets one page
// start per 15 s, and with four workers that wait alone would use up a 60 s deadline. A second clock never stops:
// PAGE_HARD_CAP times the deadline, slot waits included, and the page is cut off. `challenge` = the marker of an edge
// challenge whose solve window is open: a deadline that ends it is that challenge not cleared, not a timeout.
const MAX_TIMER_MS = 2 ** 31 - 1;
const PAGE_HARD_CAP = 5;
function pageDeadline(ms) {
  if (!(ms > 0 && ms <= MAX_TIMER_MS)) return { challenge: null, race: (promise) => promise, pause() {}, resume() {} };
  let left = ms; let startedAt = Date.now(); let timer = null; let expire; let over = false;
  const expired = new Promise((_, reject) => { expire = reject; });
  expired.catch(() => {});
  const timeout = (message) => () => expire(deadline.challenge
    ? Object.assign(new Error(`bot-management challenge not cleared: ${deadline.challenge} (${message})`), { errorClass: 'BotChallenge' })
    : Object.assign(new Error(message), { errorClass: 'TimeoutError' }));
  const arm = () => { timer = setTimeout(timeout(`page deadline ${ms / 1000} s exceeded (--page-timeout)`), Math.max(0, left)); };
  arm();
  const hard = setTimeout(timeout(`page cut off after ${(ms * PAGE_HARD_CAP) / 1000} s, waits for a navigation slot included (${PAGE_HARD_CAP} × --page-timeout)`), Math.min(MAX_TIMER_MS, ms * PAGE_HARD_CAP));
  const deadline = {
    challenge: null,
    race(promise) {
      promise.catch(() => {}); // abandoned at the deadline: its late rejection is not an unhandled rejection
      return Promise.race([promise, expired]).finally(() => { over = true; clearTimeout(timer); clearTimeout(hard); });
    },
    pause() { if (over || timer === null) return; clearTimeout(timer); timer = null; left -= Date.now() - startedAt; },
    resume() { if (over || timer !== null) return; startedAt = Date.now(); arm(); },
  };
  return deadline;
}
// Cloudflare's non-interactive managed challenge serves the 403/503 interstitial,
// runs its JS, sets a clearance cookie, then the real page becomes reachable.
// Wait for that window and reload to pick up the cookie before treating the
// status as a hard failure. No-op for a normal 200 (isChallengeResponse false),
// so zero overhead on the common path. A challenged page is ONE shared bot signal,
// however many reloads stay challenged: the reloads ask for the same page 4 s apart
// and are the same wall, not new evidence (counted per reload, one walled inner
// page took its host to the top of the backoff ladder within a single crawl). A
// response the transport layer already counted (a marked 429) is the page's signal.
export async function clearChallenge(page, resp, {
  recordBotSignal = recordSharedBotSignal, navigate = sharedNavigate, signalRecorded,
} = {}) {
  const alreadyRecorded = signalRecorded || (await sharedLiveSession()).liveResponseSignalRecorded;
  let signalled = false;
  const recordSignal = async () => {
    if (signalled || !isChallengeResponse(resp)) return;
    signalled = true;
    if (!alreadyRecorded(resp)) await callSharedHook(recordBotSignal, [page.url()], page.url());
  };
  await recordSignal();
  for (let attempt = 0; attempt < 3 && isChallengeResponse(resp); attempt += 1) {
    await page.waitForTimeout(4000);
    const reloaded = await navigate(page, page.url(), () => page.reload({ waitUntil: 'domcontentloaded', timeout: 45000 }))
      .catch(() => null);
    if (reloaded) { resp = reloaded; await recordSignal(); }
  }
  return resp;
}

// ---- URL normalization: one canonical form for entry, --pages, sitemap, BFS ----
// resolve against base, strip hash, keep query, normalize trailing slash
// (non-root paths lose it) so `/about`, `/about/` and `/about#team` dedupe.
function normalizeUrl(u, base) {
  const url = new URL(u, base);
  url.hash = '';
  // Keep the source's trailing-slash form VERBATIM (stardust-style e2e finding):
  // static hosts commonly serve /docs/ as 200 and /docs as 404 with NO redirect
  // between the variants, so rewriting the fetched URL turns sitemap-declared
  // pages into 404s. Dedupe happens by slash-stripped KEY (dedupeKey below),
  // never by rewriting the URL we fetch.
  return url.href;
}
// slash-insensitive identity for dedupe: /about, /about/ and /about#x are one page.
function dedupeKey(href) {
  const url = new URL(href);
  return url.origin + url.pathname.replace(/\/+$/, '') + url.search;
}

// ---- locale-root capture gaps (post-pass; pure, exported for tests) ----
// A locale root is a captured page whose path is one or two segments of locale codes — `/en`,
// `/fr-ca`, `/de_DE`, `/ca/en` (region, then language). Its first-level targets are the same-origin
// links ON that page that lie under its own path (query, hash and trailing slash folded; assets,
// mailto:/tel: and other hosts dropped; a `www.` prefix folded). Those the crawl never captured
// (no record with that url or finalUrl) are the gaps. Two recorded hands-off runs captured a locale
// root while its 15-page subtree, linked from that very page, never entered the inventory.
const LOCALE_SEG = /^[a-z]{2,3}(?:[-_][a-z]{2,4})?$/i;
const ASSET_EXT = /\.(?:css|js|mjs|json|xml|txt|pdf|zip|gz|ico|png|jpe?g|gif|svg|webp|avif|mp[34]|webm|woff2?|ttf|otf|eot)$/i;
export function localeRootPath(href) {
  let u;
  try { u = new URL(href); } catch { return null; }
  const segs = u.pathname.split('/').filter(Boolean);
  if (!segs.length || segs.length > 2 || !segs.every((s) => LOCALE_SEG.test(s))) return null;
  return `/${segs.join('/')}`;
}
const hostKey = (u) => u.host.toLowerCase().replace(/^www\./, '');
const pathKey = (u) => u.pathname.replace(/\/+$/, '') || '/';
// a record's `links` is the flat href list capture() writes; the schema's { internal, external } shape is read too
/**
 * The records the capture-gap post-pass reads on an incremental run (--skip-captured): this run's, then every earlier
 * record on disk under <out>/pages/ it did not replace (same slug) — so a locale root captured by an earlier run keeps
 * its outstanding children as gaps, minus the ones this run captured. Pure.
 */
export function gapRecords(results, prior = []) {
  const slugs = new Set(results.map((r) => r && r.slug).filter(Boolean));
  return [...results, ...prior.filter((r) => r && r.url && !slugs.has(r.slug))];
}
const linkList = (links) => (Array.isArray(links) ? links : links && typeof links === 'object' ? [...(links.internal || []), ...(links.external || [])] : []);
export function captureGaps(records, alsoCaptured = []) {
  const captured = new Set();
  for (const r of [...records, ...alsoCaptured.map((url) => ({ url }))]) {
    for (const h of [r.url, r.finalUrl]) { try { const u = new URL(h); captured.add(`${hostKey(u)}${pathKey(u)}`); } catch { /* absent or not a URL */ } }
  }
  const roots = [];
  for (const r of records) {
    const root = localeRootPath(r.url);
    if (!root) continue;
    const base = new URL(r.url);
    const targets = new Set();
    for (const raw of linkList(r.links)) {
      let u;
      try { u = new URL(raw, r.url); } catch { continue; }
      if (!/^https?:$/.test(u.protocol) || hostKey(u) !== hostKey(base)) continue;
      const p = pathKey(u);
      if (!p.startsWith(`${root}/`) || ASSET_EXT.test(p)) continue;
      targets.add(p);
    }
    const uncaptured = [...targets].filter((p) => !captured.has(`${hostKey(base)}${p}`)).sort();
    roots.push({ root, slug: r.slug, linked: targets.size, uncaptured });
  }
  roots.sort((a, b) => a.root.localeCompare(b.root));
  const detail = roots.length
    ? `uncaptured first-level targets: ${roots.map((r) => `${r.root.slice(1)} ${r.uncaptured.length}`).join(', ')}`
    : 'uncaptured first-level targets: none (no locale root captured)';
  return { roots, detail };
}

// ---- discovery sources and discovery gaps (pure, exported for tests) ----
/** The `Sitemap:` urls robots.txt declares, resolved against the origin, in file order, deduped. Pure. */
export function robotsSitemaps(txt, origin) {
  const out = [];
  for (const m of String(txt || '').matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)) {
    try { const u = new URL(m[1], origin).href; if (!out.includes(u)) out.push(u); } catch { /* unparsable line */ }
  }
  return out;
}
/**
 * The <loc> values of a sitemap document, split into pages and child sitemaps (.xml). A page <loc> is kept only when it
 * names a page of the origin (lib/same-page.mjs sitePage: absolute, URL.origin equal, a path that is not itself a URL);
 * the others are `dropped` as { url, reason }. Pure.
 */
export function sitemapLocs(xml, origin) {
  const locs = [...String(xml || '').matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  const isXml = (u) => /\.xml(?:[?#]|$)/i.test(u);
  const pages = []; const dropped = [];
  for (const u of locs.filter((x) => !isXml(x))) {
    const { url, reason } = sitePage(u, origin);
    if (url) pages.push(u); else dropped.push({ url: u, reason });
  }
  return { pages, children: locs.filter(isXml), dropped };
}
/**
 * The discovered list when a sitemap answered: its pages in sitemap order, then the entry page's same-origin page
 * links the sitemap does not list (`linkOnly`, in document order) — a valid but incomplete sitemap no longer hides the
 * pages the site's own navigation links to. Assets, other hosts and unparsable hrefs never join. Pure.
 */
export function unionDiscovered(sitemapPages, linked, origin, entry = null) {
  // the entry is queued anyway: never a link-only page
  const seen = new Set([...sitemapPages, ...(entry ? [entry] : [])].flatMap((u) => { try { return [dedupeKey(normalizeUrl(u, origin))]; } catch { return []; } }));
  const linkOnly = [];
  for (const h of linked) {
    let u;
    try { u = new URL(normalizeUrl(h, origin)); } catch { continue; }
    if (u.origin !== origin || ASSET_EXT.test(u.pathname)) continue;
    const k = dedupeKey(u.href);
    if (!seen.has(k)) { seen.add(k); linkOnly.push(u.href); }
  }
  return { discovered: [...sitemapPages, ...linkOnly], linkOnly };
}
/**
 * What a spec already settled (stardust:spec knowledge: urls.jsonl rows, open-questions.json): every url it recorded
 * is `known` (a discovery gap is only what spec never saw), and its Q-SCOPE-3 answer decides which live pages off the
 * sitemap join discovery — option 0 (in scope) all of them, 1 (out of scope, redirect) and 2 (per page: the owner
 * names them with --pages) none, unanswered its default: the ones with traffic. Rows without a url are skipped. Pure.
 */
export function specDiscovery(rows = [], questions = []) {
  const known = rows.flatMap((r) => [r.url, r.final_url]).filter((u) => typeof u === 'string' && u);
  const off = rows.filter((r) => r.outcome === 'page' && r.in_sitemap === 0 && r.url);
  const q = (Array.isArray(questions) ? questions : []).find((x) => x && x.id === 'Q-SCOPE-3');
  const option = Number.isInteger(q?.answer?.option) ? q.answer.option : null;
  const decision = option === 0 ? 'in scope' : option === 1 ? 'out of scope' : option === 2 ? 'per page' : 'default: in scope with traffic';
  const include = option === 0 ? off : option === null ? off.filter((r) => Number(r.pageviews_90d) > 0) : [];
  return { known, include: include.map((r) => r.url), offSitemap: off.length, decision };
}
/**
 * Discovery gaps (post-pass): the same-origin pages linked from ANY captured page that discovery never listed (not in
 * the sitemap, not among the entry page's links) and the crawl never captured — the pages a valid but incomplete
 * sitemap hides below the first level. Reported, never captured: the owner widens with --pages or records scope debt.
 * Query, hash and trailing slash folded, `www.` folded; assets, mailto:/tel: and other hosts dropped. `targets` is
 * ordered by inbound pages (desc), then url, and kept to `limit`; `total` counts them all. Pure.
 */
export function discoveryGaps(records, known = [], { source = 'sitemap', limit = 200 } = {}) {
  const key = (u) => `${hostKey(u)}${pathKey(u)}`;
  const listed = new Set();
  for (const h of [...known, ...records.flatMap((r) => [r.url, r.finalUrl])]) { try { listed.add(key(new URL(h))); } catch { /* absent or not a URL */ } }
  const gaps = new Map();
  for (const r of records) {
    let base;
    try { base = new URL(r.url); } catch { continue; }
    for (const raw of linkList(r.links)) {
      let u;
      try { u = new URL(raw, base); } catch { continue; }
      if (!/^https?:$/.test(u.protocol) || hostKey(u) !== hostKey(base) || ASSET_EXT.test(u.pathname)) continue;
      const k = key(u);
      if (listed.has(k)) continue;
      const g = gaps.get(k) || { url: `${u.origin}${u.pathname}`, from: new Set() };
      g.from.add(r.slug);
      gaps.set(k, g);
    }
  }
  const all = [...gaps.values()].map((g) => ({ url: g.url, inbound: g.from.size, from: [...g.from].sort().slice(0, 3) }))
    .sort((a, b) => b.inbound - a.inbound || a.url.localeCompare(b.url));
  const where = source === 'sitemap' ? 'not in the sitemap' : 'not linked from the entry page';
  return {
    source, total: all.length, targets: all.slice(0, limit),
    detail: all.length ? `linked pages outside discovery: ${all.length} (${where}, not captured)` : 'linked pages outside discovery: none',
  };
}

/**
 * The page list: entry first, normalized dedupe, capped at max. With linkFirst (the user named N), the entry
 * page's links follow in document order, then the discovered list, both kept to same-origin non-asset pages;
 * without it, the discovered list follows the entry directly. `strict` (--skip-captured) keeps it to same-origin
 * non-asset pages too and dedupes by captureKey (two urls of one source page take one slot; query values stay
 * distinct). A page whose captureKey is in `exclude` (the captured set; the entry included) is dropped before the
 * cap. Unparsable hrefs are skipped and returned in `skipped`. Pure. Returns { urls, skipped }.
 */
export function selectPages({ entry, origin, linked, discovered, max, linkFirst, strict = false, exclude = new Set() }) {
  const skipped = [];
  const parse = (list) => list.flatMap((h) => {
    try { return [normalizeUrl(h, origin)]; } catch { skipped.push(h); return []; }
  });
  const page = (u) => { const url = new URL(u); return url.origin === origin && !ASSET_EXT.test(url.pathname); };
  // the same-origin page check runs before the cap with --link-first and in strict mode (--skip-captured: an asset
  // or another host never takes a slot of a later pass); a plain capped crawl keeps the discovered list as it is
  const listed = linkFirst ? [...parse(linked), ...parse(discovered)] : parse(discovered);
  const candidates = linkFirst || strict ? listed.filter(page) : listed;
  const seen = new Set(); const urls = [];
  for (const u of [entry, ...candidates]) {
    const k = strict ? captureKey(u) : dedupeKey(u);
    if (!seen.has(k) && !exclude.has(captureKey(u))) { seen.add(k); urls.push(u); }
  }
  return { urls: urls.slice(0, max), skipped };
}

// ---- discovery: explicit pages > sitemap (validated) + the entry page's links > BFS from nav ----
/**
 * The discovered page list and where it came from: { urls (selected, capped), known (every page discovery listed,
 * before the cap and the captured set), linkOnly (entry-page links the sitemap does not list), sitemaps (the sitemap
 * urls that yielded pages), source: pages | sitemap | links }. `discover` returns its `urls`.
 */
export async function discoverPages(args, page) {
  const entry = normalizeUrl(args.url);
  const exclude = args.captured?.keys || new Set();
  // explicit --pages: NEVER drop a listed page. The entry URL is ADDED on top
  // (the effective cap grows by one when needed); if the total still exceeds
  // --max, warn instead of silently evicting a requested page. Under
  // --skip-captured a listed page already captured is dropped (named on stderr)
  // and the entry is never added: the list is exact.
  if (args.pages) {
    // under --skip-captured two urls of one source page (`/visit/`, `/visit/index.html`) are one listed page
    const seen = new Set();
    const all = args.pages.map((p) => normalizeUrl(p, args.url))
      .filter((u) => { const k = args.captured ? captureKey(u) : dedupeKey(u); if (seen.has(k)) return false; seen.add(k); return true; });
    const listed = all.filter((u) => !exclude.has(captureKey(u)));
    const already = all.filter((u) => exclude.has(captureKey(u)));
    if (already.length) console.error(`[crawl] --skip-captured: ${already.length} listed page(s) already captured, skipped: ${already.join(', ')}`);
    const urlPaths = listed.filter(pathIsUrl);
    if (urlPaths.length) console.error(`[crawl] WARN --pages lists ${urlPaths.length} page(s) whose path is a URL, kept as listed (no page can be delivered at such a path; check the list's source): ${urlPaths.join(', ')}`);
    const entryKey = dedupeKey(entry);
    // under --skip-captured the list is exact: the entry is a discovery start, never an unnamed deliverable
    const urls = args.captured || listed.some((u) => dedupeKey(u) === entryKey) ? listed : [entry, ...listed];
    if (urls.length > args.max) {
      console.error(`[crawl] WARN --pages lists ${listed.length} page(s); with the entry URL the total is ${urls.length}, exceeding --max ${args.max} — crawling all of them (explicitly listed pages are never dropped)`);
    }
    return { urls, known: urls, linkOnly: [], sitemaps: [], source: 'pages' };
  }
  // discovered lists (sitemap/BFS) keep only the pages of the site (lib/same-page.mjs sitePage: absolute, this origin,
  // a path that is not itself a URL), then go through selectPages; --link-first puts the entry page's links first.
  // Every entry left out is named on one WARN line and kept in args.discoverySkipped (the log's discovery.malformed).
  const dropped = [];
  const pagesOf = (list) => list.flatMap((h) => {
    const { url, reason } = sitePage(h, args.origin);
    if (url) return [h];
    dropped.push({ url: h, reason });
    return [];
  });
  const readLinks = async () => pagesOf(await page.evaluate((origin) => [...document.querySelectorAll('a[href]')]
    .map((a) => a.href).filter((h) => h.startsWith(origin)), args.origin));
  const fetchText = (u) => page.evaluate(async (x) => {
    const r = await fetch(x); return r.ok ? r.text() : '';
  }, u).catch(() => '');
  const linked = await readLinks();
  const withEntry = (discovered) => {
    const { urls, skipped } = selectPages({
      entry, origin: args.origin, linked: args.linkFirst ? linked : [], discovered, max: args.max, linkFirst: args.linkFirst,
      strict: Boolean(args.captured), exclude,
    });
    const all = [...dropped, ...skipped.map((h) => ({ url: h, reason: 'unparsable' }))];
    if (all.length) {
      const named = all.slice(0, 20).map((d) => `${d.url} (${d.reason})`).join(', ');
      console.error(`[crawl] WARN discovery skipped ${all.length} URL(s): ${named}${all.length > 20 ? `, +${all.length - 20} more` : ''}`);
    }
    args.discoverySkipped = all;
    return urls;
  };
  // A sitemap's pages; an INDEX's <loc>s are child-sitemap .xml URLs, not pages — recurse one level (capped) instead
  // of queueing them as pages, where every capture would throw ContentTypeError and discovery would silently collapse
  // to the entry page.
  const sitemapPages = async (u) => {
    const read = async (x) => { const r = sitemapLocs(await fetchText(x), args.origin); dropped.push(...r.dropped); return r; };
    const { pages, children } = await read(u);
    if (pages.length || !children.length) return pages;
    const nested = [];
    for (const child of children.slice(0, 8)) nested.push(...(await read(child)).pages);
    return nested;
  };
  // /sitemap.xml, then every other sitemap robots.txt declares (capped), their pages united; /sitemap_index.xml only
  // when none of them has a page. A sitemap is trusted only with >=1 page <loc> (a 200-but-empty Drupal sitemap must
  // fall through to BFS — finding from a media-site run).
  const declared = robotsSitemaps(await fetchText(new URL('/robots.txt', args.origin).href), args.origin);
  const candidates = [new URL('/sitemap.xml', args.origin).href, ...declared].filter((u, i, a) => a.indexOf(u) === i).slice(0, 8);
  const sitemaps = []; let pages = [];
  for (const u of [...candidates, new URL('/sitemap_index.xml', args.origin).href]) {
    if (sitemaps.length && !candidates.includes(u)) break;
    const found = await sitemapPages(u);
    if (found.length) { sitemaps.push(u); pages = pages.concat(found); }
  }
  // a spec's settled off-sitemap pages follow the discovered list; everything it recorded is known (never a gap)
  const spec = args.spec || null;
  const withSpec = (list) => (spec ? [...list, ...spec.include] : list);
  const known = (list) => (spec ? [...list, ...spec.known] : list);
  if (spec) console.error(`[crawl] spec knowledge: ${spec.known.length} url(s) known, ${spec.offSitemap} live page(s) off the sitemap, Q-SCOPE-3 ${spec.decision} → ${spec.include.length} join discovery`);
  if (pages.length) {
    const { discovered, linkOnly } = unionDiscovered([...new Set(pages)], linked, args.origin, entry);
    if (linkOnly.length) console.error(`[crawl] discovery: ${pages.length} sitemap page(s) + ${linkOnly.length} linked from the entry page but not in the sitemap`);
    return { urls: withEntry(withSpec(discovered)), known: known(discovered), linkOnly, sitemaps, source: 'sitemap' };
  }
  // BFS depth-1 from the entry page's same-origin nav links.
  return { urls: withEntry(withSpec(linked)), known: known(linked), linkOnly: [], sitemaps: [], source: 'links' };
}
/** A spec's knowledge directory read for discovery: null when it holds no urls.jsonl (no spec ran). */
export function loadSpecKnowledge(dir) {
  const file = path.join(dir, 'urls.jsonl');
  if (!dir || !existsSync(file)) return null;
  const rows = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim()).flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  let questions = [];
  try { questions = JSON.parse(readFileSync(path.join(dir, 'open-questions.json'), 'utf8')); } catch { /* none recorded */ }
  return { dir, ...specDiscovery(rows, questions) };
}
export async function discover(args, page) {
  return (await discoverPages(args, page)).urls;
}

// The shared live-session hooks (throttle, browser-state jar, bot signals) ride the same loader.
const sharedLiveSession = liveSession;
async function sharedNavigate(page, url, navigate) {
  const { runLiveNavigation } = crawlerLiveBindings(await sharedLiveSession());
  return runLiveNavigation(page, url, navigate);
}
async function persistSharedState(page, url = page.url()) {
  const { persistLiveStorageState } = crawlerLiveBindings(await sharedLiveSession());
  return persistLiveStorageState(page, url);
}
async function dropSharedState(url) {
  const { dropLiveStorageState } = crawlerLiveBindings(await sharedLiveSession());
  return dropLiveStorageState(url);
}
async function recordSharedBotSignal(url, response) {
  const { recordLiveBotSignal, liveResponseSignalRecorded } = crawlerLiveBindings(await sharedLiveSession());
  if (liveResponseSignalRecorded(response)) return false;
  return recordLiveBotSignal(url);
}
async function recordSharedSuccess(url) {
  const { recordLiveNavigationSuccess } = crawlerLiveBindings(await sharedLiveSession());
  return recordLiveNavigationSuccess(url);
}

// The shared consent pass (stardust/scripts/browser.mjs acceptConsent — the vendor list every
// gate instrument uses) runs first (liveSession above); the passes below stay the fallback when it misses.
// `watch` (--dynamics): → { asks, answer, looked }, what on the page speaks of cookies or consent before anything of it is taken out, the press that answered, and whether the look right
// before that ran.
export async function dismissConsent(page, { overlays = false, watch = false } = {}) {
  const { acceptConsent } = await liveSession();
  const asks = watch ? await page.evaluate(consentTracesInPage).catch(() => []) : [];
  if (watch) await page.evaluate(watchPresses).catch(() => {});
  let notDrawn = false; const shared = await acceptConsent(page).catch((e) => { notDrawn = e.notDrawn === true; return null; });
  if (shared) console.error(`[crawl] consent dismissed via ${shared}`);
  const sels = ['#onetrust-accept-btn-handler', '.truste-button2', '[aria-label*="Accept" i]',
    'button[id*="accept" i]', 'button[class*="accept" i]'];
  let matched = Boolean(shared);
  for (const s of matched ? [] : sels) {
    const el = await page.$(s);
    if (el) { await el.click().catch(() => {}); matched = true; await page.waitForTimeout(300); break; }
  }
  // Usercentrics renders inside shadow DOM (#usercentrics-root) — regular
  // selectors can't reach it (tools-retailer e2e finding).
  const ucMatched = !matched && await page.evaluate(() => {
    const root = document.querySelector('#usercentrics-root')?.shadowRoot;
    if (root) {
      const btn = root.querySelector('[data-testid="uc-deny-all-button"], [data-testid="uc-accept-all-button"]');
      if (btn) { btn.click(); return true; }
    }
    return false;
  }).catch(() => false);
  // Text-match fallback, only when the selector pass matched NOTHING (two field
  // harvests, 2026-08: two different consent widgets — a custom
  // dialog, cookieconsent's a.cc-btn — were missed by the list above; on
  // one of them the banner baked into the ground-truth screenshot AND repeated at
  // all 7 stitch seams → 32% false pixel diff). Guards keep it from ever
  // hitting an in-content link: exact match on a short consent label (≤25
  // chars after whitespace collapse), visible, and inside a fixed/sticky or
  // high-z overlay container. Worst case = today's behavior (banner stays).
  if (!matched && !ucMatched) {
    const hit = await page.evaluate(() => {
      const LABELS = new Set(['accept', 'accept all', 'allow all', 'agree', 'ok', 'decline',
        'alle akzeptieren', 'accepter']);
      const inOverlay = (el) => {
        for (let n = el; n && n !== document.documentElement; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.position === 'fixed' || cs.position === 'sticky') return true;
          if (cs.position !== 'static' && +cs.zIndex >= 100) return true;
        }
        return false;
      };
      for (const el of document.querySelectorAll('button, a, [role="button"]')) {
        const t = (el.textContent || '').replace(/\s+/g, ' ').trim();
        if (!t || t.length > 25 || !LABELS.has(t.toLowerCase())) continue;
        const cs = getComputedStyle(el);
        const r = el.getBoundingClientRect();
        if (cs.display === 'none' || cs.visibility === 'hidden' || r.width < 2 || r.height < 2) continue;
        if (!inOverlay(el)) continue;
        el.click();
        return t;
      }
      return null;
    }).catch(() => null);
    if (hit) { console.error(`[crawl] consent dismissed via text-match fallback ("${hit}")`); await page.waitForTimeout(300); }
  }
  await page.waitForTimeout(300);
  const answer = watch ? await page.evaluate(lastPress).catch(() => null) : null;
  const last = watch ? await page.evaluate(consentTracesInPage).catch(() => null) : null; // null: the look itself failed, that is no page without a question
  asks.push(...(last || []));
  // assert: prune any consent container still present (don't leave it for capture).
  await page.evaluate((overlays) => {
    document.querySelectorAll('#onetrust-banner-sdk, #truste-consent-track, #usercentrics-root, [class*="cookie" i][class*="banner" i], [id*="consent" i]')
      .forEach((n) => n.remove());
    // --consent-overlays only (a CMP panel id'd like '#CookieReportsPanel' slips the names above):
    // an element named cookie/consent/gdpr inside a fixed/sticky or high-z overlay is removed.
    if (overlays) {
      const NAME = /cookie|consent|gdpr/i;
      const overlay = (el) => {
        for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
          const cs = getComputedStyle(n);
          if (cs.position === 'fixed' || cs.position === 'sticky') return true;
          if (cs.position !== 'static' && +cs.zIndex >= 100) return true;
        }
        return false;
      };
      for (const el of [...document.querySelectorAll('[id], [class]')]) {
        if (!el.isConnected || el.closest('main article')) continue;
        const name = (el.id || '') + ' ' + (typeof el.className === 'string' ? el.className : '');
        if (NAME.test(name) && overlay(el)) el.remove();
      }
    }
  }, overlays);
  return { asks, answer, looked: last !== null && !notDrawn, notDrawn };
}

/**
 * Runs IN THE PAGE: everything that speaks of cookies or consent, for whoever has to know whether this page asks (dynamics/scripts/live-tags.mjs judges it): labels of buttons and
 * links, names (id, class), boxes that lie over the page, frames. `in`: the names around it, to tell a known service's box from the site's own. Shadow roots that are open are read too.
 */
export function consentTracesInPage() {
  const WORDS = /cookie|consent|gdpr|dsgvo|rgpd|privacy|privatsph|datenschutz|einwillig|confidentialit|vie priv|privacidad|privacidade|consenso|toestemming|samtyk|ev\u00e4ste|ciasteczk|zgod|souhlas|do not sell/i; const NAMES = /cookie|consent|gdpr|dsgvo|rgpd/i;
  const rows = new Map(); const nameOf = (e) => `${e.id ? `#${e.id}` : ''}${typeof e.className === 'string' && e.className.trim() ? `.${e.className.trim().replace(/\s+/g, '.')}` : ''}`; const up = (e) => e.parentElement || (e.getRootNode() || {}).host;
  const around = (e) => { const l = []; for (let n = up(e); n && l.length < 8; n = up(n)) { const x = nameOf(n); if (x && !/^(HTML|BODY)$/.test(n.tagName)) l.push(x); } return l.join(' ').slice(0, 300); };
  const seen = (e) => { const b = e.getBoundingClientRect(); return b.width > 1 && b.height > 1 && e.checkVisibility({ visibilityProperty: true, opacityProperty: true }); };
  const add = (kind, e, text, more = {}) => { const t = String(text).replace(/\s+/g, ' ').trim().slice(0, 120); const k = `${kind} ${t}`; const old = rows.get(k); if (old) old.seen ||= seen(e); else if (rows.size < 60) rows.set(k, { kind, text: t, seen: seen(e), in: around(e), ...more }); };
  const read = (root) => {
    for (const e of root.querySelectorAll('*')) {
      if (e.shadowRoot) read(e.shadowRoot); if (/^(SCRIPT|STYLE|LINK|META|TEMPLATE|SVG|PATH)$/i.test(e.tagName)) continue; // eslint-disable-line no-continue
      const control = e.matches('a, button, summary, [role=button], input[type=button], input[type=submit]'); const label = control ? [e.innerText || e.value, e.getAttribute('aria-label'), e.title].find((x) => WORDS.test(x || '')) : null;
      if (label && label.length < 160) add('label', e, label, e.matches('a[href]') ? { href: e.getAttribute('href').slice(0, 200) } : {});
      if (NAMES.test(nameOf(e))) add('name', e, nameOf(e), { tag: e.tagName.toLowerCase() });
      if (e.tagName === 'IFRAME' && NAMES.test(`${e.src} ${e.title}`)) add('frame', e, `${e.title} ${e.src.split('?')[0]}`);
      else if (!control && (/^(fixed|sticky)$/.test(getComputedStyle(e).position) || e.matches('dialog, [role=dialog], [role=alertdialog], [aria-modal=true]')) && WORDS.test(e.innerText || '') && e.innerText.length < 4000 && e.querySelector('button, a, [role=button], input')) add('box', e, e.innerText, { name: nameOf(e).slice(0, 120) });
    }
  };
  read(document); return [...rows.values()];
}
/** Runs IN THE PAGE: keeps each press with its time, for the step that answers the cookie question. Presses made by a script count too. */
function watchPresses() {
  const WORDS = /cookie|consent|gdpr|dsgvo|rgpd|privacy|privatsph|datenschutz|einwillig|confidentialit|privacidad|consenso|toestemming|samtyk/i; const up = (n) => n.parentElement || (n.getRootNode() || {}).host;
  const l = []; const on = (ev) => { const t = ev.composedPath?.()[0] || ev.target; const e = t.closest?.('a, button, [role=button], input') || t; let about = false; const names = []; for (let n = e; n && n !== document.body && n !== document.documentElement; n = up(n)) { const text = n.innerText || ''; const name = `${n.id} ${typeof n.className === 'string' ? n.className : ''}`; names.push(name.trim()); if (text.length < 4000 && WORDS.test(`${name} ${text}`)) about = true; } l.push({ at: performance.timeOrigin + performance.now(), e, about, label: (e.innerText || e.value || e.getAttribute?.('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80), in: names.filter(Boolean).join(' ').slice(0, 300) }); };
  window.addEventListener('click', on, true); window.stardustPresses = { l, off: () => window.removeEventListener('click', on, true) };
}
/** Runs IN THE PAGE: the last of them, when it was on something that speaks of cookies and that is gone now: that was the answer. */
function lastPress() {
  const s = window.stardustPresses; if (!s) return null; s.off(); delete window.stardustPresses; const { e, ...x } = s.l.at(-1) || {}; if (!e) return null; const b = e.getBoundingClientRect();
  return { ...x, gone: !e.isConnected || b.width < 2 || b.height < 2 || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) || b.top >= window.innerHeight || b.bottom <= 0 };
}

// Favicon — captured on the ENTRY page in ALL modes (healthcare-site harvest, 2026-08:
// bounded --pages extracts skip Phase 3 (brand surface) where favicon capture
// otherwise lives, and deploy's favicon step then skips SILENTLY — the deployed
// site shipped the default icon). One cheap request. The fetch runs in-page so
// it inherits the context's fingerprint + cookies — bot-walled origins usually
// serve assets even when pages are challenged.
async function captureFavicon(page, args) {
  try {
    const fetchIcon = (u) => page.evaluate(async (iconUrl) => {
      try {
        const r = await fetch(iconUrl);
        if (!r.ok) return null;
        return { type: r.headers.get('content-type') || '', bytes: [...new Uint8Array(await r.arrayBuffer())] };
      } catch { return null; }
    }, u);
    const href = await page.evaluate(() => document.querySelector('link[rel~="icon" i]')?.href || null);
    const fallback = new URL('/favicon.ico', args.origin).href;
    let url = href || fallback;
    let res = await fetchIcon(url);
    // a cross-origin <link> icon (CDN-hosted) dies on the CORS-bound in-page
    // fetch even when the asset is fine — retry the same-origin /favicon.ico
    // before giving up.
    if ((!res || !res.bytes.length) && url !== fallback) { url = fallback; res = await fetchIcon(url); }
    if (!res || !res.bytes.length) return null;
    // content-type is authoritative for <ext> (a /favicon.ico path routinely
    // serves PNG); the URL path is the fallback, .ico the default.
    const extFromType = /svg/.test(res.type) ? 'svg' : /png/.test(res.type) ? 'png'
      : /jpe?g/.test(res.type) ? 'jpg' : /gif/.test(res.type) ? 'gif'
        : /webp/.test(res.type) ? 'webp' : /icon/.test(res.type) ? 'ico' : '';
    const extFromPath = (path.extname(new URL(url).pathname).slice(1) || '').toLowerCase();
    const ext = extFromType || extFromPath || 'ico';
    await mkdir(path.join(args.out, 'assets'), { recursive: true });
    const file = `assets/favicon.${ext}`;
    await writeFile(path.join(args.out, file), Buffer.from(res.bytes));
    return { url, file };
  } catch { return null; }
}

// ---- the capture, run in-page; returns the per-page record + hardening signals ----
// ---- dynamic-surface evidence (network side) — OPT-IN (`--dynamics`) --------
// Records WHAT the page fetched while rendering — never what it means. Cheap
// per-page REACH signals for the dynamics sub-skill: `dynamics-detect.mjs`
// probes archetypes in depth and folds these per-page sections (`--reach`) into
// each finding's reach. Migration-bound: prepare-migration, replica and migrate
// pass `--dynamics`; a bare extract, uplift and audit never do (dynamics is a
// migration concern, not a redesign one).
const DYNAMIC_MAX_ENDPOINTS = 150;
const DYNAMIC_MAX_HOSTS = 60;
const DYNAMIC_MAX_SCRIPTS = 250;
const JSON_CT = /application\/(json|[a-z0-9.+-]*\+json)|text\/json|application\/graphql/i;

// collapse ids so /api/products/1234 and /api/products/5678 read as one endpoint
function pathPattern(u) {
  return u.pathname
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '{uuid}')
    .replace(/\/[0-9a-f]{16,}(?=\/|$)/gi, '/{hash}')
    .replace(/\/\d+(?=\/|$)/g, '/{n}');
}
function queryKeys(u) { return [...new Set([...u.searchParams.keys()])].sort(); }
// loose eTLD+1: enough to tell cdn.brand.com from analytics.vendor.com
function registrable(host) { return host.split('.').slice(-2).join('.'); }

/** A script's address, without what belongs to one visit; the id of a tag container stays. */
function scriptAddress(url) {
  const u = new URL(url); const keep = new URLSearchParams();
  for (const k of ['id', 'l', 'gtm_auth', 'gtm_preview', 'gtm_cookies_win']) if (u.searchParams.has(k)) keep.set(k, u.searchParams.get(k));
  return `${u.origin}${u.pathname}${[...keep].length ? `?${keep}` : ''}`;
}
/**
 * Every script the page itself asks for, in this order: who asked (the page, or the hosts of the scripts that did), and whether it was before or after the cookie
 * question was answered. A copy of the site needs both to load the customer's tags as the live page does: some wait for the answer, some bring the question along.
 * → finish(): { list: [{ src, by: [hosts], after: true | false | null }], answered: true | false, answer: { label, in: the names around the button } , asks: what speaks of cookies or consent on the
 * page (consentTracesInPage), looked: false when the look before anything was taken out, or the one at the end, failed, remembered: an earlier page's answer was still known, layer, defaults: what the page told
 * Google's consent mode before its container, configs: the ids it starts in Google's tag itself, data: the names of what else it told it }. A page without this protocol has none of it.
 */
async function recordScripts(page) {
  const rows = []; let main = null; let cdp = null; let remembered = false;
  try { cdp = await page.context().newCDPSession(page); } catch { return { finish: async () => null }; }
  cdp.on('Network.requestWillBeSent', (e) => {
    if (e.type !== 'Script' || (main && e.frameId !== main) || rows.length >= DYNAMIC_MAX_SCRIPTS || !/^https?:/.test(e.request.url)) return;
    const by = new Set(); const add = (u) => { try { by.add(new URL(u).host); } catch { /* an inline script without an address */ } }; const stack = (t) => { (t?.callFrames || []).forEach((f) => add(f.url)); if (t?.parent) stack(t.parent); };
    if (e.initiator?.url) add(e.initiator.url); stack(e.initiator?.stack); rows.push({ src: scriptAddress(e.request.url), by: [...by].slice(0, 6), at: e.wallTime * 1000 });
  });
  try { main = (await cdp.send('Page.getFrameTree')).frameTree.frame.id; await cdp.send('Network.enable'); const kept = await page.context().storageState(); remembered = kept.cookies.length + kept.origins.length > 0; } catch { return { finish: async () => null }; }
  return {
    // consent: what dismissConsent saw and pressed, null when nobody looked for a question
    finish: async (consent = null) => {
      const answer = consent?.answer?.about && consent.answer.gone ? consent.answer : null; const pressed = answer?.at ?? null; const end = await page.evaluate(consentTracesInPage).catch(() => null); const asks = [...new Map([...(consent?.asks || []), ...(end || [])].map((x) => [`${x.kind} ${x.text}`, x])).values()].slice(0, 60);
      const told = await page.evaluate(() => {
        const layer = [...document.scripts].map((e) => /googletagmanager\.com\/gt(?:m\.js|ag\/js)\?.*[?&]l=([\w$]+)/.exec(e.src)?.[1]).find(Boolean) || 'dataLayer'; const all = Array.isArray(window[layer]) ? [...window[layer]] : []; const start = all.findIndex((x) => x?.event === 'gtm.js'); const before = start < 0 ? all : all.slice(0, start);
        const plain = (x) => { try { return JSON.parse(JSON.stringify(x)); } catch { return null; } };
        return { layer, defaults: before.filter((x) => x?.[0] === 'consent' && x[1] === 'default').map((x) => plain(x[2])).filter(Boolean).slice(0, 10), configs: all.filter((x) => x?.[0] === 'config' && typeof x[1] === 'string').map((x) => [x[1], plain(x[2] || null)]).slice(0, 10), data: [...new Set(before.filter((x) => x && x.length === undefined && !x.event).flatMap((x) => Object.keys(x)))].slice(0, 20) };
      }).catch(() => ({}));
      return { answered: pressed !== null, ...(answer && { answer: { label: answer.label, in: answer.in } }), remembered, looked: end !== null && (consent ? consent.looked : true), asks, ...told, list: rows.map(({ at, ...r }) => ({ ...r, after: pressed === null ? null : at > pressed })) };
    },
  };
}

function attachDynamicRecorder(page) {
  const endpoints = new Map(); // "METHOD host/path-pattern" → row
  const scriptHosts = new Map(); // host → count
  let truncated = false;
  page.on('response', (resp) => {
    try {
      const req = resp.request();
      const type = req.resourceType();
      const ct = (resp.headers()['content-type'] || '').split(';')[0].trim().toLowerCase();
      const u = new URL(resp.url());
      if (!/^https?:$/.test(u.protocol)) return;
      if (type === 'script') { scriptHosts.set(u.host, (scriptHosts.get(u.host) || 0) + 1); return; }
      if (type === 'document') return; // the page itself (and iframes' documents)
      const dataLike = type === 'xhr' || type === 'fetch' || type === 'eventsource' || JSON_CT.test(ct);
      if (!dataLike) return;
      const method = req.method();
      const key = `${method} ${u.host}${pathPattern(u)}`;
      const len = Number(resp.headers()['content-length']) || null;
      const row = endpoints.get(key);
      if (row) { row.hits += 1; if (len) row.bytes = Math.max(row.bytes || 0, len); return; }
      if (endpoints.size >= DYNAMIC_MAX_ENDPOINTS) { truncated = true; return; }
      endpoints.set(key, {
        method, host: u.host, path: pathPattern(u), query: queryKeys(u), resourceType: type,
        contentType: ct || null, status: resp.status(), bytes: len, hits: 1, example: `${u.origin}${u.pathname}`,
      });
    } catch { /* evidence only — never fail a capture on it */ }
  });
  return {
    finish(finalUrl) {
      const site = registrable(new URL(finalUrl).host);
      return {
        endpoints: [...endpoints.values()].map((r) => ({ ...r, sameSite: registrable(r.host) === site })),
        thirdPartyScriptHosts: [...scriptHosts.entries()]
          .filter(([h]) => registrable(h) !== site)
          .sort((a, b) => b[1] - a[1]).slice(0, DYNAMIC_MAX_HOSTS)
          .map(([host, count]) => ({ host, count })),
        truncated,
      };
    },
  };
}

// site-level roll-up (written to _crawl-log.json#dynamicSurface): which
// endpoints / hosts / frameworks / form targets recur across pages, with up to
// three example slugs each — the view Phase 4.5 reads first.
function newDynamicRollup() {
  return { endpoints: new Map(), thirdPartyScriptHosts: new Map(), frameworkHints: new Map(), globalState: new Map(), formTargets: new Map(), pages: 0, pagesWithSameSiteData: 0, pagesWithSearchForm: 0, pagesHydrated: 0, truncatedPages: 0 };
}
function bump(map, key, slug, extra) {
  const row = map.get(key) || { ...extra, pages: 0, examples: [] };
  row.pages += 1;
  if (row.examples.length < 3) row.examples.push(slug);
  map.set(key, row);
}
function rollupDynamic(acc, d, slug) {
  acc.pages += 1;
  if (d.truncated) acc.truncatedPages += 1;
  if (d.summary.sameSiteEndpoints) acc.pagesWithSameSiteData += 1;
  if (d.summary.searchForms) acc.pagesWithSearchForm += 1;
  if (d.summary.hydrated) acc.pagesHydrated += 1;
  for (const e of d.endpoints) bump(acc.endpoints, `${e.method} ${e.host}${e.path}`, slug, { method: e.method, host: e.host, path: e.path, query: e.query, resourceType: e.resourceType, contentType: e.contentType, sameSite: e.sameSite, example: e.example });
  for (const h of d.thirdPartyScriptHosts) bump(acc.thirdPartyScriptHosts, h.host, slug, { host: h.host });
  for (const f of d.frameworkHints) bump(acc.frameworkHints, f, slug, { hint: f });
  for (const g of d.globalState) bump(acc.globalState, g, slug, { name: g });
  for (const f of d.forms) bump(acc.formTargets, `${f.method} ${f.action || '(js-handled)'}`, slug, { action: f.action, method: f.method, sameOrigin: f.sameOrigin, search: f.search, fieldNames: f.fieldNames });
}
function finalizeDynamic(acc) {
  const list = (m, cap) => [...m.values()].sort((a, b) => b.pages - a.pages).slice(0, cap);
  return {
    pages: acc.pages,
    pagesWithSameSiteData: acc.pagesWithSameSiteData,
    pagesWithSearchForm: acc.pagesWithSearchForm,
    pagesHydrated: acc.pagesHydrated,
    truncatedPages: acc.truncatedPages,
    endpoints: list(acc.endpoints, 300),
    thirdPartyScriptHosts: list(acc.thirdPartyScriptHosts, DYNAMIC_MAX_HOSTS),
    frameworkHints: list(acc.frameworkHints, 20),
    globalState: list(acc.globalState, 20),
    formTargets: list(acc.formTargets, 50),
  };
}

function capture() {
  const vis = (el) => {
    if (!el || el.nodeType !== 1) return false;
    if (el.closest('[aria-hidden="true"],[hidden]')) return false;
    const cs = getComputedStyle(el);
    if (cs.display === 'none' || cs.visibility === 'hidden' || +cs.opacity === 0) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 2 || r.height < 2) return false; // zero-area
    if (r.bottom < -2000 || r.right < -2000) return false; // far off-screen
    return true;
  };
  const INTERSTITIAL = /(temporarily unavailable|page unavailable|continuing to a page|go back to spanish|continue in english|this site uses cookies|accept all cookies|change cookie settings|privacy notice)/i;
  const isInterstitial = (t) => t && INTERSTITIAL.test(t.trim());

  let filtered = 0;
  const text = (el) => (el.textContent || '').replace(/\s+/g, ' ').trim();

  const meta = (n) => document.querySelector(`meta[name="${n}"]`)?.content
    || document.querySelector(`meta[property="${n}"]`)?.content || null;

  // headings: visible only, drop interstitial copy
  const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6')].filter((h) => {
    if (!vis(h)) return false;
    if (isInterstitial(text(h))) { filtered += 1; return false; }
    return true;
  }).map((h) => ({ tag: h.tagName.toLowerCase(), text: text(h) })).filter((h) => h.text);

  const main = document.querySelector('main') || document.body;
  // body paragraphs: visible, non-interstitial
  const body = [...main.querySelectorAll('p,blockquote,li')].filter((p) => {
    if (!vis(p)) return false;
    const t = text(p);
    if (!t || t.length < 2) return false;
    if (isInterstitial(t)) { filtered += 1; return false; }
    return true;
  }).map(text);

  // CTAs (visible button-like)
  const ctas = [...document.querySelectorAll('a[href],button,[role="button"]')].filter(vis)
    .map((a) => ({ label: text(a), href: a.getAttribute('href') || null }))
    .filter((c) => c.label && !isInterstitial(c.label)).slice(0, 100);

  // links
  const links = [...new Set([...document.querySelectorAll('a[href]')].map((a) => a.href))];

  // media — tracking pixels (lone off-origin <=2px) do NOT count as media
  const imgs = [...document.querySelectorAll('img')].map((im) => ({
    src: im.currentSrc || im.src, alt: im.alt || '', w: im.naturalWidth, h: im.naturalHeight,
  }));
  const realImgs = imgs.filter((im) => im.src && im.w > 2 && im.h > 2
    && !/(^data:|1x1|pixel|track|beacon|\/p\?|\/b\?)/i.test(im.src));
  const cssBgs = [];
  for (const el of document.querySelectorAll('*')) {
    const bg = getComputedStyle(el).backgroundImage;
    if (bg && bg !== 'none' && /url\(/.test(bg)) {
      const r = el.getBoundingClientRect();
      const m = bg.match(/url\(["']?([^"')]+)/);
      if (r.width >= 100 && r.height >= 80 && m) cssBgs.push(m[1]);
    }
  }

  // MODAL / AJAX detail: read textContent of dialog/modal containers EVEN IF hidden
  // (XHR-populated detail sits in a display:none .modal until opened).
  const modals = [...document.querySelectorAll('[role="dialog"],[aria-modal="true"],.modal,.modal-content')]
    .map((m) => text(m)).filter((t) => t && t.length > 40).slice(0, 10);

  const mainText = text(main);
  // custom props — discovery-vs-value split:
  //   * the stylesheet walk DISCOVERS property NAMES declared on :root/html-ish
  //     selectors, recursing into @media/@supports groups AND @import'ed sheets
  //     (a CSSImportRule exposes .styleSheet, not .cssRules — WordPress/legacy
  //     CMS token sheets commonly arrive via @import);
  //   * the recorded VALUE is always the LIVE one from
  //     getComputedStyle(documentElement). A declared value is accepted as
  //     fallback ONLY from unconditional rules (not inside any grouping rule
  //     with a condition, nor a conditional @import/link media) whose selector
  //     list contains exactly ':root' or 'html'. Names that only appear in
  //     conditional/themed rules (e.g. `:root.dark`, `@media (…)`) and compute
  //     empty are skipped — the rendered page never used them.
  const propNames = new Set();
  const declaredFallback = {};
  const isConditionalMedia = (media) => !!(media && media.mediaText && !/^(all)?$/i.test(media.mediaText.trim()));
  const walkRules = (rules, conditional) => {
    for (const rule of rules || []) {
      if (rule.type === 3 /* CSSRule.IMPORT_RULE */ || (typeof CSSImportRule !== 'undefined' && rule instanceof CSSImportRule)) {
        try {
          if (rule.styleSheet) walkRules(rule.styleSheet.cssRules, conditional || isConditionalMedia(rule.media));
        } catch { /* cross-origin imported sheet */ }
        continue;
      }
      if (rule.style && rule.selectorText) {
        const selectors = rule.selectorText.split(',').map((s) => s.trim());
        if (selectors.some((s) => /^(:root|html)\b/.test(s))) {
          const unconditionalRoot = !conditional && selectors.some((s) => s === ':root' || s === 'html');
          for (const p of rule.style) {
            if (!p.startsWith('--')) continue;
            propNames.add(p);
            // last unconditional exact-:root/html declaration wins (cascade order)
            if (unconditionalRoot) declaredFallback[p] = rule.style.getPropertyValue(p).trim();
          }
        }
      }
      if (rule.cssRules && rule.cssRules.length) {
        // grouping rule: @media/@supports carry a condition; @layer etc. do not
        const groupConditional = conditional || typeof rule.conditionText === 'string';
        try { walkRules(rule.cssRules, groupConditional); } catch { /* skip */ }
      }
    }
  };
  for (const sheet of document.styleSheets) {
    try { walkRules(sheet.cssRules, isConditionalMedia(sheet.media)); } catch { /* cross-origin sheet */ }
  }
  for (const p of document.documentElement.style) {
    if (p.startsWith('--')) {
      propNames.add(p);
      declaredFallback[p] = document.documentElement.style.getPropertyValue(p).trim();
    }
  }
  const rootStyle = getComputedStyle(document.documentElement);
  const customProps = {};
  for (const name of propNames) {
    const live = rootStyle.getPropertyValue(name).trim();
    if (live) customProps[name] = live;
    else if (declaredFallback[name]) customProps[name] = declaredFallback[name];
    // else: conditional/themed-only name with empty computed value — skip
  }

  // substance / SPA-shell signal
  const distinctHeadings = new Set(headings.map((h) => h.text)).size;
  const spaShellSuspect = distinctHeadings < 2 && mainText.length < 200 && realImgs.length === 0;

  // content hash for cross-page duplicate detection (detail == listing)
  const contentHash = `${headings.map((h) => h.text).join('|')}::${mainText.slice(0, 4000)}`;

  // code blocks: pre/code contents verbatim (stardust-style e2e finding — on a
  // developer-tool site the install commands are the most load-bearing content
  // and innerText body capture skips them). Visible pres only; innerText keeps
  // line structure.
  const codeBlocks = [...document.querySelectorAll('pre')].filter(vis)
    .map((el) => (el.innerText || '').trim()).filter(Boolean);

  // dynamic-surface evidence (DOM side): data blobs, hydration hints, forms.
  // Evidence only — prepare-migration Phase 4.5 classifies; merged with the
  // network-side recorder into `dynamic` by capturePage.
  const inlineData = [...document.querySelectorAll('script[type^="application/"][type*="json"],script#__NEXT_DATA__')]
    .filter((s) => !/ld\+json/i.test(s.type || ''))
    .slice(0, 20)
    .map((s) => {
      let keys = null;
      try { const j = JSON.parse(s.textContent); keys = j && typeof j === 'object' ? Object.keys(j).slice(0, 12) : null; } catch { /* not parseable */ }
      return { id: s.id || null, type: s.type || null, bytes: (s.textContent || '').length, topLevelKeys: keys };
    });
  const globalState = ['__NEXT_DATA__', '__NUXT__', '__INITIAL_STATE__', '__PRELOADED_STATE__', '__APOLLO_STATE__', '__remixContext', '__SVELTEKIT__', 'drupalSettings', 'wpApiSettings', 'Shopify', 'dataLayer']
    .filter((k) => { try { return k in window; } catch { return false; } });
  const q = (sel) => { try { return !!document.querySelector(sel); } catch { return false; } };
  const frameworkHints = [
    q('#__next') && 'next',
    q('#___gatsby') && 'gatsby',
    q('#__nuxt,#__layout') && 'nuxt',
    q('[data-reactroot],[data-reactid]') && 'react',
    q('[ng-version]') && 'angular',
    q('[data-v-app],[data-server-rendered]') && 'vue',
    q('[data-sveltekit-preload-data],[data-sveltekit-hydrate]') && 'sveltekit',
    q('astro-island') && 'astro',
    q('[data-turbo],[data-turbolinks]') && 'turbo',
    q('[data-wf-page],[data-wf-site]') && 'webflow',
    q('link[href*="/wp-content/"],script[src*="/wp-content/"]') && 'wordpress',
    q('script[src*="cdn.shopify.com"]') && 'shopify',
    q('.hs-form,[data-hs-forms-root],script[src*="hsforms"]') && 'hubspot-forms',
    q('script[src*="marketo"],form[id^="mktoForm"]') && 'marketo-forms',
    q('.aem-Grid,[data-cmp-is]') && 'aem-sites',
  ].filter(Boolean);
  const forms = [...document.querySelectorAll('form')].filter(vis).slice(0, 20).map((f) => {
    const inputs = [...f.querySelectorAll('input,select,textarea')].filter((i) => !['hidden', 'submit', 'button', 'reset'].includes((i.type || '').toLowerCase()));
    const names = inputs.map((i) => i.name || i.id || '').filter(Boolean);
    const rawAction = f.getAttribute('action');
    let action = null;
    try { action = new URL(rawAction || location.href, location.href); } catch { /* keep null */ }
    const search = f.getAttribute('role') === 'search'
      || inputs.some((i) => (i.type || '').toLowerCase() === 'search')
      || names.some((n) => /^(q|s|query|search|keyword|keywords|term)$/i.test(n))
      || (!!action && /search/i.test(action.pathname));
    return {
      action: action ? `${action.origin}${action.pathname}` : null,
      hasAction: !!rawAction, // no action attribute → almost always JS-submitted
      method: (f.getAttribute('method') || 'get').toLowerCase(),
      sameOrigin: action ? action.origin === location.origin : true,
      fieldCount: inputs.length,
      fieldNames: [...new Set(names)].slice(0, 12),
      search,
    };
  });
  const ariaLiveRegions = document.querySelectorAll('[aria-live]:not([aria-live="off"])').length;
  // reach signals for dynamics-detect --reach: modal-trigger markers and player ids per page
  const triggers = [...document.querySelectorAll('a, button')].map((el) => {
    const cls = el.getAttribute('class') || ''; const attrs = [...el.attributes].map((a) => a.name);
    const marker = (cls.match(/[\w-]*(modal|dialog|lightbox|popup)[\w-]*/i) || [])[0] || attrs.find((n) => /modal|dialog|lightbox|popup/i.test(n)) || (el.getAttribute('aria-haspopup') === 'dialog' ? 'aria-haspopup=dialog' : null);
    return marker && !/close|dismiss/i.test(cls) ? { marker, href: el.getAttribute('href') || null } : null;
  }).filter(Boolean).slice(0, 40);
  const mediaIds = [...document.querySelectorAll('video-js, [data-video-id], [data-videoid], iframe[src*="player" i]')].map((el) => el.getAttribute('data-video-id') || el.getAttribute('data-videoid') || el.getAttribute('src')).filter(Boolean).slice(0, 20);

  return {
    dynamicDom: { inlineData, globalState, frameworkHints, forms, ariaLiveRegions, triggers, mediaIds },
    finalUrl: location.href,
    title: document.title || null,
    description: meta('description'),
    og: { title: meta('og:title'), description: meta('og:description'), image: meta('og:image'), type: meta('og:type') },
    headings,
    body,
    codeBlocks,
    ctas,
    links,
    media: {
      imgs: realImgs,
      allImgCount: imgs.length,
      cssBackgrounds: [...new Set(cssBgs)],
      modals,
      videos: [...document.querySelectorAll('video')].filter(vis).map((v) => ({
        src: v.currentSrc || v.src || v.querySelector('source')?.src || null,
        poster: v.poster || null,
        autoplay: v.autoplay,
        loop: v.loop,
        muted: v.muted,
      })),
      iframes: [...document.querySelectorAll('iframe')].filter(vis).map((f) => ({
        src: f.src || null,
        title: f.title || null,
      })),
    },
    customProps,
    _signals: {
      filteredInterstitials: filtered,
      distinctHeadings,
      mainTextLen: mainText.length,
      realImageCount: realImgs.length,
      trackingOnlyMedia: imgs.length > 0 && realImgs.length === 0,
      spaShellSuspect,
    },
    _contentHash: contentHash,
  };
}

/**
 * The page's screenshot for the vision gate (#602) → { mode, pageSize, layoutOverflow, reason }. The page is measured
 * first (live-session pageSizeInPage / shotPlan): a page at Chrome's layout maximum — a CSS defect on the source — or
 * wider than 4 viewports gets the viewport only, a page taller than SHOT_MAX_HEIGHT is captured down to it ('capped'),
 * any other page in full. A full-page capture that throws is retried viewport-only on the same page — unless the
 * renderer crashed: then on a fresh page from `reopen` (null = none), closed afterwards, never on the dead one.
 * mode: 'fullPage' | 'capped' | 'viewport' | 'failed'; `reason` says why a capture is less than the full page.
 */
export async function screenshotPage(page, shotPath, { reopen = null } = {}) {
  const { pageSizeInPage, shotPlan, layoutOverflow } = await liveSession();
  let crashed = false;
  if (typeof page.on === 'function') page.on('crash', () => { crashed = true; });
  const viewport = (typeof page.viewportSize === 'function' && page.viewportSize()) || CRAWL_CONTEXT.viewport;
  const measured = await page.evaluate(pageSizeInPage).catch(() => null);
  const pageSize = measured && Number.isFinite(measured.w) && Number.isFinite(measured.h) ? { w: measured.w, h: measured.h } : null;
  const plan = shotPlan(pageSize, viewport.width);
  const out = { mode: plan.mode, pageSize, layoutOverflow: Boolean(layoutOverflow(pageSize)), reason: plan.reason };
  const viewportShot = async (p) => p.screenshot({ path: shotPath, fullPage: false, timeout: 30000 });
  if (plan.mode === 'viewport') {
    try { await viewportShot(page); } catch (e) { return { ...out, mode: 'failed', reason: `${plan.reason}; the viewport screenshot failed too (${String(e.message || e).split('\n')[0]})` }; }
    return out;
  }
  try {
    await page.screenshot({ path: shotPath, fullPage: true, timeout: 30000, ...(plan.clip ? { clip: plan.clip } : {}) });
    return out;
  } catch (e) {
    const why = String(e.message || e).split('\n')[0];
    let target = page;
    if (crashed || (typeof page.isClosed === 'function' && page.isClosed())) {
      if (!reopen) return { ...out, mode: 'failed', reason: `the renderer crashed during the full-page screenshot (${why})` };
      try { target = await reopen(); } catch (re) { return { ...out, mode: 'failed', reason: `the renderer crashed during the full-page screenshot (${why}); reopening the page failed (${String(re.message || re).split('\n')[0]})` }; }
    }
    try {
      await viewportShot(target);
      return { ...out, mode: 'viewport', reason: `the full-page screenshot failed (${why})${target === page ? '' : ' and crashed the renderer: the viewport came from a fresh page'}` };
    } catch (ve) {
      return { ...out, mode: 'failed', reason: `the full-page screenshot failed (${why}); the viewport screenshot too (${String(ve.message || ve).split('\n')[0]})` };
    } finally {
      if (target !== page) await target.close().catch(() => {});
    }
  }
}

// ---- what a requested URL is: classified at capture time ----
// The outcome names of spec-knowledge.mjs `outcome` (page, redirect, redirect-external, redirect-broken, http-<status>),
// plus what only the browser sees (auth-wall, soft-404). A redirect is no page: it becomes a crawl.redirects[] row, and
// its same-origin target is queued. The other outcomes are crawl.failures[] rows (RedirectBroken, AuthWall,
// SoftNotFound, HTTPError). playwright-recipe.md § Response validation has the table.
// The same-page rule is the master skill's lib/same-page.mjs (landedOn, TRACKING): the scheme, `www.`, a trailing
// slash, the fragment, the query order, tracking parameters and a query the server added do not count.
/** `href` without its tracking parameters and fragment: the url a redirect target is queued under. Pure. */
export function withoutTracking(href) {
  const u = new URL(href);
  for (const k of Array.from(u.searchParams.keys())) if (TRACKING.test(k)) u.searchParams.delete(k);
  u.hash = '';
  return u.href;
}
// A login page by its path: a /login, /log-in, /signin, /sign-in or /auth segment.
export const AUTH_PATH = /(?:^|\/)(?:log-?in|sign-?in|auth)(?:[/.]|$)/i;
// The heading of an error page that says the page is missing (the soft-404 reading of live-session's one-error-heading rule).
export const NOT_FOUND_HEADING = /\b(?:not found|404)\b|\bpage (?:does not|doesn['’]t|no longer) exists?\b/i;
// 500, 502 and 504 are retried once after RETRY_5XX_MS. A 503 with Retry-After is the shared throttle's (live-session).
export const RETRY_5XX_MS = 2000;
export const retryable5xx = (status, headers = {}) => [500, 502, 504].includes(status)
  || (status === 503 && !Object.keys(headers).some((h) => h.toLowerCase() === 'retry-after'));
/**
 * The HTTP redirect chain behind a navigation response, oldest first: [{ url, status }] for each 3xx hop, then the final
 * response. [] when the response was not redirected (or has no request: a stub).
 */
async function httpChain(resp) {
  const hops = [];
  let req = resp && typeof resp.request === 'function' ? resp.request().redirectedFrom() : null;
  while (req) {
    const r = await req.response().catch(() => null);
    hops.unshift({ url: req.url(), status: r ? r.status() : null });
    req = req.redirectedFrom();
  }
  return hops.length ? [...hops, { url: resp.url(), status: resp.status() }] : [];
}
/**
 * Watches the main frame for a navigation its own document starts (Chromium's Page.frameRequestedNavigation): `kind`
 * becomes 'meta' (a meta or header refresh) or 'js' (anything else). Without a CDP session `kind` stays null.
 */
async function watchClientNavigation(page) {
  const seen = { kind: null };
  try {
    const cdp = await page.context().newCDPSession(page);
    const { frameTree } = await cdp.send('Page.getFrameTree');
    cdp.on('Page.frameRequestedNavigation', (e) => {
      if (!seen.kind && e.frameId === frameTree.frame.id) seen.kind = /refresh/i.test(e.reason) ? 'meta' : 'js';
    });
    await cdp.send('Page.enable');
  } catch { /* no CDP session: a client redirect reads as 'js' */ }
  return seen;
}
/**
 * Keeps the latest main-frame document response (`last`): a client redirect loads a new document, and its status is the
 * one the captured page has, not the first navigation's. Without `page.on` (a stub) it stays null.
 */
function watchDocuments(page) {
  const seen = { last: null };
  try {
    page.on('response', (r) => {
      try {
        if (r.request().isNavigationRequest() && r.frame() === page.mainFrame()) seen.last = r;
      } catch { /* not a document */ }
    });
  } catch { /* no events */ }
  return seen;
}
/**
 * The outcome of a settled page that answered 2xx → null (a page), { errorClass, message, finalUrl, chain? } (AuthWall,
 * SoftNotFound, RedirectBroken) or { redirect: { url, kind, status, chain, target, external? } }, by the table of
 * playwright-recipe.md § Response validation step 3, checked in its order: login wall, soft 404, redirect. The entry
 * page is no login wall and is not compared with the fingerprint. Pure.
 */
export function landing({ url, finalUrl, chain = [], client = null, entry = false, probe = {}, fingerprint = null, notFoundHeading = null }) {
  const moved = !landedOn(url, finalUrl);
  if (AUTH_PATH.test(new URL(finalUrl).pathname) || probe.password) {
    // the entry page's login screen is captured as the one page (failure-modes.md § Login wall)
    return entry ? null : { errorClass: 'AuthWall', message: `login wall at ${finalUrl}${probe.password ? ' (a password field)' : ''}`, finalUrl };
  }
  const fingerprinted = !entry && Boolean(fingerprint && fingerprint.h1) && probe.title === fingerprint.title && probe.h1 === fingerprint.h1;
  if (notFoundHeading || fingerprinted) {
    const why = notFoundHeading ? `a small page under the heading "${notFoundHeading}"` : `the origin's not-found page ("${fingerprint.title}" / "${fingerprint.h1}")`;
    return moved
      ? { errorClass: 'RedirectBroken', message: `redirect target ${finalUrl} is a soft 404: ${why}`, finalUrl, ...(chain.length ? { chain } : {}) }
      : { errorClass: 'SoftNotFound', message: `soft 404 (HTTP 200): ${why}`, finalUrl };
  }
  if (!moved) return null;
  // 'http' when the HTTP chain itself ends on another page. A chain that lands on X, then a script that moves to Y, is
  // recorded as kind 'http' with target Y and a chain ending at X: rare, and both moves are in the row.
  const http = chain.length > 0 && !landedOn(url, chain[chain.length - 1].url);
  const external = !sameSite(finalUrl, url);
  return { redirect: { url, kind: http ? 'http' : client || 'js', status: http ? chain[0].status : null, chain, target: finalUrl, ...(external ? { external: true } : {}) } };
}
/**
 * The url a redirect row's target joins the queue under (tracking parameters and fragment dropped), or null: an
 * external row, a source that was itself queued as a redirect target (`fromRedirect`: a page that moves again, such as an
 * app that writes a new path on every load, would grow the queue forever), or a target that is the same page as a
 * queued url (landedOn) or a captured one (`captured.keys`, the --skip-captured set). The caller appends it and gives it
 * a slug with assignSlugs. Pure.
 */
export function queueRedirectTarget(row, urls, captured = null, { fromRedirect = false } = {}) {
  if (!row || row.external || fromRedirect) return null;
  const next = normalizeUrl(withoutTracking(row.target));
  if (captured?.keys?.has(captureKey(next)) || urls.some((u) => landedOn(u, next))) return null;
  return next;
}
// A 2xx wall on an inner page, after the entry loaded on the same browser, is a rate limit: the block lifts on its
// own (about 3 minutes, recorded on an Imperva site), so the walled pages get one retry after this cool-down.
export const WALL_COOLDOWN_MS = 180000;
/** The `status` and Retry-After header (`retryAfter`, only when sent) of a failing answer, for its error and its row. */
const answerOf = (resp) => { const retryAfter = resp.headers()['retry-after']; return { status: resp.status(), ...(retryAfter ? { retryAfter } : {}) }; };
/** An answer that asks the crawl to slow down, whoever sent it: a 429, or a 403 or 503 with Retry-After. Pure. */
const rateLimited = ({ status, retryAfter }) => status === 429 || ((status === 403 || status === 503) && Boolean(retryAfter));
/** A capture error that says the site denies the crawl: a wall (not the generic error-heading rule's guess) or a rate limit. */
const denies = (err) => (err.errorClass === 'BotChallenge' && !err.generic) || rateLimited(err);
/**
 * The one retry of the walled pages: `wait(cooldownMs)`, then `capture(item)` for each, in order, one at a time (the
 * shared throttle sets the pace). A page that is denied again (`denies`: a 2xx wall, an edge challenge, a 429, a 403 or
 * 503 with Retry-After) stops the pass: it is `denied`, the rest are `skipped`, never requested. Any other error, a
 * timeout included, is that page's failure.
 * → { recovered, failed: [{ item, err }], denied: { item, err } | null, skipped, paceMs }, paceMs = the measured time
 * per page tried.
 */
export async function retryWalled(items, capture, { wait, cooldownMs = WALL_COOLDOWN_MS, now = Date.now }) {
  const out = { recovered: [], failed: [], denied: null, skipped: [], paceMs: null };
  if (!items.length) return out;
  await wait(cooldownMs);
  const startedAt = now();
  let tried = 0;
  for (; tried < items.length && !out.denied; tried += 1) {
    const item = items[tried];
    try {
      await capture(item);
      out.recovered.push(item);
    } catch (err) {
      if (denies(err)) out.denied = { item, err };
      else out.failed.push({ item, err });
    }
  }
  out.skipped = items.slice(tried);
  out.paceMs = Math.round((now() - startedAt) / tried);
  return out;
}
/** The crawl.failures[] row of a url whose capture threw `err`: the final `status` when the crawl read one. */
export function failureRow(url, slug, err, at = new Date().toISOString()) {
  return { url, slug, errorClass: err.errorClass || 'Error', message: String(err.message || err), ...(err.status ? { status: err.status } : {}), ...(err.retryAfter ? { retryAfter: err.retryAfter } : {}), ...(err.finalUrl ? { finalUrl: err.finalUrl } : {}), ...(err.chain ? { chain: err.chain } : {}), at };
}
// NoLivePages: an explicit list (--pages, --pages-file) of which no url is a live page, each for a reason a retry does
// not change, ends the run with exit 3 and crawl.outcome 'NoLivePages', not as a partial run. The entry the crawl adds
// on top of the list does not count; a listed page an earlier pass captured is live.
export const NO_LIVE_PAGES_EXIT = 3;
const DEAD_CLASS = { RedirectBroken: 'redirect-broken', AuthWall: 'auth-wall', SoftNotFound: 'soft-404' };
// a 5xx, a 429 or a 408 (maintenance, rate limiting) says nothing about the page: one retry two seconds later is no proof
const transient = (status) => status >= 500 || status === 429 || status === 408;
/**
 * `listed` (normalized urls of the list) against this run's `crawl` ({ failures, redirects }) → null when one listed url
 * is live (captured, a same-origin redirect, in `captured.keys`) or failed for a reason a retry can change (a timeout, a
 * bot wall, a 5xx, 429 or 408 on the url or its redirect target); else { pages: [{ requested, chain, finalUrl,
 * finalStatus, class }], detail }, `class` in spec-knowledge.mjs `outcome` names and `detail` the ready ledger line,
 * starting `NoLivePages:`. Pure.
 */
export function noLivePages(listed, crawl, captured = null) {
  if (!listed.length) return null;
  const byKey = (rows) => new Map(rows.map((r) => [captureKey(r.url), r]));
  const failed = byKey(crawl.failures || []);
  const moved = byKey(crawl.redirects || []);
  const pages = [];
  for (const requested of listed) {
    const k = captureKey(requested);
    if (captured?.keys?.has(k)) return null;
    const f = failed.get(k);
    const r = moved.get(k);
    if (r && r.external) {
      const last = r.chain?.length ? r.chain[r.chain.length - 1].status : null;
      pages.push({ requested, chain: r.chain || [], finalUrl: r.target, finalStatus: last, class: 'redirect-external' });
      continue;
    }
    const cls = f && !transient(f.status) && !rateLimited(f) && (DEAD_CLASS[f.errorClass] || (f.errorClass === 'HTTPError' && f.status ? `http-${f.status}` : null));
    if (!cls) return null;
    pages.push({ requested, chain: f.chain || [], finalUrl: f.finalUrl || requested, finalStatus: f.status ?? null, class: cls });
  }
  const what = (p) => `${p.requested} (${p.class}${p.finalUrl !== p.requested ? `: ${p.finalUrl}` : ''}${p.finalStatus ? ` ${p.finalStatus}` : ''})`;
  return { pages, detail: `NoLivePages: none of the ${pages.length} listed page(s) is live: ${pages.map(what).join('; ')}` };
}
/**
 * The origin's answer to a path that cannot exist (`/stardust-404-<hex>`), read once before the queue starts →
 * { url, status, title, h1, fingerprint }: `fingerprint` = { title, h1 } when it answers 2xx on that url with an h1 (a
 * soft 404 template), else null (a real 404, a redirect, an error: the soft-404 check then reads headings only). An
 * answer with the title and h1 of `entry` (the entry page's wallProbeInPage) is the home page or an app shell served at
 * every path, not a 404 template: no fingerprint, `sameAsEntry: true`.
 */
export async function notFoundFingerprint(page, origin, { settleMs = ENTRY_SETTLE_MS, entry = null } = {}) {
  const url = new URL(`/stardust-404-${crypto.randomBytes(4).toString('hex')}`, origin).href;
  const { goto, withDeadline } = await liveSession();
  try {
    const resp = await sharedNavigate(page, url, () => goto(page, url, { waitUntil: 'domcontentloaded', timeout: 30000 }));
    const status = resp ? resp.status() : null;
    if (!status || status < 200 || status >= 300) return { url, status, fingerprint: null };
    await page.waitForTimeout(settleMs);
    if (!landedOn(url, page.url())) return { url, status, redirectsTo: page.url(), fingerprint: null };
    const { title, h1 } = await withDeadline(page.evaluate(wallProbeInPage), WALL_PROBE_MS, 'not-found probe');
    if (entry && entry.title === title && entry.h1 === h1) return { url, status, title, h1, sameAsEntry: true, fingerprint: null };
    // a site-wide title and a logo h1 would match every page: only a template that reads as not-found is a fingerprint
    return { url, status, title, h1, fingerprint: h1 && (NOT_FOUND_HEADING.test(h1) || NOT_FOUND_HEADING.test(title || '')) ? { title, h1 } : null };
  } catch (e) {
    return { url, status: null, error: String(e && e.message ? e.message : e).split('\n')[0], fingerprint: null };
  }
}

/**
 * Capture one page on a fresh tab of `context` under the per-page deadline (args.pageTimeoutMs; 0 = none): a page
 * that never settles is recorded as TimeoutError instead of eating the run's cap. The deadline closes the tab, so
 * the abandoned navigation or probe dies with it. Every exit path releases the page. `sharedBindings` (tests) stands in
 * for the front door's live-session hooks: they pace, record and persist for this capture.
 */
export async function capturePage(context, url, slug, args, sharedBindings = null) {
  const page = await context.newPage();
  try {
    const deadline = pageDeadline(args.pageTimeoutMs);
    return await deadline.race(captureOnPage(page, url, slug, args, sharedBindings, context, deadline));
  } finally {
    // every exit path — success, validation throw, goto error, the deadline — releases the
    // page, or failure-heavy crawls accumulate open tabs in the long-lived worker context.
    await page.close().catch(() => {});
  }
}
async function captureOnPage(page, url, slug, args, sharedBindings = null, context = null, deadline = pageDeadline(0)) {
  const live = sharedBindings ? crawlerLiveBindings(sharedBindings) : null;
  const paced = live ? live.runLiveNavigation : sharedNavigate;
  // the wait for a slot is not the page's time: the deadline runs again once the navigation itself starts
  const navigateLive = async (p, u, navigate) => {
    deadline.pause();
    try { return await paced(p, u, () => { deadline.resume(); return navigate(); }); } finally { deadline.resume(); }
  };
  const recordSuccess = live ? live.recordLiveNavigationSuccess : recordSharedSuccess;
  const persistState = live ? live.persistLiveStorageState : persistSharedState;
  const dropState = live ? live.dropLiveStorageState : dropSharedState;
  const recordBotSignal = live ? live.recordLiveBotSignal : recordSharedBotSignal;
  const recorder = args.dynamics ? attachDynamicRecorder(page) : null; // opt-in; must precede goto — load-time fetches are the evidence
  const scripts = args.dynamics ? await recordScripts(page) : null;
  const client = await watchClientNavigation(page); // must precede goto too: a script redirect can run before it returns
  const docs = watchDocuments(page);
  const { goto } = await liveSession();
  let resp = await navigateLive(page, url, () => goto(page, url, { waitUntil: 'domcontentloaded', timeout: 45000 }));
  // response validation
  if (!resp) throw Object.assign(new Error('no response'), { errorClass: 'TimeoutError' });
  // bot-management challenge (Cloudflare cf-mitigated: challenge, etc.): the
  // worker's fresh context is re-challenged even after the probe cleared it, so
  // give the interstitial its JS-solve window and reload before validating —
  // a challenge that does not clear is recorded as BotChallenge naming the
  // signature, never as a bare HTTPError (a 403 under cf-mitigated on every inner
  // page after a clean entry — recorded on a Cloudflare-managed site).
  // The 5xx retry below goes through it too: a challenge can answer it after a clean first response.
  let challenged = false; // its signal is counted in the challenge window, or by the transport layer
  const pastChallenge = async (answer) => {
    const signalled = challenged; // one signal per capture, however many of its answers are challenged
    challenged ||= isChallengeResponse(answer);
    deadline.challenge = challengeMarker(answer);
    const cleared = await clearChallenge(page, answer, {
      recordBotSignal: signalled ? async () => {} : recordBotSignal, navigate: navigateLive, signalRecorded: live && live.liveResponseSignalRecorded,
    });
    deadline.challenge = null;
    const edge = challengeMarker(cleared);
    if (edge) throw Object.assign(new Error(`bot-management challenge not cleared: ${edge}`), { errorClass: 'BotChallenge' });
    return cleared;
  };
  resp = await pastChallenge(resp);
  let status = resp.status();
  // a 500, 502, 504 or a 503 without Retry-After: one retry after a short wait before it counts
  if (retryable5xx(status, resp.headers())) {
    console.error(`[crawl] HTTP ${status} on ${url}, retrying once in ${RETRY_5XX_MS / 1000} s`);
    await page.waitForTimeout(RETRY_5XX_MS);
    const again = await navigateLive(page, url, () => goto(page, url, { waitUntil: 'domcontentloaded', timeout: 45000 })).catch(() => null);
    // an edge's own 5xx page carries its headers as well: only a challenge the headers name is one here
    if (again) { resp = namesChallenge(again) ? await pastChallenge(again) : again; status = resp.status(); }
  }
  // 404 on a slash variant: retry ONCE with the trailing slash flipped before
  // recording a failure (stardust-style e2e finding — slash-required hosts).
  let resolvedUrl = url;
  if (status === 404) {
    const u = new URL(url);
    if (u.pathname.length > 1) {
      u.pathname = u.pathname.endsWith('/') ? u.pathname.replace(/\/+$/, '') : `${u.pathname}/`;
      // guarded + short timeout: a hanging flipped-variant probe must not
      // replace the crisp HTTPError 404 with a raw TimeoutError.
      const retry = await navigateLive(page, u.href, () => goto(page, u.href, { waitUntil: 'domcontentloaded', timeout: 15000 }))
        .catch(() => null);
      // a variant behind a challenge (a 200 one included) proves no page there: the 404 stands
      if (retry && retry.status() < 400 && !isChallengeResponse(retry)) {
        console.error(`[crawl] slash-retry OK ${url} -> ${u.href}`);
        resp = retry; status = retry.status(); resolvedUrl = u.href;
      }
    }
  }
  const chain = await httpChain(resp);
  if (status >= 400 && chain.length && !landedOn(resolvedUrl, resp.url())) {
    throw Object.assign(new Error(`redirect target ${resp.url()} answers HTTP ${status}`), { errorClass: 'RedirectBroken', ...answerOf(resp), finalUrl: resp.url(), chain });
  }
  if (status >= 400) throw Object.assign(new Error(`HTTP ${status}`), { errorClass: 'HTTPError', ...answerOf(resp) });
  const ct = resp.headers()['content-type'] || '';
  if (!/text\/html|application\/xhtml/.test(ct)) throw Object.assign(new Error(`content-type ${ct}`), { errorClass: 'ContentTypeError' });

  const consent = args.consent ? await dismissConsent(page, { overlays: args.consentOverlays, watch: Boolean(scripts) }) : null;
  await page.waitForTimeout(WAIT_MS[args.wait] || WAIT_MS.medium);
  // the page as it is right before the capture → its outcome: a client redirect to a failing document, a vendor wall,
  // then landing's table. Judged once, after the scroll and the reveal settle: a meta refresh or a script that fires
  // during the scroll, and a not-found heading that fades in (#981), are what the capture would see.
  const entry = Boolean(args.url) && captureKey(url) === captureKey(args.url);
  const docUrl = await docUrlOf();
  // where the page is: the address after the settle (page.url(), as on main: a client router's move counts), unless a
  // new document loaded during the scroll (a late meta refresh); an address the scroll rewrites is the same page
  const settled = { doc: await docUrl(page), at: page.url() };
  // only a page that is no wall counts as a clean navigation and saves its cookies. For a page that is captured this
  // runs after its content is read: a redirect that fires during the save would be captured unjudged
  const clean = async () => {
    await recordSuccess(resolvedUrl).catch(() => {});
    await persistState(page, resolvedUrl).catch(() => {});
  };
  const judge = async () => {
    const at = landedOn(settled.doc, await docUrl(page)) ? settled.at : page.url();
    // another site's page is no page of this crawl to judge: landing gives its redirect-external row (#981), or an
    // AuthWall when that site's page is a login path (an SSO screen: main's verdict)
    const outcome = !sameSite(at, resolvedUrl) ? landing({ url: resolvedUrl, finalUrl: at, chain, client: client.kind, entry }) : null;
    if (outcome) await clean(); // this site answered, then sent the page away
    if (outcome && !outcome.redirect) throw Object.assign(new Error(outcome.message), outcome, { status });
    if (outcome) return outcome;
    // a document the page loaded after the response validated above (a script, a refresh, a reload that answers at the
    // same url with the same status: told apart by the response object): its own headers and status,
    // wherever it is. landedOn only says whether that is a move (RedirectBroken) or the same page (HTTPError)
    const doc = docs.last && docs.last !== resp ? docs.last : null;
    const edgeHere = doc ? challengeMarker(doc) : null;
    if (edgeHere) throw Object.assign(new Error(`bot-management challenge not cleared: ${edgeHere}`), { errorClass: 'BotChallenge' });
    if (doc && doc.status() >= 400) {
      if (landedOn(resolvedUrl, doc.url())) throw Object.assign(new Error(`HTTP ${doc.status()}`), { errorClass: 'HTTPError', ...answerOf(doc) });
      // the HTTP hops before the script's move (301 /old → /middle), then the failing document
      const hops = [...(chain.length ? chain : [{ url: resp.url(), status: resp.status() }]), { url: doc.url(), status: doc.status() }];
      throw Object.assign(new Error(`redirect target ${doc.url()} answers HTTP ${doc.status()}`), { errorClass: 'RedirectBroken', finalUrl: doc.url(), ...answerOf(doc), chain: hops, ...(client.kind ? { kind: client.kind } : {}) });
    }
    // a 2xx verification interstitial served as a normal page ("One moment, please…", "Just a moment…", CloudFront's
    // "Request blocked" body): the headers say nothing, the page is read (pageWall) — recorded as BotChallenge, never
    // captured as content.
    const wall = await pageWall(page);
    if (wall.skipped) console.error(`[crawl] wall check skipped on ${slug}: ${wall.skipped}`);
    // the generic error-heading rule names no vendor ("Sorry, this item is unavailable"): a failure row, but no evidence
    // of a denial, so no bot signal, no jar drop and no retry; no success either
    if (wall.marker && wall.errorHeading) throw Object.assign(new Error(`bot-management interstitial served as HTTP ${status}: ${wall.marker}`), { errorClass: 'BotChallenge', generic: true });
    if (wall.marker) {
      // no header layer counted a 2xx wall: one shared bot signal per capture (the pace backs off), and the host's
      // cookies leave the jar for good: no context made before the drop writes them back. Their own cookies are not
      // cleared: a fresh cookie would get around a limit the site sets on purpose.
      if (!challenged) await recordBotSignal(resolvedUrl, resp).catch(() => {});
      await dropState(resolvedUrl).catch(() => {});
      throw Object.assign(new Error(`bot-management interstitial served as HTTP ${status}: ${wall.marker}`), { errorClass: 'BotChallenge', walled: true });
    }
    // a redirect (HTTP, meta refresh or script), a login wall or a soft 404 is no page (landing)
    const verdict = landing({
      url: resolvedUrl, finalUrl: at, chain, client: client.kind, entry,
      probe: wall.probe || {}, fingerprint: args.notFound || null, notFoundHeading: wall.notFound || null,
    });
    if (verdict) await clean();
    if (verdict && !verdict.redirect) throw Object.assign(new Error(verdict.message), verdict, { status });
    return verdict;
  };
  // 4-step scroll to trigger lazy content
  // (a navigation that starts meanwhile destroys the context: the scroll stops, and the page is judged below)
  for (let y = 0; y <= 1; y += 0.34) {
    await page.evaluate((f) => window.scrollTo(0, document.body.scrollHeight * f), y).catch(() => {});
    await page.waitForTimeout(400);
  }
  await page.evaluate(() => window.scrollTo(0, 0)).catch(() => {});
  // settle after return-to-top: entry animations (hero reveals) must reach
  // their final state before the visibility filter reads computed opacity, or
  // the animated h1 is silently dropped. reducedMotion emulation neutralizes
  // most of it; the settle covers JS-driven reveals. Deliberately a FLAT wait:
  // gating on document.getAnimations() was tried and re-dropped the h1 — a
  // JS-delayed reveal has no running animation at check time, so the gate
  // resolves before the reveal even starts. The 800ms floor is load-bearing.
  await page.waitForTimeout(800);
  if (typeof page.waitForLoadState === 'function') await page.waitForLoadState('domcontentloaded').catch(() => {});
  const outcome = await judge();
  if (outcome) return { _redirect: outcome.redirect };

  const rec = await page.evaluate(capture);
  if (consent?.notDrawn) rec.consentNotDrawn = true; // nobody could look whether this page asks a cookie question
  // dynamic surface (opt-in): network recorder + DOM-side evidence → one `dynamic` section
  if (!recorder) delete rec.dynamicDom;
  else {
    const net = recorder.finish(rec.finalUrl || resolvedUrl);
    const dom = rec.dynamicDom;
    delete rec.dynamicDom;
    const asked = await scripts.finish(consent);
    rec.dynamic = {
      ...net,
      ...(asked && { scripts: asked }),
      ...dom,
      summary: {
        sameSiteEndpoints: net.endpoints.filter((e) => e.sameSite).length,
        thirdPartyEndpoints: net.endpoints.filter((e) => !e.sameSite).length,
        thirdPartyScriptHosts: net.thirdPartyScriptHosts.length,
        inlineDataBlobs: dom.inlineData.length,
        forms: dom.forms.length,
        searchForms: dom.forms.filter((f) => f.search).length,
        hydrated: dom.frameworkHints.length > 0 || dom.globalState.some((g) => g !== 'dataLayer'),
      },
    };
  }
  // rendered DOM sidecar — the settled document as the instrument saw it
  // (written by the caller as pages/<slug>.html; parse offline, never re-scrape).
  rec._renderedHtml = await page.content();
  await clean();
  // soft-404: empty page (no text, no headings, no media, no forms)
  if (!rec.headings.length && rec._signals.mainTextLen === 0 && rec._signals.realImageCount === 0) {
    throw Object.assign(new Error('empty page — possibly soft-404'), { errorClass: 'EmptyPageError' });
  }
  // full-page screenshot for the Phase 2.5 vision gate — measured first, captured by screenshotPage.
  const shotsDir = path.join(args.out, 'assets', 'screenshots');
  await mkdir(shotsDir, { recursive: true });
  const shotPath = path.join(shotsDir, `${slug}.png`);
  const shot = await screenshotPage(page, shotPath, {
    reopen: context && (async () => {
      const fresh = await context.newPage();
      await navigateLive(fresh, resolvedUrl, () => goto(fresh, resolvedUrl, { waitUntil: 'domcontentloaded', timeout: 45000 }));
      await fresh.waitForTimeout(WAIT_MS[args.wait] || WAIT_MS.medium);
      return fresh;
    }),
  });
  const screenshotMode = shot.mode;
  rec.screenshot = screenshotMode === 'failed' ? null : `assets/screenshots/${slug}.png`;
  rec._signals.screenshotMode = screenshotMode;
  if (shot.pageSize) rec._signals.pageSize = shot.pageSize;
  if (shot.layoutOverflow) rec._signals.layoutOverflow = true;
  if (shot.reason) rec._signals.screenshotReason = shot.reason;
  // live-render evidence per SKILL.md § Phase 2 / current-state-schema.md —
  // validateProvenance() downstream refuses pages without these five fields.
  if (resolvedUrl !== url) rec._resolvedUrl = resolvedUrl;
  rec._provenance = {
    renderedBy: 'playwright',
    fetchedAt: new Date().toISOString(),
    waitMode: args.wait || 'medium',
    waitMs: WAIT_MS[args.wait] || WAIT_MS.medium,
    httpStatus: status,
  };
  return rec;
}

async function main() {
  const args = parseArgs(process.argv);
  if (args.deadlineHint) { // run-bg:deadline-hint
    console.log(String(Math.min(21600, 900 + 10 * (args.pages ? args.pages.length : args.max) + (OWN_PAGE ? (await import(OWN_PAGE.href)).againSeconds() : 0))));
    return;
  }
  const job = OWN_JOB && existsSync(OWN_JOB) ? await import(OWN_JOB.href) : null;
  if (job && !args.selectOnly && (args.pages ? args.pages.length : args.max) > DIRECT_MAX && job.notHere('crawl')) { process.exitCode = job.NOT_STARTED_EXIT; return; }
  // the size of the site, before the first page is read: what is captured beside this run already works by it
  const noteSize = async (urls, from) => {
    const lib = BROWSER && new URL('lib/large.mjs', BROWSER); const { putSiteSize } = lib && existsSync(lib) ? await import(lib.href) : {}; if (!putSiteSize || args.selectOnly) return;
    const keys = new Set(urls.flatMap((u) => { try { return [captureKey(normalizeUrl(u, args.url))]; } catch { return []; } })); if (putSiteSize(keys.size, from, path.join(path.dirname(args.out), 'site-size.json'))) console.error(`[crawl] the site has ${keys.size} pages (${from}): a large one, and every script knows it now`);
  };
  if (args.siteList) await noteSize(args.siteList.urls, args.siteList.file);
  else if (args.pages && args.pages.length > 1 && !args.pagesFile && !args.selectOnly && !['site-size.json', 'state.json'].some((f) => existsSync(path.join(path.dirname(args.out), f)))) console.error('[crawl] if the site has more than 150 pages, give its whole list with --site-list <file>: without it nothing for large sites is on'); // the first part only
  // --skip-captured: read before any browser starts, so a missing or broken state file fails fast
  if (args.skipCaptured) {
    let state;
    try { state = JSON.parse(await readFile(args.skipCaptured, 'utf8')); } catch (e) {
      throw new Error(`--skip-captured: cannot read ${args.skipCaptured} as JSON (${e.code || e.message})`);
    }
    try { args.captured = capturedFromState(state); } catch (e) { throw new Error(`--skip-captured: ${args.skipCaptured} ${e.message}`); }
    if (args.pagesFile) await noteSize([...args.pages, ...(state.pages || []).filter((p) => p && p.url && !p.duplicateOf).map((p) => p.url)], args.pagesFile);
    // records an interrupted run wrote before its state: captured too, their slugs taken
    const dir = path.join(args.out, 'pages');
    const records = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).flatMap((f) => {
      try { return [JSON.parse(readFileSync(path.join(dir, f), 'utf8'))]; } catch { return [{ slug: f.slice(0, -5) }]; }
    }) : [];
    const onDisk = addCapturedRecords(args.captured, records);
    args.priorRecords = records; // the capture-gap post-pass reads earlier locale roots from them
    // named, so the caller adds exactly these rows to state.json (extract Phase 6) instead of reading the whole tree
    for (const r of args.captured.recovered || []) console.error(`[crawl] --skip-captured: record not in state.json: ${r.slug} ${r.url}`);
    // the crawl log's history: earlier redirects (handled, never crawled again), failures (--skip-failed) and the first
    // run's order (--first-run-order)
    const logFile = path.join(args.out, '_crawl-log.json');
    let crawlLog;
    try { crawlLog = existsSync(logFile) ? JSON.parse(await readFile(logFile, 'utf8')) : {}; } catch (e) { throw new Error(`cannot read ${logFile} as JSON (${e.message})`); }
    let redirects = 0;
    for (const u of redirectSources(crawlLog)) {
      try { const n = normalizeUrl(u, args.url); const k = captureKey(n); if (!args.captured.keys.has(k)) { args.captured.keys.add(k); args.captured.urls.push(n); redirects += 1; } } catch { /* not a url */ }
    }
    let failed = 0;
    if (args.skipFailed) {
      for (const u of failedUrls(crawlLog)) {
        try { const k = captureKey(normalizeUrl(u, args.url)); if (!args.captured.keys.has(k)) { args.captured.keys.add(k); failed += 1; } } catch { /* not a url */ }
      }
    }
    if (args.firstRunOrder) {
      const { order, evidence } = firstRunOrder(crawlLog);
      args.linkFirst = order === 'link-first';
      console.error(`[crawl] --first-run-order: ${order} (${evidence}, ${logFile})`);
    }
    let reserved = 0;
    if (args.reserveSlugs) {
      let text;
      try { text = await readFile(args.reserveSlugs, 'utf8'); } catch (e) { throw new Error(`--reserve-slugs: cannot read ${args.reserveSlugs} (${e.code || e.message})`); }
      for (const sl of text.split('\n').map((l) => l.trim()).filter(Boolean)) if (!args.captured.slugs.has(sl)) { args.captured.slugs.add(sl); reserved += 1; }
    }
    const excluded = `${args.captured.keys.size} captured page url(s) and ${args.captured.slugs.size} slug(s) excluded (${args.skipCaptured}${onDisk ? `; ${onDisk} record(s) under ${dir} not in it` : ''}${redirects ? `; ${redirects} redirect source(s) earlier runs recorded` : ''}${failed ? `; ${failed} url(s) earlier runs failed` : ''}${reserved ? `; ${reserved} slug(s) reserved from ${args.reserveSlugs}` : ''})`;
    if (args.pages) {
      const { offOrigin, fresh } = precheckPages(args);
      if (offOrigin.length) throw new Error(`--skip-captured: --pages lists ${offOrigin.length} url(s) off the site of --url: ${offOrigin.join(', ')}`);
      if (!fresh.length) {
        console.error(`[crawl] done. 0 new pages — every listed page is already captured; nothing written (--skip-captured: ${excluded})`);
        return;
      }
    }
    console.error(`[crawl] --skip-captured: ${excluded}`);
  }
  let stealth = false;
  let { browser, technique } = await launchWithFallback();
  let context = await newContext(browser, stealth, args.url);
  let probe = await context.newPage();

  // bot-management probe on the entry URL (probeEntry). Three block modes, all named within seconds:
  //   1. a network fingerprint block — the goto THROWS (isFingerprintBlock);
  //   2. a challenge / edge block — the goto SUCCEEDS but the response is a 403/429/503 interstitial with an edge
  //      signature (challengeMarker; CloudFront / AWS WAF included) — this one once slipped through the probe and
  //      only failed at capture-time (Cloudflare-fronted site finding);
  //   3. a 2xx VERIFICATION INTERSTITIAL the headers say nothing about ("One moment, please…" reloading itself) —
  //      read from the page; a crawler that trusted the 200 waited out the run's whole cap on it.
  // Any of them → ONE relaunch (launchEscalated: fresh real Chrome, window-free, the existing launch flags unless
  // STARDUST_STEALTH=0) + the challenge-solve window, then fail fast naming the wall — never capture it as content
  // (stop-condition (a) for the skill).
  const botBlock = await probeEntry(probe, args.url, { timeout: 30000 }); // { kind, marker } | null — the first verdict, for the log
  if (botBlock) {
    console.error(`[crawl] bot-management block on the entry page (${botBlock.kind}: ${botBlock.marker}) — relaunching real Chrome (channel: chrome, window-free${stealthEnabled() ? '' : ', STARDUST_STEALTH=0: automation-signal handling off'}) and running the challenge-solve window`);
    const escalated = await launchEscalated();
    if (escalated) {
      await browser.close().catch(() => {});
      browser = escalated;
      technique = 'chrome-escalated';
      stealth = stealthEnabled();
    } else {
      await context.close().catch(() => {});
    }
    context = await newContext(browser, stealth, args.url);
    probe = await context.newPage();
    const still = await probeEntry(probe, args.url, { timeout: 45000, solve: true });
    if (still) {
      await browser.close().catch(() => {});
      throw Object.assign(
        new Error(`bot-management ${still.kind} not cleared after the real-Chrome relaunch + challenge-solve window: ${still.marker} — the site requires an interactive challenge solve; complete it by hand in a session with a window (STARDUST_HEADED_WINDOW=1 on the gate instruments) or capture it another way`),
        { errorClass: 'BotChallengeError' },
      );
    }
  }
  await persistSharedState(probe).catch(() => {});

  // adopt the post-redirect origin (apex→www etc.): the same-origin filter and
  // sitemap fetch must use where the site actually lives, or discovery silently
  // collapses to 1 page (agency-site e2e finding).
  let originRedirect = null;
  try {
    const landed = new URL(probe.url());
    if (landed.origin !== args.origin) {
      originRedirect = { from: args.origin, to: landed.origin };
      console.error(`[crawl] origin redirect ${args.origin} -> ${landed.origin} — adopting post-redirect origin`);
      args.origin = landed.origin;
      args.url = landed.href;
    }
  } catch { /* keep declared origin */ }

  if (!args.pages) args.spec = loadSpecKnowledge(args.knowledge);
  const found = await discoverPages(args, probe);
  const { urls } = found;
  if (args.selectOnly) {
    await probe.close().catch(() => {});
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    if (urls.length) console.log(urls.join('\n'));
    console.error(`[crawl] --select-only: ${urls.length} page(s) selected; nothing captured, nothing written`);
    return;
  }
  if (args.captured && !urls.length) {
    await probe.close().catch(() => {});
    await context.close().catch(() => {});
    await browser.close().catch(() => {});
    console.error('[crawl] done. 0 new pages — every listed or discovered page is already captured (--skip-captured); nothing written');
    return;
  }
  const outPages = path.join(args.out, 'pages');
  await mkdir(outPages, { recursive: true });
  // favicon rides the probe page (already on the entry URL) — runs in every
  // mode, so bounded extracts can't silently drop it (CEN-4).
  const favicon = await captureFavicon(probe, args);
  if (favicon) console.error(`[crawl] favicon captured: ${favicon.file} (${favicon.url})`);
  else console.error('[crawl] WARN no favicon captured — no link[rel~=icon] and /favicon.ico unreachable; deploy will ship the default icon unless one is provided');
  // the soft-404 fingerprint: one request for a path that cannot exist, before the queue starts
  const entryProbe = await probe.evaluate(wallProbeInPage).catch(() => null); // the probe page is on the entry
  const notFound = await notFoundFingerprint(probe, args.origin, { entry: entryProbe });
  args.notFound = notFound.fingerprint;
  console.error(`[crawl] not-found probe ${notFound.url}: ${notFound.fingerprint ? `HTTP ${notFound.status} "${notFound.title}" / "${notFound.h1}", a page with this title and h1 is SoftNotFound` : `HTTP ${notFound.status ?? notFound.error}${notFound.redirectsTo ? ` to ${notFound.redirectsTo}` : ''}${notFound.sameAsEntry ? ', the entry page\'s title and h1' : ''}, no soft-404 fingerprint`}`);
  await probe.close();
  console.error(`[crawl] technique=${technique} pages=${urls.length}`);

  const log = { discovery: { fetchTechnique: technique, count: urls.length, selection: args.pages ? 'pages' : args.linkFirst ? 'link-first' : 'discovered', source: found.source, ...(found.sitemaps.length ? { sitemaps: found.sitemaps } : {}), ...(found.linkOnly.length ? { linkOnly: found.linkOnly } : {}), ...(args.spec ? { spec: { knowledge: args.spec.dir, decision: args.spec.decision, offSitemap: args.spec.offSitemap, included: args.spec.include.length } } : {}), max: Number.isFinite(args.max) ? args.max : 0, concurrency: args.concurrency, ...(botBlock ? { botBlock: botBlock.kind, botMarker: botBlock.marker } : {}), ...(originRedirect ? { originRedirect } : {}), ...(args.discoverySkipped?.length ? { malformed: args.discoverySkipped } : {}) }, consent: { method: args.consent ? 'auto' : 'skipped' }, favicon: favicon || null, crawl: { failures: [], degraded: [], redirects: [], notFound, pageTimeoutMs: args.pageTimeoutMs } };
  await context.close();

  // worker pool: N parallel BrowserContexts drain the shared queue. Consent is
  // re-established per page (dismissConsent runs inside capturePage), so each
  // fresh context is covered without cross-context cookie sharing.
  // During capture we only RECORD content hashes (indexed by queue position);
  // duplicate attribution happens in a deterministic post-pass below.
  const results = new Array(urls.length).fill(null); // { slug, file, hash } per queue index
  let slugs = assignSlugs(urls, args.captured?.slugs);
  // a redirect writes no page: a crawl.redirects[] row, and its same-origin target joins the queue (past --max: the page
  // the url named lives there) unless it is captured or queued, or the source was such a target itself (one hop past
  // --max, never a chain). The queue only grows at its end, so a url past `listedCount` was appended as a redirect target
  // (its position says so, whatever url it was captured or retried under). assignSlugs gives it a slug no other page holds.
  const listedCount = urls.length;
  const redirected = (row, slug, idx) => {
    log.crawl.redirects.push(row);
    let queued = '';
    const fromRedirect = idx >= listedCount;
    const next = queueRedirectTarget(row, urls, args.captured, { fromRedirect });
    if (next) {
      urls.push(next);
      slugs = assignSlugs(urls, args.captured?.slugs);
      queued = `, queued as ${slugs[slugs.length - 1]}`;
    } else if (fromRedirect && !row.external) queued = ', not queued (the source was a redirect target itself)';
    console.error(`[crawl] REDIR ${slug}  ${row.kind}${row.status ? ` ${row.status}` : ''} -> ${row.target}${row.external ? ' (another origin)' : ''}${queued}`);
  };
  async function captureAt(ctx, idx) {
    const url = urls[idx];
    const slug = slugs[idx];
    const rec = await capturePage(ctx, url, slug, args);
    if (rec._redirect) { redirected(rec._redirect, slug, idx); return; }
    const hash = crypto.createHash('sha1').update(rec._contentHash).digest('hex');
    delete rec._contentHash;
    // slash-retry rescue: record the URL that actually served the page and
    // an audit-trail entry — downstream consumers of `url` must not re-hit
    // the 404 variant the crawler already learned to avoid.
    const recordUrl = rec._resolvedUrl || url;
    if (rec._resolvedUrl) {
      log.crawl.slashRetries = log.crawl.slashRetries || [];
      log.crawl.slashRetries.push({ requested: url, resolved: rec._resolvedUrl, slug });
      delete rec._resolvedUrl;
    }
    const file = path.join(outPages, `${slug}.json`);
    const htmlFile = path.join(outPages, `${slug}.html`);
    await writeFile(htmlFile, rec._renderedHtml);
    delete rec._renderedHtml;
    rec.renderedHtml = `pages/${slug}.html`;
    const { _provenance, ...rest } = rec;
    // top-level renderedBy/fetchedAt are legacy-reader aliases of the same
    // _provenance fields — _provenance is the authoritative contract.
    await writeFile(file, JSON.stringify({ _provenance, slug, url: recordUrl, renderedBy: _provenance.renderedBy, fetchedAt: _provenance.fetchedAt, ...rest }, null, 2));
    results[idx] = { slug, file, hash, url: recordUrl, finalUrl: rec.finalUrl, links: rec.links, dynamic: rec.dynamic, at: Date.now() }; // url/finalUrl/links feed the capture-gap post-pass
    const s = rec._signals;
    const dy = rec.dynamic?.summary || {};
    const warn = [s.spaShellSuspect && 'SPA-SHELL?', s.trackingOnlyMedia && 'TRACKING-PIXEL-ONLY', s.filteredInterstitials && `filtered:${s.filteredInterstitials}`, dy.sameSiteEndpoints && `data-endpoints:${dy.sameSiteEndpoints}`, dy.searchForms && 'SEARCH-FORM', dy.hydrated && 'HYDRATED'].filter(Boolean).join(' ');
    // a page without a usable screenshot, or one whose own CSS overflowed, is a WARN with the reason (#602):
    // `screenshotReason` says whether a recrawl can help — never for a layout overflow
    if (s.screenshotMode === 'failed' || s.layoutOverflow) {
      log.crawl.degraded.push({ url: recordUrl, slug, screenshotMode: s.screenshotMode, ...(s.layoutOverflow ? { layoutOverflow: true } : {}), reason: s.screenshotReason || null });
      console.error(`[crawl] WARN ${slug}  screenshot ${s.screenshotMode}: ${s.screenshotReason || 'no reason recorded'}  ${warn}`);
    } else console.error(`[crawl] OK   ${slug}  ${[s.screenshotMode === 'fullPage' ? '' : `shot:${s.screenshotMode}`, warn].filter(Boolean).join(' ')}`);
  }
  // A page a sister site answered with (own-page.mjs) is no capture: its files go and it is a failure (OtherSite), so --skip-captured asks for it again.
  // It is loaded again after all others, one at a time, when the rest is written down already.
  async function otherSitePages() {
    const own = await import(OWN_PAGE.href);
    const record = own.record(args.out);
    const other = (slug) => own.otherHost(own.saidInHtml(readFileSync(path.join(outPages, `${slug}.html`), 'utf8')), args.url);
    const rows = (() => { try { return JSON.parse(readFileSync(path.join(args.out, '..', 'state.json'), 'utf8')).pages || []; } catch { return []; } })();
    const waiting = [];
    const sure = own.namesOwn([...own.savedPages(outPages).values()], args.url);
    for (const [idx, r] of results.entries()) {
      if (!r) continue;
      const host = sure ? other(r.slug) : null;
      const page = host && own.saidInHtml(readFileSync(path.join(outPages, `${r.slug}.html`), 'utf8'));
      const row = rows.find((p) => p && p.slug === r.slug);
      const kept = host && record.accepted(row, r.slug, host, page, r.url);
      if (host && own.refused(row, host, page, r.url)) console.log(`[crawl] ${r.slug}: ${own.refused(row, host, page, r.url)}`);
      if (!host || kept) record.put(r.slug, 'saved', kept || null);
      else waiting.push({ idx, slug: r.slug, url: r.url, host, at: r.at, tries: [] });
    }
    // pages of an earlier crawl that may not be used: not in this run's list, so only named
    const mine = new Set(results.filter(Boolean).map((r) => r.slug));
    for (const x of own.dropSaved(args.out, own.savedPages(outPages), rows, args.url, (slug) => mine.has(slug))) console.log(`NOW: the saved page ${x.slug} was a page of ${x.host} and is removed: do not take its content from it. Crawl it again: --pages ${x.url}${x.why ? `. ${x.why}` : ''}`);
    const drop = (x) => {
      for (const k of ['degraded', 'slashRetries', 'failures']) if (log.crawl[k]) log.crawl[k] = log.crawl[k].filter((d) => d.slug !== x.slug);
      results[x.idx] = null;
      for (const f of [`pages/${x.slug}.html`, `pages/${x.slug}.json`, `assets/screenshots/${x.slug}.png`]) rmSync(path.join(args.out, f), { force: true });
    };
    const missing = (x, what) => {
      drop(x);
      record.put(x.slug, 'saved', { url: x.url, host: x.host, tries: x.tries, open: true });
      failedAt(x.idx, Object.assign(new Error(`the server answered with a page of ${x.host}, ${what}`), { errorClass: 'OtherSite' }));
    };
    for (const x of waiting) missing(x, 'asked for again after the others');
    const again = () => own.loadAgain(waiting, async (x) => {
      drop(x);
      try { // a browser of its own each time: none stays open for the minutes between
        browser = technique === 'chrome-escalated' ? await launchEscalated() : (await launchWithFallback()).browser;
        await captureAt(await newContext(browser, stealth, args.url), x.idx);
      } catch (err) { console.error(`[crawl] ${x.slug} not loaded: ${err.message}`); return undefined; } finally { await browser?.close().catch(() => {}); }
      return results[x.idx] ? other(x.slug) : null; // null: a redirect now, and handled as one
    }, { done: (x) => {
      if (!x.own) { missing(x, `loaded again ${x.tries.length} times; not captured`); return; }
      record.put(x.slug, 'saved', null);
      if (!results[x.idx]) drop(x); // a redirect leaves no page
      console.log(`NOW: ${x.slug}: the site's own page after ${x.tries.length + 1} more load(s)${results[x.idx] ? ': captured, give it its row in state.json and freeze it' : ': it redirects, see the crawl log'}`);
    } });
    return { waiting, again, times: `${own.TRIES} times at most, ${Math.round(own.BETWEEN_MS / 1000)} s apart` };
  }
  const failedAt = (idx, err) => {
    log.crawl.failures.push(failureRow(urls[idx], slugs[idx], err));
    console.error(`[crawl] FAIL ${slugs[idx]}  ${err.errorClass || 'Error'}: ${err.message}`);
  };
  /** What the captured pages say together, and the crawl log. Written again when a page comes later (`more`). */
  async function conclude(at, more = false) {
    let ok = 0;
    const dynamicRollup = newDynamicRollup();
    for (const r of results) if (r) { ok += 1; if (r.dynamic) rollupDynamic(dynamicRollup, r.dynamic, r.slug); }

    // cross-page duplicate (detail == listing) detection — deterministic post-pass
    // in original queue order: canonical = earliest-QUEUED page per content hash
    // (not whichever finished first under the pool); later ones marked duplicateOf.
    const canonicalByHash = new Map();
    for (const r of results) {
      if (!r) continue;
      if (!canonicalByHash.has(r.hash)) { canonicalByHash.set(r.hash, r.slug); continue; }
      const canonical = canonicalByHash.get(r.hash);
      const rec = JSON.parse(await readFile(r.file, 'utf8'));
      rec._signals = rec._signals || {};
      rec._signals.duplicateOf = canonical;
      await writeFile(r.file, JSON.stringify(rec, null, 2));
      console.error(`[crawl] DUP  ${r.slug}  DUP-OF:${canonical}`);
    }
    // locale-root capture gaps: the subtree a captured locale root links to but discovery never listed —
    // surfaced here, and as a ready --detail string for the extract `end` ledger line, not six hours later
    // in the rollout link audit.
    // an earlier pass's pages are not gaps, and an earlier locale root keeps its outstanding children (gapRecords)
    // a redirect source is handled, never a gap
    log.captureGaps = captureGaps(gapRecords(results.filter(Boolean), args.priorRecords), [...(args.captured?.urls || []), ...log.crawl.redirects.map((r) => r.url)]);
    if (log.captureGaps.roots.length) {
      console.error(`[crawl] capture gaps: ${log.captureGaps.roots.map((r) => `${r.root} ${r.uncaptured.length} of ${r.linked} first-level target(s) uncaptured`).join('; ')} — list in _crawl-log.json#captureGaps; ledger --detail "${log.captureGaps.detail}"`);
    }
    // discovery gaps: pages linked from any captured page that discovery never listed — reported, never captured (an
    // explicit --pages list is the scope, so it has none)
    if (found.source !== 'pages') {
      log.discoveryGaps = discoveryGaps(gapRecords(results.filter(Boolean), args.priorRecords), [...found.known, ...(args.captured?.urls || []), ...log.crawl.redirects.map((r) => r.url), ...log.crawl.failures.map((f) => f.url)], { source: found.source });
      if (log.discoveryGaps.total) console.error(`[crawl] discovery gaps: ${log.discoveryGaps.detail}, most linked: ${log.discoveryGaps.targets.slice(0, 5).map((t) => `${new URL(t.url).pathname} (${t.inbound})`).join(', ')} — list in _crawl-log.json#discoveryGaps`);
    }
    if (args.dynamics) {
      log.dynamicSurface = finalizeDynamic(dynamicRollup);
      console.error(`[crawl] dynamic surface (reach): ${log.dynamicSurface.endpoints.filter((e) => e.sameSite).length} same-site data endpoints, ${log.dynamicSurface.pagesWithSearchForm} pages with a search form, ${log.dynamicSurface.pagesHydrated} hydrated — depth + classification: stardust:dynamics`);
    }
    // an explicit list with no live page: one terminal outcome, never a partial run (NoLivePages, above)
    const dead = args.pages ? noLivePages(args.pages.map((p) => normalizeUrl(p, args.url)), log.crawl, args.captured) : null;
    delete log.crawl.outcome; delete log.crawl.noLivePages;
    if (dead) { log.crawl.outcome = 'NoLivePages'; log.crawl.noLivePages = dead; }
    // merge into existing _crawl-log.json if present
    const logPath = path.join(args.out, '_crawl-log.json');
    const prev = existsSync(logPath) ? JSON.parse(await readFile(logPath, 'utf8')) : {};
    if (Array.isArray(prev.runs)) prev.runs = prev.runs.filter((r) => r.at !== at); // this run, written before some pages were loaded again
    await writeFile(logPath, JSON.stringify(appendRun(prev, log, at), null, 2));
    console.error(`[crawl] ${more ? 'so far' : 'done'}. ${ok}/${urls.length} captured, ${log.crawl.redirects.length} redirect(s) (crawl.redirects), ${log.crawl.failures.length} failed${log.crawl.degraded.length ? `, ${log.crawl.degraded.length} without a full screenshot (crawl.degraded)` : ''}. log: ${logPath}`);
    return dead;
  }
  const walled = new Map(); // queue index → the wall's error: retried once after the main pass
  let walls = null; // the crawl.walls row, once the retry has started: a wall after that is final
  let nextIdx = 0;
  async function worker() {
    const ctx = await newContext(browser, stealth, args.url);
    while (nextIdx < urls.length) {
      const idx = nextIdx;
      nextIdx += 1;
      try {
        await captureAt(ctx, idx);
      } catch (err) {
        if (err.walled && !walls) {
          walled.set(idx, err);
          console.error(`[crawl] WALL ${slugs[idx]}  ${err.message} (one retry after the main pass)`);
          continue;
        }
        if (walls && denies(err)) { walls.pages += 1; walls.denied += 1; }
        failedAt(idx, err);
      }
    }
    await ctx.close();
  }
  await Promise.all(Array.from({ length: Math.min(args.concurrency, urls.length) }, worker));
  if (walled.size) {
    const loaded = () => results.filter(Boolean).length;
    const pages = [...walled.keys()].sort((a, b) => a - b);
    const cooldown = `${WALL_COOLDOWN_MS / 1000} s cool-down`;
    walls = { kind: 'rate-limit', pages: pages.length, cooldownMs: WALL_COOLDOWN_MS, paceMs: null, recovered: 0, denied: 0, skipped: 0 };
    log.crawl.walls = [walls];
    console.error(`[crawl] ${pages.length} page(s) answered a denial page after ${loaded()} loaded: likely a rate limit. One retry, one page at a time, after a ${cooldown}`);
    const ctx = await newContext(browser, stealth, args.url);
    const retry = await retryWalled(pages, (idx) => captureAt(ctx, idx), { wait: (ms) => new Promise((resolve) => { setTimeout(resolve, ms); }) });
    await ctx.close();
    walls.paceMs = retry.paceMs;
    walls.recovered = retry.recovered.length;
    for (const { item, err } of retry.failed) failedAt(item, err);
    if (retry.denied) {
      const { item, err } = retry.denied;
      walls.denied += 1;
      // the first page retried has no pace to name: the cool-down came before it
      const tried = pages.length - retry.skipped.length;
      const pace = tried > 1 ? `, ${tried} page(s) into the retry at about one page per ${Math.round(retry.paceMs / 1000)} s` : '';
      err.message += ` — denied again after a ${cooldown}${pace} (${loaded()} page(s) loaded this run): likely a rate limit by cookie or session. Crawl slower (STARDUST_LIVE_PACE_MS); a site that denies a slower crawl too blocks the crawler, and its owner must allow it`;
      failedAt(item, err);
    }
    for (const idx of retry.skipped) {
      const err = walled.get(idx);
      walls.skipped += 1;
      err.message += ` — not retried: the retry after a ${cooldown} stopped at ${slugs[retry.denied.item]}, denied again`;
      failedAt(idx, err);
    }
    if (nextIdx < urls.length) await worker(); // a retried page's redirect target joined the queue
  }
  const { waiting, again, times } = await otherSitePages();
  await browser.close();
  const at = new Date().toISOString();
  let dead = await conclude(at, waiting.length > 0);
  if (waiting.length && job && !job.inJob()) { // minutes between the loads: not while a step waits for this command
    console.log(`[crawl] from another site came ${waiting.map((x) => `${x.slug} (${x.host})`).join(', ')}: NOT captured. Ask for them again as a job (${times}):\n  ${job.jobCommands('crawl-again', [process.argv[0], process.argv[1], '--url', args.url, '--pages', waiting.map((x) => x.url).join(','), '--out', args.out, ...(args.dynamics ? ['--dynamics'] : [])]).start}`);
    dead = await conclude(at);
  } else if (waiting.length) {
    console.log(`NOW: all other pages are captured, go on with them. From another site came ${waiting.map((x) => `${x.slug} (${x.host})`).join(', ')}: asked for again meanwhile, ${times}`);
    await again();
    dead = await conclude(at);
  }
  if (dead) {
    console.error(`[crawl] ${dead.detail}`);
    console.error(`[crawl] exit ${NO_LIVE_PAGES_EXIT}: the run stops here, and the same list fails the same way. Rows: ${path.join(args.out, '_crawl-log.json')}#crawl.noLivePages; the next step: extract/reference/failure-modes.md`);
    process.exitCode = NO_LIVE_PAGES_EXIT;
  }
}

if (IS_MAIN) main().catch((e) => { console.error(`[crawl] fatal: ${e.message}`); process.exit(2); });
