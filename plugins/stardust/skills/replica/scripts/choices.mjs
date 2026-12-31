/* global pressFacts */
/* eslint-disable no-restricted-syntax, no-await-in-loop, max-len, object-curly-newline, no-continue */
/**
 * skills/replica/scripts/choices.mjs
 *
 * Does a filter, a day choice or a tab of OUR page ever leave something? A list whose data was copied without the columns its filters ask for finds nothing,
 * whatever a visitor chooses. Every group of choices is tried until one leaves something in the box that holds the list and the control. On our own page only,
 * in a load of its own: nothing is sent, and what asks another host is stopped and said. A library: no CLI.
 * It does not see a group in which only some choices are wrong: the first that leaves something ends the search. That stays with whoever looks by hand.
 */
import { UNUSED, nameOf } from './actions-compare.mjs';
import { lockChanges, waitedFor, whyNot, withAnswers } from './actions-in-page.mjs';

export const CHOICES_MAX = 40; // choices of one page that are tried, days beside them
export const CHOICES_MS = 90000; // for all of them: only what finds nothing takes long
const FIELD = 'it has a field to write in';
const OPENERS = 6; // panels of one page that are looked into
const DAYS = 28; // a calendar goes on for ever: so many days in a row are all of it
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });

/** In the page: what can be chosen, what a list is made of, and what is left of it. */
export function installChoices() {
  const C = {}; window.__sdChoices = C; const els = []; const ids = new Map(); const id = (e) => { if (!ids.has(e)) { ids.set(e, els.length); els.push(e); } return ids.get(e); };
  const main = () => document.querySelector('main') || document.body; const clean = (t) => String(t || '').replace(/\s+/g, ' ').trim();
  const shown = (e) => e.checkVisibility({ visibilityProperty: true, opacityProperty: true }) && e.getBoundingClientRect().width > 0;
  const over = (e) => e.closest('dialog,[role=dialog],[aria-modal=true]'); const away = (e) => !!e.closest('header,footer,nav[aria-label]'); const page = (e) => main().contains(e) || !!over(e);
  const TYPED = 'textarea,input:not([type]),input[type=text],input[type=email],input[type=tel],input[type=number],input[type=url],input[type=password],input[type=search],input[type=date]';
  const label = (e) => clean((e.closest('label') || e.labels?.[0])?.textContent) || e.getAttribute('aria-label') || e.value || clean(e.textContent);
  const foreign = (f) => { try { return new URL(f.getAttribute('action') || '', document.baseURI).host !== window.location.host; } catch { return true; } };
  /** Why a panel or form is left alone: it asks for words of a visitor's own, or goes to another host. */
  const alone = (e) => { const f = e.closest('form') || over(e); if (!f) return null; if (f.querySelector(TYPED)) return 'it has a field to write in'; return f.matches('form') && f.getAttribute('action') && foreign(f) ? 'its form goes to another host' : null; };
  const heading = (l) => { for (let x = l; x && x !== document.body; x = x.parentElement) { const g = x.querySelector(':scope > legend') || (x.getAttribute('aria-label') && { textContent: x.getAttribute('aria-label') }); if (g) return clean(g.textContent); for (let s = x.previousElementSibling; s; s = s.previousElementSibling) if (/^(H[1-6]|LEGEND)$/.test(s.tagName)) return clean(s.textContent); } return ''; };
  const dayText = (b) => /^\d{1,2}$/.test(clean(b.textContent)); const off = (b) => b.disabled || b.getAttribute('aria-disabled') === 'true';
  const DAY = 'button,[role=gridcell],[role=button]'; const grids = () => [...document.querySelectorAll('table,[role=grid]')].filter((t) => page(t) && shown(t) && [...t.querySelectorAll(DAY)].filter(dayText).length >= DAYS_IN_GRID);
  const DAYS_IN_GRID = 28;
  /** Rows of plain buttons, or of links to this page with another address, of which one can be on: "All, News, Guides". Not tabs, dots or arrows. */
  const rows = () => {
    const out = new Map(); for (const e of main().querySelectorAll('button,a[href]')) {
      if (!shown(e) || over(e) || away(e) || off(e) || e.closest('[role=tablist],table,[role=grid]') || e.hasAttribute('aria-expanded') || e.hasAttribute('aria-haspopup') || !/\p{L}/u.test(clean(e.textContent)) || clean(e.textContent).length > 40) continue;
      if (e.tagName === 'A') { const u = new URL(e.href); if (u.origin + u.pathname !== window.location.origin + window.location.pathname || !u.search || u.hash) continue; }
      if (e.tagName === 'BUTTON' && !(e.hasAttribute('aria-pressed') || e.hasAttribute('aria-selected') || e.hasAttribute('aria-current')) && !Object.keys(e.dataset).some((k) => /filter|categor|tag|topic|type/i.test(k)) && !/filter/i.test(`${e.className} ${e.parentElement.className} ${e.parentElement.parentElement?.className}`)) continue;
      const box = e.closest('li')?.parentElement || e.parentElement; if (!out.has(box)) out.set(box, []); out.get(box).push(e);
    }
    return [...out].filter(([, l]) => l.length >= 2);
  };
  C.groups = () => {
    const out = new Map(); const put = (key, kind, e, name, group) => { if (!out.has(key)) out.set(key, { key, kind, group, alone: alone(e), of: [] }); out.get(key).of.push({ id: id(e), name }); };
    for (const e of document.querySelectorAll('input[type=checkbox],input[type=radio]')) {
      if (!page(e) || away(e) || e.disabled || !(over(e) ? shown(over(e)) : shown(e.closest('label') || e.labels?.[0] || e))) continue;
      const box = e.closest('fieldset,ul,ol,[role=group],[role=radiogroup]') || e.closest('label')?.parentElement || e.parentElement; const h = heading(box); put(`${e.type} ${e.name} ${h}`, 'box', e, label(e), h || e.name);
    }
    for (const e of document.querySelectorAll('select')) if (page(e) && !away(e) && !e.disabled && shown(e)) { const name = label(e.labels?.[0] || e).slice(0, 40); const n = e.getAttribute('aria-label') || e.name || name; for (const o of [...e.options].filter((x) => x.value && !x.disabled && !x.defaultSelected)) put(`select ${n}`, 'option', o, clean(o.textContent), clean(e.labels?.[0]?.textContent) || n); }
    for (const t of grids()) for (const b of t.querySelectorAll(DAY)) if (dayText(b) && !off(b) && shown(b)) put('days', 'day', b, (b.getAttribute('aria-label') || `${clean(t.getAttribute('aria-label') || '')} ${clean(b.textContent)}`).trim(), 'the days');
    for (const [box, l] of rows()) { const h = clean(l.map((e) => clean(e.textContent)).join(', ')).slice(0, 60); for (const e of l) if (!['true', 'page'].includes(e.getAttribute('aria-pressed') || e.getAttribute('aria-selected') || e.getAttribute('aria-current'))) put(`row ${h}`, e.tagName === 'A' ? 'address' : 'button', e, clean(e.textContent), heading(box) || h); }
    for (const g of out.values()) if (g.kind === 'address') for (const c of g.of) c.href = els[c.id].href;
    return [...out.values()].map(({ of, ...g }) => ({ ...g, of }));
  };
  C.openers = () => [...main().querySelectorAll('button,[role=button],summary')].filter((e) => shown(e) && !off(e) && !over(e) && !away(e)).map((e) => ({ id: id(e), name: clean(e.textContent) || clean(e.getAttribute('aria-label')), panel: e.hasAttribute('aria-haspopup') || e.hasAttribute('aria-expanded') || e.hasAttribute('aria-controls'), alike: [...main().querySelectorAll(e.tagName)].filter((x) => x.className === e.className).length }));
  C.tabs = () => [...main().querySelectorAll('[role=tablist]')].filter(shown).map((l) => [...l.querySelectorAll('[role=tab]')].filter(shown).map((e) => ({ id: id(e), name: clean(e.textContent).slice(0, 60), panel: e.getAttribute('aria-controls') })));
  C.inPanel = (panel) => { const e = panel && document.getElementById(panel); return e && shown(e) ? { items: C.items().filter((i) => e.contains(els[i])).length, says: clean(e.innerText).slice(0, 160) } : null; };
  C.panel = () => { const d = [...document.querySelectorAll('dialog,[role=dialog],[aria-modal=true]')].filter(shown).at(-1); return d ? id(d) : null; };
  C.facts = (i) => (els[i]?.isConnected ? pressFacts(els[i]) : null);
  C.press = (i) => { const e = els[i]; if (!e?.isConnected) return false; e.scrollIntoView({ block: 'center', behavior: 'instant' }); e.click(); return true; };
  /** Chooses this one alone; a panel that was drawn anew holds it as another element. */
  C.choose = (i, kind, name) => {
    let e = els[i]; const plain = (t) => t.replace(/, selected$/i, ''); const all = C.groups().flatMap((g) => g.of); if (!e?.isConnected) { const m = all.find((c) => plain(c.name) === plain(name)); if (!m) return false; e = els[m.id]; }
    if (kind === 'option') { const s = e.closest('select'); s.value = e.value; s.dispatchEvent(new Event('input', { bubbles: true })); s.dispatchEvent(new Event('change', { bubbles: true })); return true; }
    if (kind === 'box') { for (const c of all) { const o = els[c.id]; if (o !== e && o.type === 'checkbox' && o.checked) o.click(); } if (!e.checked) e.click(); return true; }
    if (!['true', 'page'].includes(e.getAttribute('aria-pressed') || e.getAttribute('aria-selected'))) e.click(); return true;
  };
  /** The buttons that may put a choice to use, the last first: those of the dialog, else of the smallest box around the choice that has some. */
  C.applies = (i) => {
    const e = els[i]; let box = over(e?.isConnected ? e : null || document.body) || els[C.panel()]; const fit = (r) => [...r.querySelectorAll('button,[role=button],input[type=submit]')].filter((b) => shown(b) && !off(b) && !b.closest('table,[role=grid]') && !b.hasAttribute('aria-expanded') && !b.hasAttribute('aria-pressed') && /\p{L}/u.test(clean(b.textContent) || b.value || ''));
    if (!box && e?.isConnected) for (let x = e.parentElement, n = 0; x && x !== main() && n < 6 && !box; x = x.parentElement, n += 1) if (fit(x).length) box = x;
    return box ? fit(box).map(id).reverse() : [];
  };
  /** The buttons around a calendar that may turn its month, the last first, and what the calendar shows. */
  C.turns = () => { const t = grids()[0]; if (!t) return []; let x = t.parentElement; const fit = (r) => [...r.querySelectorAll('button,[role=button]')].filter((b) => !t.contains(b) && shown(b) && !off(b)); for (let n = 0; x && n < 4 && !fit(x).length; n += 1) x = x.parentElement; return x ? fit(x).map(id).reverse() : []; };
  C.month = () => { const t = grids()[0]; return t ? `${t.getAttribute('aria-label') || ''}|${[...t.querySelectorAll(DAY)].filter(dayText).map((b) => `${b.getAttribute('aria-label') || clean(b.textContent)}${off(b) ? '-' : ''}`).join()}|${clean(t.parentElement.innerText).slice(0, 60)}` : ''; };

  // ---- what a list is made of: links that lead on, pictures, films, maps
  C.items = () => [...main().querySelectorAll('a[href],img,video,canvas,iframe,svg')].filter((e) => { if (!shown(e) || over(e)) return false; const b = e.getBoundingClientRect(); return e.tagName === 'A' ? !!clean(e.textContent) || b.height >= 40 : b.width >= 40 && b.height >= 40; }).map(id);
  let before = []; let chains = new Map();
  /** The list as it is with nothing chosen, and the boxes each of its parts stood in: rows are made anew later. */
  C.start = () => { before = C.items(); chains = new Map(before.map((i) => { const l = []; for (let e = els[i]; e; e = e.parentElement) l.push(e); return [i, l]; })); return before.length; };
  /** → same: nothing changed. some: the list shows something. none: what went left the box that holds it and the control (`by`) with nothing in it. */
  C.left = (by) => {
    const now = C.items(); const had = new Set(before); const has = new Set(now); const gone = before.filter((i) => !has.has(i)); if (now.some((i) => !had.has(i))) return { left: 'some' }; if (!gone.length) return { left: 'same' };
    const control = els[by]; if (!control?.isConnected) return { left: 'unclear' }; const all = gone.map((i) => chains.get(i)); let box = all[0].find((e) => e.isConnected && all.every((c) => c.includes(e))); while (box && !box.contains(control)) box = box.parentElement;
    const own = control.closest('ul,ol,[role=group],fieldset') || control; const rest = box && now.some((i) => box.contains(els[i]) && !own.contains(els[i])); // what else stands on the page says nothing about the list
    return !box || (rest && box.contains(main())) || (rest && box === main()) ? { left: 'unclear' } : rest ? { left: 'some' } : { left: 'none', says: clean(box.innerText).slice(0, 160) };
  };
  /** Choices that are addresses of this page: how many boxes up from the row its list begins, and what is in that box on the page of a choice. */
  const listOf = (row, up) => { let x = row; for (let n = 0; x && n < up; n += 1) x = x.parentElement; return x; }; const inside = (x, row) => C.items().filter((i) => x.contains(els[i]) && !row.contains(els[i])).length;
  C.up = (i) => { const row = els[i].closest('ul,ol') || els[i].parentElement; for (let x = row.parentElement, n = 1; x && x !== document.body; x = x.parentElement, n += 1) if (inside(x, row)) return x === main() ? 0 : n; return 0; };
  C.at = (i, up) => { const row = els[i].closest('ul,ol') || els[i].parentElement; const x = listOf(row, up); return x ? { items: inside(x, row), says: clean(x.innerText).slice(0, 160) } : null; };
}

