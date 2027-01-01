/* eslint-disable no-restricted-syntax, max-len, object-curly-newline, no-use-before-define, no-continue */
/**
 * skills/replica/scripts/actions-compare.mjs
 *
 * Does our page do what the live page does? Compares two records of actions-use.mjs. No browser, no files. A library: no CLI.
 */
import { wouldChange } from './actions-in-page.mjs';
import { sayApart, wordsApart } from './opened-words.mjs';

// what a control is called, in the languages of most sites
export const RULES = 29; // raise it when the same two records get another answer: pages that were judged are then compared again, without using anything
export const CLOSE = /^(close|dismiss|hide|schlie|fermer|cerrar|chiudi|sluit|luk\b|stäng|(cancel|abbrechen|annuler|cancelar|annulla|annuleren)$)/i;
export const BACK = /^(back|return|main menu|previous menu|zurück|retour|volver|atrás|indietro|terug)\b/i;
export const NEXT = /\b(next|forward|nächste|suivant|siguiente|avanti|volgende)\b/i;
export const MORE = /\b(load|show|see|view) (more|all)\b|mehr (anzeigen|laden)|voir plus|ver más|mostra altro|toon meer/i;
const STEP = /\b(next|prev(ious)?|nächste|vorherige|suivant|précédent|siguiente|anterior|volgende|vorige)\b|\b(slide|carousel|page|item)\b.*\d|^\d+$/i;
/** A slider's arrow, or one of its dots. Pure. */
export const isArrow = (c) => STEP.test(nameOf(c)) && !/\d/.test(nameOf(c)); export const isDot = (c) => STEP.test(nameOf(c)) && /\d/.test(nameOf(c));
/** Why a control was listed and not used. */
export const UNUSED = { foreign: "another company's", off: 'switched off', form: 'part of a form', choice: 'a choice with no form around it', time: 'no time left', link: 'a link like its neighbours', like: 'like its neighbours', reach: 'out of reach', under: 'under a panel that stays open', gone: 'no longer there', kind: 'like others that were used, which all did the same', left: 'the page was left before', header: 'same header as an earlier page', changes: 'would change something', stopped: 'not pressed through: would change something' };
/** The same in words, with what lies over it. Pure. */
export const sayUnused = (c) => (!c.over ? c.unused : c.over.at ? `${c.unused}, ${c.over.by} lies over it at ${c.over.at.join(', ')}` : `${c.unused}, ${c.over.by}`);
export const SHUT_MS = 1200; // a menu that opens under the mouse may take this long to go after the mouse has left it: many wait a moment, so that a hand that slips loses nothing
export const PLACE_TOL = 8; // px an open panel may be away from its place
const MENU_TOP = 300; // px from the top of a page in which a header's own controls stand
const INSTEAD = 0.6; // the least share of what the live page shows or moves that ours has to have in its place. Two states of one panel are seldom equally long, so not 1; a panel with only its heading, or half empty, stays below it
const WORDS_MAX = 1; // % of the pixels of the opened words that may differ where their boxes stand elsewhere: more than that, and they do
const LOOKS_MAX = 10; // % of an open area that may differ before it is noted
const STRIP_MIN = 20; // % of the strip between a control's edge here and on the live page that has to be drawn differently: the area of a link that nobody sees may be as wide as it likes
const words = (t) => String(t || '').toLowerCase().normalize('NFKC').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
/** What a visitor would call it: the words on it, or what it says of itself where it bears only a sign. */
export const nameOf = (c) => (words(c.text).length ? c.text : c.says || c.text || '');
const bag = (rows) => { const m = new Map(); rows.filter((r) => r.k === 'text' || r.k === 'field').forEach((r) => words(r.t).forEach((w) => m.set(w, (m.get(w) || 0) + 1))); return m; };
/** What changed, in a few words. Pure. */
export const told = (rows) => some(rows.map((r) => (r.t ? `"${r.t.slice(0, 30)}"` : r.k)), 4, ', ');
const lost = (a, b) => [...a].flatMap(([w, n]) => Array(Math.max(0, n - (b.get(w) || 0))).fill(w)); // the words of a that b does not have
const net = (a, b) => { const m = new Map(); lost(bag(a), bag(b)).forEach((w) => m.set(w, (m.get(w) || 0) + 1)); return m; };
const overlap = (a, b) => { const x = new Set(words(a)); const y = new Set(words(b)); return x.size && y.size ? [...x].filter((w) => y.has(w)).length / Math.max(x.size, y.size) : 0; };
const some = (list, n, sep = ' ') => list.slice(0, n).join(sep) + (list.length > n ? ` … (${list.length})` : '');
/**
 * Which menu this is, by the controls a header has at its place at the top: their words, height on the page and size. Not the header's key, in which every page has its own link marked and its own
 * path: nine pages with one menu had nine of them. Two records of one menu say the same, '' = none there. Pure.
 */
export const menuOf = (record) => ((record || {}).controls || []).filter((c) => c.at === 'header' && !c.foreign && c.y < MENU_TOP).map((c) => [nameOf(c), ...[c.y, c.w, c.h].map((n) => Math.round(n / 4))].join('|')).sort().join('\n');
/** The number of the page an address asks for: ?page=3, /page/3. */
const pageNo = (a) => { const m = /[?&](?:page|paged|pg|p)=(\d+)|\/page\/(\d+)/i.exec(a || ''); return m ? Number(m[1] ?? m[2]) : null; };
/** Do both links lead to the same place in the page? The name of the place may stand on a heading here and on the box around it there. */
const sameChapter = (a, b) => { const [x, y] = [a, b].map((t) => words(t).join(' ')); return !x || y.includes(x.slice(0, 40).trim()) || (!!y && x.includes(y.slice(0, 40).trim())); };
/** A link to a place we do not have. Where the heading it leads to on the live page stands here, what to do: the platform makes a heading's id from its words. */
const noPlace = (l, b) => {
  const says = (t) => words(t).join(' '); const h = says(l.there) && (b.heads || []).find((x) => says(x.t) && `${says(l.there)} `.startsWith(`${says(x.t)} `));
  return `there is no #${b.to} on the page${h ? `; its heading "${h.t.slice(0, 40)}" is there${h.id ? ` with the id "${h.id}"` : ''}: the platform makes the id from the words, so let your code set the live page's id on it` : ''}`;
};
/** Where a control is now: a panel that opened may have moved it. */
const now = (c) => (c.after?.shows ? c.after.y : c.y);

/**
 * What the live page shows, without the words of its drawings (`drawn`: actions-in-page.mjs) that stand in the alternative text of a picture of ours in the same place: a drawing is
 * one picture here (SKILL.md), and a word that is not in it stays asked for. With a name, the drawing's name counts for all its words. Where ours writes the
 * words as text, once for each time, they are compared as text: a picture beside them that happens to name them is another one. down = px ours stands lower. Pure.
 */
