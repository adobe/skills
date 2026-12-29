/* eslint-disable no-restricted-syntax, max-len, object-curly-newline, no-nested-ternary */
/**
 * skills/replica/scripts/picture-size.mjs — which photos look softer from the platform's 750 px copy than on the source, and which of ours still do.
 *
 * The one place for that rule: page-file.mjs says ASK FOR 2000 by it, check-once.mjs looks by it whether ours was loaded large enough, and lists what is
 * not as REPAIR (it fails no page), close-run.mjs names what is still open. And which pictures are drawn from another copy than on the live page, wider or
 * narrower: a hint beside the percentage of a page that fails (copyHint). And whether ours are a part of a pixel higher or lower (heightHint). A picture here: { nat: "2400x1600" (its own file), box: [x, y, w, h] }.
 */
export const LARGEST = 2000; // px: the widest copy the platform makes
const widthOf = (nat) => Number(String(nat || '').split('x')[0]) || 0;
/** The first picture of a page like this comes at once and stays as it is: a larger copy would be late. */
export const isLarge = (p, width) => !!p.nat && p.box[2] > 0.5 * width && p.box[1] < 900;
/** The source draws its own file at a third of its width or smaller, and not as a small sign or face. */
export const looksSoft = (p) => p.box[2] >= 100 && widthOf(p.nat) >= 3 * p.box[2];

const nameIn = (u) => String(u || '').split('/').pop();
/** How wide the file is that the live page loaded, where the browser does not say it: with "768w" in the srcset it calls the file as wide as its place. The srcset entry with that name, else the address, else null. Pure. */
export function fileWidth(loaded, srcsets, nat) {
  for (const s of srcsets.filter(Boolean)) for (const [, u, n, unit] of s.matchAll(/(\S+)\s+([\d.]+)([wx])(?=\s*(?:,|$))/g)) if (nameIn(u) === loaded) return unit === 'w' ? Number(n) : Math.round(widthOf(nat) * Number(n));
  return srcsets.some((s) => /\s[\d.]+[wx]\s*(,|$)/.test(s || '')) ? Number((/[?&](?:w|wid|width)=(\d+)/.exec(loaded) || /-(\d+)x\d+\.\w+$/.exec(loaded) || [])[1]) || null : null; // a long srcset is cut in the record
}
/** The pictures a frozen page shows, in page order: [{ src, alt, nat, box, px, sizes }]; px = how wide the loaded file is where that is not what `nat` says, 0 = nobody can tell. */
export function livePictures({ elements, nodes, dom, probes } = {}) {
  const attrs = {}; const sets = {}; const stack = dom ? [[dom, []]] : [];
  while (stack.length) { const [n, over] = stack.pop(); const kids = n.slice(3).filter(Array.isArray); if (n[2] >= 0 && n[0] === 'img') { attrs[n[2]] = n[1] || {}; sets[n[2]] = [...over, (n[1] || {}).srcset]; } const own = n[0] === 'picture' ? kids.filter((k) => k[0] === 'source').map((k) => (k[1] || {}).srcset) : []; for (const k of kids) stack.push([k, own]); }
  const loaded = (((probes || {}).visualDiff || [])[0]?.metrics?.images || []).map((i) => ({ name: i.src, nat: i.natural, size: i.rendered }));
  const file = (i, n, w, h) => { const same = loaded.filter((l) => l.nat === n.nat && Math.abs(widthOf(l.size) - w) <= 1 && Math.abs(Number(String(l.size).split('x')[1]) - h) <= 1); const stem = nameIn((attrs[i] || {}).src).replace(/\.\w+$/, ''); const own = same.length === 1 ? same[0] : same.find((l) => stem && l.name.includes(stem)); return own ? fileWidth(own.name, sets[i] || [], n.nat) : null; };
  return Object.entries(nodes || {}).filter(([, n]) => n.nat).map(([i, n]) => { const [, , , , x, y, w, h] = elements.rows[i]; const a = attrs[i] || {}; const px = file(i, n, w, h); const unsure = !px && (sets[i] || []).some((t) => /\s(\d+w|(?!1x)[\d.]+x)\s*(,|$)/.test(t || '')); return { src: a.src || a['data-src'] || (a.srcset || '').trim().split(/[\s,]+/)[0] || '', alt: n.ia || '', nat: n.nat, box: [x, y, w, h], ...(px && px !== widthOf(n.nat) ? { px } : unsure ? { px: 0 } : {}), ...(px && a.sizes ? { sizes: a.sizes } : {}) }; });
}

/** In our page: the same of every picture that has a size, `px` = how wide the copy is that was loaded. Loads nothing; waits for what is on its way, `waitMs` at most. */
export async function picturesInPage(waitMs = 1500) {
  const all = []; const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (e.localName === 'img') all.push(e); if (e.shadowRoot) walk(e.shadowRoot); } }; walk(document);
  const seen = all.map((e) => ({ e, b: e.getBoundingClientRect() })).filter(({ e, b }) => b.width >= 100 && b.height > 0 && (!e.checkVisibility || e.checkVisibility())); const late = ({ e, b }) => !e.complete && !e.naturalWidth && b.right > 0 && b.left < window.innerWidth;
  for (const end = Date.now() + waitMs; seen.some(late) && Date.now() < end;) await new Promise((r) => { setTimeout(r, 50); }); // eslint-disable-line no-await-in-loop
  return seen.map(({ e, b }) => {
    // with "750w" or "2x" in its srcset the browser gives naturalWidth in another measure: then only the address can say it, and only of one that came: before that it is the address of the fallback
    const measured = [...(e.parentElement?.localName === 'picture' ? e.parentElement.querySelectorAll('source') : []), e].some((s) => /\s[\d.]+[wx]\s*(,|$)/.test(s.getAttribute('srcset') || '')); const src = e.currentSrc || e.src;
    const px = !measured || !e.naturalWidth ? e.naturalWidth : Number((/[?&]width=(\d+)/.exec(src) || [])[1]) || 0;
    return { src, alt: (e.alt || '').replace(/\s+/g, ' ').trim().slice(0, 60), px, box: [b.x + window.scrollX, b.y + window.scrollY, b.width, b.height] };
  });
}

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
 * → { first: the first large picture (not ours to change), soft: [{ src, n, ours, shown, live, px }] }, n = the how manieth with this address. Pure.
 */
