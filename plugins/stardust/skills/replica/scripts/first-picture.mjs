/* eslint-disable max-len, no-restricted-syntax */
/**
 * first-picture.mjs — does the largest picture of the first screen come with the page's first step, or behind the scripts, styles and other pictures?
 * The platform marks only the first <img> of the first section as urgent (loading="eager", in aem.js) and shows that section when it has come. Where that
 * section is a bar or a text, the large picture stays "lazy" and stands in line: up to 4 s on a slow line (1.6 Mbit/s, measured). Behind a small picture in
 * the first section it waits 0.3 s: not named. Nor is one on a phone's width: there it comes no sooner for it (three builds measured), and what stands under it later. Named too, from the order in which our page asked for its files: what was asked for before that picture and is
 * not needed for it (a file scripts.js imports: a round trip on every page; fonts; the menu, unless the picture stands further down and the menu starts beside it), a film that was asked for before the picture had come,
 * a first section whose words stand beside its picture and are kept hidden until it has come (the platform's own `loadSection(…, waitForFirstImage)`: up to 2 s on a slow line),
 * and a second copy of the same picture, as a film's `poster` made from the picture's address asks for. Names, fails nothing. Not seen: a film's or a background's picture, and one that had not come when the page
 * was read. Imported by check-once.mjs and close-run.mjs.
 */
export const FIRST_WIDTHS = [1440, 360]; // where a visitor's desktop and phone stand: the other widths say the same

