#!/usr/bin/env node
/* eslint-disable max-len, no-bitwise, object-curly-newline, no-restricted-syntax, no-continue, no-nested-ternary, no-await-in-loop */
/**
 * skills/replica/scripts/page-file.mjs — a frozen page of the source as one short text file, and what is off in ours, as one short list.
 *
 * Usage: node page-file.mjs [<slug> …] [--all] [--widths 360,768,1024,1440,2560]     no slug = every frozen page
 *          → stardust/replica/page-files/<slug>.md. Reads the frozen captures only: no browser, no request.
 *          Every text, picture, control and coloured box of the page, in its order: words, address, type, and its box at every width.
 *          Its head says what is not in it, and the command for that. What the header and the footer share with other pages is left out: --all has it
 *        node page-file.mjs off <slug> <url of our page> [--widths …]
 *          → what sits elsewhere, looks different, is missing or too much, in the order of the page, then what is another copy or part of its picture, one line for all widths; of
 *          more than 25 the 25 largest, which is what to repair first: the smaller ones often go with them, and the check says what is left. --all = every line,
 *          only when those are repaired and the check still names something this list does not explain. A font that only has another name here is said once, for all pages. Not said: what needs no repair, as another line height that moves nothing, a map's own words, a file of
 *          another shape at a width whose picture passed the last check. Opens our page once per width, side by side in one browser. It helps to find a cause; the judge is check-once.mjs
 *        node page-file.mjs off <slug> <slug> … <our host> [--widths …]
 *          → the same of several pages in one browser: what is off alike on two or more of them comes first, once, with its pages
 *        node page-file.mjs styles <slug> <part> [--up <n>] [--nth <n>] [--widths …]
 *          → what is set on the elements of one part, and at which width it switches: layout, padding, gaps, borders, shadows, gradients,
 *          transitions, hover, ::before and ::after. <part> = a number, "## n" of the page file, or an element as that file prints it
 *          ("div.card", or words of it); --up 1 = the element around it, --nth 2 = the second of that name. A draft of measured values
 *          for a block that is written fresh. Reads the record, the saved page and the saved style sheets (stardust/current/assets/css)
 *
 * Exit 0 = written, or nothing is off; 2 = something is off, or the page is not frozen; 125 = usage.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spacesApart, textOf } from './hard-spaces.mjs';
import { readStates, STATES_WIDTH, stateLines, statesOff } from './pointer-focus.mjs';
import { QUEUE, withBrowser } from './run-queue.mjs';
import { askEach, askFor, looksSoft, otherCopy, otherPart, picturesBy, picturesInPage, savedLists } from './picture-size.mjs';
import { stylesOf } from './page-styles.mjs';
import { sheetAt } from './live-sheets.mjs';

/** One look proves a change, never that there is none: a card that changes every few seconds stood still for 30 s on a busy machine. It fails nothing. */
export const STOOD_STILL = 'untouched for 30 s on this machine, it stood still. That proves nothing: read in the live page\'s script whether it changes by itself, and when; if it does, build that';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

export const WIDTHS = [360, 768, 1024, 1440, 2560]; const GATES = 'stardust/replica/gates'; const OUT = 'stardust/replica/page-files'; const LINES = 25;
const NEAR = { text: 1.5, picture: 1, icon: 2 }; // px: the record's text lines are whole px
const INLINE = new Set('a abbr b bdi br cite code data del dfn em font i ins kbd label mark q s small span strong sub sup time u var wbr'.split(' '));
const flat = (s) => String(s ?? '').replace(/\s+/g, ' ').trim(); const num = (v) => String(Math.round(v * 10) / 10);
const cut = (s, n) => (s.length > n ? `${s.slice(0, n)}…` : s);

// ---- one capture ------------------------------------------------------------------------------------------------------
const kidsOf = (node) => (node ? node.slice(3) : []);
/** A capture → its elements in page order: { tag, sel, box, own, style, attrs, … }. `dom` holds no shadow trees: their words are the record's, cut at 60. */
export function readSide({ width, elements, nodes, landmarks = [], dom }) {
  const { rows } = elements; const tree = [];
  const stack = [dom]; while (stack.length) { const n = stack.pop(); if (n[2] >= 0) tree[n[2]] = n; for (const k of kidsOf(n)) if (typeof k !== 'string') stack.push(k); }
  const els = rows.map(([end, parent, , sel, x, y, w, h, flags], i) => {
    const node = tree[i] || null; const said = nodes[i] || null; const attrs = (node && node[1]) || {}; const tag = (/^[\w-]+/.exec(sel) || [''])[0];
    const shaped = !!(flags & 2) && w > 2 && h > 2; const on = !!(flags & 1) && (!(flags & 2) || shaped); // a clip-path: words for a screen reader are a pixel large, a picture in a shape is not
    const own = node ? flat(kidsOf(node).filter((k) => typeof k === 'string').join(' ')) : (said && said.own) || '';
    return { i, end, parent, sel, tag, box: [x, y, w, h], flags, node, said, on, shaped, attrs, own, aloud: !!(flags & 1) && !on, role: said ? said.role : shaped && /^(img|svg|video|iframe)$/.test(tag) ? 'image' : null,
      state: x + w <= 0 || x >= width || y + h <= 0 ? 'beside' : flags & 4 ? 'closed' : flags & 8 ? 'cut off' : '' };
  });
  // closed = an ancestor is closed to nothing. One without any box (display: contents, 0,0,0,0) closes nothing: records from before that was known say so
  for (const e of els) {
    if (e.shaped) e.state ||= 'in a shape'; else if (e.state === 'closed' || !e.state) { let shut = false; for (let p = els[e.parent]; p && !shut; p = els[p.parent]) { if (p.shaped) { e.state = 'in a shape'; break; } shut = !!e.state && (p.box[2] <= 2 || p.box[3] <= 2) && p.box.some(Boolean); if (!shut && p.parent < 0 && e.state === 'closed') e.state = ''; } }
  }
  const main = els.find((e) => e.tag === 'main'); // the page's own header and footer, the outermost ones
  const chrome = landmarks.filter((l) => !landmarks.some((o) => o.n < l.n && l.n <= rows[o.n][0]) && !(main && l.n > main.i && l.n <= main.end));
  for (const l of chrome) for (let n = l.n; n <= rows[l.n][0]; n += 1) els[n].chrome = true;
  // words that flow inside a paragraph belong to it: an inline element whose type size is the paragraph's
  const plain = (e) => INLINE.has(e.tag) && e.tag !== 'br' && !(e.said && ((e.flags & 16) || e.role === 'image' || e.role === 'button'));
  for (const e of els) {
    const p = els[e.parent]; if (!p || !e.node || !plain(e)) continue; const top = p.within === undefined ? (p.own && p.on ? p : null) : els[p.within]; if (!top || !top.said) continue;
    let whole = true; for (let n = e.i + 1; n <= e.end && whole; n += 1) whole = els[n].tag === 'br' || !els[n].on || plain(els[n]);
    const s = e.said; const alike = !s || (s.fs === top.said.fs && s.lh === top.said.lh && s.ff === top.said.ff);
    if (whole && alike && (!e.on || e.box[2] < top.box[2] - 1)) e.within = top.i;
  }
  return { width, els, dom };
}
const file = (address) => { let a = String(address || ''); if (!a) return ''; if (a.startsWith('data:')) return cut(a, 30); try { const u = new URL(a, 'https://x'); a = u.searchParams.get('url') || u.pathname; } catch { /* as it stands */ } return basename(a.split('?')[0]) || a; };
const sourceOf = (e) => e.attrs.src || e.attrs['data-src'] || (e.attrs.srcset || e.attrs['data-srcset'] || e.attrs.poster || '').trim().split(/[\s,]+/)[0] || '';

// ---- the same element at every width -----------------------------------------------------------------------------------
/** Pairs [a, b] of two lists of keys, in order. Equal ends, then keys that stand once on both sides, then the longest common run. Pure. */
export function align(a, b) {
  const pairs = []; const jobs = [[0, a.length, 0, b.length]];
  while (jobs.length) {
    let [a0, a1, b0, b1] = jobs.pop();
    while (a0 < a1 && b0 < b1 && a[a0] === b[b0]) { pairs.push([a0, b0]); a0 += 1; b0 += 1; } while (a0 < a1 && b0 < b1 && a[a1 - 1] === b[b1 - 1]) { a1 -= 1; b1 -= 1; pairs.push([a1, b1]); }
    if (a0 === a1 || b0 === b1) continue;
    const once = (l, from, to) => { const m = new Map(); for (let i = from; i < to; i += 1) m.set(l[i], m.has(l[i]) ? -1 : i); return m; }; const A = once(a, a0, a1); const B = once(b, b0, b1);
    const both = [...A].filter(([k, i]) => i >= 0 && B.get(k) >= 0).map(([k, i]) => [i, B.get(k)]); const tails = []; const back = both.map(() => -1); // the longest row of them that rises on both sides
    both.forEach(([, j], n) => { let lo = 0; let hi = tails.length; while (lo < hi) { const mid = (lo + hi) >> 1; if (both[tails[mid]][1] < j) lo = mid + 1; else hi = mid; } back[n] = lo ? tails[lo - 1] : -1; tails[lo] = n; });
    if (tails.length) { let [i1, j1] = [a1, b1]; for (let n = tails.at(-1); n >= 0; n = back[n]) { const [i, j] = both[n]; pairs.push([i, j]); jobs.push([i + 1, i1, j + 1, j1]); [i1, j1] = [i, j]; } jobs.push([a0, i1, b0, j1]); continue; }
    const n = a1 - a0; const m = b1 - b0; if (n * m > 4e6) continue; // left as two elements: longer, never wrong
    const t = new Uint16Array((n + 1) * (m + 1)); for (let i = n - 1; i >= 0; i -= 1) for (let j = m - 1; j >= 0; j -= 1) t[i * (m + 1) + j] = a[a0 + i] === b[b0 + j] ? t[(i + 1) * (m + 1) + j + 1] + 1 : Math.max(t[(i + 1) * (m + 1) + j], t[i * (m + 1) + j + 1]);
    for (let i = 0, j = 0; i < n && j < m;) if (a[a0 + i] === b[b0 + j]) { pairs.push([a0 + i, b0 + j]); i += 1; j += 1; } else if (t[(i + 1) * (m + 1) + j] >= t[i * (m + 1) + j + 1]) i += 1; else j += 1;
  }
  return pairs.sort((x, y) => x[0] - y[0]);
}
const goesTo = (a) => ` → ${a.href}${/^_blank$/i.test(a.target || '') ? ' NEW TAB' : ''}`;
const keyOf = (e) => `${e.tag}|${e.own}|${e.role === 'image' ? e.attrs.alt || '' : ''}`;
/** The elements of all sides as one list in page order: [{ at: [element | null per side] }]. */
export function unite(sides) {
  let list = sides[0].els.map((e) => [e]);
  for (let k = 1; k < sides.length; k += 1) {
    const { els } = sides[k]; const pairs = align(list.map((u) => keyOf(u.find(Boolean))), els.map(keyOf)); const next = []; let i = 0; let j = 0; const lone = (e) => [...Array(k).fill(null), e];
    for (const [x, y] of [...pairs, [list.length, els.length]]) { for (; i < x; i += 1) next.push([...list[i], null]); for (; j < y; j += 1) next.push(lone(els[j])); if (x < list.length) { next.push([...list[x], els[y]]); i = x + 1; j = y + 1; } }
    list = next;
  }
  return list.map((at) => ({ at }));
}