export function tooFewPixels(live, ours, width) {
  const seen = {}; const nth = new Map(live.map((p) => { seen[p.src] = (seen[p.src] || 0) + 1; return [p, seen[p.src]]; })); const first = live.find((p) => isLarge(p, width)); const soft = [];
  for (const [p, own] of samePhotos(live, ours)) {
    const w = p.box[2]; if (p !== first && looksSoft(p) && own.px > 0 && own.px < widthOf(p.nat) && own.px < LARGEST && !/\.svg(\?|$)/.test(own.src)) soft.push({ src: p.src, n: nth.get(p), ours: own.src, shown: Math.round(w), live: widthOf(p.nat), px: own.px });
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

/**
 * The hint for a page that fails for its pixels: the pictures that show the same and are drawn from another copy, so every letter in them has other edges. Not a
 * finding: the verdict stays. A srcset, not one fixed copy: a fine screen needs the wide one. Measured on five long pages: another copy changes about 2 % of the pixels of the
 * pictures; below COPY_SHARE of the page (0.1 points) nothing is said. page = { width, height } of the live page. → text or null. Pure.
 */
const COPY_SHARE = 0.05;
export function copyHint(live = [], ours = [], page = {}) {
  const px = (p) => p.px ?? widthOf(p.nat); const want = (p) => Math.min(px(p), LARGEST);
  const l = samePhotos(live, ours).filter(([p, o]) => px(p) > 0 && o.px > 0 && !/\.svg(\?|$)/.test(p.src + o.src) && Math.abs(want(p) - o.px) > 0.02 * want(p)); if (!l.length || l.reduce((n, [p]) => n + p.box[2] * p.box[3], 0) < COPY_SHARE * page.width * page.height) return null;
  const [p, o] = l[0]; const w = want(p); const place = Math.round(p.box[2]);
  return `hint: the copies can be one cause: ${l.length === 1 ? 'a picture is' : `${l.length} pictures are`} drawn from a file of another width than on the live page, and every edge in ${l.length === 1 ? 'it' : 'them'} differs. The first, "${(p.alt || short(p.src)).slice(0, 50)}" at y ${Math.round(p.box[1])}: ${px(p)} px wide there, ${o.px} here, in a place of ${place} px. Let the browser choose as there: srcset with "…?width=${w} ${w}w"${w < LARGEST ? ` and "…?width=${LARGEST} ${LARGEST}w"` : ''} (one entry for each width the live page loads), sizes "${p.sizes && p.sizes.length < 60 ? p.sizes : `${place}px`}"`;
}

/**
 * The hint for a page that fails and whose difference lies mostly in its pictures (`px.pictures`, pixel-compare.mjs --pictures) while at least half of them are not as high as on the live
 * page, by less than 2 px. The browser draws a picture on whole pixels: half a pixel more and all its edges stand elsewhere, though nothing after it moves. → text or null. Pure.
 */
export function heightHint(px, live = [], ours = []) {
  const p = px && !px.pass && px.pictures; const pct = p && (px.aligned?.used ? px.aligned.pct : px.pct); if (!p || p.share < 0.5 || p.share < 1.5 * p.area || pct > 3 * px.threshold) return null; // far above the limit something larger is wrong: rows that are missing move the pictures too
  const all = samePhotos(live, ours); const off = all.filter(([l, o]) => { const d = Math.abs(l.box[3] - o.box[3]); return d >= 0.1 && d < 2; }); if (off.length < 4 || off.length < all.length / 2) return null;
  const [l, o] = off.reduce((m, x) => (Math.abs(x[0].box[3] - x[1].box[3]) > Math.abs(m[0].box[3] - m[1].box[3]) ? x : m)); const h = (b) => Math.round(b.box[3] * 100) / 100;
  return `hint: ${Math.round(100 * p.share)} % of what differs lies inside pictures, which cover ${Math.round(100 * p.area)} % of the page, and ${off.length} of ${all.length} pictures are up to ${Math.round(100 * Math.abs(h(l) - h(o))) / 100} px higher or lower than on the live page: probably the cause, for every edge in them is then drawn elsewhere. The most, "${(l.alt || short(l.src)).slice(0, 50)}" at y ${Math.round(l.box[1])}: ${h(l)} px high there, ${h(o)} here. Look for the one rule that gives the picture and its frame their height`;
}

/** For the log: of the pictures with the same name and width on both sides, wherever they stand, how many have the live height to 0.1 px → { same, of }. Pure. */
export function heights(live = [], ours = []) {
  const name = (p) => String(p.alt || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 60); const free = new Map(); for (const o of ours) free.set(name(o), [...(free.get(name(o)) || []), o]);
  let [same, of] = [0, 0]; for (const p of live) { const l = name(p) && free.get(name(p)); const i = l ? l.findIndex((o) => Math.abs(o.box[2] - p.box[2]) < 1) : -1; if (i >= 0) { const [o] = l.splice(i, 1); of += 1; if (Math.abs(o.box[3] - p.box[3]) <= 0.1) same += 1; } } return { same, of };
}
