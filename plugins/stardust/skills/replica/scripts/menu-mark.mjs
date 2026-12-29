/* eslint-disable max-len, no-restricted-syntax */
/**
 * menu-mark.mjs — the entry of the page a visitor is on: the live page's menu says which one it is (aria-current), does ours?
 * Header, footer and any menu outside the content count; page numbers and the way back up (breadcrumbs) are another thing. Only an entry that leads to
 * the page itself: a home link that is marked on every page says nothing. Names, fails nothing.
 */
const path = (u, base) => { try { const x = new URL(u, base); return x.pathname.replace(/\.html$|\/$/, ''); } catch { return null; } };

/** Of the frozen page, { url, dom }: the words of the entries that are marked, each once. Pure. */
export function liveMarks({ url, dom } = {}) {
  const out = new Set(); const words = (n) => (typeof n === 'string' ? n : Array.isArray(n) ? n.slice(3).map(words).join(' ') : '');
  const walk = (n, menu) => {
    if (!Array.isArray(n)) return; const [tag, at] = n; const a = at || {}; const named = `${a.class || ''} ${a.id || ''} ${a['aria-label'] || ''}`; if (tag === 'main' || a.role === 'main' || (tag === 'nav' && /bread-?crumb|paginat/i.test(named))) return;
    const inside = menu || /^(header|footer|nav)$/.test(tag) || a.role === 'navigation';
    if (inside && tag === 'a' && a.href && /^(page|true)$/.test(a['aria-current'] || '') && path(a.href, url) === path(url)) out.add(words(n).replace(/\s+/g, ' ').trim().slice(0, 40));
    for (const c of n.slice(3)) walk(c, inside);
  };
  walk(dom, false); return [...out];
}
/** In our page: how many entries to the page itself are marked. Loads nothing and waits for nothing. */
export function marksInPage() {
  const same = (u) => u.replace(/\.html$|\/$/, ''); return [...document.querySelectorAll('a[href][aria-current="page"], a[href][aria-current="true"]')].filter((e) => !e.closest('main') && same(e.pathname) === same(window.location.pathname)).length;
}
/** rows: the check's records ({ slug, widths: { width: { mark: { live: [words], ours } } } }) → the line for all pages whose entry is marked at no width, or none. Pure. */
export function markRepairs(rows) {
  const open = rows.map((r) => ({ slug: r.slug, m: Object.values(r.widths || {}).map((x) => x.mark).filter(Boolean) })).filter((x) => x.m.some((k) => k.live.length) && !x.m.some((k) => k.ours)); if (!open.length) return [];
  const eg = open[0].m.find((k) => k.live.length).live[0]; const names = open.map((x) => x.slug);
  return [`${names.length > 1 ? `${names.length} pages (${names.slice(0, 3).join(', ')}${names.length > 3 ? ', …' : ''})` : names[0]} — menu: the live page marks the entry of the page a visitor is on${eg ? ` ("${eg}")` : ''}, ours does not. One script puts aria-current="page" on it, in the header and the footer`];
}