export function asPicture(rows, ours, down = 0) {
  const pictures = ours.filter((r) => r.k === 'img' && words(r.t).length).map((r) => ({ ...r, has: new Set(words(r.t)) })); if (!pictures.length || !rows.some((r) => r.drawn)) return rows;
  const on = (r, p) => r.x === undefined || p.x === undefined || [0, down].some((d) => { const x = r.x + r.w / 2; const y = r.y + r.h / 2 + d; return x >= p.x - PLACE_TOL && x <= p.x + p.w + PLACE_TOL && y >= p.y - PLACE_TOL && y <= p.y + p.h + PLACE_TOL; });
  const key = (r) => words(r.t).join(' '); const written = new Map(); const count = (r, n) => written.set(key(r), (written.get(key(r)) || 0) + n); const over = (r) => (r.k === 'text' && r.drawn && !r.href ? pictures.filter((p) => on(r, p)) : []);
  ours.filter((r) => r.k === 'text').forEach((r) => count(r, 1)); rows.filter((r) => r.k === 'text' && !over(r).length).forEach((r) => count(r, -1));
  return rows.flatMap((r) => {
    const its = over(r); if (!its.length) return [r]; if (written.get(key(r)) > 0) { count(r, -1); return [r]; } if (typeof r.drawn === 'string' && its.some((p) => words(r.drawn).every((w) => p.has.has(w)))) return [];
    const left = its.map((p) => words(r.t).filter((w) => !p.has.has(w))).sort((a, b) => a.length - b.length)[0]; return left.length ? [{ ...r, t: left.join(' ') }] : [];
  });
}
/** Pairs the controls of the two sides: first by their words, then by their place, measured from the nearest pair already found. → { got: Map live index → build index, extra } */
export function pairs(L, B) {
  const got = new Map(); const taken = new Set();
  const each = (score) => {
    const all = [];
    L.forEach((l, i) => { if (!got.has(i)) B.forEach((b, j) => { if (taken.has(j) || (b.foreign && !l.foreign) || (l.kind === 'field') !== (b.kind === 'field')) return; const s = score(l, b, i); if (s > 0) all.push({ s, i, j }); }); });
    all.sort((p, q) => q.s - p.s).forEach(({ i, j }) => { if (!got.has(i) && !taken.has(j)) { got.set(i, j); taken.add(j); } });
  };
  const number = (c) => (/\b(slide|carousel|page|item)\b/i.test(c.says) ? Number((c.says.match(/\d+/) || [0])[0]) : 0); const numbers = (l, b) => number(l) && number(b);
  const alike = (l, b) => (numbers(l, b) ? Number(number(l) === number(b)) : l.text && l.text === b.text ? 1 : l.text && b.text ? overlap(l.text, b.text) : Math.max(overlap(l.says, b.says), overlap(nameOf(l), nameOf(b))));
  const once = (list, c) => list.filter((o) => nameOf(o) === nameOf(c)).length === 1;
  // names can differ in capitals only ("More about us", "More About Us"): the very same name goes first, then the one that leads to the same chapter
  const same = (l, b) => (nameOf(l) && nameOf(l) === nameOf(b) ? 1 : 0) + (l.to && l.to === b.to ? 0.7 : 0);
  each((l, b) => { const w = alike(l, b); return w > 0.6 && once(L, l) && once(B, b) ? w + same(l, b) + (l.at === b.at ? 0.5 : 0) + (b.did ? 0.1 : 0) : 0; });
  const shift = L.map((l) => { let best = null; got.forEach((j, i) => { const d = Math.abs(L[i].y - l.y) + (L[i].at === l.at ? 0 : 1e5); if (!best || d < best.d) best = { d, y: B[j].y - L[i].y }; }); return best ? best.y : 0; });
  const apart = (l, b, i) => { // null: too far to be the same one
    const both = Math.min(l.x + l.w / 2, b.x + b.w / 2) - Math.max(l.x - l.w / 2, b.x - b.w / 2); const dy = Math.min(Math.abs(b.y - l.y - shift[i]), Math.abs(b.y - l.y));
    return (both >= Math.min(l.w, b.w) * 0.5 || Math.abs(l.x - b.x) <= 40) && dy <= 80 ? (Math.abs(l.x - b.x) + dy) / 200 : null;
  };
  each((l, b, i) => { const f = apart(l, b, i); return f !== null && alike(l, b) > 0.6 ? 3 - f + same(l, b) / 4 : 0; });
  each((l, b, i) => { const f = apart(l, b, i); return f === null || (numbers(l, b) && number(l) !== number(b)) ? 0 : 1.5 - f; });
  each((l, b, i) => (alike(l, b) > 0.6 && !apart(l, b, i) ? 0.5 + same(l, b) : 0));
  // a field without a name on one side: the only one of its size in its column, not far away
  const field = (l, b) => l.kind === 'field' && b.kind === 'field' && (!nameOf(l) || !nameOf(b)) && [l.x - b.x, l.w - b.w, l.h - b.h].every((d) => Math.abs(d) <= 8);
  each((l, b) => (field(l, b) && Math.abs(l.y - b.y) <= Math.max(200, l.y / 20) && L.filter((o, i) => !got.has(i) && field(o, b)).length === 1 && B.filter((o, j) => !taken.has(j) && field(l, o)).length === 1 ? 0.4 : 0));
  // one without a name, in a row that stood elsewhere at that moment: the one that leads to the same address
  const leads = (c) => { try { const u = new URL(c.did.goes); return u.pathname + u.search; } catch { return null; } };
  each((l, b) => (l.kind === b.kind && (!nameOf(l) || !nameOf(b)) && leads(l) && leads(l) === leads(b) ? 0.4 : 0));
  return { got, extra: B.filter((_, j) => !taken.has(j)) };
}

const BESIDE = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]]; // one px beside is the same picture
/** The opened area of both sides, laid on each other: how many of its pixels differ, in per cent; null = nothing to compare. read(side, control) → PNG or null; match = pixelmatch. */
export function openedArea(l, b, { read, match }) {
  const d = l.did; if (!d.box || !b.did.box || !d.picture || !b.did.picture) return null; const A = read('live', l); const B = read('build', b); if (!A || !B) return null;
  const shift = Math.round(now(b) - b.did.picture.y - (now(l) - d.picture.y)); const top = d.box.y - d.picture.y; const foot = d.box.b - d.picture.y;
  const x0 = Math.max(0, d.box.x - 4); const y0 = Math.round(Math.max(0, -shift, top - 4)); const w = Math.floor(Math.min(A.width, B.width, d.box.r + 4) - x0); const h = Math.floor(Math.min(A.height, B.height - shift, foot + 4) - y0);
  if (w < 8 || h < 8) return null;
  const cut = (img, x, y) => { const o = Buffer.alloc(w * h * 4); for (let i = 0; i < h; i += 1) img.data.copy(o, i * w * 4, ((y + i) * img.width + x) * 4, ((y + i) * img.width + x + w) * 4); return o; };
  const one = cut(A, x0, y0); let best = Infinity;
  for (const [dx, dy] of BESIDE) {
    const x = x0 + dx; const y = y0 + shift + dy; if (x < 0 || x + w > B.width || y < 0 || y + h > B.height) continue;
    best = Math.min(best, match(one, cut(B, x, y), null, w, h, { threshold: 0.1 })); if (best / (w * h) < 0.003) break;
  }
  return Number.isFinite(best) ? Number(((100 * best) / (w * h)).toFixed(2)) : null;
}
/**
 * The words of the opened area alone, in both pictures: per cent of the pixels of their boxes (both sides' boxes together) that differ; null = not to be
 * told. A box can begin beside its words (padding here, a margin there), the page behind a menu shows, and a page can have scrolled under what stands
 * still in the window: so at the place seen from the control, or at the same place of the window. Pure.
 */
export function drawnWords(l, b, { read, match }) {
  if (!l.did.picture || !b.did.picture) return null; const A = read('live', l); const B = read('build', b); if (!A || !B) return null;
  const w = Math.min(A.width, B.width); let least = null; const boxes = (c) => c.did.appeared.filter((r) => r.k === 'text').map((r) => ({ x: r.x, y: r.y - c.did.picture.y, r: r.x + r.w, b: r.y - c.did.picture.y + r.h }));
  for (const shift of new Set([Math.round(now(b) - b.did.picture.y - (now(l) - l.did.picture.y)), 0])) {
    const y0 = Math.max(0, -shift); const h = Math.min(A.height, B.height - shift) - y0; if (h < 8) continue; // eslint-disable-line no-continue
    const at = new Uint8Array(w * h); let all = 0; const of = [...boxes(l), ...boxes(b).map((r) => ({ ...r, y: r.y - shift, b: r.b - shift }))];
    for (const r of of) { all += (r.r - r.x) * (r.b - r.y); for (let y = Math.max(0, r.y - y0); y < Math.min(h, r.b - y0); y += 1) at.fill(1, y * w + Math.min(w, Math.max(0, r.x)), y * w + Math.min(w, Math.max(0, r.r))); }
    const n = at.reduce((x, v) => x + v, 0); if (n < all / 4) continue; // eslint-disable-line no-continue -- half of the words are outside the pictures (each is in the sum twice)
    const cut = (img, right, down) => { const o = Buffer.alloc(w * h * 4, 255); for (let i = 0; i < at.length; i += 1) if (at[i]) { const x = (i % w) + right; const y = Math.floor(i / w) + y0 + down; if (x >= 0 && x < img.width && y >= 0 && y < img.height) img.data.copy(o, i * 4, (y * img.width + x) * 4, (y * img.width + x) * 4 + 4); } return o; };
    const one = cut(A, 0, 0); for (const [dx, dy] of BESIDE) { const pct = (100 * match(one, cut(B, dx, shift + dy), null, w, h, { threshold: 0.1 })) / n; if (least === null || pct < least) least = pct; if (least < 0.3) return Number(least.toFixed(2)); }
  }
  return least === null ? null : Number(least.toFixed(2));
}
/**
 * A control in an opened panel whose edge stands elsewhere than on the live page: { off: [{ side, live, ours }], drawn: per cent of the strip between the two edges that differ, ground:
 * the same for what both sides have in common; null = no picture shows it }. null where its edges stand right. shots = pairs of controls whose pictures show it: the one that opened the
 * panel, the control itself after its use. A light highlight on white is a real difference, so each pixel's colour is asked, and not pixelmatch. Pure.
 */
