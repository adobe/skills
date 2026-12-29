/* eslint-disable no-restricted-syntax, max-len, object-curly-newline */
/**
 * skills/replica/scripts/picture-size.mjs — which photos look softer from the platform's 750 px copy than on the source, and which of ours still do.
 *
 * The one place for that rule: page-file.mjs says ASK FOR 2000 by it, check-once.mjs looks by it whether ours was loaded large enough, and lists what is
 * not as REPAIR (it fails no page), close-run.mjs names what is still open. A picture here: { nat: "2400x1600" (its own file), box: [x, y, w, h] }.
 */
export const LARGEST = 2000; // px: the widest copy the platform makes
const widthOf = (nat) => Number(String(nat || '').split('x')[0]) || 0;
/** The first picture of a page like this comes at once and stays as it is: a larger copy would be late. */
export const isLarge = (p, width) => !!p.nat && p.box[2] > 0.5 * width && p.box[1] < 900;
/** The source draws its own file at a third of its width or smaller, and not as a small sign or face. */
export const looksSoft = (p) => p.box[2] >= 100 && widthOf(p.nat) >= 3 * p.box[2];

/** The pictures a frozen page shows, in page order: [{ src, alt, nat, box }]. */
export function livePictures({ elements, nodes, dom } = {}) {
  const attrs = {}; const stack = dom ? [dom] : []; while (stack.length) { const n = stack.pop(); if (n[2] >= 0 && n[0] === 'img') attrs[n[2]] = n[1] || {}; for (const k of n.slice(3)) if (Array.isArray(k)) stack.push(k); }
  return Object.entries(nodes || {}).filter(([, n]) => n.nat).map(([i, n]) => { const [, , , , x, y, w, h] = elements.rows[i]; const a = attrs[i] || {}; return { src: a.src || a['data-src'] || (a.srcset || '').trim().split(/[\s,]+/)[0] || '', alt: n.ia || '', nat: n.nat, box: [x, y, w, h] }; });
}

/** In our page: the same of every picture that has a size, `px` = how wide the copy is that was loaded. Loads nothing; waits for what is on its way, `waitMs` at most. */
export async function picturesInPage(waitMs = 1500) {
  const all = []; const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'img') all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document);
  const seen = all.map((e) => ({ e, b: e.getBoundingClientRect() })).filter(({ e, b }) => b.width >= 100 && b.height > 0 && (!e.checkVisibility || e.checkVisibility())); const late = ({ e, b }) => !e.complete && !e.naturalWidth && b.right > 0 && b.left < window.innerWidth;
  for (const end = Date.now() + waitMs; seen.some(late) && Date.now() < end;) await new Promise((r) => { setTimeout(r, 50); }); // eslint-disable-line no-await-in-loop
  return seen.map(({ e, b }) => {
    // with "750w" or "2x" in its srcset the browser gives naturalWidth in another measure: then only the address can say it
    const measured = [...(e.parentElement?.localName === 'picture' ? e.parentElement.querySelectorAll('source') : []), e].some((s) => /\s[\d.]+[wx]\s*(,|$)/.test(s.getAttribute('srcset') || '')); const src = e.currentSrc || e.src;
    const px = !measured ? e.naturalWidth : Number((/[?&]width=(\d+)/.exec(src) || [])[1]) || 0;
    return { src, alt: (e.alt || '').replace(/\s+/g, ' ').trim().slice(0, 60), px, box: [b.x + window.scrollX, b.y + window.scrollY, b.width, b.height] };
  });
}

/**
 * Of one page at one width: the photos that look soft from a 750 px copy on the live page's measure, and that we loaded with fewer pixels than the live
 * page has and fewer than the platform can give. The same photo = the same width and place across, the name and then the height decide.
 * → { first: the first large picture (not ours to change), soft: [{ src, n, ours, shown, live, px }] }, n = the how manieth with this address. Pure.
 */
export function tooFewPixels(live, ours, width) {
  const seen = {}; const nth = new Map(live.map((p) => { seen[p.src] = (seen[p.src] || 0) + 1; return [p, seen[p.src]]; })); const first = live.find((p) => isLarge(p, width)); const free = new Set(ours); const soft = [];
  for (const p of live) {
    const [x, y, w] = p.box; const far = (o) => Math.abs(o.box[1] - y); const other = (o) => Number(o.alt !== p.alt);
    const own = [...free].filter((o) => Math.abs(o.box[2] - w) <= Math.max(4, 0.03 * w) && Math.abs(o.box[0] - x) <= 4 && far(o) <= 200).sort((a, b) => other(a) - other(b) || far(a) - far(b))[0]; if (!own) continue; // eslint-disable-line no-continue
    free.delete(own); if (p !== first && looksSoft(p) && own.px > 0 && own.px < widthOf(p.nat) && own.px < LARGEST && !/\.svg(\?|$)/.test(own.src)) soft.push({ src: p.src, n: nth.get(p), ours: own.src, shown: Math.round(w), live: widthOf(p.nat), px: own.px });
  }
  return { first: first ? { src: first.src, n: nth.get(first) } : null, soft };
}

const short = (u) => { try { const a = new URL(u, 'https://x'); return a.searchParams.get('url') || a.pathname; } catch { return u; } };
/** What is still ours to do on a page, from its record's widths ({ width: { pictures: tooFewPixels } }): one line per photo. The first large picture of one width is left alone at all. Pure. */
export function pictureRepairs(widths = {}) {
  const rows = Object.entries(widths).filter(([, r]) => r.pictures); const one = (x) => `${x.n} ${x.src}`; const firsts = new Set(rows.map(([, r]) => r.pictures.first).filter(Boolean).map(one)); const by = new Map();
  for (const [w, r] of rows) for (const s of r.pictures.soft) if (!firsts.has(one(s))) { const k = `${s.src} ${short(s.ours)}`; if (!by.has(k)) by.set(k, { ...s, at: new Set(), sizes: [] }); by.get(k).at.add(w); by.get(k).sizes.push(s.px); }
  return [...by.values()].map((s) => `photo ${short(s.src)}: ours has ${[...new Set([Math.min(...s.sizes), Math.max(...s.sizes)])].join(' to ')} px, the live page's ${s.live} (at ${[...s.at].join(', ')}). Ask for ${LARGEST} (SKILL.md): ${short(s.ours)}`);
}
