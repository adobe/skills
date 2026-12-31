/* eslint-disable max-len, no-continue */
/**
 * skills/replica/scripts/card-links.mjs — a card whose picture leads nowhere on ours and opens the card's page on the live site.
 *
 * On many sites the whole card is a link. Ours stretches the link of the title over the card (`a::after { position: absolute; inset: 0 }`). A box between the link and
 * the card that is positioned, or holds what is positioned inside it in another way, ends that layer: then it covers the title only, or, where the layer is made larger and
 * a box cuts it, a part of the card. Or there is no layer, and the title alone is the link. What counts is how much of the picture the link covers. The picture is right, the link is
 * there, its words and address are right, so no other question of the check sees it. It is read from the page as it stands, nothing is pressed
 * (and `pointer-events` says nothing here: it is off everywhere while the picture is taken).
 * The other way round the layer reaches everything and something in the card lies over it: an arrow with a mask, a positioned picture, a lifted text. overLink asks the page itself
 * what is on top, point by point, after the picture, when it answers a visitor again. Not seen: what is lost only under the pointer.
 * The layer that is too short is a line to repair and fails nothing. What lies over it fails the page once a real press there did nothing (pressKinds). Imported by check-once.mjs and close-run.mjs.
 */
const SHOWN = 3; // cards named in the line

/**
 * Runs IN THE PAGE: the links whose own box, or whose layer over the card (::before, ::after), leaves out more than a tenth of a picture of their card, one that is in no
 * other link → [{ href, text, by, layer, dead: [[x, w, h, covered per cent], …] }]; without a layer `by` and `layer` are null. The card is the largest box around the link with no other address in it; beside a title that is a heading a link to the author or a topic does not end it, the next heading does.
 */
