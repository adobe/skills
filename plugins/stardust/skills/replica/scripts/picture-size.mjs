/* eslint-disable no-restricted-syntax, max-len, object-curly-newline, no-nested-ternary */
import { existsSync, readFileSync } from 'node:fs';
/**
 * skills/replica/scripts/picture-size.mjs — which photos look softer from the platform's 750 px copy than on the source, and which of ours still do.
 *
 * The one place for that rule: page-file.mjs says ASK FOR <width> by it, check-once.mjs looks by it whether ours was loaded large enough, and lists what is
 * not as REPAIR (it fails no page), and the photos from a file much wider than there (wideRepairs), close-run.mjs names what is still open. And which pictures are drawn from another copy than on the live page, wider or
 * narrower, or cut at another place: a hint beside the percentage of a page that fails (copyHint). And whether ours are a part of a pixel higher or lower (heightHint). A picture here: { nat: "2400x1600" (its own file), box: [x, y, w, h] }.
 */
export const LARGEST = 2000; // px: the widest copy the platform makes
const widthOf = (nat) => Number(String(nat || '').split('x')[0]) || 0;
/** The source draws its own file at a third of its width or smaller, and not as a small sign or face. */
/** How wide a copy to ask for in a window of `width`: as wide as the file the live page loads, the first large picture included, and LARGEST where that is wider. A wider one is shrunk by the browser, and every edge in it is another. Measured on ten pages: with live's width five page × widths went under 1 %, none got worse. */
export const askFor = (live, width = SMALL_WINDOW) => Math.min(live, width < SMALL_WINDOW ? ENOUGH : LARGEST);
/** Below a window of 600 px, where the platform's own copy is 750, no wider one than ENOUGH: fifteen photos of 1400 px and more in a place of 330 differ from the live page's file by 0.1 % drawn from 1200 or 2000, on a screen three times as fine by 0.5 and 0.1 (from 750 by 2.1), and 2000 is twice as heavy. */
const SMALL_WINDOW = 600; const ENOUGH = 1200;
export const looksSoft = (p) => p.box[2] >= 100 && widthOf(p.nat) >= 3 * p.box[2];

