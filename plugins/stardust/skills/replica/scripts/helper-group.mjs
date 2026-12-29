/**
 * replica/helper-group.mjs — which page types helpers build beside the main agent, for check-once.mjs. One agent builds page types one after the
 * other, and what it writes sets the pace: where several large designs have little in common, the last pages wait for all others. Where the site has
 * one design a helper only costs its start. Read from the captured HTML, so it is known as soon as the home page was judged.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { logOf } from './open-work.mjs';
import { features, partsOf, treeOf } from './page-groups.mjs';

export const LARGE = 300; // elements of a page beside header, footer and pop-ups. The largest page of three plain sites had 220, the smallest of three large designs 508
export const ALIKE = 0.6; // two pages share the design from this part of their features on (page-groups.mjs)
export const SAME = 0.75; // from here on two types are built from the same blocks: two helpers would write them twice
export const HELPERS = 3; // side by side, at most

const likeness = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n += 1; return n / (a.size + b.size - n || 1); };
/** What a captured page is made of: { size, features }, or null when it was not saved. */
export function readPage(slug, dir = join('stardust', 'current', 'pages')) {
  const f = join(dir, `${slug}.html`); if (!existsSync(f)) return null; const root = treeOf(readFileSync(f, 'utf8')); return { size: partsOf(root).length, features: new Set(features(root)) };
}
const slugsByType = (rows) => { const by = new Map(); for (const p of rows || []) if (p && p.slug && p.url && p.type && !p.duplicateOf) by.set(p.type, [...(by.get(p.type) || []), p.slug]); return by; };
/**
 * rows = state.json's pages; built = slugs with a document; read = slug → { size, features } | null. A type is large by its first captured page, and new when
 * it is not like a type that is built. With two of them or more every type without a page is in a group: one type, with those built from the same blocks.
 * The large and new ones come first, then what has the most pages. → [[type]], or null: build alone. Pure.
 */
export function helperGroups(rows, built, read) {
  const all = [...slugsByType(rows)].map(([type, slugs]) => { let page = null; for (const s of slugs) { page = read(s); if (page) break; } return { type, n: slugs.length, done: slugs.some((s) => built.includes(s)), page }; });
  const done = all.filter((t) => t.done && t.page); if (!done.length) return null;
  const open = all.filter((t) => !t.done).map((t) => ({ ...t, large: Boolean(t.page) && t.page.size >= LARGE && !done.some((d) => likeness(d.page.features, t.page.features) >= ALIKE) }));
  if (open.filter((t) => t.large).length < 2) return null; const groups = [];
  for (const t of open.sort((a, b) => b.large - a.large || b.n - a.n || (b.page ? b.page.size : 0) - (a.page ? a.page.size : 0))) { const g = t.page && groups.find(([x]) => x.page && likeness(x.page.features, t.page.features) >= SAME); if (g) g.push(t); else groups.push([t]); }
  return groups.length > 1 ? groups.map((g) => g.map((t) => t.type)) : null;
}
/**
 * told = { groups }; hasLog = (group) => a helper has begun with it. A group is open while one of its types has no page and no helper has it: the first one is the main
 * agent's, the next ones are for helpers, HELPERS side by side with those that still build. → { mine: [type], ask: [[type]], later: [[type]] }. Pure.
 */
export function whoBuilds(told, rows, built, hasLog) {
  const by = slugsByType(rows); const pages = (g) => g.flatMap((t) => by.get(t) || []); const groups = ((told || {}).groups || []).filter((g) => pages(g).length);
  const [mine = [], ...rest] = groups.filter((g) => !hasLog(g) && g.some((t) => by.has(t) && !by.get(t).some((s) => built.includes(s))));
  const busy = groups.filter((g) => hasLog(g) && !pages(g).every((s) => built.includes(s))).length; const free = Math.max(0, HELPERS - busy); return { mine, ask: rest.slice(0, free), later: rest.slice(free) };
}
/** Said when the home page was judged, and at every check while a group has nobody: run-bg.mjs ends its wait at such a line. beside = this check judges the home page again: the main agent's own type is built meanwhile. Pure. */
export function helperLine({ mine, ask, later }, rows, beside = false) {
  const by = slugsByType(rows); const name = (g) => { const l = g.flatMap((t) => by.get(t) || []); return `${g.join(', ')} (${l.length} page${l.length > 1 ? 's' : ''}, the first is ${l[0]})`; }; const many = ask.length > 1;
  return `NOW: the designs still to build have little in common. Start ${many ? `${ask.length} helpers, one each for` : 'a helper for'} ${ask.map((g) => `${name(g)} → ${logOf(g)}`).join('; ')}. The first thing a helper does is write that file, in this folder: what it builds, later what it left open. Until it is there these types are named again at every check${later.length ? `. As soon as one has ended, the next: ${later.map((g) => g.join(', ')).join('; ')}` : ''}. You build ${name(mine)}, after what the home page needs. A helper writes its own blocks and documents; what it needs changed in shared styles, shared blocks, header or footer it asks you for${beside ? `. While this check runs begin with ${mine[0]}: its own blocks and documents only` : ''}`;
}
/** With the home page's NEXT line, while a group still has nobody at the end of the check. → a sentence, or ''. Pure. */
export const helperMissing = ({ ask }) => (ask.length ? `. No helper has begun with ${ask.map((g) => g.join(', ')).join('; ')}: start ${ask.length > 1 ? 'them' : 'it'} first` : '');