export function edgesApart(l, b, shots, { read }) {
  const [p, q] = [l, b].map((c) => ({ left: c.x - c.w / 2, right: c.x + c.w / 2 })); const off = ['left', 'right'].filter((k) => Math.abs(q[k] - p[k]) > PLACE_TOL).map((side) => ({ side, live: Math.round(p[side]), ours: Math.round(q[side]) })); if (!off.length) return null;
  const h = Math.floor(Math.min(l.h, b.h)) - 2; let best = null;
  for (const [i, [m, n]] of shots.entries()) {
    if (!m.did?.picture || !n.did?.picture || h < 4) continue; const A = read('live', m); const B = read('build', n); if (!A || !B) continue; // eslint-disable-line no-continue
    const [ya, yb] = [[l, m], [b, n]].map(([c, s]) => Math.round((i ? now(c) : c.y) - s.did.picture.y - h / 2)); if (ya < 0 || yb < 0 || ya + h > A.height || yb + h > B.height) continue; // eslint-disable-line no-continue
    const differ = (from, to) => { // of these columns; null: outside the pictures, or too few to tell
      const x0 = Math.ceil(from) + 1; const x1 = Math.floor(to) - 1; if (x0 < 0 || x1 > Math.min(A.width, B.width) || x1 - x0 < 2) return null; let all = 0;
      for (let y = 0; y < h; y += 1) for (let x = x0; x < x1; x += 1) { const u = ((ya + y) * A.width + x) * 4; const v = ((yb + y) * B.width + x) * 4; if (0.299 * Math.abs(A.data[u] - B.data[v]) + 0.587 * Math.abs(A.data[u + 1] - B.data[v + 1]) + 0.114 * Math.abs(A.data[u + 2] - B.data[v + 2]) > 6) all += 1; }
      return (100 * all) / (h * (x1 - x0));
    };
    const strips = off.map((o) => differ(Math.min(p[o.side], q[o.side]), Math.max(p[o.side], q[o.side]))).filter((v) => v !== null); if (!strips.length) continue; // eslint-disable-line no-continue
    const now1 = { drawn: Math.round(Math.max(...strips)), ground: Math.round(differ(Math.max(p.left, q.left), Math.min(p.right, q.right)) ?? 0) }; const plain = (x) => (x.drawn < STRIP_MIN ? 0 : x.ground < x.drawn * 0.8 ? 2 : 1); if (!best || plain(now1) > plain(best)) best = now1;
  }
  return { off, drawn: best && best.drawn, ground: best && best.ground };
}
/** The same link in two looks: called the same, to the same place, and it stands about there (`near` px). Another one of that name elsewhere is another link. Pure. */
export const sameLink = (a, b, near = 150) => a.to === b.to && nameOf(a) === nameOf(b) && Math.abs(a.x - b.x) <= near && Math.abs(a.y - b.y) <= near;
/** All that is inside these controls, however deep. */
const inner = (list) => list.flatMap((c) => (c.inside || []).flatMap((x) => [x, ...inner([x])]));
/**
 * Links of ours to a place in their own page that is not there: pressed they do nothing, or they were left out beside chapter links that work. The live page is asked only whether its own do the same
 * (the same place, or the same words; for one that stood in a card while its controls were used, `nowhere`: the same link at about the same place), and where its link leads. A link our script answers (a panel, a closing cross) or that is another company's is none. Pure.
 */
export function deadPlaces(live, build) {
  const all = (r) => [...r.controls, ...inner(r.controls)]; const nowhere = all(live).filter((l) => l.to && l.there === null); const told = new Set();
  const still = (d) => !d.appeared.length && !d.gone.length && !d.media.length && [d.dx, d.dy, d.scroll].every((v) => Math.abs(v || 0) < 3);
  return all(build).filter((b) => b.to && b.there === null && !b.foreign && (b.did ? still(b.did) && (!b.did.goes || b.did.goes.endsWith(`#${b.to}`)) : b.unused === UNUSED.link) && !nowhere.some((l) => l.to === b.to || (nameOf(l) && nameOf(l) === nameOf(b))) && !(live.nowhere || []).some((l) => sameLink(l, b))).flatMap((b) => {
    if (told.has(`${b.to} ${nameOf(b)}`)) return []; told.add(`${b.to} ${nameOf(b)}`); const there = (live.links || []).find((x) => { const [page, to] = (x.href || '').split('#'); return page && to === b.to; });
    return [{ control: [nameOf(b).slice(0, 40)], what: 'leads nowhere', detail: `there is no #${b.to} on the page${there ? `, on the live page a link leads to ${there.href.slice(0, 200)}` : ''}`, ...(b.at === 'header' ? { header: true } : {}) }];
  });
}
/**
 * What a visitor can use on our page and not on the live one: a control of ours with words on it, which was used, belongs to none of the live page's, and whose words the live page shows
 * nowhere at this width: on a control, inside one, on a link, or as a text, also in several pieces, or in its frozen picture (`seen`, texts): a list that came into the picture may
 * be missing in the load in which it was used. One with a name only (aria-label) says nothing: on the live page the same one often has another name or none.
 * Not told either: another company's, one that came only later, the header's (its page has it), arrows, dots and Close; and none of a kind of which the live page has one without
 * a name that was not found here (`lost`): that one is told as missing, and ours may be its copy. Pure.
 */