const SCRIPT = withAnswers(installChoices);
/** The controls of a record that opened something with choices in it, by name; `late`: buttons nobody had time for, which may do so. Pure. */
export function whereChoices(record) {
  const month = (l) => l.filter(isDay).length >= DAYS; const deep = (l) => l.some((c) => c.kind === 'choice' || deep(c.inside || [])) || month(l);
  const page = (record.controls || []).filter((c) => c.at !== 'header' && c.at !== 'footer'); const names = (l) => [...new Set(l.map(nameOf))].filter(Boolean);
  return { openers: names(page.filter((c) => deep(c.inside || []) || (c.inside || []).some((x) => month(x.inside || [])))), late: names(page.filter((c) => c.kind === 'button' && c.unused === UNUSED.time)) };
}
/** On the page the check has just used: is there anything to try? What it says costs nothing, a load of its own does. Of the `late` buttons those count that are
 * not one of many alike (a list of places with a button each); those that say they open a panel come first: many a "Filters" says nothing. */
export async function worthALoad(page, record) {
  const { openers, late } = whereChoices(record); await page.evaluate(SCRIPT); const here = await page.evaluate(() => ({ groups: window.__sdChoices.groups().length, tabs: window.__sdChoices.tabs().length, panels: window.__sdChoices.openers().filter((o) => o.alike <= 4).sort((a, b) => Number(b.panel) - Number(a.panel)).map((o) => o.name) }));
  const names = [...new Set([...openers, ...here.panels.filter((n) => late.includes(n))])].slice(0, OPENERS); return { openers: names, any: names.length > 0 || here.groups > 0 || here.tabs > 0 };
}

