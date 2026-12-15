/**
 * skills/stardust/scripts/lib/sitemap.mjs — owns how a site's sitemaps and robots.txt are read, and which link is not a
 * page. Pure, no I/O: a caller fetches, this parses.
 *
 * - `robotsSitemaps(txt, origin)`: the `Sitemap:` lines, resolved against the origin, deduped, in file order.
 * - `sitemapLocs(xml)`: the `<loc>` values (any case, trimmed, `&amp;` decoded) and whether the document is an index.
 * - `parseSitemap(xml)`: `sitemapLocs` plus the hreflang count and the `<lastmod>` years spec's inventory summarises.
 * - `sitemapPages(xml, origin)`: the page `<loc>`s on the origin and the child `.xml` sitemaps, split.
 * - `NOT_PAGE`: a link to a file (document, image, media, font, code, data) or under `/content/dam/` is not a page;
 *   tests a pathname or a full URL (a query or fragment may follow the extension).
 *
 * Consumers and what they had before (one copy each, folded here):
 * - extract `crawl.mjs`: discovery (robotsSitemaps, sitemapPages) and its link filters (NOT_PAGE; its own list lacked
 *   office documents, `.mov` and `/content/dam/`).
 * - spec `spec-inventory.mjs` (parseSitemap; robots lines were not resolved nor deduped, so a relative `Sitemap:` line
 *   failed its fetch; NOT_PAGE lacked `/content/dam/`, `.gz`, `.mjs`) and `spec-links.mjs` (NOT_PAGE; its asset list
 *   lacked code, data and font files, which were then fetched as pages).
 * - qa `lib.mjs` buildInventory and rollout `assemble.mjs` `--verify-origin` (sitemapLocs; qa kept `&amp;` encoded,
 *   assemble alone matched `<LOC>` in any case). Both map a loc to its path, which neither difference reaches.
 */

/** The `Sitemap:` urls robots.txt declares, resolved against the origin, in file order, deduped. */
export function robotsSitemaps(txt, origin) {
  const out = [];
  for (const m of String(txt || '').matchAll(/^\s*sitemap\s*:\s*(\S+)/gim)) {
    try { const u = new URL(m[1], origin).href; if (!out.includes(u)) out.push(u); } catch { /* unparsable line */ }
  }
  return out;
}

/** The `<loc>` values of a sitemap document and whether it is a sitemap index. */
export function sitemapLocs(xml) {
  const text = String(xml || '');
  return {
    isIndex: /<sitemapindex/i.test(text),
    locs: [...text.matchAll(/<loc>\s*([^<]+?)\s*<\/loc>/gi)].map((m) => m[1].replace(/&amp;/g, '&')),
  };
}

/** sitemapLocs plus the hreflang count and the `<lastmod>` years (spec's inventory summary). */
export function parseSitemap(xml) {
  const text = String(xml || '');
  return { ...sitemapLocs(text), hreflang: (text.match(/hreflang=/g) || []).length, lastmod: [...text.matchAll(/<lastmod>(\d{4})/g)].map((m) => m[1]) };
}

const isXml = (u) => /\.xml(?:[?#]|$)/i.test(u);
/** A sitemap's page `<loc>`s on the origin, and its child sitemaps (`.xml` locs, any origin). */
export function sitemapPages(xml, origin) {
  const { locs } = sitemapLocs(xml);
  return { pages: locs.filter((u) => !isXml(u) && u.startsWith(origin)), children: locs.filter(isXml) };
}

/** A link that is a file or a DAM asset, not a page: test a pathname or a full URL. */
export const NOT_PAGE = /\/content\/dam\/|\.(?:pdf|docx?|xlsx?|pptx?|zip|gz|jpe?g|png|gif|svg|webp|avif|ico|mp[34]|webm|mov|css|m?js|json|xml|txt|webmanifest|woff2?|ttf|otf|eot)(?:[?#]|$)/i;
