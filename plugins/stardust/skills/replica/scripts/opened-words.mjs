/* eslint-disable max-len, no-continue */
/**
 * skills/replica/scripts/opened-words.mjs — in what a control opens, the words that are drawn differently from the live page's although all that is asked of them (the same
 * word, its font and size) is right: another colour behind a word, letters set wider, a button at the left of its row that stands in the middle on the live page.
 *
 * Both pictures of the opened state are there already. Each word that stands once on both sides is cut out with PAD px around it and laid on ours, up to REACH px beside:
 * what still differs by more than LIMIT per cent is named, and a word that stands more than FAR px from where the live one does, measured in its panel. The whole opened area says little: of 64 that differed by more than 1 % 20 were faults, of the words outside a fixed notice 10 of 13.
 * A word that lies under something fixed to the window (a cookie notice, a country question; `under`, noted while the picture is taken) is not compared. It is
 * a note, it fails nothing. Not seen: a panel without words, a word that stands there twice, a panel that is not opened. Imported by actions-compare.mjs and actions-use.mjs.
 */
const PAD = 10; const REACH = 3; const LIMIT = 5; const FAR = 8; const SHOWN = 4;

/** Runs IN THE PAGE while the picture is taken: which of these texts lie under something fixed to the window that does not hold them. rows = [{ t, x, y, w, h }], y on the page. → their numbers */
export function underFixed(rows) {
  const plain = (s) => s.replace(/\s+/g, ' ').trim(); const held = new Map();
  const fixedBox = (e) => { for (let p = e; p; p = p.parentElement || p.getRootNode().host) if (getComputedStyle(p).position === 'fixed') return p; return null; };
  return rows.flatMap((r, i) => {
    const x = r.x + r.w / 2; const y = r.y + r.h / 2 - window.scrollY; const top = x >= 0 && y >= 0 && x < innerWidth && y < innerHeight && document.elementFromPoint(x, y); const box = top && fixedBox(top); if (!box) return [];
    if (!held.has(box)) held.set(box, plain(box.innerText || '').toLowerCase()); return held.get(box).includes(plain(r.t).toLowerCase()) || box.shadowRoot ? [] : [i];
  });
}
/** Takes note of them in what a control showed (`did`), after its picture. */
export async function noteUnder(page, did) {
  const rows = did && did.picture ? did.appeared.filter((r) => r.k === 'text' && r.w > 0) : []; if (!rows.length) return;
  for (const i of await page.evaluate(underFixed, rows.map(({ t, x, y, w, h }) => ({ t, x, y, w, h }))).catch(() => [])) rows[i].under = true;
}
const least = (...l) => l.map(Math.round).sort((a, b) => Math.abs(a) - Math.abs(b))[0]; // its left, its right or its middle stands where the live one's does
/** l, b = the control on both sides; read, match as in openedArea. → [{ t, pct, by: [px to the right, px down] or null }], the most different first. Pure. */
export function wordsApart(l, b, { read, match }) {
  const [d, e] = [l.did, b.did]; if (!d.picture || !e.picture) return []; const texts = (did) => did.appeared.filter((r) => r.k === 'text' && r.w > 0); const [L, B] = [texts(d), texts(e)]; if (!L.length || !B.length) return [];
  const P = read('live', l); const Q = read('build', b); if (!P || !Q) return []; const once = (list, t) => list.filter((r) => r.t === t).length === 1; const out = [];
  const cut = (img, x, y, w, h) => { const o = Buffer.alloc(w * h * 4); for (let i = 0; i < h; i += 1) img.data.copy(o, i * w * 4, ((y + i) * img.width + x) * 4, ((y + i) * img.width + x + w) * 4); return o; };
  const pairs = L.filter((r) => once(L, r.t) && once(B, r.t)).map((r) => { const s = B.find((q) => q.t === r.t); return { r, s, dx: least(s.x - r.x, s.x + s.w - r.x - r.w, s.x + s.w / 2 - r.x - r.w / 2), down: least(s.y - r.y, s.y + s.h - r.y - r.h, s.y + s.h / 2 - r.y - r.h / 2) }; });
  const all = pairs.map((p) => p.down).sort((x, y) => x - y)[Math.floor(pairs.length / 2)]; // the whole panel stands higher or lower: no word's fault
  for (const { r, s, dx, down } of pairs) {
    if (r.under || s.under) continue; const dy = down - Math.round(e.picture.y - d.picture.y); const by = Math.abs(dx) > FAR || Math.abs(down - all) > FAR ? [dx, down - all] : null; const at = Math.round(r.y - d.picture.y);
    const x0 = Math.max(0, r.x - PAD); const y0 = Math.max(0, at - PAD); const w = Math.min(P.width, r.x + r.w + PAD) - x0; const h = Math.min(P.height, at + r.h + PAD) - y0; if (w < 8 || h < 8) { if (by) out.push({ t: r.t, pct: 0, by }); continue; }
    const one = cut(P, x0, y0, w, h); let best = null;
    for (let i = -REACH; i <= REACH && !(best < 1 && best !== null); i += 1) for (let j = -REACH; j <= REACH; j += 1) { const x = x0 + dx + i; const y = y0 + dy + j; if (x < 0 || y < 0 || x + w > Q.width || y + h > Q.height) continue; const v = (100 * match(one, cut(Q, x, y, w, h), null, w, h, { threshold: 0.1 })) / (w * h); if (best === null || v < best) best = v; }
    if (by || (best !== null && best > LIMIT)) out.push({ t: r.t, pct: Number((best || 0).toFixed(1)), by });
  }
  return out.sort((a, b2) => !!b2.by - !!a.by || b2.pct - a.pct);
}
/** In words, for a note. Pure. */
export function sayApart(list, files) {
  const way = ([x, y]) => (Math.abs(x) >= Math.abs(y) ? `${Math.abs(x)} px further ${x < 0 ? 'left' : 'right'}` : `${Math.abs(y)} px ${y < 0 ? 'higher' : 'lower'}`);
  const names = list.slice(0, SHOWN).map((x) => `"${x.t.slice(0, 40)}"${x.by ? ` (stands ${way(x.by)})` : ''}`).join(', ');
  return `${names}${list.length > SHOWN ? ` and ${list.length - SHOWN} more` : ''}: the words are right, how they are drawn is not (the width, place and colour of a button, the ground, the letters). Lay the two pictures beside each other: ${files.join(', ')}`;
}