const nameIn = (u) => String(u || '').split('/').pop();
/** How wide the file is that the live page loaded, where the browser does not say it: with "768w" in the srcset it calls the file as wide as its place. The srcset entry with that name, else the address, else null. Pure. */
export function fileWidth(loaded, srcsets, nat) {
  for (const s of srcsets.filter(Boolean)) for (const [, u, n, unit] of s.matchAll(/(\S+)\s+([\d.]+)([wx])(?=\s*(?:,|$))/g)) if (nameIn(u) === loaded) return unit === 'w' ? Number(n) : Math.round(widthOf(nat) * Number(n));
  return srcsets.some((s) => /\s[\d.]+[wx]\s*(,|$)/.test(s || '')) ? Number((/[?&](?:w|wid|width)=(\d+)/.exec(loaded) || /-(\d+)x\d+\.\w+$/.exec(loaded) || [])[1]) || null : null; // a long srcset is cut in the record
}
/** The whole address of the copy that was loaded, of which the record has the name: from the lists of copies, else beside the picture's own file. null = it cannot be told. Pure. */
function addressOf(name, src, srcsets) {
  for (const s of srcsets.filter(Boolean)) for (const [u] of s.matchAll(/[^\s,]\S*/g)) if (nameIn(u) === name) return u; const stem = nameIn(src).replace(/\.\w+$/, '');
  return nameIn(src) === name ? src : stem && !/[?=&]/.test(stem) && name.startsWith(stem) ? `${src.slice(0, src.lastIndexOf('/') + 1)}${name}` : null;
}
const CUT = 512; // characters: the record keeps no more of a list of copies, the saved page has all of it
const lists = new Map();
/** The long lists of copies in the saved page of the source, for livePictures. Read once per page; [] where it is not saved. */
export function savedLists(slug) {
  if (!lists.has(slug)) { const f = `stardust/current/pages/${slug}.html`; const plain = (t) => t.replace(/&quot;/g, '"').replace(/&#(?:39|x27);/g, "'").replace(/&amp;/g, '&'); lists.set(slug, existsSync(f) ? [...new Set([...readFileSync(f, 'utf8').matchAll(/srcset\s*=\s*(?:"([^"]{512,})"|'([^']{512,})')/gi)].map((m) => plain(m[1] || m[2])))] : []); }
  return lists.get(slug);
}
/** The widths a list of copies offers ("… 400w, … 750w" → [400, 750]). Pure. */
export const offered = (list) => [...new Set([...String(list || '').matchAll(/\S\s+(\d+)w(?=\s*(?:,|$))/g)].map((m) => Number(m[1])))].sort((a, b) => a - b);
/** How wide a place the browser reckons with: `sizes`, for a window of `width` px. null = it cannot be told (calc(), em, a condition of another kind). Pure. */
export function reckoned(sizes, width, place) {
  for (const part of String(sizes || '100vw').split(',').map((t) => t.trim())) {
    if (part === 'auto') return place; const m = /^(?:\((min|max)-width:\s*([\d.]+)px\)\s*)?([\d.]+)(px|vw)$/.exec(part); if (!m) return null;
    if (!m[1] || (m[1] === 'min' ? width >= Number(m[2]) : width <= Number(m[2]))) return m[4] === 'px' ? Number(m[3]) : (Number(m[3]) * width) / 100;
  }
  return width;
}
/** Does a <source> hold for a window of `width` px? null = it cannot be told: a condition on something else. Pure. */
export function holds({ media, type }, width) {
  if (type && !/^image\/(webp|avif|jpe?g|png|gif|svg\+xml)$/i.test(type.trim())) return false; if (!media || /^(all|screen)$/i.test(media.trim())) return true; let yes = true;
  for (const part of media.trim().split(/\s+and\s+/i)) { if (/^(only\s+)?screen$/i.test(part)) continue; const m = /^\(\s*(min|max)-width\s*:\s*([\d.]+)(px|em|rem)\s*\)$/i.exec(part); if (!m) return null; const at = Number(m[2]) * (m[3] === 'px' ? 1 : 16); yes = yes && (m[1].toLowerCase() === 'min' ? width >= at : width <= at); }
  return yes;
}
/** The pictures a frozen page shows, in page order: [{ src, alt, nat, box, px, sizes, all, at, fit }]; px = how wide the loaded file is where that is not what `nat` says, 0 = nobody can tell; at = the part of it that is kept in view, where the element itself says it. `more` = savedLists, for a list the record has cut. */
export const livePictures = (snapshot, more) => [...picturesBy(snapshot, more).values()]; // eslint-disable-line no-use-before-define
/** The same, each under the number of its element: Map. Pure. */
export function picturesBy({ elements, nodes, dom, probes, width } = {}, more = []) {
  const attrs = {}; const sets = {}; const given = {}; const stack = dom ? [[dom, []]] : [];
  while (stack.length) { const [n, over] = stack.pop(); const kids = n.slice(3).filter(Array.isArray); if (n[2] >= 0 && n[0] === 'img') { attrs[n[2]] = n[1] || {}; sets[n[2]] = [...over, n[1] || {}].map((a) => a.srcset); given[n[2]] = [...over, { srcset: (n[1] || {}).srcset, sizes: (n[1] || {}).sizes }]; } const own = n[0] === 'picture' ? kids.filter((k) => k[0] === 'source').map((k) => k[1] || {}) : []; for (const k of kids) stack.push([k, own]); }
  const loaded = (((probes || {}).visualDiff || [])[0]?.metrics?.images || []).map((i) => ({ name: i.src, nat: i.natural, size: i.rendered }));
  const file = (i, n, w, h) => { const same = loaded.filter((l) => l.nat === n.nat && Math.abs(widthOf(l.size) - w) <= 1 && Math.abs(Number(String(l.size).split('x')[1]) - h) <= 1); const stem = nameIn((attrs[i] || {}).src).replace(/\.\w+$/, ''); const own = same.length === 1 ? same[0] : same.find((l) => stem && l.name.includes(stem)); return own ? { px: fileWidth(own.name, sets[i] || [], n.nat), copy: addressOf(own.name, (attrs[i] || {}).src, [...(sets[i] || []), ...more]) } : null; };
  // worked out as the browser does it: the first <source> that holds, else the <img>; of its list the narrowest copy that fills the place
  const worked = (i, w, nat) => {
    if (!width) return null; let one = null; for (const g of given[i] || []) { const yes = holds(g, width); if (yes === null) return null; if (yes && g.srcset) { one = g; break; } } if (!one) return null;
    const all = offered(one.srcset.length < CUT ? one.srcset : more.find((t) => t.startsWith(one.srcset))); const want = all.length ? reckoned(one.sizes, width, w) : null; if (want) return { px: all.find((v) => v >= want) || all.at(-1), all, sizes: one.sizes };
    const once = /(?:^|,)\s*([^\s,]\S*)\s+1x\s*(?=,|$)/.exec(one.srcset) || /(?:^|,\s)\s*(\S+)\s*(?=,\s|$)/.exec(one.srcset); return all.length || !once ? null : { px: Number((/[?&](?:w|wid|width)=(\d+)/.exec(once[1]) || [])[1]) || widthOf(nat) }; // of a copy without a measure the browser says the file's own size
  };
  return new Map(Object.entries(nodes || {}).filter(([, n]) => n.nat).map(([i, n]) => { const [, , , , x, y, w, h] = elements.rows[i]; const a = attrs[i] || {}; const guess = worked(i, w, n.nat); const { px: wide, copy } = file(i, n, w, h) || {}; const px = wide || guess?.px; const at = (/object-position:\s*([^;]+)/.exec(a.style || '') || [])[1]; const unsure = !px && (sets[i] || []).some((t) => /\s(\d+w|(?!1x)[\d.]+x)\s*(,|$)/.test(t || '')); return [Number(i), { src: a.src || a['data-src'] || (a.srcset || '').trim().split(/[\s,]+/)[0] || '', alt: n.ia || '', nat: n.nat, box: [x, y, w, h], ...(px && px !== widthOf(n.nat) ? { px } : unsure ? { px: 0 } : {}), ...(px && (guess?.sizes || a.sizes) ? { sizes: guess?.sizes || a.sizes } : {}), ...(guess?.all ? { all: guess.all } : {}), ...(at ? { at: at.trim() } : {}), ...(n.of ? { fit: n.of } : {}), ...(copy ? { copy } : {}) }]; }));
}

/** In our page: the same of every picture that has a size, `px` = how wide the copy is that was loaded, `n` = the number of its element where the elements were read before (live-snapshot-capture); then also `shown` = the box that the frames around it leave of it, null = nothing. Loads nothing; waits for what is on its way, `waitMs` at most. */
export async function picturesInPage(waitMs = 1500) {
  const all = []; const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'img') all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document);
  const seen = all.map((e) => ({ e, b: e.getBoundingClientRect() })).filter(({ e, b }) => b.width >= 100 && b.height > 0 && (!e.checkVisibility || e.checkVisibility())); const late = ({ e, b }) => !e.complete && !e.naturalWidth && b.right > 0 && b.left < window.innerWidth;
  for (const end = Date.now() + waitMs; seen.some(late) && Date.now() < end;) await new Promise((r) => { setTimeout(r, 50); }); // eslint-disable-line no-await-in-loop
  return seen.map(({ e, b }) => {
    // with "750w" or "2x" in its srcset the browser gives naturalWidth in another measure: then only the address can say it, and only of one that came: before that it is the address of the fallback
    const measured = [...(e.parentElement?.localName === 'picture' ? e.parentElement.querySelectorAll('source') : []), e].some((s) => /\s[\d.]+[wx]\s*(,|$)/.test(s.getAttribute('srcset') || '')); const src = e.currentSrc || e.src;
    const px = !measured || !e.naturalWidth ? e.naturalWidth : Number((/[?&]width=(\d+)/.exec(src) || [])[1]) || 0;
    const css = getComputedStyle(e); const n = window.__sdIndex?.get(e); let [l, t, r, d] = [b.left, b.top, b.right, b.bottom]; // what the frames around it leave of it
    if (n !== undefined && css.position !== 'fixed') for (let p = e.parentElement; p && p !== document.body && p !== document.documentElement; p = p.parentElement) { const s = getComputedStyle(p); const f = p.getBoundingClientRect(); if (/hidden|clip/.test(s.overflowX)) { l = Math.max(l, f.left); r = Math.min(r, f.right); } if (/hidden|clip/.test(s.overflowY)) { t = Math.max(t, f.top); d = Math.min(d, f.bottom); } }
    const block = e.closest('.block[data-block-name]')?.dataset.blockName; const cut = Math.max(l - b.left, t - b.top, b.right - r, b.bottom - d) > 1; return { ...(n === undefined ? {} : { n }), ...(cut ? { shown: r - l > 2 && d - t > 2 ? [l + window.scrollX, t + window.scrollY, r - l, d - t] : null } : {}), ...(block ? { block } : {}), fit: css.objectFit, at: css.objectPosition, shape: e.naturalHeight ? e.naturalWidth / e.naturalHeight : 0, src, alt: (e.alt || '').replace(/\s+/g, ' ').trim().slice(0, 60), px, box: [b.x + window.scrollX, b.y + window.scrollY, b.width, b.height] };
  });
}

