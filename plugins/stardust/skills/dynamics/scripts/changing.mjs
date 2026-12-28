/* eslint-disable no-restricted-syntax, max-len, object-curly-newline */
/**
 * changing.mjs — numbers the live page changes by itself, found in the looks check-once has frozen, one load per width (dynamics-check --require-operated).
 * The same text with other digits at another width = the number is not the page's own text: a share count, "6 of 7 available". So is an element that
 * holds a number in one look and nothing in another, and a counter with one element per digit. A bare position ("1 / 5") goes by the width and is left out. Missed: a number that was the same in all looks, and what changes by the day (a price, a date): the person who types it has to know.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const NUMBER = /\d[\d.,:]*/g; const clean = (t) => String(t).replace(/\s+/g, ' ').trim();
function textsOf(node, out = new Set()) {
  if (Array.isArray(node)) node.forEach((x) => textsOf(x, out));
  else if (node && typeof node === 'object') for (const [k, v] of Object.entries(node)) if (typeof v !== 'string') textsOf(v, out); else if (['text', 'own', 'vt'].includes(k) && v.length < 200 && /\d/.test(v)) out.add(clean(v));
  return out;
}
const POSITION = /^\d{1,2} ?[^\d\s.,:]{1,3} ?\d{1,2}$/; // "1 / 5", "2 of 3": how many a carousel shows is the layout's
/** Numbers with one element per character, as counters have them, put together: "1.774%". The links 1 2 3 of a pager are none. */
function spelled(look) {
  const out = []; const own = (n) => (n[2] >= 0 ? clean(look.nodes?.[n[2]]?.own || '') : '');
  const walk = (n) => { if (!Array.isArray(n)) return; const kids = n.slice(3).filter(Array.isArray); const l = kids.map(own).filter(Boolean); const t = l.join(''); kids.forEach(walk); if (l.length > 2 && l.every((x) => x.length === 1) && /\d.*\d/.test(t) && !'1234567890'.startsWith(t)) out.push(t); };
  walk(look.dom); return out;
}
/** Elements that hold nothing but a number of two digits or more in one look, and in another are empty or missing beside the same parent. One digit is left to moving drawings. */
function comeAndGo(looks) {
  const at = looks.map((look) => {
    const m = new Map(); const walk = (n, path) => { if (!Array.isArray(n)) return; const [tag, attrs, i, ...kids] = n; const p = `${path}>${tag}.${String(attrs?.class || '').split(/\s+/)[0]}`; m.set(p, [...(m.get(p) || []), i >= 0 ? clean(look.nodes?.[i]?.own || '') : null]); kids.forEach((k) => walk(k, p)); };
    walk(look.dom, ''); return m;
  });
  const bare = (t) => !!t && /^[\d.,]+ ?[km+%]?$/i.test(t) && t.replace(/\D/g, '').length > 1; const out = [];
  for (const p of new Set(at.flatMap((m) => [...m.keys()]))) {
    const v = at.map((m) => m.get(p) || []); const numbers = v.flat().filter(bare); // a hidden element (null) says nothing: it can be there for another width
    if (numbers.length && v.every((l) => l.length < 2) && v.some((l) => !l.length || l[0] === '') && at.every((m) => m.has(p.slice(0, p.lastIndexOf('>'))))) out.push([...new Set(numbers)]);
  }
  return out;
}
/** looks: one snapshot per width. → the values each changing text had, [['105', '142'], …]; of texts inside each other the shortest; a number that comes and goes has one or more. Pure. */
export function changing(looks) {
  const seen = new Map(); // text without its digits → per look, what stood there
  looks.forEach((look, i) => { for (const [t, own] of [...[...textsOf(look)].map((x) => [x, '']), ...[...new Set(spelled(look))].map((x) => [x, 'counter'])]) if (!POSITION.test(t)) { const k = own || t.toLowerCase().replace(NUMBER, '#'); const by = seen.get(k) || seen.set(k, new Map()).get(k); by.set(i, [...(by.get(i) || []), t]); } });
  const hits = [...seen].filter(([, by]) => by.size > 1 && [...by.values()].every((l) => l.length === 1) && new Set([...by.values()].flat().map((t) => t.toLowerCase())).size > 1);
  const found = hits.filter(([k]) => !hits.some(([x]) => x !== k && k.includes(x))).map(([, by]) => [...new Set([...by.values()].flat())]);
  return [...found, ...comeAndGo(looks).filter((l) => !found.some((f) => f.some((t) => l.includes(t))))];
}
/** A number that differs by width on purpose ("Slide 1 of 5"): it does not get old. */
export const byWidth = (f) => f.why === 'by width';
/** The frozen looks of one page, at every width it has. */
export function looksOf(gates, slug) {
  if (!existsSync(gates)) return [];
  const own = new RegExp(`^${slug.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}-(\\d+)$`); const width = (d) => Number((d.match(/^all-(\d+)$/) || d.match(own) || [])[1]);
  const dirs = readdirSync(gates).filter(width).sort((a, b) => width(a) - width(b)).map((d) => (d.startsWith('all-') && !own.test(d) ? join(gates, d, slug) : join(gates, d)));
  return dirs.map((d) => join(d, 'live-snapshot.json')).filter((f) => existsSync(f)).map((f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } }).filter(Boolean);
}
/**
 * pages: [{ path, values: changing(…), html: our document as served }]. A number is accounted for when `fixed` names it for this page, with its source or with why: 'by width' (the page's own text, another number at another width), or when a feature used on this
 * page brings it (updates.here is an address) and our document does not have it as text. → one row per page. Pure.
 */
export function judgeChanging({ pages, features = [], fixed = [] }) {
  return pages.filter((p) => p.values.length).map(({ path, values, html = '' }) => {
    const written = fixed.filter((f) => [f.on].flat().includes(path) && f.value && (f.source || byWidth(f))); const text = clean(html.replace(/<script[\s\S]*?<\/script>/gi, ' ').replace(/<[^>]+>/g, '\n').replace(/[^\S\n]+/g, ' ')).toLowerCase();
    const brought = features.some((f) => f.updates?.here && !/^(nobody|author)$/i.test(f.updates.here) && (f.checks || []).some((c) => [c.path, ...(c.paths || [])].includes(path)));
    const same = (f, l) => { const v = clean(f.value).toLowerCase(); const shape = (t) => t.toLowerCase().replace(NUMBER, '#'); return l.some((t) => t.toLowerCase().includes(v) || shape(t) === shape(v)); };
    const open = values.filter((l) => !written.some((f) => same(f, l)) && !(brought && !l.some((t) => text.includes(t.toLowerCase()))));
    return { feature: 'numbers that change', type: 'changing-number', path, pass: !open.length, detail: open.length ? `${path}: the live page changes ${open.slice(0, 4).map((l) => (l.length > 1 ? l.slice(0, 3).map((t) => `"${t.slice(0, 60)}"`).join(' / ') : `"${l[0]}", at other loads nothing`)).join('; ')}. Load it, or write it down in parity.json: fixed [{ value, on, source }], or { value, on, why: "by width" } when it is the page's own text and the same at every load of one width` : `${path}: ${values.length} changing number(s) loaded or named in \`fixed\`` };
  });
}
