/**
 * qa/checks/routing.mjs — category A: inventory & routing (delivery layer).
 *
 * - every inventory path serves 200 on the live base (full HTML and .plain.html)
 * - redirects sheet (/redirects.json) rules actually redirect and land on 200
 * - trailing-slash variants of a sample resolve (redirect or 200)
 * - an unknown path really 404s (with a non-empty error page)
 * - sitemap parity: sitemap-only paths (published but untracked) and
 *   inventory-only paths (tracked but unlisted) are both surfaced
 */
import { existsSync, readFileSync } from 'node:fs';
import { fetchUrl, pMap, finding, pageUrl, plainUrl, listingKey, listingUrl } from '../lib.mjs';

/** An inventory row served as a folder index: its URL keeps the listing's trailing slash where its key does not (root excepted). Pure. */
export const isFolderIndex = (p) => { const u = p.url || p.path || ''; return listingUrl(u) !== listingKey(u); };

/** Validate 404.html accessibility basics (html lang and h1). Pure. */
export function check404Html(body) {
  const html = String(body || '').replace(/<!--[\s\S]*?-->/g, '');
  const issues = [];
  if (!/<html\b[^>]*?(?<![-\w])lang\s*=\s*(?:["'][^"']+["']|[^\s>"']+)/i.test(html)) {
    issues.push({ id: '404-missing-lang', msg: '404.html is missing a <html lang="..."> attribute (WCAG 3.1.1)' });
  }
  if (!/<h1(?:\s[^>]*)?>/i.test(html)) {
    issues.push({ id: '404-missing-h1', msg: '404.html is missing an <h1> landmark heading' });
  }
  return issues;
}

/** The expected redirects: stardust/redirects.tsv (`source<TAB>destination`, `#` comments). */
function readExpected(file) {
  if (!file || !existsSync(file)) return [];
  return readFileSync(file, 'utf8').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\t+|\s{2,}/)).filter(([s, d]) => s && d);
}

/** Expected redirects missing from the live sheet, or sending elsewhere. Pure. */
export function expectedRedirectFindings(expected, rules) {
  const live = new Map(rules.map((r) => [r.Source || r.source || r.from, r.Destination || r.destination || r.to]));
  const out = [];
  for (const [src, dst] of expected) {
    if (!live.has(src)) out.push(finding('routing', 'redirect-missing', 'error', src, `expected redirect ${src} -> ${dst} (stardust/redirects.tsv) is not in /redirects.json`));
    else if (live.get(src) !== dst) out.push(finding('routing', 'redirect-dest-differs', 'warn', src, `redirect ${src} goes to ${live.get(src)}; stardust/redirects.tsv expects ${dst}`));
  }
  return out;
}

