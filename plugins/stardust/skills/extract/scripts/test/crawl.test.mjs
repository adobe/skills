#!/usr/bin/env node
// skills/extract/scripts/test/crawl.test.mjs — the crawl.mjs pure helpers, on fixture HTML and without a
// browser or network: locale-root detection by path shape, the first-level capture-gap listing per root
// (same-origin links on the root page under its own path, minus what the crawl captured; query, hash and
// trailing slash folded; assets, mailto:/tel: and other hosts dropped; www. folded), the ready ledger
// detail string, both link-list shapes — and that importing the module or asking --help starts no crawl
// and writes nothing. The bot walls, on stub pages (no browser): the header classifier (Cloudflare / Akamai /
// F5 / CloudFront-AWS WAF signatures, a bare 403 is not a challenge), the fingerprint-reject test, the inline
// 2xx-interstitial rule and its title regex, --page-timeout parsing; probeEntry — the page, a challenge, a
// fingerprint block, a 2xx interstitial, the escalated probe's solve window; capturePage — a clean page is a
// record, a 2xx interstitial / an uncleared 403 challenge / a CloudFront 403 on an inner page are BotChallenge
// failures naming the wall (a bare 403 stays HTTPError), a navigation that never settles is a TimeoutError under
// the per-page deadline and the tab is closed. --skip-captured (an extend pass): captured pages leave discovery and
// --pages before the cap, the entry included; relative state urls resolve against site.originUrl; their slugs stay
// reserved; their urls are no capture gap; an unreadable or pages-less state file, or an off-origin --pages entry,
// exits 2 and an all-captured --pages list exits 0 in one line, both before any browser; records already under
// <out>/pages count as captured; a `www.` prefix is one page; under --skip-captured --pages is exact (no entry);
// assets and other hosts never take a slot in either order; --select-only parses. The outcome of a requested url
// (#873): the same-page rule, a redirect (HTTP, meta, script, another origin) is a row and no record, a broken redirect,
// a login wall, a soft 404 by heading or by the origin's not-found fingerprint (never a bot wall), the 5xx retry, the
// queue rule for a redirect target, and a redirect source an earlier run recorded counts as captured. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as crawl from '../crawl.mjs';

// the front door (browser.mjs) in either layout (plugin tree / project copy)
const session = await import(['../../../stardust/scripts/browser.mjs', '../../stardust/browser.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)).href);

const {
  captureGaps, clearChallenge, crawlerLiveBindings, localeRootPath, maxPages, selectPages, parseArgs, discover, pageTimeoutMs, PAGE_TIMEOUT_MS_DEFAULT, challengeMarker, isChallengeResponse, isFingerprintBlock, WALL_TITLE, WALL_TEXT_MAX_BYTES, wallProbeInPage, inlineWallMarker, probeEntry, capturePage, retryWalled, WALL_COOLDOWN_MS, screenshotPage,
} = crawl;

// the stub pages below navigate one host back-to-back; live-session's per-host pacing has its own tests
process.env.STARDUST_LIVE_PACE_MS = '0';
process.env.STARDUST_LIVE_MAX_PARALLEL = '0';
process.env.STARDUST_LIVE_STATE = '0';
process.env.TMPDIR = mkdtempSync(join(tmpdir(), 'crawl-live-state-')); // the shared throttle's state root for this process

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'crawl.mjs');
const ROSTER = join(HERE, '..', '..', '..', 'replica', 'scripts', 'extend-roster.mjs'); // writes the roster --pages-file replays
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const checkAsync = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').join('\n  ')}`); } };
// stderr lines console.error printed while fn ran
const stderrOf = async (fn) => {
  const lines = []; const saved = console.error;
  console.error = (...a) => { lines.push(a.join(' ')); };
  try { await fn(); } finally { console.error = saved; }
  return lines;
};

// The fixture's links the way the browser hands them to capture(): every a[href], resolved against the page.
const hrefs = (html, base) => [...html.matchAll(/<a\b[^>]*\bhref=["']([^"']+)["']/gi)].map((m) => { try { return new URL(m[1], base).href; } catch { return null; } }).filter(Boolean);

const ROOT_HTML = `<!doctype html><html lang="en-CA"><body>
<nav>
  <a href="/ca/en/">Home</a>
  <a href="/ca/en/about">About us</a>
  <a href="https://www.example.com/ca/en/products/">Products</a>
  <a href="/ca/en/products/widget?ref=nav">Widget</a>
  <a href="/ca/en/news#latest">News</a>
  <a href="/ca/en/news/">News (again)</a>
  <a href="/ca/fr/">Français</a>
  <a href="/">Global</a>
  <a href="/ca/en/brochure.pdf">Brochure</a>
  <a href="/ca/en/hero.jpg">Image</a>
  <a href="mailto:hello@example.com">Mail</a>
  <a href="tel:+15550100">Call</a>
  <a href="https://other.example.org/ca/en/x">Partner</a>
  <a href="#top">Top</a>
</nav></body></html>`;

check('localeRootPath: one or two segments of locale codes are roots (trailing slash, query, hash ignored; case kept); anything else is not', () => {
  for (const [u, want] of [
    ['https://x.example/en', '/en'], ['https://x.example/en/', '/en'], ['https://x.example/fr-ca', '/fr-ca'], ['https://x.example/de_DE/', '/de_DE'],
    ['https://x.example/ca/en', '/ca/en'], ['https://x.example/ca/en/?q=1#x', '/ca/en'], ['https://x.example/zh-hant', '/zh-hant'], ['https://x.example/it', '/it'],
    ['https://x.example/', null], ['https://x.example/about', null], ['https://x.example/ca/en/about', null], ['https://x.example/en/products', null],
    ['https://x.example/pricing', null], ['https://x.example/en-us-west', null], ['not a url', null], [undefined, null],
  ]) assert.equal(localeRootPath(u), want, String(u));
});
check('captureGaps: first-level targets under a captured locale root minus the captured ones — query/hash/slash and www. folded; assets, mailto:, tel:, other hosts, other subtrees and the root itself dropped; a root whose targets are all captured lists 0; the ledger detail is ready', () => {
  const records = [
    { slug: 'index', url: 'https://example.com/', finalUrl: 'https://example.com/', links: ['https://example.com/ca/en/', 'https://example.com/about'] },
    { slug: 'ca-en', url: 'https://example.com/ca/en', finalUrl: 'https://example.com/ca/en/', links: hrefs(ROOT_HTML, 'https://example.com/ca/en/') },
    { slug: 'ca-en-about', url: 'https://example.com/ca/en/about', finalUrl: 'https://example.com/ca/en/about', links: [] },
    { slug: 'fr-fr', url: 'https://example.com/fr/fr/', finalUrl: 'https://example.com/fr/fr/', links: { internal: ['/fr/fr/a-propos', 'https://example.com/fr/fr/produits/'], external: ['https://other.example.org/'] } },
    { slug: 'fr-fr-a-propos', url: 'https://example.com/fr/fr/a-propos/', finalUrl: 'https://example.com/fr/fr/a-propos/', links: [] },
    { slug: 'fr-fr-produits', url: 'https://example.com/fr/fr/produits', finalUrl: 'https://www.example.com/fr/fr/produits/', links: [] },
  ];
  const { roots, detail } = captureGaps(records);
  assert.deepEqual(roots, [
    { root: '/ca/en', slug: 'ca-en', linked: 4, uncaptured: ['/ca/en/news', '/ca/en/products', '/ca/en/products/widget'] },
    { root: '/fr/fr', slug: 'fr-fr', linked: 2, uncaptured: [] },
  ]);
  assert.equal(detail, 'uncaptured first-level targets: ca/en 3, fr/fr 0');
});
check('gapRecords (incremental, --skip-captured): an earlier locale root keeps its outstanding children — capturing one of two leaves the other as a gap, not `roots: []`', () => {
  const prior = [{ slug: 'fr', url: 'https://example.com/fr/', links: ['https://example.com/fr/a', 'https://example.com/fr/b'] }, { slug: 'index', url: 'https://example.com/' }];
  const now = [{ slug: 'fr-a', url: 'https://example.com/fr/a', links: [] }];
  const { roots, detail } = captureGaps(crawl.gapRecords(now, prior), ['https://example.com/', 'https://example.com/fr/']);
  assert.deepEqual(roots, [{ root: '/fr', slug: 'fr', linked: 2, uncaptured: ['/fr/b'] }]);
  assert.equal(detail, 'uncaptured first-level targets: fr 1');
  assert.deepEqual(captureGaps(now, ['https://example.com/fr/']).roots, [], 'this run\'s records alone (the bug)');
  assert.equal(crawl.gapRecords([{ slug: 'fr', url: 'https://example.com/fr/', links: [] }], prior).filter((r) => r.slug === 'fr').length, 1, 'a re-captured record replaces the earlier one');
});
check('captureGaps: no locale root captured → no roots and a detail that says so; a root page without links lists 0 of 0; records without links or with an unparsable url survive', () => {
  assert.deepEqual(captureGaps([{ slug: 'index', url: 'https://example.com/', links: ['https://example.com/en/x'] }, { slug: 'about', url: 'https://example.com/about' }]), { roots: [], detail: 'uncaptured first-level targets: none (no locale root captured)' });
  assert.deepEqual(captureGaps([{ slug: 'en', url: 'https://example.com/en' }, { slug: 'junk', url: 'nope' }]).roots, [{ root: '/en', slug: 'en', linked: 0, uncaptured: [] }]);
  assert.deepEqual(captureGaps([]).roots, []);
});
check('--help prints the usage header (naming captureGaps, --page-timeout, the browser tiers and the wall classification) and exits 0 without playwright, writing nothing; importing this module started no crawl', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'crawl-help-'));
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /^crawl\.mjs — reference Playwright crawler/); assert.match(r.stdout, /Usage:/); assert.match(r.stdout, /`captureGaps` \(/); assert.doesNotMatch(r.stdout, /VISIBILITY FILTER/, 'how to call it, not why it was written'); assert.equal(r.stderr, '');
  assert.match(r.stdout, /--page-timeout <s>\s+per-page deadline \(default 60; 0 = none\)/);
  assert.match(r.stdout, /technique chrome \|\s+chromium-fallback/); assert.match(r.stdout, /chrome-escalated/); assert.match(r.stdout, /errorClass BotChallenge/); assert.match(r.stdout, /CloudFront \/ AWS WAF/); assert.match(r.stdout, /STARDUST_LIVE_PACE_MS/);
  assert.match(r.stdout, /3 when no page of a --pages list is live \(NoLivePages/);
  assert.deepEqual(readdirSync(cwd), []);
  rmSync(cwd, { recursive: true, force: true });
  // this file imported ../crawl.mjs above: a module that ran main() on import would have exited 2 on the missing browser
});

