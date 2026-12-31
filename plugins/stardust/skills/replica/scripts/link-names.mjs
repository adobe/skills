/* eslint-disable max-len */
/**
 * skills/replica/scripts/link-names.mjs — where a link without words of its own leads: a whole card, a picture, an icon.
 *
 * The comparison of the links finds its partner by the words of the link. One that has none is known by its accessible name (aria-label, aria-labelledby, the names of its
 * pictures, title), else by a heading of its card: the smallest box around it that has a heading, if every link in it leads to one address. Of several headings the one that fewest
 * other addresses of the page stand under: a card's kicker stands over many. Any link of ours with that name, those words or in such a card is its partner; the target is wrong
 * when none of them leads where the live one does. One without a partner is counted and named, and fails nothing.
 * The links that a map draws for its maker are left out: they come when its service has answered.
 * Not seen: the part of an address behind `?`, and what a script does with a press. Pure but for anchorsInPage. Imported by check-once.mjs.
 */
import { MAP } from './page-file.mjs';

const SILENT = /^(head|script|style|noscript|template|svg)$/; const NAMED = 3; // so many without a partner are written out
const flat = (t) => String(t || '').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();

/** Runs IN THE PAGE: its elements as a live snapshot has them, [tag, attributes, number, ...children], with the attributes that name something. */
export function anchorsInPage() {
  const KEEP = ['id', 'href', 'aria-label', 'aria-labelledby', 'title', 'alt', 'role'];
  const walk = (e) => [e.localName, Object.fromEntries(KEEP.filter((k) => e.hasAttribute(k)).map((k) => [k, e.getAttribute(k)])), 0, ...[...(e.shadowRoot || e).childNodes].flatMap((n) => { if (n.nodeType === 3) return n.data.trim() ? [n.data] : []; return n.nodeType === 1 && !/^(script|style|noscript|template)$/.test(n.localName) ? [walk(n)] : []; })];
  return walk(document.body);
}
/** The links of such a tree: [{ href, words, name, heads: the headings of its card, map: does a map draw it? }]. Pure. */
export function linksOf(tree) {
  const ids = new Map(); const up = new Map(); const all = [];
  const maps = new Set();
  (function walk(n, p, map) { if (!Array.isArray(n)) return; up.set(n, p); const a = n[1] || {}; const at = map || MAP.test(`.${String(a.class || '').trim().split(/\s+/).join('.')}`); if (at) maps.add(n); if (a.id && !ids.has(a.id)) ids.set(a.id, n); if (n[0] === 'a' && a.href) all.push(n); n.slice(3).forEach((k) => walk(k, n, at)); }(tree, null, false));
  const text = (n) => { if (typeof n === 'string') return n; return !Array.isArray(n) || SILENT.test(n[0]) ? '' : n.slice(3).map(text).join(' '); };
  const find = (n, f, out = []) => { if (Array.isArray(n)) { if (f(n[0], n[1] || {})) out.push(n); n.slice(3).forEach((k) => find(k, f, out)); } return out; }; const first = (l) => l.map(flat).find(Boolean) || '';
  const known = new Map(); const heads = (n) => { if (!known.has(n)) known.set(n, [...new Set(find(n, (t, a) => /^h[1-6]$/.test(t) || a.role === 'heading').map((x) => flat(text(x))).filter(Boolean))]); return known.get(n); };
  const card = (n) => { let p = n; while (p && !heads(p).length) p = up.get(p); if (!p) return []; return heads(p).length === 1 || p === n || new Set(find(p, (t, a) => t === 'a' && !!a.href).map((x) => x[1].href)).size === 1 ? heads(p) : []; };
  return all.map((n) => { const a = n[1]; return { href: a.href, words: flat(text(n)), name: first([a['aria-label'], String(a['aria-labelledby'] || '').split(/\s+/).map((i) => (ids.has(i) ? text(ids.get(i)) : '')).join(' '), find(n, (t) => t === 'img').map((x) => (x[1] || {}).alt || '').join(' '), find(n, (t) => t === 'title').map((x) => x.slice(3).join(' ')).join(' '), a.title]), heads: card(n), ...(maps.has(n) ? { map: true } : {}) }; });
}
/** Those of the live page without words, each with what it is known by: [{ href, key, by: 'name' | 'card' | null }]. Pure. */
export function wordless(links) {
  const under = new Map(); for (const l of links) for (const h of l.heads) under.set(h, (under.get(h) || new Set()).add(l.href));
  return links.filter((l) => !l.words && !l.map && !/^(javascript:|#?$)/i.test(l.href)).map((l) => { const h = [...l.heads].sort((p, q) => under.get(p).size - under.get(q).size || q.length - p.length)[0]; const by = (l.name && 'name') || (h && 'card') || null; return { href: l.href, key: l.name || h || '', by, heading: h || null }; });
}
/**
 * live, ours = linksOf either side; same(live address, ours) → does it lead to the same place; say(address, side) → how it is written.
 * → { of, wrong: [{ text, live, build }], alone: [text] }. Pure.
 */
export function targetsApart(live, ours, { same, say }) {
  const out = { of: 0, wrong: [], alone: [] }; const told = new Set();
  for (const l of wordless(live)) {
    const partner = (k) => ours.filter((o) => o.words === k || o.name === k); let mine = l.by === 'name' ? partner(l.key) : []; if (!mine.length && l.heading) mine = [...partner(l.heading), ...ours.filter((o) => o.heads.includes(l.heading))];
    const text = l.key || l.href; const again = `${text} ${l.href}`; if (!told.has(again)) {
      told.add(again); out.of += 1;
      if (!mine.length) out.alone.push(text.slice(0, 80)); else if (!mine.some((o) => same(l.href, o.href))) out.wrong.push({ text, live: say(l.href, 'live'), build: say(mine[0].href, 'ours') });
    }
  }
  return out;
}
/** Does another load of the live page still have such a link: that name or that heading, and `there(address)`? Pure. */
export const asksStill = (links, text, there) => links.some((l) => !l.words && (l.name === text || l.heads.includes(text) || l.href === text) && there(l.href));
/** One line for the summary: how many were compared, and those without a partner on ours. rows = [{ slug, widths: { w: { bare } } }]. → null where there is none. Pure. */
export function wordlessLine(rows) {
  let of = 0; const alone = new Map(); for (const r of rows) for (const [w, x] of Object.entries(r.widths || {})) if (x.bare) { of += x.bare.of; for (const t of x.bare.alone || []) { const k = `${r.slug} "${t}"`; alone.set(k, [...(alone.get(k) || []), w]); } }
  const l = [...alone]; return of ? `Links without words of their own, all pages and widths: ${of}, compared by their name or their card's heading${l.length ? `; NOT COMPARED, no link here has that name: ${l.slice(0, NAMED).map(([k, ws]) => `${k} (${ws.join(', ')})`).join(', ')}${l.length > NAMED ? ` and ${l.length - NAMED} more` : ''}` : ''}` : null;
}
