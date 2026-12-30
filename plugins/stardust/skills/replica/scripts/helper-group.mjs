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
const pagesOf = (g, rows) => { const by = slugsByType(rows); return g.flatMap((t) => by.get(t) || []); };
const named = (g, rows) => { const n = pagesOf(g, rows).length; return `${g.join(', ')} (${n} page${n > 1 ? 's' : ''}${g.length > 1 ? ', built from the same blocks' : ''})`; };
/** What a helper is given, whole: written to `<type>.task.md` before the line names it. dir = the scripts of the run, host = where ours is served. Pure. */
export function taskText(g, rows, { dir, host }) {
  const slugs = pagesOf(g, rows); const url = new Map((rows || []).map((p) => [p.slug, p.url])); const log = logOf(g); const list = slugs.join(' ');
  return `# Your task: the page type${g.length > 1 ? 's' : ''} ${g.join(', ')}

You build these pages of a site that moves to AEM Edge Delivery and keeps its design. The main agent works beside you in this same folder: stay in it, no copy, no worktree.

1. Before you read anything else, run this. Until that file is there you count as not begun, and 40 minutes after its time too, while one of your page types has no page:

       printf 'helper: %s\\nbegun: %s\\npages: %s\\n' '${g[0]}' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" '${slugs.join(', ')}' > ${log}

2. Your pages:
${slugs.map((x) => `   - ${x} ${url.get(x)}`).join('\n')}
3. Read \`stardust/blocks.md\` and the page file of the first page of each type, \`stardust/replica/page-files/<slug>.md\`, a long one part by part. One that is missing: \`node ${dir}/page-file.mjs ${list}\`. Not the captured pages.
4. Write your own blocks and documents, one importer for all pages of a type. Shared styles, shared blocks, header and footer belong to the main agent: write into ${log} what you need changed there, and go on.
5. Commit your own files only, push, publish your documents${host ? ` (\`${host}\`)` : ''}. Then compare once, all pages in one call, repair and publish again: \`node ${dir}/page-file.mjs off ${list} ${host || '<our host>'}\`. It waits its turn when others compare: give the command 10 minutes. Open no other browser and start no check: the main agent runs them.
6. Add one line for each page to ${log}: what you left open, and why. Then you are done.
`;
}
/** Said when the home page was judged, and at every check while a group has nobody: run-bg.mjs ends its wait at such a line. beside = this check judges the home page again: the main agent's own type is built meanwhile. Pure. */
export function helperLine({ mine, ask, later }, rows, beside = false) {
  const many = ask.length > 1;
  return `NOW: the designs still to build have little in common. Start ${many ? `${ask.length} helpers` : 'a helper'} in your next step, beside the repairs of the home page. ${many ? 'The task of each' : 'Its task'} is written, give it as it is ("Do what <file> says"): ${ask.map((g) => `${logOf(g, 'task.md')} for ${named(g, rows)}`).join('; ')}. A helper counts from the file it writes first, for 40 minutes${later.length ? `. As soon as one has ended, the next: ${later.map((g) => named(g, rows)).join('; ')}` : ''}. You build ${named(mine, rows)}, after what the home page needs${beside ? `. While this check runs begin with ${mine[0]}: its own blocks and documents only` : ''}`;
}
/** In the last line of a check, the one a run reads in any case, while a group still has nobody. → a sentence, or ''. Pure. */
export const helperMissing = ({ ask }) => (ask.length ? `In the same step start ${ask.length > 1 ? `${ask.length} helpers, one each` : 'a helper'} with "Do what <file> says": ${ask.map((g) => logOf(g, 'task.md')).join(', ')}. None has begun` : '');