export function onlyOurs(live, build, taken, lost = [], seen = []) {
  const mute = new Set(lost.filter((l) => !words(nameOf(l)).length).map((l) => l.kind));
  const flat = (c) => words(c).join(' '); const shown = new Set([...inner(live.controls), ...live.controls].flatMap((c) => [c.text, c.says, nameOf(c)]).concat((live.links || []).map((x) => x.t), live.words || [], seen).map(flat)); const long = [...shown].join(' | ');
  const inPieces = (list) => { let i = 0; while (i < list.length) { let j = list.length; while (j > i && !((t) => t.length >= 12 && long.includes(t))(list.slice(i, j).join(' '))) j -= 1; if (j === i && !/^\d+$/.test(list[i])) return false; i = Math.max(j, i + 1); } return true; };
  return build.controls.filter((b, j) => { const n = flat(b.text); return !taken.has(j) && n && b.did && !b.did.none && !mute.has(b.kind) && !b.foreign && !b.late && b.at !== 'header' && !isArrow(b) && !isDot(b) && !CLOSE.test(nameOf(b)) && !shown.has(n) && !(n.length >= 12 && inPieces(words(b.text))); });
}
/** Posts of a social network: other ones every day. */
const isFeed = (d) => { const h = d.appeared.filter((r) => r.href); return h.length > 2 && h.filter((r) => /\/\/(www\.)?(instagram|facebook|tiktok|twitter|x|pinterest)\.com/.test(r.href)).length > h.length / 2; };
const pageOf = (c) => (c.dir || '').split(/[\\/]/).at(-2); // menus used on another page have that page behind them
/** The texts that both sides show once, in pairs. */
const sameTexts = (live, build) => { const once = (rows) => { const n = new Map(); rows.filter((x) => x.k === 'text' && x.t && x.w > 0 && x.h > 0).forEach((x) => n.set(x.t, n.has(x.t) ? null : x)); return n; }; const b = once(build); return [...once(live)].flatMap(([t, l]) => (l && b.get(t) ? [[l, b.get(t)]] : [])); };
const sizes = ([l, b]) => `${b.w} × ${b.h} px here, ${l.w} × ${l.h} there`;
/** Texts of an opened panel that end past the screen on our page and fit on the live one. A visitor cannot read their end, also where a box around them scrolls sideways. Of texts inside each other the inner one. Pure. */
export function pastScreen(live, build, width) {
  const out = sameTexts(live, build).filter(([l, b]) => b.x + b.w > width + 3 && l.x + l.w <= width + 3 && l.x < width && b.x < width); const has = ([, a], [, b]) => a !== b && a.x <= b.x && a.y <= b.y && a.x + a.w >= b.x + b.w && a.y + a.h >= b.y + b.h && a.h > b.h;
  return out.filter((a) => !out.some((b) => has(a, b)));
}
/** The text of a panel that is so much higher here that it may be what moves the rest: larger type, or more lines. Pure. */
const higher = (live, build) => sameTexts(live, build).filter(([l, b]) => b.h > l.h * 1.12 && b.h - l.h > 3).sort(([l, b], [m, c]) => c.h / m.h - b.h / l.h)[0] || null;
const textBox = (rows) => { const r = rows.filter((x) => x.k === 'text'); return r.length ? { left: Math.min(...r.map((x) => x.x)), top: Math.min(...r.map((x) => x.y)), right: Math.max(...r.map((x) => x.x + x.w)), bottom: Math.max(...r.map((x) => x.y + x.h)) } : null; };

/**
 * What the live page's frozen picture shows and was not there when the page was used: a list whose data had not come. items = the picture's texts (contentPresence), live = the record of
 * the actions. Read as words, for the two cut a text at other places. A heading is enough, or three texts: less than that is a line nobody sees, or a counter. Not what plays by itself. → [{ k, t, y }]. Pure.
 */
export function notCome(items, live) {
  const said = new Set([...(live.words || []), ...(live.links || []).map((x) => x.t), ...live.controls.flatMap((c) => [c.text, c.says])].flatMap(words)); if (!said.size) return [];
  const plays = (i) => (live.plays || []).some((p) => i.x < p.x + p.w && i.x + i.w > p.x && i.y < p.y + p.h && i.y + i.h > p.y);
  const l = (items || []).filter((i) => i.state === 'visible' && /^(text|heading|button)$/.test(i.kind) && i.text && i.y >= 0 && !plays(i)).filter((i) => { const w = words(i.text); const n = w.filter((x) => said.has(x)).length; return w.length === 1 ? !n : n < w.length - 1 && n * 2 < w.length; });
  return l.length >= 3 || l.some((i) => i.kind === 'heading') ? l.map((i) => ({ k: i.kind, t: i.text.slice(0, 80), y: Math.round(i.y) })) : [];
}
/** The same in words. Pure. */
export const sayNotCome = (l) => `${l.length} text(s) of the live page had not come when it was used: ${l.slice(0, 4).map((x) => `"${x.t}"`).join(', ')}${l.length > 4 ? ', …' : ''} (y ${Math.min(...l.map((x) => x.y))} to ${Math.max(...l.map((x) => x.y))})`;

/** One part of a live record's `start` (startNow) in words. Pure. */
export const sayStart = (m) => (m.box ? `${m.box} at y ${m.y} is moved by ${m.to.map((v, i) => v - m.from[i]).map((v, i) => (v ? `${v} px ${i ? 'down' : 'sideways'}` : '')).filter(Boolean).join(' and ')}` : `"${m.control}" at y ${m.y} is switched ${m.off ? 'off' : 'on'}`);
/** What did not start as in the live page's picture, where a control or slider stands: up to 120 px above or below it. Pure. */
const startAt = (live, y) => (live.start || []).filter((m) => y >= m.y - 120 && y <= m.y + m.h + 120).slice(0, 3);
/** A record that ends where a control left the page (useActions), in words. Pure. */
export const sayLeft = (r) => `"${r.left.after}" left this page for ${r.left.to}, by a script that no lock stops: nothing was used after it, and ${r.left.lost ? `${r.left.lost} controls are` : 'what it had opened is'} not recorded`;
/**
 * A page's own address that stands there to be read or copied (a share field) names the host it was opened on: ours the preview. Compared as what it means, like the address of a link: the same page of the site, with the same
 * query and fragment, is equal on both; another page is not. `spell(address)` → the page, without a host where it is the site's own. → the record with "own address /the/page" in the place of such a text. Pure.
 */
export function withOwnAddress(record, spell) {
  if (!record?.controls) return record; const said = (r) => { if (!/^https?:\/\/\S+$/i.test(r.t || '')) return r; const to = spell(r.t); if (to !== '' && to[0] !== '/') return r; const { search, hash } = new URL(r.t); return { ...r, t: `own address ${to} ${search} ${hash}`.trim() }; };
  const all = (list) => list.map((c) => ({ ...c, ...(c.did ? { did: { ...c.did, appeared: c.did.appeared?.map(said), gone: c.did.gone?.map(said) } } : {}), ...(c.inside ? { inside: all(c.inside) } : {}) })); return { ...record, controls: all(record.controls) };
}
/**
 * live, build = two records. place(address, 'live' | 'build') → one spelling for the addresses that mean the same page. eyes = { read, match } of
 * openedArea, or null: the pictures are not compared. header = the record of the page our header was used on, where that is another one. seen = the texts of the live page's frozen picture (onlyOurs). → { problems: they fail the page, notes: they do not, compared }, each [{ control, what, detail }]. Pure.
 */
