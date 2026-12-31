/* eslint-disable max-len, no-await-in-loop, no-restricted-syntax, no-continue */
/* global document, NodeFilter */
/**
 * skills/replica/scripts/day-later.mjs — our page a day and three weeks after the frozen picture: does it still say what depends on the day?
 * Ours is compared at the moment of the picture (capture-clock.mjs), so an answer that was stored for that day ("open today") looks right for ever. Where our code asks for today, our page is
 * opened at that moment, a day later and three weeks later, at one width. The question: has a card that is still there lost a text, and no other text come in it? A card is the largest part of a
 * block with one heading (without a heading: one link text). An event that is over takes its card with it, and a date that moves on puts another text in the same place: neither is named.
 * A block with two cards or more of which none is left counts too. A day later it is a fault, looked at a second time first, unless not-seen.mjs says where the live page's own rule ends that text; three weeks later a line that fails nothing. A list our page loads
 * with one column that holds the day of the picture and no other is named as well: what such a list says is shown on every day, or on no other. No live load, no picture.
 * Not seen: what stands only behind a press or in a shadow root, and a text without a heading or link in its part of the block. A library for check-once.mjs. No CLI.
 */
import { clockNow } from './capture-clock.mjs';

const DAY = 864e5; const SETTLE_MS = 600; const STEP_MS = 150; const LIMIT_MS = 12000; const NAMED = 3; export const LATER = [1, 21];
/** Which of these files ask for today: a date without a value, but for the year alone and for a time stamp. files = [{ file, text }] → [file]. Pure. */
export const readsToday = (files) => files.filter(({ file, text }) => /\.m?js$/.test(file) && /\bnew Date(?:\(\s*(?:Date\.now\(\)\s*)?\)|\b(?!\s*\())/.test(text.replace(/\/\*[\s\S]*?\*\/|(^|\s)\/\/[^\n]*/g, '$1').replace(/\bnew Date\(\s*\)\.(getFullYear|getTime|valueOf)\(\)/g, ''))).map(({ file }) => file);
/** That many days after the moment of the frozen page. Pure. */
export const daysAfter = (clock, n) => { const c = clock && clock.at ? clock : clockNow(); return { at: new Date(Date.parse(c.at) + n * DAY).toISOString(), zone: c.zone || 'UTC' }; };
/** The day of a clock where it stands, as lists write it: 2026-12-30, 30/12/2026, 12/30/2026, 30.12.2026, and a sheet's own number. Pure. */
export function dayWords(clock) {
  const [d, m, y] = new Intl.DateTimeFormat('en-GB', { timeZone: clock.zone || 'UTC', day: '2-digit', month: '2-digit', year: 'numeric' }).format(new Date(clock.at)).split('/'); const [a, b] = [String(+d), String(+m)];
  return [`${y}-${m}-${d}`, `${d}/${m}/${y}`, `${m}/${d}/${y}`, `${d}.${m}.${y}`, `${a}/${b}/${y}`, `${b}/${a}/${y}`, `${a}.${b}.${y}`, String(Math.round(Date.UTC(y, m - 1, d) / DAY) + 25569)];
}
/** Runs IN THE PAGE: what a visitor reads in each card, { cards: { "<block>|<which of its kind>|<name>|<which of that name>": [text] }, of: { "<block>|<which>": its cards }, ready: are the blocks built? }. */
export function cardTexts() {
  const flat = (t) => (t || '').replace(/\s+/g, ' ').trim(); const H = 'h1,h2,h3,h4,h5,h6,[role=heading]'; const blocks = new Map(); const kinds = {}; const cards = {}; const of = {}; const keys = new Map(); const seen = {};
  for (const b of document.querySelectorAll('[data-block-name]')) { const n = b.dataset.blockName; kinds[n] = (kinds[n] || 0) + 1; blocks.set(b, `${n}|${kinds[n]}`); }
  const known = new Map(); const names = (p) => { if (!known.has(p)) { const say = (q) => [...new Set([...p.querySelectorAll(q)].map((x) => flat(x.textContent)).filter(Boolean))]; const h = say(H); known.set(p, h.length ? h : say('a[href]')); } return known.get(p); };
  const shown = (e) => { const r = e.getBoundingClientRect(); return r.width >= 2 && r.height >= 2 && e.checkVisibility({ visibilityProperty: true }); }; // one that fades in is read as soon as it is there
  const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement; const t = flat(n.data); if (!t || /^(script|style|noscript|template)$/.test(e.localName) || !shown(e)) continue; const b = e.closest('[data-block-name]') || document.body;
    let card = null; for (let p = e; p; p = p.parentElement) { const k = names(p).length; if (k > 1) break; if (k === 1) card = p; if (p === b) break; } if (!card) continue;
    if (!keys.has(card)) { const id = `${blocks.get(b) || 'the page|1'}|${names(card)[0].slice(0, 120)}`; seen[id] = (seen[id] || 0) + 1; keys.set(card, `${id}|${seen[id]}`); cards[keys.get(card)] = []; if (blocks.has(b)) of[blocks.get(b)] = (of[blocks.get(b)] || 0) + 1; }
    const link = e.closest('a[href]'); if (!e.closest(H) && !(link && flat(link.textContent) === t)) cards[keys.get(card)].push(t); // the name itself is no text of the card
  }
  return { cards, of, ready: document.readyState === 'complete' && ![...document.querySelectorAll('[data-block-status]')].some((x) => x.dataset.blockStatus !== 'loaded')};
}
/** What cards that stay have lost, and blocks that have none of theirs left: [{ block, name, texts }] (name null = the block). a, b = cardTexts. Pure. */
export function lostTexts(a, b) {
  const out = []; for (const [key, was] of Object.entries(a.cards)) { const now = b.cards[key]; if (!now) continue; const left = [...now]; const gone = was.filter((t) => { const i = left.indexOf(t); if (i < 0) return true; left.splice(i, 1); return false; }); if (gone.length && !left.length) { const [block, , ...name] = key.split('|'); out.push({ block, name: name.slice(0, -1).join('|'), texts: gone }); } }
  for (const [key, n] of Object.entries(a.of)) if (n > 1 && !b.of[key]) out.push({ block: key.split('|')[0], name: null, texts: [], cards: n });
  return out;
}
/** Lists with a column that holds this one day and no other, in two rows or more: [{ file, column, rows, says: [[values of a column with words]] }], the one that most likely goes with the day first. lists = [{ file, json }]. Pure. */
export function oneDayLists(lists, clock) {
  const words = dayWords(clock); const isDay = (v) => words.includes(v) || v.startsWith(`${words[0]}T`);
  return lists.flatMap(({ file, json }) => (json && typeof json === 'object' ? [json, ...Object.values(json)] : []).filter((s) => s && Array.isArray(s.data)).flatMap((s) => {
    const rows = s.data.filter((r) => r && typeof r === 'object').map((r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, String(v ?? '').trim()]))); const cols = [...new Set(rows.flatMap(Object.keys))]; const filled = (c) => rows.filter((r) => r[c]);
    const column = cols.find((c) => filled(c).length > 1 && filled(c).every((r) => isDay(r[c]))); if (!column) return []; const mine = filled(column);
    // what is said of that day: a column that is empty wherever the day is comes first, then one that says the same of several rows, then the one beside the day
    const worth = (c) => { const v = mine.map((r) => r[c]).filter(Boolean); return !v.length || !v.some((x) => /\p{L}{2}/u.test(x)) || v.some((x) => /^(https?:|\/)/.test(x)) ? 9e9 : new Set(v).size + (filled(c).length === mine.length && rows.length > mine.length ? 0 : 1e6); };
    const says = cols.filter((c) => c !== column && worth(c) < 9e9).sort((x, y) => worth(x) - worth(y) || Math.abs(cols.indexOf(x) - cols.indexOf(column)) - Math.abs(cols.indexOf(y) - cols.indexOf(column))); return [{ file, column, rows: mine.length, says: says.map((c) => [...new Set(mine.map((r) => r[c]).filter(Boolean))]) }];
  }));
}
const alone = (l) => [...new Set(l.map((x) => JSON.stringify(x)))].map((x) => JSON.parse(x)); const both = (a, b) => a.filter((x) => b.some((y) => JSON.stringify(y) === JSON.stringify(x)));
const dayText = (c) => new Intl.DateTimeFormat('en-GB', { timeZone: c.zone, day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(c.at));
const CURE = 'Store the hours or the dates and let the code work out the day\'s answer, never store the answer of one day';
/** One line for what is lost at this moment. Pure. */
export function lostLine(lost, clock, after) {
  const by = new Map(); for (const x of alone(lost)) by.set(x.block, [...(by.get(x.block) || []), x]);
  return [...by].map(([block, l]) => { const empty = l.find((x) => x.name === null); const say = empty ? `none of the ${empty.cards} cards of "${block}" is left` : `${l.length === 1 ? 'a card' : `${l.length} cards`} of "${block}" still there ${l.length === 1 ? 'has' : 'have'} lost a text, and nothing has come for it: ${l.slice(0, NAMED).map((x) => `"${x.name.slice(0, 60)}" has lost "${x.texts.join('", "').slice(0, 80)}"`).join(', ')}${l.length > NAMED ? ` and ${l.length - NAMED} more` : ''}`; return `ours on ${dayText(clock)}, ${after}: ${say}. ${CURE}`; });
}
/** What is lost, in two: said by a list that knows the day of the picture only (nothing answers for that), and the rest, which may end by itself on the live page too. Pure. */
export function byStore(lost, lists) { const said = new Set(lists.flatMap((l) => l.says.flat())); const is = (x) => (x.name === null ? lists.length > 0 : x.texts.some((t) => said.has(t))); return [lost.filter(is), lost.filter((x) => !is(x))]; }
/** One thing to answer for each text of a block, on however many cards. Pure. */
export function endItems(lost, clock) {
  const by = new Map(); for (const x of lost) { const name = `${x.name === null ? 'every card' : x.texts.join(' / ').slice(0, 80)} in ${x.block}`.replace(/['"`]/g, '’').replace(/\|/g, '/'); by.set(name, [...(by.get(name) || []), x]); }
  return [...by].map(([name, l]) => ({ kind: 'ends', name, text: `${lostLine(l, clock, 'a day after the picture')[0]}. Only where the live page drops it by itself too (a last day), read there which rule or date ends it` }));
}
/** The lines for the lists. later = cardTexts of the last day. Pure. */
export const listLines = (lists, first, later) => lists.map((l) => {
  // the state goes, the town stays: then nothing of it is said for ever
  const now = new Set(Object.values((later || {}).cards || {}).flat()); const was = new Set(Object.values(first.cards).flat()); const cols = l.says.map((c) => c.filter((t) => was.has(t))).filter((c) => c.length); const stays = cols.some((c) => !c.some((t) => now.has(t))) ? [] : (cols[0] || []).filter((t) => now.has(t)); const head = `${l.file} holds the answer of one day only (its ${l.rows} dates under "${l.column}" are all the day of the picture)`;
  return { file: l.file, shown: stays.length > 0, line: stays.length ? `${head}: ours shows ${stays.slice(0, 2).map((t) => `"${t.slice(0, 60)}"`).join(' and ')} on every day, also when it isn't true. ${CURE}` : `${head}${later ? ': on any other day it has nothing to say' : ''}. ${CURE}` };
});
/** One look: { cards, of, lists, failed } or { error }. open(clock, watch) → a page taken to our address, watch(page) called before it goes there. */
async function look(open, clock, alive) {
  const lists = new Map(); const failed = new Set(); const reads = []; let page = null; const end = Date.now() + LIMIT_MS; alive();
  const watch = (p) => {
    p.on('requestfailed', (q) => { if (/^(xhr|fetch|script)$/.test(q.resourceType())) failed.add(q.url().split('?')[0]); });
    p.on('response', (r) => { const q = r.request(); const at = r.url().split('?')[0]; if (!/^(xhr|fetch|script)$/.test(q.resourceType())) return; if (r.status() >= 400) failed.add(at); else if (/\.json$/.test(at) && new URL(at).origin === new URL(p.url() === 'about:blank' ? at : p.url()).origin) reads.push(r.json().then((j) => { lists.set(new URL(at).pathname.slice(1), j); }).catch(() => {})); });
  };
  const cut = (what) => { let t; return Promise.race([what, new Promise((_, no) => { t = setTimeout(() => no(new Error(`not ready in ${LIMIT_MS / 1000} s`)), Math.max(1, end - Date.now())); })]).finally(() => clearTimeout(t)); };
  try {
    page = await open(clock, watch); let was = ''; let since = Date.now(); let y = -1; let got = null; // what loads where the visitor comes is scrolled to first, one step at a time from outside
    for (;;) { const now = await cut(page.evaluate(() => { const at = window.scrollY; window.scrollBy({ top: 700, behavior: 'instant' }); return window.scrollY > at ? window.scrollY : -1; })); if (now < 0 || now === y || now > 40000) break; y = now; await page.waitForTimeout(40); }
    for (;;) { got = await cut(page.evaluate(cardTexts)); const now = JSON.stringify(got); if (!got.ready || now !== was) { was = now; since = Date.now(); } else if (Date.now() - since >= SETTLE_MS) break; if (Date.now() > end) throw new Error(`not ready in ${LIMIT_MS / 1000} s`); await page.waitForTimeout(STEP_MS); }
    await cut(Promise.all(reads)); return { cards: got.cards, of: got.of, lists: [...lists].map(([file, json]) => ({ file, json })), failed: [...failed] };
  } catch (e) { return { error: String(e.message).split('\n')[0] }; } finally { if (page) await page.context().close().catch(() => {}); }
}
/** Our page at the moment of its picture and later: { faults: [line], ends: [{ kind, name, text }] (faults that not-seen.mjs can answer), repairs: [line], lists: [{ file, shown, line }], unasked: line? }. A look that did not finish, or that lost something while a service did not answer that did at first, says nothing about ours: that is told. */
export async function lookLater(open, clock, alive = () => {}) {
  const at = [0, ...LATER].map((n) => daysAfter(clock, n)); const [first, ...later] = await Promise.all(at.map((c) => look(open, c, alive))); const out = { faults: [], ends: [], repairs: [], lists: [] };
  const silent = (l, ref) => l.failed.find((u) => !ref.failed.includes(u)); const unasked = (i, w) => { out.unasked = [...(out.unasked || []), `ours was not asked for ${dayText(at[i + 1])}: ${w}`]; };
  for (const [i, l] of later.entries()) {
    if (first.error || l.error) { unasked(i, first.error || l.error); continue; } let lost = lostTexts(first, l); if (!lost.length) continue;
    const [f2, l2] = await Promise.all([look(open, at[0], alive), look(open, at[i + 1], alive)]); if (f2.error || l2.error) { unasked(i, f2.error || l2.error); continue; } const no = silent(l2, f2); if (no) { unasked(i, `${no} did not answer`); continue; } // what is lost may be its answer
    lost = both(lost, lostTexts(f2, l2)); if (!lost.length) continue; // it changes by itself
    if (i === 0) { const [stored, ends] = byStore(lost, oneDayLists(first.lists, at[0])); if (stored.length) out.faults.push(...lostLine(stored, at[1], 'a day after the picture')); out.ends = endItems(ends, at[1]); } else { const old = new Set(out.faults.length || out.ends.length ? lostTexts(first, later[0]).map((x) => JSON.stringify(x)) : []); const more = lost.filter((x) => !old.has(JSON.stringify(x))); if (more.length) out.repairs.push(...lostLine(more, at[2], 'three weeks after the picture').map((x) => `${x}. It fails nothing: an offer or a notice may end by then`)); }
  }
  if (!first.error) out.lists = listLines(oneDayLists(first.lists, at[0]), first, [...later].reverse().find((l) => !l.error));
  return out;
}
/** What fails nothing, for the summary, each once. Pure. */
export const laterRepairs = (widths = {}) => [...new Set(Object.values(widths).flatMap((r) => r.later || []))];
