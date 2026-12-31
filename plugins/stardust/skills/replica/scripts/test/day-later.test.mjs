#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * day-later.mjs: our page a day and three weeks after its picture. What the rules say of cards and lists, and through check-once.mjs with a real Chrome: a stored answer that is gone the next
 * day fails, one that ends within three weeks is named, one that is shown for ever is named by its list; an event that is over, a date that moves on, the year in a footer and a text that
 * changes at every look are left alone; a look for which something does not answer is told as not asked; a page whose code asks for no day is not opened again.
 * A text that the live page drops by itself too ("Last day") passes with an answer that names the live page's own rule; what a list stored for one day says has none.
 *   node test/day-later.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { forClose } from '../not-seen.mjs';
import { siteFixture } from './lib/check-fixture.mjs';
import { byStore, dayWords, daysAfter, endItems, listLines, lostLine, lostTexts, oneDayLists, readsToday } from '../day-later.mjs';

const iso = (n) => { const d = new Date(Date.now() + n * 864e5); return [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-'); };
const row = (Place, From, To, State) => ({ Place, From, To, State }); const sheet = (data) => JSON.stringify({ total: data.length, data });
const js = `const iso = (d) => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map((x) => String(x).padStart(2, '0')).join('-');
const today = iso(new Date()); const say = (box, name, text) => { const c = document.createElement('div'); c.innerHTML = '<h3></h3><p class="t"></p>'; c.children[0].textContent = name; c.children[1].textContent = text; if (!text) c.children[1].remove(); box.append(c); };
const get = (u) => fetch(u).then((r) => (r.ok ? r.json() : { data: [] })).catch(() => ({ data: [] }));
const is = document.body.classList; const box = document.querySelector('[data-block-name=cards]');
(async () => {
  if (is.contains('gone')) { const { data } = await get('/lists/open.json'); for (const p of ['Mill', 'Castle']) say(box, p, (data.find((r) => r.Place === p && r.From === today) || {}).State); }
  if (is.contains('last')) for (const p of ['Ice', 'Snow']) say(box, p, today === '${iso(0)}' ? 'Last day | "today"' : '');
  if (is.contains('ever')) { const { data } = await get('/lists/state.json'); for (const r of data) say(box, r.Place, r.State); }
  if (is.contains('ends')) { const { data } = await get('/lists/weeks.json'); for (const r of data) say(box, r.Place, r.From <= today && today <= r.To ? r.State : ''); }
  if (is.contains('fine')) { if (today === '${iso(0)}') say(box, 'Today only', 'A walk'); say(box, 'Winter walk', 'From ' + today); say(box, 'Any', 'Number ' + Math.random()); document.querySelector('footer').textContent = '© ' + new Date().getFullYear(); }
  if (is.contains('refused')) { if (today === '${iso(0)}') say(box, 'Mill', 'Open'); else { await get('/service-of-' + today + '.json'); say(box, 'Mill', ''); } }
  box.dataset.blockStatus = 'loaded';
})();`;
const slugs = ['gone', 'last', 'ever', 'ends', 'fine', 'refused', 'plain'];
const t = await siteFixture('day-later', { slugs, css: 'body{margin:0;font:16px/24px sans-serif}main{padding:20px;min-height:600px}h3,p{margin:0 0 8px}.t{font:16px/24px sans-serif}\n',
  code: { 'blocks/cards/cards.js': js, 'lists/open.json': sheet([row('Mill', iso(0), '', 'Open today'), row('Castle', iso(0), '', 'Closed now')]), 'lists/state.json': sheet([row('Mill', iso(0), '', 'Open today'), row('Castle', iso(0), '', 'Closed now'), row('Barn', '', '', '')]), 'lists/weeks.json': sheet([row('Mill', iso(-1), iso(7), 'Open today'), row('Castle', iso(-1), iso(7), 'Closed now')]) },
  body: (p) => `<main><h1>Page ${p}</h1><p>Words of ${p}</p><div class="cards" data-block-name="cards" data-block-status="${p === 'plain' ? 'loaded' : 'loading'}"></div></main><footer></footer>${p === 'plain' ? '' : '<script src="/blocks/cards/cards.js"></script>'}` });
if (!t) process.exit(0);
await t.check('which code asks for today: not for the year alone, a time stamp or a stored date', () => {
  const asks = (text) => readsToday([{ file: 'a.js', text }]).length; for (const x of ['new Date()', 'const d = new Date;', 'new Date( Date.now() )', 'new Date().toISOString().slice(0, 10)', 'new Date().getFullYear(); new Date()']) assert.equal(asks(x), 1, x);
  for (const x of ['new Date().getFullYear()', 'new Date().getTime()', 'new Date(row.Date)', 'new DateTimeFormat()', '// new Date()', '/* new Date() */', 'Date.now()']) assert.equal(asks(x), 0, x); assert.equal(readsToday([{ file: 'a.css', text: 'new Date()' }]).length, 0);
});
const clock = { at: '2026-12-30T23:30:00.000Z', zone: 'Europe/Rome' };
await t.check('the day is the one of the place, as lists write it', () => { assert.deepEqual(dayWords(clock), ['2026-12-31', '31/12/2026', '12/31/2026', '31.12.2026', '31/12/2026', '12/31/2026', '31.12.2026', '46387']); assert.equal(daysAfter(clock, 21).at, '2027-01-20T23:30:00.000Z'); });
const see = (cards, of = {}) => ({ cards, of });
await t.check('lost is what goes from a card that stays while nothing comes; two cards or more of which none is left', () => {
  const a = see({ 'cards|1|Mill|1': ['Open today', '3 km'], 'cards|1|Walk|1': ['30 Dec'], 'cards|1|Over|1': ['30 Dec'] }, { 'cards|1': 3, 'hint|1': 1 });
  assert.deepEqual(lostTexts(a, see({ 'cards|1|Mill|1': ['3 km'], 'cards|1|Walk|1': ['31 Dec'] }, { 'cards|1': 2 })), [{ block: 'cards', name: 'Mill', texts: ['Open today'] }]); assert.deepEqual(lostTexts(a, see({}, {})), [{ block: 'cards', name: null, texts: [], cards: 3 }]);
  assert.match(lostLine([{ block: 'cards', name: 'Mill', texts: ['Open today'] }], daysAfter(clock, 1), 'a day after the picture')[0], /^ours on 1 January 2027, a day after the picture: a card of "cards" .*"Mill" has lost "Open today"/);
});
await t.check('what a list of one day says is no text that ends by itself; one name for a text on several cards', () => {
  const l = (name, ...texts) => ({ block: 'cards', name, texts }); const lists = [{ says: [['York'], ['Open']] }]; assert.deepEqual(byStore([l('a', 'Open'), l('b', 'Last day'), l(null)], lists), [[l('a', 'Open'), l(null)], [l('b', 'Last day')]]); assert.deepEqual(byStore([l(null)], [])[0], []);
  assert.deepEqual(endItems([l('a', 'Last "day" | x'), l('b', 'Last "day" | x'), { ...l(null), cards: 2 }], daysAfter(clock, 1)).map((x) => [x.kind, x.name]), [['ends', 'Last ’day’ / x in cards'], ['ends', 'every card in cards']]);
});
await t.check('a list of one day: the day of the picture, in two rows or more, and what it says of it', () => {
  const at = { at: '2026-12-30T12:00:00Z', zone: 'UTC' }; const of = (data) => oneDayLists([{ file: 'l.json', json: { data } }], at); const P = (n, d, s) => ({ Name: n, Town: 'York', Date: d, Status: s });
  assert.deepEqual(of([P('a', '2026-12-30', 'Open'), P('b', '2026-12-30', 'Closed'), P('c', '', '')]), [{ file: 'l.json', column: 'Date', rows: 2, says: [['Open', 'Closed'], ['York']] }]); assert.equal(of([P('a', '46386', 'Open'), P('b', '46386', 'Open')]).length, 1, 'a sheet\'s own number');
  for (const l of [[P('a', '2026-12-30', 'Open')], [P('a', '2026-12-30', 'Open'), P('b', '2026-12-31', 'Open')], [P('a', '2026-12-31', ''), P('b', '2026-12-31', '')]]) assert.deepEqual(of(l), []); assert.equal(oneDayLists([{ file: 'l.json', json: { ':names': ['x'], x: { data: [P('a', '2026-12-30', ''), P('b', '2026-12-30', '')] } } }], at).length, 1, 'a sheet of several');
  const l = of([P('a', '2026-12-30', 'Open'), P('b', '2026-12-30', 'Open')]); assert.match(listLines(l, see({ x: ['Open'] }), see({ x: ['Open'] }))[0].line, /ours shows "Open" on every day/); assert.match(listLines(l, see({ x: ['Open', 'York'] }), see({ x: ['York'] }))[0].line, /on any other day it has nothing to say/, 'the town stays, the state goes'); assert.doesNotMatch(listLines(l, see({ x: ['Open'] }), null)[0].line, /every day|any other day/, 'not asked, not said');
});
const f = await t.freeze(); assert.equal(f.code, 0, f.out); let r = await t.run(); const lines = (p) => r.out.split('\n').filter((l) => l.startsWith(`REPAIR ${p} — `) && /day/.test(l));
await t.check('gone the next day: a fault with the cards, their texts and the date', () => { const x = t.record('gone'); assert.equal(x.pass, false, r.out); assert.equal(x.reasons.length, 1, x.reasons.join('\n')); assert.match(x.reasons[0], /a day after the picture: 2 cards of "cards" still there have lost a text, and nothing has come for it: "Mill" has lost "Open today", "Castle" has lost "Closed now"\. Store the hours/); assert.match(lines('gone').join(), /lists\/open\.json holds the answer of one day only \(its 2 dates under "From".* on any other day it has nothing to say/); });
const enter = (page, name, script, ...more) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/not-seen.mjs', '--page', page, '--name', name, '--script', script, '--words', 'until: today', '--why', 'the label ends with the last day', ...more], { cwd: t.cwd }); let out = ''; for (const x of [c.stdout, c.stderr]) x.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
await t.check('a text that ends by itself: a fault without an answer, with the name to answer it by', () => { const x = t.record('last'); assert.equal(x.pass, false); assert.equal(x.reasons.length, 1, x.reasons.join('\n')); assert.match(x.reasons[0], /2 cards of "cards" .*Only where the live page drops it by itself too.*--page last --name "Last day \/ ’today’ in cards"/); });
await t.check('no answer for a stored one, none from a file of ours, none with --built', async () => {
  t.put('theirs.js', 'if (offer.until) label({ until: today })'); t.put('blocks/cards/own.txt', 'until: today is here'); const L = 'Last day / ’today’ in cards'; let x = await enter('gone', 'Open today in cards', 'theirs.js'); assert.equal(x.code, 1); assert.match(x.out, /does not name/);
  x = await enter('last', L, 'blocks/cards/own.txt'); assert.equal(x.code, 1); assert.match(x.out, /own\.txt is ours/); x = await enter('last', L, 'theirs.js', '--built', 'blocks/cards'); assert.equal(x.code, 1); assert.match(x.out, /--built is not for it/); x = await enter('last', L, 'theirs.js'); assert.equal(x.code, 0, x.out);
});
await t.check('shown for ever: named by its list in a visitor\'s words, no fault', () => { assert.equal(t.record('ever').pass, true, r.out); assert.equal(lines('ever').length, 1, r.out); assert.match(lines('ever')[0], /lists\/state\.json .*ours shows "Open today" and "Closed now" on every day, also when it isn't true/); });
await t.check('ended within three weeks: named, no fault', () => { assert.equal(t.record('ends').pass, true, r.out); assert.equal(lines('ends').length, 1, r.out); assert.match(lines('ends')[0], /three weeks after the picture: 2 cards .*It fails nothing/); });
await t.check('what is over, moves on or changes by itself is left alone', () => { assert.deepEqual(lines('fine'), [], r.out); assert.deepEqual((t.record('fine').lapsed || []).concat(t.record('fine').later || []), []); });
await t.check('no answer on a later day: told as not asked, never a fault', () => { const x = t.record('refused'); assert.deepEqual([x.lapsed, x.later], [undefined, undefined]); assert.equal(x.notes.filter((n) => /^ours was not asked for .*service-of-.* did not answer/.test(n)).length, 2, JSON.stringify(x.notes)); assert.match(t.get('stardust/replica/gates/check/summary.md'), /ours was not asked for/); });
await t.check('a page whose code asks for no day is not opened again; nobody asks the live page', () => { const was = t.loads.live; assert.deepEqual([...new Set(t.steps('later days').filter((x) => x.slug).map((x) => x.slug))].sort(), slugs.filter((s) => s !== 'plain').sort()); assert.equal(t.loads.live, was); });
await t.check('repaired, the page passes without a look at the live page', async () => { t.put('lists/open.json', sheet(['Mill', 'Castle'].flatMap((p) => Array.from({ length: 30 }, (_, i) => row(p, iso(i), '', p === 'Mill' ? 'Open today' : 'Closed now'))))); t.put('blocks/cards/cards.js', `${js}\n`); r = await t.run(); assert.equal(t.record('gone').pass, true, t.record('gone').reasons.join()); assert.equal(t.record('gone').lapsed, undefined); assert.deepEqual(lines('gone'), []); assert.deepEqual(t.steps('second look').filter((x) => /gone|last/.test(x.slug)), []); });
await t.check('with the answer the page passes, and the report says on whose word', () => { assert.equal(t.record('last').pass, true, t.record('last').reasons.join()); const { nothing } = forClose(JSON.parse(t.get('stardust/replica/gates/check/summary.json')).rows); assert.equal(nothing.length, 1); assert.equal(nothing[0].ends, true); assert.match(nothing[0].text, /Last day \/ ’today’ in cards ends by itself on the live page too, by the run's own reading of the script: the label ends with the last day \(theirs\.js, character \d+\)/); });
await t.end();