export function compareActions(live, build, { place, eyes = null, header = null, width = Infinity, seen = [] }) {
  [live, build, header] = [withOwnAddress(live, (h) => place(h, 'live')), withOwnAddress(build, (h) => place(h, 'build')), withOwnAddress(header, (h) => place(h, 'build'))]; // eslint-disable-line no-param-reassign
  const problems = []; const notes = []; let compared = 0; if (live.notCome?.length) notes.push({ control: ['the page'], what: 'not compared', detail: sayNotCome(live.notCome) });
  for (const [r, side] of [[live, 'live'], [build, 'our']]) if (r.left) { const c = r.controls.find((x) => nameOf(x) === r.left.after.split(' › ')[0]); problems.push({ control: [r.left.after], what: `left the ${side} page`, detail: sayLeft(r), time: true, left: true, ...(c?.at === 'header' ? { header: true } : {}) }); }
  const L = (href) => place(href, 'live'); const B = (href) => place(href, 'build');
  const addresses = (rows, spell) => new Set(rows.filter((r) => r.href).map((r) => spell(r.href)));
  // a slider is judged as a whole: which slide a dot or an arrow brings depends on the one before
  const sliders = [];
  for (const l of live.controls) {
    if (!STEP.test(nameOf(l)) || l.kind === 'page' || l.foreign) continue; const s = sliders.find((x) => Math.abs(x.y - l.y) < 60 && x.at === l.at);
    if (s) s.of.push(l); else sliders.push({ y: l.y, at: l.at, of: [l], dead: 0, open: 0 });
  }
  const sliderOf = (l) => sliders.find((s) => s.of.includes(l) && s.of.some((x) => x.did && !x.did.none));

  /** What an action shows, on both sides. */
  const opened = (l, b, say, way) => { // the last argument of say = what a second look at the live page is held against (bothSay)
    const e = b.did; const d = { ...l.did, appeared: asPicture(l.did.appeared, e.appeared, now(b) - now(l)), gone: asPicture(l.did.gone, e.gone) };
    // a word that was there before as well says nothing
    const less = (p, q, r, s) => { const n = new Set(lost(r, s)); return lost(p, q).filter((w) => n.has(w)); };
    const missing = less(bag(d.appeared), bag(e.appeared), net(d.appeared, d.gone), net(e.appeared, e.gone)); const more = less(bag(e.appeared), bag(d.appeared), net(e.appeared, e.gone), net(d.appeared, d.gone));
    if (missing.length) say('words missing', some(missing, 14), { of: missing, instead: more.length }); if (more.length) say('words too many', some(more, 14), { of: more, instead: missing.length });
    const called = (rows) => rows.filter((r) => r.k === 'field' && r.name).map((r) => words(r.name).join(' ')); const mine = called(e.appeared); const unnamed = called(d.appeared).filter((n) => !mine.includes(n)); // a filled field is read by what stands in it: who cannot see it still hears its name
    if (unnamed.length) notes.push({ control: way, what: 'a field is not called as on the live page', detail: `${some(unnamed, 4)}${mine.length ? `; ours: ${some(mine, 4)}` : ''}: its aria-label, or a label of its own` });
    const here = addresses(e.appeared, B); const there = addresses(d.appeared, L); const gone = [...there].filter((x) => !here.has(x)); if (gone.length) say('links missing', some(gone.map((x) => x || '/'), 5), { of: gone, instead: [...here].filter((x) => !there.has(x)).length });
    const past = pastScreen(l.did.appeared, e.appeared, width); if (past.length) say('ends past the screen', some(past.map(([x, y]) => `"${y.t.slice(0, 40)}" by ${y.x + y.w - width} px, on the live page it fits: ${sizes([x, y])}`), 3, '; '), { of: past.map(([x]) => x.t) });
    // a sign without a word, the cross of a card: new here, while on the other side the card before this one had it already and it stayed. That is the order of the presses and no place. A side that never shows it lacks it
    const stood = (r, o, record) => r.k === 'text' && r.t && !words(r.t).length && o.gone.some((g) => g.k === 'text' && words(g.t).length) && ![...o.gone, ...o.appeared].some((x) => x.t === r.t) && [...record.controls, ...inner(record.controls)].some((c) => c.text === r.t || [...(c.did?.appeared || []), ...(c.did?.gone || [])].some((x) => x.t === r.t));
    const p = textBox(d.appeared.filter((r) => !stood(r, e, build))); const q = textBox(e.appeared.filter((r) => !stood(r, d, live))); if (!p || !q || missing.length || more.length) return;
    const apart = (k) => { const v = q[k] - p[k]; const own = v - (now(b) - now(l)); return (k === 'top' || k === 'bottom') && Math.abs(own) < Math.abs(v) ? [own, ' from its control'] : [v, '']; }; const away = (k) => Math.abs(apart(k)[0]); // in height: on the page, or from its control, whichever is less
    const off = Object.keys(p).filter((k) => away(k) > PLACE_TOL); if (!off.some((k) => k !== 'right')) return; const drawn = eyes ? drawnWords(l, b, eyes) : null; if (drawn === null || drawn > WORDS_MAX) say('another place', ((h) => (h ? `"${h[1].t.slice(0, 40)}" is ${sizes(h)}; ` : ''))(higher(l.did.appeared, e.appeared)) + off.map((k) => { const [v, of] = apart(k); return `${k} ${v > 0 ? '+' : ''}${Math.round(v)} px${of}`; }).join(', '), { by: Object.fromEntries(off.filter((k) => k !== 'right').map((k) => [k, q[k] - p[k]])) });
  };
  /** Listed here and not used: a fault, but where the time ran out or an open panel lay over it nobody knows (`time`: neither a fault nor a pass). A panel that stays open here only is a fault of its own (does not close). */
  const unusable = (b, say, goes = null) => (b.unused === UNUSED.form && goes ? say('cannot be used', `on the live page it leads to ${goes.slice(0, 160)}: make it a link or button that goes there. A form is never sent here, so it can't pass`) : b.unused === UNUSED.under ? say('not judged', `under "${b.under}", which stays open here`, { time: true, under: true }) : say('cannot be used', sayUnused(b), b.unused === UNUSED.time ? { time: true } : b.unused === UNUSED.left ? { time: true, left: true } : {}));
  const pagers = []; // the links of a list's pages, with the number on both sides
  const one = (l, b, way, near, over) => {
    const halted = b && [...(l.did?.stopped || []), ...(b.did?.stopped || [])].join(', '); const start = startAt(live, l.y); const say = (what, detail = '', more = {}) => (halted ? note('not compared', `${what}: ${halted} was stopped, and what shows then may be its failure`) : problems.push({ control: way, what, detail, ...more, ...(start.length ? { start } : {}) })); const note = (what, detail = '') => notes.push({ control: way, what, detail }); const unknown = () => say('not judged', `not used on the live page${live.more ? `, in ${live.more.loads + 1} loads` : ''}: ${UNUSED.time}`, { time: true, there: true }); const d = l.did; const from = problems.length;
    if (l.foreign) { note('not compared', UNUSED.foreign); return; }
    // a button or a menu word that only leads away on the live page may be a link here
    const to = l.href || (d && !d.appeared.length && d.goes);
    if (to && l.kind !== 'page' && !(b?.did && !b.did.none)) { const t = L(to); if (near.some((x) => x.href && B(x.href) === t && (overlap(x.t, nameOf(l)) > 0.5 || !words(nameOf(l)).length)) || (b?.action && B(b.action) === t)) { compared += 1; return; } }
    if (!b && !d?.appeared.length && nameOf(l) && near.some((x) => x.href && overlap(x.t, nameOf(l)) > 0.8)) { compared += 1; return; }
    // on the live page it changed only what moves there anyway: nobody knows what it does, so it is said, and is no pass in silence
    if (d?.unclear && !d.apart) { note(UNCLEAR, `${b ? '' : 'not found here; '}on the live page only ${told(d.unclear)} changed`); return; } // it only moves, a picture that sways
    if (d?.unclear) { say('not judged', `${b ? '' : 'not found here; '}on the live page only ${told(d.unclear)} changed, which also moves there by itself`, { time: true, plays: true }); return; }
    if (!b) { // not used on the live page, and not found here: a note, unless the control itself is what counts
      if (d?.none) return; const sure = d || [UNUSED.form, UNUSED.link, UNUSED.like, UNUSED.changes, UNUSED.stopped].includes(l.unused);
      if (sure) say('missing', build.late ? `${build.late} of our controls were not used, ${UNUSED.time}: it may show only after one of them` : '', build.late ? { time: true } : build.left ? { time: true, left: true } : {}); else if (l.unused === UNUSED.time) unknown(); else note('not found here', `not used on the live page: ${l.unused}`); return;
    }
    if (l.kind === 'page') { const [x, y] = [l, b].map((c) => pageNo(c.href || c.did?.goes)); if (x !== null && y !== null) pagers.push({ way, x, y }); }
    const toChapter = typeof l.there === 'string' && b.to; const far = Math.max(60, (live.height || 0) / 100); let stands = false; // it stands at the chapter afterwards, as the live page does
    if (toChapter) { // a chapter link: judged by what stands at its place, also where nobody pressed it
      if (b.there === null) { say('leads nowhere', noPlace(l, b)); return; }
      if (!sameChapter(l.there, b.there)) { // the same name of the place at the same height is the same place: a slider that is drawn beside the text may stand before it in one of the documents
        const words = `"${b.there.slice(0, 40)}", on the live page "${l.there.slice(0, 40)}"`; if (l.to !== b.to || ![l.toY, b.toY].every(Number.isFinite) || Math.abs(l.toY - b.toY) > 60) { say('leads to another place', words); return; }
        note('the place it leads to begins with other words', words);
      }
      if (!d || !b.did) { compared += 1; return; }
      const tops = [d.top, b.did.top]; const known = tops.every(Number.isFinite); stands = known && Math.abs(tops[0] - tops[1]) <= far;
      if (known && !stands && Math.abs(d.scroll) > 40 && Math.abs(b.did.scroll) < 3) { compared += 1; say('scrolls nowhere', `on the live page ${d.scroll} px, to "${l.there.slice(0, 40)}"`); return; }
    }
    if (!d) { if (l.unused === UNUSED.time) { unknown(); return; } if (l.unused === UNUSED.like) note(BY_NAME); if (![UNUSED.off, UNUSED.form, UNUSED.link, UNUSED.like].includes(l.unused)) note('not compared', `not used on the live page: ${l.unused}`); return; }
    if (l.unsure) note('not checked', 'whether it opens something here before it leads away');
    if (d.none) return; if (b.unused === UNUSED.stopped || (b.unused === UNUSED.form && wouldChange(nameOf(l)))) { note('not compared', `not used here: ${b.unused === UNUSED.form ? UNUSED.changes : b.unused}${b.stopped ? ` (${b.stopped.join(', ')})` : ''}`); return; }
    // the live page's was used, so it opens something. That ours is not pressed is no reason to pass it
    if (b.unused === UNUSED.changes) { say('cannot be used', 'on the live page it opens something and says so (aria-expanded). Here it only has a name that would change something, and is not pressed: say it on ours too'); return; }
    compared += 1; const e = b.did;
    const slider = sliderOf(l); if (slider && isDot(l) && (!e || e.none)) { if (!e) { if (b.unused === UNUSED.time) slider.open += 1; else unusable(b, say); return; } const dots = slider.of.filter(isDot); if (e.sure || (l !== dots[0] && l !== dots.at(-1))) slider.dead += 1; return; } // the first or last dot may already be the current one, unless it was pressed again after another one (`sure`)
    const only = Math.abs(d.scroll) > 40 && !d.appeared.length; // all it does on the live page is to bring the visitor to another place
    if (!e && only && b.unused === UNUSED.link && b.to && Number.isFinite(d.stands)) { // a link to a chapter, not pressed because its neighbours were good: where does its chapter start? Up to 100 px below the edge, under a header that stays
      if (b.there === null) say('leads nowhere', noPlace(l, b)); else if (Math.abs(b.toY - d.stands) > far + 100) say('scrolls elsewhere', `to ${b.toY} px, on the live page to ${d.stands}`, { by: { scroll: b.toY - d.stands } }); return;
    }
    // an arrow that takes a picture away and brings none leaves an empty place: a fault of the live page, not to be copied. A filter, and what closes, are no arrows
    if (slider && !isDot(l) && !CLOSE.test(nameOf(l)) && d.gone.length && !d.appeared.length && !d.dx && !d.dy && !d.goes && !d.media.length && Math.abs(d.scroll) < 3 && (!e || e.none)) { if (!d.settled) say(live.again ? 'not judged' : ONCE_MORE, `on the live page it hides ${some(d.gone.map((g) => (g.t || g.k || '').slice(0, 40)), 2, ' / ')}, and nobody saw whether something comes in its place${live.again ? ', in two looks' : ''}; ours does nothing`, { time: true, live: true }); else note(EMPTIES, `it hides ${some(d.gone.map((g) => (g.t || g.k || '').slice(0, 40)), 2, ' / ')} and nothing comes in its place; here it stays`); return; }
    if (b.unused === UNUSED.kind) { say('not judged', `it was not used here, for others that are made alike speak for it, and on the live page it was`, { time: true }); return; } if (!e) { unusable(b, say, d.goes); return; }
    if (e.none && e.apart && e.untold) { say('not judged', `here only ${told(e.unclear)} changed, which also moves by itself, and it was not used a second time`, { time: true }); return; }
    if (e.none && e.untold && d.second) { say('not judged', 'what it brings may stand there already, and it could not be pressed again after another one', { time: true }); return; }
    if (e.none) { say('does nothing', `on the live page it ${d.appeared.length ? `shows ${some(d.appeared.filter((r) => r.t).map((r) => r.t.slice(0, 40)), 3, ' / ')}` : d.dx ? 'moves' : d.runs ? 'sets something moving that does not stop' : d.goes ? `goes to ${L(d.goes) || '/'}` : d.gone.length ? `hides ${some(d.gone.map((g) => g.t.slice(0, 40)), 2, ' / ')}` : d.media.join() || 'scrolls'}${e.unclear ? `; here only what also moves by itself changed: ${told(e.unclear)}` : ''}`); return; }
    if (!!e.second !== !!d.second && !(d.second ? e : d).appeared.length) return; // pressed on one side while it was the current one of its group: what it brings was not seen there
    if (d.by !== e.by && d.appeared.length && [d.by, e.by].includes('hover')) say('opens another way', `${d.by === 'hover' ? 'pointed at' : 'pressed'} on the live page, ${e.by === 'hover' ? 'pointed at' : 'pressed'} here`);
    if (l.kind === 'page') { if (!e.goes && !e.appeared.length) say('does nothing', 'it shows another part of the list on the live page'); } else if (d.goes) { if (!e.goes && stands) { /* the address already named the chapter: the same link was used before */ } else if (!e.goes) say('goes nowhere', `to ${L(d.goes) || '/'} on the live page`); else if (L(d.goes) !== B(e.goes)) say('goes elsewhere', `to ${B(e.goes) || '/'}, on the live page to ${L(d.goes) || '/'}`); }
    const hides = CLOSE.test(nameOf(l)); const pct = eyes && d.appeared.length ? openedArea(l, b, eyes) : null;
    if (d.appeared.length && !hides && !slider && !isFeed(d)) opened(l, b, say, way);
    else if (d.gone.length && !d.appeared.length && !slider) { // a filter: what it takes away
      if (!e.gone.length) say('hides nothing', some(d.gone.map((g) => g.t.slice(0, 40)), 2, ' / '));
      // one level up: how much was open below depends on what was used before. What counts is the level it stands on, as it was when it opened (`over`)
      else { const up = BACK.test(nameOf(l)) && over?.length ? new Set(over.map((r) => r.t)) : null; const p = net(asPicture(up ? d.gone.filter((r) => up.has(r.t)) : d.gone, e.gone), d.appeared); const q = net(e.gone, e.appeared); const stays = lost(p, q); const more = BACK.test(nameOf(l)) ? [] : lost(q, p); if (stays.length || more.length) say('hides something else', [stays.length ? `stays: ${some(stays, 8)}` : '', more.length ? `is gone: ${some(more, 8)}` : ''].filter(Boolean).join('; '), { of: [...stays.map((w) => `stays ${w}`), ...more.map((w) => `gone ${w}`)], instead: 2 * Math.min(stays.length, lost(q, p).length) }); }
    } else if (hides && d.gone.length && !e.gone.length) say('hides nothing', some(d.gone.map((g) => g.t.slice(0, 40)), 2, ' / '));
    if (d.dx && !d.appeared.length && Math.abs(d.dx - e.dx) > Math.max(12, Math.abs(d.dx) * 0.1)) say('moves another way', `${e.dx} px, on the live page ${d.dx}`, { by: { dx: e.dx - d.dx }, instead: Math.abs(e.dx / d.dx) });
    if (d.media.length && !e.media.length) say('plays nothing', `the film ${d.media.join()} on the live page`);
    // not for a chapter link, whose place was compared, nor for a button that closes: the page moves up under what it takes away
    // what counts is the place it reaches, or the way it goes: the two pages may have stood at different places before
    if (!hides && !toChapter && only && Math.abs(d.scroll - e.scroll) > far && !(Math.abs(d.stands - e.stands) <= far && Math.abs(e.scroll) > 40)) say('scrolls elsewhere', `${e.scroll} px, on the live page ${d.scroll}`, { by: { scroll: e.scroll - d.scroll }, instead: Math.abs(e.scroll / d.scroll) });
    // gone by itself is as good as closed only where the live page's goes by itself too. Which it was is known where it was gone at once
    if (l.closed && b.closed === false && b.went && !l.atOnce) note(ALONE);
    else if (l.closed && b.closed === false) { if (l.shut === 'press' && b.shut === 'link') note('not compared', 'the live page closes it by pressing its button again; here it is a link to another page, which is not pressed for that'); else say('does not close', b.did?.by === 'hover' ? `it still stands ${SHUT_MS / 1000} s after the mouse has left it` : ''); }
    const right = pageOf(l) === pageOf(b) && !hides && !slider && problems.length === from; const other = right && eyes && d.appeared.length && !isFeed(d) ? wordsApart(l, b, eyes) : [];
    if (other.length) note(DRAWN, sayApart(other, [l, b].map((c) => `${c.dir || ''}/${c.did.picture.f}`))); else if (right && pct > LOOKS_MAX) note('looks different', `${pct} % of the opened area`);
    if (l.inside?.length) { const pair = level(l.inside, b.inside || [], way, e.appeared, d.appeared); if (b.inside?.length) edges(l, b, way, pair); }
  };
  // what our header opens, on this page or on the one it was used on: the controls in it, and what else it showed. An opening that changed as much as it
  // showed is not looked into (actions-use), its rows are all that is known of it
  const heads = [...build.controls, ...(header ? header.controls.filter((c) => c.at === 'header') : [])]; const insides = inner(heads); const rowsOf = heads.filter((c) => c.at === 'header' && c.did && !c.did.none).map((c) => c.did.appeared);
  const inHeader = (l) => l.late && l.at === 'header' && rowsOf.some((rows) => {
    const field = (r) => r.k === 'field'; const name = words(nameOf(l)).join(' '); if (l.kind === 'field') return rows.some((r) => field(r) && (!name || !words(r.t).length || overlap(r.t, nameOf(l)) > 0.5));
    if (l.kind === 'send') return rows.some((r) => field(r) && rows.some((q) => q.k === 'img' && Math.abs(q.y + q.h / 2 - r.y - r.h / 2) < 30)); // the picture that sends it
    return !!name && rows.some((r) => words(r.t).join(' ') === name);
  });
  /** The controls in an opened panel that start or end elsewhere, where a visitor sees it: one line for the panel, however many they are. */
  const edges = (l, b, way, pair) => {
    if (!eyes || problems.some((p) => p.control === way && p.what === 'another place')) return; const cache = new Map(); const read = (side, c) => { if (!cache.has(c)) cache.set(c, eyes.read(side, c)); return cache.get(c); }; const same = (c) => words(nameOf(c)).join(' '); const seen = []; const unseen = [];
    pair.forEach((j, i) => { const m = l.inside[i]; const n = b.inside[j]; if (m.foreign || m.kind !== n.kind || !same(m) || same(m) !== same(n)) return; const e = edgesApart(m, n, [[l, b], [m, n]], { read }); if (e && (e.drawn === null || e.drawn >= STRIP_MIN)) (e.drawn !== null && e.ground < e.drawn * 0.8 ? seen : unseen).push({ name: nameOf(m).slice(0, 40), ...e }); });
    const by = (o) => o.ours - o.live; const far = (x) => Math.max(...x.off.map((o) => Math.abs(by(o)))); const tell = (list) => { const [x] = [...list].sort((p, q) => far(q) - far(p)); return `"${x.name}" ${x.off.map((o) => `${o.side === 'left' ? 'starts' : 'ends'} at ${o.ours} px, on the live page at ${o.live} (${by(o) > 0 ? '+' : ''}${by(o)} px)`).join(', ')}${list.length > 1 ? `; ${list.length - 1} more in this panel` : ''}`; };
    if (seen.length) problems.push({ control: way, what: EDGES, detail: tell(seen), by: Object.fromEntries([...seen].sort((p, q) => far(q) - far(p))[0].off.map((o) => [o.side, by(o)])) });
    for (const [list, why] of [[unseen.filter((x) => x.drawn === null), 'no picture shows it'], [unseen.filter((x) => x.drawn !== null), 'the ground behind it is another one too']]) if (list.length) notes.push({ control: way, what: EDGES, detail: `${tell(list)}. Not judged: ${why}` });
  };
  const level = (Ls, Bs, way, near, over) => {
    const { got } = pairs(Ls, Bs); const under = way.length ? [] : insides; Ls.forEach((l, i) => {
      // seen on the live page only after another control was used, whichever that was: ours may have been recorded inside the one that opens it
      const b = got.has(i) ? Bs[got.get(i)] : l.late && under.length && pairs([l], under).got.has(0) ? under[pairs([l], under).got.get(0)] : null;
      // the header stayed open on the live page after it was used: what it had opened stands there as controls of the page
      if (!b && !way.length && inHeader(l)) { compared += 1; return; }
      const n = problems.length; one(l, b, [...way, nameOf(l).slice(0, 40) || `(${l.kind} at ${l.x}, ${l.y})`], near, over); if (!way.length && l.at === 'header') problems.slice(n).forEach((p) => { p.header = true; });
    }); return got;
  };
  const got = level(live.controls, build.controls, [], build.links || []);
  for (const b of onlyOurs(live, build, new Set(got.values()), live.controls.filter((l, i) => !got.has(i) && l.did && !l.did.none), seen)) problems.push({ control: [nameOf(b).slice(0, 40)], what: 'is not on the live page at this width', detail: `it stands at x ${b.x}, y ${b.y}: hidden there, or never there` });
  for (const p of deadPlaces(live, build)) if (!problems.some((q) => q.what === p.what && q.control.at(-1) === p.control[0])) problems.push(p);
  // one side may count its pages from 0 and the other from 1: then all its links differ by the same one
  const by = pagers.map((p) => p.y - p.x); const counts = by.length && Math.abs(by[0]) === 1 && by.every((d) => d === by[0]);
  if (!counts || by.length > 1) pagers.filter((p) => !counts && p.x !== p.y).forEach(({ way, x, y }) => problems.push({ control: way, what: 'goes elsewhere', detail: `to page ${y}, on the live page to page ${x}` }));
  else notes.push({ control: pagers[0].way, what: 'goes elsewhere', detail: `to page ${pagers[0].y}, on the live page to page ${pagers[0].x}: right only if the two count from 0 and from 1` });
  for (const s of sliders) { // all that its steps bring, together
    const mine = s.of.map((l) => [l, build.controls[got.get(live.controls.indexOf(l))]]).filter(([, b]) => b); if (!mine.length || !s.of.some((l) => l.did && !l.did.none)) continue;
    const start = startAt(live, s.y); const say = (what, detail, more = {}) => problems.push({ control: [`slider at ${s.y}`], what, detail, ...more, ...(start.length ? { start } : {}) }); const rows = (cs) => cs.flatMap((c) => [...(c.did?.appeared || []), ...(c.did?.gone || [])]); const said = (rs) => [...bag(rs.filter((r) => r.k === 'text' && !/^[\d/ ]+$/.test(r.t))).keys()];
    const there = mine.flatMap(([l, b]) => ['appeared', 'gone'].flatMap((k) => asPicture(l.did?.[k] || [], b.did?.[k] || [], now(b) - now(l)))); const here = rows(mine.map(([, b]) => b));
    if (s.dead) say('does nothing', `${s.dead} of its ${s.of.filter((l) => isDot(l) && l.did && !l.did.none).length} dots`);
    if (s.open) { say('cannot be used', `${UNUSED.time} for ${s.open} of its ${s.of.filter(isDot).length} dots`, { time: true }); continue; } // what those bring is neither missing nor there
    const known = new Set([...said(here), ...words((build.words || []).join(' ')), ...live.controls.filter((l) => l.at === 'header').flatMap((l) => words(nameOf(l)))]);
    const missing = said(there).filter((w) => !known.has(w)); const other = new Set(said(there));
    // our page shows the link in this slider before any press: the two sides may start on different slides, or with another arrow. Where the slider is: at its
    // steps and at what they bring, on both sides; the live page's by as much lower or higher as the first step is here
    const [[l0, b0]] = mine; const placed = [...mine.map(([, b]) => ({ y: b.y, h: b.h || 0 })), ...here, ...there.map((r) => ({ ...r, y: r.y + b0.y - l0.y }))].filter((r) => Number.isFinite(r.y)); const top = Math.min(...placed.map((r) => r.y)); const foot = Math.max(...placed.map((r) => r.y + (r.h || 0)));
    const rests = (build.links || []).filter((x) => x.y >= top - 20 && x.y <= foot + 20 && x.x < width && x.x + (x.w || 1) > 0);
    const have = new Set([...addresses(here, B), ...rests.map((x) => B(x.href))]); const asked = addresses(there, L); const gone = [...asked].filter((x) => !have.has(x));
    if (missing.length > 1) say('words missing', some(missing, 14), { of: missing, instead: said(here).filter((w) => !other.has(w)).length });
    if (gone.length) say('links missing', some(gone.map((x) => x || '/'), 5), { of: gone, instead: [...have].filter((x) => !asked.has(x)).length });
  }
  return { problems, notes, compared };
}
/** The faults of a header are listed on the page its menus were used on: one line stands for them on the others, and fails them too. Pure. */
export const headerOnce = (problems, page) => { const n = problems.filter((p) => p.header).length; return n ? [{ control: ['header'], what: `see ${page}`, detail: `${n} fault${n > 1 ? 's' : ''} of the header they share`, on: page, ...(problems.every((p) => !p.header || p.time) ? { time: true } : {}) }] : []; };
/** A problem in one line. */
export const sayAction = (p) => `action "${p.control.join(' › ')}" ${p.what}${p.detail ? `: ${p.detail}` : ''}${p.start ? `. The live record does not start as the live picture: ${p.start.map(sayStart).join('; ')}. The picture is the start to build: don't move ours to match the record` : ''}`;
/**
 * What stands after a second look at the live page: a problem counts when both looks say it: a word or link that neither has it for (`of`), a
 * number on the same side of both (`by`): one between them is the live page's own. Only where ours shows something else in its place, or moves, at
 * least INSTEAD of what the live page does (`instead`): an empty panel stands. A control the second look could not use excuses nothing. Pure.
 */
