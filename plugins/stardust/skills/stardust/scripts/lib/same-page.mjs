/**
 * skills/stardust/scripts/lib/same-page.mjs — owns when two URLs name the same page. Pure, no I/O.
 *
 * The same page: the scheme, a leading `www.`, the case of the host, a trailing slash, the fragment, the order of
 * query parameters and the tracking parameters (utm_*, gclid, fbclid: the set migrate.mjs stripTracking drops) do not
 * count. Another host, path or query is another page or rendering. One exception, for a navigation only: a query
 * the server ADDED on the final URL, on the same host and path, is still the page the caller asked for.
 * Consumers: replica's reference-url.mjs (the gate's reference) and live-session.mjs gotoLive `expectUrl` (where a
 * live navigation landed).
 *
 * Also owns when a URL names a page of a site (sitePage, pathIsUrl): an absolute URL on the site's origin (URL.origin
 * compared, never a string prefix) whose path, decoded, is not itself an http(s) URL. A sitemap held
 * `https://<host>/https%3A//<host>/<path>`: the source answered 301 and EDS cannot serve the path (#969). Consumers:
 * extract's crawl.mjs discovery (sitemap and links; a listed --pages entry only warns), spec's spec-inventory.mjs.
 */

// migrate.mjs stripTracking's set: a tracking parameter does not change what the page renders.
export const TRACKING = /^(utm_.*|gclid|fbclid)$/i;

/** urlParts(href) → { host, path, query: Map<name, value[,value]> } with the folds above, or null. */
export function urlParts(href) {
  let u; try { u = new URL(String(href)); } catch { return null; }
  if (!/^https?:$/.test(u.protocol)) return null;
  const query = new Map();
  for (const [k, v] of [...u.searchParams].filter(([name]) => !TRACKING.test(name)).sort(([a, x], [b, y]) => (a === b ? (x < y ? -1 : x > y ? 1 : 0) : a < b ? -1 : 1))) query.set(k, query.has(k) ? `${query.get(k)},${v}` : v);
  return { host: u.host.toLowerCase().replace(/^www\./, ''), path: u.pathname.replace(/\/+$/, '') || '/', query };
}

/**
 * renderingChanges(expected, url, { addedQuery }) → what differs, in words ([] = the same page). addedQuery: true
 * also accepts a query parameter `url` has and `expected` lacks (a navigation's final URL).
 */
export function renderingChanges(expected, url, { addedQuery = false } = {}) {
  const a = urlParts(expected); const b = urlParts(url);
  if (!a || !b) return [`not an http(s) URL: ${!a ? expected : url}`];
  const out = [];
  if (a.host !== b.host) out.push(`host ${b.host} instead of ${a.host}`);
  if (a.path !== b.path) out.push(`path ${b.path} instead of ${a.path}`);
  for (const [k, v] of b.query) {
    if (!a.query.has(k)) { if (!addedQuery) out.push(`query ${k}${v ? `=${v}` : ''} added`); }
    else if (a.query.get(k) !== v) out.push(`query ${k}=${v} instead of ${k}=${a.query.get(k)}`);
  }
  for (const k of a.query.keys()) if (!b.query.has(k)) out.push(`query ${k} removed`);
  return out;
}

/** landedOn(expected, finalUrl) → true when a navigation that ended at finalUrl reached the expected page. */
export const landedOn = (expected, finalUrl) => !renderingChanges(expected, finalUrl, { addedQuery: true }).length;

/** pathIsUrl(href) → true when the decoded path of href, without its leading `/`, parses as an http(s) URL. A path
 *  with a colon (`/a/b:c`, `/news:x`) is not one; a path that does not decode is left to the path-safety checks. */
export function pathIsUrl(href) {
  let u; try { u = new URL(String(href)); } catch { return false; }
  let path; try { path = decodeURIComponent(u.pathname.slice(1)); } catch { return false; }
  let inner; try { inner = new URL(path); } catch { return false; }
  return inner.protocol === 'http:' || inner.protocol === 'https:';
}

/** sitePage(href, origin) → { url } when href names a page of origin, else { reason }. No base: a sitemap `<loc>` is
 *  absolute by protocol, so a relative one is not a page. */
export function sitePage(href, origin) {
  let u; try { u = new URL(String(href).trim()); } catch { return { reason: /^[a-z][a-z\d+.-]*:/i.test(String(href).trim()) ? 'unparsable' : 'not an absolute URL' }; }
  let site; try { site = new URL(origin).origin; } catch { site = String(origin); }
  if (u.origin !== site) return { reason: 'another origin' };
  if (pathIsUrl(u.href)) return { reason: 'its path is a URL' };
  return { url: u.href };
}
