/* eslint-disable max-len, object-curly-newline */
/* global document, getComputedStyle */
/**
 * reader-heads.mjs — headings that only a screen reader reads: the live page has them, ours lacks them. Nobody sees that in a picture, so check-once.mjs names it; it fails nothing.
 * A library: check-once.mjs reads the live page's from its frozen record and ours in the load that reads our texts.
 */
const flat = (t) => String(t || '').replace(/\s+/g, ' ').trim(); const key = (t) => flat(t).toLowerCase(); const SHOWN = 6;

/** Runs IN THE PAGE: the text of every heading that is rendered, for eyes or for readers only. */
export function headsInPage() {
  const out = []; const look = (root) => { for (const e of root.querySelectorAll('*')) { if (e.shadowRoot) look(e.shadowRoot); if (!e.matches('h1,h2,h3,h4,h5,h6,[role="heading"]') || !e.getClientRects().length || getComputedStyle(e).visibility !== 'visible') continue; out.push([e.textContent, e.getAttribute('aria-label') || ''].map((t) => t.replace(/\s+/g, ' ').trim().toLowerCase())); } };
  look(document); return [...new Set(out.flat())].filter(Boolean);
}
/** The level of each heading of a saved page: text → 2, or null for one by its role without a level. Pure. */
export function levelsOf(dom) {
  const out = new Map(); const words = (n) => (typeof n === 'string' ? n : Array.isArray(n) ? n.slice(3).map(words).join('') : '');
  const walk = (n) => { if (!Array.isArray(n)) return; const [tag, at] = n; const h = /^h[1-6]$/.test(tag) ? Number(tag[1]) : (at || {}).role === 'heading' ? Number(at['aria-level']) || null : undefined; if (h !== undefined && !out.has(key(words(n)))) out.set(key(words(n)), h); n.slice(3).forEach(walk); };
  walk(dom); return out;
}
/** live = { full: every text of the frozen page, tree() → its saved page }, ours = headsInPage. → [{ text, level }], each once. Pure. */
export function lostHeads(live, ours) {
  if (!ours) return []; const want = (live.full || []).filter((i) => i.srOnly && i.role === 'heading' && /[\p{L}\p{N}]/u.test(i.text)); const lost = new Map(want.filter((i) => !ours.some((t) => t.includes(key(i.text)))).map((i) => [key(i.text), flat(i.text)])); if (!lost.size) return [];
  // an item holds the words of its own element only: of "Main <b>menu</b>" the saved page has the rest
  const levels = levelsOf(live.tree ? live.tree() : null); const whole = [...lost].map(([k, text]) => { const own = levels.has(k) ? k : [...levels.keys()].find((x) => x.includes(k)); return { text: (own && own !== k ? own : text).slice(0, 80), level: levels.get(own) ?? null }; });
  return [...new Map(whole.map((h) => [`${h.level} ${key(h.text)}`, h])).values()];
}
/** rows = [{ slug, widths }] → the lines: a heading that several pages lack, as those of a menu or a footer, is said once for all of them. Pure. */
export function headRepairs(rows) {
  const by = new Map(); for (const { slug, widths } of rows) for (const r of Object.values(widths || {})) for (const h of r.heads || []) { const k = `${h.level} ${key(h.text)}`; const v = by.get(k) || by.set(k, { h, on: new Set() }).get(k); v.on.add(slug); }
  const sets = new Map(); for (const v of by.values()) { const k = [...v.on].sort().join(' '); sets.set(k, [...(sets.get(k) || []), v]); }
  return [...sets.values()].map((l) => { const on = [...l[0].on]; const names = l.map(({ h }) => `${h.level ? `h${h.level} ` : ''}"${h.text}"`);
    return `${on.length > 1 ? `${on.length} pages (${on.slice(0, 3).join(', ')}${on.length > 3 ? ', …' : ''})` : on[0]} — ${l.length > 1 ? 'headings' : 'a heading'} for screen readers only, on the live page and not here: ${names.slice(0, SHOWN).join(', ')}${names.length > SHOWN ? ` and ${names.length - SHOWN} more` : ''}. Add ${l.length > 1 ? 'them' : 'it'} with the same level, hidden the way the live page hides ${l.length > 1 ? 'them' : 'it'}. It fails nothing`; });
}