const copyWidth = (p) => p.px ?? widthOf(p.nat);
/** How wide a picture is drawn in its place, what `object-fit` cuts off included. */
const drawnWidth = (p, shape) => { const [, , w, h] = p.box; return p.fit === 'cover' ? Math.max(w, h * shape) : /^(contain|scale-down)$/.test(p.fit || '') ? Math.min(w, h * shape) : w; };
/**
 * How wide our file has to be to be as sharp as the live page's: as wide as that one, and more where that one is cut already and ours is the whole photo of which the place shows a part
 * (a square file of 576 px there, ours 16:9: 1024). 0 = nobody can tell. Pure.
 */
export function sameDetail(p, o, px = copyWidth(p)) {
  const [w, h] = String(p.nat || '').split('x').map(Number); const there = h ? w / h : 0; if (!px || !there || !o.shape || Math.abs(there / o.shape - 1) <= 0.03) return px || 0; return Math.round((px * drawnWidth(o, o.shape)) / drawnWidth(p, there));
}
/** From here on a file is much wider than the live page's. Measured inside the photos: from twice to four times as wide 0.3 points more differ, above that 4, below next to nothing. */
const MUCH_WIDER = 2;
/** The same photo on both sides = the same width and place across, the name and then the height decide. → [[live, ours]]. Pure. */
function samePhotos(live, ours) {
  const free = new Set(ours); const out = [];
  for (const p of live) {
    const [x, y, w] = p.box; const far = (o) => Math.abs(o.box[1] - y); const other = (o) => Number(o.alt !== p.alt);
    const own = [...free].filter((o) => Math.abs(o.box[2] - w) <= Math.max(4, 0.03 * w) && Math.abs(o.box[0] - x) <= 4 && far(o) <= 200).sort((a, b) => other(a) - other(b) || far(a) - far(b))[0]; if (own) { free.delete(own); out.push([p, own]); }
  }
  return out;
}
/**
 * Of one page at one width: the photos that look soft from a 750 px copy on the live page's measure, and that we loaded with fewer pixels than the live
 * page has and fewer than the platform can give.
 * And the other way round: `wide`, from a file MUCH_WIDER than there.
 * → { soft: [{ src, n, ours, shown, live, px }], wide: [{ src, n, block, live, px }] }, n = the how manieth with this address. Pure.
 */