check('maxPages: 0 is no cap (--all / --prep); missing or bad values fall back to 25; others are floored and at least 1', () => {
  assert.equal(maxPages('0'), Infinity); assert.equal(maxPages(undefined), 25); assert.equal(maxPages('abc'), 25); assert.equal(maxPages('40'), 40); assert.equal(maxPages('2.7'), 2);
});
check('parseArgs: only --link-first turns link-first on; --max alone (a default or roster cap) never does', () => {
  const parse = (...rest) => parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', ...rest]);
  assert.equal(parse().linkFirst, false);
  assert.equal(parse('--max', '5').linkFirst, false);
  assert.equal(parse('--max', '100').linkFirst, false);
  assert.equal(parse('--link-first', '--max', '30').linkFirst, true);
  assert.equal(parse('--link-first', '--max', '30').max, 30);
});
check('parseArgs: the cookie/consent overlay heuristic is off unless --consent-overlays', () => {
  const parse = (...rest) => parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', ...rest]);
  assert.equal(parse().consentOverlays, false);
  assert.equal(parse('--consent-overlays').consentOverlays, true);
});
check('selectPages: link-first takes the entry, then its same-origin page links in document order, then discovered pages; without it, entry then discovered', () => {
  const entry = 'https://ex.test/';
  const linked = ['https://ex.test/', 'https://ex.test/#top', '/about', '/about/', '/about#team', 'https://other.test/x',
    '/report.pdf', '/logo.svg?v=2', '/pricing', '/contact'];
  const discovered = ['https://ex.test/blog/a', 'https://ex.test/pricing', 'https://ex.test/blog/b'];
  const pick = (max, linkFirst) => selectPages({ entry, origin: 'https://ex.test', linked, discovered, max, linkFirst }).urls;
  assert.deepEqual(pick(10, true), ['https://ex.test/', 'https://ex.test/about', 'https://ex.test/pricing',
    'https://ex.test/contact', 'https://ex.test/blog/a', 'https://ex.test/blog/b']);
  assert.deepEqual(pick(3, true), ['https://ex.test/', 'https://ex.test/about', 'https://ex.test/pricing']);
  assert.deepEqual(pick(10, false), ['https://ex.test/', 'https://ex.test/blog/a', 'https://ex.test/pricing',
    'https://ex.test/blog/b']);
  assert.equal(pick(Infinity, true).length, 6);
});
check('selectPages: link-first applies the same-origin and asset checks to the discovered list too (BFS passes the same links twice)', () => {
  const links = ['https://ex.test/about', 'https://ex.test/report.pdf', 'https://ex.test.evil.test/partner', '/video.mp4', '/song.mp3'];
  const { urls } = selectPages({ entry: 'https://ex.test/', origin: 'https://ex.test', linked: links, discovered: links, max: 4, linkFirst: true });
  assert.deepEqual(urls, ['https://ex.test/', 'https://ex.test/about']);
});
check('selectPages: an unparsable href is skipped and reported, never thrown, in both modes', () => {
  for (const linkFirst of [true, false]) {
    const { urls, skipped } = selectPages({ entry: 'https://ex.test/', origin: 'https://ex.test',
      linked: ['https://ex.test:bad/contact', '/about'], discovered: ['https://ex.test:bad/x', 'https://ex.test/a'], max: 3, linkFirst });
    assert.deepEqual(urls, linkFirst ? ['https://ex.test/', 'https://ex.test/about', 'https://ex.test/a'] : ['https://ex.test/', 'https://ex.test/a']);
    assert.ok(skipped.includes('https://ex.test:bad/x'), String(linkFirst));
    if (linkFirst) assert.ok(skipped.includes('https://ex.test:bad/contact'));
  }
});
await checkAsync('discover: a stub page with a sitemap and a malformed anchor — link-first orders and skips, the default keeps sitemap order', async () => {
  const origin = 'https://ex.test';
  const links = ['https://ex.test/about', 'https://ex.test:bad/contact', 'https://ex.test/pricing'];
  const sitemap = '<urlset><url><loc>https://ex.test/blog/a</loc></url><url><loc>https://ex.test/about</loc></url></urlset>';
  const stub = (map) => ({ evaluate: async (_fn, arg) => (arg === origin ? links : (map[arg] ?? '')) });
  const run = async (flags, map) => {
    let value;
    const lines = await stderrOf(async () => { value = await discover(parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', ...flags]), stub(map)); });
    return { value, lines };
  };
  const withMap = { 'https://ex.test/sitemap.xml': sitemap };
  let r = await run(['--link-first', '--max', '1'], withMap);
  assert.deepEqual(r.value, ['https://ex.test/']);
  r = await run(['--link-first', '--max', '3'], withMap);
  assert.deepEqual(r.value, ['https://ex.test/', 'https://ex.test/about', 'https://ex.test/pricing']);
  assert.ok(r.lines.some((l) => /skipped 1 URL\(s\): https:\/\/ex\.test:bad\/contact \(unparsable\)/.test(l) && l.includes('https://ex.test:bad/contact')), r.lines.join('\n'));
  r = await run(['--max', '3'], withMap);
  assert.deepEqual(r.value, ['https://ex.test/', 'https://ex.test/blog/a', 'https://ex.test/about']);
  r = await run(['--link-first', '--max', '5'], {});
  assert.deepEqual(r.value, ['https://ex.test/', 'https://ex.test/about', 'https://ex.test/pricing']);
});
// #969: a sitemap <loc> whose path is a whole URL passed the string-prefix origin test and became a page the run
// could not deliver (the source answered 301, EDS cannot serve the path). It is dropped at discovery, with the
// relative and other-origin entries, and each is named on the WARN line and in args.discoverySkipped (the log's
// discovery.malformed); a path that only holds a colon or a decodable curly quote stays a page.
await checkAsync('discover: a sitemap <loc> whose path is a whole URL, a relative <loc> and another origin are dropped and named; odd but real paths stay', async () => {
  const kept = ['https://ex.test/news/what-doesn%E2%80%99t', 'https://ex.test/a/b:c'];
  const dropped = ['https://ex.test/https%3A//ex.test/x', 'https://ex.test/https://ex.test/y', '/about', 'https://ex.test.other.example/z'];
  const sitemap = `<urlset>${[dropped[0], kept[0], dropped[1], dropped[2], kept[1], dropped[3]].map((u) => `<url><loc>${u}</loc></url>`).join('')}</urlset>`;
  const stub = { evaluate: async (_fn, arg) => (arg === 'https://ex.test' ? [] : ({ 'https://ex.test/sitemap.xml': sitemap })[arg] ?? '') };
  for (const flags of [['--max', '0'], ['--max', '0', '--link-first']]) {
    const args = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', ...flags]);
    let value;
    const lines = await stderrOf(async () => { value = await discover(args, stub); });
    assert.deepEqual(value, ['https://ex.test/', ...kept], flags.join(' '));
    const warn = lines.find((l) => /WARN discovery skipped 4 /.test(l)) || '';
    for (const u of dropped) assert.ok(warn.includes(u), `${u} named on the WARN line:\n${lines.join('\n')}`);
    assert.match(warn, /https%3A\/\/ex\.test\/x \(its path is a URL\)/);
    assert.deepEqual((args.discoverySkipped || []).map((s) => s.url).sort(), [...dropped].sort(), 'every dropped entry is kept for the log');
  }
  // a child sitemap of an index gets the same check
  const index = '<sitemapindex><sitemap><loc>https://ex.test/pages.xml</loc></sitemap></sitemapindex>';
  const child = { evaluate: async (_fn, arg) => (arg === 'https://ex.test' ? [] : ({ 'https://ex.test/sitemap.xml': index, 'https://ex.test/pages.xml': sitemap })[arg] ?? '') };
  let value; await stderrOf(async () => { value = await discover(parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--max', '0']), child); });
  assert.deepEqual(value, ['https://ex.test/', ...kept]);
});
await checkAsync('discover: BFS links get the same page check (a prefix-sharing host, a path that is a URL)', async () => {
  const links = ['https://ex.test/about', 'https://ex.test.other.example/z', 'https://ex.test/https://ex.test/y'];
  const stub = { evaluate: async (_fn, arg) => (arg === 'https://ex.test' ? links : '') };
  const args = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--max', '0']);
  let value; const lines = await stderrOf(async () => { value = await discover(args, stub); });
  assert.deepEqual(value, ['https://ex.test/', 'https://ex.test/about']);
  assert.ok(lines.some((l) => /WARN discovery skipped 2 /.test(l)), lines.join('\n'));
});
await checkAsync('discover --pages: a listed page whose path is a URL is kept (listed pages are never dropped) and named on a WARN line', async () => {
  const args = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--pages', 'https://ex.test/https%3A//ex.test/x,/about']);
  let value; const lines = await stderrOf(async () => { value = await discover(args, { evaluate: async () => [] }); });
  assert.deepEqual(value, ['https://ex.test/', 'https://ex.test/https%3A//ex.test/x', 'https://ex.test/about']);
  assert.ok(lines.some((l) => /WARN/.test(l) && l.includes('https://ex.test/https%3A//ex.test/x') && /path is a URL/.test(l)), lines.join('\n'));
});
check('robotsSitemaps / sitemapLocs: Sitemap: lines resolved and deduped (any case, relative too); locs split into origin pages and child .xml sitemaps, &amp; decoded', () => {
  assert.deepEqual(crawl.robotsSitemaps('User-agent: *\nSitemap: https://ex.test/sitemap.xml\nsitemap:/news-sitemap.xml\nSITEMAP: https://ex.test/sitemap.xml\nSitemap:', 'https://ex.test'),
    ['https://ex.test/sitemap.xml', 'https://ex.test/news-sitemap.xml']);
  assert.deepEqual(crawl.robotsSitemaps('', 'https://ex.test'), []);
  const xml = '<urlset><url><loc> https://ex.test/a?x=1&amp;y=2 </loc></url><url><loc>https://other.test/b</loc></url><url><loc>https://ex.test/child.xml</loc></url></urlset>';
  assert.deepEqual(crawl.sitemapLocs(xml, 'https://ex.test'), { pages: ['https://ex.test/a?x=1&y=2'], children: ['https://ex.test/child.xml'], dropped: [{ url: 'https://other.test/b', reason: 'another origin' }] });
});
check('unionDiscovered: sitemap pages first, then the entry page links the sitemap lacks (slash/hash folded) — assets, other hosts and unparsable hrefs never join', () => {
  const r = crawl.unionDiscovered(['https://ex.test/', 'https://ex.test/about/'],
    ['https://ex.test/about', 'https://ex.test/donate#form', 'https://ex.test/report.pdf', 'https://other.test/x', 'https://ex.test:bad/y', 'https://ex.test/donate/', 'https://ex.test/shop'], 'https://ex.test');
  assert.deepEqual(r.linkOnly, ['https://ex.test/donate', 'https://ex.test/shop']);
  assert.deepEqual(r.discovered, ['https://ex.test/', 'https://ex.test/about/', 'https://ex.test/donate', 'https://ex.test/shop']);
  assert.deepEqual(crawl.unionDiscovered(['https://ex.test/a'], ['https://ex.test/', 'https://ex.test/b'], 'https://ex.test', 'https://ex.test/').linkOnly, ['https://ex.test/b'], 'the entry is never link-only');
});
await checkAsync('discoverPages: an incomplete sitemap is united with the entry page links (after the sitemap, so a cap the sitemap fills is unchanged); a robots.txt Sitemap: is read; no sitemap → links', async () => {
  const origin = 'https://ex.test';
  const links = ['https://ex.test/', 'https://ex.test/about', 'https://ex.test/adopt', 'https://ex.test/logo.png'];
  const stub = (map) => ({ evaluate: async (_fn, arg) => (arg === origin ? links : (map[arg] ?? '')) });
  const run = async (flags, map) => { let v; await stderrOf(async () => { v = await crawl.discoverPages(parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', ...flags]), stub(map)); }); return v; };
  const sm = '<urlset><url><loc>https://ex.test/blog/a</loc></url><url><loc>https://ex.test/about</loc></url></urlset>';
  let r = await run(['--max', '0'], { 'https://ex.test/sitemap.xml': sm });
  assert.equal(r.source, 'sitemap'); assert.deepEqual(r.sitemaps, ['https://ex.test/sitemap.xml']);
  assert.deepEqual(r.linkOnly, ['https://ex.test/adopt']);
  assert.deepEqual(r.urls, ['https://ex.test/', 'https://ex.test/blog/a', 'https://ex.test/about', 'https://ex.test/adopt']);
  r = await run(['--max', '3'], { 'https://ex.test/sitemap.xml': sm });
  assert.deepEqual(r.urls, ['https://ex.test/', 'https://ex.test/blog/a', 'https://ex.test/about'], 'the cap the sitemap fills keeps its pages');
  // robots.txt declares a second sitemap: its pages join /sitemap.xml's
  r = await run(['--max', '0'], { 'https://ex.test/sitemap.xml': sm, 'https://ex.test/robots.txt': 'Sitemap: https://ex.test/pages.xml', 'https://ex.test/pages.xml': '<urlset><url><loc>https://ex.test/adopt</loc></url><url><loc>https://ex.test/shop</loc></url></urlset>' });
  assert.deepEqual(r.sitemaps, ['https://ex.test/sitemap.xml', 'https://ex.test/pages.xml']);
  assert.deepEqual(r.linkOnly, [], '/adopt is in a declared sitemap');
  assert.deepEqual(r.known, ['https://ex.test/blog/a', 'https://ex.test/about', 'https://ex.test/adopt', 'https://ex.test/shop']);
  // only robots.txt names the sitemap (no /sitemap.xml); an index is followed one level
  r = await run(['--max', '0'], { 'https://ex.test/robots.txt': 'Sitemap: /idx.xml', 'https://ex.test/idx.xml': '<sitemapindex><sitemap><loc>https://ex.test/p.xml</loc></sitemap></sitemapindex>', 'https://ex.test/p.xml': sm });
  assert.deepEqual(r.sitemaps, ['https://ex.test/idx.xml']); assert.deepEqual(r.linkOnly, ['https://ex.test/adopt']);
  r = await run(['--max', '0'], {});
  assert.equal(r.source, 'links'); assert.deepEqual(r.linkOnly, []);
  assert.deepEqual(r.urls, ['https://ex.test/', 'https://ex.test/about', 'https://ex.test/adopt', 'https://ex.test/logo.png'], 'the BFS fallback is unchanged');
});
check('specDiscovery: every url spec recorded is known; Q-SCOPE-3 picks the off-sitemap live pages that join — in scope all, out of scope / per page none, unanswered the ones with traffic', () => {
  const rows = [
    { url: 'https://ex.test/a', in_sitemap: 1, outcome: 'page' },
    { url: 'https://ex.test/old', final_url: 'https://ex.test/new', in_sitemap: 1, outcome: 'redirect' },
    { url: 'https://ex.test/adopt', in_sitemap: 0, outcome: 'page', pageviews_90d: 120 },
    { url: 'https://ex.test/quiet', in_sitemap: 0, outcome: 'page', pageviews_90d: 0 },
    { url: 'https://ex.test/gone', in_sitemap: 0, outcome: 'not-found' },
    { id: 9 },
  ];
  const q = (option) => [{ id: 'Q-OTHER', answer: { option: 0 } }, { id: 'Q-SCOPE-3', answer: option === undefined ? null : { option } }];
  const d = crawl.specDiscovery(rows, q());
  assert.deepEqual(d.known, ['https://ex.test/a', 'https://ex.test/old', 'https://ex.test/new', 'https://ex.test/adopt', 'https://ex.test/quiet', 'https://ex.test/gone']);
  assert.deepEqual([d.offSitemap, d.decision, d.include], [2, 'default: in scope with traffic', ['https://ex.test/adopt']]);
  assert.deepEqual(crawl.specDiscovery(rows, q(0)).include, ['https://ex.test/adopt', 'https://ex.test/quiet']);
  assert.deepEqual(crawl.specDiscovery(rows, q(1)).include, []);
  assert.equal(crawl.specDiscovery(rows, q(2)).decision, 'per page');
  assert.deepEqual(crawl.specDiscovery(rows, null).include, ['https://ex.test/adopt'], 'no question recorded: the default');
});
check('loadSpecKnowledge: null without urls.jsonl; reads the rows and open-questions.json (a bad line skipped, a missing questions file is none); --knowledge defaults to stardust/spec/knowledge', () => {
  const dir = mkdtempSync(join(tmpdir(), 'crawl-spec-'));
  try {
    assert.equal(crawl.loadSpecKnowledge(dir), null);
    writeFileSync(join(dir, 'urls.jsonl'), '{"url":"https://ex.test/adopt","in_sitemap":0,"outcome":"page","pageviews_90d":3}\nnot json\n');
    assert.deepEqual(crawl.loadSpecKnowledge(dir).include, ['https://ex.test/adopt']);
    writeFileSync(join(dir, 'open-questions.json'), JSON.stringify([{ id: 'Q-SCOPE-3', answer: { option: 1 } }]));
    const k = crawl.loadSpecKnowledge(dir);
    assert.deepEqual([k.dir, k.decision, k.include, k.known], [dir, 'out of scope', [], ['https://ex.test/adopt']]);
  } finally { rmSync(dir, { recursive: true, force: true }); }
  assert.equal(parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/']).knowledge, 'stardust/spec/knowledge');
  assert.throws(() => parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--knowledge']), /--knowledge needs a spec knowledge directory/);
});
await checkAsync('discoverPages with spec knowledge: the included off-sitemap pages follow the discovered list, everything spec recorded is known', async () => {
  const origin = 'https://ex.test';
  const stub = { evaluate: async (_fn, arg) => (arg === origin ? ['https://ex.test/about'] : ({ 'https://ex.test/sitemap.xml': '<urlset><url><loc>https://ex.test/a</loc></url></urlset>' })[arg] ?? '') };
  const args = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--max', '0']);
  args.spec = { dir: 'k', ...crawl.specDiscovery([{ url: 'https://ex.test/adopt', in_sitemap: 0, outcome: 'page', pageviews_90d: 5 }, { url: 'https://ex.test/quiet', in_sitemap: 0, outcome: 'page' }]) };
  let r; await stderrOf(async () => { r = await crawl.discoverPages(args, stub); });
  assert.deepEqual(r.urls, ['https://ex.test/', 'https://ex.test/a', 'https://ex.test/about', 'https://ex.test/adopt']);
  assert.ok(r.known.includes('https://ex.test/quiet'), 'settled by spec: never a discovery gap');
});
check('discoveryGaps: pages linked from any captured page that discovery never listed nor the crawl captured — ordered by inbound pages; slash/query/hash/www folded; assets, other hosts, mailto: dropped; the ledger detail names the source', () => {
  const records = [
    { slug: 'index', url: 'https://ex.test/', links: ['/about', '/adopt/dogs', 'https://www.ex.test/adopt/cats/?p=2#x', 'mailto:a@ex.test', '/brochure.pdf', 'https://other.test/z', '/legal'] },
    { slug: 'about', url: 'https://ex.test/about', finalUrl: 'https://ex.test/about-us', links: ['/adopt/dogs/', '/about-us', '/legal'] },
    { slug: 'junk', url: 'nope', links: ['/x'] },
  ];
  const g = crawl.discoveryGaps(records, ['https://ex.test/legal']);
  assert.deepEqual(g.targets, [
    { url: 'https://ex.test/adopt/dogs', inbound: 2, from: ['about', 'index'] },
    { url: 'https://www.ex.test/adopt/cats/', inbound: 1, from: ['index'] },
  ]);
  assert.equal(g.total, 2); assert.equal(g.detail, 'linked pages outside discovery: 2 (not in the sitemap, not captured)');
  assert.equal(crawl.discoveryGaps(records, [], { source: 'links', limit: 1 }).targets.length, 1);
  assert.match(crawl.discoveryGaps(records, [], { source: 'links' }).detail, /not linked from the entry page/);
  assert.deepEqual(crawl.discoveryGaps([]), { source: 'sitemap', total: 0, targets: [], detail: 'linked pages outside discovery: none' });
});
// ---- --skip-captured: a later pass over a captured site (replica's extend pass) ----------------------------------
const STATE = { pages: [
  { slug: 'index', url: 'https://ex.test/' },
  { slug: 'about', url: 'https://ex.test/about/', finalUrl: 'https://ex.test/about-us' },
  { slug: 'blog-a', url: 'not a url' },
] };
check('parseArgs: --skip-captured takes a path; a missing value is a usage error', () => {
  const parse = (...rest) => parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', ...rest]);
  assert.equal(parse('--skip-captured', 'stardust/state.json').skipCaptured, 'stardust/state.json');
  assert.equal(parse().skipCaptured, undefined);
  assert.throws(() => parse('--skip-captured'), /--skip-captured needs a state\.json path/);
  assert.throws(() => parse('--skip-captured', '--max', '3'), /--skip-captured needs a state\.json path/);
  assert.equal(parse('--select-only').selectOnly, true);
  const ext = parse('--skip-captured', 's.json', '--reserve-slugs', 'slugs.txt', '--skip-failed', '--first-run-order');
  assert.deepEqual([ext.reserveSlugs, ext.skipFailed, ext.firstRunOrder], ['slugs.txt', true, true]);
  for (const f of [['--reserve-slugs', 'x.txt'], ['--skip-failed'], ['--first-run-order']]) assert.throws(() => parse(...f), new RegExp(`${f[0]} goes with --skip-captured`));
  for (const tail of [['--reserve-slugs'], ['--reserve-slugs', ' '], ['--reserve-slugs', '--skip-failed']]) assert.throws(() => parse('--skip-captured', 's.json', ...tail), /--reserve-slugs needs a file of slugs/);
  assert.equal(parse().selectOnly, undefined);
});
check('capturedFromState: url and finalUrl keys slash-folded, every slug reserved (an unparsable url too); a valid empty pages[] is empty; no pages[] array throws', () => {
  const c = crawl.capturedFromState(STATE);
  assert.deepEqual([...c.keys].sort(), ['https://ex.test', 'https://ex.test/about', 'https://ex.test/about-us']);
  assert.deepEqual([...c.slugs].sort(), ['about', 'blog-a', 'index']);
  assert.equal(c.urls.length, 3);
  assert.equal(crawl.capturedFromState({ pages: [] }).keys.size, 0);
  for (const s of [{}, null, { pages: 'x' }]) assert.throws(() => crawl.capturedFromState(s), /has no pages\[\] array/);
});
check('capturedFromState: relative urls (the golden migrate fixture\'s shape) resolve against site.originUrl', () => {
  const c = crawl.capturedFromState({ site: { originUrl: 'https://ex.test' }, pages: [
    { slug: 'index', url: '/' }, { slug: 'docs', url: '/docs/' }, { slug: 'start', url: '/docs/getting-started.html' }] });
  assert.deepEqual([...c.keys].sort(), ['https://ex.test', 'https://ex.test/docs', 'https://ex.test/docs/getting-started.html']);
  assert.equal(crawl.capturedFromState({ pages: [{ slug: 'x', url: '/x' }] }).keys.size, 0, 'no origin: unresolvable, slug still reserved');
});
check('precheckPages: off-origin listed urls are named; fresh is exactly the uncaptured listed pages — never the entry', () => {
  const args = { url: 'https://ex.test/', pages: ['/about', '/new', 'https://other.test/x'], captured: crawl.capturedFromState(STATE) };
  const r = crawl.precheckPages(args);
  assert.deepEqual(r.offOrigin, ['https://other.test/x']);
  assert.deepEqual(r.fresh, ['https://ex.test/new']);
  assert.deepEqual(crawl.precheckPages({ ...args, pages: ['/about/', '/about-us'] }).fresh, []);
});
check('selectPages: excluded pages (the entry included) are dropped BEFORE the cap — max n is the next n', () => {
  const exclude = crawl.capturedFromState(STATE).keys;
  const discovered = ['https://ex.test/about', 'https://ex.test/blog/a', 'https://ex.test/about-us/', 'https://ex.test/blog/b', 'https://ex.test/blog/c'];
  const pick = (max, linkFirst) => selectPages({ entry: 'https://ex.test/', origin: 'https://ex.test', linked: ['/pricing', '/about'], discovered, max, linkFirst, exclude }).urls;
  assert.deepEqual(pick(2, false), ['https://ex.test/blog/a', 'https://ex.test/blog/b']);
  assert.deepEqual(pick(2, true), ['https://ex.test/pricing', 'https://ex.test/blog/a']);
  assert.deepEqual(pick(Infinity, false), ['https://ex.test/blog/a', 'https://ex.test/blog/b', 'https://ex.test/blog/c']);
});
check('assignSlugs: a new page never takes a slug an earlier pass holds — the clean slug, then -<hash4>, then -<hash8>', () => {
  const slugs = crawl.assignSlugs(['https://ex.test/about', 'https://ex.test/blog/a'], new Set(['about']));
  assert.match(slugs[0], /^about-[0-9a-f]{4}$/);
  assert.equal(slugs[1], 'blog-a');
  const hash4 = slugs[0];
  const again = crawl.assignSlugs(['https://ex.test/about'], new Set(['about', hash4]));
  assert.match(again[0], /^about-[0-9a-f]{8}$/);
  assert.ok(again[0].startsWith(hash4));
  assert.deepEqual(crawl.assignSlugs(['https://ex.test/about']), ['about'], 'no taken set: unchanged');
});
await checkAsync('discover --skip-captured: --pages drops listed pages already captured (named) and never adds the entry — the list is exact; discovery skips them before --max', async () => {
  const origin = 'https://ex.test';
  const sitemap = '<urlset><url><loc>https://ex.test/about</loc></url><url><loc>https://ex.test/blog/a</loc></url><url><loc>https://ex.test/blog/b</loc></url></urlset>';
  const stub = { evaluate: async (_fn, arg) => (arg === origin ? [] : ({ 'https://ex.test/sitemap.xml': sitemap })[arg] ?? '') };
  const run = async (flags) => {
    const args = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--skip-captured', 's.json', ...flags]);
    args.captured = crawl.capturedFromState(STATE);
    let value;
    const lines = await stderrOf(async () => { value = await discover(args, stub); });
    return { value, lines };
  };
  let r = await run(['--pages', '/about,/new-page,/about-us']);
  assert.deepEqual(r.value, ['https://ex.test/new-page']);
  assert.ok(r.lines.some((l) => /2 listed page\(s\) already captured, skipped/.test(l)), r.lines.join('\n'));
  r = await run(['--max', '1']);
  assert.deepEqual(r.value, ['https://ex.test/blog/a']);
  r = await run(['--pages', '/about']);
  assert.deepEqual(r.value, [], 'nothing new');
  // a pilot that delivered /intro, not the entry: a named extension never adds the uncaptured entry
  const args = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--skip-captured', 's.json', '--pages', '/visit']);
  args.captured = crawl.capturedFromState({ pages: [{ slug: 'intro', url: 'https://ex.test/intro' }] });
  assert.deepEqual(await discover(args, stub), ['https://ex.test/visit']);
  const plain = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--pages', '/visit']);
  assert.deepEqual(await discover(plain, stub), ['https://ex.test/', 'https://ex.test/visit'], 'without --skip-captured the entry is still added');
});
check('captureGaps: a target an earlier pass captured (alsoCaptured) is not a gap', () => {
  const rec = { url: 'https://ex.test/fr/', slug: 'fr', links: ['/fr/a', '/fr/b'] };
  assert.deepEqual(captureGaps([rec]).roots[0].uncaptured, ['/fr/a', '/fr/b']);
  assert.deepEqual(captureGaps([rec], ['https://ex.test/fr/a/']).roots[0].uncaptured, ['/fr/b']);
});
check('CLI: --skip-captured with an unreadable state file exits 2 naming the file, before any browser starts', () => {
  const root = mkdtempSync(join(tmpdir(), 'crawl-skip-captured-'));
  try {
    const result = spawnSync(process.execPath, [SCRIPT, '--url', 'https://www.example.com/', '--out', join(root, 'out'), '--skip-captured', join(root, 'missing.json')], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /\[crawl\] fatal: --skip-captured: cannot read .*missing\.json as JSON \(ENOENT\)/);
    assert.equal(existsSync(join(root, 'out')), false, 'nothing written');
    writeFileSync(join(root, 'odd.json'), '{}');
    const odd = spawnSync(process.execPath, [SCRIPT, '--url', 'https://www.example.com/', '--out', join(root, 'out'), '--skip-captured', join(root, 'odd.json')], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(odd.status, 2, odd.stderr);
    assert.match(odd.stderr, /odd\.json has no pages\[\] array/);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
check('CLI: --skip-captured with a --pages list that is all captured exits 0 with one line before any browser starts; an off-origin entry exits 2', () => {
  const root = mkdtempSync(join(tmpdir(), 'crawl-all-captured-'));
  try {
    writeFileSync(join(root, 'state.json'), JSON.stringify({ site: { originUrl: 'https://www.example.com' }, pages: [{ slug: 'index', url: '/' }, { slug: 'about', url: '/about/' }] }));
    const base = [SCRIPT, '--url', 'https://www.example.com/', '--out', join(root, 'out'), '--skip-captured', join(root, 'state.json')];
    const none = spawnSync(process.execPath, [...base, '--pages', '/about'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stderr, /0 new pages — every listed page is already captured/);
    assert.equal(none.stderr.trim().split('\n').length, 1, `one line: ${none.stderr}`);
    assert.equal(none.stdout, '');
    assert.equal(existsSync(join(root, 'out')), false, 'nothing written');
    const off = spawnSync(process.execPath, [...base, '--pages', '/about,https://other.example.org/x'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(off.status, 2, off.stderr);
    assert.match(off.stderr, /off the site of --url: https:\/\/other\.example\.org\/x/);
    // an interrupted run: a record under <out>/pages/ that state.json does not list yet is captured too
    mkdirSync(join(root, 'out', 'pages'), { recursive: true });
    writeFileSync(join(root, 'out', 'pages', 'visit.json'), JSON.stringify({ slug: 'visit', url: 'https://www.example.com/visit/' }));
    const resumed = spawnSync(process.execPath, [...base, '--pages', '/visit'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(resumed.status, 0, resumed.stderr);
    assert.match(resumed.stderr, /0 new pages .*1 record\(s\) under .*pages not in it/);
    assert.match(resumed.stderr, /^\[crawl\] --skip-captured: record not in state\.json: visit https:\/\/www\.example\.com\/visit\/$/m, 'named, slug and url');
    // a roster discovered after an http → https upgrade replays against the stored http entry
    const upgraded = spawnSync(process.execPath, [SCRIPT, '--url', 'http://www.example.com/', '--out', join(root, 'out'), '--skip-captured', join(root, 'state.json'), '--pages', 'https://www.example.com/visit/'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(upgraded.status, 0, upgraded.stderr);
    assert.doesNotMatch(upgraded.stderr, /off the site/);
    assert.match(upgraded.stderr, /0 new pages/, 'the https roster url is the captured visit record: same page across the scheme');
    // a page an earlier run could not capture (the crawl log's runs[]) is not selected again with --skip-failed
    writeFileSync(join(root, 'out', '_crawl-log.json'), JSON.stringify({ runs: [{ crawl: { failures: [{ url: 'https://www.example.com/broken' }] } }], crawl: { failures: [] } }));
    const failedOnce = spawnSync(process.execPath, [...base, '--pages', '/broken', '--skip-failed'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(failedOnce.status, 0, failedOnce.stderr);
    assert.match(failedOnce.stderr, /0 new pages .*1 url\(s\) earlier runs failed/);
    // a redirect source an earlier run recorded (the crawl log's crawl.redirects) is handled: not crawled again
    writeFileSync(join(root, 'out', '_crawl-log.json'), JSON.stringify({ runs: [{ crawl: { redirects: [{ url: 'https://www.example.com/old-about', kind: 'http', status: 301, chain: [], target: 'https://www.example.com/about' }] } }], crawl: { redirects: [] } }));
    const redirectedOnce = spawnSync(process.execPath, [...base, '--pages', '/old-about'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(redirectedOnce.status, 0, redirectedOnce.stderr);
    assert.match(redirectedOnce.stderr, /0 new pages .*1 redirect source\(s\) earlier runs recorded/);
    // a crawl log that cannot be read is no answer: exit 2 before any browser, even without --skip-failed
    writeFileSync(join(root, 'out', '_crawl-log.json'), '{ not json');
    const broken = spawnSync(process.execPath, [...base, '--pages', '/old-about'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(broken.status, 2, broken.stderr);
    assert.match(broken.stderr, /\[crawl\] fatal: cannot read .*_crawl-log\.json as JSON/);
    writeFileSync(join(root, 'out', '_crawl-log.json'), JSON.stringify({ runs: [{ crawl: { failures: [{ url: 'https://www.example.com/broken' }] } }], crawl: { failures: [] } }));
    // --reserve-slugs: named in the precheck line (a caller's delivered pages keep their slugs)
    writeFileSync(join(root, 'slugs.txt'), 'search-results\nindex\n');
    const res = spawnSync(process.execPath, [...base, '--pages', '/about', '--reserve-slugs', join(root, 'slugs.txt')], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(res.status, 0, res.stderr);
    assert.match(res.stderr, /1 slug\(s\) reserved from .*slugs\.txt/);
    // a query page is its own source page: no refusal, it goes on to the browser (only the precheck lines are read)
    const plainQuery = spawnSync(process.execPath, [...base, '--pages', '/about/?id=2', '--select-only'], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.doesNotMatch(plainQuery.stderr, /query string|0 new pages/);
    assert.match(plainQuery.stderr, /^\[crawl\] --skip-captured: /m);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
check('--pages-file: one url per line, taken whole — a roster url holding a comma replays exactly (composition with extend-roster select); exclusive with --pages; missing, empty or flag-shaped exits as a usage error', () => {
  const dir = mkdtempSync(join(tmpdir(), 'crawl-pages-file-'));
  try {
    const roster = join(dir, 'urls.txt'); const cand = join(dir, 'cand.txt');
    writeFileSync(join(dir, 'state.json'), JSON.stringify({ site: { originUrl: 'https://example.test' }, pages: [] }));
    writeFileSync(join(dir, 'cov.json'), JSON.stringify({ pages: [] }));
    writeFileSync(cand, 'https://example.test/search?tags=a,b\n');
    const sel = spawnSync(process.execPath, [ROSTER, 'select', '--candidates', cand, '--out', roster, '--state', join(dir, 'state.json'), '--coverage', join(dir, 'cov.json'), '--content', join(dir, 'none')], { encoding: 'utf8' });
    assert.equal(sel.status, 0, sel.stderr);
    const a = parseArgs(['node', 'crawl.mjs', '--url', 'https://example.test/', '--pages-file', roster]);
    assert.deepEqual(a.pages, ['https://example.test/search?tags=a,b'], 'one page, as selected');
    assert.deepEqual(parseArgs(['node', 'crawl.mjs', '--url', 'https://example.test/', '--pages', 'https://example.test/search?tags=a,b']).pages.length, 2, '--pages splits on commas (unchanged)');
    assert.throws(() => parseArgs(['node', 'crawl.mjs', '--pages-file', roster, '--pages', '/x']), /exclusive/);
    assert.throws(() => parseArgs(['node', 'crawl.mjs', '--pages', '/x', '--pages-file', roster]), /exclusive/);
    writeFileSync(join(dir, 'empty.txt'), '\n');
    assert.throws(() => parseArgs(['node', 'crawl.mjs', '--pages-file', join(dir, 'empty.txt')]), /lists no url/);
    assert.throws(() => parseArgs(['node', 'crawl.mjs', '--pages-file', join(dir, 'missing.txt')]), /cannot read/);
    assert.throws(() => parseArgs(['node', 'crawl.mjs', '--pages-file', '--max']), /needs a file of urls/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
check('captureKey is the SOURCE page: a folder\'s index.html is the folder, `www.` and http/https folded, the query string kept (distinct `?` pages stay distinct)', () => {
  assert.equal(crawl.captureKey('http://ex.test/visit/'), crawl.captureKey('https://www.ex.test/visit/'));
  assert.equal(crawl.captureKey('https://ex.test/visit/index.html'), crawl.captureKey('https://ex.test/visit/'));
  assert.equal(crawl.captureKey('https://www.ex.test/'), crawl.captureKey('https://ex.test/index.html'));
  assert.notEqual(crawl.captureKey('https://ex.test/p?id=2'), crawl.captureKey('https://ex.test/p?id=1'));
});
const QSITE = ['https://ex.test/p?id=2', 'https://ex.test/q?id=42', 'https://ex.test/visit/index.html', 'https://ex.test/visit/', 'https://ex.test/about'];
check('selectPages under --skip-captured: source identity — `/p?id=2` is new beside a captured `/p?id=1`, query urls kept as they are, `/visit/index.html` and `/visit/` one slot', () => {
  const exclude = new Set([crawl.captureKey('https://ex.test/'), crawl.captureKey('https://ex.test/p?id=1')]);
  const base = { entry: 'https://ex.test/', origin: 'https://ex.test', linked: [], discovered: QSITE, linkFirst: false, strict: true, exclude };
  assert.deepEqual(selectPages({ ...base, max: 4 }).urls, ['https://ex.test/p?id=2', 'https://ex.test/q?id=42', 'https://ex.test/visit/index.html', 'https://ex.test/about']);
  assert.deepEqual(selectPages({ ...base, max: crawl.maxPages('0') }).urls.length, 4, '--max 0: the whole ordered candidate list');
  assert.deepEqual(selectPages({ ...base, strict: false, exclude: new Set(), max: Infinity }).urls.length, 6, 'a plain crawl: dedupeKey as on main');
});
await checkAsync('discover --skip-captured --pages: two urls of one source page are one listed page; a query value is its own page', async () => {
  const stub = { evaluate: async () => [] };
  const args = parseArgs(['node', 'crawl.mjs', '--url', 'https://ex.test/', '--skip-captured', 's.json', '--pages', '/visit/,/visit/index.html,/p?id=2']);
  args.captured = crawl.capturedFromState({ site: { originUrl: 'https://ex.test' }, pages: [{ slug: 'p', url: '/p?id=1' }] });
  let v; await stderrOf(async () => { v = await discover(args, stub); });
  assert.deepEqual(v, ['https://ex.test/visit/', 'https://ex.test/p?id=2']);
});
check('assignSlugs with --reserve-slugs: a new `/search/results` never takes `search-results` from a page built outside the capture', () => {
  const slugs = crawl.assignSlugs(['https://ex.test/search/results'], new Set(['search-results']));
  assert.notEqual(slugs[0], 'search-results'); assert.match(slugs[0], /^search-results-[0-9a-f]{4}$/);
});
check('selectPages strict with an EMPTY captured set (a valid `pages: []`) still keeps assets and other hosts out', () => {
  const discovered = ['https://ex.test/report.pdf', 'https://ex.test/logo.png', 'https://ex.test/visit'];
  assert.deepEqual(selectPages({ entry: 'https://ex.test/', origin: 'https://ex.test', linked: [], discovered, max: 2, linkFirst: false, strict: true }).urls, ['https://ex.test/', 'https://ex.test/visit']);
});
check('crawl log history: appendRun keeps the latest fields at the top and every run in runs[]; a log from before runs[] becomes runs[0]; firstRunOrder and failedUrls read it', () => {
  const legacy = { _provenance: { writtenAt: 't0' }, discovery: { capSource: '--cap', count: 1 }, crawl: { failures: [{ url: 'https://ex.test/a' }] }, captureGaps: { roots: [] } };
  const one = crawl.appendRun(legacy, { discovery: { selection: 'pages', count: 1 }, crawl: { failures: [{ url: 'https://ex.test/b' }] } }, 't1');
  assert.equal(one.discovery.selection, 'pages', 'latest at the top level');
  assert.deepEqual(one.runs.map((r) => r.at), ['t0', 't1']);
  assert.equal(one.runs[0].discovery.capSource, '--cap', 'the first run survives the second crawl');
  assert.deepEqual(one.captureGaps, { roots: [] }, 'other top-level fields kept');
  const two = crawl.appendRun(one, { discovery: { selection: 'discovered' }, crawl: { failures: [] } }, 't2');
  assert.equal(two.runs.length, 3);
  assert.deepEqual(crawl.firstRunOrder(two), { order: 'link-first', evidence: 'capSource --cap' });
  assert.deepEqual(crawl.failedUrls(two).sort(), ['https://ex.test/a', 'https://ex.test/b']);
  assert.deepEqual(crawl.firstRunOrder({ runs: [{ discovery: { selection: 'link-first' } }] }).order, 'link-first');
  assert.deepEqual(crawl.firstRunOrder({ discovery: { capSource: 'default', cap: 100 } }), { order: 'discovered', evidence: 'capSource default' }, 'a numeric cap is no evidence');
  assert.deepEqual(crawl.firstRunOrder({}), { order: 'discovered', evidence: 'no first run recorded' });
  assert.deepEqual(crawl.appendRun({}, { discovery: { x: 1 }, crawl: {} }, 't').runs.length, 1, 'a first log starts runs[] with its own run');
});
check('captureKey / precheckPages: a `www.` prefix is one site and one page — a roster that followed the apex → www redirect replays against the apex entry', () => {
  assert.equal(crawl.captureKey('https://www.ex.test/visit/'), crawl.captureKey('https://ex.test/visit'));
  assert.equal(crawl.captureKey('http://ex.test/visit'), crawl.captureKey('https://ex.test/visit'), 'http → https is one page too');
  assert.deepEqual(crawl.precheckPages({ url: 'http://ex.test/', pages: ['https://ex.test/visit/'], captured: crawl.capturedFromState({ pages: [] }) }).offOrigin, [], 'an upgraded roster stays on the site');
  assert.deepEqual(crawl.precheckPages({ url: 'http://ex.test/', pages: ['ftp://ex.test/visit/', 'https://other.test/x'], captured: crawl.capturedFromState({ pages: [] }) }).offOrigin.length, 2, 'another scheme or host is not');
  const captured = crawl.capturedFromState({ pages: [{ slug: 'index', url: 'https://ex.test/' }] });
  const r = crawl.precheckPages({ url: 'https://ex.test/', pages: ['https://www.ex.test/visit/', 'https://www.ex.test/'], captured });
  assert.deepEqual(r.offOrigin, []);
  assert.deepEqual(r.fresh, ['https://www.ex.test/visit/']);
});
check('addCapturedRecords: a record whose slug the state holds is not reported as missing — a redirect\'s final url is reserved as an alias of that row', () => {
  const c = crawl.capturedFromState({ site: { originUrl: 'https://ex.test' }, pages: [{ slug: 'index', url: '/' }] });
  assert.equal(crawl.addCapturedRecords(c, [{ slug: 'index', url: 'https://ex.test/', finalUrl: 'https://ex.test/en/' }]), 0);
  assert.equal(c.recovered, undefined, 'nothing to add to state.json');
  assert.ok(c.keys.has(crawl.captureKey('https://ex.test/en/')), 'the final url is still captured');
});
check('addCapturedRecords: records on disk add their urls and slugs, count only the new ones', () => {
  const c = crawl.capturedFromState(STATE);
  assert.equal(crawl.addCapturedRecords(c, [{ slug: 'visit', url: 'https://ex.test/visit/' }, { slug: 'about', url: 'https://ex.test/about' }, { slug: 'broken' }]), 1);
  assert.ok(c.keys.has(crawl.captureKey('https://ex.test/visit')));
  assert.ok(c.slugs.has('broken') && c.slugs.has('visit'));
});
check('selectPages: a plain capped crawl (no --link-first, nothing excluded) keeps the discovered list as main does — a listed asset still takes its slot', () => {
  const discovered = ['https://ex.test/annual-report.pdf', 'https://ex.test/about', 'https://ex.test/pricing'];
  assert.deepEqual(selectPages({ entry: 'https://ex.test/', origin: 'https://ex.test', linked: [], discovered, max: 3, linkFirst: false }).urls,
    ['https://ex.test/', 'https://ex.test/annual-report.pdf', 'https://ex.test/about']);
});
check('selectPages: in strict mode (--skip-captured) or with --link-first, assets and other hosts never take a slot — filtered before the cap', () => {
  const discovered = ['https://ex.test/report.pdf', 'https://ex.test.evil.test/x', 'https://ex.test/visit', 'https://ex.test/shop'];
  const exclude = new Set([crawl.captureKey('https://ex.test/')]);
  for (const linkFirst of [false, true]) {
    assert.deepEqual(selectPages({ entry: 'https://ex.test/', origin: 'https://ex.test', linked: [], discovered, max: 1, linkFirst, strict: true, exclude }).urls, ['https://ex.test/visit'], String(linkFirst));
  }
  assert.deepEqual(selectPages({ entry: 'https://ex.test/', origin: 'https://ex.test', linked: [], discovered, max: 2, linkFirst: true, exclude }).urls, ['https://ex.test/visit', 'https://ex.test/shop'], '--link-first alone');
});
check('pageTimeoutMs: seconds → ms; 0 is no deadline; missing, empty, negative or unparsable → the 60 s default; fractions kept to the ms', () => {
  assert.equal(PAGE_TIMEOUT_MS_DEFAULT, 60000);
  for (const [v, want] of [[undefined, 60000], [null, 60000], ['', 60000], ['0', 0], ['90', 90000], ['2.5', 2500], ['abc', 60000], ['-1', 60000], ['Infinity', 60000]]) assert.equal(pageTimeoutMs(v), want, String(v));
});

// ---- the bot walls ----------------------------------------------------------------------------------------------
const URL_ = 'https://www.example.com/';
const respLike = (status, headers = {}, url = URL_) => ({ status: () => status, headers: () => headers, url: () => url });
check('challengeMarker / isChallengeResponse: cf-mitated on any status; a 403/429/503 with a Cloudflare, Akamai, F5 (BigIP and BIG-IP), Imperva or CloudFront / AWS WAF signature; any x-amzn-waf-action header; Akamai\'s 400 escalation; a bare 403, a CloudFront 404, a 200 and null are not challenges', () => {
  assert.equal(challengeMarker(respLike(200, { 'cf-mitigated': 'challenge' })), 'cf-mitigated: challenge');
  assert.equal(challengeMarker(respLike(403, { 'cf-ray': 'abc', server: 'cloudflare' })), 'HTTP 403 + Cloudflare edge signature (cf-ray/server)');
  assert.equal(challengeMarker(respLike(429, { server: 'AkamaiGHost' })), 'HTTP 429 + Akamai edge signature');
  assert.equal(challengeMarker(respLike(503, { 'x-akamai-transformed': '9 - 0 pmb=mRUM,1' })), 'HTTP 503 + Akamai edge signature');
  assert.equal(challengeMarker(respLike(403, { server: 'BigIP' })), 'HTTP 403 + F5/Imperva edge signature');
  assert.equal(challengeMarker(respLike(403, { server: 'BIG-IP' })), 'HTTP 403 + F5/Imperva edge signature');
  assert.equal(challengeMarker(respLike(403, { 'x-iinfo': '1-2' })), 'HTTP 403 + F5/Imperva edge signature');
  assert.equal(challengeMarker(respLike(403, { server: 'CloudFront', 'x-cache': 'Error from cloudfront' })), 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)');
  assert.equal(challengeMarker(respLike(403, { 'x-cache': 'Error from cloudfront', via: '1.1 abc.cloudfront.net (CloudFront)' })), 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)');
  assert.equal(challengeMarker(respLike(202, { 'x-amzn-waf-action': 'challenge' })), 'HTTP 202 + CloudFront/AWS WAF edge signature (x-amzn-waf-action: challenge)');
  assert.equal(challengeMarker(respLike(405, { 'x-amzn-waf-action': 'captcha' })), 'HTTP 405 + CloudFront/AWS WAF edge signature (x-amzn-waf-action: captcha)');
  assert.equal(challengeMarker(respLike(400, { server: 'AkamaiGHost' })), 'HTTP 400 + Akamai edge signature (bot-management escalation)');
  for (const r of [respLike(403, {}), respLike(403, { server: 'nginx' }), respLike(404, { server: 'CloudFront', 'x-cache': 'Error from cloudfront' }), respLike(503, { server: 'CloudFront' }), respLike(200, { server: 'CloudFront', 'x-cache': 'Hit from cloudfront' }), respLike(400, { server: 'nginx' }), null]) {
    assert.equal(challengeMarker(r), null, r ? `${r.status()} ${JSON.stringify(r.headers())}` : 'null');
  }
  assert.equal(isChallengeResponse(respLike(403, { server: 'CloudFront' })), true);
  assert.equal(isChallengeResponse(respLike(403, {})), false);
  assert.equal(isChallengeResponse(null), false);
});
check('isFingerprintBlock: a network-level reject (ERR_HTTP2_PROTOCOL_ERROR, ERR_QUIC_PROTOCOL_ERROR, ERR_CONNECTION_RESET, any net::ERR) — a timeout or an app error is not', () => {
  for (const m of ['page.goto: net::ERR_HTTP2_PROTOCOL_ERROR at https://www.example.com/', 'net::ERR_QUIC_PROTOCOL_ERROR', 'ERR_CONNECTION_RESET', 'page.goto: net::ERR_FAILED']) assert.equal(isFingerprintBlock(new Error(m)), true, m);
  for (const m of ['page.goto: Timeout 30000ms exceeded.', 'HTTP 403', '']) assert.equal(isFingerprintBlock(new Error(m)), false, m);
  assert.equal(isFingerprintBlock('ERR_CONNECTION_RESET'), true, 'a bare string');
});
check('inlineWallMarker (the fallback rule): a wall title or h1 on a page under 2 KB of visible text, or on a self-reloading page of any size; a full page under such a title, a plain title, garbage → null', () => {
  assert.equal(WALL_TEXT_MAX_BYTES, 2048);
  for (const t of ['One moment, please...', 'Just a moment…', 'Verifying your request', 'Verifying your browser', 'Human Verification', 'Checking your browser before accessing', 'Pardon Our Interruption', 'Access Denied', 'Request blocked', 'Attention Required! | Cloudflare', 'Please verify you are human', "Verify you're human"]) assert.ok(WALL_TITLE.test(t), t);
  for (const t of ['Home', 'Our moments together', 'Verifiable credentials explained', 'Contact us', 'Age verification', 'Verify your email', 'Email verification', 'Verification required', 'Two-factor verification']) assert.ok(!WALL_TITLE.test(t), `${t} is no wall title`);
  assert.equal(inlineWallMarker({ title: 'One moment, please...', h1: '', bytes: 300, selfReload: false }), 'interstitial page — "One moment, please..."');
  assert.equal(inlineWallMarker({ title: 'One moment, please...', h1: '', bytes: 300, selfReload: true }), 'interstitial page — "One moment, please..." (self-reloading)');
  assert.equal(inlineWallMarker({ title: 'One moment, please...', h1: '', bytes: 9000, selfReload: true }), 'interstitial page — "One moment, please..." (self-reloading)', 'a self-reloading page of any size');
  assert.equal(inlineWallMarker({ title: 'One moment, please...', h1: '', bytes: 9000, selfReload: false }), null, 'a full page under such a title is the page');
  assert.equal(inlineWallMarker({ title: 'Site', h1: 'Access Denied', bytes: 120, selfReload: false }), 'interstitial page — "Access Denied"', 'the h1 counts too');
  assert.equal(inlineWallMarker({ title: `Verifying your request ${'x'.repeat(100)}`, h1: '', bytes: 120, selfReload: false }), `interstitial page — "${`Verifying your request ${'x'.repeat(100)}`.slice(0, 80)}"`, 'cut at 80 chars');
  assert.equal(inlineWallMarker({ title: 'Welcome', h1: 'Welcome', bytes: 120, selfReload: true }), null, 'a plain title on a self-reloading page');
  for (const p of [null, undefined, {}, 'One moment', { title: 'One moment, please...', bytes: 'x', selfReload: false }]) assert.equal(inlineWallMarker(p), null, JSON.stringify(p));
  assert.equal(typeof wallProbeInPage, 'function', 'the in-page probe is exported for the browser tests');
});

// ---- probeEntry and capturePage on stub pages -------------------------------------------------------------------
// what live-session's denialProbeInPage returns on an ordinary page / on the recorded "One moment, please…" interstitial;
// the stub derives the crawler's own wallProbeInPage shape from the same probe
const CLEAN_PROBE = { title: 'Home', text: 'Welcome to the store. '.repeat(400), bytes: 8800, headings: ['Welcome', 'New arrivals'], frames: [] };
const WALL_PROBE = { title: 'One moment, please...', text: 'Please wait while your request is being verified...', bytes: 96, headings: [], frames: [] };
const HTML = { 'content-type': 'text/html; charset=utf-8' };
const record = (url) => ({ finalUrl: url, title: 'Home', headings: [{ tag: 'h1', text: 'Welcome' }], body: ['Hello'], links: [], media: { imgs: [] }, _signals: { mainTextLen: 500, realImageCount: 0 }, _contentHash: 'h', dynamicDom: {} });
/**
 * A stub playwright page + context: `responses` = the statuses/headers successive gotos answer (the last repeats; `url`
 * = the response's url, `from` = the 3xx hops [{ url, status }] before it), `gotoError` = the goto throws it, `hang` =
 * the goto never settles, `probes` = what successive wall reads return (the last repeats), `reload` = what a reload
 * answers, `finalUrl` = where the page is after the settle, `clientReason` = the main frame starts a navigation of its own
 * (CDP Page.frameRequestedNavigation) during the goto. evaluate dispatches on the function's name.
 */
const stubPage = ({ responses = [{ status: 200, headers: HTML }], gotoError = null, hang = false, probes = [CLEAN_PROBE], reload = null, finalUrl = URL_, clientReason = null } = {}) => {
  const calls = { goto: [], reload: 0, evaluate: [], waits: [], closed: 0, screenshots: 0, reads: 0 };
  const hop = (list) => (list.length ? { url: () => list[list.length - 1].url, response: async () => ({ status: () => list[list.length - 1].status }), redirectedFrom: () => hop(list.slice(0, -1)) } : null);
  const resp = (r) => ({ status: () => r.status, headers: () => r.headers || {}, url: () => r.url || URL_, request: () => ({ redirectedFrom: () => hop(r.from || []) }) });
  const cdp = { handler: null, send: async (m) => (m === 'Page.getFrameTree' ? { frameTree: { frame: { id: 'main' } } } : {}), on: (_ev, fn) => { cdp.handler = fn; } };
  const page = {
    calls,
    url: () => finalUrl, // the shared navigation and the challenge window read the page's URL
    context: () => ({ newCDPSession: async () => { if (!clientReason) throw new Error('no CDP in this stub'); return cdp; } }),
    goto: async (u) => {
      calls.goto.push(u); if (gotoError) throw gotoError; if (hang) return new Promise(() => {});
      if (clientReason && cdp.handler) { cdp.handler({ frameId: 'child', reason: 'scriptInitiated' }); cdp.handler({ frameId: 'main', reason: clientReason }); }
      return resp(responses[Math.min(calls.goto.length, responses.length) - 1]);
    },
    reload: async () => { calls.reload += 1; return resp(reload || responses[responses.length - 1]); },
    waitForTimeout: async (ms) => { calls.waits.push(ms); },
    evaluate: async (fn) => {
      const name = typeof fn === 'function' ? fn.name : '';
      calls.evaluate.push(name);
      // one wall read = the crawler's title probe, then (no title hit) live-session's denial probe — both see the same page
      if (name === 'wallProbeInPage' || name === 'denialProbeInPage') {
        if (name === 'wallProbeInPage') calls.reads += 1;
        const p = probes[Math.min(Math.max(calls.reads, 1), probes.length) - 1];
        if (p instanceof Error) throw p;
        return name === 'wallProbeInPage' ? { title: p.title, h1: p.h2 ? '' : p.headings[0] || '', headings: p.headings.length, heading: p.headings[0] || '', bytes: p.bytes, selfReload: !!p.selfReload, password: !!p.password } : p;
      }
      if (name === 'capture') return record(URL_);
      if (name === 'documentUrlInPage') return page.documentUrl || page.url();
      return undefined;
    },
    content: async () => '<!doctype html><title>Home</title><h1>Welcome</h1>',
    screenshot: async () => { calls.screenshots += 1; },
    close: async () => { calls.closed += 1; },
    on: () => {},
    $: async () => null,
  };
  return { page, context: { newPage: async () => page } };
};
// A stub page for screenshotPage: `size` = what pageSizeInPage measures, `fail` = the screenshot calls that throw
// (by their index), `crash` = the first full-page call crashes the renderer (the crash handler fires, then it throws).
const shotPage = ({ size = { w: 1440, h: 2862 }, fail = [], crash = false } = {}) => {
  const calls = { shots: [], closed: 0 }; let onCrash = null;
  const page = {
    calls,
    on: (ev, fn) => { if (ev === 'crash') onCrash = fn; },
    viewportSize: () => ({ width: 1440, height: 900 }),
    evaluate: async (fn) => (fn.name === 'pageSizeInPage' ? size : undefined),
    screenshot: async (o) => {
      const i = calls.shots.push(o) - 1;
      if (crash && o.fullPage) { onCrash(); throw new Error('page.screenshot: Target crashed'); }
      if (fail.includes(i)) throw new Error('page.screenshot: Protocol error (Page.captureScreenshot): Unable to capture screenshot');
    },
    close: async () => { calls.closed += 1; },
  };
  return page;
};
await checkAsync('screenshotPage (#602): measured first — an ordinary page in full; a tall one capped by a fullPage clip; a layout overflow gets the viewport only (no full-page call) and says why; a failed full-page shot retries the viewport on the same page', async () => {
  const plain = shotPage();
  assert.deepEqual(await screenshotPage(plain, '/x.png'), { mode: 'fullPage', pageSize: { w: 1440, h: 2862 }, layoutOverflow: false, reason: null });
  assert.deepEqual(plain.calls.shots.map((o) => [o.fullPage, o.clip]), [[true, undefined]]);
  const tall = shotPage({ size: { w: 1440, h: 90000 } });
  const t = await screenshotPage(tall, '/x.png');
  assert.equal(t.mode, 'capped');
  assert.deepEqual(tall.calls.shots[0].clip, { x: 0, y: 0, width: 1440, height: 30000 });
  const broken = shotPage({ size: { w: 33554432, h: 33554432 } });
  const b = await screenshotPage(broken, '/x.png');
  assert.deepEqual([b.mode, b.layoutOverflow], ['viewport', true]);
  assert.match(b.reason, /^layout overflow: the page lays out at 33554432x33554432px/);
  assert.deepEqual(broken.calls.shots.map((o) => o.fullPage), [false], 'never a full-page screenshot of an overflowed layout');
  const raster = shotPage({ fail: [0] });
  const r = await screenshotPage(raster, '/x.png');
  assert.equal(r.mode, 'viewport');
  assert.match(r.reason, /^the full-page screenshot failed \(page\.screenshot: Protocol error/);
  assert.deepEqual(raster.calls.shots.map((o) => o.fullPage), [true, false]);
  const none = shotPage({ fail: [0, 1] });
  assert.equal((await screenshotPage(none, '/x.png')).mode, 'failed');
});
await checkAsync('screenshotPage (#602): a renderer crash during the full-page shot → the viewport from a fresh page (reopen), closed afterwards, never the dead page; without reopen, or when reopening fails → failed with the reason', async () => {
  const dead = shotPage({ crash: true });
  const fresh = shotPage();
  const r = await screenshotPage(dead, '/x.png', { reopen: async () => fresh });
  assert.equal(r.mode, 'viewport');
  assert.match(r.reason, /crashed the renderer: the viewport came from a fresh page/);
  assert.deepEqual([dead.calls.shots.length, fresh.calls.shots.map((o) => o.fullPage), fresh.calls.closed], [1, [false], 1]);
  const alone = await screenshotPage(shotPage({ crash: true }), '/x.png');
  assert.deepEqual([alone.mode, /^the renderer crashed/.test(alone.reason)], ['failed', true]);
  const noReopen = await screenshotPage(shotPage({ crash: true }), '/x.png', { reopen: async () => { throw new Error('goto failed'); } });
  assert.deepEqual([noReopen.mode, /reopening the page failed \(goto failed\)/.test(noReopen.reason)], ['failed', true]);
});
const CF_403 = { status: 403, headers: { 'cf-ray': 'abc-FRA', server: 'cloudflare' } };
const CLOUDFRONT_403 = { status: 403, headers: { server: 'CloudFront', 'x-cache': 'Error from cloudfront' } };

await checkAsync('probeEntry: the page → null after one settled read (no reload); a 403 with an edge signature → challenge naming it (the page is never read); a 404 → null (an app-level status, not a wall); a network reject → fingerprint with the error\'s first line; any other goto error is thrown', async () => {
  const ok = stubPage();
  assert.equal(await probeEntry(ok.page, URL_), null);
  assert.deepEqual([ok.page.calls.goto, ok.page.calls.reload, ok.page.calls.evaluate, ok.page.calls.waits], [[URL_], 0, ['wallProbeInPage', 'denialProbeInPage'], [1200]], 'one settled read: the title rule, then the shared reader');
  const cf = stubPage({ responses: [CF_403] });
  assert.deepEqual(await probeEntry(cf.page, URL_), { kind: 'challenge', marker: 'HTTP 403 + Cloudflare edge signature (cf-ray/server)' });
  assert.deepEqual([cf.page.calls.reload, cf.page.calls.evaluate], [0, []], 'no solve window and no page read on the first probe');
  assert.deepEqual(await probeEntry(stubPage({ responses: [CLOUDFRONT_403] }).page, URL_), { kind: 'challenge', marker: 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)' });
  const notFound = stubPage({ responses: [{ status: 404, headers: HTML }], probes: [WALL_PROBE] });
  assert.equal(await probeEntry(notFound.page, URL_), null);
  assert.deepEqual(notFound.page.calls.evaluate, [], 'a >= 400 is not read as a wall');
  const reject = stubPage({ gotoError: new Error('page.goto: net::ERR_HTTP2_PROTOCOL_ERROR at https://www.example.com/\n    at probe') });
  assert.deepEqual(await probeEntry(reject.page, URL_), { kind: 'fingerprint', marker: 'page.goto: net::ERR_HTTP2_PROTOCOL_ERROR at https://www.example.com/' });
  await assert.rejects(probeEntry(stubPage({ gotoError: new Error('page.goto: Timeout 30000ms exceeded.') }).page, URL_), { message: 'page.goto: Timeout 30000ms exceeded.' });
});
await checkAsync('probeEntry: a 200 whose page is the "One moment, please…" interstitial → interstitial naming it (the crawler\'s own title rule, whatever live-session copy is beside it); with `solve` the wall gets up to three settled reloads — cleared after one → null, still there after three → interstitial, a reload answered by an edge challenge keeps it; a challenge under `solve` runs the wait+reload window first', async () => {
  const wall = stubPage({ probes: [WALL_PROBE] });
  assert.deepEqual(await probeEntry(wall.page, URL_), { kind: 'interstitial', marker: 'interstitial page — "One moment, please..."' });
  assert.deepEqual([wall.page.calls.reload, wall.page.calls.waits], [0, [1200]], 'the first probe never reloads');
  const cleared = stubPage({ probes: [WALL_PROBE, CLEAN_PROBE] });
  assert.equal(await probeEntry(cleared.page, URL_, { solve: true }), null);
  assert.deepEqual([cleared.page.calls.reload, cleared.page.calls.waits], [1, [1200, 4000, 1200]], 'one reload, settled like the entry, then clean');
  const stuck = stubPage({ probes: [WALL_PROBE] });
  assert.deepEqual(await probeEntry(stuck.page, URL_, { solve: true }), { kind: 'interstitial', marker: 'interstitial page — "One moment, please..."' });
  assert.equal(stuck.page.calls.reload, 3, 'the three-reload window');
  const edged = stubPage({ probes: [WALL_PROBE, CLEAN_PROBE], reload: CF_403 });
  assert.deepEqual(await probeEntry(edged.page, URL_, { solve: true }), { kind: 'interstitial', marker: 'interstitial page — "One moment, please..."' });
  assert.deepEqual([edged.page.calls.reload, edged.page.calls.evaluate.length], [1, 2], 'an edge-challenged reload is not a clearance and the page is not re-read: one reading of the entry by each rule, this script\'s and the shared one');
  const challenged = stubPage({ responses: [CF_403] });
  assert.deepEqual(await probeEntry(challenged.page, URL_, { solve: true }), { kind: 'challenge', marker: 'HTTP 403 + Cloudflare edge signature (cf-ray/server)' });
  assert.deepEqual([challenged.page.calls.reload, challenged.page.calls.waits], [3, [4000, 4000, 4000]], 'clearChallenge\'s window, then the verdict');
  const solved = stubPage({ responses: [CF_403], reload: { status: 200, headers: HTML } });
  assert.equal(await probeEntry(solved.page, URL_, { solve: true }), null, 'a challenge that clears on reload is the page');
  assert.equal(solved.page.calls.reload, 1);
});
const argsFor = (out, extra = {}) => ({ out, wait: 'fast', consent: false, dynamics: false, pageTimeoutMs: 60000, ...extra });
await checkAsync('capturePage: a clean page → the record with the rendered DOM, the screenshot path and the provenance; the tab is closed', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const { page, context } = stubPage();
    const rec = await capturePage(context, URL_, 'index', argsFor(out));
    assert.equal(rec.title, 'Home');
    assert.equal(rec._renderedHtml, '<!doctype html><title>Home</title><h1>Welcome</h1>');
    assert.equal(rec.screenshot, 'assets/screenshots/index.png');
    assert.deepEqual([rec._provenance.renderedBy, rec._provenance.httpStatus, rec._provenance.waitMs], ['playwright', 200, 1200]);
    assert.ok(!('dynamicDom' in rec), 'the opt-in dynamics section is dropped');
    assert.deepEqual([page.calls.goto, page.calls.reload, page.calls.closed, page.calls.screenshots], [[URL_], 0, 1, 1]);
    assert.deepEqual(page.calls.evaluate.filter((n) => n === 'wallProbeInPage' || n === 'denialProbeInPage'), ['wallProbeInPage', 'denialProbeInPage'], 'the wall is read once, after the settle: the title rule, then the shared reader');
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a 2xx "One moment, please…" interstitial on an inner page → BotChallenge naming the wall and the status, nothing captured, no screenshot, the tab closed', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const { page, context } = stubPage({ probes: [WALL_PROBE] });
    await assert.rejects(capturePage(context, URL_, 'about', argsFor(out)), (e) => {
      assert.equal(e.errorClass, 'BotChallenge');
      assert.equal(e.message, 'bot-management interstitial served as HTTP 200: interstitial page — "One moment, please..."');
      return true;
    });
    assert.deepEqual([page.calls.screenshots, page.calls.closed], [0, 1]);
    assert.ok(!page.calls.evaluate.includes('capture'), 'the content is never captured');
  } finally { rmSync(out, { recursive: true, force: true }); }
});
// An edge block page served as HTTP 200 (recorded on a retail site behind Akamai: both pages of a bounded crawl were
// this page and the run said "2/2 captured, 0 failed"): a "Site Unavailable" title, no heading element, one short
// apology and the edge's reference number. The control is a small product page that says "unavailable" and
// "reference #" in its own text: a keyword alone is no wall.
const blockText = "We're sorry! The site is currently unavailable. Please try again later. Reference #18.0a1b2c3d.1700000000.4e5f6a7b";
const BLOCK_200_PROBE = { title: 'Site Unavailable', text: blockText, bytes: new TextEncoder().encode(blockText).length, headings: [], frames: [] };
const productText = 'Trail Runner 7 $139.99 Color: Slate Size: 9 9.5 10 10.5 (unavailable) 11 Width: D - Medium Add to cart Size 10.5 unavailable in this color. Model reference #TR7-001. Free shipping on orders over $49.';
const SMALL_PRODUCT_PROBE = { title: 'Trail Runner 7 | Example Store', text: productText, bytes: new TextEncoder().encode(productText).length, headings: ['Trail Runner 7', 'Reviews'], frames: [] };
await checkAsync('a 200 edge block page ("Site Unavailable", no heading, a reference number) is a wall: probeEntry → interstitial, capturePage → BotChallenge, nothing captured; a small product page saying "unavailable" and "reference #" is the page', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    assert.ok(BLOCK_200_PROBE.bytes < WALL_TEXT_MAX_BYTES && SMALL_PRODUCT_PROBE.bytes < WALL_TEXT_MAX_BYTES, 'both fixtures are small pages');
    // the control: the page, at the entry and inside the crawl
    assert.equal(await probeEntry(stubPage({ probes: [SMALL_PRODUCT_PROBE] }).page, URL_), null, 'a product page is no wall at the entry');
    assert.equal((await capturePage(stubPage({ probes: [SMALL_PRODUCT_PROBE] }).context, URL_, 'pdp', argsFor(out))).title, 'Home', 'a product page is captured');
    // the block page: a wall at the entry (the escalation trigger) and never a record
    const entry = await probeEntry(stubPage({ probes: [BLOCK_200_PROBE] }).page, URL_);
    assert.equal(entry && entry.kind, 'interstitial', `the entry probe must name the block page as a wall, got ${JSON.stringify(entry)}`);
    const { page, context } = stubPage({ probes: [BLOCK_200_PROBE] });
    await assert.rejects(capturePage(context, URL_, 'blocked', argsFor(out)), (e) => {
      assert.equal(e.errorClass, 'BotChallenge');
      assert.match(e.message, /^bot-management interstitial served as HTTP 200: /);
      return true;
    }, 'the block page must not be captured as content');
    assert.deepEqual([page.calls.screenshots, page.calls.closed], [0, 1]);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a 403 challenge on an inner page gets the solve window (3 × wait 4 s + reload), then BotChallenge naming the signature — Cloudflare and CloudFront alike; a challenge that clears on reload is captured; a bare 403 stays HTTPError', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const cf = stubPage({ responses: [CF_403] });
    await assert.rejects(capturePage(cf.context, URL_, 'p', argsFor(out)), { errorClass: 'BotChallenge', message: 'bot-management challenge not cleared: HTTP 403 + Cloudflare edge signature (cf-ray/server)' });
    assert.deepEqual([cf.page.calls.reload, cf.page.calls.waits, cf.page.calls.closed], [3, [4000, 4000, 4000], 1]);
    const cloudfront = stubPage({ responses: [CLOUDFRONT_403] });
    await assert.rejects(capturePage(cloudfront.context, URL_, 'p', argsFor(out)), { errorClass: 'BotChallenge', message: 'bot-management challenge not cleared: HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)' });
    const solved = stubPage({ responses: [CF_403], reload: { status: 200, headers: HTML } });
    const rec = await capturePage(solved.context, URL_, 'p', argsFor(out));
    assert.deepEqual([rec.title, solved.page.calls.reload], ['Home', 1]);
    const bare = stubPage({ responses: [{ status: 403, headers: HTML }] });
    await assert.rejects(capturePage(bare.context, URL_, 'p', argsFor(out)), { errorClass: 'HTTPError', message: 'HTTP 403' });
    assert.equal(bare.page.calls.reload, 0, 'no solve window on an app-level 403');
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a challenge its headers name (cf-mitigated, a WAF action) on the 5xx retry gets the solve window and one signal per capture, then BotChallenge; Cloudflare\'s own 503 page there stays a transient HTTPError; a flipped-slash variant behind a challenge does not exist: the 404 stands, no reload, no signal, NoLivePages', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const P = 'https://www.example.com/p';
    const named = (status, header = { 'cf-mitigated': 'challenge' }) => ({ status, headers: { ...HTML, ...header } });
    const plain = (status) => ({ status, headers: HTML });
    const CF_503 = { status: 503, headers: { ...HTML, 'cf-ray': 'abc-FRA', server: 'cloudflare' } };
    let failure;
    const at = async (responses, reload = null) => {
      const signals = []; const p = stubPage({ responses, reload, finalUrl: P });
      const hooks = { runLiveNavigation: (_p, _u, go) => go(), recordLiveNavigationSuccess: async () => {}, persistLiveStorageState: async () => {}, dropLiveStorageState: async () => {}, recordLiveBotSignal: async (u) => { signals.push(u); }, liveResponseSignalRecorded: () => false };
      failure = null;
      const got = await capturePage(p.context, P, 'p', argsFor(out), hooks).then((rec) => rec.title, (e) => { failure = crawl.failureRow(P, 'p', e); return `${e.errorClass} ${e.status ?? ''}`.trim(); });
      return [got, p.page.calls.reload, signals.length];
    };
    for (const wall of [named(403), named(200), named(405, { 'x-amzn-waf-action': 'captcha' })]) assert.deepEqual(await at([plain(500), wall]), ['BotChallenge', 3, 1], `500, then a challenged ${wall.status}`);
    assert.deepEqual(await at([plain(500), named(403)], plain(200)), ['Home', 1, 1], '500, then a challenge that clears');
    assert.deepEqual(await at([CF_403, named(403)], plain(500)), ['HTTPError 500', 2, 1], 'a challenge that clears into a 500, then another: one signal');
    assert.deepEqual(await at([plain(500), CF_503]), ['HTTPError 503', 0, 0], 'the edge\'s own error page');
    assert.equal(crawl.noLivePages([P], { failures: [failure], redirects: [] }), null, 'transient');
    for (const variant of [CF_403, named(403), named(200)]) {
      assert.deepEqual(await at([plain(404), variant]), ['HTTPError 404', 0, 0], `404, its variant a challenged ${variant.status}`);
      assert.equal(crawl.noLivePages([P], { failures: [failure], redirects: [] }).pages[0].class, 'http-404');
    }
    assert.deepEqual(await at([plain(404), plain(200)]), ['Home', 0, 0], 'the variant exists');
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a navigation that never settles is a TimeoutError under the per-page deadline ("page deadline <s> s exceeded (--page-timeout)") and the tab is closed; 0 disables the deadline', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const hung = stubPage({ hang: true });
    const t0 = Date.now();
    await assert.rejects(capturePage(hung.context, URL_, 'slow', argsFor(out, { pageTimeoutMs: 60 })), { errorClass: 'TimeoutError', message: 'page deadline 0.06 s exceeded (--page-timeout)' });
    assert.ok(Date.now() - t0 < 2000, 'bounded by the deadline');
    assert.equal(hung.page.calls.closed, 1, 'the deadline closes the tab');
    const quick = stubPage();
    assert.equal((await capturePage(quick.context, URL_, 'quick', argsFor(out, { pageTimeoutMs: 0 }))).title, 'Home');
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a wall read the probe cannot make is ONE "wall check skipped" stderr line and the capture proceeds — never a silent pass, never a false wall', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const broken = stubPage({ probes: [new Error('Execution context was destroyed, most likely because of a navigation\n    at probe')] });
    let rec;
    const lines = await stderrOf(async () => { rec = await capturePage(broken.context, URL_, 'p', argsFor(out)); });
    assert.equal(rec.title, 'Home');
    assert.deepEqual(lines, ['[crawl] wall check skipped on p: Execution context was destroyed, most likely because of a navigation']);
  } finally { rmSync(out, { recursive: true, force: true }); }
});

// ---- the outcome of a requested url (#873): page, redirect, redirect-external, redirect-broken, auth-wall, soft-404 ----
const O = 'https://www.example.com';
check('the crawl takes the same-page rule from lib/same-page.mjs: a redirect to another path, host or query value is no page; a query the server added is; tracking parameters and the fragment leave a queued target', () => {
  assert.ok(!/export function samePage|TRACKING_PARAM/.test(readFileSync(join(HERE, '..', 'crawl.mjs'), 'utf8')), 'one home for the rule (lib/same-page.mjs)');
  assert.equal(crawl.landing({ url: `${O}/p?a=1`, finalUrl: `${O}/p?a=1&lang=en`, chain: [] }), null, 'a query the server added: the page');
  assert.equal(crawl.landing({ url: `${O}/about`, finalUrl: 'https://www.example.com/about/#team', chain: [] }), null, 'www., slash, fragment: the page');
  assert.equal(crawl.landing({ url: `${O}/old-about`, finalUrl: `${O}/about`, chain: [{ url: `${O}/about`, status: 301 }] }).redirect.kind, 'http');
  assert.equal(crawl.landing({ url: `${O}/p?a=1`, finalUrl: `${O}/p?a=2`, chain: [], client: 'js' }).redirect.kind, 'js', 'another query value: another page');
  assert.equal(crawl.withoutTracking(`${O}/?utm_source=promo&lang=en#top`), `${O}/?lang=en`);
});
check('AUTH_PATH, NOT_FOUND_HEADING and retryable5xx: a login path segment, a not-found heading, the 5xx statuses retried once', () => {
  for (const p of ['/login', '/account/sign-in', '/signin.html', '/auth/callback', '/log-in/']) assert.match(p, crawl.AUTH_PATH, p);
  for (const p of ['/author/jane', '/blog/login-tips', '/logins-and-more', '/']) assert.doesNotMatch(p, crawl.AUTH_PATH, p);
  for (const h of ['Page not found', '404', 'Error 404', 'This page doesn’t exist', 'Sorry, this page does not exist']) assert.match(h, crawl.NOT_FOUND_HEADING, h);
  for (const h of ['Access denied', 'Something went wrong', 'Our story']) assert.doesNotMatch(h, crawl.NOT_FOUND_HEADING, h);
  assert.deepEqual([500, 502, 504, 503, 501, 404].map((st) => crawl.retryable5xx(st, {})), [true, true, true, true, false, false]);
  assert.equal(crawl.retryable5xx(503, { 'Retry-After': '30' }), false, 'a 503 with Retry-After is the shared throttle\'s');
});
check('landing: a page → null; an HTTP, meta or script redirect → a redirects row (first hop status, chain, target, external), a login path or password field → AuthWall except on the entry, a not-found heading or the origin\'s fingerprint → SoftNotFound, RedirectBroken behind a redirect', () => {
  const chain = [{ url: `${O}/old-about`, status: 301 }, { url: `${O}/about`, status: 200 }];
  assert.equal(crawl.landing({ url: `${O}/about`, finalUrl: `${O}/about/?lang=en` }), null);
  assert.deepEqual(crawl.landing({ url: `${O}/old-about`, finalUrl: `${O}/about`, chain, client: null }), { redirect: { url: `${O}/old-about`, kind: 'http', status: 301, chain, target: `${O}/about` } });
  assert.deepEqual(crawl.landing({ url: `${O}/meta`, finalUrl: `${O}/about`, client: 'meta' }).redirect, { url: `${O}/meta`, kind: 'meta', status: null, chain: [], target: `${O}/about` });
  assert.equal(crawl.landing({ url: `${O}/js`, finalUrl: `${O}/about` }).redirect.kind, 'js', 'no CDP: a client redirect reads as js');
  assert.equal(crawl.landing({ url: `${O}/ext`, finalUrl: 'https://shop.example.org/', chain: [{ url: `${O}/ext`, status: 302 }, { url: 'https://shop.example.org/', status: 200 }] }).redirect.external, true);
  const slash = [{ url: `${O}/docs`, status: 301 }, { url: `${O}/docs/`, status: 200 }];
  assert.equal(crawl.landing({ url: `${O}/docs`, finalUrl: `${O}/docs/`, chain: slash }), null, 'a slash redirect is the same page');
  assert.deepEqual(crawl.landing({ url: `${O}/members`, finalUrl: `${O}/login?next=/members` }), { errorClass: 'AuthWall', message: `login wall at ${O}/login?next=/members`, finalUrl: `${O}/login?next=/members` });
  assert.equal(crawl.landing({ url: `${O}/account`, finalUrl: `${O}/account`, probe: { password: true } }).errorClass, 'AuthWall');
  assert.equal(crawl.landing({ url: `${O}/`, finalUrl: `${O}/login`, entry: true }), null, 'the entry page\'s login screen is captured as the one page (failure-modes.md § Login wall)');
  assert.equal(crawl.landing({ url: `${O}/soft`, finalUrl: `${O}/soft`, notFoundHeading: 'Page not found' }).errorClass, 'SoftNotFound');
  const fingerprint = { title: 'Oops', h1: 'Page not found' };
  assert.equal(crawl.landing({ url: `${O}/soft-big`, finalUrl: `${O}/soft-big`, probe: { title: 'Oops', h1: 'Page not found' }, fingerprint }).errorClass, 'SoftNotFound');
  assert.equal(crawl.landing({ url: `${O}/a`, finalUrl: `${O}/a`, probe: { title: 'Oops', h1: 'Other' }, fingerprint }), null, 'title and h1 both match, or no soft 404');
  assert.equal(crawl.landing({ url: `${O}/a`, finalUrl: `${O}/a`, probe: { title: 'Shop', h1: '' }, fingerprint: { title: 'Shop', h1: '' } }), null, 'a fingerprint without an h1 matches nothing');
  assert.equal(crawl.landing({ url: `${O}/`, finalUrl: `${O}/`, entry: true, probe: { title: 'Oops', h1: 'Page not found' }, fingerprint }), null, 'the entry page is never matched with the fingerprint');
  const gone = crawl.landing({ url: `${O}/old`, finalUrl: `${O}/missing`, chain: [{ url: `${O}/old`, status: 301 }, { url: `${O}/missing`, status: 200 }], notFoundHeading: '404' });
  assert.deepEqual([gone.errorClass, gone.finalUrl, gone.chain.length], ['RedirectBroken', `${O}/missing`, 2]);
});
check('queueRedirectTarget: a new same-origin target is queued (tracking and fragment dropped) under a slug no page holds; a target already queued (query order, www., trailing slash, a server query) or captured, an external row, and the move of a page that was itself a redirect target, queue nothing', () => {
  const urls = [`${O}/`, `${O}/old-about`, `${O}/p?a=1&b=2`, `${O}/docs/`];
  const row = (target, extra = {}) => ({ url: `${O}/x`, kind: 'http', status: 301, chain: [], target, ...extra });
  assert.equal(crawl.queueRedirectTarget(row(`${O}/about?utm_source=x#team`), urls), `${O}/about`);
  for (const t of [`${O}/p?b=2&a=1`, 'https://example.com/docs', `${O}/?lang=en`, 'http://www.example.com/old-about/']) assert.equal(crawl.queueRedirectTarget(row(t), urls), null, t);
  const captured = { keys: new Set([crawl.captureKey(`${O}/about`)]), slugs: new Set(['about']) };
  assert.equal(crawl.queueRedirectTarget(row('https://example.com/about/'), urls, captured), null, 'captured by an earlier pass');
  assert.equal(crawl.queueRedirectTarget(row('https://shop.example.org/', { external: true }), urls), null, 'an external row');
  // a source queued as a redirect target that moves again (an app writing a new path on every load): never queued again
  assert.equal(crawl.queueRedirectTarget(row(`${O}/x/s-2`), urls, null, { fromRedirect: true }), null, 'a redirect target that moves again');
  assert.equal(crawl.queueRedirectTarget(row(`${O}/x/s-2`), urls), `${O}/x/s-2`);
  const next = crawl.queueRedirectTarget(row(`${O}/about-us`), [...urls, `${O}/about/us`]);
  const slugs = crawl.assignSlugs([...urls, `${O}/about/us`, next], new Set(['about']));
  assert.equal(new Set(slugs).size, slugs.length, `no slug collides: ${slugs}`);
  assert.match(slugs[slugs.length - 1], /^about-us-[0-9a-f]{4}$/, 'the new target takes the hashed slug');
});
check('redirectSources and capturedFromState: a redirect source an earlier run recorded (the log\'s crawl.redirects, state.json site.redirects) is handled, not crawled again', () => {
  const log = { crawl: { redirects: [{ url: `${O}/promo` }] }, runs: [{ crawl: { redirects: [{ url: `${O}/old-about` }], failures: [{ url: `${O}/gone` }] } }] };
  assert.deepEqual(crawl.redirectSources(log).sort(), [`${O}/old-about`, `${O}/promo`]);
  assert.deepEqual(crawl.failedUrls(log), [`${O}/gone`]);
  const got = crawl.capturedFromState({ site: { originUrl: O, redirects: [{ url: '/old-about', target: `${O}/about` }] }, pages: [{ slug: 'about', url: '/about' }] });
  assert.equal(got.keys.has(crawl.captureKey(`${O}/old-about`)), true);
  assert.deepEqual([...got.slugs], ['about'], 'a redirect holds no slug');
});
await checkAsync('capturePage: redirects write no record. An HTTP 301 chain, a meta refresh (CDP reason), a script, another origin → { _redirect } with no capture and no screenshot', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const http = stubPage({ responses: [{ status: 200, headers: HTML, url: `${O}/about`, from: [{ url: `${O}/old-about`, status: 301 }] }], finalUrl: `${O}/about` });
    assert.deepEqual(await capturePage(http.context, `${O}/old-about`, 'old-about', argsFor(out)), { _redirect: { url: `${O}/old-about`, kind: 'http', status: 301, chain: [{ url: `${O}/old-about`, status: 301 }, { url: `${O}/about`, status: 200 }], target: `${O}/about` } });
    assert.deepEqual([http.page.calls.screenshots, http.page.calls.evaluate.includes('capture'), http.page.calls.closed], [0, false, 1]);
    const meta = stubPage({ finalUrl: `${O}/about`, clientReason: 'metaTagRefresh' });
    assert.deepEqual((await capturePage(meta.context, `${O}/meta`, 'meta', argsFor(out)))._redirect, { url: `${O}/meta`, kind: 'meta', status: null, chain: [], target: `${O}/about` });
    const js = stubPage({ finalUrl: `${O}/about`, clientReason: 'scriptInitiated' });
    assert.equal((await capturePage(js.context, `${O}/js`, 'js', argsFor(out)))._redirect.kind, 'js');
    const ext = stubPage({ responses: [{ status: 200, headers: HTML, url: 'https://shop.example.org/', from: [{ url: `${O}/ext`, status: 302 }] }], finalUrl: 'https://shop.example.org/' });
    assert.deepEqual((await capturePage(ext.context, `${O}/ext`, 'ext', argsFor(out)))._redirect.external, true);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a redirect to a 404 → RedirectBroken with the chain, a login redirect or a password field → AuthWall with the final url, a soft 404 by the origin\'s fingerprint or a small not-found page → SoftNotFound, never BotChallenge, a vendor marker stays BotChallenge', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const broken = stubPage({ responses: [{ status: 404, headers: HTML, url: `${O}/missing`, from: [{ url: `${O}/old`, status: 301 }] }], finalUrl: `${O}/missing` });
    await assert.rejects(capturePage(broken.context, `${O}/old`, 'old', argsFor(out)), (e) => {
      assert.deepEqual([e.errorClass, e.message, e.finalUrl, e.chain.map((h) => h.status)], ['RedirectBroken', `redirect target ${O}/missing answers HTTP 404`, `${O}/missing`, [301, 404]]);
      return true;
    });
    const login = stubPage({ responses: [{ status: 200, headers: HTML, url: `${O}/login?next=/members`, from: [{ url: `${O}/members`, status: 302 }] }], finalUrl: `${O}/login?next=/members` });
    await assert.rejects(capturePage(login.context, `${O}/members`, 'members', argsFor(out)), { errorClass: 'AuthWall', finalUrl: `${O}/login?next=/members` });
    const form = stubPage({ probes: [{ ...CLEAN_PROBE, password: true }], finalUrl: `${O}/account` });
    await assert.rejects(capturePage(form.context, `${O}/account`, 'account', argsFor(out)), { errorClass: 'AuthWall', message: `login wall at ${O}/account (a password field)` });
    const entry = stubPage({ probes: [{ ...CLEAN_PROBE, password: true }] });
    assert.equal((await capturePage(entry.context, URL_, 'index', argsFor(out, { url: URL_ }))).title, 'Home', 'the entry page is captured (failure-modes.md § Login wall)');
    const big = stubPage({ probes: [{ ...CLEAN_PROBE, title: 'Oops', headings: ['Page not found', 'Popular products'] }] });
    await assert.rejects(capturePage(big.context, URL_, 'soft-big', argsFor(out, { notFound: { title: 'Oops', h1: 'Page not found' } })), { errorClass: 'SoftNotFound', message: 'soft 404 (HTTP 200): the origin\'s not-found page ("Oops" / "Page not found")' });
    const small = stubPage({ probes: [{ title: 'Page not found', text: 'Page not found. We could not find that page.', bytes: 44, headings: ['Page not found'], frames: [] }] });
    await assert.rejects(capturePage(small.context, URL_, 'soft', argsFor(out)), { errorClass: 'SoftNotFound', message: 'soft 404 (HTTP 200): a small page under the heading "Page not found"' });
    const vendor = stubPage({ probes: [{ title: 'Not found', text: 'Request unsuccessful. Not found.', bytes: 32, headings: ['Not found'], frames: [] }] });
    await assert.rejects(capturePage(vendor.context, URL_, 'p', argsFor(out)), { errorClass: 'BotChallenge', message: 'bot-management interstitial served as HTTP 200: denial page — "Request unsuccessful"' });
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage (#1050): a 2xx vendor denial on an inner page is one bot signal, never a success, its cookie is dropped from the shared jar, never saved; a challenge that reloads into a 2xx denial is still one signal; a clean page is a success and saved', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  const hooks = () => {
    const calls = [];
    return { calls, runLiveNavigation: async (_p, _u, navigate) => navigate(), liveResponseSignalRecorded: () => false,
      recordLiveBotSignal: async () => { calls.push('signal'); },
      recordLiveNavigationSuccess: async () => { calls.push('success'); },
      persistLiveStorageState: async () => { calls.push('persist'); },
      dropLiveStorageState: async () => { calls.push('drop'); } };
  };
  const DENIAL = { title: '', text: 'Request unsuccessful. Incapsula incident ID: 123-456', bytes: 52, headings: [], frames: [] };
  try {
    const denied = hooks();
    await assert.rejects(capturePage(stubPage({ probes: [DENIAL] }).context, `${O}/a`, 'a', argsFor(out), denied), { errorClass: 'BotChallenge', walled: true });
    assert.deepEqual(denied.calls, ['signal', 'drop']);
    const mixed = hooks();
    await assert.rejects(capturePage(stubPage({ responses: [CF_403], reload: { status: 200, headers: HTML }, probes: [DENIAL] }).context, `${O}/a`, 'a', argsFor(out), mixed), { errorClass: 'BotChallenge', walled: true });
    assert.deepEqual(mixed.calls, ['signal', 'drop'], 'the challenge window counted this capture\'s signal');
    const clean = hooks();
    const captured = stubPage();
    let readBeforeSave = null;
    clean.recordLiveNavigationSuccess = async () => { clean.calls.push('success'); readBeforeSave = captured.page.calls.evaluate.includes('capture'); };
    await capturePage(captured.context, URL_, 'index', argsFor(out), clean);
    assert.deepEqual(clean.calls, ['success', 'persist']);
    assert.equal(readBeforeSave, true, 'nothing is awaited between the judgement and the capture: a redirect during the save is not captured unjudged');
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage (#1050): the page deadline does not run while the page waits for a shared navigation slot; it runs again once the navigation starts; a page is cut off at five times the deadline, slot waits included; a cut-off during a challenge\'s solve window is BotChallenge (it stops the retry pass), not TimeoutError', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  const slot = (ms) => ({ runLiveNavigation: async (_p, _u, navigate) => { await new Promise((r) => { setTimeout(r, ms); }); return navigate(); }, liveResponseSignalRecorded: () => false,
    recordLiveBotSignal: async () => {}, recordLiveNavigationSuccess: async () => {}, persistLiveStorageState: async () => {}, dropLiveStorageState: async () => {} });
  try {
    assert.equal((await capturePage(stubPage().context, URL_, 'queued', argsFor(out, { pageTimeoutMs: 100 }), slot(300))).title, 'Home', 'a slot wait three times the deadline is no timeout');
    const t0 = Date.now();
    await assert.rejects(capturePage(stubPage({ hang: true }).context, URL_, 'hung', argsFor(out, { pageTimeoutMs: 100 }), slot(300)), { errorClass: 'TimeoutError', message: 'page deadline 0.1 s exceeded (--page-timeout)' });
    assert.ok(Date.now() - t0 >= 380 && Date.now() - t0 < 2000, 'the slot wait, then the whole deadline for the navigation');
    const t1 = Date.now();
    await assert.rejects(capturePage(stubPage().context, URL_, 'stuck', argsFor(out, { pageTimeoutMs: 40 }), slot(1500)), { errorClass: 'TimeoutError', message: 'page cut off after 0.2 s, waits for a navigation slot included (5 × --page-timeout)' });
    assert.ok(Date.now() - t1 < 1000, 'a slot that never frees is cut off at five times the deadline');
    // an edge challenge whose reload waits out a long Retry-After hold: the cut-off is that challenge, not a timeout
    let starts = 0;
    const held = { ...slot(0), runLiveNavigation: async (_p, _u, navigate) => { starts += 1; return starts === 1 ? navigate() : new Promise(() => {}); } };
    await assert.rejects(capturePage(stubPage({ responses: [CF_403] }).context, URL_, 'held', argsFor(out, { pageTimeoutMs: 40 }), held), { errorClass: 'BotChallenge', message: 'bot-management challenge not cleared: HTTP 403 + Cloudflare edge signature (cf-ray/server) (page cut off after 0.2 s, waits for a navigation slot included (5 × --page-timeout))' });
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage (#1050): a small page that only the generic error-heading rule matches ("Sorry, this item is unavailable") is a failure row and nothing more: no bot signal, no jar drop, no retry, no success, no save, and no end of a running retry pass; the inline wall rule and a vendor denial do all three', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  const run = async (probe) => {
    const calls = [];
    const bindings = { runLiveNavigation: async (_p, _u, navigate) => navigate(), liveResponseSignalRecorded: () => false, recordLiveBotSignal: async () => { calls.push('signal'); },
      recordLiveNavigationSuccess: async () => { calls.push('success'); }, persistLiveStorageState: async () => { calls.push('persist'); }, dropLiveStorageState: async () => { calls.push('drop'); } };
    const err = await capturePage(stubPage({ probes: [probe] }).context, URL_, 'p', argsFor(out), bindings).then(() => null, (e) => e);
    return { calls, err };
  };
  const SORRY = { title: 'Shop', text: 'Sorry, this item is unavailable', bytes: 31, headings: ['Sorry, this item is unavailable'], frames: [] };
  try {
    const sorry = await run(SORRY);
    assert.deepEqual([sorry.err.errorClass, Boolean(sorry.err.walled), sorry.calls], ['BotChallenge', false, []]);
    assert.match(sorry.err.message, /31 B of text under one error heading "Sorry, this item is unavailable"/);
    const titled = await run({ title: 'Site Unavailable', text: 'Reference number: 18.2f3a4b5c.1700000000', bytes: 40, headings: [], frames: [] });
    assert.deepEqual([titled.err.errorClass, Boolean(titled.err.walled), titled.calls], ['BotChallenge', false, []], 'the error-title form of the generic rule too');
    for (const probe of [WALL_PROBE, { title: '', text: 'Request unsuccessful. Incapsula incident ID: 123-456', bytes: 52, headings: [], frames: [] }]) {
      const wall = await run(probe);
      assert.deepEqual([wall.err.errorClass, wall.err.walled, wall.calls], ['BotChallenge', true, ['signal', 'drop']]);
    }
    const pass = await retryWalled(['a', 'b'], async (item) => { if (item === 'a') throw sorry.err; }, { wait: async () => {} });
    assert.deepEqual([pass.failed.map((f) => f.item), pass.denied, pass.recovered], [['a'], null, ['b']], 'no evidence of a denial: that page\'s own failure');
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('retryWalled + capturePage (#1050): a retried page that answers a plain 429, or a 403 or 503 with Retry-After, is denied and stops the pass, the rest never requested, also behind a redirect; its row keeps the status and the Retry-After, never a dead page (NoLivePages); a 403, a 404 or a 503 without Retry-After is that page\'s own failure', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  const bindings = { runLiveNavigation: async (_p, _u, navigate) => navigate(), liveResponseSignalRecorded: () => false, recordLiveBotSignal: async () => {},
    recordLiveNavigationSuccess: async () => {}, persistLiveStorageState: async () => {}, dropLiveStorageState: async () => {} };
  const retry = async (first) => {
    const asked = [];
    const r = await retryWalled([`${O}/a`, `${O}/b`, `${O}/c`], (url) => {
      asked.push(url);
      const stub = url === `${O}/a` ? stubPage({ responses: [first], finalUrl: first.url || url }) : stubPage({ responses: [{ status: 200, headers: HTML, url }], finalUrl: url });
      return capturePage(stub.context, url, 'p', argsFor(out), bindings);
    }, { wait: async () => {} });
    return { ...r, asked };
  };
  const held = { ...HTML, 'retry-after': '120' };
  try {
    for (const first of [{ status: 429, headers: HTML }, { status: 403, headers: held }, { status: 503, headers: held }, { status: 429, headers: HTML, url: `${O}/moved`, from: [{ url: `${O}/a`, status: 302 }] }]) {
      const r = await retry(first);
      assert.deepEqual([r.asked, r.denied?.item, r.skipped, r.recovered, r.failed], [[`${O}/a`], `${O}/a`, [`${O}/b`, `${O}/c`], [], []], `HTTP ${first.status} stops the pass`);
      const row = crawl.failureRow(`${O}/a`, 'a', r.denied.err);
      assert.deepEqual([row.errorClass, row.status, row.retryAfter], [first.from ? 'RedirectBroken' : 'HTTPError', first.status, first.headers['retry-after']]);
      assert.match(row.message, new RegExp(`HTTP ${first.status}$`));
      assert.equal(crawl.noLivePages([`${O}/a`], { failures: [row], redirects: [] }), null, 'a rate limit says nothing about the page');
    }
    for (const status of [403, 404, 503]) {
      const r = await retry({ status, headers: HTML });
      assert.deepEqual([r.asked.length, r.denied, r.failed.map((f) => [f.item, f.err.errorClass]), r.recovered], [3, null, [[`${O}/a`, 'HTTPError']], [`${O}/b`, `${O}/c`]], `HTTP ${status} alone does not stop the pass`);
    }
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('retryWalled (#1050): the walled pages are retried once, in order, only after the cool-down; a page that meets a wall again (2xx wall or edge challenge) stops the pass — it is denied, the rest are skipped, never requested; another error is that page\'s failure; paceMs is the measured time per page tried, also when every page recovers; an empty list waits for nothing', async () => {
  const events = [];
  const wallErr = Object.assign(new Error('wall'), { errorClass: 'BotChallenge', walled: true });
  const other = Object.assign(new Error('HTTP 500'), { errorClass: 'HTTPError' });
  let clock = 0;
  const run = (outcome, items) => retryWalled(items, async (item) => { events.push(item); clock += 2000; if (outcome[item]) throw outcome[item]; }, { wait: async (ms) => { events.push(ms); }, now: () => clock });
  const r = await run({ b: other, c: wallErr }, ['a', 'b', 'c', 'd']);
  assert.deepEqual(events, [WALL_COOLDOWN_MS, 'a', 'b', 'c']);
  assert.deepEqual(r, { recovered: ['a'], failed: [{ item: 'b', err: other }], denied: { item: 'c', err: wallErr }, skipped: ['d'], paceMs: 2000 });
  const edge = Object.assign(new Error('bot-management challenge not cleared'), { errorClass: 'BotChallenge' });
  const e = await run({ a: edge }, ['a', 'b']);
  assert.deepEqual([e.denied, e.skipped], [{ item: 'a', err: edge }, ['b']], 'a 2xx denial that turned into a header challenge stops the pass too');
  assert.deepEqual(await run({}, ['a', 'b']), { recovered: ['a', 'b'], failed: [], denied: null, skipped: [], paceMs: 2000 });
  events.length = 0;
  assert.deepEqual(await run({}, []), { recovered: [], failed: [], denied: null, skipped: [], paceMs: null });
  assert.deepEqual(events, [], 'nothing to retry: no cool-down, no capture');
  assert.equal(WALL_COOLDOWN_MS, 180000);
});
await checkAsync('capturePage: an address the page rewrites with the history API (replaceState during the scroll) is the same document, so a page; a script redirect to an edge challenge (cf-mitigated) is BotChallenge, never RedirectBroken', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const spa = stubPage();
    let steps = 0;
    spa.page.url = () => (steps >= 3 ? `${O}/en/spa` : URL_); // the address bar moves, the loaded document does not
    spa.page.documentUrl = URL_;
    const eva = spa.page.evaluate;
    spa.page.evaluate = async (fn, arg) => { if (typeof fn === 'function' && fn.name === '' && typeof arg === 'number') steps += 1; return eva(fn, arg); };
    assert.equal((await capturePage(spa.context, URL_, 'spa', argsFor(out))).title, 'Home');
    const walled = stubPage({ clientReason: 'scriptInitiated', finalUrl: `${O}/challenge` });
    let onResponse = null;
    walled.page.on = (ev, fn) => { if (ev === 'response') onResponse = fn; };
    walled.page.mainFrame = () => 'main';
    const goto = walled.page.goto;
    walled.page.goto = async (u) => { const res = await goto(u); onResponse({ url: () => `${O}/challenge`, status: () => 403, headers: () => ({ 'cf-mitigated': 'challenge', server: 'cloudflare' }), request: () => ({ isNavigationRequest: () => true }), frame: () => 'main' }); return res; };
    await assert.rejects(capturePage(walled.context, `${O}/to-challenge`, 'to-challenge', argsFor(out)), { errorClass: 'BotChallenge', message: 'bot-management challenge not cleared: cf-mitigated: challenge' });
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a challenge that a script loads at the same path with a query (/p → /p?check=1, 403 cf-mitigated), or a reload answers at the same url with HTTP 200, during the scroll is BotChallenge, never captured with HTTP 200', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    for (const [url, status] of [[`${URL_}?check=1`, 403], [URL_, 200]]) {
      const p = stubPage({ clientReason: 'scriptInitiated' });
      let onResponse = null; let steps = 0;
      p.page.on = (ev, fn) => { if (ev === 'response') onResponse = fn; };
      p.page.mainFrame = () => 'main';
      const doc = (u, status, headers) => ({ url: () => u, status: () => status, headers: () => headers, request: () => ({ isNavigationRequest: () => true }), frame: () => 'main' });
      const goto = p.page.goto;
      p.page.goto = async (u) => { const res = await goto(u); onResponse(doc(URL_, 200, HTML)); return res; };
      const eva = p.page.evaluate;
      p.page.evaluate = async (fn, arg) => {
        if (typeof fn === 'function' && fn.name === '' && typeof arg === 'number') { steps += 1; if (steps === 2) onResponse(doc(url, status, { 'cf-mitigated': 'challenge', server: 'cloudflare' })); }
        return eva(fn, arg);
      };
      await assert.rejects(capturePage(p.context, URL_, 'p', argsFor(out)), { errorClass: 'BotChallenge', message: 'bot-management challenge not cleared: cf-mitigated: challenge' });
      assert.equal(p.page.calls.evaluate.includes('capture'), false, 'the challenge body is never captured');
    }
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a small page whose one heading is a bare "404" or "This page does not exist" → SoftNotFound (the shared rule does not name them); a full page or one with several headings stays a page', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    for (const h of ['404', 'This page does not exist']) {
      const p = stubPage({ probes: [{ title: h, text: `${h}. Nothing here.`, bytes: 30, headings: [h], frames: [] }] });
      await assert.rejects(capturePage(p.context, URL_, 'soft', argsFor(out)), { errorClass: 'SoftNotFound', message: `soft 404 (HTTP 200): a small page under the heading "${h}"` });
    }
    const full = stubPage({ probes: [{ title: 'Our 404 recipes', text: 'x'.repeat(5000), bytes: 5000, headings: ['Our 404 recipes'], frames: [] }] });
    assert.equal((await capturePage(full.context, URL_, 'full', argsFor(out))).title, 'Home');
    const many = stubPage({ probes: [{ title: '404', text: '404 Popular', bytes: 12, headings: ['404', 'Popular'], frames: [] }] });
    assert.equal((await capturePage(many.context, URL_, 'many', argsFor(out))).title, 'Home');
    const h2 = stubPage({ probes: [{ title: 'Oops', text: '404 Nothing here.', bytes: 17, headings: ['404'], h2: true, frames: [] }] });
    await assert.rejects(capturePage(h2.context, URL_, 'h2-404', argsFor(out)), { errorClass: 'SoftNotFound', message: 'soft 404 (HTTP 200): a small page under the heading "404"' }, 'the one visible heading is an h2: no h1 at all');
    assert.deepEqual([crawl.smallNotFound({ heading: '404', headings: 1, bytes: 10 }), crawl.smallNotFound({ heading: '404', headings: 1, bytes: 3000 }), crawl.smallNotFound(null)], [true, false, false]);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: the outcome is the captured document\'s. A meta refresh that fires during the scroll → a redirect row, never the target\'s content under the source\'s slug; a script redirect to a 500 → RedirectBroken with that status, never BotChallenge', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    // the page reports the source until the third scroll step, then the refresh target
    const late = stubPage({ clientReason: 'metaTagRefresh' });
    let steps = 0;
    late.page.url = () => (steps >= 3 ? `${O}/about` : URL_);
    const eva = late.page.evaluate;
    late.page.evaluate = async (fn, arg) => { if (typeof fn === 'function' && fn.name === '' && typeof arg === 'number') steps += 1; return eva(fn, arg); };
    const r = await capturePage(late.context, URL_, 'late', argsFor(out));
    assert.deepEqual([r._redirect && r._redirect.kind, r._redirect && r._redirect.target, late.page.calls.evaluate.includes('capture'), late.page.calls.screenshots], ['meta', `${O}/about`, false, 0]);
    // the first document answered 200; the script's document answered 500
    const js = stubPage({ clientReason: 'scriptInitiated', finalUrl: `${O}/boom`, probes: [{ title: 'Internal Server Error', text: 'oops', bytes: 4, headings: ['Internal Server Error'], frames: [] }] });
    let onResponse = null;
    js.page.on = (ev, fn) => { if (ev === 'response') onResponse = fn; };
    js.page.mainFrame = () => 'main';
    const goto = js.page.goto;
    js.page.goto = async (u) => { const res = await goto(u); onResponse({ url: () => `${O}/boom`, status: () => 500, headers: () => HTML, request: () => ({ isNavigationRequest: () => true }), frame: () => 'main' }); return res; };
    await assert.rejects(capturePage(js.context, `${O}/js500`, 'js500', argsFor(out)), (e) => {
      assert.deepEqual([e.errorClass, e.message, e.finalUrl], ['RedirectBroken', `redirect target ${O}/boom answers HTTP 500`, `${O}/boom`]);
      return true;
    });
  } finally { rmSync(out, { recursive: true, force: true }); }
});
await checkAsync('capturePage: a 500 is retried once after 2 s, then HTTPError, a 500 then a 200 is captured, a 503 with Retry-After is not retried', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const down = stubPage({ responses: [{ status: 500, headers: HTML }] });
    let lines = await stderrOf(() => assert.rejects(capturePage(down.context, URL_, 'boom', argsFor(out)), { errorClass: 'HTTPError', message: 'HTTP 500' }));
    assert.deepEqual([down.page.calls.goto.length, down.page.calls.waits], [2, [2000]]);
    assert.deepEqual(lines, [`[crawl] HTTP 500 on ${URL_}, retrying once in 2 s`]);
    const blip = stubPage({ responses: [{ status: 502, headers: HTML }, { status: 200, headers: HTML }] });
    let rec;
    lines = await stderrOf(async () => { rec = await capturePage(blip.context, URL_, 'blip', argsFor(out)); });
    assert.deepEqual([rec.title, rec._provenance.httpStatus, blip.page.calls.goto.length], ['Home', 200, 2]);
    const busy = stubPage({ responses: [{ status: 503, headers: { ...HTML, 'retry-after': '30' } }] });
    // another host: the Retry-After paces that host in the shared throttle, not the stubs that follow
    await assert.rejects(capturePage(busy.context, 'https://busy.example.net/', 'busy', argsFor(out)), { errorClass: 'HTTPError', message: 'HTTP 503' });
    assert.equal(busy.page.calls.goto.length, 1);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
// ---- NoLivePages (#873): an explicit --pages list where no url is a live page ends the run with one terminal outcome ----
await checkAsync('capturePage + failureRow: a failure row carries the final status — a redirect to a 404, an HTTP 500 after its retry, a soft 404 on a 200', async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-'));
  try {
    const rowOf = async (stub, url, slug) => { try { await capturePage(stub.context, url, slug, argsFor(out)); } catch (e) { return crawl.failureRow(url, slug, e); } return null; };
    const broken = await rowOf(stubPage({ responses: [{ status: 404, headers: HTML, url: `${O}/missing`, from: [{ url: `${O}/old`, status: 301 }] }], finalUrl: `${O}/missing` }), `${O}/old`, 'old');
    assert.deepEqual([broken.errorClass, broken.status, broken.finalUrl, broken.chain.length], ['RedirectBroken', 404, `${O}/missing`, 2]);
    const down = await stderrOf(async () => { assert.deepEqual((({ errorClass, status }) => ({ errorClass, status }))(await rowOf(stubPage({ responses: [{ status: 500, headers: HTML }] }), URL_, 'boom')), { errorClass: 'HTTPError', status: 500 }); });
    assert.equal(down.length, 1);
    const soft = await rowOf(stubPage({ probes: [{ title: 'Page not found', text: 'Page not found.', bytes: 15, headings: ['Page not found'], frames: [] }] }), URL_, 'soft');
    assert.deepEqual([soft.errorClass, soft.status], ['SoftNotFound', 200]);
  } finally { rmSync(out, { recursive: true, force: true }); }
});
check('noLivePages: every listed url a redirect-broken, auth-wall, soft-404, http-<status> or external redirect → one row each { requested, chain, finalUrl, finalStatus, class } and a detail that starts "NoLivePages:"', () => {
  assert.equal(crawl.NO_LIVE_PAGES_EXIT, 3);
  const hops = (from, to, last) => [{ url: from, status: 301 }, { url: to, status: last }];
  const failures = [
    { url: `${O}/old-a`, slug: 'old-a', errorClass: 'RedirectBroken', status: 404, finalUrl: `${O}/gone-a`, chain: hops(`${O}/old-a`, `${O}/gone-a`, 404) },
    { url: `${O}/old-b/`, slug: 'old-b', errorClass: 'RedirectBroken', status: 404, finalUrl: `${O}/gone-b`, chain: hops(`${O}/old-b/`, `${O}/gone-b`, 404) },
  ];
  const got = crawl.noLivePages([`${O}/old-a`, `${O}/old-b`], { failures, redirects: [] });
  assert.deepEqual(got.pages, [
    { requested: `${O}/old-a`, chain: failures[0].chain, finalUrl: `${O}/gone-a`, finalStatus: 404, class: 'redirect-broken' },
    { requested: `${O}/old-b`, chain: failures[1].chain, finalUrl: `${O}/gone-b`, finalStatus: 404, class: 'redirect-broken' },
  ], 'a trailing slash on the queued url is the same listed page');
  assert.match(got.detail, /^NoLivePages: /);
  assert.match(got.detail, /old-a.*redirect-broken.*old-b.*redirect-broken/);
  const every = crawl.noLivePages([`${O}/members`, `${O}/soft`, `${O}/gone`, `${O}/ext`], {
    failures: [
      { url: `${O}/members`, errorClass: 'AuthWall', status: 200, finalUrl: `${O}/login` },
      { url: `${O}/soft`, errorClass: 'SoftNotFound', status: 200, finalUrl: `${O}/soft` },
      { url: `${O}/gone`, errorClass: 'HTTPError', status: 410 },
    ],
    redirects: [{ url: `${O}/ext`, kind: 'http', status: 302, chain: [{ url: `${O}/ext`, status: 302 }, { url: 'https://other.example.org/', status: 200 }], target: 'https://other.example.org/', external: true }],
  });
  assert.deepEqual(every.pages.map((p) => [p.class, p.finalStatus, p.finalUrl]), [['auth-wall', 200, `${O}/login`], ['soft-404', 200, `${O}/soft`], ['http-410', 410, `${O}/gone`], ['redirect-external', 200, 'https://other.example.org/']]);
  assert.deepEqual(every.pages[2].chain, [], 'no chain: an empty list, never undefined');
});
check('noLivePages: one live listed page (captured, a same-origin redirect, already captured by an earlier pass), a failure a retry can change (timeout, bot wall), or no list → null: the run continues', () => {
  const dead = { url: `${O}/old-a`, errorClass: 'RedirectBroken', status: 404, finalUrl: `${O}/gone-a`, chain: [] };
  assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/about`], { failures: [dead], redirects: [] }), null, '/about was captured: a partial run, its failures listed as today');
  assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/old-about`], { failures: [dead], redirects: [{ url: `${O}/old-about`, kind: 'http', status: 301, chain: [], target: `${O}/about` }] }), null, 'a same-origin redirect lands on a page');
  assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/slow`], { failures: [dead, { url: `${O}/slow`, errorClass: 'TimeoutError' }], redirects: [] }), null);
  assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/walled`], { failures: [dead, { url: `${O}/walled`, errorClass: 'BotChallenge' }], redirects: [] }), null);
  const captured = { keys: new Set([crawl.captureKey(`${O}/visit`)]) };
  assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/visit/`], { failures: [dead], redirects: [] }, captured), null, 'a listed page an earlier pass captured is live');
  assert.equal(crawl.noLivePages([], { failures: [dead], redirects: [] }), null, 'no --pages list: discovery, never NoLivePages');
});
check('noLivePages: a transient status is no proof the page is gone — a 5xx, 429 or 408, on the url or behind its redirect, keeps the run out of NoLivePages; 404, 410 and the other 4xx count', () => {
  const dead = { url: `${O}/old-a`, errorClass: 'RedirectBroken', status: 404, finalUrl: `${O}/gone-a`, chain: [] };
  for (const status of [500, 502, 503, 504, 429, 408]) {
    assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/busy`], { failures: [dead, { url: `${O}/busy`, errorClass: 'HTTPError', status }], redirects: [] }), null, `HTTP ${status}: maintenance or rate limiting, retried later`);
    assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/old-b`], { failures: [dead, { url: `${O}/old-b`, errorClass: 'RedirectBroken', status, finalUrl: `${O}/new-b`, chain: [] }], redirects: [] }), null, `a redirect target answering ${status}`);
  }
  for (const status of [400, 403, 404, 410, 451]) {
    assert.equal(crawl.noLivePages([`${O}/old-a`, `${O}/x`], { failures: [dead, { url: `${O}/x`, errorClass: 'HTTPError', status }], redirects: [] }).pages[1].class, `http-${status}`);
  }
});
await checkAsync('notFoundFingerprint: a 200 on /stardust-404-<hex> with an h1 is the fingerprint, a 404, a redirect or an h1-less page is none', async () => {
  const nf = (status, { landing = null, h1 = 'Page not found', title = 'Oops' } = {}) => {
    let at = null;
    return { goto: async (u) => { at = u; return { status: () => status, headers: () => HTML, url: () => u }; }, url: () => landing || at, waitForTimeout: async () => {}, evaluate: async (fn) => (fn.name === 'wallProbeInPage' ? { title, h1, bytes: 4000, selfReload: false, password: false } : undefined) };
  };
  const soft = await crawl.notFoundFingerprint(nf(200), O, { settleMs: 0 });
  assert.match(soft.url, /^https:\/\/www\.example\.com\/stardust-404-[0-9a-f]{8}$/);
  assert.deepEqual([soft.status, soft.fingerprint], [200, { title: 'Oops', h1: 'Page not found' }]);
  assert.deepEqual(Object.values(await crawl.notFoundFingerprint(nf(404), O)).slice(1), [404, null], 'the origin 404s properly');
  assert.equal((await crawl.notFoundFingerprint(nf(200, { landing: `${O}/` }), O, { settleMs: 0 })).redirectsTo, `${O}/`, 'an unknown path that redirects home is no fingerprint');
  assert.equal((await crawl.notFoundFingerprint(nf(200, { h1: '' }), O, { settleMs: 0 })).fingerprint, null);
  const shell = await crawl.notFoundFingerprint(nf(200), O, { settleMs: 0, entry: { title: 'Oops', h1: 'Page not found' } });
  assert.deepEqual([shell.sameAsEntry, shell.fingerprint], [true, null], 'the entry page served at every path is no 404 template');
  assert.equal((await crawl.notFoundFingerprint(nf(200, { title: 'Fixture Store', h1: 'Fixture Store' }), O, { settleMs: 0 })).fingerprint, null, 'a site-wide title and a logo h1 (every page has them) are no 404 template');
  assert.deepEqual((await crawl.notFoundFingerprint(nf(200, { title: 'Error 404', h1: 'Oops!' }), O, { settleMs: 0 })).fingerprint, { title: 'Error 404', h1: 'Oops!' }, 'a not-found title is enough');
});

check('isChallengeResponse: the crawler keeps its own edge rule and a bare 403 stays an application error', () => {
  const response = (status, headers = {}, url = 'https://www.example.com/') => ({ status: () => status, headers: () => headers, url: () => url });
  assert.equal(isChallengeResponse(response(403, { 'cf-ray': 'abc' })), true);
  assert.equal(isChallengeResponse(response(429, { server: 'AkamaiGHost' })), true);
  assert.equal(isChallengeResponse(response(403, {})), false);
});

await (async () => {
  try {
    const browser = {};
    const shared = crawlerLiveBindings({
      newLiveContext: async () => 'shared-context',
      runLiveNavigation: async (_page, _url, navigate) => `shared-${await navigate()}`,
      persistLiveStorageState: async () => true,
      recordLiveBotSignal: async (url) => `signal-${url}`,
      recordLiveNavigationSuccess: async (url) => `success-${url}`,
    });
    assert.equal(await shared.newLiveContext(browser, {}), 'shared-context');
    assert.equal(await shared.runLiveNavigation({}, 'https://www.example.com/', async () => 'navigation'), 'shared-navigation');
    assert.equal(await shared.persistLiveStorageState({}, 'https://www.example.com/'), true);
    assert.equal(await shared.recordLiveBotSignal('https://www.example.com/'), 'signal-https://www.example.com/');
    assert.equal(await shared.recordLiveNavigationSuccess('https://www.example.com/'), 'success-https://www.example.com/');
    console.log('✓ crawlerLiveBindings: helpers from the front door are the ones called');
  } catch (e) {
    failed += 1;
    console.log(`✗ crawlerLiveBindings: helpers from the front door are the ones called\n  ${e.message.split('\n').join('\n  ')}`);
  }
})();

await (async () => {
  try {
    const calls = [];
    const clean = { status: () => 200, headers: () => ({}), url: () => 'https://www.example.com/path/' };
    const blocked = { status: () => 403, headers: () => ({ 'cf-ray': 'abc' }), url: () => 'https://www.example.com/path/' };
    const page = {
      url: () => 'https://www.example.com/path/',
      waitForTimeout: async (ms) => { calls.push(['wait', ms]); },
      reload: async () => { calls.push(['reload']); return clean; },
    };
    const response = await clearChallenge(page, blocked, {
      recordBotSignal: async (url) => { calls.push(['signal', url]); },
      navigate: async (_page, url, operation) => { calls.push(['navigate', url]); return operation(); },
    });
    assert.equal(response, clean);
    assert.deepEqual(calls, [
      ['signal', 'https://www.example.com/path/'],
      ['wait', 4000],
      ['navigate', 'https://www.example.com/path/'],
      ['reload'],
    ]);
    calls.length = 0;
    let reloaded;
    const warnings = await stderrOf(async () => {
      reloaded = await clearChallenge(page, blocked, {
        recordBotSignal: async () => { throw new Error('signal unavailable'); },
        navigate: async (_page, url, operation) => { calls.push(['navigate', url]); return operation(); },
      });
    });
    assert.equal(reloaded, clean);
    assert.equal(warnings.length, 1);
    assert.match(warnings[0], /bookkeeping unavailable for www\.example\.com: signal unavailable/);
    assert.deepEqual(calls, [
      ['wait', 4000],
      ['navigate', 'https://www.example.com/path/'],
      ['reload'],
    ]);
    console.log('✓ clearChallenge: an alternate-path edge response records the signal and reloads under shared navigation');
  } catch (e) {
    failed += 1;
    console.log(`✗ clearChallenge: an alternate-path edge response records the signal and reloads under shared navigation\n  ${e.message.split('\n').join('\n  ')}`);
  }
})();

await (async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-capture-bindings-'));
  try {
    assert.equal(typeof crawl.capturePage, 'function', 'capturePage is exported for its binding-level test');
    const url = 'https://www.example.com/page';
    const response = { status: () => 200, headers: () => ({ 'content-type': 'text/html' }) };
    const record = {
      finalUrl: url,
      headings: ['Captured'],
      links: [],
      _contentHash: 'content',
      _signals: { mainTextLen: 8, realImageCount: 0 },
    };
    const page = {
      goto: async () => response,
      url: () => url,
      waitForTimeout: async () => {},
      evaluate: async (fn) => (fn.name === 'capture' ? record : undefined),
      content: async () => '<main>Captured</main>',
      screenshot: async () => {},
      close: async () => {},
    };
    const context = { newPage: async () => page };
    const captured = await crawl.capturePage(context, url, 'page', {
      consent: false, dynamics: false, wait: 'fast', out,
    }, {
      runLiveNavigation: async (_page, _url, navigate) => navigate(),
      recordLiveNavigationSuccess: async () => { throw new Error('success unavailable'); },
      persistLiveStorageState: async () => { throw new Error('state unavailable'); },
      recordLiveBotSignal: async () => false,
      liveResponseSignalRecorded: () => false,
    });
    assert.equal(captured.headings[0], 'Captured');
    console.log('✓ capturePage: rejecting shared success and storage hooks do not fail a completed capture');
  } catch (e) {
    failed += 1;
    console.log(`✗ capturePage: rejecting shared success and storage hooks do not fail a completed capture\n  ${e.message.split('\n').join('\n  ')}`);
  } finally {
    rmSync(out, { recursive: true, force: true });
  }
})();

await (async () => {
  const stateRoot = mkdtempSync(join(tmpdir(), 'crawl-response-signal-'));
  const saved = console.error;
  console.error = () => {};
  try {
    let clock = 1000;
    const options = { stateRoot, paceMs: 1000, maxParallel: 2, now: () => clock++ };
    const blocked = Object.freeze({
      status: () => 429, headers: () => ({ 'cf-mitigated': 'challenge' }), url: () => 'https://www.example.com/',
    });
    const clean = { status: () => 200, headers: () => ({}) };
    const page = { url: () => 'https://www.example.com/', waitForTimeout: async (ms) => { clock += ms; }, reload: async () => clean };
    const navigate = (p, url, operation) => session.runLiveNavigation(p, url, operation, options);
    const response = await navigate(page, page.url(), async () => blocked);
    assert.equal(await clearChallenge(page, response, {
      recordBotSignal: (url) => session.recordLiveBotSignal(url, options),
      navigate,
    }), clean);
    const state = await session.recordLiveNavigationSuccess(page.url(), options);
    assert.equal(state.paceMs, 2000, 'the transport and challenge layers share one signal mark');
    console.log('✓ clearChallenge: a marked immutable 429 takes exactly one shared backoff step');
  } catch (e) {
    failed += 1;
    console.log(`✗ clearChallenge: a marked immutable 429 takes exactly one shared backoff step\n  ${e.message}`);
  } finally {
    console.error = saved;
    rmSync(stateRoot, { recursive: true, force: true });
  }
})();

await (async () => {
  const out = mkdtempSync(join(tmpdir(), 'crawl-rejecting-navigation-'));
  try {
    const url = 'https://www.example.com/';
    const response = { status: () => 200, headers: () => ({ 'content-type': 'text/html' }) };
    let starts = 0; let closes = 0;
    const page = {
      goto: async () => { starts += 1; return response; },
      url: () => url, waitForTimeout: async () => {},
      evaluate: async (fn) => (fn.name === 'capture' ? {
        finalUrl: url, headings: ['Captured'], _signals: { mainTextLen: 8, realImageCount: 0 },
      } : undefined),
      content: async () => '<main>Captured</main>', screenshot: async () => {},
      close: async () => { closes += 1; },
    };
    for (const afterNavigation of [false, true]) {
      const record = await crawl.capturePage({ newPage: async () => page }, url, 'page', {
        consent: false, dynamics: false, wait: 'fast', out,
      }, {
        runLiveNavigation: async (_page, _url, operation) => {
          if (afterNavigation) await operation();
          throw new Error('navigation bookkeeping unavailable');
        },
        recordLiveNavigationSuccess: async () => { throw new Error('success unavailable'); },
        persistLiveStorageState: async () => { throw new Error('state unavailable'); },
        recordLiveBotSignal: async () => { throw new Error('signal unavailable'); },
        liveResponseSignalRecorded: () => false,
      });
      assert.equal(record.headings[0], 'Captured');
    }
    assert.equal(starts, 2, 'a rejecting hook never duplicates the navigation');
    assert.equal(closes, 2);
    console.log('✓ capturePage: rejecting navigation hooks still capture exactly once');
  } catch (e) {
    failed += 1;
    console.log(`✗ capturePage: rejecting navigation hooks still capture exactly once\n  ${e.message}`);
  } finally { rmSync(out, { recursive: true, force: true }); }
})();

await (async () => {
  try {
    const blocked = { status: () => 403, headers: () => ({ 'cf-mitigated': 'challenge' }) };
    const clean = { status: () => 200, headers: () => ({}) };
    let signals = 0; let reloads = 0;
    const hooks = { recordBotSignal: async () => { signals += 1; }, navigate: async (_page, _url, operation) => operation() };
    const page = {
      url: () => 'https://www.example.com/', waitForTimeout: async () => {},
      reload: async () => (++reloads <= 2 ? blocked : clean),
    };
    assert.equal(await clearChallenge(page, blocked, hooks), clean);
    assert.equal(reloads, 3, 'two challenged reloads, then the page');
    assert.equal(signals, 1, 'a challenged page is one signal, however many reloads stay challenged');
    const stuck = { ...page, reload: async () => blocked };
    assert.equal(await clearChallenge(stuck, blocked, hooks), blocked);
    assert.equal(signals, 2, 'a page that never clears is still one signal (the next page is the next)');
    console.log('✓ clearChallenge: a challenged page is one signal, however many reloads stay challenged');
  } catch (e) {
    failed += 1;
    console.log(`✗ clearChallenge: a challenged page is one signal, however many reloads stay challenged\n  ${e.message}`);
  }
})();

await (async () => {
  try {
    const error = Object.assign(new Error('navigation failed'), { name: 'TimeoutError' });
    const live = crawlerLiveBindings({
      runLiveNavigation: async (_page, _url, operation) => operation(),
    });
    await assert.rejects(live.runLiveNavigation({}, 'https://www.example.com/', async () => { throw error; }),
      (thrown) => thrown === error);
    const blocked = { status: () => 403, headers: () => ({ 'cf-mitigated': 'challenge' }) };
    const waits = [];
    assert.equal(await clearChallenge({
      url: () => 'https://www.example.com/', waitForTimeout: async (ms) => { waits.push(ms); },
    }, blocked, {
      recordBotSignal: async () => { throw null; },
      navigate: async () => { throw new Error('navigation bookkeeping unavailable'); },
    }), blocked);
    assert.deepEqual(waits, [4000, 4000, 4000]);
    console.log('✓ shared hooks: navigation errors retain their identity and rejected hooks do not shorten the challenge window');
  } catch (e) {
    failed += 1;
    console.log(`✗ shared hooks: navigation errors retain their identity and rejected hooks do not shorten the challenge window\n  ${e.message}`);
  }
})();

// the crawler copied to <root>/<copyDir>/crawl.mjs, a fake front door at <root>/<doorDir>/browser.mjs
function entryProbeWithFrontDoor(copyDir, doorDir) {
  const root = mkdtempSync(join(tmpdir(), 'crawl-entry-hooks-'));
  try {
    mkdirSync(join(root, copyDir), { recursive: true });
    mkdirSync(join(root, doorDir, 'lib'), { recursive: true });
    writeFileSync(join(root, doorDir, 'lib', 'same-page.mjs'), readFileSync(join(HERE, '..', '..', '..', 'stardust', 'scripts', 'lib', 'same-page.mjs'), 'utf8')); // beside browser.mjs, as in every layout
    writeFileSync(join(root, doorDir, 'own-page.mjs'), readFileSync(join(HERE, '..', '..', '..', 'stardust', 'scripts', 'own-page.mjs'), 'utf8'));
    const copy = join(root, copyDir, 'crawl.mjs');
    writeFileSync(copy, readFileSync(SCRIPT, 'utf8'));
    const dependencyDir = join(root, 'node_modules', 'playwright');
    mkdirSync(dependencyDir, { recursive: true });
    writeFileSync(join(dependencyDir, 'package.json'), JSON.stringify({ type: 'module', exports: './index.js' }));
    writeFileSync(join(dependencyDir, 'index.js'), `
      const calls = { starts: 0, reloads: 0, signals: 0, successes: 0, saves: 0, waited: 0 };
      globalThis.captureCalls = calls;
      process.on('exit', () => console.log(JSON.stringify(calls)));
      const url = 'https://www.example.com/';
      const response = (blocked) => ({
        status: () => blocked ? Number(process.env.TEST_STATUS) : 200,
        headers: () => blocked ? { 'cf-mitigated': 'challenge' } : { 'content-type': 'text/html' },
        liveSignalRecorded: blocked && process.env.TEST_STATUS === '429',
      });
      export const chromium = { launch: async () => ({
        close: async () => {},
        newContext: async () => ({
          addInitScript: async () => {}, close: async () => {},
          newPage: async () => ({
            url: () => url,
            goto: async () => response(++calls.starts <= 2),
            reload: async () => { calls.reloads += 1; return response(false); },
            waitForTimeout: async (ms) => { calls.waited += ms; },
            evaluate: async (fn) => fn.name === 'capture' ? {
              finalUrl: url, headings: ['Captured'], links: [], _contentHash: 'captured',
              _signals: { mainTextLen: 8, realImageCount: 0 },
            } : null,
            content: async () => '<main>Captured</main>', screenshot: async () => {}, close: async () => {},
          }),
        }),
      }) };
    `);
    writeFileSync(join(root, doorDir, 'browser.mjs'), `
      export const openBrowser = async () => { const { chromium } = await import('playwright'); return chromium.launch(); };
      export const browserTier = () => 'chrome';
      export const newContext = (browser, options = {}) => browser.newContext(options);
      export const goto = (page, url, options = {}) => page.goto(url, options);
      export const newLiveContext = (browser, options = {}) => browser.newContext(options);
      export const withDeadline = (promise) => promise;
      export const pageDenial = async () => ({ marker: null, skipped: null });
      export const liveResponseSignalRecorded = (response) => Boolean(response && response.liveSignalRecorded);
      export const runLiveNavigation = async () => { throw new Error('navigation bookkeeping unavailable'); };
      export const recordLiveBotSignal = async () => { captureCalls.signals += 1; throw new Error('signal unavailable'); };
      export const recordLiveNavigationSuccess = async () => { captureCalls.successes += 1; throw new Error('success unavailable'); };
      export const persistLiveStorageState = async () => { captureCalls.saves += 1; throw new Error('state unavailable'); };
      export const pageSizeInPage = () => null;
      export const layoutOverflow = () => null;
      export const shotPlan = () => ({ mode: 'fullPage', clip: null, reason: null });
    `);
    for (const status of ['403', '429']) {
      const out = join(root, `capture-${status}`);
      const result = spawnSync(process.execPath, [copy, '--url', 'https://www.example.com/', '--pages', '/',
        '--out', out, '--no-consent-dismiss', '--wait', 'fast'], {
        cwd: root, encoding: 'utf8', env: { ...process.env, TEST_STATUS: status }, timeout: 10000,
      });
      assert.equal(result.status, 0, result.stderr);
      const log = JSON.parse(readFileSync(join(out, '_crawl-log.json'), 'utf8'));
      assert.deepEqual(log.crawl.failures, []);
      assert.equal(log.discovery.botBlock, 'challenge');
      const calls = JSON.parse(result.stdout.trim());
      assert.equal(calls.starts, 4, 'each probe, the not-found probe and the capture navigate exactly once');
      assert.equal(calls.reloads, 1);
      assert.equal(calls.signals, status === '429' ? 0 : 2, 'marked response signals are not counted again');
      assert.equal(calls.successes, 1);
      assert.equal(calls.saves, 2);
      assert.equal((result.stderr.match(/WARNING: shared live-session bookkeeping unavailable/g) || []).length, 1);
    }
  } finally { rmSync(root, { recursive: true, force: true }); }
}

check('entry probe: rejecting shared hooks still finish discovery, challenge clearing and capture once', () => {
  entryProbeWithFrontDoor('extract', 'stardust');
});

check('entry probe: the crawler copied flat into stardust/scripts/ finds the front door in stardust/scripts/stardust/', () => {
  entryProbeWithFrontDoor('stardust/scripts', 'stardust/scripts/stardust');
});

check('a copy without the front door stops with exit 2 (the fatal-error code of the crawler) and the copy instruction, not a stack trace', () => {
  const root = mkdtempSync(join(tmpdir(), 'crawl-no-front-door-'));
  try {
    mkdirSync(join(root, 'extract'));
    const copy = join(root, 'extract', 'crawl.mjs');
    writeFileSync(copy, readFileSync(SCRIPT, 'utf8'));
    const result = spawnSync(process.execPath, [copy, '--url', 'https://www.example.com/', '--out', join(root, 'out')], { cwd: root, encoding: 'utf8', timeout: 10000 });
    assert.equal(result.status, 2, result.stderr);
    assert.match(result.stderr, /^crawl: browser\.mjs not found \(looked in \.\.\/\.\.\/stardust\/scripts\/, \.\.\/stardust\/ and \.\/stardust\/\)\. Copy the master skill's scripts dir to stardust\/scripts\/stardust\/ /m);
    assert.doesNotMatch(result.stderr, /\n\s+at /);
  } finally { rmSync(root, { recursive: true, force: true }); }
});

// The in-page probes on a real DOM (playwright from the project, when it is importable): the heading the small not-found
// rule reads is the one a person sees, never one hidden by opacity, visibility or position (aria-hidden hides nothing).
let playwrightHere = false;
try { await import('playwright'); playwrightHere = true; } catch { console.log('- wallProbeInPage on a real DOM: playwright not importable here — skipped (run the copy inside a project with playwright installed)'); }
if (playwrightHere) {
  await checkAsync('wallProbeInPage on a real DOM: a hidden <h2>404</h2> (opacity 0, visibility hidden, inside a hidden parent, off-screen) is no heading; a shown h2 is, and an aria-hidden one on screen', async () => {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch({ channel: 'chrome' }).catch(() => chromium.launch());
    try {
      const page = await browser.newPage();
      const probeOf = async (body) => { await page.setContent(`<!doctype html><title>Hours</title>${body}`); return page.evaluate(wallProbeInPage); };
      for (const hidden of ['<h2 style="opacity:0">404</h2>', '<h2 style="visibility:hidden">404</h2>', '<div style="opacity:0"><h2>404</h2></div>', '<h2 style="position:absolute;left:-9999px">404</h2>']) {
        const p = await probeOf(`${hidden}<p>Open Monday to Friday, 9 to 5.</p>`);
        assert.deepEqual([p.headings, p.heading, crawl.smallNotFound(p)], [0, '', false], hidden);
      }
      for (const body of ['<h2>404</h2><p>Nothing here.</p>', '<h2 aria-hidden="true">404</h2><p>Nothing here.</p>']) {
        const shown = await probeOf(body);
        assert.deepEqual([shown.headings, shown.heading, crawl.smallNotFound(shown)], [1, '404', true], body);
      }
      // a child restores visibility under a hidden parent: shown
      const restored = await probeOf('<div style="visibility:hidden"><h2 style="visibility:visible">404</h2></div><p>Nothing here.</p>');
      assert.deepEqual([restored.headings, restored.heading, crawl.smallNotFound(restored)], [1, '404', true]);
    } finally { await browser.close(); }
  });
  await checkAsync('capturePage on a real page: a hidden not-found heading above real content never makes the page a soft 404, on either rule (the small-page rule and the shared one-error-heading rule); a shown one does, and one that fades in after the settle; a small page with no heading under a not-found title stays one, and a decorative aria-hidden one on screen; a client router\'s move at load is a js redirect (an AuthWall at /login), a path the scroll writes is the same page, a script move to another site behind a challenge is its external row, to that site\'s /login an AuthWall; a 301 to a page whose script moves to a 404 is RedirectBroken with the whole chain; a reload into a challenge at the same url and status is BotChallenge', async () => {
    const { chromium } = await import('playwright');
    const { createServer } = await import('node:http');
    const pages = {
      '/hours': '<!doctype html><title>Hours</title><h2 style="opacity:0">Page not found</h2><p>Open Monday to Friday, 9 to 5.</p>',
      '/off': '<!doctype html><title>Hours</title><h2 style="position:absolute;left:-9999px">404</h2><p>Open Monday to Friday, 9 to 5.</p>',
      '/gone': '<!doctype html><title>Oops</title><h2>Page not found</h2><p>Nothing here.</p>',
      '/aria': '<!doctype html><title>Oops</title><div role="heading" aria-level="1">Page not found</div><p>Nothing here.</p>',
      // no heading at all: the shared rule reads the title, with an edge reference ID
      '/bare': '<!doctype html><title>404 Not Found</title><p>The requested URL was not found. Reference #18.6f2e1002.1766300000.abc123</p>',
      // decorative, on screen: a person sees it (the shared reader counts it too)
      '/decor': '<!doctype html><title>Oops</title><h1 aria-hidden="true" style="font-size:120px">Page not found</h1><p>Nothing here.</p>',
      // a client router's moves at load (main's page.url() rule), and a path the scroll writes (the same page)
      '/router': `<!doctype html><title>Home</title><h1>Home</h1><p>${'Text '.repeat(60)}</p><script>history.replaceState(null, '', '/en/')</script>`,
      '/spa-login': `<!doctype html><title>Home</title><h1>Home</h1><p>${'Text '.repeat(60)}</p><script>history.replaceState(null, '', '/login')</script>`,
      // 301 → /middle, whose script moves to a 404: RedirectBroken with the whole chain (noLivePages reads it)
      '/middle': `<!doctype html><title>M</title><h1>M</h1><p>${'Text '.repeat(60)}</p><script>setTimeout(() => location.replace('/broken'), 300)</script>`,
      '/scroll': `<!doctype html><title>List</title><h1>List</h1><p style="height:4000px">${'Text '.repeat(60)}</p><script>addEventListener('scroll', () => { if (scrollY > 1000) history.replaceState(null, '', '/scroll/page/2'); })</script>`,
      // shown 1.5 s after load: after the fast settle (1.2 s), before the scroll and the reveal settle end
      '/fade': '<!doctype html><title>Oops</title><h1 id="t" style="opacity:0">Page not found</h1><p>Nothing here.</p><script>setTimeout(() => { document.getElementById("t").style.opacity = 1; }, 1500)</script>',
    };
    let reloads = 0;
    const server = createServer((q, r) => {
      // partner.localhost: another site behind an edge challenge, which a script on /partner moves to
      if (q.url === '/old') { r.writeHead(301, { location: '/middle' }); r.end(); return; }
      if (q.headers.host.startsWith('partner.') && q.url === '/login') { r.writeHead(200, { 'content-type': 'text/html' }); r.end('<!doctype html><title>Sign in</title><h1>Sign in</h1><form><input type="password"></form>'); return; }
      if (q.headers.host.startsWith('partner.')) { r.writeHead(403, { 'content-type': 'text/html', 'cf-mitigated': 'challenge', server: 'cloudflare' }); r.end('<title>Just a moment...</title>'); return; }
      // reloads itself once during the scroll into a challenge only its header names, at the same url with HTTP 200
      if (q.url === '/reload') { reloads += 1; r.writeHead(200, { 'content-type': 'text/html', ...(reloads > 1 ? { 'cf-mitigated': 'challenge' } : {}) }); r.end(`<!doctype html><title>Shop</title><h1>Shop</h1><p style="height:4000px">${'Text '.repeat(60)}</p>${reloads > 1 ? '' : "<script>addEventListener('scroll', () => location.reload(), { once: true })</script>"}`); return; }
      const to = { '/partner': '/', '/members': '/login' }[q.url];
      const body = to ? `<!doctype html><title>Partner</title><h1>Partner</h1><p>${'Text '.repeat(60)}</p><script>setTimeout(() => location.replace('http://partner.localhost:${server.address().port}${to}'), 300)</script>` : pages[q.url];
      r.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); r.end(body || 'no');
    });
    await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
    const base = `http://127.0.0.1:${server.address().port}`;
    const resolver = ['--host-resolver-rules=MAP partner.localhost 127.0.0.1'];
    const browser = await chromium.launch({ channel: 'chrome', args: resolver }).catch(() => chromium.launch({ args: resolver }));
    const out = mkdtempSync(join(tmpdir(), 'crawl-real-'));
    try {
      const context = await browser.newContext();
      for (const path of ['/hours', '/off']) assert.equal((await capturePage(context, `${base}${path}`, path.slice(1), argsFor(out))).title, 'Hours', path);
      const moved = async (path) => { const r = await capturePage(context, `${base}${path}`, path.slice(1), argsFor(out)); return r._redirect ? [r._redirect.kind, r._redirect.target, Boolean(r._redirect.external)] : r.title; };
      assert.deepEqual(await moved('/router'), ['js', `${base}/en/`, false]);
      assert.deepEqual(await moved('/partner'), ['js', `http://partner.localhost:${server.address().port}/`, true], 'another site: its redirect-external row, never its challenge');
      assert.equal(await moved('/scroll'), 'List');
      await assert.rejects(capturePage(context, `${base}/old`, 'old', argsFor(out)), (e) => {
        assert.deepEqual([e.errorClass, e.status, crawl.failureRow(`${base}/old`, 'old', e).chain.map((h) => `${h.status} ${new URL(h.url).pathname}`)], ['RedirectBroken', 404, ['301 /old', '200 /middle', '404 /broken']]);
        return true;
      });
      await assert.rejects(capturePage(context, `${base}/reload`, 'reload', argsFor(out)), { errorClass: 'BotChallenge', message: 'bot-management challenge not cleared: cf-mitigated: challenge' });
      for (const path of ['/spa-login', '/members']) await assert.rejects(capturePage(context, `${base}${path}`, path.slice(1), argsFor(out)), { errorClass: 'AuthWall' }, path);
      for (const path of ['/gone', '/aria', '/fade', '/bare', '/decor']) await assert.rejects(capturePage(context, `${base}${path}`, path.slice(1), argsFor(out)), { errorClass: 'SoftNotFound' }, path);
    } finally { await browser.close(); server.close(); rmSync(out, { recursive: true, force: true }); }
  });
  await checkAsync('main on a real site: an app that writes a new path on every load (history API) is one redirect past --max, then the crawl stops, never a queue that grows forever; a listed page keeps its own redirect, whatever redirect target its url folds into (/docs/index.html beside /docs/), in either order', async () => {
    const { createServer } = await import('node:http');
    const page = (t) => `<!doctype html><title>${t}</title><h1>${t}</h1><p>${'Our products. '.repeat(40)}</p>`;
    const app = '<!doctype html><title>App</title><h1>App</h1><p>Welcome to the app.</p><script>history.replaceState(null, "", "/app/s-" + Math.random().toString(36).slice(2, 8))</script>';
    const server = createServer((q, r) => {
      const moved = { '/docs-old': '/docs/', '/docs/index.html': '/new-docs' }[q.url];
      if (moved) { r.writeHead(301, { location: moved }); r.end(); return; }
      const body = q.url === '/' ? `${page('Home')}<a href="/app">App</a>` : q.url === '/app' || q.url.startsWith('/app/s-') ? app
        : { '/docs/': page('Docs'), '/new-docs': page('New docs') }[q.url];
      r.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); r.end(body || 'no');
    });
    await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
    const root = mkdtempSync(join(tmpdir(), 'crawl-app-'));
    const crawlOf = async (args) => {
      const out = join(root, String(args.length) + args.join('').replace(/\W/g, ''));
      const run = spawn(process.execPath, [SCRIPT, '--url', `http://127.0.0.1:${server.address().port}/`, ...args, '--out', out, '--no-consent-dismiss', '--wait', 'fast', '--concurrency', '1'], { stdio: 'ignore', cwd: root });
      const code = await Promise.race([new Promise((ok) => { run.on('exit', ok); }), new Promise((ok) => { setTimeout(() => ok('timeout'), 90000); })]);
      if (code === 'timeout') run.kill();
      assert.equal(code, 0, `the crawl ends: ${args.join(' ')}`);
      const log = JSON.parse(readFileSync(join(out, '_crawl-log.json'), 'utf8'));
      return [log.crawl.redirects.map((r) => new URL(r.url).pathname.replace(/^\/app\/s-\w+$/, '/app/s-*')).sort(), readdirSync(join(out, 'pages')).filter((f) => f.endsWith('.json')).sort()];
    };
    try {
      // discovery capped at the home and its one link (/app): /app/s-* is a redirect target past --max, then the stop
      assert.deepEqual(await crawlOf(['--max', '2', '--link-first']), [['/app', '/app/s-*'], ['index.json']]);
      for (const list of ['/docs-old,/docs/index.html', '/docs/index.html,/docs-old']) {
        assert.deepEqual(await crawlOf(['--pages', list]), [['/docs-old', '/docs/index.html'], ['docs.json', 'index.json', 'new-docs.json']], list);
      }
    } finally { server.close(); rmSync(root, { recursive: true, force: true }); }
  });
}

console.log(failed ? `\n${failed} failing` : '\ncrawl: all checks passed');
process.exit(failed ? 1 : 0);