export function bothSay(first, second, secondLive) {
  const key = (p) => `${p.control.join(' › ')} ${p.what}`; const again = new Map(); second.forEach((p) => again.set(key(p), [...(again.get(key(p)) || []), p]));
  const less = (p) => p.instead !== undefined && p.instead < INSTEAD * (p.of ? p.of.length : 1);
  const same = (p, q) => less(p) || less(q) || (p.of && q.of ? p.of.some((w) => q.of.includes(w)) : p.by && q.by ? Object.keys(p.by).some((k) => p.by[k] * q.by[k] > 0) : true); const stands = (p) => (again.get(key(p)) || []).some((q) => same(p, q));
  const unused = new Set(); const walk = (list, way) => list.forEach((c) => { const w = [...way, nameOf(c).slice(0, 40)]; if (c.unused) unused.add(w.join(' › ')); walk(c.inside || [], w); }); walk(secondLive.controls, []);
  const at = (p) => p.control.join(' › '); // what the first look could not tell is what the second one says of the same control
  return first.flatMap((p) => (p.live ? second.filter((q) => at(q) === at(p)) : [p])).filter((p) => p.live || p.left || stands(p) || p.control.some((_, i) => unused.has(p.control.slice(0, i + 1).join(' › '))));
}
export const ONCE_MORE = 'has to be used on the live page once more'; const EMPTIES = 'leaves an empty place on the live page'; const UNCLEAR = 'not checked'; const ALONE = 'goes by itself here'; const OWN = 'is not the same twice on the live page';
/** The problems a second look at the live page took away, as notes. Pure. */
export const livesOwn = (first, kept) => first.filter((p) => !kept.includes(p)).map(({ control, what, detail }) => ({ control, what: OWN, detail: `two looks at it differ in this: ${what}${detail ? `: ${detail}` : ''}` }));
const DRAWN = 'drawn differently'; const EDGES = 'shows controls that start or end elsewhere'; const BY_NAME = 'compared by name'; // like its neighbours, which were opened: a third menu level, a long list of choices
/** What a reader has to know of the notes: the actions the live page had no time for, in one line, and what is its own. Pure. */
export function tellNotes(notes) { return [...tellActions(notes), ...notes.filter((n) => n.said).map(sayAction)]; } // what another module notes and wants said
/** What no check presses, on one of the two sides or on both: a press would change something for the site, or what it asked for was stopped. For not-seen.mjs: the page does not pass without an answer. Its name goes into a command there: no quote and no bar in it. Pure. */
export const pressItems = (notes) => (notes || []).filter((n) => n.what === 'not compared' && [UNUSED.changes, UNUSED.stopped, ' was stopped, '].some((t) => n.detail.includes(t))).map((n) => ({ kind: 'press', name: n.control.join(' › ').replace(/['"`]/g, '’').replace(/\|/g, '/') }));
function tellActions(notes) {
  const l = notes.filter((n) => n.detail === `not used on the live page: ${UNUSED.time}`);
  const names = (list) => some(list.map((n) => `"${n.control.join(' › ')}"`), 20, ', '); const u = notes.filter((n) => n.what === UNCLEAR); const g = notes.filter((n) => n.what === ALONE); const e = notes.filter((n) => n.what === EMPTIES); const h = notes.filter((n) => n.detail === `not used on the live page: ${UNUSED.choice}`);
  const lists = new Map(); for (const n of notes) if (n.what === BY_NAME) { const k = n.control.slice(0, -1).join(' › ') || 'the page'; lists.set(k, (lists.get(k) || 0) + 1); }
  return [...(u.length ? [`${u.length} action(s) NOT CHECKED: on the live page they change only what also moves there by itself. Use each on the live page and on ours, and say what you saw: ${names(u)}`] : []),
    ...(g.length ? [`${g.length} action(s) NOT CHECKED: what they show goes by itself here after some seconds; whether the live page's goes by itself too or is closed by the press was not seen. Use each on both: ${names(g)}`] : []),
    ...(h.length ? [`${h.length} choice(s) NOT TRIED, no form is around them: ${names(h)}`] : []), ...(l.length ? [`${l.length} action(s) not judged, the live page was not done with them in time: ${some(l.map((n) => `"${n.control.join(' › ')}"`), 5, ', ')}`] : []), ...(e.length ? [`${e.length} arrow(s) take a picture away on the live page and bring none, a fault of its own: ours keeps it. For the report: ${names(e.slice(0, 3))}`] : []), ...(lists.size ? [`${lists.size} list(s) compared BY NAME ONLY in part: the live page opened the first entries, the others are there on both sides, what they open was not looked at: ${some([...lists].map(([k, n]) => `"${k}" (${n})`), 10, ', ')}`] : []), ...notes.filter((n) => n.what === DRAWN).map((n) => `DRAWN DIFFERENTLY in what "${n.control.join(' › ')}" opens, fails nothing: ${n.detail}`), ...(notes.some((n) => n.what === EDGES) ? [`${notes.filter((n) => n.what === EDGES).length} opened panel(s) with controls that start or end elsewhere, NOT JUDGED: look at both: ${some(notes.filter((n) => n.what === EDGES).map((n) => `"${n.control.join(' › ')}": ${n.detail}`), 5, ' | ')}`] : []), ...notes.filter((n) => n.what === OWN).map(sayAction)];
}
/** The record with the header controls of the page they were used on. Pure. */
export function withHeader(record, owner) {
  if (!record.header.same || !owner) return record;
  const mine = (c) => c.at === 'header'; return { ...record, ...(record.left || owner.left ? { left: record.left || owner.left } : {}), header: { key: record.header.key }, controls: [...owner.controls.filter((c) => mine(c) && !c.late), ...record.controls.filter((c) => !(mine(c) && c.unused === UNUSED.header))] };
}
/** The record without them: they are judged on the page they were used on. Pure. */
export const withoutHeader = (record) => ({ ...record, controls: record.controls.filter((c) => c.unused !== UNUSED.header) });
