/* eslint-disable no-restricted-syntax, no-await-in-loop, max-len, object-curly-newline, no-use-before-define, no-continue */
/**
 * skills/replica/scripts/actions-use.mjs
 *
 * Uses every action of an open page once and records what each one does: menus first, then all others. Nothing is typed, no form
 * is sent, no page is left, and nothing is changed for the site: what buys, books or votes is not pressed, and a request that is not shown to be a read
 * is stopped (live-lock.mjs). The same code runs on the live page (stitch-shot --actions, after the reference is saved) and on ours
 * (check-once, after a page was read); actions-compare.mjs compares the two records. A library: no CLI.
 */
import { createHash } from 'node:crypto';
import { copyFileSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { armScript, inFrames, installActions, lockChanges, markStart, startNow, waitedFor, whyNot, withAnswers } from './actions-in-page.mjs';
import { noteUnder } from './opened-words.mjs';
import { BACK, CLOSE, MORE, NEXT, SHUT_MS, UNUSED, isArrow, isDot, nameOf, pairs, sameLink, sayLeft, sayStart, sayUnused, told } from './actions-compare.mjs';

export const ACTIONS_VERSION = 13; // a record of another version is not compared: raise it when what is recorded changes
export const ACTION_WIDTHS = [1440, 360]; // where there is a mouse, and a phone
export const ACTION_LIMIT_MS = Number(process.env.STARDUST_ACTION_LIMIT_MS) || 60000; // for all actions of one page at one width; twice that where the menus are used, for all pages with that header
const MOUSE_FROM = 900; // px: from here on a menu may open when it is pointed at
const STUDY_MS = 20000; const STUDIES = 3; const EMPTY_MS = 5000; const ENDS_MS = 5000; const FORMS = ['field', 'choice', 'send']; const CHOICES = 8; // how many entries of one list outside a form are used; the others are listed
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const near = (a, b, d = 3) => Math.abs(a.x - b.x) <= d && Math.abs(a.y - b.y) <= d;
const most = (list) => { const n = new Map(); list.forEach((v) => n.set(v, (n.get(v) || 0) + 1)); return ([...n].sort((p, q) => q[1] - p[1])[0] || [0])[0]; };

/** Where a link leads, without what counts visits (that is added to a link while it is pressed). Pure. */
const leads = (r) => { if (!r.href) return ''; try { const u = new URL(r.href); [...u.searchParams.keys()].filter((k) => /^(utm_.*|_gl|_ga|gclid|fbclid|msclkid)$/i.test(k)).forEach((k) => u.searchParams.delete(k)); return u.href; } catch { return r.href; } };
/** What is different between two looks at a page. Rows that move by themselves (`restless`) say nothing, nor do those `plays(row)` is true for. Pure. */
export function changes(a, b, restless = new Set(), plays = () => false) {
  const free = (r) => !restless.has(Number(r.id)) && !plays(r); const scroll = b.state.scroll - a.state.scroll;
  const twin = (r, rows) => Object.values(rows).some((o) => o.t === r.t && o.k === r.k && near(o, r)); // rebuilt, and looks the same
  // a header that goes and comes with the scroll: that is the scroll, not the press. Not the box the pressed control stands in (`a.pin`): it was closed, and the page got shorter
  const rolled = (r, y) => Math.abs(scroll) > 2 && (y.out || {})[r.id] !== undefined && y.out[r.id] !== a.pin;
  const only = (x, y) => Object.values(x.rows).filter((r) => free(r) && !rolled(r, y) && (!y.rows[r.id] || y.rows[r.id].t !== r.t) && !twin(r, y.rows));
  // one card takes the place of another, and its link says the same at the same spot: it is new where it leads elsewhere. Only among what else is new there: an address alone that changes shows nothing
  const relinked = (x, y, news) => { if (!news.length) return news; const box = { x: Math.min(...news.map((r) => r.x)), y: Math.min(...news.map((r) => r.y)), r: Math.max(...news.map((r) => r.x + (r.w || 0))), b: Math.max(...news.map((r) => r.y + (r.h || 0))) };
    const old = Object.values(y.rows); return [...news, ...Object.values(x.rows).filter((r) => r.href && !news.includes(r) && free(r) && !rolled(r, y) && r.x >= box.x - 3 && r.y >= box.y - 3 && r.x + (r.w || 0) <= box.r + 3 && r.y + (r.h || 0) <= box.b + 3)
      .filter((r) => { const was = [...(y.rows[r.id] ? [y.rows[r.id]] : []), ...old.filter((o) => o.t === r.t && o.k === r.k && near(o, r))]; return was.length && !was.some((o) => leads(o) === leads(r)); })]; };
  const moved = Object.values(b.rows).filter((r) => free(r) && a.rows[r.id] && a.rows[r.id].t === r.t).map((r) => ({ id: r.id, dx: r.x - a.rows[r.id].x, dy: r.y - a.rows[r.id].y }))
    .filter((m) => Math.abs(m.dx) > 2 || (Math.abs(m.dy) > 2 && Math.abs(m.dy - scroll) > 2)); // what is fixed to the window goes with the scroll
  const was = new Map(a.state.media.map((m) => [m.id, m.plays])); const now = new Set(b.state.media.map((m) => m.id)); const media = b.state.media.filter((m) => was.has(m.id) && was.get(m.id) !== m.plays).map((m) => (m.plays ? 'plays' : 'stops'));
  // a player the action has made plays too; not one that was playing before and was only made anew
  const anew = a.state.media.filter((m) => m.plays && !now.has(m.id)).length; media.push(...b.state.media.filter((m) => !was.has(m.id) && m.plays).slice(anew).map(() => 'plays'));
  return { appeared: relinked(b, a, only(b, a)), gone: relinked(a, b, only(a, b)), moved, scroll, stands: b.state.scroll, media, path: a.state.path !== b.state.path ? b.state.path : null, step: b.state.step > a.state.step };
}
/** The rows that differ between two looks, each once, as { k, t }; `of`: only these. Pure. */
export const movers = (a, b, of = null) => { const c = changes(a, b); const out = new Map(); [...c.appeared, ...c.gone, ...c.moved.map((m) => b.rows[m.id])].filter((r) => !of || of.has(r.id)).forEach(({ k, t }) => out.set(`${k} ${t}`, { k, t })); return [...out.values()]; };
/** Did nothing happen? Pure. */
export const nothing = (c) => !c.appeared.length && !c.gone.length && !c.moved.length && Math.abs(c.scroll) < 3 && !c.media.length && !c.path;
/** Does the second look still show what the first one did, its words, or its pictures where it has none? What came on top says nothing against it. Pure. */
export const stillShows = (first, second) => { const said = (d) => { const w = d.appeared.filter((r) => r.k === 'text' || r.k === 'field'); return (w.length ? w : d.appeared).map(({ k, t }) => `${k} ${t}`); }; const has = new Set(second.appeared.map(({ k, t }) => `${k} ${t}`)); return said(first).every((x) => has.has(x)); };
/** The controls, by their way (`way`), whose panel this record took with the mouse on them, since it did not stay when the mouse left. Pure. */
export const heldOf = (r, way = []) => (r ? (r.inside || r.controls || []).flatMap((c) => { const w = [...way, nameOf(c)]; return [...(c.did?.mouse === 'on' ? [w.join(' › ')] : []), ...heldOf({ inside: c.inside }, w)]; }) : []);
/** What the live page's record left alone for its name (a buy, a vote): the names. Ours leaves the same ones, and no other: a press on our own page changes nothing for anyone. */
export const barredOf = (r) => new Set((r ? r.inside || r.controls || [] : []).flatMap((c) => [...(c.unused === UNUSED.changes ? [nameOf(c)] : []), ...barredOf({ inside: c.inside })]));
const boxOf = (rows) => (rows.length ? { x: Math.min(...rows.map((r) => r.x)), y: Math.min(...rows.map((r) => r.y)), r: Math.max(...rows.map((r) => r.x + r.w)), b: Math.max(...rows.map((r) => r.y + r.h)) } : null);

/**
 * A button for more, below what its press brought: many pages make a new one each time, others move the same one down. A visitor sees no difference, so it is always told as a new one: the old one
 * went, one came, and that one is used again from there. a = the page before the press, d = what changed (changes), at = where it was pressed, in the page. → d. Pure.
 */
export function newButton(c, a, d, at) {
  if (!MORE.test(c.text || '') || !d.appeared.length) return d; const down = Math.max(...d.appeared.filter((r) => r.k !== 'layer').map((r) => r.y));
  const m = d.moved.find(({ id, dy }) => { const was = a.rows[id]; return was && was.t === c.text && dy > 0 && was.y + dy >= down && at[0] >= was.x - 40 && at[0] <= was.x + was.w + 40 && at[1] >= was.y - 40 && at[1] <= was.y + was.h + 40; }); if (!m) return d;
  const was = a.rows[m.id]; return { ...d, appeared: [...d.appeared, { ...was, x: was.x + m.dx, y: was.y + m.dy }], gone: [...d.gone, was], moved: d.moved.filter((r) => r !== m), stays: true };
}
/** Both locks: no form leaves its page, in any frame, and on the network nothing passes that is not shown to be a read. → the second one. */
async function lockForms(page, ours) { await page.context().addInitScript({ content: armScript }); await inFrames(page, armScript); return lockChanges(page, { ours }); }
const barred = (c) => !!c.facts && !!whyNot(c.facts); // what is not pressed for what it says: it may be pointed at, where that opens a menu
/**
 * An answer that was stopped: where nothing followed, nobody saw what the control does, and it counts as not used. An address that three controls or more asked, each of which did
 * show something or most of all that were pressed, or that the page asks by itself, is the site's own counting: it says nothing about any of them.
 */
function settleStopped(controls, own) {
  const all = []; let pressed = 0; const walk = (l) => l.forEach((c) => { if (c.did && c.did.by !== 'hover') pressed += 1; if (c.did?.stopped) all.push(c); walk(c.inside || []); }); walk(controls);
  const by = new Map(); const shows = new Map(); for (const c of all) for (const a of c.did.stopped) { by.set(a, (by.get(a) || 0) + 1); if (!c.did.none) shows.set(a, (shows.get(a) || 0) + 1); } const counts = (a) => own.has(a) || shows.get(a) >= 3 || (by.get(a) >= 3 && by.get(a) >= 0.6 * pressed);
  for (const c of all) { c.did.stopped = c.did.stopped.filter((a) => !counts(a)); if (!c.did.stopped.length) delete c.did.stopped; else if (c.did.none && !c.did.unclear) { c.unused = UNUSED.stopped; c.stopped = c.did.stopped; delete c.did; delete c.after; } }
}

// a language to choose: by its code or by its own name. A script changes the page for it, and nothing can be used after that
const TONGUE = /^((de|en|fr|it|es|pt|nl|pl|sv|da|fi|nb|cs|hu|ro|el|tr|ru|uk|ja|ko|zh|ar|he|rm|ca)([-_][a-z]{2,4})?|deutsch|english|français|italiano|español|português|nederlands|polski|svenska|dansk|suomi|norsk|čeština|magyar|română|türkçe|ελληνικά|русский|українська|rumantsch|català|日本語|한국어|中文|العربية|עברית)$/i;
const isTongue = (c) => !c.href && !c.off && [c.text, c.says].some((n) => TONGUE.test((n || '').trim()));
const DAYS = 25; const DAY = /^(0?[1-9]|[12]\d|3[01])\.?$/;
/** The days of a calendar among these controls: they all do the same. Fewer than 25 numbers are none: a slider's dots, the pages of a list. Pure. */
export const daysOf = (list) => { const d = list.filter((c) => !c.href && DAY.test((c.text || '').trim())); return new Set(d.length >= DAYS ? d : []); };

/**
 * Lists, cards and pins: controls between header and footer that are made alike and are equally wide, eight or more of them. Three of each kind are used at their place, the others after
 * everything else; for those the time does not reach then, the three speak, where all three did the same (didTheSame) and none says something of its own (saysMore). What chooses among others, leads away or steps is none (`made`, actions-in-page.mjs). → [[controls]]. Pure.
 */
export function kindsOf(list) {
  const by = new Map(); const days = daysOf(list); for (const c of list) { const k = !days.has(c) && kindOf(c); if (k) by.set(k, [...(by.get(k) || []), c]); }
  return [...by.values()].filter((l) => l.length >= KIND_FROM);
}
/** How it is made and how wide it is, as one word; null for what is never one of a kind. */
const kindOf = (c) => (!c.made || c.at !== 'page' || c.href || c.to || c.foreign || c.off || barred(c) || isDot(c) || isArrow(c) || [NEXT, MORE, CLOSE, BACK].some((r) => r.test(nameOf(c))) ? null : `${c.kind} ${c.made} ${Math.round(c.w / 4)} ${words(c.text)}`);
const KIND_FROM = 8; const KIND_USED = 3; const KIND_TRIES = 6; const words = (t) => (/[\p{L}\p{N}]/u.test(t || '') ? 'words' : 'none');
/** What a control did, as a sort: two of a kind have to do the same. null = nobody can tell, or it takes away what stands there, as a filter does. A pin or a card may take the place of the one before; a single word that does is a tab. Pure. */
export function sortOfUse(c) {
  const d = c.did; if (!d || d.unclear || d.untold || c.inside?.some((x) => x.unused === UNUSED.time)) return null; if (d.none) return 'nothing'; const end = c.closed === false ? ', stays' : ''; const gone = d.gone.some((g) => g.k !== 'layer');
  if (d.appeared.length) return gone && words(c.text) === 'words' && !/[(,]/.test(c.made || '') ? null : `shows${end}`; if (gone) return null; return d.goes ? 'leads away' : d.media.length ? 'plays' : 'moves';
}
/**
 * Did those of a kind that were used all do the same? Three or more have to say so. One in which the time ran out is not among the three: what stands in it was not seen (a pin of the page's own map, `ofPage`, does not stand in it). What it did itself was, and
 * another sort there is a difference as with any other. Whether a card stays open is known only where closing it was tried (`closed`): the others say nothing about it, one that closes beside one
 * that stays is a difference. Pure.
 */
export function didTheSame(of) {
  const l = of.filter((c) => c.did); const sorts = l.map((c) => sortOfUse({ ...c, closed: undefined, inside: undefined })); const ends = new Set(l.map((c) => c.closed).filter((x) => x !== undefined));
  return l.filter((c) => !c.inside?.some((x) => x.unused === UNUSED.time && !x.ofPage)).length >= KIND_USED && sorts[0] !== null && sorts.every((s) => s === sorts[0]) && ends.size < 2;
}
/**
 * A pin pressed while its own card is open takes the card away: that says nothing of what the pin brings, and it is pressed once more (`twice` in the record). Only where a control used before (`before`) had brought its name, all that
 * went had been brought by such controls (two cards share a word like their sort: it stays when one takes the other's place), and nothing came. One that does something else at the first press is never pressed again. d = what the press did. Pure.
 */
export function itsCardWasOpen(c, d, before) {
  const texts = (l) => l.filter((x) => x.k === 'text' && words(x.t) === 'words').map((x) => x.t); const gone = texts(d.gone); const name = nameOf(c); if (d.appeared.some((x) => x.k !== 'layer') || !gone.includes(name)) return false;
  const had = new Set(before.filter((x) => x !== c && x.did).flatMap((x) => texts(x.did.appeared))); return had.has(name) && gone.every((t) => had.has(t));
}
/**
 * Does one of them, used, say something that is to be read nowhere else on the page, and not in another one of them either? The answer to a question, a person's life: such texts are written one by one,
 * each can be wrong, and none speaks for another. A card that repeats what its entry says already is made from it. texts = what the page shows before, piece by piece. Pure.
 */
export function saysMore(of, texts) {
  const bits = (t) => (t || '').toLowerCase().match(/[\p{L}\p{N}]+/gu) || []; const rows = of.filter((c) => c.did).map((c) => new Set(c.did.appeared.filter((a) => a.k !== 'layer' && bits(a.t).length).map((a) => bits(a.t).join(' ')))); const page = texts.map((t) => new Set(bits(t)));
  return rows.some((l, i) => [...l].some((t) => !rows.some((o, j) => j !== i && o.has(t)) && !page.some((has) => t.split(' ').every((w) => has.has(w)))));
}

/**
 * page: open, still, scrolled to the top, and made with watchScript (actions-in-page.mjs) before its own code.
 * shot(name) → saves a picture of the window. earlier(header, width) → the page that has used the same header already, or null: its menus
 * are not used again. few = how many entries of a third menu level are used (0 = all): on the live page the others are listed.
 * tries = how many controls the live page's record tried: ours tries as many, in at most twice the time. extraMs = for ours: what the time did not
 * suffice for is used in as much time again, a slider's dots first. leavers = [{ way, to }], controls that are known to leave the page by a script: they are used last, as a language is. Without `to` (ours: it is not told where the live one leads) one that was not
 * pressed, for the page was left already, is `owed`: { way, nth } in the record, for a load of its own (useOwed). only = such a one: nothing else is used but the way to it. missing = the same for what another load did not reach (waysTo), as many as the time is enough for; had = that load's controls: those of a kind that it used count here. apart = for ours: what the live page's record has from another load (apartOf); where it can't be pressed after all the others here, it gets a load of its own as well. ours = on a copy of ours: the address of the live page. held = for ours: what the live page's record was taken of with the mouse on it (heldOf).
 * live = for ours: the controls of the live page's record, where it left some to the three of their kind (kindsOf): ours leaves the same ones.
 */
const wayOf = (path, c) => [...path, c].map(nameOf).join(' › ') || `(${c.kind} at ${c.x}, ${c.y})`;
/** Which one of several of this name it is, among those that stand in the list with it. */
const nthOf = (c, list, path = []) => list.filter((x) => wayOf(path, x) === wayOf(path, c)).indexOf(c);
/** Which control of its list it is, whatever the page calls its elements in another load. */
/** The control of this way in a record or in a list of controls, or null. Pure. */
const findWay = (list, way, nth, path = []) => { for (const c of list) { if (wayOf(path, c) === way && nthOf(c, list, path) === nth) return c; const x = findWay(c.inside || [], way, nth, [...path, c]); if (x) return x; } return null; };
/** What a record of the live page has from another load than its first one (joinMissing): [{ way, nth }]. Pure. */
export const apartOf = (r) => { const walk = (list, path) => list.flatMap((c) => [...(c.apart && c.did ? [{ way: wayOf(path, c), nth: nthOf(c, list, path) }] : []), ...walk(c.inside || [], [...path, c])]); return r ? walk(r.controls, []) : []; };
const stepOf = (c, list) => { const like = (x) => x.kind === c.kind && nameOf(x) === nameOf(c); return `${c.kind} ${nameOf(c)} ${list.filter(like).indexOf(c)}`; };
/** The controls of a record that were not used, for the time was up or the page had been left: the way to each, step by step (`missing` for useActions). Pure. */
export const missingOf = (list, path = []) => list.flatMap((c) => { const way = [...path, stepOf(c, list)]; return [UNUSED.time, UNUSED.left].includes(c.unused) ? [way.join('\n')] : missingOf(c.inside || [], way); });
/** What another load has to use for them: these, and for one that came only after something had been used (`late`, the cross of a map's card) what had been pressed before it (`came`), for that alone. Pure. */
export const waysTo = (list) => [...missingOf(list), ...[...new Set(list.filter((c) => c.late && c.came && missingOf([c]).length).map((c) => c.came))].flatMap((name) => { const c = list.find((x) => x.did && !x.late && nameOf(x) === name); return c ? [`${stepOf(c, list)}\n`] : []; })];
const NO_ANSWER = [UNUSED.time, UNUSED.left, UNUSED.header, UNUSED.reach, UNUSED.gone, UNUSED.under]; // of another load: these stay open
export const MORE_LOADS = 6; // of the live page at most, for what the first one did not reach. One that brings nothing is the last one
export async function useActions(page, { width, shot = async () => null, earlier = () => null, few = 0, tries = 0, limitMs = ACTION_LIMIT_MS, extraMs = 0, held = new Set(), ours = null, barredThere = new Set(), leavers = [], only = null, missing = null, had = [], apart = [], live = [], overlay = null, alive = () => {} }) {
  // away: ms for which the mouse was sent off (leave). No action pays for them, up to a quarter of the time: whoever waits for all of this does not wait for ever
  // reopened: ms for opening a menu again that an entry had closed (reopen), up to half of the time
  // studied: ms for watching the page untouched, to learn which parts of it play by themselves (study): nobody pays for them
  // awaited: ms for what a press had started and what had not ended yet, up to half of the time: from there on nothing is waited for any more
  const start = Date.now(); let limit = limitMs; let attempts = 0; let away = 0; let reopened = 0; let awaited = 0; let studied = 0; const spare = () => Math.min(away, limitMs / 4) + Math.min(reopened, limitMs / 2) + Math.min(awaited, limitMs / 2) + studied; const left = () => (quit ? 0 : (attempts < tries ? Math.max(limit, 2 * limitMs) : limit) + spare() - (Date.now() - start)); const mouse = width >= MOUSE_FROM;
  // quit: the page was left all the same, by a script (a button that changes the address and the page): { after: the control that did it, to, lost: a panel was not looked into }.
  // From then on this load presses and points at nothing: what stands there is another page. clicks = what was pressed, in turn: { way, href }
  let quit = null; const clicks = []; const from = page.url(); const pathOf = (a) => new URL(a, from).pathname; const ways = new Map();
  const point = async (...a) => { if (!quit) await page.mouse.move(...a); }; const click = async (at, who) => { if (quit) return; clicks.push(who); touched = [who.way, 'pressed']; wanted.clear(); came = 0; pressed = Date.now(); await page.mouse.click(...at); };
  // every change of the address, also one that is taken back: { ms, to, after: the control before it, how: pressed, pointed at or closing }. A fact, no verdict
  const addresses = []; let touched = [null, null]; let last = from; page.on('framenavigated', (f) => { if (f !== page.mainFrame() || f.url() === last) return; last = f.url(); const u = new URL(last); if (addresses.length < 60) addresses.push({ ms: Date.now() - start, to: (u.pathname + u.search + u.hash).slice(0, 200), after: touched[0], how: touched[1] }); });
  const picture = async (c, name) => { c.did.picture = await shot(name); await noteUnder(page, c.did); };
  const act = (name, ...args) => (quit && name === 'point' ? Promise.resolve(null) : page.evaluate(([n, a]) => window.__sdAct[n](...a), [name, args]));
  // on ours a name bars nothing that it did not bar on the live page: there the same button may have said that it opens something. The lock on the network stays, and no form is sent
  const seen = async (...args) => { const l = await act('controls', ...args); if (ours) for (const c of l) if (c.facts && !c.facts.sends && !barredThere.has(nameOf(c))) delete c.facts; return l; };
  const lock = await lockForms(page, ours); const requestOf = (r) => `${r.method} ${r.to}`; let nav = null; let popup = null; let used = 0; let rest;
  // no page is left: where a link would go is noted, and it is stopped
  const main = page.mainFrame();
  await page.route('**/*', (route) => { const q = route.request(); if (q.isNavigationRequest() && q.frame() === main && q.method() === 'GET') { nav = q.url(); return route.abort('aborted'); } return route.fallback(); });
  page.context().on('page', (p) => { if (p !== page) { popup = p.url(); p.close().catch(() => {}); } });
  page.on('dialog', (d) => d.dismiss().catch(() => {}));
  const open = new Set(); page.on('request', (q) => { if (/^(image|fetch|xhr)$/.test(q.resourceType())) open.add(q); }); for (const end of ['requestfinished', 'requestfailed']) page.on(end, (q) => open.delete(q)); let emptied = 0;
  // one rule for all that takes its time: what a press did is looked at when what it started has ended. What it asked for has come, a script too, for many pages load a list or a window only
  // when it is wanted; what it set moving stands still; what shows itself for a moment is gone before the next control is used. One upper end for all of it, ENDS_MS after the press
  // wanted: what the last press asked for and has not got yet. came: when the last of it was here. endless: what had not come at the upper end, it is not waited for again
  const wanted = new Set(); const endless = new Set(); let came = 0; let pressed = 0; const askedOf = (q) => q.url().split(/[?#]/)[0]; page.on('request', (q) => { if (/^(script|stylesheet|fetch|xhr)$/.test(q.resourceType()) && !q.serviceWorker() && q.frame() === main && !endless.has(askedOf(q))) wanted.add(q); }); for (const end of ['requestfinished', 'requestfailed']) page.on(end, (q) => { if (wanted.delete(q)) came = Date.now(); });
  await page.evaluate(withAnswers(installActions));

  // ---- looking
  const see = async () => {
    const s = await page.evaluate(() => ({ rows: window.__sdAct.rows(), out: window.__sdAct.out(), state: window.__sdAct.state() }));
    if (s.state.left && !quit) quit = { by: clicks.findLast((c) => c.href && pathOf(c.href) === pathOf(s.state.path)) || clicks.at(-1) || { way: 'the page itself' }, to: s.state.path }; return s; // it can come seconds later: the one whose address it is
  };
  let looked = 0; let rests = true; const still = async (max = 1800, marks = true) => { looked = Date.now(); rests = await act('calm', max, 100, 2000, marks); return see(); };
  const until = () => Math.min(pressed + ENDS_MS, Date.now() + limitMs / 2 - awaited); const runsOn = () => wanted.size > 0 || came > looked - 600 || !rests;
  /** What changed since a, once what the press started has ended; d = what the first look saw. */
  const ended = async (a, d) => {
    if (!runsOn() || quit) return d; const from = Date.now(); const end = until(); let now = d;
    do { while (wanted.size && Date.now() < end) await sleep(100); now = diff(a, await still(Math.max(100, end - Date.now()), true)); } while (runsOn() && Date.now() < end && !quit);
    wanted.forEach((q) => endless.add(askedOf(q))); awaited += Date.now() - from; return now;
  };
  const park = () => point(Math.round(width / 2), 896);
  const restless = new Set(); let moving = []; // what moves without anybody touching the page: the rows, and their names
  // parts that play by themselves, a demo that starts again and again: what changes in one of them while something else is used is not credited to that. `said` = for a control that stands in such a
  // part itself, the words that came there without it: others it did bring
  const parts = []; let said = null; const plays = (r) => !!r.s && !(said && !said.has(`${r.k} ${r.t}`.replace(/\d+/g, '#'))); const diff = (a, b) => changes(a, b, restless, plays);
  const study = async () => { const from = Date.now(); for (const { words, ...p } of await act('plays', STUDY_MS, 7000, tried.filter((c) => c.did?.box && !c.closed).map((c) => c.did.box))) { parts.push(p); words.forEach((w) => { if (!moving.some((o) => o.k === w.k && o.t === w.t)) moving.push(w); }); } studied += Date.now() - from; };
  // `pressed`: after a press. What stood still before it was set going by it, and is no part of what never rests: → started, their rows
  const watch = async (ms = 900, pressed = false) => {
    await act('watch', 'begin'); const a = await see(); await sleep(0.4 * ms); await act('watch', 'look'); const mid = await see(); await sleep(0.6 * ms); await act('watch', 'end'); const b = await see();
    const two = [changes(a, mid), changes(a, b)]; const moved = two.flatMap((c) => c.moved.map((r) => r.id)); let ids = [...new Set([...two.flatMap((c) => [...c.appeared, ...c.gone]).map((r) => r.id), ...moved])]; let started = []; // what swings can stand at the end where it stood at the start
    if (pressed) { const before = new Set(await act('swayed', ids)); started = moved.filter((i) => !before.has(i)); ids = ids.filter((i) => !started.includes(i)); }
    ids.forEach((i) => restless.add(i)); for (const m of [mid, b].flatMap((o) => movers(a, o, new Set(ids)))) if (!moving.some((o) => o.k === m.k && o.t === m.t)) moving.push(m); return Object.assign(b, { started });
  };
  const controls = async (among) => (quit ? [] : seen(among ?? null)); const scrollTo = (y) => page.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y);
  const same = (list, c) => list.find((x) => x.id === c.id) || list.find((x) => nameOf(x) === nameOf(c) && near(x, c, 5)) || list.find((x) => nameOf(x) && nameOf(x) === nameOf(c) && x.kind === c.kind);

  // ---- using
  /**
   * On a phone nothing is under a mouse; here something can have come to stand under it (one entry folds up as the next one opens), and an entry it points at can be
   * drawn otherwise. Then it goes out of the window, at its side: a phone's menu fills the window, no place in it is surely free. Where the panel does not
   * stay without it, it goes back, the panel is as it was, and the record says so (mouse: 'on'). While it is on the control it pressed, it stays there.
   */
  const leave = async (c, a, d, p, way) => {
    if (!await act('strays', c.id, p, d.appeared.map((r) => r.id))) return {}; if (held.has(way)) return { mouse: 'on' };
    await point(-10, 450); await sleep(400); /* some panels go a moment after it */ const free = diff(a, await still()); if (stillShows(d, free)) return { d: free, mouse: 'away' };
    await point(...p, { steps: 3 }); await sleep(120); let again = diff(a, await still());
    if (!stillShows(d, again)) { await click(p, { way, href: c.href, id: c.id }); await sleep(60); again = diff(a, await still()); }
    return { d: stillShows(d, again) ? again : d, mouse: 'on' };
  };
  /**
   * Did something change while nothing was used, that coming here does not explain? `x` = the page after the control before this one was closed or had done nothing. What stands near the window now or stood
   * near it then may have come with the scroll, and so may what is fixed to it: they say nothing. It is a hint only, whether a part plays by itself is then watched (study).
   * `clean` = no press so far left anything behind: what plays after one that did may have been set going by it, and is never taken for a part that plays by itself
   */
  let idle = null; let clean = true; let studies = 0; const elsewhere = (x, y) => { const c = diff(x, y); const by = Math.abs(c.scroll) > 2; const far = (r) => !by || [x, y].every((o) => r.y + r.h < o.state.scroll - 500 || r.y > o.state.scroll + 1400); return [...c.appeared, ...c.gone].some((r) => r.k === 'text' && far(r)); };
  /**
   * A demo that plays only while a visitor looks at it is not seen from the top. `came` = the page just after it was scrolled to a control, `a` = when it had come to rest. Words that changed in between may only have
   * come with the scroll; do they change once more within half a second, that part of the page is watched as well, three times a page. Where an earlier press left something, it may be what set it going: never there.
   */
  let views = 0; const inView = async (came, a) => {
    const words = (x, y) => { const c = diff(x, y); return [...c.appeared, ...c.gone].some((r) => r.k === 'text'); }; if (!came || quit || !words(came, a)) return a;
    const from = Date.now(); await sleep(500); const b = await see(); studied += Date.now() - from; if (quit || !words(a, b)) return a; views += 1; await study(); return Object.assign(await still(900), { pin: a.pin });
  };
  /** The address is another page's: does that page come, or is it a panel with an address of its own? */
  const comes = async () => { for (let i = 0; i < 5 && !quit; i += 1) { await sleep(400); await see(); } };
  /** The pop-up of an outside service that comes only now, on the live page (`overlay` = live-session servicePopupShown): closed as before the pictures, else nothing below it is reached any more and nobody compares it. */
  const popups = []; const shut = async (who) => {
    const o = overlay && popups.length < 3 && !quit ? await overlay(page).catch(() => null) : null; if (!o) return false; lock.begin('a pop-up'); await click(o.at, { way: 'a pop-up' }); popups.push({ service: o.service, says: o.says });
    for (let i = 0; i < 8 && !await o.gone(); i += 1) await sleep(250); await still(900); lock.begin(who.way); return true;
  };
  /** Points at it, then presses it. → { by, d: what changed }, or null when it cannot be reached. `path`: the controls that opened the panel it stands in. */
  const press = async (c, path = []) => {
    const first = !path.length; if (quit) return null; const who = { way: wayOf(path, c), href: c.href, id: c.id, barred: barred(c) }; let since = lock.requests.length; lock.begin(who.way); ways.set(c.id, who); const onOther = () => quit && quit.by.id !== c.id;
    said = null; let came = null; if (await act('bring', c.id)) { await act('glance'); if (first && views < STUDIES) came = await see(); await sleep(350); }
    delete c.lies; let p = await act('point', c.id); if (!p && await shut(who)) { since = lock.requests.length; p = await act('point', c.id); } if (!p) { await act('calm', 900); p = await act('point', c.id); if (!p && await act('lies', c.id)) { c.lies = true; return null; } }
    for (let i = 0; !p && i < 3; i += 1) { await sleep(450); p = await act('point', c.id); } // a layer that is just closing, a control that is just coming
    // it shows only while a visitor is at one part of the page: there, where it was found
    if (!p && c.seen !== undefined) { await scrollTo(c.seen); for (let i = 0; !p && i < 3; i += 1) { await sleep(350); p = await act('point', c.id); } }
    if (!p) return null;
    await sleep(40); let a = await still(900); a.pin = await act('pin', c.id); if (first && idle && studies < STUDIES && !quit && elsewhere(idle, a)) { studies += 1; await study(); a = Object.assign(await still(900), { pin: a.pin }); } else a = await inView(came, a); idle = null;
    const its = parts.length ? await act('says', c.id) : null; said = its && new Set(its); await act('mark'); nav = null; popup = null; if (quit) return null; touched = [who.way, 'pointed at']; await point(...p, { steps: 3 });
    if (mouse && (c.at === 'header' || c.kind === 'hover' || !first)) {
      await sleep(first ? 260 : 120); const d = diff(a, await still(1500)); if (d.path && pathOf(d.path) !== pathOf(a.state.path)) await comes(); if (quit) return null;
      if (d.appeared.filter((r) => r.k === 'text' || r.k === 'field').length >= 2 || (c.kind === 'hover' && d.appeared.length)) { who.hover = true; return { by: 'hover', d }; }
    }
    if (who.barred) { c.lies = true; c.barred = true; return null; }
    p = await act('point', c.id) || p; await click(p, who); await sleep(60); const link = await page.evaluate(() => window.__sdActions?.stopped?.()); if (link && !link.its && !nav) nav = link.to; let d = diff(a, await still(1800, false)); let by = 'press';
    for (let i = 0; i < 3 && nothing(d) && !nav && !popup; i += 1) { // some answer only after a second
      await sleep(500); d = diff(a, await see()); if (!nothing(d)) { by = 'press, late'; d = diff(a, await still()); }
    }
    // going: it still moved at the first look, or does at the upper end. What swings stands still for a moment where it turns, which can be just where it stood before
    let going = !rests; if (!nav && !popup) { const none = nothing(d); d = await ended(a, d); going ||= !rests; if (none && !nothing(d)) by = 'press, late'; }
    // a film that starts by itself starts when enough of it has come
    const film = async () => (await act('state')).media.some((m) => m.waits && !a.state.media.some((o) => o.id === m.id && o.waits));
    for (let i = 0; i < 6 && await film(); i += 1) { await sleep(500); if (!await film()) d = diff(a, await still()); }
    // an arrow that took a picture away and brought none: is that all, or is the next one on its way? `settled` = it had its time, and nothing is asked for any more
    let settled = false; if (d.gone.length && !d.appeared.length && !nav && !popup && isArrow(c)) {
      emptied += 1; const from = Date.now(); const least = emptied > 3 ? 300 : 1500; // three such arrows had it in full: the others are asked whether something is still to come
      while (Date.now() - from < EMPTY_MS && !d.appeared.length && !settled) { await sleep(250); const late = open.size > 0; d = diff(a, await see()); settled = !late && Date.now() - from >= least; }
      if (d.appeared.length) { d = diff(a, await still()); settled = false; }
    }
    // only places changed: watched once more here, for what moves only while it is in view was at rest when the page was watched from its top. What the press set going ends first,
    // or it does not: then that is what the press does (`runs`), and where it stands now says nothing
    let runs = false; if ((d.moved.length || going) && !d.appeared.length && !d.gone.length && !nav && !popup) { await act('calm', 3000); const b = await watch(900, true); d = diff(a, b); runs = b.started.length > 0; if (runs) d.moved = d.moved.filter((m) => !b.started.includes(m.id)); }
    if (d.path && pathOf(d.path) !== pathOf(a.state.path)) await comes();
    if (quit) return onOther() ? null : { by, d: { appeared: [], gone: [], moved: [], scroll: 0, stands: a.state.scroll, media: [], path: quit.to } }; // what stands there now is not what it shows, it is where it leads
    const asks = !!link && !link.its && nothing(d) && !popup; // a link that opens something here can ask as well whether its click was stopped: pressed once more at the very end, unstopped
    // it changed something after all, but only what also moves without it: that cannot be told from nothing, and is said (`unclear`)
    // (of a part that plays by itself: only what stands in the window, for a visitor sees no more)
    // `apart`: such a part plays in the window. What it shows says nothing, neither when it changed nor when both looks met the same words of its round
    let unclear = []; let apart = false; if (nothing(d) && !runs && !nav && !popup && (restless.size || parts.length)) {
      const b = await see(); const near = [a, b].flatMap((o) => Object.values(o.rows).filter((r) => r.s && r.y < b.state.scroll + 900 && r.y + r.h > b.state.scroll)); apart = near.length > 0;
      unclear = movers(a, b, new Set([...restless, ...near.map((r) => r.id)])); if (apart && !unclear.length) unclear = near.filter((r) => r.t).slice(0, 3).map(({ k, t }) => ({ k, t }));
    }
    if (!nav && !popup && !jumps(d)) d = newButton(c, a, d, [p[0], p[1] + a.state.scroll]);
    let left = {}; if (!mouse && d.appeared.length && !nav && !popup && !jumps(d) && !isArrow(c) && !isDot(c)) { const from = Date.now(); left = await leave(c, a, d, p, [...path, c].map(nameOf).join(' › ')); away += Date.now() - from; }
    const stopped = [...new Set(waitedFor(lock.requests.slice(since)).map(requestOf))].slice(0, 6); return { by, d, unclear, apart, settled, runs, asks, ...(stopped.length ? { stopped } : {}), ...left };
  };
  // closed: what the action had shown is gone again, and what it had hidden is back
  const isRest = (s, d) => {
    const there = (r) => s.rows[r.id] && s.rows[r.id].t === r.t; const anew = (g) => Object.values(s.rows).some((r) => r.k === g.k && r.t === g.t && Math.abs(r.x - g.x) <= 3 && Math.abs(r.w - g.w) <= 3); // made again, and looks the same
    return d.appeared.filter(there).length <= d.appeared.length * 0.2 && d.gone.filter((g) => !there(g) && !anew(g)).length <= d.gone.length * 0.2;
  };
  /**
   * Back to how the page was: Escape and the mouse away, else pressed again, else its own Close or Cancel. A link to another page is never pressed for that: a menu's word that opens when it is
   * pointed at leads away when it is pressed. There a press in an empty place is the last try. → did it close? 'press' = only by pressing it again; 'link' = no, and it is such a link.
   * atOnce: it stood until then and was gone within half a second of what closed it: closed by that, and not gone by itself in the meantime
   */
  let atOnce = false; let stood = true; const shuts = async (d, ms = 0) => { const from = Date.now(); let gone = false; const look = async () => { while (!gone && !quit && Date.now() - from < 500) { gone = isRest(await see(), d); if (!gone) await sleep(80); } }; let [s] = await Promise.all([still(1500), look()]); let shut = isRest(s, d);
    // nothing moves while a menu waits before it goes: what the mouse opened, or what is not pressed again, is looked at until that time (`ms`) is over
    while (!shut && !quit && Date.now() - from < ms) { await sleep(100); s = await still(300); shut = isRest(s, d); } atOnce = shut && (gone || ms > 0) && stood; stood = !shut; return [s, shut]; };
  const back = async (id, d) => {
    if (quit) return false; const who = ways.get(id) || { way: '' }; const link = !!who.href || !!who.barred; touched = [who.way, 'closing']; atOnce = false; stood = !isRest(await see(), d); let s; let shut;
    await page.keyboard.press('Escape').catch(() => {}); await park(); [s, shut] = await shuts(d, link || who.hover ? SHUT_MS : 0); if (shut) return true;
    const p = link || d.stays ? null : await act('point', id); if (p) { await click(p, who); await park(); [s, shut] = await shuts(d); if (shut) return 'press'; }
    for (const c of (await controls(d.appeared.map((x) => x.id))).filter((x) => CLOSE.test(nameOf(x)) && !x.foreign && !x.href && !barred(x) && !FORMS.includes(x.kind))) { const q = await act('point', c.id); if (!q) continue; await click(q, { way: `${who.way} › ${nameOf(c)}` }); await park(); [s, shut] = await shuts(d); if (shut) return true; }
    if (link) { const q = quit ? null : await act('empty', boxOf(d.appeared.filter((r) => r.k !== 'layer'))); if (q) { await click(q, { way: 'an empty place' }); await park(); [s, shut] = await shuts(d, 300); if (shut) return true; } }
    rest = s; return link && 'link';
  };
  /** It did not close: is it a message that goes by itself? Else it was a matter of the machine's speed whether it still stood, and moved what is below it, while the next control was used. Not asked any more once two have stayed. */
  let kept = 0; const goes = async (d) => {
    if (kept >= 2 || quit) return false; const from = Date.now(); const end = until(); let gone = false;
    while (!gone && Date.now() < end) { await sleep(250); gone = isRest(await see(), d); } if (gone) rest = await still(900); else kept += 1; awaited += Date.now() - from; return gone;
  };
  /** Something lies over the page: Escape, else its own close button. */
  const uncover = async () => {
    if (quit) return; await page.keyboard.press('Escape').catch(() => {}); await still(900);
    for (const c of await controls()) {
      if (!CLOSE.test(nameOf(c)) || c.foreign || c.href || barred(c)) continue; const p = await act('point', c.id);
      if (p) { await click(p, { way: nameOf(c) }); await park(); rest = await still(1500); return; }
    }
    rest = await see();
  };
  /** One level up in a menu whose levels replace each other: its own back entry, which often bears the name of the level above. */
  const levelUp = async (path) => {
    const names = path.map((p) => nameOf(p).toLowerCase()); const say = (c) => nameOf(c).toLowerCase(); const above = names[names.length - 1];
    const ways = (await controls()).filter((c) => !c.foreign && !barred(c) && !FORMS.includes(c.kind) && c.id !== path[0].id && (BACK.test(say(c)) || names.includes(say(c)))).sort((p, q) => (say(q) === above) - (say(p) === above) || p.y - q.y);
    for (const c of ways.slice(0, 4)) { const p = await act('point', c.id); if (!p) continue; const a = await see(); await click(p, { way: wayOf(path, c), href: c.href }); if (!nothing(diff(a, await still(1500)))) return true; }
    return false;
  };
  // a link to another part of the page: what comes into view there was not opened by it. A list that turns its page and scrolls up changes many things
  const jumps = (d) => Math.abs(d.scroll) > 200; const seenThere = (d) => (jumps(d) && Math.min(d.appeared.length, d.gone.length) < 3 ? { ...d, appeared: [], gone: [], moved: [] } : d);
  const result = ({ by, d: all, unclear = [], apart = false, settled = false, runs = false, stopped = null, mouse: at = null, twice = false }) => { const d = seenThere(all); return {
    by, appeared: d.appeared.map(({ id, s, ...x }) => x), box: boxOf(d.appeared), gone: d.gone.map((g) => ({ k: g.k, t: g.t, ...(parts.length ? { x: g.x, y: g.y } : {}), ...(g.drawn ? { drawn: g.drawn } : {}), ...(g.href ? { href: g.href } : {}) })),
    dx: most(d.moved.map((m) => m.dx).filter(Boolean)), dy: most(d.moved.map((m) => m.dy).filter(Boolean)), scroll: d.scroll, stands: d.stands, media: d.media, goes: nav || popup || d.path || null, none: nothing(all) && !runs && !nav && !popup, ...(runs ? { runs } : {}), ...(unclear.length ? { unclear: unclear.slice(0, 12), ...(apart ? { apart } : {}) } : {}), ...(settled ? { settled } : {}), ...(stopped ? { stopped } : {}), ...(at ? { mouse: at } : {}), ...(twice ? { twice } : {}),
  }; };
  // links that look like menus and are none, links to a chapter of the page: after two in the same list the others are not pressed
  const links = new Map(); const learn = (c) => { if (c.kind === 'plain' && c.did.goes && !c.did.appeared.length) leads.add(c.among); if (c.href || c.to) links.set(c.among, (c.to ? !c.did.gone.length && !c.did.media.length : c.did.goes === c.href) && !c.did.appeared.length ? (links.get(c.among) || 0) + 1 : -99); };
  // a long list whose entries nobody can reach: after three of them the others are not tried
  const missed = new Map(); const reached = (c, yes) => missed.set(c.among, yes ? -99 : (missed.get(c.among) || 0) + 1);
  const skip = (c) => (c.foreign ? UNUSED.foreign : c.off ? UNUSED.off : FORMS.includes(c.kind) && !c.free ? (c.loose && !c.inForm ? UNUSED.choice : UNUSED.form) : barred(c) && !(mouse && (c.at === 'header' || c.kind === 'hover')) ? UNUSED.changes : quit ? UNUSED.left : left() < 4000 ? UNUSED.time : (c.href || c.to) && (links.get(c.among) || 0) >= 2 ? UNUSED.link : (missed.get(c.among) || 0) >= 3 ? UNUSED.reach : null);

  // a text that only has the hand of the entry it stands in: where one of a list was used and only led away, its neighbours come after everything else, each used
  // as ever. When the time runs out it is then never a button that was not used. Not in a narrow window: there one level of a menu takes the place of the other
  const leads = new Set(); const aside = []; const LATER = 'later'; const wayTo = async (path) => { await back(path[0].id, path[0].d); for (const p of path) { const q = same(await controls(), p) || p; if (!await press({ ...q, seen: p.seen }).catch(() => null)) return false; } return true; };
  /**
   * A menu that closes when one of its entries is chosen is shut before the next entry is used. It is opened again as it was opened before: what each step shows is
   * in the record already, so none of them is looked at once more, and the next one is pressed as soon as it stands in its place. Whether all is at rest is asked
   * before the entry itself is pressed, as ever. → does the entry show? Where not, the slower ways are left.
   */
  const reopen = async (path, c) => {
    const stands = async (id) => { let was = null; for (let n = 0; n < 45; n += 1) { const at = await act('point', id); if (at && was && Math.abs(at[0] - was[0]) + Math.abs(at[1] - was[1]) < 0.5) return at; was = at; await sleep(30); } return null; };
    for (const [i, p] of path.entries()) {
      const next = path[i + 1] || c; if (await act('point', next.id)) continue; // a level that stayed open: pressed once more it would close
      const at = await stands(p.id); if (!at) return false;
      await point(...at, { steps: 3 }); if (p.did?.by === 'hover') await sleep(260); else await click(at, { way: wayOf(path.slice(0, i), p), href: p.href });
      if (p.did?.mouse === 'away') await point(-10, 450);
      if (!await stands(next.id)) return false;
    }
    return true;
  };
  // a language is chosen after everything else, and the first one that leaves the page tells for the others. Of a calendar two days are used that can be chosen, and none in what a day has opened: there it is the same calendar
  const leaves = []; const leaver = (c, path = []) => (c.href || c.off ? null : leavers.find((x) => x.way === wayOf(path, c)) || null); const passes = (c, list, path = []) => { if (missing) { c.step = stepOf(c, list); const at = [...path, c].map((x) => x.step).join('\n'); return !missing.some((m) => m === at || m.startsWith(`${at}\n`) || at.startsWith(`${m}\n`)); } const way = wayOf(path, c); return only && !only.way.startsWith(`${way} › `) && !(way === only.way && nthOf(c, list, path) === only.nth); }; const DAYS_USED = 2; const dayOver = (c, days, taken) => days.has(c) && !c.off && (taken.n += 1) > DAYS_USED;
  // the kinds of the page (kindsOf), and those of them the live page left inside something that was opened, by the way there
  const kinds = []; const leftInside = new Set(); const walkLeft = (l, path) => l.forEach((c) => { if (path.length && c.unused === UNUSED.kind) leftInside.add(wayOf(path, c)); walkLeft(c.inside || [], [...path, c]); }); walkLeft(live, []);
  /** Is nothing left of what the first control of this path had opened? */
  const isShut = async ([{ d }]) => { const s = await see(); return !d.appeared.some((r) => s.rows[r.id] && s.rows[r.id].t === r.t); };
  /** What lies over a control that could not be pressed: without it a run looks for the cause at the control. */
  const behind = async (c) => { const o = c.lies ? null : await act('over', c.id).catch(() => null); if (o) c.over = o; };
  /** The controls an open panel holds, each used from the open panel; three levels deep. */
  const explore = async (path, news, depth) => {
    if (quit) quit.lost = true; const found = (await controls(news)).filter((c) => !path.some((p) => p.id === c.id && !p.d?.stays)); const out = [];
    const closes = new Set(found.filter((c) => CLOSE.test(nameOf(c)) || BACK.test(nameOf(c)) || (path.length > 1 && path.some((p) => nameOf(p) === nameOf(c)))));
    const inForm = path.some((p) => p.action); let free = 0; const days = daysOf(found); const taken = { n: path.some((p) => p.day) ? DAYS_USED : 0 }; // the list of a form's own field often stands outside the form: then its button tells
    const useIn = async (c) => {
      delete c.unused; attempts += 1; alive();
      const shut = c.free && !await act('shows', c.id); // the choice before it has closed the list: it is opened again at once
      if (!shut && !await act('shows', c.id) && await isShut(path)) { const from = Date.now(); await reopen(path, c).catch(() => false); reopened += Date.now() - from; }
      let r = shut ? null : await press(c, path).catch(() => null);
      for (let i = 0; !r && !shut && !c.lies && i < 2 && await levelUp(path); i += 1) r = await press(c, path).catch(() => null);
      if (!r && !c.lies) { // behind another panel: the way there once more
        const q = await wayTo(path) && same(await controls(), c); r = q ? await press(q, path).catch(() => null) : null;
      }
      if (!r && quit) { c.unused = UNUSED.left; return; } if (!c.lies) reached(c, !!r); if (!r) { c.unused = c.barred ? UNUSED.changes : UNUSED.reach; if (!c.barred) await behind(c); return; }
      used += 1; c.did = result(r); note(c, path, r, () => useIn(c)); if (r.asks) unsure.push({ c, path, use: () => useIn(c) }); learn(c); if (c.to) c.did.top = await act('topOf', c.to); c.after = await act('after', c.id);
      if (!r.d.appeared.length || jumps(r.d)) return;
      c.n = out.indexOf(c) + 1; await picture(c, `${path.map((p) => p.n).join('-')}-${c.n}`);
      if (depth < 3 && !closes.has(c) && r.d.appeared.length > 1) c.inside = await explore([...path, { ...c, d: r.d }], r.d.appeared.map((x) => x.id), depth + 1);
    };
    for (const c of [...found.filter((x) => !closes.has(x)), ...closes].slice(0, 40)) {
      if (c.loose) { c.inForm = inForm; if (!inForm && !c.off) { free += 1; c.free = true; } }
      // one of a kind the page has as well: a map draws its pins anew when it moves, and a list shows more entries. It is one of them where it stands in the same box as they do, and no part of what was opened then
      const own = !isTongue(c) && !leaver(c, path) && (!tries || live.length) ? kinds.find((l) => kindOf(l[0]) === kindOf(c) && l.some((x) => !x.before && x.among === c.among)) : null; if (own) c.ofPage = true;
      out.push(c); if (passes(c, found, path)) { c.unused = UNUSED.left; continue; } c.unused = skip(c) || ((free > CHOICES && c.free) || dayOver(c, days, taken) ? UNUSED.like : null); c.day = days.has(c);
      const of = !c.unused || c.unused === UNUSED.time ? own : null; if (of && leftInside.has(wayOf(path, c))) { c.unused = UNUSED.kind; continue; }
      if (of) { if (c.unused) { of.push(c); continue; } const enough = !tries && of.filter((x) => x.did && !x.did.none).length >= KIND_USED; of.push(c); if (enough && missing && speak(of)) { c.unused = UNUSED.kind; continue; } if (enough) { c.unused = LATER; aside.push({ c, path, use: () => useIn(c) }); continue; } }
      if (!c.unused && few && depth >= 3 && !closes.has(c) && out.filter((o) => o.unused === LATER || (o.did && !o.did.none)).length >= few) c.unused = UNUSED.like;
      if (!c.unused && (isTongue(c) || leaver(c, path))) { c.unused = LATER; leaves.push({ c, path, known: leaver(c, path), use: () => useIn(c) }); continue; }
      if (!c.unused && mouse && c.kind === 'plain' && leads.has(c.among)) { c.unused = LATER; aside.push({ c, path, use: () => useIn(c) }); continue; }
      if (!c.unused) await useIn(c);
    }
    return out;
  };
  // each use, with what it showed and how many parts were known to play by then: one that was credited with what such a part did is used once more (parted)
  const uses = []; const note = (c, path, r, use) => { uses.push({ c, path, use, known: parts.length, ids: [...r.d.appeared, ...r.d.gone].map((x) => x.id) }); };
  const unsure = []; const tried = []; const nowhere = []; let lastUse = null; let stays = null; // the last panel that did not close: { ids of what it shows, by: the control that opened it }
  const useOne = async (c, atEnd = false) => {
    tried.push(c); c.unused = c.foreign || c.off || !(c.at === 'header' && twin) ? skip(c) : UNUSED.header; if (c.unused) return;
    if (!atEnd && (isTongue(c) || leaver(c))) { c.unused = LATER; leaves.push({ c, path: [], known: leaver(c), use: async () => { tried.splice(tried.indexOf(c), 1); await useOne(c, true); } }); return; } delete c.unused; attempts += 1; alive(); let r = null;
    try { r = await press(c); if (!r && !c.lies && await act('here', c.id)) { await uncover(); r = await press(c); } } catch (e) { c.unused = e.message.split('\n')[0].slice(0, 160); }
    if (!r && quit) { c.unused = UNUSED.left; return; }
    if (!r && c.barred) { c.unused = UNUSED.changes; return; }
    if (!r && !await act('here', c.id)) { const again = same(await controls(), c); if (again) { c.id = again.id; r = await press(c).catch(() => null); } if (r) delete c.unused; else c.unused ??= UNUSED.gone; } // the page has rebuilt it
    if (!r) { if (!c.unused && stays && await act('under', c.id, stays.ids)) { c.unused = UNUSED.under; c.under = stays.by; } c.unused ??= UNUSED.reach; if (c.unused === UNUSED.reach) await behind(c); return; }
    if (kindOf(c) && !quit && itsCardWasOpen(c, r.d, tried)) { const more = await press(c).catch(() => null); if (quit) { c.unused = UNUSED.left; return; } if (more?.d.appeared.length) r = { ...more, twice: true }; }
    const { d } = r; used += 1; lastUse = c; c.did = result(r); if (!ours && !quit && (d.appeared.length || d.gone.length)) (await act('nowhere').catch(() => [])).forEach((x) => { if (nowhere.length < 60 && !nowhere.some((o) => sameLink(o, x, 20))) nowhere.push(x); }); const again = async () => { tried.splice(tried.indexOf(c), 1); await useOne(c); }; note(c, [], r, again); if (r.asks) unsure.push({ c, path: [], use: again }); learn(c); if (c.to) c.did.top = await act('topOf', c.to); c.after = await act('after', c.id); if (!c.did.none && !quit) await picture(c, String(c.n));
    const swaps = d.gone.filter((g) => g.k !== 'layer').length * 2 > d.appeared.length; const jumped = jumps(d); const asks = c.at === 'header' && d.appeared.some((x) => x.k === 'field'); // a search that opens in the header's own place, however much it takes away, is a panel and no swap
    const within = !!missing?.some((m) => m.startsWith(`${c.step}\n`) && m !== `${c.step}\n`) || !!only?.way.startsWith(`${wayOf([], c)} › `); // something in it is what this load is for
    const opens = d.appeared.length > 0 && (!swaps || asks || within) && !jumped;
    if (opens) c.inside = await explore([{ ...c, d }], d.appeared.map((x) => x.id), 1);
    if (opens || (!jumped && (d.appeared.length || d.gone.length) && c.after?.open)) { const shut = await back(c.id, d); if (quit) return; c.closed = shut === true || shut === 'press'; if (typeof shut === 'string') c.shut = shut; if (c.closed && atOnce) c.atOnce = true; if (!c.closed && shut !== 'link' && await goes(d)) c.went = true; else if (!c.closed) stays = { ids: d.appeared.map((x) => x.id), by: nameOf(c).slice(0, 40) }; }
    else { await park(); if (d.appeared.length || d.gone.length || Math.abs(d.scroll) > 2 || d.media.length) rest = await still(900); }
    if (d.path && d.step && !quit) { touched = [nameOf(c), 'our step back']; await page.goBack({ timeout: 1500 }).catch(() => {}); rest = await still(900); }
  };

  // ---- the list. Many pages show a control only when a visitor comes near it: it is made while going down the page
  const known = new Set(); // what was found already
  const list = async () => {
    const got = new Map(); const height = await page.evaluate(() => document.documentElement.scrollHeight);
    for (let y = 0; y < Math.min(height, 40000); y += 600) { await scrollTo(y); await Promise.all([act('drawn'), sleep(y ? 130 : 30)]); for (const c of await seen(null, true)) if (!got.has(c.id)) got.set(c.id, { ...c, seen: y }); }
    (await act('doubles', [...got.values()].map(({ id, kind }) => ({ id, kind })))).forEach((id) => { known.add(id); got.delete(id); });
    await scrollTo(0); await sleep(120); await see(); if (quit) { quit.lost = true; return []; } return [...got.values()].sort((p, q) => (q.at === 'header') - (p.at === 'header') || p.y - q.y || p.x - q.x);
  };
  await park(); await act('calm', 2500, 300); // a header that is just coming back to its full height is not the same yet
  const header = createHash('sha256').update(await act('header')).digest('hex').slice(0, 16); const twin = await earlier(header, width); if (!twin) limit *= 2;
  // with nothing to use there is nothing to tell apart from what moves by itself. The way back to the top starts moves of its own, a header that
  // slides back: they end first, or their rows count as restless on every action
  const all = await list(); rest = all.some((c) => !c.foreign && !c.off && !FORMS.includes(c.kind) && !(twin && c.at === 'header')) ? (await act('calm', 900, 300, 0), await watch()) : await see(); if (moving.length) { studies += 1; await study(); rest = await see(); } all.forEach((c, i) => { known.add(c.id); c.n = i + 1; });
  const shown = Object.values(rest.rows); const height = rest.state.height;
  const base = { links: shown.filter((x) => x.href).map((x) => ({ t: x.t, href: x.href, x: x.x, y: x.y, w: x.w })), words: [...new Set(shown.filter((x) => x.k === 'text').map((x) => x.t.slice(0, 200)))] };
  // the header first; what closes or lengthens the page last; a slider's way forward before its way back
  const late = (c) => (CLOSE.test(nameOf(c)) ? 2 : MORE.test(c.text) ? 1 : 0); const forward = (c) => Number(NEXT.test(c.says) && !c.off);
  const days = daysOf(all); const taken = { n: 0 };
  // of a kind three are used at their place, the others come after everything else. What the live page left to such three is not used here either
  const rest3 = new Set(); const theirs = () => { const { got } = pairs(live, all); return new Set([...got].filter(([i]) => live[i].unused === UNUSED.kind).map(([, j]) => all[j])); }; let leave3 = live.length ? theirs() : new Set();
  const speak = (of) => didTheSame(of) && !saysMore(of, [...base.words, ...all.map((c) => c.full).filter(Boolean)]);
  // another load for what is missing: of each kind those count that the first one used, also in what it opened. It needs only as many more as make three
  const used1 = (l) => l.flatMap((c) => [...(c.did && c.made ? [{ ...c, id: null, among: null, before: true }] : []), ...used1(c.inside || [])]); const asked = (c) => missing.includes(stepOf(c, all)) && rest3.add(c); const sortMissing = (l) => { const more = l.filter((c) => { const of = kindOf(c) && kinds.find((x) => kindOf(x[0]) === kindOf(c)); if (!of) return true; of.push(c); asked(c); return false; }); for (const of of kindsOf(more)) { of.forEach(asked); const k = kindOf(of[0]); of.push(...used1(had).filter((c) => kindOf(c) === k)); kinds.push(of); } };
  const sortOut = (l) => { if (only) return; if (missing) { sortMissing(l); return; } const more = l.filter((c) => { const of = kindOf(c) && kinds.find((x) => kindOf(x[0]) === kindOf(c)); if (!of) return true; of.push(c); rest3.add(c); return false; }); for (const of of kindsOf(more)) { kinds.push(of); of.slice(2, -1).forEach((c) => rest3.add(c)); } }; sortOut(all); const aside3 = (c) => { if (!leave3.has(c)) return rest3.has(c); rest3.delete(c); tried.push(c); c.unused = UNUSED.kind; return true; };
  for (const c of [...all].sort((p, q) => late(p) - late(q) || (p.at !== 'header') - (q.at !== 'header') || forward(q) - forward(p) || p.n - q.n)) { if (passes(c, all)) { tried.push(c); c.unused = UNUSED.left; continue; } if (dayOver(c, days, taken)) { tried.push(c); c.unused = UNUSED.like; continue; } if (aside3(c)) continue; await useOne(c); if (c.did && !c.did.none && !c.closed && !(c.did.goes && !c.did.appeared.length)) clean = false; idle = c.did && clean && !quit ? rest : null; }
  // what came into view only after something was used, or late
  if (left() > 8000 && (tried.some((c) => c.did && c.at !== 'header') || await page.evaluate(() => document.documentElement.scrollHeight) !== height)) {
    const brought = lastUse && !lastUse.did?.none && lastUse.did?.appeared.length && lastUse.closed !== true ? lastUse : null; const found = await list(); const newDays = daysOf(found); const more = [];
    for (const c of found) if (!known.has(c.id) && !all.some((o) => o.kind === c.kind && nameOf(o) === nameOf(c) && Math.abs(o.x - c.x) < 30)) { all.push(c); c.n = all.length; c.late = true; if (brought) c.came = nameOf(brought); more.push(c); } sortOut(more); if (live.length) leave3 = theirs();
    for (const c of more) { if (passes(c, all)) { tried.push(c); c.unused = UNUSED.left; } else if (dayOver(c, newDays, taken)) { tried.push(c); c.unused = UNUSED.like; } else if (!aside3(c)) await useOne(c); }
  }
  // one of the three could not be reached: the next of its kind that can be, instead of it. A map draws its pins anew, so they are looked up again. Then the others, as long as there is time
  const nextOf = async (of) => { const l = of.filter((x) => rest3.has(x)); if (!l.length) return null; let i = await act('firstOpen', l.map((x) => x.id)); if (i === null) { const now = await controls(); l.forEach((c) => { const again = same(now, c); if (again) c.id = again.id; }); i = await act('firstOpen', l.map((x) => x.id)); } return l.find((x) => x.id === i) || l[0]; };
  for (const of of kinds) for (let i = 0; i < KIND_TRIES && of.filter((c) => c.did).length < KIND_USED; i += 1) { if (quit || left() < 4000) break; const c = await nextOf(of); if (!c) break; rest3.delete(c); await useOne(c); }
  for (const c of all) if (rest3.has(c)) { const of = missing && kinds.find((l) => l.includes(c)); if (of && speak(of)) { tried.push(c); c.unused = UNUSED.kind; } else await useOne(c); }
  // what the time did not suffice for, once more and alone: that nothing was seen of it is neither a fault nor a pass
  const rushed = (c) => c.unused === UNUSED.time || unusedOf(c.inside || [], UNUSED.time) > 0; const due = extraMs ? tried.filter(rushed).sort((p, q) => isDot(q) - isDot(p) || p.n - q.n) : []; if (due.length) limit = Math.max(limit, Date.now() - start + extraMs - spare());
  for (const c of due) { if (quit) break; tried.splice(tried.indexOf(c), 1); for (const k of ['unused', 'did', 'after', 'closed', 'inside']) delete c[k]; await useOne(c); }
  // the first or last dot of a slider did nothing: it was the current one, or it is dead. Pressed again after another one, it tells
  const rows = []; for (const c of tried.filter((x) => isDot(x) && x.did && x.kind !== 'page')) { const r = rows.find((x) => Math.abs(x[0].y - c.y) < 60 && x[0].at === c.at); if (r) r.push(c); else rows.push([c]); }
  for (const r of rows) for (const c of new Set([r[0], r.at(-1)])) {
    const other = c.did.none && r.find((x) => !x.did.none); if (!other || left() < 4000) continue; const again = await press(other).catch(() => null) && await press(c).catch(() => null); if (!again) continue;
    const did = result(again); if (did.none) c.did.sure = true; else { c.did = did; await picture(c, String(c.n)); } rest = await still(900);
  }
  // the same for a group of buttons that take each other's place (stories behind logos, tabs): the one that did nothing may be the one that stood there. `second` = it was
  // pressed after another one of its group. Two of a group at most
  const swapsIt = (c) => c.did && !c.did.none && c.did.appeared.length > 0 && c.did.gone.length > 0 && !c.inside && c.closed === undefined;
  for (const among of new Set(tried.map((c) => c.among))) {
    if (quit) break;
    const group = tried.filter((c) => c.among === among && !isDot(c) && !isArrow(c) && c.kind !== 'page' && !c.href && !c.to); const other = group.find(swapsIt); if (!other) continue;
    for (const c of group.filter((x) => x.did?.none).slice(0, 2)) {
      const again = left() < 4000 ? null : await press(other).catch(() => null) && await press(c).catch(() => null); if (!again) { c.did.untold = true; continue; } // whether it does nothing, or stood there already, nobody saw
      const did = result(again); if (did.none) c.did.sure = true; else { c.did = { ...did, second: true }; await picture(c, String(c.n)); } rest = await still(900);
    }
  }
  // what was put aside, panel by panel: the way there once, then one after the other. Only what still stands in the record: a control that was used once more has a new list
  const stands = (c, l = tried) => l.some((x) => x === c || stands(c, x.inside || [])); if (extraMs && !due.length && aside.length + leaves.length) limit += extraMs;
  let at = null; for (let i = 0; i < aside.length; i += 1) { // using one may put more of them aside
    const { c, path, use } = aside[i]; if (!stands(c)) continue; c.unused = skip(c); if (c.unused) continue;
    if (at !== path) { if (at) await back(at[0].id, at[0].d); await wayTo(path); at = path; } await use();
  }
  if (at) await back(at[0].id, at[0].d);
  // what was credited to a control and lay in a part that plays by itself, found out only later; and what changed only there: used once more, now that these parts are known. What shows nothing else then is not judged (`unclear`)
  for (const { c, path, use, known, ids } of [...uses]) {
    if (!stands(c) || quit || !c.did || !(c.did.apart || (known < parts.length && (await act('staged', ids)).length))) continue; if (left() < 4000) { c.did.untold = true; continue; }
    links.set(c.among, -99); const was = { did: c.did, after: c.after, closed: c.closed, inside: c.inside }; if (path.length && !await wayTo(path)) { c.did.untold = true; continue; }
    for (const k of ['did', 'after', 'closed', 'inside']) delete c[k]; await use(); if (path.length) await back(path[0].id, path[0].d); if (quit || !c.did) { delete c.unused; Object.assign(c, was); c.did.untold = true; }
  }
  // the links whose click was stopped and which did nothing then, once more and unstopped, after everything else: one that opens something here does it now, another one leads away, and nothing is lost by that
  for (const { c, path, use } of [...unsure]) {
    if (!stands(c)) continue; if (left() < 4000) { c.unsure = true; continue; } links.set(c.among, -99); const was = { did: c.did, after: c.after }; if (path.length && !await wayTo(path)) continue;
    const unstopped = (v) => page.evaluate((x) => { if (window.__sdActions) window.__sdActions.free = x; }, v); await unstopped(true); delete c.did; await use(); await unstopped(false).catch(() => {});
    if (quit || !c.did) { delete c.unused; Object.assign(c, was); } if (quit) c.unsure = true; // whether it opens something here nobody saw
  }
  for (const { c, path, use, known } of leaves.sort((p, q) => !!p.known - !!q.known)) {
    if (!stands(c)) continue; if (quit && known && !known.to) { c.unused = UNUSED.left; continue; } if (quit && known) { delete c.unused; c.did = { by: 'press', appeared: [], gone: [], dx: 0, dy: 0, scroll: 0, media: [], goes: known.to, none: false, before: true }; continue; } // where it leads was seen in another load
    c.unused = quit ? UNUSED.like : skip(c); if (c.unused) continue; if (path.length) await wayTo(path); await use();
  }
  settleStopped(tried, new Set(lock.requests.filter((r) => r.after === null).map(requestOf)));
  // for those of a kind that the time did not reach, the others speak: three or more, and all of them did the same
  for (const of of kinds) { if (speak(of)) of.filter((c) => c.unused === UNUSED.time).forEach((c) => { c.unused = UNUSED.kind; }); of.forEach((c) => { c.ofKind = true; }); }
  const owed = []; if (quit && leavers.some((x) => !x.to)) { // what was not pressed: here, or in a panel that was not opened any more
    const met = new Set(); const walk = (list, path) => list.forEach((c) => { if (leaver(c, path)) { const way = wayOf(path, c); met.add(way); if (c.unused === UNUSED.left) owed.push({ way, nth: nthOf(c, list, path) }); } walk(c.inside || [], [...path, c]); });
    walk(all, []); for (const { way } of leavers) if (!met.has(way)) { met.add(way); owed.push({ way, nth: 0 }); }
  }
  for (const one of only || missing ? [] : apart) { if (owed.some((x) => x.way === one.way && x.nth === one.nth)) continue; const c = findWay(all, one.way, one.nth); if (!c || (!c.did && [UNUSED.reach, UNUSED.under, UNUSED.gone, UNUSED.time].includes(c.unused))) owed.push(one); }
  const lost = quit ? unusedOf(tried, UNUSED.left) : 0; if (parts.length) (await act('anew').catch(() => []) || []).forEach((x, i) => { if (parts[i] && x.anew) Object.assign(parts[i], x); }); // a part that the page made anew: how often
  const sent = (await inFrames(page, () => window.__sdActions?.sent || [], [])).flat();
  const learnt = lost && quit.by.id !== undefined && !quit.by.href && !leavers.some((x) => x.way === quit.by.way) ? [{ way: quit.by.way, to: quit.to }] : []; const goers = [...leavers.filter((x) => leaves.some((l) => l.known === x)), ...learnt];
  return {
    version: ACTIONS_VERSION, url: quit ? from : page.url(), width, header: { key: header, ...(twin ? { same: twin } : {}) }, height, controls: tried.sort((p, q) => p.n - q.n).map(tidy), ...base, used, tries: attempts,
    late: lateOf(tried), restless: moving, ...(parts.length ? { plays: parts } : {}), ...(studied ? { studied } : {}), forms: [...sent, ...lock.forms.map((to) => ({ how: 'request', to }))], requests: lock.requests, ms: Date.now() - start, ...(lost || quit?.lost ? { left: { after: quit.by.way, to: quit.to, lost, ...(quit.lost && owed.length ? { open: true } : {}) } } : {}), ...(goers.length ? { leavers: goers } : {}), ...(owed.length ? { owed } : {}), ...(addresses.length ? { addresses } : {}), ...(popups.length ? { popups } : {}), ...(nowhere.length ? { nowhere } : {}), ...(away ? { away } : {}), ...(reopened ? { reopened } : {}),
  };
}
// how one of a kind is made stays with those that were used: another load of the page counts them (`had`)
const tidy = ({ id, day, step, among, made, full, ofKind, seen, lies, loose, free, inForm, facts, barred: no, ...c }) => ({ ...c, ...(ofKind && c.did ? { made } : {}), ...(c.inside ? { inside: c.inside.map(tidy) } : {}) });
/** How many had no time left: not used, or not pressed again after another one of their group (`untold`). The next check uses such a page once more. Pure. */
export const lateOf = (list) => unusedOf(list, UNUSED.time) + list.filter((c) => c.did?.untold).length;
/** How many controls, those in panels included, were not used for this reason. Pure. */
export const unusedOf = (list, why) => list.reduce((n, c) => n + Number(c.unused === why) + unusedOf(c.inside || [], why), 0);

/**
 * The record in words, for whoever builds the page: what each control opens, with its words, links, place and picture. The header's controls are a text
 * of their own (`header`): its menus are long, and one person builds them, not everyone who builds a page. What several controls open alike (one form
 * behind each of five stars) is written once, then only what is different. Pure.
 */
export function actionsText(r, { header = false } = {}) {
  const mine = r.controls.filter((c) => (c.at === 'header') === header); const others = r.controls.length - mine.length;
  const out = [`# What a visitor can use${header ? ' in the header' : ''}: ${r.url} at ${r.width} px`, '', `${mine.length} controls${header ? '' : `, ${r.used} uses on the whole page`}. Places are px in the page: left, top, width × height. Pictures are beside this file.`];
  if (!header && r.start) out.push(`**This record does not start as the page's picture shows it**: ${r.start.slice(0, 4).map(sayStart).join('; ')}. What its arrows did is told from there: build the start the picture shows.`);
  if (r.left) out.push(`**${sayLeft(r)}**`);
  const no = (r.requests || []).filter((x) => !x.through).length; if (no && !header) out.push(`${no} request(s) were stopped, since nobody could show that they only read: "requests" in record.json. Never let one through by hand on the live site.`);
  if (!header && r.plays) out.push(`Plays by itself, whatever a visitor does: ${r.plays.map((p) => `${p.x}, ${p.y}, ${p.w} × ${p.h}`).join('; ')}. What changes there is not told of the controls elsewhere.`);
  if (r.header.same && (header || others)) out.push(`The header is the one of "${r.header.same}": its menus were used there, see that page's actions/header.md.`); else if (!header && others) out.push(`The ${others} controls of the header are in header.md.`);
  out.push('');
  const nameAt = (c) => ({ name: nameOf(c), x: c.x - Math.round(c.w / 2), y: c.y - Math.round(c.h / 2) });
  const read = (c, pad) => { // → { its line, and below it: the words that appear, the controls among them }
    const d = c.did; const say = (rows) => rows.filter((x) => x.t).map((x) => `${x.t.slice(0, 200)}${x.href ? ` → ${x.href}` : ''}`); const { name, x: left, y: top } = nameAt(c);
    const did = c.unused ? (c.kind === 'send' ? 'form, not pressed: what the page says to an empty form is not known, read it in its code' : `not used: ${sayUnused(c)}${c.stopped ? ` (stopped: ${c.stopped.join(', ')})` : ''}`) : d.none ? (d.unclear ? `NOT CLEAR: only what also moves by itself changed (${told(d.unclear)}): try it yourself` : 'nothing happens') : [
      d.twice ? 'pressed twice (its own card was open and closed at the first press)' : d.by === 'hover' ? 'pointed at' : d.by === 'press' ? 'pressed' : 'pressed, answers late', d.goes ? `goes to ${d.goes}` : '', d.box ? `shows ${d.appeared.length} things in ${d.box.x}, ${d.box.y}, ${d.box.r - d.box.x} × ${d.box.b - d.box.y}` : '',
      d.gone.length ? `hides ${d.gone.length}` : '', d.dx ? `moves ${d.dx} px sideways` : '', !d.dx && d.dy ? `moves ${d.dy} px down` : '', d.runs ? 'sets something moving that does not stop' : '', d.scroll ? `scrolls ${d.scroll} px` : '', d.media.join(), d.picture ? `picture ${d.picture.f}` : '', c.closed === false ? 'does not close' : '', d.stopped ? `stopped: ${d.stopped.join(', ')}, what shows then may be its failure` : '',
    ].filter(Boolean).join('; ');
    const line = `${pad}- **${name || `(${c.kind})`}** (${c.at}, ${left}, ${top}, ${c.w} × ${c.h}): ${did}${c.late ? `; not there at first: it came ${c.came ? `after "${c.came}" was pressed` : 'later'}` : ''}${c.to ? `; leads to ${c.there === null ? `#${c.to}, which is not on the page` : `"${c.there.slice(0, 80)}"`}` : ''}`;
    const all = d ? say(d.appeared) : []; const words = [...all.slice(0, 80), ...(all.length > 80 ? [`… and ${all.length - 80} more, in record.json`] : [])].map((t) => `${pad}  - ${t}`); const inside = (c.inside || []).map((x) => read(x, `${pad}    `));
    return { c, pad, line, words, inside, below: [...words, ...inside.flatMap((x) => [x.line, ...x.below])] };
  };
  const panels = []; const box = (n) => (n.c.did || {}).box || { x: 0, y: 0 };
  // as if the panel stood `dx`, `dy` px further on, at another depth of the list and with other names for its pictures
  const as = (t, { dx = 0, dy = 0 } = {}) => t.trim().replace(/picture [\w.-]+\.png/, 'picture').replace(/(\*\* \(\w+, |things in )(-?\d+), (-?\d+)/g, (_, k, x, y) => `${k}${Number(x) + dx}, ${Number(y) + dy}`);
  const without = (a, b) => { const n = new Map(); b.forEach((t) => n.set(t, (n.get(t) || 0) + 1)); return a.map((t) => { const k = n.get(t) || 0; if (k) n.set(t, k - 1); return !k; }); };
  const write = (n) => {
    out.push(n.line); if (n.below.length < 6) { out.push(...n.below); return; }
    const like = panels.map((e) => { const by = { dx: box(n).x - box(e).x, dy: box(n).y - box(e).y }; const was = e.below.map((t) => as(t, by)); const is = n.below.map((t) => as(t)); const only = without(is, was); const not = without(was, is); return { e, by, only: n.below.filter((_, k) => only[k]), not: was.filter((_, k) => not[k]) }; }).sort((a, b) => a.only.length + a.not.length - b.only.length - b.not.length)[0];
    if (!like || like.only.length + like.not.length > n.below.length / 3) { panels.push(n); out.push(...n.words); n.inside.forEach(write); return; }
    const { name, x, y } = nameAt(like.e.c); const { dx, dy } = like.by;
    out.push(`${n.pad}  - the same ${n.below.length - like.only.length} lines as under **${name || `(${like.e.c.kind})`}** (${x}, ${y})${dx || dy ? `, ${dx} px to the right and ${dy} px down` : ''}${like.only.length ? '. Only here:' : ''}`, ...like.only);
    if (like.not.length) out.push(`${n.pad}  - Not here:`, ...like.not.map((t) => `${n.pad}    ${t}`));
  };
  mine.forEach((c) => write(read(c, ''))); return `${out.join('\n')}\n`;
}

/** When the picture of a page is taken: how its rows stand and which controls are off (startMoved). */
export const pictured = (page) => page.evaluate(withAnswers(markStart));
/**
 * Before its actions are used: what does not stand as in its picture, startNow's list. The page's own code hears that a row was put back and sets its arrows a moment later,
 * so it gets `ms`; what is still on its way then moves by itself and says nothing. A page that stands as it did is asked once.
 */
export async function startMoved(page, ms = 2000) {
  const ask = () => page.evaluate(withAnswers(startNow)); let last = await ask(); let list = last;
  for (const end = Date.now() + ms; list.length && Date.now() < end;) { await sleep(100); last = list; list = await ask(); }
  return list.filter((m) => m.control || last.some((o) => o.box === m.box && o.y === m.y && String(o.to) === String(m.to)));
}

/** useActions, with its record (record.json), its text (record.md, the header's in header.md) and its pictures in `dir`, which is emptied first. more() = what the caller adds to the record. */
export async function recordActions(page, dir, { more = () => ({}), ...options }) {
  rmSync(dir, { recursive: true, force: true }); mkdirSync(dir, { recursive: true });
  const shot = async (name) => {
    const f = `${name}.png`; const y = await page.evaluate(() => Math.round(window.scrollY));
    return page.screenshot({ path: join(dir, f), timeout: 6000, animations: 'allow' }).then(() => ({ f, y }), () => undefined);
  };
  const r = { ...await useActions(page, { ...options, shot }), ...more(), at: new Date().toISOString() }; writeRecord(dir, r); return r;
}
const writeRecord = (dir, r) => {
  writeFileSync(join(dir, 'record.md'), actionsText(r)); if (r.controls.some((c) => c.at === 'header')) writeFileSync(join(dir, 'header.md'), actionsText(r, { header: true })); const f = join(dir, 'record.json'); writeFileSync(`${f}.new`, `${JSON.stringify(r)}\n`); renameSync(`${f}.new`, f); // whole at any moment: another page reads the menu's owner while its record is made longer
};
/**
 * What another load of the live page (`next`, used for `missing` alone) has seen, into the record of the first one: only where it is the same page, by the version of these scripts, its header, its height and the list of its
 * controls, and of an opened panel by the list in there. → { joined: how many controls, why: what was different, or null }. Changes r. Pure but for that.
 */
export function joinMissing(r, next, rename = (f) => f) {
  const names = (l) => l.filter((c) => !c.late && !c.ofPage).map((c) => `${c.kind} ${nameOf(c)}`).join('\n'); const why = !next ? 'it could not be used' : r.version !== next.version ? 'the scripts are of another version' : r.header.key !== next.header.key ? 'its header is another one' : r.height !== next.height ? `it is ${next.height} px high, not ${r.height}` : names(r.controls) !== names(next.controls) ? 'its list of controls is another one' : null;
  let joined = 0; const pictures = (c) => { if (c.did?.picture) c.did.picture.f = rename(c.did.picture.f); (c.inside || []).forEach(pictures); };
  const walk = (had, got) => { for (const c of had) {
    const m = got.find((x) => stepOf(x, got) === stepOf(c, had)); if (!m) continue; // eslint-disable-line no-continue
    if (![UNUSED.time, UNUSED.left].includes(c.unused)) { if (c.inside && m.inside && names(c.inside) === names(m.inside)) walk(c.inside, m.inside); } else if (m.did || !NO_ANSWER.includes(m.unused)) { pictures(m); delete c.unused; for (const k of ['unused', 'did', 'after', 'closed', 'shut', 'atOnce', 'went', 'inside', 'unsure', 'under', 'stopped', 'came', 'made']) if (m[k] !== undefined) c[k] = m[k]; if (c.did) c.apart = true; joined += 1; }
  } }; if (!why) walk(r.controls, next.controls);
  // a pin of the page's own map, met again in a card: it is answered for where it stands in the page
  const answered = new Set(r.controls.filter((c) => c.did || c.unused === UNUSED.kind).map((c) => `${c.kind} ${nameOf(c)}`)); const settle = (l) => l.forEach((c) => { if (c.ofPage && c.unused === UNUSED.time && answered.has(`${c.kind} ${nameOf(c)}`)) { c.unused = UNUSED.kind; joined += 1; } settle(c.inside || []); }); if (!why) settle(r.controls);
  if (!why) for (const x of next.nowhere || []) if (!(r.nowhere ||= []).some((o) => sameLink(o, x, 20))) r.nowhere.push(x);
  if (next) { r.forms.push(...next.forms); r.requests.push(...next.requests); r.ms += next.ms; r.at = next.at; if (joined) { r.used += next.used; r.tries += next.tries; } for (const m of (joined && next.restless) || []) if (!r.restless.some((x) => x.k === m.k && x.t === m.t)) r.restless.push(m); }
  r.late = lateOf(r.controls); if (r.left) { r.left.lost = unusedOf(r.controls, UNUSED.left); if (!r.left.lost && !r.left.open) delete r.left; }
  r.more = { loads: (r.more?.loads || 0) + 1, joined: (r.more?.joined || 0) + joined, ms: (r.more?.ms || 0) + (next?.ms || 0), ...(why ? { why } : {}), ...(joined ? {} : { end: true }) }; return { joined, why };
}
/** The same for the record in `dir`, with the pictures of the one in `from`. */
export function joinRecord(dir, from) {
  const read = (d) => { try { return JSON.parse(readFileSync(join(d, 'record.json'), 'utf8')); } catch { return null; } }; const r = read(dir); const n = (r.more?.loads || 0) + 1;
  const said = joinMissing(r, read(from), (f) => { const to = `more${n}-${f}`; try { copyFileSync(join(from, f), join(dir, to)); } catch { /* the record says what was seen */ } return to; }); writeRecord(dir, r); return { ...said, left: missingOf(r.controls).length };
}
/**
 * One that the record in `dir` owes (`owed`), in a fresh load of our own page: only the way to it is used, and what it does goes into the record. One that is not reached here either stays what it is there, not used:
 * the page is not judged by that, and it does not pass.
 */
export async function useOwed(page, dir, { way, nth }, options) {
  const shot = async (name) => { const f = `owed-${createHash('sha1').update(`${way} ${nth}`).digest('hex').slice(0, 6)}-${name}.png`; const y = await page.evaluate(() => Math.round(window.scrollY)); return page.screenshot({ path: join(dir, f), timeout: 6000, animations: 'allow' }).then(() => ({ f, y }), () => undefined); };
  const now = await useActions(page, { ...options, shot, leavers: [], only: { way, nth } }); const r = JSON.parse(readFileSync(join(dir, 'record.json'), 'utf8')); r.owed = r.owed.filter((x) => x.way !== way || x.nth !== nth); if (!r.owed.length) delete r.owed;
  const sorted = (x) => [...x.controls].sort((p, q) => p.n - q.n); const [had, got] = [r, now].map((x) => findWay(sorted(x), way, nth)); if (had && got?.did) { delete had.unused; for (const k of ['did', 'after', 'closed', 'shut', 'atOnce', 'went', 'inside', 'unsure']) if (got[k] !== undefined) had[k] = got[k]; }
  if (!had && got?.did) { const over = findWay(sorted(r), way.split(' › ').slice(0, -1).join(' › '), 0); if (over) (over.inside ||= []).push(got); } // it stands in something that showed it only here
  r.forms.push(...now.forms); r.requests.push(...now.requests); r.late = lateOf(r.controls); r.ms += now.ms; if (r.left) { r.left.lost = unusedOf(r.controls, UNUSED.left); if (!r.left.lost && !r.left.open) delete r.left; } writeRecord(dir, r); return r;
}
