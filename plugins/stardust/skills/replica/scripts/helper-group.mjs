/**
 * replica/helper-group.mjs — which page types a helper builds beside the main agent, for check-once.mjs. One agent builds page types one after
 * the other, and what it writes sets the pace: where several large designs have little in common, the last pages wait for all others. Where the
 * site has one design a helper only costs its start. Read from the captured HTML, so it is known before the first check.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { features, partsOf, treeOf } from './page-groups.mjs';

export const LARGE = 300; // elements of a page beside header, footer and pop-ups. The largest page of three plain sites had 220, the smallest of three large designs 508
export const ALIKE = 0.6; // two pages share the design from this part of their features on (page-groups.mjs)

export const HELPERS = 1; // at most, until a run has shown what a second one saves

const likeness = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n += 1; return n / (a.size + b.size - n || 1); };
/** What a captured page is made of: { size, features }, or null when it was not saved. */
export function readPage(slug, dir = join('stardust', 'current', 'pages')) {
  const f = join(dir, `${slug}.html`); if (!existsSync(f)) return null; const root = treeOf(readFileSync(f, 'utf8')); return { size: partsOf(root).length, features: new Set(features(root)) };
}
/**
 * rows = state.json's pages; built = slugs with a document; read = slug → { size, features } | null. A type is large by its first captured page, and new when
 * it is not like a type that is built. With two of them or more: the one with the most pages stays with the main agent, of three or more also the one most
 * like it; the next one is for a helper, with the small types that are open too. What is beyond HELPERS stays with the main agent: every open type has somebody. → { mine: [type], helpers: [[type]], pages: { type: n } } or null. Pure.
 */
export function helperGroups(rows, built, read) {
  const by = new Map(); for (const p of rows || []) if (p && p.slug && p.url && p.type && !p.duplicateOf) by.set(p.type, [...(by.get(p.type) || []), p.slug]);
  const all = [...by].map(([type, slugs]) => { let page = null; for (const s of slugs) { page = read(s); if (page) break; } return { type, n: slugs.length, done: slugs.some((s) => built.includes(s)), page }; });
  const done = all.filter((t) => t.done && t.page); const open = all.filter((t) => !t.done); if (!done.length) return null;
  const large = open.filter((t) => t.page && t.page.size >= LARGE && !done.some((d) => likeness(d.page.features, t.page.features) >= ALIKE)).sort((a, b) => b.n - a.n || b.page.size - a.page.size);
  if (large.length < 2) return null; const [first, ...rest] = large; const mine = [first];
  if (rest.length > 1) { rest.sort((a, b) => likeness(first.page.features, b.page.features) - likeness(first.page.features, a.page.features)); mine.push(rest.shift()); }
  mine.push(...rest.splice(HELPERS)); const helpers = rest.map((t) => [t.type]); helpers[0].push(...open.filter((t) => !large.includes(t)).map((t) => t.type));
  return { mine: mine.map((t) => t.type), helpers, pages: Object.fromEntries(open.map((t) => [t.type, t.n])) };
}
/** Said once, as the check of the home page starts: run-bg.mjs ends its wait at such a line. again = the home page was judged before: its first own type is built beside this check. Pure. */
export function helperLine({ mine, helpers, pages }, again = false) {
  const n = (l) => l.reduce((k, t) => k + pages[t], 0); const name = (l) => `${l.join(', ')} (${n(l)} page${n(l) > 1 ? 's' : ''})`;
  return `NOW: ${mine.length + helpers.length} large designs with little in common are still to build. Start ${helpers.length > 1 ? `${helpers.length} helpers` : 'one helper'} now, beside this check: ${helpers.map(name).join('; ')}. You build all the others yourself, after what the home page needs: ${name(mine)}. A helper writes its own blocks and documents; what it needs changed in shared styles, shared blocks, header or footer it asks you for${again ? `. While this check runs begin with ${mine[0]}: its own blocks and documents only` : ''}`;
}
/** With the home page's NEXT line, while none of a helper's types has a page. told = what helperGroups gave. → a sentence, or ''. Pure. */
export function helperMissing(told, rows, built) {
  const has = (type) => (rows || []).some((p) => p && p.type === type && built.includes(p.slug)); const open = ((told || {}).helpers || []).filter((h) => !h.some(has));
  return open.length ? `. Is a helper on ${open.map((h) => h.join(', ')).join('; ')}? If not, start it first` : '';
}
