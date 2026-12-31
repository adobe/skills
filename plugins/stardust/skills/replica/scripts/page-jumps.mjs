/* eslint-disable max-len, no-restricted-syntax */
/**
 * page-jumps.mjs — does our page stand still while it comes? Two causes that a picture of the finished page doesn't show:
 *   - the header takes its height only when it has come itself, after the first section: the whole page moves by it. Read from the finished page: where the first
 *     section stands with the header's own style and content, and where without them, as a visitor sees it before they come. The speed of the line plays no part in it;
 *   - a section that shows while one before it is still hidden: it stands too far up, and what comes before it pushes it down. The platform hides every section until its
 *     turn; a fragment's finished sections put in place of a whole section don't wait for it. Seen in the load itself: a section that waited for its turn was changed for
 *     sections that show, or one was painted in the first window before its turn (then it is said where). The first doesn't depend on the line's speed either.
 * Names, fails nothing. Not seen: a height that the header's script writes onto the header itself, any other movement,
 * as by a font or a picture without a height. Imported by check-once.mjs, close-run.mjs and stitch-shot.mjs.
 */
export const LEAST = 20; // px: less than a line of text, nobody sees it move

/** Before our page's own scripts: notes each section that shows although its turn has not come. A function to be put into the page; without a timer: the check waits until a page has none. */
export function watchSections() {
  if (window !== window.top) return; const early = new Map(); window.__sdEarly = early; let asked = false;
  const sections = () => [...(document.querySelector('main') || { children: [] }).children].filter((e) => e.classList.contains('section')); const hidden = (e) => e.style.display === 'none';
  const list = () => { const l = sections(); const i = l.findIndex((e) => hidden(e) && e.dataset.sectionStatus !== 'loaded'); return i < 0 || !document.body.classList.contains('appear') ? [] : l.slice(i + 1).filter((e) => !hidden(e) && !(early.get(e) || {}).t); };
  const paint = () => { asked = false; for (const e of list()) { const r = e.getBoundingClientRect(); if (r.height && r.bottom > 0 && r.top < window.innerHeight) early.set(e, { y: Math.round(r.top + window.scrollY), t: Math.round(performance.now()) }); } };
  const waited = (e) => e.nodeType === 1 && e.classList.contains('section') && hidden(e) && (e.dataset.sectionStatus || 'initialized') === 'initialized'; // the platform's word for: not its turn yet
  const o = new MutationObserver((l) => { for (const m of l) if (m.target.localName === 'main' && [...m.removedNodes].some(waited)) for (const e of m.addedNodes) if (e.nodeType === 1 && e.classList.contains('section') && !hidden(e)) early.set(e, {});
    if (!asked && list().length) { asked = true; requestAnimationFrame(paint); } if (document.readyState === 'complete') { const all = sections(); if (all.length && all.every((e) => e.dataset.sectionStatus === 'loaded')) o.disconnect(); } }); o.observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ['style', 'class', 'data-section-status'] });
}
/** In our page, when all else was read: → { head?: [px without, px with], early?: [{ what, to, y?, t? }] } | null. */
export function jumpsInPage(least) {
  const first = [...document.querySelectorAll('main > .section')].find((e) => e.getBoundingClientRect().height); const at = (e) => Math.round(e.getBoundingClientRect().top - document.documentElement.getBoundingClientRect().top); const out = {};
  const head = document.querySelector('body > header'); if (first && head && head.children.length) {
    const early = (href) => performance.getEntriesByName(href).some((x) => x.renderBlockingStatus === 'blocking'); // linked in the page's head: there before anything shows
    const late = [...document.styleSheets].filter((s) => s.href && /\/blocks\/header\/[^/]*\.css$/.test(new URL(s.href).pathname) && !s.disabled && !early(s.href)); const to = at(first);
    const still = document.createElement('style'); still.textContent = '*, ::before, ::after { transition: none !important; }'; const bare = document.createElement('style'); bare.textContent = 'body > header > * { display: none !important; }';
    document.head.append(still, bare); late.forEach((s) => { s.disabled = true; }); const from = at(first); late.forEach((s) => { s.disabled = false; }); bare.remove(); at(first); still.remove(); // all in one go: nothing of it is painted
    if (Math.abs(to - from) >= least) out.head = [from, to];
  }
  const name = (e) => { const b = e.querySelector('.block'); const h = e.querySelector('h1, h2, h3'); return `${b ? `.${b.classList[0]}` : 'plain content'}${h && h.textContent.trim() ? ` "${h.textContent.trim().replace(/\s+/g, ' ').slice(0, 40)}"` : ''}`; };
  const l = [...(window.__sdEarly || [])].filter(([e]) => e.isConnected).map(([e, x]) => ({ what: name(e), ...x, to: at(e) })).filter((x) => x.y === undefined || Math.abs(x.to - x.y) >= least); if (l.length) out.early = l;
  return out.head || out.early ? out : null;
}
/** rows: the check's records ({ slug, widths: { width: { jumps } } }) → a line for the header and one for the sections, for all pages together. Pure. */
export function jumpRepairs(rows) {
  const out = []; const who = (l) => (l.length > 1 ? `${l.length} pages (${l.slice(0, 3).map((x) => x.slug).join(', ')}${l.length > 3 ? ', …' : ''})` : l[0].slug); const of = (is) => rows.map((r) => ({ slug: r.slug, w: Object.entries(r.widths || {}).filter(([, x]) => x.jumps && is(x.jumps)).map(([w, x]) => [w, x.jumps]) })).filter((x) => x.w.length);
  const heads = new Map(); for (const x of of((j) => j.head)) { const said = x.w.map(([w, j]) => `${Math.abs(j.head[1] - j.head[0])} px ${j.head[1] > j.head[0] ? 'down' : 'up'} at ${w}`).join(', '); heads.set(said, [...(heads.get(said) || []), x]); }
  for (const [said, l] of [...heads].sort((p, q) => q[1].length - p[1].length).slice(0, 3)) out.push(`${who(l)} — jumps while it loads: when the header comes, everything below it moves ${said}. Its height, also the 0 where it lies over a picture, belongs into styles/styles.css for each width: header.css comes after the first section`);
  const early = of((j) => j.early); if (early.length) { const all = early.flatMap((x) => x.w.flatMap(([w, j]) => j.early.map((e) => ({ ...e, w })))); const by = [...new Map(all.sort((p, q) => (p.t ? 1 : 0) - (q.t ? 1 : 0)).map((e) => [e.what, e])).values()]; out.push(`${who(early)} — jumps while it loads: a section doesn't wait for its turn: on a slow line it stands too far up, until those before it push it down: ${by.slice(0, 3).map((e) => `${e.what}, its place is y ${e.to}${e.t ? `, it stood at ${e.y} after ${(e.t / 1000).toFixed(1)} s` : ''} (${e.w} px)`).join('; ')}${by.length > 3 ? '; …' : ''}. A fragment put in place of a whole section does that: let the fragment block do it (replica/SKILL.md, "Nothing moves while a page loads")`); }
  return out;
}