export function tooFewPixels(live, ours, width) {
  const seen = {}; const nth = new Map(live.map((p) => { seen[p.src] = (seen[p.src] || 0) + 1; return [p, seen[p.src]]; })); const soft = []; const wide = [];
  for (const [p, own] of samePhotos(live, ours)) {
    const w = p.box[2]; if (looksSoft(p) && own.px > 0 && own.px < 0.98 * askFor(sameDetail(p, own, widthOf(p.nat)), width) && !/\.svg(\?|$)/.test(own.src)) soft.push({ src: p.src, n: nth.get(p), ours: own.src, shown: Math.round(w), live: sameDetail(p, own, widthOf(p.nat)), px: own.px });
    else if (w >= 100 && own.px > 0 && !drawing(p, own)) { const there = sameDetail(p, own); if (there > 0 && own.px >= MUCH_WIDER * askFor(there, width)) wide.push({ src: p.src, n: nth.get(p), ...(own.block ? { block: own.block } : {}), live: there, px: own.px }); }
  }
  return { soft, ...(wide.length ? { wide } : {}) };
}

const short = (u) => { try { const a = new URL(u, 'https://x'); return a.searchParams.get('url') || a.pathname; } catch { return u; } };
/** `[[window, width]]` in words: one number where it is the same in all of them. Pure. */
export const askEach = (l) => (new Set(l.map(([, n]) => n)).size === 1 ? `${l[0][1]}` : l.map(([w, n]) => `${n} at ${w}`).join(', '));
/** What is still ours to do on a page, from its record's widths ({ width: { pictures: tooFewPixels } }): one line per photo. Pure. */
export function pictureRepairs(widths = {}) {
  const rows = Object.entries(widths).filter(([, r]) => r.pictures); const by = new Map();
  for (const [w, r] of rows) for (const s of r.pictures.soft) { const k = `${s.src} ${short(s.ours)}`; if (!by.has(k)) by.set(k, { ...s, at: new Map(), sizes: [] }); by.get(k).at.set(w, s.live); by.get(k).sizes.push(s.px); }
  const span = (n) => [...new Set([Math.min(...n), Math.max(...n)])].join(' to '); const ask = (at) => askEach([...at].map(([w, live]) => [w, askFor(live, Number(w))]));
  return [...by.values()].map((s) => `photo ${short(s.src)}: ours has ${span(s.sizes)} px, the live page's ${span([...s.at.values()])} (at ${[...s.at.keys()].join(', ')}). Ask for ${ask(s.at)} (SKILL.md): ${short(s.ours)}`);
}

