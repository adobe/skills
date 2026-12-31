/* eslint-disable max-len, no-restricted-syntax */
/**
 * first-picture.mjs — does the largest picture of the first screen come with the page's first step, or behind the scripts, styles and other pictures?
 * The platform marks only the first <img> of the first section as urgent (loading="eager", in aem.js) and shows that section when it has come. Where that
 * section is a bar or a text, the large picture stays "lazy" and stands in line: up to 4 s on a slow line (1.6 Mbit/s, measured). Behind a small picture in
 * the first section it waits 0.3 s: not named. Names, fails nothing. Not seen: a film's or a background's picture, and one that had not come when the page
 * was read. Imported by check-once.mjs and close-run.mjs.
 */
export const FIRST_WIDTHS = [1440, 360]; // where a visitor's desktop and phone stand: the other widths say the same

/** In our page, loaded and read: the picture that covers most of the first window, from 40,000 px² → { late, in, section } | null. Loads nothing and waits for nothing. */
export function firstInPage(height = 900) {
  const seen = (e) => { const r = e.getBoundingClientRect(); const top = r.top + window.scrollY; return Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(top + r.height, height) - Math.max(top, 0)); };
  let best = null; for (const e of document.querySelectorAll('main img')) { const n = e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? seen(e) : 0; if (n >= 40000 && n > (best ? best.n : 0)) best = { e, n }; }
  if (!best) return null; const { e } = best; const section = e.closest('.section'); const block = e.closest('.block');
  const at = section ? [...document.querySelectorAll('main .section')].indexOf(section) + 1 : 0;
  return { late: at !== 1 && e.getAttribute('loading') !== 'eager', in: block ? `.${block.classList[0]}` : 'plain content', section: at };
}
/** rows: the check's records ({ slug, widths: { width: { first } } }) → one line for all pages whose picture waits, or none. Pure. */
export function firstRepairs(rows) {
  const open = rows.map((r) => ({ slug: r.slug, f: Object.values(r.widths || {}).map((x) => x.first).find((x) => x && x.late) })).filter((x) => x.f); if (!open.length) return [];
  const names = open.map((x) => x.slug); const at = [...new Set(open.map((x) => `${x.f.in}${x.f.section ? `, section ${x.f.section}` : ''}`))];
  return [`${names.length > 1 ? `${names.length} pages (${names.slice(0, 3).join(', ')}${names.length > 3 ? ', …' : ''})` : names[0]} — first picture: the largest one of the first screen is loaded behind scripts and other pictures (${at.slice(0, 3).join('; ')}${at.length > 3 ? '; …' : ''}). Mark it at the end of decorateMain, as replica/SKILL.md says under "Platform facts"`];
}