/**
 * Tries them. `where` = the answer of worthALoad; `open()` → a load of our page in a context of its own, which is closed here; `go(page, address)` loads it again. → { groups: [{ group, by, choices, tried, none, found, left, why, says }], tabs: [{ tab, says }], ms }
 * left = 'some', 'none' (every choice was tried and none left anything) or 'open' with its `why`.
 */
export async function tryChoices(open, where, { go, max = CHOICES_MAX, ms = CHOICES_MS } = {}) {
  const from = Date.now(); const out = { groups: [], tabs: [], tried: 0 }; if (!where.any) return { ...out, ms: 0 };
  const page = await open(); const { host } = new URL(page.url()); const url = page.url(); let stopped = []; let live = 0; let armed = false; const time = () => ms - (Date.now() - from);
  // once the page stands, nothing leaves its host any more, and nothing is sent to that one either
  await page.route('**/*', (route) => { const q = route.request(); const u = new URL(q.url()); if (!armed || /^(data|blob):/.test(q.url()) || (u.host === host && q.method() === 'GET')) return route.fallback(); if (/^(fetch|xhr|document|script)$/.test(q.resourceType())) stopped.push(u.host); return route.abort('aborted'); });
  let asked = 0; page.on('request', () => { live += 1; asked += 1; }); for (const end of ['requestfinished', 'requestfailed']) page.on(end, () => { live -= 1; });
  const lock = await lockChanges(page, { ours: url }); // the same two locks as for every other press: a copy of ours can ask the customer's own services
  const ask = (name, ...args) => page.evaluate(([n, a]) => window.__sdChoices[n](...a), [name, args]);
  /** Presses it, unless its name or its form says that it changes something. */
  const press = async (i) => { const facts = await ask('facts', i); return !!facts && !whyNot(facts) && ask('press', i); };
  const quiet = async (limit = 1500) => { let was = null; let n = 0; for (const end = Date.now() + limit; Date.now() < end;) { await sleep(80); const now = `${await ask('items')}|${await ask('panel')}`; n = now === was && live <= 0 ? n + 1 : 0; was = now; if (n > 0) return; } };
  let mine = null; const fresh = async (to = url) => { armed = false; stopped = []; mine = null; await go(page, 'about:blank'); live = 0; await go(page, to); await ready(); };
  const ready = async () => { await page.evaluate(SCRIPT); const h = await page.evaluate(() => document.documentElement.scrollHeight); for (let y = 0; y < Math.min(h, 60000); y += 700) { await page.evaluate((v) => window.scrollTo({ top: v, behavior: 'instant' }), y); await sleep(40); } await quiet(4000); armed = true; };
  const opener = async (name) => { if (name === null) return null; const all = await ask('openers'); const o = all.find((x) => x.id === mine) || all.find((x) => x.name === name) || null; mine = o && o.id; return o; }; // its words can change with the choice: "Open: 30/12/2026"
  /** Opens the panel of a group, or finds it on the page. → the group as it is now */
  const reach = async (key, by) => { if (by !== null && !(await ask('groups')).some((g) => g.key === key)) { const o = await opener(by); if (!o) return null; await press(o.id); await quiet(); } return (await ask('groups')).find((g) => g.key === key) || null; };

  const one = async (key, by) => {
    const r = { group: '', by, choices: 0, tried: 0, none: 0, same: 0 }; const end = (left, why) => Object.assign(r, { left, ...(why ? { why } : {}) });
    await fresh(); if (!await ask('start')) return end('open', 'there was no list before'); let g = await reach(key, by); if (!g) return end('open', 'it did not open again'); Object.assign(r, { group: g.group, kind: g.kind, choices: g.of.length, ...(g.kind === 'day' ? {} : { names: g.of.map((c) => c.name) }) }); if (g.alone) return end('open', g.alone);
    if (g.kind === 'address') { // each has a page of its own
      const up = await ask('up', g.of[0].id); if (!up) return end('open', 'its list was not found');
      for (const c of g.of) {
        if (out.tried >= max) return end('open', `only ${max} choices of a page are tried`); if (time() < 5000) return end('open', 'the time did not suffice'); if (new URL(c.href).host !== host) return end('open', 'it leads to another host');
        await fresh(c.href); const row = (await ask('groups')).find((x) => x.kind === 'address' && x.of.some((o) => g.of.some((q) => q.name === o.name))); let got = row && await ask('at', row.of[0].id, up); if (!got) return end('open', 'the choices are not on the page of a choice'); if (!got.items) { await sleep(500); await quiet(5000); got = await ask('at', row.of[0].id, up); }
        r.tried += 1; out.tried += 1; if (stopped.length) return end('open', `it asks ${[...new Set(stopped)].slice(0, 2).join(' and ')}, which is not asked here`); if (got.items) { r.found = c.name; return end('some'); } r.none += 1; r.says ??= got.says;
      }
      return end('none');
    }
    let use = null; let months = 0; const total = () => (g.kind === 'day' ? 'days' : 'choices');
    for (let k = 0; ; k += 1) {
      if (g.kind === 'day' && r.tried >= DAYS) return end(r.none === r.tried ? 'none' : 'open', r.none === r.tried ? '' : 'some days changed nothing'); if (k >= g.of.length) { // the next month counts too
        if (g.kind !== 'day' || months) break; months = 1; const was = await ask('month'); g = await reach(key, by) || g; let turned = false; for (const t of await ask('turns')) { await press(t); await quiet(600); const now = await ask('month'); const next = (await ask('groups')).find((x) => x.key === key); if (now !== was && next && next.of.length >= DAYS) { turned = t; g = next; break; } }
        if (turned === false) break; r.choices += g.of.length; k = 0; r.month = true;
      }
      if (g.kind !== 'day' && out.tried >= max) return end('open', `only ${max} choices of a page are tried`); if (time() < 3000) return end('open', 'the time did not suffice');
      const c0 = g.of[k]; if (r.tried && !(g.kind === 'day' && r.month && k === 0)) { const again = await reach(key, by); if (!again) return end('open', 'it did not open again'); if (g.kind === 'day' && r.month && !again.of.some((c) => c.name.replace(/, selected$/i, '') === c0.name)) { let there = false; for (const t of await ask('turns')) { await press(t); await quiet(400); if ((await ask('groups')).some((x) => x.key === key && x.of.some((c) => c.name.replace(/, selected$/i, '') === c0.name))) { there = true; break; } } if (!there) return end('open', `a day of the next month could not be chosen again`); } }
      const list = (await ask('groups')).find((x) => x.key === key); const c = list && (list.of.find((x) => x.name.replace(/, selected$/i, '') === c0.name.replace(/, selected$/i, '')) || list.of[k]); if (!c) return end('open', 'a choice was not there again');
      stopped = []; asked = 0; lock.begin(c.name); if (g.kind === 'button' && whyNot(await ask('facts', c.id) || {})) return end('open', 'its buttons may change something'); if (!await ask('choose', c.id, g.kind, c.name)) return end('open', 'a choice could not be pressed'); await quiet(); const control = async () => { const o = await opener(by); return o ? o.id : (await reach(key, null))?.of[0]?.id ?? c.id; };
      const panel = await ask('panel'); let got = panel === null ? await ask('left', await control()) : { left: 'same' };
      if (got.left === 'same') { // it waits for its button
        const all = await ask('applies', c.id); for (const [i, b] of [...all.entries()].filter(([i]) => use === null || i === use)) { await ask('choose', c.id, g.kind, c.name); await press(b); await quiet(); const now = await ask('panel'); got = await ask('left', await control()); if (now !== panel || got.left !== 'same') { use = i; break; } }
      }
      if (got.left === 'none' && (asked || r.none < 2)) { await sleep(500); await quiet(5000); got = await ask('left', await control()); } // a list that is fetched, or drawn a moment later, is empty until then
      r.tried += 1; if (g.kind !== 'day') out.tried += 1; stopped.push(...waitedFor(lock.end()).map((q) => new URL(q.to).host)); if (stopped.length) return end('open', `it asks ${[...new Set(stopped)].slice(0, 2).join(' and ')}, which is not asked here`);
      if (got.left === 'some') { r.found = c0.name; return end('some'); } if (got.left === 'unclear') return end('open', 'its list was not found'); if (got.left === 'none') { r.none += 1; r.says ??= got.says; } else r.same += 1;
    }
    if (g.kind === 'day' && r.tried < DAYS) return end('open', `only ${r.tried} days could be chosen`); return r.none === r.tried && r.none ? end('none') : end('open', r.none ? `${r.none} of ${r.tried} ${total()} left nothing, the others changed nothing` : 'no choice changed the list');
  };

  try {
    await ready(); const plan = new Map((await ask('groups')).map((g) => [g.key, null])); const names = where.openers;
    for (const list of await ask('tabs')) { const seen = []; for (const t of list) { if (time() < 3000) break; await press(t.id); await quiet(); let p = await ask('inPanel', t.panel); if (p && !p.items) { await sleep(500); await quiet(5000); p = await ask('inPanel', t.panel); } if (p) seen.push({ tab: t.name, ...p }); } if (seen.some((t) => t.items)) out.tabs.push(...seen.filter((t) => !t.items).map(({ tab, says }) => ({ tab, says }))); }
    for (const name of names) { if (time() < 3000) break; await fresh(); const o = await opener(name); if (!o) continue; await press(o.id); await quiet(); for (const g of await ask('groups')) if (!plan.has(g.key)) plan.set(g.key, name); }
    for (const [key, by] of [...plan].sort(([a], [b]) => Number(a === 'days') - Number(b === 'days'))) out.groups.push(await one(key, by));
  } finally { await page.context().close().catch(() => {}); }
  return { ...out, ms: Date.now() - from };
}