/** The photos of all pages from a file much wider than the live page's: one line, [] = none. The repair is one place, the block they stand in. rows = [{ slug, widths }]. Pure. */
export function wideRepairs(rows = []) {
  const all = new Map(); for (const r of rows) for (const [w, x] of Object.entries(r.widths || {})) for (const s of (x.pictures || {}).wide || []) { const k = `${r.slug} ${s.n} ${s.src}`; const had = all.get(k); if (!had || s.px / s.live > had.px / had.live) all.set(k, { ...s, slug: r.slug, w }); } if (!all.size) return [];
  const l = [...all.values()].sort((a, b) => b.px / b.live - a.px / a.live); const by = new Map(); for (const s of l) by.set(s.block || '', (by.get(s.block || '') || 0) + 1); const [f] = l; const pages = new Set(l.map((s) => s.slug)).size;
  return [`${l.length} photo${l.length > 1 ? 's' : ''} on ${pages} page${pages > 1 ? 's' : ''} from a file at least twice as wide as the live page's: ${[...by].sort((a, b) => b[1] - a[1]).map(([b, n]) => `${b ? `block ${b}` : 'outside a block'} (${n})`).join(', ')}. The browser shrinks it, every edge differs, and it is several times as heavy. Ask for the live page's width in each window (SKILL.md), in the code of that block. The widest: ${short(f.src)} on ${f.slug} at ${f.w}, ${f.live} px there, ${f.px} here`];
}
/**
 * The hint for a page that fails for its pixels: the pictures that show the same and are drawn from another copy, so every letter in them has other edges. Not a
 * finding: the verdict stays. A srcset, not one fixed copy: a fine screen needs the wide one. Measured on five long pages: another copy changes about 2 % of the pixels of the
 * pictures; below COPY_SHARE of the page (0.1 points) nothing is said. compared = pixel-compare's answer. page = { width, height } of the live page. → text or null. Pure.
 */
