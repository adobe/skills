/**
 * skills/replica/scripts/page-states.mjs — does a live page show something on some loads only?
 *
 * A counter that a slow service fills in is there on one load and missing on the next. Every width is frozen from its own load, so the frozen
 * pictures of one page can contradict each other, and no page matches them all. Read from the copy of the page every live snapshot keeps
 * (`dom` = ["tag", attributes, id, ...children]), element by element, by its place in its parents. Pure.
 */
const OUT = /^(script|style|noscript|iframe|link|meta|template)$/;
/** The page's elements: place → { own (its own text), file (what it loads or links to) }. */
export function elementsOf(dom) {
  const all = new Map();
  const visit = (n, at) => {
    const kids = n.slice(3); const own = kids.filter((k) => typeof k === 'string').join(' ').replace(/\s+/g, ' ').trim(); const a = n[1] || {}; const seen = {}; all.set(at, { own, file: String(a.src || a.href || '').replace(/^blob:.*/, '').split(/[?#]/)[0] });
    for (const k of kids) if (Array.isArray(k) && !OUT.test(k[0])) { const name = `${k[0]}.${String((k[1] || {}).class || '').trim().split(/\s+/)[0]}`; seen[name] = (seen[name] || 0) + 1; visit(k, `${at}>${name}:${seen[name]}`); }
  };
  const body = Array.isArray(dom) && (dom[0] === 'body' ? dom : dom.slice(3).find((k) => Array.isArray(k) && k[0] === 'body')); if (body) visit(body, 'body');
  return all;
}
/**
 * The host a page says it is made for (og:url), where that is another one than it was asked from: some sites keep the pages of several hosts in one cache
 * and hand out another host's now and then, with its theme. null = its own, undefined = it does not say.
 */
export function otherHost(dom, url) {
  const find = (n) => { if (!Array.isArray(n)) return null; const a = n[1] || {}; return n[0] === 'meta' && /^og:url$/i.test(a.property || a.name || '') && a.content ? a.content : n.slice(3).reduce((x, k) => x || find(k), null); };
  const bare = (h) => h.replace(/^www\./, ''); try { const said = new URL(find(dom)).host; return bare(said) === bare(new URL(url).host) ? null : said; } catch { return undefined; }
}
const over = (at) => at.slice(0, at.lastIndexOf('>'));
/** Its name for people, and for the same element on another page: "li.share-sum". */
export const nameOf = (at) => at.slice(at.lastIndexOf('>') + 1).replace(/:\d+$/, '').replace(/\.$/, '');
/** Elements with a text of their own that are there at some widths and missing at others, their parent there at all. pages = { width: elementsOf() } → [{ at, there: [widths], away: [widths] }]. */
export function comesAndGoes(pages) {
  const ws = Object.keys(pages); const out = [];
  for (const at of new Set(ws.flatMap((w) => [...pages[w].keys()]))) {
    const there = ws.filter((w) => pages[w].has(at)); if (there.length === ws.length || !ws.every((w) => pages[w].has(over(at))) || !there.some((w) => pages[w].get(at).own)) continue;
    out.push({ at, there: there.map(Number), away: ws.filter((w) => !there.includes(w)).map(Number) });
  }
  return out;
}
/** The widths that show another state than most: { width: [{ at, show }] }, show = what most of them do. No majority: nobody is asked. */
export function minority(found) {
  const out = {}; for (const f of found) if (f.there.length !== f.away.length) { const show = f.there.length > f.away.length; for (const w of show ? f.away : f.there) (out[w] = out[w] || []).push({ at: f.at, show }); }
  return out;
}
/** A new load of the page: 'taken' = it shows what most widths show and is the old one in everything else, 'same' = not that state, 'other' = a text, a file or a link changed too (not a class: scripts set those as they load). */
export function newLoad(old, now, asked) {
  if (!asked.every((x) => now.has(x.at) === x.show)) return 'same';
  const rest = (m) => JSON.stringify([...m].filter(([at]) => !asked.some((x) => at === x.at || at.startsWith(`${x.at}>`))).filter(([, e]) => e.own || e.file).map(([, e]) => [e.own, e.file]));
  return rest(old) === rest(now) ? 'taken' : 'other';
}