export function shortLayers() {
  const PICTURE = 'img,video,svg'; const LEAST = 40; const COVERED = 0.9; const num = (v) => parseFloat(v) || 0;
  const boxOf = (e) => { const b = e.getBoundingClientRect(); return { x: b.left, y: b.top, w: b.width, h: b.height }; }; const seen = (e) => e.checkVisibility({ visibilityProperty: true }); const nameOf = (e) => `${e.localName}${e.classList.length ? `.${[...e.classList].slice(0, 2).join('.')}` : ''}`;
  const holds = (e) => { const s = getComputedStyle(e); return s.position !== 'static' || [s.transform, s.filter, s.perspective, s.backdropFilter].some((v) => v && v !== 'none') || /transform|filter|perspective/.test(s.willChange) || /paint|layout|strict|content/.test(s.contain); };
  // the part of a box that is not cut off by a box around it: from = its own element, or the one that holds a drawn layer
  const cut = (b, from, own) => {
    let [l, t, r, d] = [b.x, b.y, b.x + b.w, b.y + b.h];
    for (let e = own ? from : from.parentElement, out = !own && getComputedStyle(from).position === 'absolute'; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const s = getComputedStyle(e); if (out && !holds(e)) continue; out = s.position === 'absolute'; if (s.position === 'fixed') break; if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const c = boxOf(e); l = Math.max(l, c.x); t = Math.max(t, c.y); r = Math.min(r, c.x + c.w); d = Math.min(d, c.y + c.h);
    }
    return { x: l, y: t, w: Math.max(0, r - l), h: Math.max(0, d - t) };
  };
  const pictures = [...document.querySelectorAll(PICTURE)].map((e) => ({ e, b: boxOf(e) })).filter(({ e, b }) => b.w >= LEAST && b.h >= LEAST && seen(e) && cut(b, e, false).w >= LEAST && !e.parentElement.closest('svg') && !e.closest('a[href],button') && getComputedStyle(e).cursor !== 'pointer'); if (!pictures.length) return [];
  const share = (p, b) => (Math.max(0, Math.min(p.x + p.w, b.x + b.w) - Math.max(p.x, b.x)) * Math.max(0, Math.min(p.y + p.h, b.y + b.h) - Math.max(p.y, b.y))) / (p.w * p.h || 1);
  const links = [];
  for (const a of document.querySelectorAll('a[href]')) {
    if (!seen(a)) continue; const drawn = ['::before', '::after'].map((p) => [p, getComputedStyle(a, p)]).find(([, s]) => s.content !== 'none' && s.content !== 'normal' && s.position === 'absolute');
    let by = null; let over = boxOf(a);
    if (drawn) {
      by = a; while (by && !holds(by)) by = by.parentElement; if (!by || by === document.body || by === document.documentElement) by = null; const b = by && boxOf(by); const [w, h] = [num(drawn[1].width), num(drawn[1].height)];
      if (!by || w < b.w * 0.9 || h < b.h * 0.9) by = null; // a drawing of its own, not a layer over the card
      else over = cut({ x: b.x + by.clientLeft + num(drawn[1].left), y: b.y + by.clientTop + num(drawn[1].top), w, h }, by, true); // it can reach out of the box that holds it, or be cut by it
    }
    links.push({ a, href: a.href, by, over, layer: by && `${nameOf(a)}${drawn[0]}` });
  }
  const at = new Map(); links.forEach((l) => at.set(l.href, [...(at.get(l.href) || []), l])); const out = [];
  for (const [href, same] of at) { // one of them is enough: a title over the whole card, "Read more" for itself
    const told = new Set();
    for (const { a, by, layer } of [...same].sort((x, y) => !!y.by - !!x.by)) {
      const title = (x) => x.closest('h1,h2,h3,h4,h5,h6'); const other = (x) => x.href !== href && (!title(a) || title(x)); let card = null; for (let c = a.parentElement; c && c !== document.body && ![...c.querySelectorAll('a[href]')].some(other); c = c.parentElement) card = c; if (!card || told.has(card)) continue; told.add(card);
      const dead = pictures.filter(({ e }) => card.contains(e)).map(({ e, b }) => ({ b, part: Math.max(...same.map((l) => share(cut(b, e, false), l.over))) })).filter((d) => d.part < COVERED).map(({ b, part }) => [b.x + window.scrollX, b.w, b.h, 100 * part].map(Math.round)); if (!dead.length) continue;
      out.push({ href, text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60), by: by && nameOf(by), layer, dead });
    }
  }
  return out;
}
/**
 * Runs IN THE PAGE, thawed: every card whose link is stretched over all of it is asked every 8 to 24 px, and in the middle of each of its parts, what is on top there. In the card, and in no link or control: a press there does nothing →
 * { cards, asked: points, kinds: { card: [how many, how many of them answered] }, places: [{ href, text, card, layer, what, why, n, at: a point of it, box }] }. The card itself (its border) does not count. The page is scrolled within this one call and
 * back, so it draws nothing and hears of nothing in between. A card has no answer outside the window (in a row that slides), or under something: an open dialog takes the answer from all of them.
 */