const COPY_SHARE = 0.05;
const mostly = (p) => p.share >= 0.5 && p.share >= 1.5 * p.area;
/** Where the comparison itself points at a picture: what differs lies mostly inside pictures, or a spot lies in this one. Without that a hint would stand on nearly every page of some sites, and name no cause. Pure. */
const pointsAt = (px) => (p) => !!px && !px.pass && ((!!px.pictures && mostly(px.pictures)) || (px.spots || []).some((s) => s.x < p.box[0] + p.box[2] && s.x + s.w > p.box[0] && s.y < p.box[1] + p.box[3] && s.y + s.h > p.box[1]));
const drawing = (p, o) => [p, o].some((x) => /\.svg([?#]|$)/i.test(x.src));
/** Is ours drawn from a file of another width than the live page's? → { there, here } in px, or null: not, or nobody can tell. Pure. */
export function otherCopy(p, o, width) { const there = sameDetail(p, o); const want = askFor(there, width); const most = Math.max(want, askFor(there)); return there > 0 && o.px > 0 && !drawing(p, o) && (o.px < 0.98 * want || o.px > 1.02 * most) ? { there, here: o.px } : null; }
export function copyHint(live = [], ours = [], page = {}, compared = null) {
  const l = samePhotos(live, ours).filter(([p]) => pointsAt(compared)(p)).filter(([p, o]) => otherCopy(p, o, page.width)); if (!l.length || l.reduce((n, [p]) => n + p.box[2] * p.box[3], 0) < COPY_SHARE * page.width * page.height) return null;
  const [p, o] = l[0]; const { there } = otherCopy(p, o, page.width); const place = Math.round(p.box[2]);
  return `hint: the copies can be one cause: ${l.length === 1 ? 'a picture is' : `${l.length} pictures are`} drawn from a file of another width than on the live page, and every edge in ${l.length === 1 ? 'it' : 'them'} differs. The first, "${(p.alt || short(p.src)).slice(0, 50)}" at y ${Math.round(p.box[1])}: ${there} px wide there, ${o.px} here, in a place of ${place} px. Ask for the live page's width in each window (SKILL.md), here ${askFor(there, page.width)}`;
}

const middle = (at) => { const m = /^([\d.]+)% ([\d.]+)%$/.exec(at === 'center' ? '50% 50%' : at || '50% 50%'); return m ? [Number(m[1]), Number(m[2])] : null; };
/** Does ours show another part of the same picture? → { shape: its file has another shape, at: another part is kept in view }, each { there, here } or null. Pure. */
export function otherPart(p, o) {
  const [w, h] = String(p.nat).split('x').map(Number); const there = h ? w / h : 0; const here = o.shape; const box = p.box[2] / p.box[3]; if (!there || !here || drawing(p, o)) return { shape: null, at: null }; const r = (v) => Math.round(v * 100) / 100;
  const [a, b] = [p.at && middle(p.at), middle(o.at)]; const k = there > box ? 0 : 1; const moved = a && b && o.fit === 'cover' && Math.abs(there / box - 1) > 0.02 && Math.abs(a[k] - b[k]) > 2;
  return { shape: Math.abs(there / here - 1) > 0.03 ? { there: r(there), here: r(here) } : null, at: moved ? { there: p.at, here: o.at } : null };
}
/**
 * The hint for a page that fails and whose difference lies mostly in its pictures (`px.pictures`, pixel-compare.mjs --pictures) while at least half of them are not as high as on the live
 * page, by less than 2 px. The browser draws a picture on whole pixels: half a pixel more and all its edges stand elsewhere, though nothing after it moves. → text or null. Pure.
 */
export function heightHint(px, live = [], ours = []) {
  const p = px && !px.pass && px.pictures; const pct = p && (px.aligned?.used ? px.aligned.pct : px.pct); if (!p || !mostly(p) || pct > 3 * px.threshold) return null; // far above the limit something larger is wrong: rows that are missing move the pictures too
  const all = samePhotos(live, ours); const off = all.filter(([l, o]) => { const d = Math.abs(l.box[3] - o.box[3]); return d >= 0.1 && d < 2; }); if (off.length < 4 || off.length < all.length / 2) return null;
  const [l, o] = off.reduce((m, x) => (Math.abs(x[0].box[3] - x[1].box[3]) > Math.abs(m[0].box[3] - m[1].box[3]) ? x : m)); const h = (b) => Math.round(b.box[3] * 100) / 100;
  return `hint: ${Math.round(100 * p.share)} % of what differs lies inside pictures, which cover ${Math.round(100 * p.area)} % of the page, and ${off.length} of ${all.length} pictures are up to ${Math.round(100 * Math.abs(h(l) - h(o))) / 100} px higher or lower than on the live page: probably the cause, for every edge in them is then drawn elsewhere. The most, "${(l.alt || short(l.src)).slice(0, 50)}" at y ${Math.round(l.box[1])}: ${h(l)} px high there, ${h(o)} here. Look for the one rule that gives the picture and its frame their height`;
}

/** For the log: of the pictures with the same name and width on both sides, wherever they stand, how many have the live height to 0.1 px → { same, of }. Pure. */
export function heights(live = [], ours = []) {
  const name = (p) => String(p.alt || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60); const free = new Map(); for (const o of ours) free.set(name(o), [...(free.get(name(o)) || []), o]);
  let [same, of] = [0, 0]; for (const p of live) { const l = name(p) && free.get(name(p)); const i = l ? l.findIndex((o) => Math.abs(o.box[2] - p.box[2]) < 1) : -1; if (i >= 0) { const [o] = l.splice(i, 1); of += 1; if (Math.abs(o.box[3] - p.box[3]) <= 0.1) same += 1; } } return { same, of };
}