// ---- the page as text ---------------------------------------------------------------------------------------------------
const hex = (c) => { const m = /^rgba?\(([^)]+)\)$/.exec(c || ''); if (!m) return c || ''; const [r, g, b, a] = m[1].split(/[\s,/]+/).map(Number); return `#${[r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('')}${a === undefined || a === 1 ? '' : `/${a}`}`; };
/** One value per width: once where all agree, else `a = = b -` ("=" the width before, "-" not there). */
const row = (v, sep = ' ') => { const some = v.filter((x) => x !== null); return some.length && new Set(some).size === 1 ? some[0] : v.map((x, k) => (x === null ? '-' : k && x === v[k - 1] ? '=' : x)).join(sep); };
const isPicture = (e) => e.role === 'image';
/** Boxes, one per width. The size only where it is another than the last one given; where nobody sees it the word for that, and of a picture its size. */
const AWAY = { closed: 'closed', beside: 'beside' };
const places = (at) => { let size = ''; const list = at.map((e) => { if (!e || !e.on) return '-'; const [x, y, w, h] = e.box.map(num); if (AWAY[e.state]) return `${AWAY[e.state]}${isPicture(e) ? ` ${w},${h}` : ''}`; const same = size === `${w},${h}`; size = `${w},${h}`; return `${x},${y}${same ? '' : `,${size}`}`; }); return new Set(list).size === 1 && !/\d/.test(list[0]) ? list[0] : list.join(' | '); };

/** Captures of one page → { items, counts }: what the file shows, and what it does not. `shared(e)` = this line of the header or footer stands on other pages too. */
export function itemsOf(sides, { shared = () => false } = {}) {
  const units = unite(sides); const unitOf = sides.map((s) => new Array(s.els.length)); units.forEach((u, n) => { u.n = n; u.at.forEach((e, k) => { if (e) unitOf[k][e.i] = u; }); });
  const counts = { hidden: 0, shared: 0 };
  const seen = (u) => u.at.filter((e) => e && e.on);
  for (const u of units) { const on = seen(u); u.within = on.length > 0 && on.every((e) => e.within !== undefined); }
  const parent = (u) => { const at = u.at.findIndex((e) => e && e.on); const k = at < 0 ? u.at.findIndex(Boolean) : at; const p = k < 0 ? -1 : u.at[k].parent; return p >= 0 ? unitOf[k][p] : null; };
  const items = [];
  for (const u of units) {
    const on = seen(u); if (!on.length) { const e = u.at.find((x) => x && x.own && !['script', 'style', 'noscript', 'template'].includes(x.tag)); if (e) { if (e.aloud) items.push({ u, kind: 'aloud', e }); else counts.hidden += 1; } continue; }
    if (u.within) continue; const e = on[0]; const said = on.filter((x) => x.said); const has = (f) => said.some(f);
    const text = on.some((x) => x.own); const picture = has(isPicture) && !(e.tag === 'picture' && units.slice(u.n + 1, u.n + 1 + e.end - e.i).some((v) => seen(v).some((x) => x.tag === 'img')));
    const control = has((x) => ['link', 'button', 'heading', 'input'].includes(x.role)); const box = has((x) => x.flags & 16);
    if (!text && !picture && !control && !box) continue;
    if (on.every((x) => x.chrome) && (text || picture || control) && shared(e)) { counts.shared += 1; continue; } if (on.every((x) => x.chrome) && !text && !picture && !control && shared(e)) continue;
    items.push({ u, e, kind: picture ? 'picture' : text ? 'text' : control ? 'control' : 'box' });
  }
  const shown = new Set(items.map((x) => x.u)); for (const it of items) { it.depth = 0; for (let p = parent(it.u); p; p = parent(p)) if (shown.has(p)) { it.depth += 1; it.parent ??= p; } }
  return { items, counts, unitOf, units };
}

/** Places that hold several designs, one of them seen: three or more children of one element in the same box, exactly one drawn. The live page changes them, also where nothing moved while it was looked at. → [{ on, off, from, to }] of one side. Pure. */
export function stacksOf({ els }) {
  const kids = new Map(); for (const e of els) if (e.box[2] >= 60 && e.box[3] >= 40) kids.set(e.parent, [...(kids.get(e.parent) || []), e]); const out = [];
  for (const list of kids.values()) for (const on of list.length < 3 ? [] : list.filter((e) => e.flags & 1)) {
    const same = list.filter((e) => e !== on && e.box.every((v, k) => Math.abs(v - on.box[k]) <= 3)); if (same.length > 1 && !same.some((e) => e.flags & 1)) out.push({ on, off: same });
  }
  return out;
}

/** The type of an item at every width, as one line: the same line = the same letter. */
const typeOf = (at, only = null) => { const v = (f) => row(at.map((e) => (e && e.on && e.said ? f(e.said) : null))); const all = { size: v((s) => `${s.fs}/${s.lh || 'normal'}`), weight: v((s) => s.fw), family: v((s) => s.ff), colour: v((s) => hex(s.color)), align: v((s) => s.ta), case: v((s) => s.tt) }; return (only ? only.map((k) => all[k]) : [all.size, all.weight, all.family, all.colour, all.align, ...(all.case === 'none' ? [] : [all.case])]).join(' · '); };

const PART = 10000; const LONG = 40000; // characters: what one reads at a time, and a file one does not read whole
/** The lines in parts of at most PART characters, cut only between elements that stand side by side. Pure. */
export function split(lines) {
  const size = (l) => l.reduce((n, x) => n + x.line.length + 1, 0); if (size(lines) <= PART || lines.length < 2) return [lines];
  const top = Math.min(...lines.map((x) => x.it.depth)); const groups = []; for (const x of lines) if (!groups.length || x.it.depth === top) groups.push([x]); else groups.at(-1).push(x);
  if (groups.length === 1) { const [one, ...rest] = split(lines.slice(1)); return [[lines[0], ...one], ...rest]; }
  const out = []; let open = null; for (const g of groups) if (size(g) > PART) { out.push(...split(g)); open = null; } else if (open && size(open) + size(g) <= PART) open.push(...g); else { open = g; out.push(open); }
  return out;
}

/**
 * stacksOf from the top, each with the key it has at every width and whichever design is seen: [{ on, off, key, name, holder, sels, nth, of }]. sels = its designs by id or first
 * class only, for the second is mostly the one that says which is on. Of several places with the same names the key says which
 * one, and of how many: where a width shows fewer of them they are places of their own. Pure.
 */