export function overLink() {
  const LIMIT = 1500; const from = performance.now(); const num = (v) => parseFloat(v) || 0; const nameOf = (e) => `${e.localName}${e.classList.length ? `.${[...e.classList].slice(0, 2).join('.')}` : ''}`;
  const lifts = (e) => { const s = getComputedStyle(e); return [s.position !== 'static' && `position: ${s.position}`, ...[['transform', 'none'], ['filter', 'none'], ['backdropFilter', 'none'], ['perspective', 'none'], ['maskImage', 'none'], ['clipPath', 'none'], ['mixBlendMode', 'normal'], ['isolation', 'auto'], ['opacity', '1']].map(([k, no]) => s[k] && s[k] !== no && k.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`).replace('mask-image', 'mask')), /transform|filter|perspective|opacity/.test(s.willChange) && 'will-change', /paint|layout|strict|content/.test(s.contain) && 'contain'].filter(Boolean); };
  const holds = (e) => lifts(e).some((l) => /^(position|transform|filter|backdrop|perspective|will|contain)/.test(l)); // the box a layer inside it is placed by
  const CONTROL = 'a[href],button,input,select,textarea,summary,label,iframe,video[controls],audio,[onclick],[contenteditable],[role=button],[role=link],[role=tab],[role=slider],[role=checkbox],[role=switch]';
  const own = (e, card) => { for (let x = e; x !== card; x = x.parentElement) { if (x.matches(CONTROL)) return true; if (getComputedStyle(x).cursor === 'pointer' && getComputedStyle(x.parentElement).cursor !== 'pointer') return true; } return false; }; // a pointer of its own: a script listens there
  const kindOf = (card) => { const c = card.classList.length ? null : card.parentElement.closest('[class]:not(body)'); return `${nameOf(card)}${c ? ` in ${nameOf(c)}` : ''}`; }; const out = { cards: 0, asked: 0, kinds: {}, places: [] }; const at = [window.scrollX, window.scrollY]; const to = (y) => window.scrollTo({ left: at[0], top: Math.max(0, y), behavior: 'instant' }); const high = window.innerHeight;
  for (const a of document.querySelectorAll('a[href]')) {
    if (!a.checkVisibility({ visibilityProperty: true })) continue; const drawn = ['::before', '::after'].map((p) => [p, getComputedStyle(a, p)]).find(([, s]) => s.content !== 'none' && s.content !== 'normal' && s.position === 'absolute' && s.pointerEvents !== 'none'); if (!drawn) continue;
    let card = a; while (card && !holds(card)) card = card.parentElement; if (!card || card === a || card === document.body || card === document.documentElement) continue;
    const b = card.getBoundingClientRect(); if (b.width < 40 || b.height < 40 || num(drawn[1].width) < b.width * 0.9 || num(drawn[1].height) < b.height * 0.9) continue; out.cards += 1; const before = out.asked;
    const step = Math.min(24, Math.max(8, Math.min(b.width, b.height) / 16)); const spots = []; for (let y = step / 2; y < b.height; y += step) for (let x = step / 2; x < b.width; x += step) spots.push([x, y]);
    for (const e of card.querySelectorAll('*')) { const r = e.getBoundingClientRect(); if (r.width >= 4 && r.height >= 4 && !e.closest('svg *')) spots.push([r.left + r.width / 2 - b.left, r.top + r.height / 2 - b.top]); } // the middle of each part: an arrow is smaller than the steps
    const top = b.top + window.scrollY; const dead = new Map(); const kept = new Map(); // what an element is, asked once
    for (const [dx, dy] of spots.sort((p, q) => p[1] - q[1])) {
      if (performance.now() - from > LIMIT) break; const y = top + dy; if (y - window.scrollY < high * 0.15 || y - window.scrollY > high * 0.9) to(y - high * 0.16); // a header that stays lies over the first part of the window
      const x = b.left + dx; const v = y - window.scrollY; if (v < 0 || v >= high || x < 0 || x >= window.innerWidth) continue;
      const e = document.elementFromPoint(x, v); if (!e || !card.contains(e)) continue; out.asked += 1; if (e === card) continue; if (!kept.has(e)) kept.set(e, own(e, card)); if (!kept.get(e)) { const d = dead.get(e) || dead.set(e, { n: 0, at: [x + at[0], y] }).get(e); d.n += 1; }
    }
    const kind = kindOf(card); const k = (out.kinds[kind] ??= [0, 0]); k[0] += 1; if (out.asked > before) k[1] += 1; const over = new Map(); // the outermost box that is lifted over the layer, with all that is in it
    for (const [e, n] of dead) { let what = e; for (let x = e; x !== card; x = x.parentElement) if (lifts(x).length) what = x; const o = over.get(what) || over.set(what, { n: 0, at: n.at }).get(what); o.n += n.n; }
    for (const [e, { n, at: spot }] of over) { const r = e.getBoundingClientRect(); out.places.push({ href: a.href, text: (a.innerText || a.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 60), card: kind, layer: `${nameOf(a)}${drawn[0]}`, what: nameOf(e), why: lifts(e).join(', '), n, at: spot.map(Math.round), box: [r.left + at[0], r.top + window.scrollY, r.width, r.height].map(Math.round) }); }
  }
  window.scrollTo({ left: at[0], top: at[1], behavior: 'instant' }); return out;
}
/**
 * Of those the ones where a link to the same address holds that picture on the live page: as large, as far to the right. els = readSide(snapshot).els; same = (address on live) → key, ours = (address on ours) → key.
 * hands = the live pictures a script opens (live-snapshot-capture handsInPage): they count for a card of ours with one such picture, for alike cards are equally large. Pure.
 */
export function deadPictures(short, els, { live, ours, hands = [] }) {
  if (!(short || []).length) return []; const to = new Map(); const near = (p, q) => Math.abs(p[0] - q[0]) <= 8 && [1, 2].every((i) => Math.abs(p[i] - q[i]) <= Math.max(4, q[i] * 0.1));
  for (const e of els) if (e && e.on && e.tag === 'a' && e.attrs.href) for (let i = e.i + 1; i <= e.end; i += 1) { const x = els[i]; if (x && x.on && /^(img|video|svg|canvas)$/.test(x.tag) && x.box[2] >= 40 && x.box[3] >= 40) { const k = live(e.attrs.href); to.set(k, [...(to.get(k) || []), [x.box[0], x.box[2], x.box[3]]]); } }
  const hand = new Map(); for (const { href, box } of hands) hand.set(live(href), [...(hand.get(live(href)) || []), box]);
  return short.flatMap(({ dead, ...s }) => { const k = ours(s.href); const l = dead.filter((p) => [...(to.get(k) || []), ...(dead.length === 1 ? hand.get(k) || [] : [])].some((q) => near(p, q))); return l.length ? [{ ...s, part: Math.min(...l.map((p) => p[3])) }] : []; });
}
/** The lines of a page, one for each layer and the box that ends it, with the widths. Pure. */
export function cardRepairs(widths = {}) {
  const by = new Map(); for (const [w, r] of Object.entries(widths)) for (const c of r.cards || []) { const k = `${c.layer} ${c.by}`; const v = by.get(k) || by.set(k, { ...c, widths: new Set(), texts: new Set() }).get(k); v.widths.add(w); v.texts.add(c.text); v.part = Math.min(v.part ?? 100, c.part ?? 0); }
  return [...by.values()].map((v) => {
    const t = [...v.texts]; const n = t.length > 1 ? `${t.length} cards` : 'a card'; const what = v.part ? `the link covers only a part (${v.part} %) of the picture of ${n}, on the live page all of it opens` : `the picture of ${n} leads nowhere, on the live page it opens`;
    const why = v.layer ? `The layer ${v.layer} ends at ${v.by}, which is positioned (or has a transform, a filter) or cuts it: take that off it and position the card` : 'The link is as large as its words: stretch a layer of it over the card (::after, position: absolute, inset: 0) and position the card';
    return `${[...v.widths].join(', ')}: ${what} what the title opens: ${t.slice(0, SHOWN).map((x) => `"${x}"`).join(', ')}${t.length > SHOWN ? ` and ${t.length - SHOWN} more` : ''}. ${why}`;
  });
}
const kindOf = (p) => `${p.card} ${p.what.split('.').slice(0, 2).join('.')} ${p.why}`; // an icon of another name is the same kind
/** The places of one kind at one width. */
export const kindsPlaces = (above, key) => (above.places || []).filter((p) => kindOf(p) === key);
/** The places of a page in their kinds, all widths together. `said` = what the press on one of the kind did: 'nothing', 'answers', or nobody pressed. Pure. → [{ key, what, card, why, layer, said, widths, texts }] */
export function overKinds(widths = {}) {
  const by = new Map(); for (const [w, r] of Object.entries(widths)) for (const p of (r.above || {}).places || []) { const key = kindOf(p); const v = by.get(key) || by.set(key, { key, ...p, what: p.what.split('.').slice(0, 2).join('.'), said: undefined, widths: new Set(), cards: new Map() }).get(key); v.said ??= p.said; v.widths.add(w); v.cards.set(p.href, p.text); }
  return [...by.values()].map(({ cards, ...v }) => ({ ...v, widths: [...v.widths], texts: [...cards.values()] }));
}
/** One kind in words, without its widths: the same at each of them. */
const sayOver = ({ what, card, why, layer, texts: t }) => `a press on ${what} does nothing in ${t.length > 1 ? `${t.length} cards` : 'a card'} (${card}): ${t.slice(0, SHOWN).map((x) => `"${x}"`).join(', ')}${t.length > SHOWN ? ` and ${t.length - SHOWN} more` : ''}. The link is stretched over the whole card (${layer}) and this lies over it${why ? ` (${why})` : ''}: give the layer z-index: 1, or this pointer-events: none`;
/** The faults: kinds where a real press did nothing, each with the widths it is at. Pure. → { width: [line] } */
export function overFaults(widths) { const out = {}; for (const k of overKinds(widths)) if (k.said === 'nothing') for (const w of k.widths) (out[w] ??= []).push(sayOver(k)); return out; }
/** The lines of what nobody could press: told, no fault. Pure. */
export const overRepairs = (widths) => overKinds(widths).filter((k) => !k.said).map((k) => `${k.widths.join(', ')}: ${sayOver(k)}. Nobody pressed it: it was not there again in a load of its own`);
/**
 * One real press for each kind, on our own page, opened and scrolled through: a script on the card may answer where no link does, and nothing in the page tells that before. From here on every request
 * is stopped, so the page stays where it is; it answers when it wants to leave, opens a window or a dialog, or changes its address. → Map(key → 'nothing' | 'answers'), without those that are not there.
 */
export async function pressKinds(page, keys, { waitMs = 700 } = {}) {
  const said = new Map(); let answers = false; const yes = () => { answers = true; }; const leaves = (q) => { try { if (q.isNavigationRequest() && q.frame() === page.mainFrame()) yes(); } catch { /* of no frame */ } }; const dialog = (d) => { yes(); d.dismiss().catch(() => {}); }; const popup = (p) => { yes(); p.close().catch(() => {}); };
  await page.route('**/*', (r) => r.abort().catch(() => {})); page.on('request', leaves); page.on('dialog', dialog); page.on('popup', popup); const state = () => page.evaluate(() => `${window.location.href} ${document.querySelectorAll('dialog[open],[aria-expanded=true]').length}`).catch(() => { yes(); return ''; });
  try {
    for (const key of keys) {
      const { places } = await page.evaluate(overLink); const p = places.find((x) => kindOf(x) === key); if (!p) continue; answers = false;
      const y = await page.evaluate(([, at]) => { window.scrollTo({ top: Math.max(0, at - window.innerHeight / 2), behavior: 'instant' }); return at - window.scrollY; }, p.at); const before = await state();
      await page.mouse.click(p.at[0], y); await page.waitForTimeout(waitMs); if (await state() !== before) yes(); said.set(key, answers ? 'answers' : 'nothing');
    }
  } finally { page.off('request', leaves); page.off('dialog', dialog); page.off('popup', popup); }
  return said;
}
/** How much was asked, for all pages in one line: asked nothing must never read as nothing wrong. rows = [{ slug, widths }] → line, or null without such cards. Pure. */
export function overLine(rows) {
  const all = rows.flatMap((r) => Object.entries(r.widths || {}).filter(([, x]) => x.above && (x.above.cards || x.above.failed)).map(([w, x]) => ({ at: `${r.slug} ${w}`, ...x.above }))); if (!all.length) return null;
  const sum = (f) => all.reduce((n, x) => n + f(x), 0); const none = all.filter((x) => !x.asked).map((x) => x.at); const some = (l) => `${l.slice(0, SHOWN).join(', ')}${l.length > SHOWN ? ` and ${l.length - SHOWN} more` : ''}`;
  const kinds = new Map(); for (const x of all) for (const [k, [n, got]] of Object.entries(x.kinds || {})) { const v = kinds.get(k) || kinds.set(k, [0, 0]).get(k); v[0] += n; v[1] += got; } const left = [...kinds].reduce((n, [, [a, b]]) => n + a - b, 0); const never = [...kinds].filter(([, v]) => !v[1]).map(([k, v]) => `${k} (${v[0]})`);
  return `Cards with a link stretched over them, all pages and widths: ${sum((x) => x.cards)}, asked at ${sum((x) => x.asked)} points, a press does nothing at ${sum((x) => x.places.filter((p) => p.said !== 'answers').length)} places${left ? `; ${left} gave no answer, outside the window or under something${never.length ? '' : ', each like one that did'}` : ''}${never.length ? `; NEVER ASKED, look at them by hand: ${some(never)}` : ''}${none.length ? `; NO ANSWER AT ALL on ${some(none)}: something lies over the page` : ''}`;
}