/** In our page, loaded and read: the picture that covers most of the first window, from 40,000 px² → { late, in, section, waits?: true, ahead?: [path], film?: path, twice?: path } | null. `waits` also without a large picture: a small one keeps the words back just as long. Asks only for scripts.js, which the page has. */
export async function firstInPage(height = 900) {
  const seen = (e) => { const r = e.getBoundingClientRect(); const top = r.top + window.scrollY; return Math.max(0, Math.min(r.right, window.innerWidth) - Math.max(r.left, 0)) * Math.max(0, Math.min(top + r.height, height) - Math.max(top, 0)); };
  let best = null; for (const e of document.querySelectorAll('main img')) { const n = e.checkVisibility({ opacityProperty: true, visibilityProperty: true }) ? seen(e) : 0; if (n >= 40000 && n > (best ? best.n : 0)) best = { e, n }; }
  const lead1 = document.querySelector('main .section'); const pics = lead1 ? [...lead1.querySelectorAll('img')].map((e) => e.getBoundingClientRect()) : []; const on = (r) => pics.some((p) => r.right > p.left && r.left < p.right && r.bottom > p.top && r.top < p.bottom);
  const words = pics.length && pics[0].height ? [...lead1.querySelectorAll(':is(h1, h2, h3, p, li):not(:has(img))')].filter((e) => e.textContent.trim()) : []; const beside1 = words.some((e) => seen(e) > 0) && !words.some((e) => on(e.getBoundingClientRect())); // the same question as firstPicture() in replica/SKILL.md asks
  const own1 = beside1 && document.querySelector('script[src*="/scripts/scripts.js"]'); const waits = own1 && /loadSection\([^;{}]*\bwaitForFirstImage\s*\)/.test(await fetch(own1.src, { cache: 'force-cache' }).then((x) => x.text()).catch(() => '')) ? { waits: true } : {};
  if (!best) return waits.waits ? { late: false, in: 'plain content', section: 1, waits: true } : null; const { e } = best; const section = e.closest('.section'); const block = e.closest('.block');
  const at = section ? [...document.querySelectorAll('main .section')].indexOf(section) + 1 : 0;
  const lead = section && section.querySelector('img'); const l = lead && lead.getBoundingClientRect(); const urgent = [e, l && l.width * l.height >= 40000 ? lead : null].some((x) => x && x.getAttribute('loading') === 'eager'); // a large first picture stands for its section: a card beside the largest one comes at the same moment. A small one doesn't
  const first = { late: at !== 1 && !urgent && window.innerWidth >= 900, in: block ? `.${block.classList[0]}` : 'plain content', section: at, ...waits };
  const asked = performance.getEntriesByType('resource'); const own = asked.find((x) => x.name === e.currentSrc); if (!own) return first;
  const path = (u) => { const { host, pathname } = new URL(u); return `${host === window.location.host ? '' : host}${pathname}`; }; const FILM = /\.(mp4|webm|mov|m4v|m3u8)$/i; const same = path(own.name);
  const blocks = [...document.querySelectorAll('main .section')].slice(0, Math.max(1, at)).flatMap((x) => [...x.querySelectorAll('.block')].map((b) => b.classList[0])); // up to its section: the page shows them in turn
  const needed = (f) => /^\/scripts\/(aem|scripts)\.js$|^\/styles\/styles\.css$/.test(f) || blocks.some((b) => f.startsWith(`/blocks/${b}/`)); const code = (f) => /\.(m?js|css|json|html)$/i.test(f);
  const end = (is) => { const l = asked.filter((x) => is(path(x.name))).map((x) => x.responseEnd); return l.length ? Math.min(...l) : null; };
  const trip = end((f) => f === '/scripts/scripts.js') || 0; const block1 = end((f) => blocks.some((b) => f === `/blocks/${b}/${b}.js`)); // before the first: linked in the page's head, no trip of its own. After the second: what the block itself imports
  const late = (f) => /^\/blocks\/(header|footer|fragment)\/|\/(nav|footer)(\.plain\.html)?$|\/fonts\.css$/.test(f); const menu = (f) => /^\/blocks\/(header|fragment)\/|\/nav(\.plain\.html)?$/.test(f); // the menu may start beside a picture further down
  const phone = at > 1 && window.innerWidth < 900; // there what comes further down is asked for beside it, and that costs nothing: scripts.js is the same file as on the wide screen
  const ahead = phone ? [] : [...new Set(asked.filter((x) => x.startTime < own.startTime && x.startTime >= trip).map((x) => ({ f: path(x.name), t: x.startTime })).filter(({ f, t }) => code(f) && !needed(f) && !(at > 1 && menu(f)) && (late(f) || block1 === null || t < block1)).map(({ f }) => f))].slice(0, 6);
  const beside = asked.filter((x) => x !== own && x.startTime < own.responseEnd).map((x) => path(x.name)); const film = beside.find((f) => FILM.test(f)); const twice = beside.find((f) => f === same);
  return { ...first, ...(ahead.length ? { ahead } : {}), ...(film ? { film } : {}), ...(twice ? { twice } : {}) };
}
/** rows: the check's records ({ slug, widths: { width: { first } } }) → one line for all pages whose picture waits, or none. Pure. */
export function firstRepairs(rows) {
  const found = (is) => rows.map((r) => ({ slug: r.slug, f: Object.values(r.widths || {}).map((x) => x.first).find((x) => x && is(x)) })).filter((x) => x.f); const some = (l, n = 3, by = ', ') => `${l.slice(0, n).join(by)}${l.length > n ? `${by}…` : ''}`;
  const who = (l) => (l.length > 1 ? `${l.length} pages (${some(l.map((x) => x.slug))})` : l[0].slug); const each = (l, of) => some([...new Set(l.flatMap(of))], 4, '; '); const out = []; const say = (is, line) => { const l = found(is); if (l.length) out.push(`${who(l)} — first picture: ${line(l)}`); };
  say((f) => f.late, (l) => `the largest one of the first screen is loaded behind scripts and other pictures (${each(l, (x) => [`${x.f.in}${x.f.section ? `, section ${x.f.section}` : ''}`])}). Load the sections up to it first, as replica/SKILL.md says under "Platform facts"`);
  say((f) => f.waits, () => 'the words of the first section stand beside it and stay hidden until it has come, up to 2 s on a slow line. In loadEager, put the lines of replica/SKILL.md ("What a visitor sees first") in place of loadSection(…, waitForFirstImage)');
  say((f) => !f.late && f.ahead, (l) => `these are asked for before it, and it waits for them: ${each(l, (x) => x.f.ahead)}. What scripts.js imports has to come before the page shows anything: write the few lines it needs into it, import the rest where it is used. Fonts and all else come after the picture; the menu too, or beside it where the picture is not in the first section`);
  say((f) => f.film, (l) => `a film is asked for before it has come, and both share the line: ${each(l, (x) => [x.f.film])}. Give the film its address when the picture is there`);
  say((f) => f.twice, (l) => `it is loaded twice, in two sizes: ${each(l, (x) => [x.f.twice])}. A film needs no \`poster\` where the picture itself stands under it`);
  return out;
}