export function stackKeys(side) {
  const count = {}; const list = stacksOf(side).map(({ on, off }) => { const sels = [...new Set([on, ...off].map((e) => (e.sel.includes('#') ? e.sel : e.sel.split('.').slice(0, 2).join('.'))))].sort(); const holder = on.parent < 0 ? '' : side.els[on.parent].sel; return { on, off, name: on.sel, holder, sels, names: `${holder} > ${sels.join(' ')}` }; }).sort((a, b) => a.on.box[1] - b.on.box[1] || a.on.box[0] - b.on.box[0]);
  for (const p of list) { count[p.names] = (count[p.names] || 0) + 1; p.nth = count[p.names]; }
  return list.map(({ names, ...p }) => ({ ...p, of: count[names], key: count[names] > 1 ? `${names} (${p.nth} of ${count[names]})` : names }));
}
/** → { text, items, counts }: the page file. */
export function pageText(slug, sides, { shared, url = '', cutOnly = false, seen = null, rings = [] } = {}) {
  const { items, counts, unitOf, units: itemUnits } = itemsOf(sides, { shared }); const types = new Map(); const widths = sides.map((s) => s.width); let short = 0;
  const letter = (at) => { const t = typeOf(at); if (!types.has(t)) types.set(t, `t${types.size + 1}`); return types.get(t); };
  const colours = (at) => { const v = at.map((e) => (e && e.on && e.said ? hex(e.said.bg) || 'none' : null)); return v.every((x) => x === null || x === 'none') ? '' : ` bg ${row(v)}`; };
  const words = (u) => { // the words with what flows in them; […] = an element with its own line. Other words at another width are said with it
    const k = u.at.findIndex((e) => e && e.on && e.own); const said = wordsAt(u, k); const more = new Map(); const flowing = (e, n) => { for (let i = e.i + 1; i <= e.end; i += 1) { const v = unitOf[n][i]; if (v.within && v.at[n].own && !v.at[k]) return true; } return false; };
    u.at.forEach((e, n) => { if (n > k && e && e.on && e.node && flowing(e, n)) { const w = wordsAt(u, n); more.set(w, [...(more.get(w) || []), widths[n]]); } }); return said + [...more].map(([w, at]) => ` / at ${at.join(' ')}: ${w}`).join('');
  };
  const wordsAt = (u, k) => {
    const top = u.at[k]; if (!top.node) { if (top.own.length >= 60) { short += 1; return `${top.own}…`; } return top.own; }
    const base = typeOf(u.at, ['weight', 'family', 'colour']);
    const say = (node) => kidsOf(node).map((c) => {
      if (typeof c === 'string') return c; if (c[0] === 'br') return ' <br> '; const v = c[2] >= 0 ? unitOf[k][c[2]] : null; if (!v || !v.at.some((e) => e && e.on)) return ''; if (!v.within) return ' […] ';
      const inner = flat(say(c)); const where = widths.filter((_, n) => u.at[n] && u.at[n].on && !(v.at[n] && v.at[n].on)); const at = v.at.some((e) => e && e.said) ? v.at : null; const differs = at && typeOf(at, ['weight', 'family', 'colour']) !== base && !where.length;
      const tag = `${c[0] === 'span' ? '' : c[0]}${differs ? ` ${letter(at)}` : ''}${c[1] && c[1].href ? goesTo(c[1]) : ''}${where.length ? ` not at ${where.join(' ')}` : ''}`.trim(); const lead = /^\s/.test(c.slice(3).find((x) => typeof x === 'string') || '') ? ' ' : '';
      return tag && inner ? `${lead}[${tag}: ${inner}]` : `${lead}${inner}${/\s$/.test(c.slice(3).filter((x) => typeof x === 'string').at(-1) || '') ? ' ' : ''}`;
    }).join('');
    return flat(say(top.node));
  };
  const whenOf = (key) => { const x = ((seen || {}).places || []).find((p) => p.key === key); return !x || x.lost ? 'Find out when' : x.after ? `IT CHANGES BY ITSELF, seen after ${x.after} s: build that (${x.shots.join(', ')} in ${GATES}/check/designs), the check watches ours` : `Watched on the live page, ${STOOD_STILL}`; };
  const stacks = new Map(); sides.forEach((s, k) => { // said once, at the first line inside the design that is seen
    for (const { on, off, key } of stackKeys(s)) { const p = on.parent < 0 ? on : s.els[on.parent]; const held = unitOf[k][p.i]; const inside = (it) => { const e = it.u.at[k]; return e && e.i >= p.i && e.i <= p.end; }; const at = items.find((it) => inside(it) && it.u.at[k].i >= on.i) || items.find(inside); if (at && !stacks.has(held)) stacks.set(held, { at, said: ` · ${off.length + 1} DESIGNS HERE, 1 seen: ${on.sel}; not seen: ${off.every((e) => e.sel === on.sel) ? `${off.length} of the same name` : [...new Set(off.map((e) => e.sel))].join(', ')}. ${whenOf(key)}` }); }
  });
  const stacked = (it) => [...stacks.values()].filter((x) => x.at === it).map((x) => x.said).join('');
  // where the source offers a list of copies the browser gives the size of the place, not of the file: nothing is said then
  const chosen = (at) => at.some((x, k) => { const p = x && x.on && x.said && sides[k].copies ? sides[k].copies.get(x.i) : null; return p && ((p.all && p.all.length > 1) || p.px !== undefined); });
  const lines = [];
  for (const it of items) {
    const { u, e } = it; const { at } = u; const pad = '  '.repeat(it.depth); if (it.kind === 'aloud') { lines.push({ it, line: `${pad}${e.sel} "${flat(e.own)}" (only read aloud)` }); continue; }
    const box = places(at); const states = at.map((x) => (x && x.on ? (AWAY[x.state] ? '' : x.state) : null)); const state = states.some(Boolean) ? ` (${row(states.map((s) => (s === '' ? 'whole' : s)))})` : '';
    let line = `${pad}${e.sel}`; const a = e.attrs;
    if (it.kind === 'picture') {
      const own = row(at.map((x) => (x && x.on && x.said ? x.said.nat || '' : null))); const fit = row(at.map((x) => (x && x.on && x.said ? x.said.of || '' : null))); const src = file(sourceOf(e));
      const sources = e.parent >= 0 && sides[at.indexOf(e)].els[e.parent].tag === 'picture' ? kidsOf(sides[at.indexOf(e)].els[e.parent].node).filter((c) => c[0] === 'source' && c[1] && c[1].media).map((c) => [c[1].media, file((c[1].srcset || c[1]['data-srcset'] || '').trim().split(/[\s,]+/)[0])]).filter(([, f]) => f && f !== src).map(([m, f]) => ` ${m}: ${f}`) : [];
      const soft = at.map((x, k) => [x, sides[k].width]).filter(([x]) => x && x.on && x.said && looksSoft({ nat: x.said.nat, box: x.box })).map(([x, w]) => [w, askFor(parseInt(x.said.nat, 10), w)]);
      line += `${src ? ` ${src}` : ''}${own && !chosen(at) ? ` own ${own}` : ''}${fit && fit !== 'fill' ? ` ${fit}` : ''}${sources.join('')}${it.e.tag === 'img' ? ` alt "${flat(a.alt)}"` : a['aria-label'] ? ` "${a['aria-label']}"` : ''}${soft.length ? ` ASK FOR ${askEach(soft)}` : ''}`;
    } else if (it.kind !== 'box') {
      if (it.kind === 'text') line += ` ${letter(at)} "${words(u)}"`; else if (a['aria-label']) line += ` aria "${a['aria-label']}"`;
      if (a.href !== undefined) line += goesTo(a); if (e.role === 'input') line += `${a.type ? ` ${a.type}` : ''}${a.name ? ` name ${a.name}` : ''}${a.placeholder ? ` placeholder "${a.placeholder}"` : ''}`;
      if (e.tag === 'select') { const o = kidsOf(e.node).filter((c) => c[0] === 'option').map((c) => flat(kidsOf(c).join(' '))); line += ` options ${o.slice(0, 20).join(', ')}${o.length > 20 ? ` and ${o.length - 20} more` : ''}`; }
    }
    const bg = colours(at); const deco = at.some((x) => x && x.on && x.said && (x.flags & 16) && !x.said.bg); lines.push({ it, line: `${line}${bg}${deco ? ' DECO' : ''}${state} @ ${box}${stacked(it)}` });
  }
  const html = `stardust/current/pages/${slug}.html`;
  const head = [`# ${slug}${url ? ` · ${url}` : ''}`, '',
    `Made from the frozen captures at ${widths.join(', ')} px. One element per line, in the order of the page, indented below the element that holds it. "## n" starts a part of this file, not of the page.`,
    `After "@": its box, x,y,width,height in px from the page's top left corner, to 0.1 px, one per width (${widths.join(' | ')}): x,y alone = the size given last, "-" = not drawn there. t1, t2 … = its type, listed below ("=" the same as the width before).`,
    'Words in […: …] flow with their paragraph and have no box of their own. A bare […] is an element with its own line below. "own" = the size of the picture\'s own file; ASK FOR n = the platform\'s 750 px copy looks softer here (SKILL.md). NEW TAB = the link opens one: ours too.',
    'Instead of a box: closed = in a panel or menu that is shut there, beside = past the left, right or top edge of the page; one word alone = at every width. Of a picture its size stands with it.',
    'cut off = a box hides more than half of it, in a shape = seen through a clip-path, whole, in part or not at all.', '',
    'NOT in this file, ask for it:',
    `- DECO = the element has a border, a shadow or a background picture or gradient; a box with "bg" can have them too. These, padding, gap, radius, letter spacing, hover and ::before/::after: \`css-rules.mjs <style sheet or ${html}> "<class>"\``,
    '- type sizes and line heights are whole px here (the record rounds them): the same command has the exact value',
    `- how elements are nested in the source: \`html-slice.mjs ${html} "<.class>" --outline 4\``,
    `- what a click or a hover opens and changes: \`stardust/replica/gates/all-<width>/${slug}/actions/record.md\` (the header's: \`header.md\`)`,
    ...(counts.hidden ? [`- ${counts.hidden} elements with words that are drawn at no width: \`html-slice.mjs ${html} body --text\``] : []),
    ...(counts.shared ? [`- ${counts.shared} lines of the header and the footer that stand on other pages too: \`page-file.mjs ${slug} --all\``] : []),
    ...(stacks.size ? [`- ${stacks.size} place(s) with "DESIGNS HERE": the saved page holds them all, so the live page changes them, by itself or at a click, even if nothing moved while you looked. The others: \`html-slice.mjs ${html} "<.class>"\``] : []),
    ...(short ? [`- ${short} texts end with "…" (a component keeps them to itself): \`actions/record.md\`, or the page itself`] : []),
    '', '## Type: size/line height · weight · family · colour · align · case', ...[...types].map(([t, l]) => `${l}: ${t}`), ...(rings.length ? ['', ...rings] : [])];
  const parts = split(lines); if (cutOnly) return { parts, units: itemUnits, widths }; const body = parts.flatMap((l, n) => ['', `## ${n + 1}`, ...l.map((x) => x.line)]); if (parts.length > 1) {
    let at = head.length + parts.length + 2 + (body.join('\n').length > LONG ? 1 : 0); if (body.join('\n').length > LONG) head.splice(2, 0, `LONG (${Math.round(body.join('\n').length / 1000)} KB): read down to "## 1", then one part at a time, when you build it.`);
    head.push('', '## Parts', ...parts.map((l, n) => { const from = at + 2; at += l.length + 2; const said = l.find((x) => x.it.kind === 'text'); return `${n + 1}: lines ${from}-${at}${said ? ` "${cut(words(said.it.u), 50)}"` : ''}`; }));
  }
  return { text: `${[...head, ...body].join('\n')}\n`, items, counts };
}

// ---- what is off in ours --------------------------------------------------------------------------------------------------
const ICON = 100; const NEARBY = 48; // px: a picture that is no larger is an icon; so far from where its text puts it an icon is still the same one
/**
 * In our page, after the elements are read: the icons and drawings that no picture element draws, from a mask, a background picture or an icon font, on an element or its ::before / ::after
 * → [[number of the element, '' | 'before' | 'after', file, width | null, height | null, its own box?]]. most = px, a background behind more than that is no icon but the ground of a box. The browser does not tell where a ::before stands.
 */