export async function run(ctx) {
  const { base, inventory } = ctx;
  const findings = [];
  const pages = inventory.pages;

  await pMap(pages, async (p) => {
    const res = await ctx.fetchPage(pageUrl(base, p.url || p.path));
    if (res.status !== 200) {
      findings.push(finding('routing', 'page-not-200', 'error', p.path,
        `GET ${p.path} returned ${res.status || `network error: ${res.error}`}`, { url: pageUrl(base, p.url || p.path) }));
      return;
    }
    const plain = await ctx.fetchPage(plainUrl(base, p.url || p.path));
    if (plain.status !== 200) {
      findings.push(finding('routing', 'plain-not-200', 'error', p.path,
        `.plain.html returned ${plain.status || `network error: ${plain.error}`}`, { url: plainUrl(base, p.url || p.path) }));
    }
  }, 8);

  // fragments must also be delivered (nav/footer power the chrome)
  await pMap(inventory.fragments, async (f) => {
    const res = await ctx.fetchPage(plainUrl(base, f));
    if (res.status !== 200) {
      findings.push(finding('routing', 'fragment-not-200', 'error', f,
        `chrome fragment ${f}.plain.html returned ${res.status}`));
    }
  }, 2);

  // redirects sheet: verify each rule redirects and the destination is 200
  const sheet = await fetchUrl(`${base}/redirects.json`);
  let rules = [];
  if (sheet.status === 200) { try { rules = (JSON.parse(sheet.body).data || []); } catch { /* not a sheet */ } }
  findings.push(...expectedRedirectFindings(readExpected(ctx.opts && ctx.opts.expectedRedirects), rules));
  if (sheet.status === 200) {
    await pMap(rules, async (r) => {
      const from = r.Source || r.source || r.from;
      const to = r.Destination || r.destination || r.to;
      if (!from || !to) return;
      const res = await fetchUrl(pageUrl(base, from), { redirect: 'manual' });
      if (![301, 302, 307, 308].includes(res.status)) {
        findings.push(finding('routing', 'redirect-not-firing', 'error', from,
          `redirect rule ${from} -> ${to} returned ${res.status} instead of a redirect`));
        return;
      }
      const dest = await fetchUrl(res.location.startsWith('http') ? res.location : pageUrl(base, res.location));
      if (dest.status !== 200) {
        findings.push(finding('routing', 'redirect-dest-broken', 'error', from,
          `redirect ${from} lands on ${res.location} which returns ${dest.status}`));
      }
    }, 4);
  } else {
    findings.push(finding('routing', 'no-redirects-sheet', 'info', '',
      `no /redirects.json sheet (${sheet.status}) — skipping redirect verification`));
  }

  // a folder index is served at /x/ and /x 404s on a plain EDS site: inbound /x links need the /x → /x/ redirect
  // (a leaf's /x/y/ 404s by design, so leaves are not sampled)
  for (const p of pages.filter(isFolderIndex)) {
    const res = await fetchUrl(pageUrl(base, p.path));
    if (res.status !== 200) {
      findings.push(finding('routing', 'trailing-slash-broken', 'warn', p.path,
        `${p.path} (a folder index without its slash) returned ${res.status}: add the ${p.path} → ${p.url} redirect`));
    }
  }

  // a garbage path must 404 with a real, accessible error page
  const bogus = await fetchUrl(pageUrl(base, '/stardust-qa-definitely-not-a-page'));
  if (bogus.status !== 404) {
    findings.push(finding('routing', '404-not-404', 'error', '',
      `unknown path returned ${bogus.status} instead of 404`));
  } else {
    if ((bogus.body || '').length < 200) {
      findings.push(finding('routing', '404-page-empty', 'warn', '',
        '404 responses serve a near-empty body (no styled error page)'));
    }
    for (const issue of check404Html(bogus.body)) {
      findings.push(finding('routing', issue.id, 'error', '/404.html', issue.msg));
    }
  }

  // repo-internal metadata.json must be excluded via .hlxignore (do not follow redirects to HTML pages)
  const metaJson = await fetchUrl(pageUrl(base, '/metadata.json'), { redirect: 'manual' });
  if (metaJson.status === 200 && /json/i.test(metaJson.headers['content-type'] || '')) {
    findings.push(finding('routing', 'metadata-json-exposed', 'error', '/metadata.json',
      '/metadata.json is publicly served (200) — add **/metadata.json to .hlxignore'));
  }

  // sitemap parity (inventory.sitemapPaths is null when sitemap.xml is missing)
  if (inventory.sitemapPaths === null) {
    findings.push(finding('routing', 'sitemap-missing', 'error', '', 'sitemap.xml is not served'));
  } else {
    const inv = new Set(pages.map((p) => p.path));
    for (const s of inventory.sitemapPaths) {
      if (inventory.fragments.includes(s)) {
        findings.push(finding('routing', 'sitemap-lists-fragment', 'error', s,
          `sitemap.xml lists chrome fragment ${s} as a page`));
      } else if (!inv.has(s)) {
        findings.push(finding('routing', 'sitemap-only-page', 'warn', s,
          `sitemap.xml lists ${s} but it is not in the tracked inventory`));
      }
    }
    const sm = new Set(inventory.sitemapPaths);
    for (const p of pages) {
      if (!sm.has(p.path)) {
        findings.push(finding('routing', 'missing-from-sitemap', 'warn', p.path,
          `${p.path} is tracked (${p.sources.join(', ')}) but absent from sitemap.xml`));
      }
    }
  }

  return findings;
}