const quote = (t) => `"${String(t).slice(0, 60)}"`;
const isDay = (c) => /^\d{1,2}$/.test(nameOf(c).trim()) || /\b\d{1,2}\b.*\b(19|20)\d\d\b/.test(c.says || '');
/** What a used control of a record brought is part of a list: a link, or a picture that is no icon. */
const showed = (c) => ((c.did && c.did.appeared) || []).some((r) => r.href || (/^(img|video|canvas|iframe)$/.test(r.k) && r.w >= 40 && r.h >= 40));
/** The live record used the same choices, and none of them showed a link or picture either: then it is so there too. Pure. */
export function noneOnLive(live, group) {
  const all = []; const walk = (l) => l.forEach((c) => { all.push(c); walk(c.inside || []); }); walk((live && live.controls) || []); const names = new Set(group.names || []); const same = all.filter((c) => names.has(nameOf(c)) && c.did);
  return names.size > 0 && same.length >= names.size && same.every((c) => (c.did.gone || []).length > 0 && !showed(c));
}
/** A day of the live page's calendar was used and showed something. A site can have nothing in the days that were tried, so without this an empty calendar is no fault. Pure. */
export function dayOnLive(live) {
  const walk = (l) => { const days = l.filter(isDay); return (days.length >= DAYS && days.some(showed)) || l.some((c) => walk(c.inside || [])); }; return walk((live && live.controls) || []);
}
/** → { problems, notes } in the form of actions-compare.mjs. A fault only where every choice was tried. Pure. */
export function judgeChoices(choices, live = null) {
  const problems = []; const notes = []; if (!choices) return { problems, notes }; if (choices.error) notes.push({ control: ['filters and tabs'], said: true, what: 'not all tried', detail: choices.error });
  for (const g of choices.groups) {
    const control = [g.by, g.group].filter(Boolean); if (g.left === 'none' && g.kind === 'day' && !dayOnLive(live)) notes.push({ control, said: true, what: 'finds nothing, NOT JUDGED', detail: `none of ${g.tried} days leaves anything of the list${g.says ? `; it says ${quote(g.says)}` : ''}. The live page's record shows no day with a result either: that site may have nothing in these days. Choose a day on both` });
    else if (g.left === 'none' && !noneOnLive(live, g)) problems.push({ control, what: 'finds nothing', detail: `none of its ${g.tried} ${g.kind === 'day' ? 'days' : 'choices'} leaves anything of the list${g.says ? `; it says ${quote(g.says)}` : ''}. Does the data have the column it asks for?` });
    else if (g.left === 'open' && !/^no choice changed|^there was no list/.test(g.why || '') && !(g.choices < 2 && g.kind === 'box') && !(g.why === FIELD && !g.by)) // one box alone is a consent, and a form with a field to write in is a form, no filter
      notes.push({ control, said: true, what: 'not all tried', detail: `whether it ever finds something is not known: ${g.why}` });
  }
  for (const t of choices.tabs) notes.push({ control: [t.tab], what: 'is empty', detail: `the other tabs beside it show something, this one says ${quote(t.says)}. Look at it on the live page's picture` });
  return { problems, notes };
}