export function cssIconsInPage(most) {
  const out = []; const file = (t) => { const m = /url\(["']?([^"')]+)/.exec(t || ''); return m && (m[1].startsWith('data:') ? 'data:' : m[1].split(/[?#]/)[0].split('/').pop()); }; const px = (v) => (/^[\d.]+px$/.test(v) ? parseFloat(v) : null);
  const walk = (root) => { for (const el of root.querySelectorAll('*')) {
    if (el.shadowRoot) walk(el.shadowRoot); const n = window.__sdIndex.get(el); const b = el.getBoundingClientRect(); if (n === undefined || !b.width || !b.height || /^(img|svg|video|iframe|picture)$/i.test(el.tagName) || el.closest('svg') || (el.checkVisibility && !el.checkVisibility())) continue;
    for (const way of ['', 'before', 'after']) {
      const s = getComputedStyle(el, way ? `::${way}` : null); if (way && (s.content === 'none' || s.content === 'normal' || s.display === 'none' || s.visibility === 'hidden')) continue;
      const mask = file(s.maskImage || s.webkitMaskImage); const back = /no-repeat/.test(s.backgroundRepeat) || !way ? file(s.backgroundImage) : null; const own = way && (file(s.content) || (/[\uE000-\uF8FF]/.test(s.content) && 'a sign of an icon font')); const name = mask || back || own; if (!name) continue;
      const [w, h] = way ? [px(s.width), px(s.height)] : [b.width, b.height]; if (w === 0 || h === 0 || (!way && (w <= 2 || h <= 2)) || (!way && !mask && h > most)) continue; const boxed = !way && (!!mask || w <= most); out.push([n, way, name, way || boxed ? w : null, way || boxed ? h : null, boxed]);
    }
  } }; walk(document); return out;
}
/** The boxes of a map: its tiles, pins and words are the service's own, and others at every load. */
export const MAP = /\.(gm-style|mapboxgl-map|maplibregl-map|leaflet-container|ol-viewport|esri-view)(?![\w-])/;
const inMaps = (els) => { const m = new Set(); for (const e of els) if (e && (m.has(e.parent) || MAP.test(e.sel || ''))) m.add(e.i); return m; };
/** Widths of a page whose pixels passed its last check. */
const passedAt = (slug) => { try { return Object.entries(JSON.parse(readFileSync(`${GATES}/check/pages/${slug}.json`, 'utf8')).widths).filter(([, x]) => x.pixelPass).map(([w]) => Number(w)); } catch { return []; } };
/** The drawn texts and pictures of one side, with the place of their words (not of their box: a padding on another element moves nothing). icons = cssIconsInPage. */
function partsOf(side, textBoxes, icons = [], pictures = []) {
  // a picture larger than its frame is cut off for the element table: what the frame leaves of it is on the page. A neighbour that looks in from the side is not meant
  const { els } = side; const kept = new Map(pictures.filter((p) => p.shown && els[p.n]).map((p) => [p.n, p])); for (const [n, { shown: [x, , w] }] of kept) { const e = els[n]; if (e.state === 'cut off' && ((x > e.box[0] + 1 && x + w < e.box[0] + e.box[2] - 1) || Math.abs(w - e.box[2]) <= 1)) e.state = ''; } const drawn = icons.filter(([n]) => els[n] && els[n].on && !els[n].state).map(([n, way, name, w, h, boxed]) => { const e = els[n]; const [x, y, bw, bh] = e.box; return { e, pic: true, css: true, boxed, key: 'picture|', name: `picture ${name}, drawn by CSS`, w, h, at: way === 'after' ? e.end + 0.9 : e.i + 0.5, l: x, t: y, r: x + bw, b: y + bh }; });
  const parts = elementParts(side, textBoxes).map((p) => (p.pic && kept.has(p.e.i) ? { ...p, shown: kept.get(p.e.i).shown } : p)); return drawn.length ? [...parts.map((p) => ({ ...p, at: p.e.i })), ...drawn].sort((a, b) => a.at - b.at) : parts; // eslint-disable-line no-use-before-define
}
function elementParts(side, textBoxes) {
  const { els } = side; const mapped = inMaps(els); const say = (node, all) => kidsOf(node).map((c) => (typeof c === 'string' ? c : c[0] === 'br' ? ' ' : c[2] >= 0 && els[c[2]].on && (all || els[c[2]].within !== undefined) ? say(c, all) : ' ')).join('');
  return els.filter((e) => e.on && e.said && !e.state && !mapped.has(e.i) && e.within === undefined && (e.own || (isPicture(e) && e.tag !== 'picture' && e.box[2] > 2 && e.box[3] > 2))).map((e) => {
    const [x, y, w, h] = e.box; const pic = isPicture(e); if (pic) return { e, pic, key: `picture|${flat(e.attrs.alt || e.attrs['aria-label']).toLowerCase()}`, name: `picture ${file(sourceOf(e)) || e.sel}`, l: x, t: y, r: x + w, b: y + h };
    const words = flat(e.node ? say(e.node) : e.own); const lines = textBoxes.filter((b) => b.x + b.w / 2 >= x && b.x + b.w / 2 <= x + w && b.y + b.h / 2 >= y && b.y + b.h / 2 <= y + h); const rows = []; for (const b of lines) if (!rows.some((r) => Math.abs(r - (b.y + b.h / 2)) < b.h / 2)) rows.push(b.y + b.h / 2);
    const ink = lines.length ? { l: Math.min(...lines.map((b) => b.x)), t: Math.min(...lines.map((b) => b.y)), r: Math.max(...lines.map((b) => b.x + b.w)), b: Math.max(...lines.map((b) => b.y + b.h)) } : { l: x, t: y, r: x + w, b: y + h };
    const flow = new Map(); for (let n = e.i + 1; n <= e.end; n += 1) if (els[n].on && els[n].said && els[n].within === e.i && els[n].own) flow.set(els[n].own, els[n].said);
    return { e, flow, key: words.toLowerCase(), whole: e.node ? flat(say(e.node, true)).toLowerCase().replace(/\s/g, '') : '', name: `"${cut(words, 50)}"`, rows: rows.length, ...ink };
  });
}
const small = (p) => p.r - p.l <= ICON && p.b - p.t <= ICON; const isDrawing = (p) => p.e.tag === 'svg' || /\.svg([?#]|$)/i.test(sourceOf(p.e) || '');
const iconLike = (p) => p.pic && (p.css || small(p) || (isDrawing(p) && (p.key === 'picture|' || p.e.tag !== 'svg'))); // a drawing without a name, and one from a file, is known by its place too, however large: the other side may draw it in the page
/** Can they be the same: a drawing larger than an icon only at about its size; of an icon nobody asks that, a wrong size is named. */
const alikeIn = (l, o) => { const [w, h] = [l.r - l.l, l.b - l.t]; const [v, k] = o.css && !o.boxed ? [o.w, o.h] : [o.r - o.l, o.b - o.t]; const near = (a, b) => b === null || (small(l) ? Math.max(a, b) <= 3 * Math.min(a, b) + 8 : Math.abs(a - b) <= Math.max(8, 0.1 * a)); return near(w, v) && near(h, k) && (small(l) || v !== null); };
/**
 * Icons have no words to know them by, and ours are often drawn another way (a file, a mask, a ::before): the same icon stands at the same place beside the same text. pairs = the texts
 * found on both sides. An icon far from there is the same one where as many stand between the same two texts. → [[live, ours]]. Pure.
 */
function sameIcons(L, O, pairs) {
  const texts = pairs.filter(([l]) => !l.pic); const fromL = new Map(texts.map(([l], i) => [l, i])); const fromO = new Map(texts.map(([, o], i) => [o, i])); const taken = new Set([...pairs.flat()]);
  const free = (list) => list.filter((p) => iconLike(p) && !taken.has(p)); const [ls, os] = [free(L), free(O)]; if (!ls.length || !os.length) return []; const out = []; const take = (l, o) => { out.push([l, o]); taken.add(l); taken.add(o); };
  const gap = (a0, a1, b0, b1) => Math.max(0, a0 - b1, b0 - a1); const centre = (p) => [(p.l + p.r) / 2, (p.t + p.b) / 2]; const near = [];
  for (const l of ls) {
    const [x, y] = centre(l); const by = texts.map(([a, b]) => ({ a, b, d: gap(l.l, l.r, a.l, a.r) + gap(l.t, l.b, a.t, a.b) })).sort((p, q) => p.d - q.d).slice(0, 3);
    const places = by.length ? by.map(({ a, b }) => [x >= a.r ? b.r + x - a.r : b.l + x - a.l, y >= a.b ? b.b + y - a.b : (b.t + b.b - a.t - a.b) / 2 + y]) : [[x, y]];
    for (const o of os) { if (!alikeIn(l, o)) continue; const d = Math.min(...places.map(([px, py]) => { const [ox, oy] = centre(o); return o.css && !o.boxed ? gap(px, px, o.l, o.r) + gap(py, py, o.t, o.b) : Math.hypot(px - ox, py - oy); })); if (d <= NEARBY) near.push({ l, o, d }); }
  }
  for (const { l, o } of near.sort((p, q) => p.d - q.d)) if (!taken.has(l) && !taken.has(o)) take(l, o);
  const between = (list, from) => { const m = new Map(); let last = -1; for (const p of list) { if (from.has(p)) last = from.get(p); else if (iconLike(p) && !taken.has(p)) m.set(last, [...(m.get(last) || []), p]); } return m; };
  const [a, b] = [between(L, fromL), between(O, fromO)]; for (const [k, l] of a) if ((b.get(k) || []).length === l.length && l.every((p, i) => alikeIn(p, b.get(k)[i]))) l.forEach((p, i) => take(p, b.get(k)[i]));
  return out;
}
const signed = (v) => `${v > 0 ? '+' : ''}${num(v)}`;
/** One width: → { facts: [{ e, kind, value }], extra: [names], pairs }. e = the source's element. live.passed = the last check compared this width and found it alike: another shape of a file is then no fault. A move that everything below shares is said once, where it starts. Pure. */
export function offAt(live, ours) {
  const L = partsOf(live.side, live.textBoxes); const O = partsOf(ours.side, ours.textBoxes, ours.icons, ours.pictures); const known = (p) => !p.css && !(p.key === 'picture|' && iconLike(p)); const [A, B] = [L.filter(known), O.filter(known)]; const pairs = align(A.map((p) => p.key), B.map((p) => p.key)).map(([i, j]) => [A[i], B[j]]);
  const usedL = new Set(pairs.map(([l]) => l)); const usedO = new Set(pairs.map(([, o]) => o));
  for (const l of A) if (!usedL.has(l)) { const o = B.find((x) => !usedO.has(x) && x.key === l.key); if (o) { pairs.push([l, o]); usedL.add(l); usedO.add(o); } }
  // a link or bold words in a text are part of its line on one side and a box of their own on the other: the same text all the same
  for (const l of A) if (!usedL.has(l) && l.whole) { const o = B.find((x) => !usedO.has(x) && x.whole === l.whole); if (o) { pairs.push([l, o]); usedL.add(l); usedO.add(o); } }
  // the same words several times on a page ("Read more"): each goes with the one in its place, in whatever order the two pages list them
  const apart = (l, o) => Math.abs(l.l - o.l) + Math.abs(l.t - o.t); const alikes = new Map(); for (const p of pairs) if (p[0].key === p[1].key && p[0].key !== 'picture|') alikes.set(p[0].key, [...(alikes.get(p[0].key) || []), p]);
  for (const list of alikes.values()) for (let i = 0; i < list.length; i += 1) for (let k = i + 1; k < list.length; k += 1) { const [p, q] = [list[i], list[k]]; if (apart(p[0], q[1]) + apart(q[0], p[1]) + NEARBY < apart(...p) + apart(...q)) [p[1], q[1]] = [q[1], p[1]]; }
  const facts = []; const say = (e, kind, value, size) => facts.push({ e, kind, value, size }); const area = (p) => (p.r - p.l) * (p.b - p.t); const moves = (p, v) => area(p) * Math.min(1, Math.abs(v) / 10);
  for (const [l, o] of sameIcons(L, O, pairs)) { usedL.add(l); usedO.add(o); if (!o.css || o.boxed) pairs.push([l, o]); else for (const [kind, v] of [['width', o.w && o.w - (l.r - l.l)], ['height', o.h && o.h - (l.b - l.t)]]) if (Math.abs(v || 0) > NEAR.picture) say(l.e, kind, `${signed(v)} px`, moves(l, v)); }
  const all = (list) => ` ${list.filter((p) => !p.pic).map((p) => p.key).join(' ')} `; const [inL, inO] = [all(L), all(O)]; let split = 0;
  for (const l of L) if (!usedL.has(l)) { if (!l.pic && inO.includes(l.key)) split += 1; else say(l.e, 'missing', '', area(l)); }
  const extra = O.filter((o) => !usedO.has(o) && !o.css && (o.pic || !inL.includes(o.key))).map((o) => ({ name: o.name, size: area(o) }));
  // ours in its frame, where that is what stands there on the source: the source's record does not say what a frame leaves of its pictures
  for (const pair of pairs) { const [l, o] = pair; if (o.shown) { const far = (w, h) => Math.abs(w - (l.r - l.l)) + Math.abs(h - (l.b - l.t)); const [x, y, w, h] = o.shown; if (far(w, h) < far(o.r - o.l, o.b - o.t)) pair[1] = { ...o, framed: true, l: x, t: y, r: x + w, b: y + h }; } }
  pairs.sort(([a], [b]) => a.t - b.t || a.l - b.l); let moved = 0; let from = 0; const dy = pairs.map(([l, o]) => o.t - l.t);
  // another line height, and the lines stand as far apart, and neither this text nor what follows stands elsewhere for it: nothing to repair
  const still = (l, o, i) => { const by = [i - 1, i, i + 1].filter((k) => dy[k] !== undefined).map((k) => dy[k]); return l.rows === o.rows && Math.abs((o.b - o.t) - (l.b - l.t)) <= NEAR.text && Math.max(...by) - Math.min(...by) <= NEAR.text && [i, i + 1].every((k) => dy[k] === undefined || Math.abs(dy[k] - from) <= NEAR.text); };
  pairs.forEach(([l, o], i) => {
    const near = l.pic ? (small(l) || (l.key === 'picture|' && isDrawing(l)) ? NEAR.icon : NEAR.picture) : NEAR.text; const d = dy[i] - moved; from = moved; if (Math.abs(d) > near) { const next = dy[i + 1]; if (next === undefined ? pairs.length === 1 : Math.abs(next - dy[i]) <= NEAR.text) { say(l.e, 'down from here on', `${signed(d)} px`, 4 * Math.abs(d) * live.side.width); moved = dy[i]; } else say(l.e, 'down', `${signed(d)} px`, moves(l, d)); }
    if (l.pic) { for (const [kind, v] of [['right', o.l - l.l], ['width', (o.r - o.l) - (l.r - l.l)], ['height', (o.b - o.t) - (l.b - l.t)]]) if (Math.abs(v) > near) say(l.e, kind, `${signed(v)} px`, moves(l, v));
      const [p, q] = [live.pictures?.get(l.e.i), (ours.pictures || []).find((x) => x.n === o.e.i)]; if (!p || !q) return; const { shape, at } = otherPart(p, q); const copy = otherCopy(p, q, live.side.width);
      if (shape && !live.passed && !o.framed && /^50% 50%$/.test(q.at)) say(l.e, 'shows another part: its file is', `${shape.here} times as wide as high, source ${shape.there}`, area(l) / 10); if (at) say(l.e, 'object-position', `${at.here}, source ${at.there}`, area(l)); if (copy) say(l.e, 'copy', `${copy.here} px wide, source ${copy.there}`, area(l) / 10); return; }
    const { said: a } = l.e; const { said: b } = o.e; const x = /center/.test(a.ta) ? (o.l + o.r - l.l - l.r) / 2 : /right|end/.test(a.ta) ? o.r - l.r : o.l - l.l; if (Math.abs(x) > near) say(l.e, 'right', `${signed(x)} px`, moves(l, x));
    if (l.rows !== o.rows && l.whole === o.whole) say(l.e, 'lines', `${o.rows}, source ${l.rows}`, area(l));
    for (const [kind, f] of [['size', (s) => `${s.fs}/${s.lh || 'normal'}`], ['weight', (s) => s.fw], ['family', (s) => s.ff], ['colour', (s) => hex(s.color)], ['case', (s) => s.tt]]) if (f(a) !== f(b) && !(kind === 'size' && a.fs === b.fs && still(l, o, i))) { say(l.e, kind, `${f(b)}, source ${f(a)}`, area(l) / 2); if (kind === 'family') facts.at(-1).font = { there: a.ff, here: b.ff, px: l.r - l.l, same: l.key === o.key && l.rows === 1 && o.rows === 1 && a.fs === b.fs && a.fw === b.fw ? Math.abs((o.r - o.l) - (l.r - l.l)) <= NEAR.text : null }; }
    for (const [words, s] of l.flow) { const t = o.flow.get(words); if (t && hex(t.color) !== hex(s.color)) say(l.e, `colour of "${cut(words, 30)}"`, `${hex(t.color)}, source ${hex(s.color)}`, area(l) / 10); }
  });
  return { facts, extra, split, pairs: pairs.length };
}
const offLine = ({ name, sel, facts }) => (sel ? `${name} (${sel}): ${facts.join('; ')}` : `${facts.join('; ')}: ${name}`);
const NAMES = 6; const SPACES = 30;
/** Another copy or another part of the right picture: it stands in its place, so it comes after all that moves, is missing or looks different, and still before a list is cut (COPIES). Pure. */
const ofCopy = (fact) => /^(copy|shows another part|object-position)\b/.test(fact); const COPIES = 5;
/** The largest first, what is off on the page before copies; `most`: of so many lines at least COPIES are kept for copies, if there are as many. Pure. */
export function largestFirst(list, most = Infinity) {
  const by = [...list].sort((a, b) => a.copy - b.copy || b.size - a.size); const of = by.filter((x) => x.copy); const rest = by.filter((x) => !x.copy); const room = most - Math.min(COPIES, of.length); if (by.length <= most || rest.length <= room) return by;
  return [...rest.slice(0, room), ...of.slice(0, most - room), ...rest.slice(room), ...of.slice(most - room)];
}
/** Lines for rows; the same change of copy on several pictures is one line: it is repaired in one place. all = every name. Pure. */
export function offLines(rows, all = true) {
  const by = new Map(); const copyOf = (x) => x.facts.findIndex((f) => /^copy /.test(f)); for (const x of rows) { const i = copyOf(x); if (i >= 0) by.set(x.facts[i], [...(by.get(x.facts[i]) || []), x]); }
  const out = []; const done = new Set(); for (const x of rows) {
    const i = copyOf(x); const same = i >= 0 ? by.get(x.facts[i]) : []; const size = (y, k) => y.sizes?.[k] || 0; if (same.length < 2) { out.push({ line: offLine(x), copy: x.facts.every(ofCopy), size: x.facts.reduce((s, _, k) => s + size(x, k), 0) }); continue; }
    if (x.facts.length > 1) out.push({ line: offLine({ ...x, facts: x.facts.filter((_, k) => k !== i) }), copy: x.facts.every(ofCopy), size: x.facts.reduce((s, _, k) => s + (k === i ? 0 : size(x, k)), 0) });
    if (!done.has(x.facts[i])) { done.add(x.facts[i]); const names = same.map((y) => y.name.replace(/^picture /, '')); out.push({ line: `${x.facts[i]}: ${same.length} pictures: ${(all ? names : names.slice(0, NAMES)).join(', ')}${all || names.length <= NAMES ? '' : ` and ${names.length - NAMES} more`}`, copy: true, size: same.reduce((s, y) => s + size(y, copyOf(y)), 0) }); }
  }
  return out;
}
/** All widths → { lines, rows, compared }: one line per element, in the order of the page; sizes = of each fact how many px of the page it changes, about, for the order when a list is cut. live, ours = [{ side, textBoxes }] in the same order of widths. Pure. */
export function offList(live, ours) {
  const units = unite(live.map((x) => x.side)); const unitOf = live.map(() => new Map()); units.forEach((u, n) => { u.n = n; u.at.forEach((e, k) => { if (e) unitOf[k].set(e, u); }); });
  const found = new Map(); const extra = new Map(); const split = new Set(); const sizes = new Map(); const compared = []; const at = (m, k, w) => m.set(k, [...(m.get(k) || []), w]);
  live.forEach((l, k) => { const w = l.side.width; const r = offAt(l, ours[k]); compared.push(r.pairs); if (r.split) split.add(`${r.split} at ${w}`); for (const f of r.facts) { const u = unitOf[k].get(f.e); if (!found.has(u)) found.set(u, { e: f.e, name: partsOf({ els: live[k].side.els }, l.textBoxes).find((p) => p.e === f.e).name, kinds: new Map(), fonts: [] }); const { kinds, fonts } = found.get(u); if (f.font) fonts.push(f.font); if (!kinds.has(f.kind)) kinds.set(f.kind, new Map()); at(kinds.get(f.kind), f.value, w); const s = sizes.get(u) || sizes.set(u, new Map()).get(u); s.set(f.kind, (s.get(f.kind) || 0) + f.size); } for (const { name: n, size } of r.extra) { at(extra, n, w); sizes.set(n, (sizes.get(n) || 0) + size); } });
  const every = (ws) => (ws.length === live.length ? '' : ` at ${ws.join(' ')}`);
  const rows = [...found].sort(([a], [b]) => a.n - b.n).map(([u, { e, name, kinds, fonts }]) => ({ name, sel: e.sel, ...(fonts.length ? { fonts } : {}), sizes: [...kinds.keys()].map((kind) => sizes.get(u).get(kind)), facts: [...kinds].map(([kind, v]) => `${kind}${[...v].map(([value, ws]) => `${value ? ` ${value}` : ''}${every(ws)}`).join(',')}`) }));
  for (const [n, ws] of extra) rows.push({ name: n, facts: [`only in ours${every(ws)}`], sizes: [sizes.get(n)] });
  // a line does not break at a hard space; one at the end of a text is said only where that text has another number of lines here
  if (live[0]?.side.dom && ours[0]?.side.dom) {
    const words = (t) => flat(String(t).replace(/&nbsp;/g, ' ')).toLowerCase(); const wrapped = [...found].filter(([, { kinds }]) => kinds.has('lines')).flatMap(([u]) => live.map((l, k) => (u.at[k] ? words(partsOf({ els: l.side.els }, l.textBoxes).find((p) => p.e === u.at[k])?.key || '') : '')));
    const apart = spacesApart(textOf(live[0].side.dom), textOf(ours[0].side.dom)).filter(({ says, end }) => !end || wrapped.some((t) => t.includes(words(says))));
    for (const here of [false, true]) { const l = [...new Set(apart.filter((x) => x.here === here).map((x) => `"${x.says}"`))]; if (l.length) rows.push({ name: `${l.slice(0, SPACES).join(', ')}${l.length > SPACES ? ` and ${l.length - SPACES} more` : ''}`, facts: [`${l.length} hard space${l.length > 1 ? 's' : ''} (&nbsp;) ${here ? 'too much' : 'missing'}`], sizes: [24 * live[0].side.width * l.length] }); }
  }
  return { lines: offLines(rows).map((x) => x.line), rows, compared, split: [...split] };
}
const FONT_PX = 500; const FONT_SHARE = 0.9; // so many px of lines, and that share of them, are as long in ours: one font under two names
/**
 * The source's font files under another name: every text would say it. Told by how long its lines are drawn, over all pages: → { names: one line per font, pages: the same without those facts }.
 * A text whose own line is not as long keeps its fact, and so does every text of a font that is really another one. Pure.
 */
export function oneFont(pages) {
  const by = new Map(); const fontKey = (f) => `${f.there}|${f.here}`; for (const f of pages.flatMap(({ rows }) => rows.flatMap((x) => x.fonts || []))) { if (f.same === null) continue; const v = by.get(fontKey(f)) || by.set(fontKey(f), { ...f, all: 0, alike: 0 }).get(fontKey(f)); v.all += f.px; if (f.same) v.alike += f.px; }
  const same = new Map([...by].filter(([, v]) => v.alike >= FONT_PX && v.alike >= FONT_SHARE * v.all)); if (!same.size) return { names: [], pages }; const told = (x) => x.fonts?.every((f) => f.same !== false && same.has(fontKey(f)));
  return {
    names: [...same.values()].sort((a, b) => b.alike - a.alike).map(({ there, here }) => `font "${there}" is called "${here}" here and drawn alike: no text is off for it. A font file of the source keeps the source's name, letter for letter`),
    pages: pages.map((q) => { const rows = q.rows.map((x) => { if (!told(x)) return x; const own = x.facts.map((f) => !/^family /.test(f)); return { ...x, facts: x.facts.filter((_, i) => own[i]), ...(x.sizes ? { sizes: x.sizes.filter((_, i) => own[i]) } : {}) }; }).filter((x) => x.facts.length); return { ...q, rows, ...(q.lines ? { lines: offLines(rows).map((x) => x.line) } : {}) }; }),
  };
}
/**
 * Several pages, [{ slug, rows }] → { alike: what is off in the same way on two or more of them, one line per finding, the largest first, pages: [{ slug, rows }] with the rest }.
 * Counted by the element's name in the source; a missing or additional text is alike only where it is the same text. Pure.
 */
export function offAlike(pages, most = Infinity) {
  const by = new Map(); const keyIn = (x, fact) => (x.sel && !/^missing/.test(fact) ? `${x.sel}: ${fact}` : offLine({ ...x, facts: [fact] }));
  for (const { slug, rows } of pages) for (const x of rows) for (const [i, fact] of x.facts.entries()) { const k = keyIn(x, fact); if (!by.has(k)) by.set(k, { x, fact, on: new Map(), size: 0 }); by.get(k).size += x.sizes?.[i] || 0; const { on } = by.get(k); on.set(slug, [...(on.get(slug) || []), x.name]); }
  const shared = new Map([...by].filter(([, { on }]) => on.size > 1)); const count = ({ on }) => [...on.values()].flat().length;
  return {
    alike: largestFirst([...shared].sort(([, a], [, b]) => b.size - a.size || b.on.size - a.on.size || count(b) - count(a)).map(([k, v]) => ({ ...v, k, copy: ofCopy(v.fact) })), most).map(({ k, x, fact, on }) => `${new Set([...on.values()].flat()).size === 1 ? offLine({ ...x, facts: [fact] }) : `${k}, first at ${x.name}`} · on ${on.size} pages: ${[...on].map(([slug, l]) => `${slug}${l.length > 1 ? ` (${l.length})` : ''}`).join(', ')}`),
    pages: pages.map(({ slug, rows }) => ({ slug, rows: rows.map((x) => { const own = x.facts.map((fact) => !shared.has(keyIn(x, fact))); return { ...x, facts: x.facts.filter((_, i) => own[i]), ...(x.sizes ? { sizes: x.sizes.filter((_, i) => own[i]) } : {}) }; }).filter((x) => x.facts.length) })),
  };
}

// ---- files, the browser, the command -----------------------------------------------------------------------------------------
/** What the freeze saw where several designs share a place (designs.mjs), or null. */
const watchedAt = (slug) => { try { return JSON.parse(readFileSync(join(GATES, 'check', 'designs', `${slug}.json`), 'utf8')); } catch { return null; } };
const captureFile = (slug, w) => join(GATES, `all-${w}`, slug, 'live-snapshot.json');
const frozen = (widths) => [...new Set(widths.flatMap((w) => { const d = join(GATES, `all-${w}`); return existsSync(d) ? readdirSync(d).filter((s) => existsSync(captureFile(s, w))) : []; }))].sort();
/** The style sheets that the freeze has kept of a page, of all its widths. */
const keptSheets = (slug) => [...new Map(WIDTHS.flatMap((w) => { try { return JSON.parse(readFileSync(join(dirname(captureFile(slug, w)), 'baseline.json'), 'utf8')).sheets || []; } catch { return []; } }).map((s) => [`${s.at} ${s.file}`, s])).values()];
/** A page of the source as it was saved: { html, files, kept } for savedSheets, or null. */
export const savedPage = (slug) => { const f = `stardust/current/pages/${slug}.html`; return existsSync(f) ? { html: readFileSync(f, 'utf8'), files: cssFiles('stardust/current'), kept: keptSheets(slug) } : null; }; // eslint-disable-line no-use-before-define
const load = (slug, widths) => widths.filter((w) => existsSync(captureFile(slug, w))).map((w) => JSON.parse(readFileSync(captureFile(slug, w), 'utf8')));
const lineKey = (e) => `${keyOf(e)}|${e.attrs.href || ''}|${file(sourceOf(e))}`;
const OTHERS = 3; // pages whose header and footer are read to know what is shared

const TABS = 5; // pages open at once in the one browser: the widths of a page
/** Our pages as the source was read: asks = [{ url, widths }]; as soon as all widths of one are there, got(its number, sides or an Error) is called, so that no page is kept longer. */
const ourSides = (asks, got) => {
  const slots = Number(process.env.STARDUST_MAX_BROWSERS) || 3; const told = ({ waited }) => { if (waited >= 1) console.error(`[page-file] waited ${waited} s for its turn: the browsers of a project are ${slots} in all, and one of them at a time compares`); }; const t0 = Date.now();
  return withBrowser(() => withBrowser(() => { told({ waited: Math.round((Date.now() - t0) / 1000) }); return readOurs(asks, got); }, { slots }), { slots: 1, dir: `${QUEUE}-off` }); // eslint-disable-line no-use-before-define
};
async function readOurs(asks, got) {
  const tool = (f) => import([`../../diff/scripts/${f}`, `../diff/${f}`].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)).href);
  const [{ openBrowser, openPage, visit }, { clipInventoryInPage, inPage, morePrelude }, { snapshotTableInPage }] = [await tool('measure-live.mjs'), await tool('clip-probe.mjs'), await tool('live-snapshot-capture.mjs')];
  const browser = await openBrowser();
  const read = async (url, width, timeoutMs) => {
    const { ctx, page } = await openPage(browser, { width, stateUrl: url });
    try {
      const v = await visit(page, url, { httpError: 'measure', timeoutMs, settle: { passes: 2, step: 700, dwell: 60, quietMs: 500 } }); if (v.status >= 400) throw new Error(`${url} answered ${v.status}`); await page.setViewportSize({ width, height: 900 }); // as the source was read
      const t = await page.evaluate(inPage(snapshotTableInPage, {})); const icons = await page.evaluate(cssIconsInPage, ICON); const pictures = await page.evaluate(picturesInPage, 1500); const { textBoxes } = await page.evaluate(inPage(clipInventoryInPage, { minCut: 2, rootSel: null, maxFindings: 1 }, morePrelude(null)));
      const states = width === STATES_WIDTH ? await readStates(page).catch(() => null) : null;
      return { states, side: readSide({ width, elements: { rows: t.rows }, nodes: t.nodes, landmarks: t.landmarks, dom: t.tree }), textBoxes, icons, pictures };
    } finally { await ctx.close(); }
  };
  const jobs = asks.flatMap(({ widths }, n) => widths.map((w, k) => ({ n, k, w }))); const sides = asks.map(({ widths }) => ({ left: widths.length, at: [] }));
  const again = []; const one = async (job, ms, last) => {
    const { n, k, w } = job; const s = sides[n]; try { if (!s.error) s.at[k] = await read(asks[n].url, w, ms); } catch (e) { if (!last && !/ answered \d+$/.test(e.message)) { again.push(job); return; } s.error = e; }
    s.left -= 1; if (!s.left) { got(n, s.error || s.at); s.at = null; }
  };
  try {
    await Promise.all(Array.from({ length: TABS }, async () => { while (jobs.length) await one(jobs.shift(), 30000, false); }));
    for (const job of again) await one(job, 90000, true); // what did not come beside the others comes alone
  } finally { await browser.close(); }
}

/** The CSS of a saved page in its order: its <style> tags and the linked sheets that are saved → { sheets, missing: [address], scripted }. kept = what the freeze has kept of this page (live-sheets.mjs), [{ at, file }]; a sheet that somebody saved by hand is found by its name. */
export function savedSheets(html, base, files, kept = []) {
  const byName = new Map(files.map((f) => [basename(f), f])); const of = (at) => { const l = kept.filter((s) => (at === 'style' ? s.at === at : s.at === at || s.at.split('?')[0] === at.split('?')[0])); const last = basename(at.split('?')[0]); const byLast = l.length || !last || at === 'style' ? [] : kept.filter((s) => basename(s.at.split('?')[0]) === last); const k = l.find((s) => s.at === at) || l[0] || (byLast.length === 1 ? byLast[0] : null); return k && byName.get(k.file); };
  const blank = html.replace(/<!--[\s\S]*?-->|<(script|noscript|template)\b[^>]*>[\s\S]*?<\/\1>/gi, ' '); const missing = []; let scripted = 0; const attr = (t, n) => (new RegExp(`\\s${n}\\s*=\\s*(?:"([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(t) || []).slice(1).find((x) => x !== undefined) || '';
  const stem = (f) => f.toLowerCase().replace(/\.css$/, '').replace(/\.min\b/g, '').replace(/[.-](lc-)?[0-9a-f]{16,}(-lc)?/g, ''); const names = files.map((f) => ({ f, name: basename(f), stem: stem(basename(f)) }));
  const find = (href) => { let u; try { u = new URL(href.replace(/&amp;/g, '&'), base); } catch { return null; } const own1 = of(sheetAt(u.href) || ''); if (own1) return own1; const path = decodeURIComponent(u.pathname); const own = basename(path); const whole = path.replace(/^\/+/, '').replace(/\//g, '_'); const same = names.filter((n) => n.name === own || n.name === whole); if (same.length === 1) return same[0].f; const long = names.filter((n) => n.stem.length > 5 && (stem(whole) === n.stem || stem(whole).endsWith(`_${n.stem}`))).sort((a, b) => b.stem.length - a.stem.length); return (same.length ? same.find((n) => n.name === whole) : null)?.f || (long[0] && (long.length < 2 || long[1].stem.length < long[0].stem.length) ? long[0].f : null); };
  const read = (href, deep = 0) => { const f = find(href); if (!f) { let u = href.replace(/&amp;/g, '&'); try { u = new URL(u, base).href; } catch { /* as it stands */ } if (!missing.includes(u)) missing.push(u); return []; } const css = readFileSync(f, 'utf8'); return [...(deep < 3 ? imported(css, deep) : []), css]; }; const imported = (css, deep) => [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/@import\s+(?:url\(\s*)?["']?([^"')\s;]+)/gi)].flatMap((m) => read(m[1], deep + 1)); // eslint-disable-line no-use-before-define
  const sheets = []; for (const m of blank.matchAll(/<style\b([^>]*)>([\s\S]*?)<\/style>|<link\b[^>]*>/gi)) { const tag = m[2] === undefined ? m[0] : ` ${m[1]}`; const media = attr(tag, 'media'); let css; if (m[2] !== undefined) { if (!m[2].trim()) { scripted += 1; continue; } css = [...imported(m[2], 0), m[2]]; } else { const href = attr(tag, 'href'); if (!href || !/(^|\s)stylesheet(\s|$)/i.test(attr(tag, 'rel')) || /^print$/i.test(media)) continue; css = read(href); } sheets.push(...css.map((c) => (media && !/^(all|screen)$/i.test(media) ? `@media ${media} {${c}}` : c))); }
  // what a script filled: its elements are empty in the saved page, and nobody knows which text was whose, so all of it stands at the end
  if (scripted) { const l = kept.filter((s) => s.at === 'style').map((s) => byName.get(s.file)).filter(Boolean); if (l.length) { sheets.push(...l.map((f) => readFileSync(f, 'utf8'))); scripted = 0; } }
  return { sheets, missing, scripted };
}
/**
 * The rule by which the source gives its pictures their height, where that is a number of its own (a padding of 75.8 %, an aspect-ratio, a height) that comes to within 3 px of the
 * file's shape: from the file alone ours would be a part of a pixel higher or lower, and that shows in every edge. Said for a kind of frame that stands three times or more on the page,
 * and only where the rule read from the sheets gives the height that was measured; else nothing. → the lines of the first such frame. Pure.
 */
export function pictureFrames({ sides, units, sheets, height }) {
  const k = sides.findIndex((s) => s.width >= 768); const side = sides[Math.max(0, k)]; if (!side) return []; const { els } = side; const holds = new Map(); const content = els.filter((e) => e.on && e.said && (e.own || e.said.nat || (isPicture(e) && e.tag !== 'picture')));
  for (const e of content) for (let p = e; p; p = els[p.parent]) holds.set(p, (holds.get(p) || 0) + 1);
  const kinds = new Map(); for (const e of content) if (e.tag === 'img' && e.said.nat && !e.chrome && !e.state && e.box[2] >= 100) { let f = e; for (let p = els[e.parent]; p && !/^(body|main)$/.test(p.tag) && holds.get(p) === 1; p = els[p.parent]) f = p; const [w, h] = e.said.nat.split('x').map(Number); if (f !== e && Math.abs((e.box[2] * h) / w - f.box[3]) < 3) { let way = ''; for (let p = e; p !== f; p = els[p.parent]) way = ` ${p.tag}${way}`; const key = `${f.tag}.${f.sel.split('.')[1] || ''}${way}`; kinds.set(key, [...(kinds.get(key) || []), f]); } }
  return [...kinds.values()].filter((l) => l.length >= 3).sort((a, b) => b.length - a.length).slice(0, 2).reduce((found, list) => {
    if (found.length) return found;
    const shape = (e) => { let p = els[e.i]; while (p.tag !== 'img' || !p.said) p = els[p.i + 1]; const [w, h] = p.said.nat.split('x').map(Number); return [p.box[3], (p.box[2] * h) / w]; }; if (list.filter((f) => shape(f).some((h) => Math.abs(h - f.box[3]) >= 0.1)).length < list.length / 2) return []; // the frame has the file's shape: nothing to take over
    const some = [...new Map([...list].reverse().map((f) => [Math.round((1000 * f.box[3]) / f.box[2]), f])).values()].reverse().slice(0, 3); const of = (f) => stylesOf({ sides, units, tops: [units.find((u) => u.at[sides.indexOf(side)] === f)], sheets, height }).lines;
    const right = (f) => [...of(f).join('\n').matchAll(/(?:padding (?:0(?:px)? 0(?:px)? )?([\d.]+)%|aspect-ratio ([\d.]+)(?: ?\/ ?([\d.]+))?|[{;] height ([\d.]+)px)/g)].some(([, pad, a, b, px]) => Math.abs((pad ? (pad / 100) * f.box[2] : a ? (f.box[2] * (b || 1)) / a : Number(px)) - f.box[3]) < 0.1);
    return some.every(right) ? of(some[0]) : [];
  }, []);
}
const cssFiles = (d) => (existsSync(d) ? readdirSync(d, { withFileTypes: true }).flatMap((f) => (f.isDirectory() ? cssFiles(join(d, f.name)) : f.name.endsWith('.css') ? [join(d, f.name)] : [])) : []);
/** pictureFrames of a page that is frozen and saved, else []. Whatever is wrong with a record, nothing ends here. */
export function framesOf(slug, snaps = load(slug, WIDTHS)) {
  try { const saved = `stardust/current/pages/${slug}.html`; if (!snaps.length || !existsSync(saved)) return []; const sides = snaps.map((s) => ({ ...readSide(s), dom: s.dom })); const units = unite(sides); units.forEach((u, n) => { u.n = n; }); return pictureFrames({ sides, units, sheets: savedSheets(readFileSync(saved, 'utf8'), snaps[0].url, cssFiles('stardust/current'), keptSheets(slug)).sheets, height: snaps[0].vh || 900 }); } catch { return []; }
}
const STATES = 12; // lines about the pointer and the focus
const RINGS = 6; // kinds of controls said
/** What the pointer and the focus change on the live page, as the freeze has read it, or null: a record from before that has none. */
const statesOf = (slug) => { try { return JSON.parse(readFileSync(join(dirname(captureFile(slug, STATES_WIDTH)), 'baseline.json'), 'utf8')).states || null; } catch { return null; } };
/** What the source's sheets change on a control the keyboard stands on, at the width of a desktop → [line]; [] = nothing is known. No check compares it. */
export function ringsOf(slug, snaps = load(slug, WIDTHS)) {
  try {
    const saved = `stardust/current/pages/${slug}.html`; const s = snaps.find((x) => x.width === 1440) || snaps.at(-1); if (!s || !existsSync(saved)) return []; const sides = [{ ...readSide(s), dom: s.dom }]; const { sheets, missing, scripted } = savedSheets(readFileSync(saved, 'utf8'), s.url, cssFiles('stardust/current'), keptSheets(slug)); const kinds = stylesOf({ sides, units: [], tops: [], sheets, height: s.vh || 900 }).focus(0); if (!kinds.length) return [];
    const wordsOf = (e) => { for (let i = e.i; i <= e.end; i += 1) if (sides[0].els[i].own) return `${e.tag} "${cut(sides[0].els[i].own, 30)}"`; return e.sel; }; const some = (l) => [...new Set(l.map(wordsOf))].slice(0, 3).join(', '); const lacks = missing.length || scripted;
    return [`What the source's own rules change when Tab reaches a control, at ${s.width} px. No check compares it: build it with the block.${lacks ? ' Some of its style sheets are not saved: look at the live page too.' : ''}`,
      ...kinds.slice(0, RINGS).map(({ said, all }) => `- ${all.length} control${all.length > 1 ? 's' : ''} (${some(all)}): ${said}${said === 'no ring of the browser' ? ' and nothing else: a script may draw one, look at the live page' : ''}`), ...(kinds.length > RINGS ? [`- ${kinds.length - RINGS} more kinds, ${kinds.slice(RINGS).reduce((n, x) => n + x.all.length, 0)} controls: ${some(kinds.slice(RINGS).flatMap((x) => x.all))}`] : [])];
  } catch { return []; }
}
const headOf = (slug, snaps) => { const states = statesOf(slug); if (states) return ['## Pointer and keyboard focus', ...stateLines(states)]; const rings = ringsOf(slug, snaps); return rings.length ? ['## Keyboard focus', ...rings] : []; };
const frameLines = new Map();
/** The same on one line, for a hint of check-once.mjs, or ''. Worked out once per page. */
export function frameLine(slug) { if (!frameLines.has(slug)) { frameLines.set(slug, framesOf(slug).map((x) => x.trim().replace(/ @ [-\d,.]+/, '').replace(/ \{ hovered[^}]*\}/g, '').replace(/ \*(?=[; ])/g, '')).join(' ')); } return frameLines.get(slug); }
/** page-file.mjs styles: prints one part. */
function styles(slug, part, { widths, up, nth, shared }) {
  const snaps = load(slug, widths); const sides = snaps.map((s) => ({ ...readSide(s), dom: s.dom })); const saved = `stardust/current/pages/${slug}.html`; if (!existsSync(saved)) { console.error(`page-file: ${saved} is not there: its style tags and links are needed`); return 2; }
  let tops; let within = null; let more = 0; let units; const count = /^#*\s*(\d+)$/.exec(part);
  if (count) {
    const cutUp = pageText(slug, sides, { shared, cutOnly: true }); units = cutUp.units; const lines = cutUp.parts[Number(count[1]) - 1]; if (!lines) { console.error(`page-file: ${slug} has ${cutUp.parts.length} part(s), not ${count[1]}`); return 2; }
    const own = lines.map((l) => l.it).filter((it) => it.kind !== 'aloud'); const here = new Set(own.map((it) => it.u)); tops = own.filter((it) => !here.has(it.parent)).map((it) => it.u); const next = cutUp.parts[Number(count[1])]; const to = next ? next[0].it.u.n : Infinity; const holds = (u) => own.some((it) => u.at.some((e, k) => { const x = it.u.at[k]; return e && x && e.i <= x.i && x.i <= e.end; })); within = new Set(units.filter((u) => u.n >= own[0].u.n && u.n < to && (!u.at.some((e) => e && e.chrome) || holds(u)))); if (up) { console.error('page-file: --up goes with an element, not with the number of a part'); return 125; }
  } else {
    units = unite(sides); units.forEach((u, n) => { u.n = n; }); const seen = (u) => u.at.find((e) => e && e.on); const said = flat(part).toLowerCase(); const list = units.filter((u) => seen(u)); let hit = list.filter((u) => seen(u).sel.toLowerCase() === said); if (!hit.length) hit = list.filter((u) => seen(u).own && flat(seen(u).own).toLowerCase().includes(said.replace(/^"|"$/g, ''))); if (!hit.length) { console.error(`page-file: nothing on ${slug} is called ${part}: give an element as the page file prints it, words of it, or the number of a part`); return 2; }
    const one = hit[nth - 1]; if (!one) { console.error(`page-file: ${hit.length} element(s) are called ${part}, not ${nth}`); return 2; } more = hit.length - 1; let top = one; for (let i = 0; i < up; i += 1) { const k = top.at.findIndex((e) => e && e.on); const p = k < 0 ? -1 : top.at[k].parent; const above = p >= 0 && units.find((u) => u.at[k] && u.at[k].i === p); if (!above) break; top = above; } tops = [top];
  }
  const { sheets, missing, scripted } = savedSheets(readFileSync(saved, 'utf8'), snaps[0].url, cssFiles('stardust/current'), keptSheets(slug)); const { lines, notes } = stylesOf({ sides, units, tops, within, sheets, height: snaps[0].vh || 900 });
  console.log(`${slug}, ${count ? `part ${count[1]}` : part}${up ? `, ${up} up` : ''}${more ? ` (number ${nth} of ${more + 1})` : ''}: a draft of measured values. Write the block fresh, in the project's own names and on its base styles, and leave out what it does not need.\nAn element: its words, or its place at ${snaps[0].width} px (x,y,width,height); { what is set }. "a | b from 750" = b from 750 px on, there the source itself switches; "~768" = it was so at 768 px, no rule says where it switches; "-" = nothing is set. "5×" = five side by side, "a / b" = one value for each. "hovered around it" = the pointer is on an element around it. Type, colours and boxes: the page file. Keyboard focus: the page file's head. Pressed and checked states: nowhere here.\n`);
  let room = PART; const shown = lines.filter((l) => (room -= l.length + 1) > 0); console.log(shown.join('\n') || 'Nothing is set here beyond type, colours and boxes.');
  const tell = [shown.length < lines.length && `${lines.length - shown.length} more lines: ask for a smaller element`, ...notes, missing.length && `${missing.length} linked style sheet(s) are not saved, what they set is MISSING here. Save them in stardust/current/assets/css/ under their own names, then ask again:\n  ${missing.slice(0, 12).join('\n  ')}${missing.length > 12 ? `\n  and ${missing.length - 12} more` : ''}`, scripted && `${scripted} style tag(s) are filled by a script: their rules are not in the saved page`].filter(Boolean); if (tell.length) console.log(`\nNot here:\n${tell.map((t) => `- ${t}`).join('\n')}`);
  return lines.length || !missing.length ? 0 : 2;
}

async function main(argv) {
  const usage = (why) => { console.error(`page-file: ${why}. See --help`); return 125; };
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*\n([\s\S]*?)\n \*\//)[1].replace(/^ \* ?/gm, '')); return 0; }
  const all = argv.includes('--all'); let widths = WIDTHS; const names = []; const way = { up: 0, nth: 1 };
  for (let i = 0; i < argv.length; i += 1) { const a = argv[i]; if (a === '--all') continue; if (a === '--widths') { i += 1; widths = String(argv[i] || '').split(',').map(Number); if (!widths.every((w) => w > 0)) return usage('--widths needs px values, 360,1440'); } else if (a === '--up' || a === '--nth') { i += 1; const n = Number(argv[i]); if (!Number.isInteger(n) || n < 1) return usage(`${a} needs a whole number`); way[a.slice(2)] = n; } else if (a.startsWith('--')) return usage(`unknown flag ${a}`); else names.push(a); }
  const have = frozen(widths);
  if (names[0] === 'off') {
    const slugs = names.slice(1, -1); const to = names.length > 2 ? names.at(-1) : ''; if (!slugs.length || !/^https?:/.test(to)) return usage('off needs <slug> <url of our page>, or several slugs and our host'); const several = slugs.length > 1; if (several && new URL(to).pathname !== '/') return usage(`off of several pages needs our host alone, not ${to}: each page's path is the source's`);
    const not = slugs.filter((x) => !have.includes(x)); if (not.length) { console.error(`page-file: ${not.join(', ')} is not frozen (${GATES}/all-<width>/<slug>)`); return 2; }
    const asks = slugs.map((slug) => { const at = widths.filter((w) => existsSync(captureFile(slug, w))); return { slug, widths: at, url: several ? new URL(new URL(load(slug, at.slice(0, 1))[0].url).pathname.replace(/\/(index(\.html?)?)?$/, '') || '/', to).href : to }; }); let results = []; let fonts = [];
    await ourSides(asks, (n, ours) => { if (ours instanceof Error) { if (!several) throw ours; results[n] = { slug: slugs[n], error: ours.message, rows: [] }; return; } const passed = passedAt(slugs[n]); const live = load(slugs[n], asks[n].widths).map((s) => ({ passed: passed.includes(s.width), side: readSide(s), textBoxes: s.probes.contentPresence.textBoxes, pictures: picturesBy(s, savedLists(slugs[n])) })); const at = statesOf(slugs[n]); const here = ours.find((o) => o.states)?.states; results[n] = { slug: slugs[n], ...offList(live, ours), told: at && here ? statesOff(at, here) : null }; });
    ({ names: fonts, pages: results } = oneFont(results)); const { alike, pages } = several ? offAlike(results, all ? Infinity : LINES) : { alike: [], pages: results }; const cutAt = (l) => (all ? l : l.slice(0, LINES)); const more = (l) => { if (!all && l.length > LINES) console.log(`… and ${l.length - LINES} smaller ones left out: repair these first, the check says what is left`); }; const off = fonts.length > 0 || results.some((x) => x.rows.length);
    if (several) console.log(`${slugs.length} pages. Not compared: colours of boxes, borders, background pictures.`); const legend = '"down", "right" = px ours is lower, further right (-: higher, further left). "from here on" = all below moves with it: repair the first one first.'; if (several && off) console.log(legend);
    if (fonts.length) console.log(`${several ? '\n' : ''}${fonts.map((l) => `- ${l}`).join('\n')}`);
    if (alike.length) { console.log(`\nOff alike on several pages: ${alike.length}. Repair these first, in what the pages share.\n${cutAt(alike).map((l) => `- ${l}`).join('\n')}`); more(alike); }
    for (const [n, x] of results.entries()) {
      if (several) console.log(''); if (x.error) { console.log(`${x.slug}: NOT compared: ${x.error}`); continue; } const found = offLines(pages[n].rows, all); const own = (all || found.length <= LINES ? [...found.filter((y) => !y.copy), ...found.filter((y) => y.copy)] : largestFirst(found, LINES)).map((y) => y.line); const { lines, compared, split } = x;
      console.log(`${x.slug}: ${lines.length ? `${lines.length} texts and pictures are off${own.length < lines.length ? `, ${lines.length - own.length} of them only as said above` : ''}` : 'nothing is off'}; compared ${asks[n].widths.map((w, k) => `${compared[k]} at ${w}`).join(', ')}.${split.length ? ` Words that stand here, divided over other elements, not compared: ${split.join(', ')}.` : ''}${several ? '' : ' Not compared: colours of boxes, borders, background pictures.'}`);
      if (own.length) console.log(`${several ? '' : `${legend}\n`}${!all && own.length > LINES ? `The ${LINES} largest of ${own.length}, the largest first:\n` : ''}${cutAt(own).map((l) => `- ${l}`).join('\n')}`); more(own);
    }
    const said = new Map(); for (const x of results) for (const l of x.told?.lines || []) said.set(l, [...(said.get(l) || []), x.slug]); const states = [...said]; // what the header has stands once, with its pages
    if (results.some((x) => x.told)) console.log(`\nPointer and keyboard focus at ${STATES_WIDTH} px, ${results.reduce((n, x) => n + (x.told?.compared || 0), 0)} controls with the same words compared. It fails nothing: repair it with the block.${states.length ? '' : ' Nothing is different.'}`);
    for (const [l, on] of all ? states : states.slice(0, STATES)) console.log(`- ${l}${several ? ` [${on.slice(0, 3).join(', ')}${on.length > 3 ? ` and ${on.length - 3} more` : ''}]` : ''}`); if (!all && states.length > STATES) console.log(`… and ${states.length - STATES} more: --all`);
    const lost = results.filter((x) => x.error); if (several && lost.length) console.log(`\nNOT compared, ask again for them: ${lost.map((x) => x.slug).join(', ')}. Nothing above is about them.`);
    return results.some((x) => x.error) ? 1 : off ? 2 : 0;
  }
  if (names[0] === 'styles' && names.length !== 3) return usage('styles needs <slug> <part>'); const part = names[0] === 'styles' ? names.pop() : null; if (part !== null) names.shift(); else if (way.up || way.nth > 1) return usage('--up and --nth go with styles');
  const missing = names.filter((n) => !have.includes(n)); if (missing.length || !have.length) { console.error(`page-file: not frozen: ${missing.join(', ') || 'no page at all'} (${GATES}/all-<width>/<slug>, made by check-once.mjs freeze)`); return 2; }
  const chrome = new Map(); const chromeOf = (slug) => { if (!chrome.has(slug)) chrome.set(slug, new Set(load(slug, widths).flatMap((s) => readSide(s).els.filter((e) => e.chrome).map(lineKey)))); return chrome.get(slug); };
  const sharedOn = (slug) => { const others = all ? [] : have.filter((s) => s !== slug).slice(0, OTHERS).map(chromeOf); return (e) => others.some((o) => o.has(lineKey(e))); };
  if (part !== null) return styles(names[0], part, { widths, ...way, shared: sharedOn(names[0]) });
  mkdirSync(OUT, { recursive: true });
  for (const slug of names.length ? names : have) {
    const snaps = load(slug, widths); const { text } = pageText(slug, snaps.map((s) => ({ ...readSide(s), copies: picturesBy(s, savedLists(slug)) })), { url: snaps[0].url, shared: sharedOn(slug), seen: watchedAt(slug), rings: headOf(slug, snaps) });
    const out = join(OUT, `${slug}.md`); mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, text); const lacks = widths.filter((w) => !snaps.some((s) => s.width === w)); console.log(`${out} ${(text.length / 1024).toFixed(1)} KB, ${text.split('\n').length} lines${lacks.length ? `; not frozen at ${lacks.join(', ')}` : ''}`);
  }
  return 0;
}
if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) process.exitCode = await main(process.argv.slice(2)).catch((e) => { console.error(`page-file: ${e.message}`); return 1; });
