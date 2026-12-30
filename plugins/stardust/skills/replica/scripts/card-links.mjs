/* eslint-disable max-len, no-continue */
/**
 * skills/replica/scripts/card-links.mjs — a card whose picture leads nowhere on ours and opens the card's page on the live site.
 *
 * On many sites the whole card is a link. Ours stretches the link of the title over the card (`a::after { position: absolute; inset: 0 }`). A box between the link and
 * the card that is positioned, or holds what is positioned inside it in another way, ends that layer: then it covers the title only. The picture is right, the link is
 * there, its words and address are right, so no other question of the check sees it. It is read from the page as it stands, nothing is pressed
 * (and `pointer-events` says nothing here: it is off everywhere while the picture is taken).
 * Not seen: a picture that is lost only under the pointer. It is a line to repair, it fails nothing. Imported by check-once.mjs and close-run.mjs.
 */
const SHOWN = 3; // cards named in the line

/** Runs IN THE PAGE: the stretched links whose layer ends before the middle of their card's picture, which is in no other link → [{ href, text, by, layer }]. */
export function shortLayers() {
  const PICTURE = 'img,video,svg'; const LEAST = 40; const num = parseFloat;
  const boxOf = (e) => e.getBoundingClientRect(); const seen = (e) => e.checkVisibility({ visibilityProperty: true }); const nameOf = (e) => `${e.localName}${e.classList.length ? `.${[...e.classList].slice(0, 2).join('.')}` : ''}`;
  const holds = (e) => { const s = getComputedStyle(e); return s.position !== 'static' || [s.transform, s.filter, s.perspective, s.backdropFilter].some((v) => v && v !== 'none') || /transform|filter|perspective/.test(s.willChange) || /paint|layout|strict|content/.test(s.contain); };
  const pictures = [...document.querySelectorAll(PICTURE)].filter((e) => { const b = boxOf(e); return b.width >= LEAST && b.height >= LEAST && seen(e) && !e.parentElement.closest('svg') && !e.closest('a[href],button') && getComputedStyle(e).cursor !== 'pointer'; }); if (!pictures.length) return [];
  const out = [];
  for (const a of document.querySelectorAll('a[href]')) {
    const layer = ['::before', '::after'].map((p) => [p, getComputedStyle(a, p)]).find(([, s]) => s.content !== 'none' && s.content !== 'normal' && s.position === 'absolute'); if (!layer || !seen(a)) continue;
    let by = a; while (by && !holds(by)) by = by.parentElement; if (!by || by === document.body || by === document.documentElement) continue;
    const b = boxOf(by); if (num(layer[1].width) < b.width * 0.9 || num(layer[1].height) < b.height * 0.9) continue; // a drawing of its own, not a layer over the card
    const over = (e) => { const p = boxOf(e); const [x, y] = [p.left + p.width / 2, p.top + p.height / 2]; return x >= b.left && x <= b.right && y >= b.top && y <= b.bottom; }; if (a.querySelector(PICTURE) || pictures.some(over)) continue;
    // its card: the nearest box that holds a picture, as long as no other address is in it
    let card = by.parentElement; while (card && card !== document.body && ![...card.querySelectorAll('a[href]')].some((x) => x.href !== a.href) && !pictures.some((e) => card.contains(e))) card = card.parentElement;
    if (!card || card === document.body || [...card.querySelectorAll('a[href]')].some((x) => x.href !== a.href)) continue;
    out.push({ href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60), by: nameOf(by), layer: `${nameOf(a)}${layer[0]}` });
  }
  return out;
}
/** Of those the ones where a link to the same address holds a picture on the live page. els = readSide(snapshot).els; same = (address on live) → key, ours = (address on ours) → key. Pure. */
export function deadPictures(short, els, { live, ours }) {
  if (!(short || []).length) return []; const to = new Set();
  for (const e of els) if (e && e.on && e.tag === 'a' && e.attrs.href) for (let i = e.i + 1; i <= e.end; i += 1) { const x = els[i]; if (x && x.on && /^(img|video|svg|canvas)$/.test(x.tag) && x.box[2] >= 40 && x.box[3] >= 40) { to.add(live(e.attrs.href)); break; } }
  return short.filter((s) => to.has(ours(s.href)));
}
/** The lines of a page, one for each layer and the box that ends it, with the widths. Pure. */
export function cardRepairs(widths = {}) {
  const by = new Map(); for (const [w, r] of Object.entries(widths)) for (const c of r.cards || []) { const k = `${c.layer} ${c.by}`; const v = by.get(k) || by.set(k, { ...c, widths: new Set(), texts: new Set() }).get(k); v.widths.add(w); v.texts.add(c.text); }
  return [...by.values()].map((v) => { const t = [...v.texts]; return `${[...v.widths].join(', ')}: the picture of ${t.length > 1 ? `${t.length} cards` : 'a card'} leads nowhere, on the live page it opens what the title opens: ${t.slice(0, SHOWN).map((x) => `"${x}"`).join(', ')}${t.length > SHOWN ? ` and ${t.length - SHOWN} more` : ''}. The layer ${v.layer} ends at ${v.by}, which is positioned (or has a transform, a filter): take that off it and position the card`; });
}
