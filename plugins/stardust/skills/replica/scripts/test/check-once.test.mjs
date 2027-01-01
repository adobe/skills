#!/usr/bin/env node
// skills/replica/scripts/test/check-once.test.mjs — the quick check without a browser: arguments, the visible-text
// comparison (split markup, short strings, repeated and self-varying strings), one width's verdict, the page row
// update-coverage reads, which failures get the detailed probes, the deadline hint, --help in an empty directory.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gateRowVerdict } from '../../../rollout/scripts/lib.mjs';
import { alikeLine, docFile, noTimeLine, heightsAnyway, finalLine, finalNow, OWED, textRead, changing, contentProblems, embedKey, embedNotes, embedProblems, filmNotes, filmProblems, firstOfTypes, fittedRules, formatSummary, freezeHintSeconds, freezeOrder, haystack, hintSeconds, judgeOrder, lateFiles, smoothingProblems, entranceProblems, stillInWork, dueAgain, nothingLeft, roundsOf, linkKey, liveSite, ownPart, signsDropped, lookAgain, needsLook, openNotes, pictured, lostAgain, lostPicture, lostText, missingText, notLive, notServed, owe, pagesToCheck, pageRow, parseArgs, pickDetails, recheckDecision, refusedLines, roundsUsed, sameFilm, unmoved, unmovedLines, verdict, seedReference, stillFailing, whole, shows, waitsFor, withActions, widthResult, WIDTHS } from '../check-once.mjs';
import { repairsOf } from '../../../dynamics/scripts/used.mjs';
import { UNUSED } from '../actions-compare.mjs';
import { heightLine, stepsOff } from '../drift.mjs';
import * as gateAll from '../gate-all.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'check-once.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').join('\n  ')}`); } };
const item = (text, y = 0, kind = 'text', state = 'visible') => ({ kind, state, text, y, h: 20 });
const ok = { pass: true, alignedPct: 0.4, pct: 3, heightDelta: 2, reasons: [] };
const read = { overflow: 0, missing: [] };

check('parseArgs: five widths and 1 % by default; bad values are refused', () => {
  const o = parseArgs(['--only', 'a, b'], {}); assert.deepEqual(o.widths, WIDTHS); assert.deepEqual(WIDTHS, [360, 768, 1024, 1440, 2560]); assert.deepEqual([parseArgs(['recheck', 'a', '--width', '768'], {}).slug, parseArgs(['recheck', 'a', '--width', '768'], {}).width], ['a', 768]); assert.equal(o.threshold, 1); assert.deepEqual(o.only, ['a', 'b']);
  assert.equal(parseArgs(['freeze'], {}).cmd, 'freeze');
  for (const bad of [['--widths', 'x'], ['--nope'], ['--only'], ['recheck', 'a'], ['recheck', '--width', '360'], ['accept', 'a', '--width', '360', '--reason', 'x'], ['--reason', 'x'], ['--stage', 'live']]) assert.throws(() => parseArgs(bad, {}));
});
check('pictured: the words of a drawing made of elements are part of a picture; its name is asked for. Content called a picture by mistake is not', () => {
  const at = (text, n, kind = 'text', state = 'visible') => ({ ...item(text, 40, kind, state), n }); const page = (text, alts = []) => ({ text: [text, ...alts].join('\n'), links: [], alts, url: 'https://b.example/' });
  const card = (attrs, ...more) => ['body', null, 1, ['p', null, 2, 'Pay by card'], ['div', { role: 'img', ...attrs }, 3, ['div', null, 4, 'Card number'], ['span', null, 5, '4242'], ['a', { href: '/x' }, 6, 'shop.example'], ...more], ['b', { id: 'n' }, 9, 'A card form']];
  const items = [at('Pay by card', 2), at('Card number', 4), at('4242', 5), at('shop.example', 6, 'link')]; const side = (dom) => ({ url: 'https://a.example/', items: pictured(items, dom), full: [] });
  const all = (live, p) => [...missingText(live.items, p.text), ...contentProblems(live, p)].map((x) => `${x.kind} ${x.text}`);
  for (const named of [{ 'aria-label': 'A card form' }, { 'aria-labelledby': 'n' }]) {
    const live = side(card(named)); assert.deepEqual(all(live, page('Pay by card shop.example', ['A card form'])), []);
    assert.deepEqual(all(live, page('Pay by card shop.example')), ['alt A card form']); assert.deepEqual(all(live, page('Pay by card', ['A card form'])), ['link shop.example']); assert.deepEqual(all(live, page('shop.example', ['A card form'])), ['text Pay by card']);
  }
  const p = page('Pay by card shop.example', ['A card form']); const both = ['text Card number', 'text 4242'];
  assert.deepEqual(all(side(card({})), p), both); for (const real of ['h2', 'p', 'label', 'table', 'blockquote', 'figcaption']) assert.deepEqual(all(side(card({ 'aria-label': 'A card form' }, [real, null, 7, 'x'])), p), both, real); assert.deepEqual(all(side(card({ 'aria-label': 'A card form' }, ['div', null, 7, ['input', null, 8]])), p), both);
});
check('whole: a superscript inside a text is given back, so a build that keeps it passes and one that drops it does not', () => {
  const dom = ['body', null, 1, ['ul', null, 2, ['li', null, 3, ['span', null, 4, 'Town hall: Monday 26', ['sup', null, 5, 'th'], ' March 2025']]], ['p', null, 6, 'Plain ', ['b', null, 7, 'text']]];
  const items = whole([item('Town hall: Monday 26 March 2025'), item('Plain')], dom);
  assert.deepEqual(items.map((i) => i.text), ['Town hall: Monday 26th March 2025', 'Plain']);
  assert.deepEqual(missingText(items, 'Town hall: Monday 26th March 2025 Plain text'), []);
  assert.equal(missingText(items, 'Town hall Plain text').length, 1);
  const live = { url: 'https://a.example/', items, full: items }; const page = (text) => ({ text, links: [], alts: [], url: 'https://b.example/' });
  assert.deepEqual(contentProblems(live, page('Town hall: Monday 26th March 2025 Plain text')), []);
  assert.equal(contentProblems(live, page('Town hall: Monday 26 March 2025 Plain text')).length, 1);
  const long = 'The last public meeting will take place in the town on Tuesday 20'; const p = ['p', null, 1, long, ['sup', null, 2, 'th'], ' May with an open day'];
  assert.equal(whole([item(long)], p)[0].text, `${long}th May with an open day`);
});
check('whole: a sentence with a link or a bold part inside is found as the page says it, and is missing when one of its words is', () => {
  const dom = ['body', null, 1, ['p', null, 2, 'Take ', ['a', null, 3, 'one'], ' brand, Acme.'], ['p', null, 4, 'Go to “', ['b', null, 5, 'My idea'], ',” and click “', ['b', null, 6, 'S'], 'tart.”'], ['div', null, 7, 'Prices', ['p', null, 8, 'Free']]];
  const items = whole([item('Take brand, Acme.'), item('Go to “ ,” and click “ tart.”'), item('Prices')], dom); const live = { url: 'https://a.example/', items, full: items }; const page = (text) => ({ text, links: [], alts: [], url: 'https://b.example/' });
  const said = (text) => [missingText(items, text).map((x) => x.text), contentProblems(live, page(text)).map((x) => x.text)];
  assert.deepEqual(items.map((i) => i.said), [['takeonebrandacme'], ['gotomyideaandclickstart'], undefined]); assert.deepEqual(said('Take one brand, Acme. Go to “My idea,” and click “Start.” Prices Free'), [[], []]);
  assert.deepEqual(missingText([...items, item('one', 0, 'link')], 'Take brand, Acme. Go to “My idea,” and click “Start.” Prices Free').map((x) => x.text), ['one'], 'the linked word is gone: the link itself says it');
  assert.deepEqual(said('Take one, Acme. Go to “My idea,” and click “Start.” Prices Free')[0], ['Take brand, Acme.'], 'a word of the sentence is gone'); assert.deepEqual(said('Take one brand, Acme. Go to “My idea,” and “Start.” Prices Free')[0], ['Go to “ ,” and click “ tart.”']);
});
check('embeds: a value that is new in every load does not count, nor the address of the page; a badge at the edge is a note, a visible embed that is missing still fails', () => {
  const at = (cb, more = {}) => ({ src: `https://check.example/frame?k=abcdefgh1234&cb=${cb}&co=${Buffer.from(`https://${more.on || 'live.example'}:443`).toString('base64').replace(/=/g, '.')}`, ...(more.aside ? { aside: true } : {}) });
  const loads = ['aaaaaaaa1', 'bbbbbbbb2', 'cccccccc3'].map((x) => [at(x)]); const how = { changes: changing(loads), own: ['live.example:443', 'live.example', 'new.example'] };
  assert.deepEqual([...how.changes], ['check.example/frame cb']); assert.deepEqual([...changing(loads.slice(1))], [], 'two loads prove nothing'); assert.deepEqual([...changing([[at('a1'), at('b2'), at('c3')]])], [], 'three on one page are no three loads');
  assert.deepEqual(embedProblems([at('dddddddd4')], [at('eeeeeeee5', { on: 'new.example' })], how), []); assert.equal(embedProblems([at('dddddddd4')], [], how).length, 1, 'visible and missing'); assert.equal(embedProblems([at('dddddddd4')], [{ src: 'https://check.example/frame?k=zzzzzzzz9999' }], how).length, 2, 'another key');
  assert.deepEqual(embedProblems([at('d', { aside: true })], [], how), []); assert.match(embedNotes([at('d', { aside: true })], [], how)[0], /^not rebuilt: check\.example\/frame, a badge/); assert.deepEqual(embedNotes([at('d')], [], how), []);
  assert.match(formatSummary({ _provenance: { widths: [360], stage: 's', threshold: 1 }, totals: { pass: 1, pages: 1 }, rows: [{ slug: 'p', pass: true, reasons: [], widths: { 360: { pass: true, pct: 0, notes: ['not rebuilt: x'] } } }] }), /Note, fails nothing: p: not rebuilt: x/);
});
check('embedProblems: the same film or form passes however it is shown; another one, or none, does not', () => {
  const yt = (id, q = '') => ({ src: `https://www.youtube.com/embed/${id}?rel=0${q}` }); const form = (id) => ({ src: `https://forms.example/r.aspx?id=${id}&embed=true` });
  assert.equal(embedKey(yt('abc', '&vq=hd1080').src), embedKey('https://www.youtube-nocookie.com/embed/abc')); assert.equal(embedKey(yt('abc', '&si=SCLLKXzN6jL5VzUz').src), embedKey(yt('abc').src));
  assert.deepEqual(embedProblems([yt('abc', '&vq=hd1080'), form('UrAD7tHjH0m5')], [form('UrAD7tHjH0m5'), yt('abc')]), []);
  assert.deepEqual(embedProblems([yt('abc')], [yt('xyz')]).map((p) => p.text), ['youtube.com/embed/abc is missing', 'youtube.com/embed/xyz is not on the live page']); assert.equal(embedProblems([form('UrAD7tHjH0m5')], [form('UrAD7tHjH0m6')]).length, 2);
  assert.equal(embedProblems([yt('abc'), yt('abc')], [yt('abc')]).length, 1); assert.equal(embedProblems([yt('abc')], undefined).length, 1);
  assert.deepEqual(embedProblems(undefined, undefined), []); assert.equal(embedProblems(undefined, [yt('abc')]).length, 1);
});
check('invisible characters: they do not split a word for the check, and a page that adds them fails', () => {
  const live = { url: 'https://a.example/', items: [item('Monday 26th March')], full: [item('Monday 26th March')] }; const page = (text) => ({ text, links: [], alts: [], url: 'https://b.example/' });
  assert.deepEqual(missingText(live.items, 'Monday 26\u2060th March'), []);
  assert.deepEqual(contentProblems(live, page('Monday 26\u2060th March')).map((p) => p.kind), ['invisible']);
  assert.deepEqual(contentProblems(live, page('Monday 26th March\n\u200b\n\u200b\nEnd')), [], 'an empty line');
  const same = [item('Monday 26\u200bth March')]; assert.deepEqual(contentProblems({ ...live, items: same, full: same }, page('Monday 26\u200bth March')), []);
});
check('fittedRules: a range a few px around a gate width, or that width alone; ordinary breakpoints are not', () => {
  const f = (q) => fittedRules(`a{}\n@media ${q} { a{} }`).map((x) => [x.line, x.width]);
  for (const q of ['(width >= 1020px) and (width <= 1030px)', '(min-width: 1024px) and (max-width: 1024px)', '(width: 1024px)', '(width = 1024px)', '(1020px <= width <= 1030px)', 'print, (min-width:1020px) and (max-width:1030px)']) assert.deepEqual(f(q), [[2, 1024]], q);
  for (const q of ['(width >= 992px)', '(max-width: 1024px)', '(min-width: 768px) and (max-width: 991px)', '(min-width: 992px) and (max-width: 1024px)', '(width >= 1200px) and (width <= 1210px)', '(prefers-reduced-motion: reduce)']) assert.deepEqual(f(q), [], q);
});
check('shows: markup may split a string, a short one must match a whole word', () => {
  const h = haystack('Our tours\nBuy now for $ 5 only\nFrenchman');
  assert.ok(shows(h, 'our TOURS')); assert.ok(shows(h, 'Buy now for only')); assert.ok(shows(haystack('Reserve yourtable today'), 'reserve your table'));
  assert.ok(!shows(h, 'French')); assert.ok(!shows(h, 'Contact our team in Rome'));
});
check('missingText: names what is gone once; hidden, self-varying and accepted strings do not count', () => {
  const items = [item('English'), item('English', 900), item('Hello'), item('Off screen', 0, 'text', 'hidden'), item('12 seats left', 500), item('Today: Monday', 50), item('photo', 0, 'image')];
  assert.deepEqual(missingText(items, 'hello', { variable: [{ y: 490, h: 40 }], allow: ['today: monday'] }).map((m) => m.text), ['English']);
});
check('height: a page that passes says where it has 12 px too much or too little; that fails nothing, and is printed only where the page or its block is changed anyway', () => {
  const px = { aligned: { used: true, steps: [{ y: 672, shift: 22 }, { y: 900, shift: -11 }, { y: 3165, shift: -16 }] } }; const steps = stepsOff(px); assert.deepEqual(steps, [[672, 22], [3165, -16]]); for (const x of [null, {}, { aligned: { used: false, steps: px.aligned.steps } }]) assert.deepEqual(stepsOff(x), []);
  const now = widthResult({ pass: true, pct: 0.4 }, { overflow: 0, missing: [], content: [], steps }); assert.equal(now.pass, true); assert.deepEqual(now.steps, steps); assert.equal('steps' in widthResult({ pass: true, pct: 0 }, { overflow: 0, missing: [], content: [], steps: [] }), false);
  const row = (slug, pass, widths) => ({ slug, pass, reasons: [], widths }); const about = row('about', true, { 360: now, 768: { pass: true } }); const said = 'about: 360: 22 px too much at y 672, 16 px too little at y 3165'; assert.equal(heightLine('about', about.widths), said); assert.equal(heightLine('a', { 360: { pass: false, steps } }), null); assert.equal(heightLine('a', { 360: { pass: false, reasons: ['pixel 1.7% > 1%'], steps } }), null); assert.match(heightLine('a', { 360: { pass: false, reasons: ['action "Menu" does nothing'], steps } }), /^a: 360: 22 px too much/);
  const blocks = { about: ['cards'], news: ['news'], faq: ['cards'] }; const of = (s) => blocks[s]; const bad = (s) => row(s, false, { 360: { pass: false } });
  assert.deepEqual(heightsAnyway([about], of), []); assert.deepEqual(heightsAnyway([about, bad('news')], of), []); assert.deepEqual(heightsAnyway([about, bad('faq')], of), [said]); assert.deepEqual(heightsAnyway([{ ...about, pass: false }], of), [said]);
  const text = formatSummary({ _provenance: { widths: [360], stage: 's', threshold: 1 }, totals: { pass: 1, pages: 1 }, rows: [{ ...about, pct: 0.4 }] }); assert.match(text, /^Height, fails nothing: about: 360: 22 px too much at y 672/m); assert.ok(!/NOW|NEXT/.test(text));
});
check('widthResult: pixels, overflow and text each fail it; an unread page or a missing row is an error, never a pass', () => {
  assert.equal(widthResult(ok, read).pass, true); assert.equal(widthResult(ok, read).pct, 0.4);
  assert.equal(widthResult(ok, { overflow: 4, missing: [] }).pass, true); assert.equal(widthResult(ok, { overflow: 5, missing: [] }).pass, false);
  assert.match(widthResult(ok, { overflow: 0, missing: [item('English')] }).reasons[0], /missing text 1: "English"/);
  assert.equal(widthResult({ ...ok, pass: false, reasons: ['aligned 2 %'] }, read).pass, false);
  for (const r of [widthResult(ok, { error: 'timeout' }), widthResult(ok, null), widthResult(null, read), widthResult({ error: 'missing capture', pct: null }, read)]) { assert.equal(r.pass, false); assert.ok(r.error); }
  assert.equal(widthResult({ ...ok, pass: false, passWithOverride: true, override: { reason: 'live ad' } }, read).pass, false, 'an override written by hand never passes a page');
  assert.match(widthResult(ok, { ...read, handMask: true }).reasons[0], /masks\.json/, 'nor does a mask written by hand');
});
check('recheckDecision: only what the live page itself changes is excused', () => {
  const a = (o) => ({ stable: true, variable: [], ...o }); const reg = (y, h) => ({ y, h, pct: 5 });
  assert.equal(recheckDecision(a({})).action, 'same', 'nothing moved on the live page: the build is wrong');
  assert.equal(recheckDecision(a({ stable: false, variable: [reg(0, 9)] })).action, 'replace');
  assert.equal(recheckDecision(a({}), { gone: ['12 seats left'] }).action, 'text');
  const m = recheckDecision(a({ variable: [reg(100, 50)] }), { variable: [reg(140, 40), reg(500, 20)], height: 510 }); assert.equal(m.action, 'mask');
  assert.deepEqual(m.variable, [reg(100, 80), reg(500, 10)], 'overlapping rows merge, the known ones stay, nothing past the page end');
  assert.equal(recheckDecision(a({ variable: [reg(700, 10)] }), { variable: [reg(500, 20)] }).action, 'mask');
  assert.equal(recheckDecision(a({ variable: [reg(505, 10)] }), { variable: [reg(500, 20)] }).action, 'same', 'rows already masked excuse nothing new');
});
check('cut-off text: how much nobody can get to, from a new finding and from a snapshot that did not measure it; the live page may cut the same', () => {
  assert.deepEqual(lostText({ kind: 'TEXT X-CUT', cut: 130, clipper: 'main', lost: { x: 130, y: 0 } }), { x: 130, y: 0, all: false }); assert.deepEqual(lostText({ kind: 'TEXT X-CUT', cut: 130, clipper: null }), { x: 0, y: 0 }); assert.equal(lostText({ kind: 'TEXT X-CUT', cut: 30, clipper: 'div.x' }).x, 30); assert.deepEqual(lostText({ kind: 'TEXT COLLAPSED', lost: { x: 0, y: 24 } }), { x: 0, y: 0 });
  const live = { url: 'https://live.example/a', items: [{ kind: 'text', state: 'visible', text: 'Write to us at hello@example.com', x: 0, y: 10, w: 100, h: 20 }], full: [], cuts: [] }; const page = (cuts) => ({ url: 'https://b.example/a', text: 'Write to us at hello@example.com', links: [], alts: [], cuts });
  const f = { kind: 'TEXT X-CUT', text: 'hello@example.com', clipper: 'main', lost: { x: 49, y: 0 }, lineH: 24, lines: 1 }; const kinds = (l, c) => contentProblems(l, page(c)).map((x) => `${x.kind} ${x.px}`);
  assert.deepEqual(kinds(live, [f]), ['cut 49 px at the side']); assert.deepEqual(kinds({ ...live, cuts: [f] }, [f]), []); assert.deepEqual(kinds({ ...live, cuts: [{ ...f, lost: { x: 10, y: 0 } }] }, [f]), ['cut 49 px at the side']);
  assert.deepEqual(kinds(live, [{ ...f, lost: { x: 2, y: 0 } }]), []); assert.deepEqual(kinds(live, [{ ...f, text: 'a text the live page does not show' }]), []); assert.deepEqual(kinds(live, [{ ...f, kind: 'TEXT CLIPPED', lost: { x: 0, y: 4 } }]), []); assert.deepEqual(kinds(live, [{ ...f, kind: 'TEXT CLIPPED', lost: { x: 0, y: 12 } }]), ['cut 12 px in height']);
});
check('owed actions: no pass, no failure, no round; a fault beside them hides them; their use decides', () => {
  const good = { pass: true, pct: 0.1, pixelPass: true, look: 'a', reasons: [] }; const owed = owe(good); const row = (...rs) => pageRow({ slug: 'a', build: 'b', widths: Object.fromEntries(rs.map((r, i) => [[1440, 768][i], r])) });
  assert.equal(owed.pass, false); assert.equal(row(owed, good).pass, false); assert.equal(row(owed, good).owed, true); assert.deepEqual(row(owed, good).reasons, [`1440: ${OWED}`]); assert.equal(gateRowVerdict(row(owed, good)), false);
  const both = row(owed, { ...good, pass: false, pixelPass: false, reasons: ['pixel 3 %'] }); assert.equal(both.owed, undefined); assert.deepEqual(both.reasons, ['768: pixel 3 %']);
  assert.equal(lookAgain(owed), false); assert.equal(roundsUsed(null, owed), 0); assert.equal(roundsUsed({ pass: false, fails: 2, look: 'x' }, owed), 2); assert.equal(waitsFor({ widths: { 1440: owed }, inputs: 'x' }, { fresh: true, inputs: 'y' }), 'routine');
  const p = { control: ['Menu'], what: 'does nothing' }; const bad = withActions(owed, { key: 'k', problems: [p] }); assert.equal(bad.pass, false); assert.equal(bad.owed, undefined); assert.equal(roundsUsed(owed, bad), 1); assert.equal(lookAgain(bad), true); assert.equal(withActions(owed, { key: 'k', problems: [] }).pass, true);
  const none = withActions(owed, { error: 'no answer' }); assert.equal(none.pass, false); assert.equal(none.error, 'no answer'); assert.equal(roundsUsed(owed, none), 0);
});
check('roundsUsed: a failed check of a changed page, not an error or an unchanged page', () => {
  const old = { pass: false, fails: 2, look: 'a' }; const bad = { pass: false, look: 'b', reasons: ['pixel 3 %'] };
  assert.equal(roundsUsed(null, bad), 1); assert.equal(roundsUsed(old, bad), 3); assert.equal(roundsUsed(old, { ...bad, look: 'a' }), 2); assert.equal(roundsUsed(old, { ...bad, error: 'not read' }), 2); assert.equal(roundsUsed(old, { pass: true, reasons: [] }), 0);
});
check('lostPicture: the machine lost it, not an answer of the host; such a width is no pass and, the first time, no round and no failure of the page', () => {
  for (const x of ['[gate-all] TIMEOUT', 'page.goto: Timeout 45000ms exceeded.', 'page.screenshot: Target page, context or browser has been closed', 'page.evaluate: Target crashed', 'exit null', 'spawn EAGAIN']) assert.ok(lostPicture(x), x);
  assert.match(lostPicture('stitch exit null: [gate-all] TIMEOUT'), /not done in time/); assert.match(lostPicture('stitch exit null: '), /browser died/);
  for (const x of [null, undefined, '', 'HTTP 404', 'origin blocked: Access Denied', 'exit 1', 'http://x.test/timeout-guide answers 500']) assert.equal(lostPicture(x), null, String(x));
  const r = widthResult({ error: 'not judged: its picture was not done in time', pct: null, lost: 'its picture was not done in time' }, read); assert.equal(r.pass, false); assert.ok(r.lost); assert.equal(lookAgain(r), false); assert.equal(roundsUsed({ pass: false, fails: 2, look: 'x' }, r), 2); assert.equal(roundsUsed(null, r), 0);
  // the next check, the page unchanged: a round like any other, each time; changed: the count starts again
  const one = lostAgain(null, r, true); assert.equal(one.lostChecks, 1); assert.equal(roundsUsed(null, one), 0); const two = lostAgain(one, r, true); assert.equal(two.error, undefined); assert.match(two.reasons[0], /not done in time in 2 checks in a row.*a script of the page that never ends/); assert.equal(roundsUsed(one, two), 1); assert.equal(lookAgain(two), false);
  const three = lostAgain({ ...two, fails: 1 }, r, true); assert.equal(roundsUsed({ ...two, fails: 1 }, three), 2); const changed = lostAgain({ ...two, fails: 1 }, r, false); assert.equal(changed.lostChecks, 1); assert.equal(roundsUsed({ ...two, fails: 1 }, changed), 1);
  const row = (...ws) => pageRow({ slug: 'a', widths: Object.fromEntries(ws.map((w, i) => [360 + i, w])) }); assert.equal(row({ ...ok }, r).lost, true); assert.equal(row({ ...ok }, r).pass, false); assert.equal(row(r, { pass: false, pct: 4, reasons: ['pixel 4% > 1%'] }).lost, undefined); // beside a real failure the page has failed
});
check('roundsOf: what the record counts; an older record by its failed rounds', () => { assert.equal(roundsOf({}), 0); assert.equal(roundsOf({ rounds: 2, widths: { 360: { fails: 1 } } }), 2); assert.equal(roundsOf({ widths: { 360: { fails: 1 }, 768: { fails: 2 } } }), 2); });
check('waitsFor: a failure counts as fixed only when it was measured and the page changed since', () => {
  const bad = { pass: false, pct: 3 }; const ok = { pass: true, pct: 0.1 }; const go = (widths, was, now, fresh = true) => waitsFor(widths && { widths, inputs: was }, { fresh, inputs: now });
  assert.equal(go(null, null, 'a'), 'never'); assert.equal(go({}, null, 'a'), 'never'); assert.equal(go({ 360: ok, 768: bad }, 'a', 'b'), 'fixed'); assert.equal(go({ 360: bad }, 'a', 'a'), 'routine'); assert.equal(go({ 360: ok }, 'a', 'b'), 'routine');
  assert.equal(go({ 360: { pass: false, pct: null, error: 'not read' } }, 'a', 'b'), 'routine'); assert.equal(go({ 360: bad }, undefined, 'b'), 'fixed', 'a record without its inputs'); assert.equal(go({ 360: ok }, 'a', 'a', false), 'known');
});
check('judgeOrder: the home page, then fixed and never judged pages in turn, then the rest; a page that fails again and again holds nobody up', () => {
  const n = (k, kind, more = {}) => ({ slug: k, kind, home: false, failed: kind === 'fixed', at: '', ...more }); const never = [...'abcdefgh'].map((k) => n(k, 'never'));
  assert.deepEqual(judgeOrder([...never, n('home', 'fixed', { home: true, at: '9' })]).slice(0, 2), ['home', 'a'], 'every type has a result: the fixed home page does not wait for the others');
  const o = { opens: true }; const mixed = [n('x', 'fixed', { at: '3' }), n('a', 'never'), n('b', 'never', o), n('c', 'never', o), n('e', 'routine', { ...o, failed: true })];
  assert.deepEqual(judgeOrder([...mixed, n('home', 'fixed', { home: true })]), ['home', 'b', 'c', 'e', 'x', 'a'], 'the first page of every type before any second round but the home page\'s');
  assert.deepEqual(judgeOrder([...mixed, n('home', 'never', { home: true, opens: true })]), ['home', 'b', 'c', 'e', 'x', 'a'], 'a home page never judged goes first'); assert.deepEqual(judgeOrder([n('y', 'fixed', { late: true }), n('home', 'fixed', { home: true, late: true }), n('r', 'routine'), ...mixed]), ['home', 'b', 'c', 'e', 'x', 'a', 'y', 'r'], 'a third round waits for every page never judged, but not that of the home page'); assert.deepEqual(judgeOrder([...mixed, n('home', 'routine', { home: true })]), ['b', 'c', 'e', 'home', 'x', 'a']);
  assert.deepEqual(judgeOrder([n('old', 'routine', { at: '1' }), n('x', 'fixed', { at: '5' }), n('y', 'fixed', { at: '3' }), ...never.slice(0, 3), n('known', 'known', { at: '2' }), n('older', 'routine', { at: '0' })]), ['known', 'y', 'a', 'x', 'b', 'c', 'older', 'old']);
  assert.deepEqual(judgeOrder([...never.slice(0, 2), n('home', 'routine', { home: true, failed: true })]), ['a', 'b', 'home'], 'a home page that failed and did not change'); assert.deepEqual(judgeOrder([...never.slice(0, 2), n('home', 'routine', { home: true })]), ['home', 'a', 'b']); assert.deepEqual(judgeOrder([...never.slice(0, 2), n('home', 'never', { home: true })]), ['home', 'a', 'b']);
  // five checks, each stopped after four pages; one page is changed and fails every time, twelve were never judged
  const at = new Map(); const left = new Set([...'abcdefghijkl']); for (let i = 1; i <= 5; i += 1) for (const s of judgeOrder([n('bad', 'fixed', { at: `${at.get('bad') || 0}` }), n('home', 'fixed', { home: true }), ...[...left].map((k) => n(k, 'never'))]).slice(0, 4)) { left.delete(s); at.set(s, i); }
  assert.equal(left.size, 2, 'two new ones at every check');
});
check('firstOfTypes: one page of every type without a result, where its document and its live pictures are here', () => {
  const p = (slug, type, more = {}) => ({ slug, type, asked: false, built: true, live: true, measured: false, tried: false, busy: false, ...more }); const home = p('index', 'home', { asked: true, measured: true, tried: true });
  const go = (...l) => { const x = firstOfTypes([home, ...l]); return [x.first.join(' '), x.wait.map((w) => `${w.type}: ${w.why}`).join('; ')]; };
  assert.deepEqual(go(p('a1', 'article'), p('a2', 'article'), p('t', 'tool')), ['a1 t', '']); assert.deepEqual(go(), ['', ''], 'one page'); assert.deepEqual(go(p('a1', 'article'), p('a2', 'article', { measured: true })), ['', ''], 'every type has a result');
  assert.deepEqual(go(p('a1', 'article', { built: false }), p('a2', 'article'), p('t', 'tool', { built: false }), p('c', 'contact', { live: false })), ['a2', 'tool: not built yet; contact: no live pictures yet']);
  assert.deepEqual(go(p('a1', 'article'), p('a2', 'article', { asked: true })), ['a2', ''], 'one that is judged anyway'); assert.deepEqual(go(p('a1', 'article', { tried: true, asked: true }), p('a2', 'article')), ['a2', ''], 'an error is no result'); assert.deepEqual(go(p('a1', 'article', { tried: true })), ['a1', '']);
  assert.deepEqual(go(p('a1', 'article', { busy: true }), p('a2', 'article')), ['', ''], 'another check judges one now'); assert.deepEqual(go(p('x', ''), p('y', '')), ['x', ''], 'pages without a type count as one');
});
check('verdict: each check leaves what a page was, is and why; nothing where nothing changed', () => {
  const p = (inputs, r, more = {}) => ({ slug: 'a', inputs, rounds: 2, widths: { 360: { pass: true, pct: 0.2, reasons: [] }, 1440: r }, ...more }); const ok = p('x', { pass: true, pct: 0.3, reasons: [] }); const bad = p('y', { pass: false, pct: 0.4, reasons: ['film: a.mp4 is another', 'x'.repeat(400), ...Array(12).fill('').map((_, i) => `r${i}`)] });
  assert.equal(verdict(ok, ok), null); assert.equal(verdict({}, { slug: 'a', widths: {} }), null); const v = verdict(ok, bad); assert.deepEqual([v.is, v.was, v.changed, v.round, v.pct, v.why.length, v.more], ['fail', 'pass', true, 2, { 360: 0.2, 1440: 0.4 }, 12, 2]); assert.match(v.why[0], /film: a\.mp4/); assert.ok(v.why[1].length <= 200);
  assert.equal(verdict({ slug: 'a' }, ok).was, null); assert.equal(verdict({ ...ok, inputs: 'y' }, bad).changed, false, 'it fails and nothing of it changed: that is told too'); assert.deepEqual([verdict({ ...ok, inputs: 'w' }, ok).is, verdict({ ...ok, inputs: 'w' }, ok).why], ['pass', undefined]);
});
check('unmoved: what two repairs did not move is named; not what got smaller, went, or was judged without a change', () => {
  const v = (changed, ...why) => ({ slug: 'a', step: 'verdict', changed, why }); const px = (n) => `2560: pixel aligned ${n}% > 1%`; const action = '360, 1440: action "Reviews" missing';
  assert.deepEqual(unmoved([v(true, px(3.3), action), v(true, px(3.2), action), v(true, px(3.25), action, 'new')]), [px(3.25), action]); assert.deepEqual(unmoved([v(true, px(3.3)), v(true, px(2.4)), v(true, px(1.2))]), []); assert.deepEqual(unmoved([v(true, action), v(true, action)]), []);
  assert.deepEqual(unmoved([v(true, action), v(false, action), v(true, action)]), []); assert.deepEqual(unmoved([v(true, action), v(true), v(true, action)]), []); assert.deepEqual(unmoved([v(true, '360, 768: missing text 2'), v(true, '360, 768: missing text 2'), v(true, '768: missing text 2')]), [], 'one width less');
  const log = [...Array(3).fill(JSON.stringify(v(true, action))), '{"step":"verdict","sl', '']; assert.match(unmovedLines([{ slug: 'a' }, { slug: 'b' }], log)[0], /^a: two repairs have not moved this: "360, 1440: action "Reviews" missing"\. [^\n]*The page stays failed$/); assert.equal(unmovedLines([{ slug: 'b' }], log).length, 0);
});
check('a service that does not serve our address: in its own words or by its answer; the line excuses nothing', () => {
  const says = (t, from = 'https://apps.reviews.example/bv.js') => notServed(t, from, 'main--a--b.example:80'); assert.ok(says('Reviews is not configured for the domain main--a--b.example.')); assert.ok(says('RefererNotAllowedMapError Your site URL to be authorized: https://main--a--b.example/x'));
  assert.equal(says('Reviews is not configured.'), null, 'it does not name us'); assert.equal(says('loaded for main--a--b.example'), null); assert.equal(says('not allowed for main--a--b.example', 'https://main--a--b.example:80/own.js'), null, 'our own file'); assert.equal(says('not allowed for main--a--b.example', ''), null);
  assert.equal(says("Access to fetch at 'https://x.example' from origin 'https://main--a--b.example' has been blocked by CORS policy: not allowed"), null);
  const w = (pass, ...hosts) => ({ pass, refusedBy: hosts.map((host) => ({ host, why: 'answers 403' })) }); const l = refusedLines([{ slug: 'a', url: 'https://www.source.example/a', widths: { 360: w(false, 'maps.example', 'source.example'), 768: w(false, 'maps.example'), 1440: w(true, 'chat.example') } }, { slug: 'b', widths: { 360: { pass: false } } }]);
  assert.equal(l.length, 1); assert.match(l[0], /^a: maps\.example does not serve this address, it answers 403\. The page stays failed.*everything else on the page is repaired and goes through the full check, after the pages that can pass \(the home page keeps its place within its first hour\)$/); assert.deepEqual(widthResult(null, { refusedBy: [{ host: 'x' }] }).refusedBy, [{ host: 'x' }]);
});
check('sameFilm: its address, its file or its running time and shape; unknown is not the same', () => {
  const f = (src, more = {}) => ({ src: `https://${src}`, seconds: null, size: null, bytes: null, ...more }); const t = { seconds: 15, size: [1920, 1080] };
  assert.equal(sameFilm(f('a.example/x/film.mp4'), f('www.a.example/x/film.mp4?v=2')), true); assert.equal(sameFilm(f('a.example/x.mp4', { bytes: 900 }), f('b.example/y.mp4', { bytes: 900 })), true); assert.equal(sameFilm(f('a.example/x.mp4', { ...t, bytes: 900 }), f('b.example/y.mp4', { seconds: 15.04, size: [1280, 720], bytes: 500 })), true, 'made smaller');
  const [lost, ours] = [f('live.example/a.mp4', { bytes: 3038 }), f('ours.example/m.mp4', { ...t, bytes: 14e6 })]; assert.equal(sameFilm(lost, ours), null, 'what did not load has a length too'); const box = { area: [0, 0, 360, 200], frame: null };
  assert.deepEqual(filmProblems([{ ...lost, ...box }], [{ ...ours, ...box }]), []); assert.match(filmNotes([lost], [ours])[0], /^film not compared: a\.mp4 did not load on the live page [^\n]*ours plays m\.mp4/); assert.deepEqual(filmNotes([ours], [ours]), []); assert.deepEqual(filmNotes([ours], [f('ours.example/n.mp4', { bytes: 5 })]), []);
  assert.match(filmProblems([{ ...lost, ...box }], [{ ...ours, area: [0, 90, 360, 90], frame: null }])[0].text, /another place or size/, 'its place counts all the same'); assert.match(filmProblems([{ ...ours, ...box }], [{ ...lost, ...box }])[0].text, /did not load, so nothing says/); assert.match(filmProblems([lost], [])[0].text, /does not play here/);
  for (const [x, y, same] of [[17.28, 17.18, true], [17.28, 17.38, true], [17.28, 17.17, false], [17.28, 17.39, false]]) assert.equal(sameFilm(f('a.example/x.mp4', { ...t, seconds: x, bytes: 900 }), f('b.example/y.mp4', { ...t, seconds: y, bytes: 500 })), same, `${x} and ${y} s: 0.1 s apart is the limit`);
  assert.equal(sameFilm(f('a.example/x.mp4', { ...t, bytes: 900 }), f('b.example/x.mp4', { ...t, seconds: 14, bytes: 500 })), false); assert.equal(sameFilm(f('a.example/x.mp4', t), f('b.example/y.mp4', { ...t, size: [1080, 1920] })), false); assert.equal(sameFilm(f('a.example/x.mp4', { bytes: 900 }), f('b.example/y.mp4', { bytes: 500 })), false); assert.equal(sameFilm(f('a.example/x.mp4'), f('b.example/x.mp4')), null);
});
check('filmProblems: the film, its place, its size and its fit; a few px and the page being a little higher are nothing', () => {
  const f = (src, area = [0, 0, 1440, 900], more = {}) => ({ src: `https://a.example/${src}`, seconds: null, size: null, bytes: null, area, frame: null, ...more }); const why = (l, b) => filmProblems(l, b, 7000).map((p) => p.text).join('; ');
  assert.deepEqual(filmProblems([], []), []); assert.deepEqual(filmProblems(undefined, []), []); assert.equal(why([f('x.mp4')], [f('x.mp4', [2, 40, 1436, 905])]), ''); assert.match(why([f('x.mp4')], [f('x.mp4', [0, 90, 1440, 900])]), /another place or size: 1440×900 at 0, 90/); assert.match(why([f('x.mp4')], [f('x.mp4', [0, 0, 1440, 860])]), /another place/);
  assert.match(why([f('x.mp4')], []), /x\.mp4 does not play here: put its file into the site's own media/); assert.match(why([], [f('x.mp4')]), /does not play on the live page/); assert.match(why([f('x.mp4')], [{ ...f('y.mp4'), src: 'https://b.example/y.mp4' }]), /did not load, so nothing says/); assert.match(why([f('x.mp4'), f('x.mp4', [0, 2000, 700, 400])], [f('x.mp4')]), /x\.mp4 does not play here/);
  const fit = (frame) => f('x.mp4', undefined, { frame }); assert.equal(why([fit([-80, 0, 1600, 900])], [fit([-80, 0, 1600, 900])]), ''); assert.match(why([fit([-80, 0, 1600, 900])], [fit([0, 45, 1440, 810])]), /cut or stretched differently/);
});
check('pagesToCheck: delivered pages as before; with a build host also the pages whose document is here; never an empty answer without a reason', () => {
  const at = (slug, more = {}) => ({ slug, url: `https://live.example/${slug}`, status: 'extracted', ...more }); const has = (u) => !/later/.test(u); const o = { only: null, edsHost: 'https://build.example', stage: 'published', state: 'state.json' };
  const go = (opt, pages, coverage = null) => { const x = pagesToCheck({ ...o, ...opt }, { state: pages && { pages }, coverage, gateAll, has }); return { ...x, pages: x.pages.map((p) => p.slug), urls: x.pages.map((p) => p.liveUrl) }; };
  let x = go({}, [at('a'), at('b'), at('later'), at('twin', { duplicateOf: 'a' })]); assert.deepEqual([x.pages, x.unrecorded, x.left, x.none], [['a', 'b'], ['a', 'b'], [{ slug: 'later', why: 'no document in content/ yet' }], null], 'no page marked deployed'); assert.deepEqual(x.urls, ['https://build.example/a', 'https://build.example/b']);
  const done = { status: 'deployed', liveUrl: 'https://build.example/a' }; x = go({}, [at('a', done), at('b')]); assert.deepEqual([x.pages, x.unrecorded], [['a', 'b'], ['b']], 'one is recorded, the other is not lost');
  x = go({}, [at('a', done), at('b', { ...done, liveUrl: 'https://build.example/b' })]); assert.deepEqual([x.pages, x.unrecorded, x.left, x.none], [['a', 'b'], [], [], null]);
  x = go({ edsHost: null }, [at('a', done), at('b')]); assert.deepEqual([x.pages, x.unrecorded, x.none], [['a'], [], null], 'no host: as before');
  assert.match(go({ edsHost: null }, [at('a')]).none, /none of the 1 page.*--eds-host/); assert.match(go({}, [at('later')]).none, /none of the 1 page.*content\//); assert.match(go({}, null).none, /state\.json lists no pages/); assert.match(go({ stage: 'prototype' }, [at('a')]).none, /has a prototype/);
  x = go({ only: ['a', 'zz'] }, [at('a')]); assert.deepEqual([x.pages, x.left], [['a'], [{ slug: 'zz', why: 'is not in state.json' }]]); assert.match(go({ only: ['zz'] }, [at('a')]).none, /^zz is not in state\.json$/); assert.match(go({ only: ['a'], edsHost: null }, [at('a')]).none, /^a is not recorded as delivered/);
});
check('pagesToCheck on real documents: capitals, an underscore, a folder index, both files: checked at the address of its own document, or named as not there', () => {
  const was = process.cwd(); const dir = mkdtempSync(join(tmpdir(), 'check-docs-')); process.chdir(dir);
  const doc = (...l) => l.forEach((f) => { mkdirSync(dirname(join('content', f)), { recursive: true }); writeFileSync(join('content', f), f); });
  const page = (path) => ({ slug: path.replace(/\W+/g, '-').replace(/^-|-$/g, ''), url: `https://live.example${path}`, status: 'extracted' }); const HOST = 'https://build.example';
  const go = (pages, coverage = null) => pagesToCheck({ only: null, edsHost: HOST, stage: 'published', state: 'state.json' }, { state: { pages }, coverage, gateAll, has: (u) => existsSync(docFile(u)) });
  const at = (x) => x.pages.map((p) => [p.liveUrl.replace(HOST, ''), docFile(p.liveUrl).replaceAll('\\', '/').toLowerCase()]);
  try {
    doc('news/story.html', 'Old/Spelling.html', 'about-us.html', 'folder/index.html', 'both.html', 'both/index.html', 'raw_name.html', 'cafe/menu.html', 'king-s-day.html');
    assert.deepEqual(at(go(['/caf%C3%A9/men%C3%BC', '/king%E2%80%99s-day'].map(page))), [['/cafe/menu', 'content/cafe/menu.html'], ['/king-s-day', 'content/king-s-day.html']], 'an accent and a sign, as the platform names them');
    const paths = ['/News/Story.html', '/Old/Spelling', '/about_us', '/folder/', '/both', '/raw_name', '/Nowhere']; const x = go(paths.map(page));
    assert.deepEqual(at(x), [['/news/story', 'content/news/story.html'], ['/old/spelling', 'content/old/spelling.html'], ['/about-us', 'content/about-us.html'], ['/folder/', 'content/folder/index.html'], ['/both', 'content/both.html']]);
    assert.deepEqual(x.left, ['raw-name', 'Nowhere'].map((slug) => ({ slug: slug === 'raw-name' ? 'raw_name' : slug, why: 'no document in content/ yet' })), 'not found is said, by name');
    assert.equal(x.pages.length + x.left.length, paths.length, 'none is missing without a word');
    assert.deepEqual(['/both/', '/both', '/', '/folder'].map((p) => docFile(`${HOST}${p}`)), ['content/both/index.html', 'content/both.html', 'content/index.html', 'content/folder/index.html'].map((f) => join(f)), 'the slash decides first');
    const saved = { pages: ['/both', '/both/'].map((p, i) => ({ slug: `s${i}`, path: p, source: { sourceUrl: `https://live.example${p}` }, delivery: { status: 'deployed', deployedUrl: `${HOST}${p}` } })) };
    assert.deepEqual(at(go([], saved)), [['/both', 'content/both.html'], ['/both/', 'content/both/index.html']], 'both delivered: each with its own document');
  } finally { process.chdir(was); rmSync(dir, { recursive: true, force: true }); }
});
check('stillFailing: one more check only where every failed width draws something else and its text is right', () => {
  const rows = { 360: { look: 'a' }, 768: { look: 'b' } }; const ok = { look: 'x', overflow: 0, missing: [], content: [] };
  assert.equal(stillFailing(rows, { 360: ok, 768: ok }), null); assert.match(stillFailing(rows, { 360: ok, 768: { ...ok, look: 'b' } }), /^768: it draws what it drew/); assert.match(stillFailing(rows, { 360: { ...ok, look: null }, 768: ok }), /^360: it draws/);
  assert.match(stillFailing(rows, { 360: { ...ok, content: [{ kind: 'cut', text: 'Read more' }] }, 768: ok }), /^360: text cut off: "Read more"/); assert.match(stillFailing(rows, { 360: { ...ok, overflow: 40 }, 768: ok }), /overflow/); assert.match(stillFailing(rows, { 360: { error: 'not read' } }), /not read/); assert.match(stillFailing(rows, { 360: ok }), /^768: not read/);
});
check('contentProblems: a changed word, a link elsewhere, a lost alt text, cut-off text; markup and own-host spelling are no difference', () => {
  const f = (role, text, href) => ({ role, text, href, srOnly: false }); const v = (kind, text, y = 0) => ({ kind, state: 'visible', text, y, h: 20 });
  const live = { url: 'https://www.x.test/a', full: [f('body', 'We run six high-quality villages in the UK'), f('body', 'Read our and call us today please'), f('cta', 'Find out more', 'https://www.x.test/News/One.html'), f('cta', 'On', '/a'), f('cta', 'Find out more', '/in-a-closed-menu')], items: [v('text', 'We run six high-quality villages in the UK'), v('text', 'Read our and call us today please'), { ...v('link', 'Find out more'), href: '/News/One.html' }, v('image', 'A red boat')] };
  const page = (o) => ({ url: 'https://main--x--y.aem.live/a', text: 'We run six high-quality villages in the UK Read our terms of use and call us today please Find out more', links: [{ text: 'Find out more', href: 'https://main--x--y.aem.live/news/one' }], alts: ['A red boat'], hidden: [], shown: [], ...o });
  assert.deepEqual(contentProblems(live, page({})), []);
  assert.deepEqual(contentProblems(live, page({ text: page({}).text.replace('six', 'five') })).map((p) => p.kind), ['words']);
  assert.deepEqual(contentProblems(live, page({ links: [{ text: 'Find out more', href: 'https://main--x--y.aem.live/news/two' }] })), [{ kind: 'link', text: 'Find out more', live: '/news/one', build: '/news/two' }]);
  assert.deepEqual(contentProblems(live, page({ alts: [] })).map((p) => p.kind), ['alt']); assert.deepEqual(contentProblems(live, page({ hidden: ['Find out more'] })).map((p) => p.kind), ['cut']);
  assert.deepEqual(contentProblems(live, page({ hidden: ['Find out more'], shown: ['Find out more'] })), [], 'a second, visible copy is enough');
  assert.deepEqual(contentProblems(live, page({ alts: [] }), { allow: ['A red boat'] }), []); assert.deepEqual(contentProblems(live, page({ alts: [] }), { variable: [{ y: 0, h: 50 }] }), []);
  assert.equal(linkKey('/', 'https://x.test/a', ['x.test']), ''); assert.equal(linkKey('mailto:A@x.test', 'https://x.test/'), 'mailto:a@x.test'); assert.equal(linkKey('https://www.y.test/B/index.html', 'https://x.test/'), 'y.test/b');
  assert.match(widthResult(ok, { ...read, content: [{ kind: 'link', text: 'Go', live: '/a', build: '/b' }] }).reasons[0], /link "Go" goes to \/b, on the live page to \/a/);
});
check('a link to a part of its own page is the same one, whatever the address of the page is on each side; one that leaves the page is not', () => {
  const live = { url: 'https://www.x.test/news/rehoming-now', full: [{ role: 'cta', text: 'Skip to main content', href: '#main', srOnly: false }], items: [{ kind: 'link', state: 'visible', text: 'Skip to main content', href: '#main', y: 0, h: 20 }] };
  const page = (href) => contentProblems(live, { url: 'https://main--x--y.aem.page/stories/rehoming', text: 'Skip to main content', links: [{ text: 'Skip to main content', href }], alts: [], hidden: [], shown: [] }).map((p) => p.build);
  assert.deepEqual(page('#content'), []); assert.deepEqual(page('https://main--x--y.aem.page/stories/rehoming#main'), []); assert.deepEqual(page('/stories/other#main'), ['/stories/other']); assert.deepEqual(page('/'), ['/']); assert.deepEqual(page('#'), ['/stories/rehoming']);
  assert.ok(ownPart('?a=1#x', 'https://x.test/b?a=1')); assert.ok(!ownPart('?a=2#x', 'https://x.test/b?a=1')); assert.ok(!ownPart('mailto:a@x.test', 'https://x.test/b'));
});
check('an address that ends in a sign is the one without it only where we redirect it or have its page; any other is a link elsewhere', () => {
  const at = 'https://www.x.test/news'; const moved = signsDropped([{ Source: '/news/open-day-2026.', Destination: '/news/open-day-2026' }, { Source: '/news/old.', Destination: '/news/new' }, { Source: '/News/Big', Destination: '/news/big' }], [{ url: 'https://www.x.test/news/our-dogs!', path: '/news/our-dogs' }], at);
  assert.deepEqual([...moved], [['/news/open-day-2026-', '/news/open-day-2026'], ['/news/our-dogs-', '/news/our-dogs']]);
  const says = (href, to, m = moved) => contentProblems({ url: at, moved: m, full: [{ role: 'cta', text: 'Read this story', href, srOnly: false }], items: [{ kind: 'link', state: 'visible', text: 'Read this story', href, y: 0, h: 20 }] }, { url: 'https://main--x--y.aem.page/news', text: 'Read this story', links: [{ text: 'Read this story', href: to }], alts: [], hidden: [], shown: [] }).length;
  const named = signsDropped([{ Source: '/caf%C3%A9', Destination: '/bar' }], [{ url: 'https://www.x.test/caf%C3%A9/men%C3%BC', path: '/cafe/menu' }, { url: 'https://www.x.test/stra%C3%9Fe', path: '/stra-e' }, { url: 'https://www.x.test/a', path: '/a' }], at);
  assert.equal(says('/café/menü', '/cafe/menu', named), 0); assert.equal(says('/caf%C3%A9/men%C3%BC', '/cafe/menu', named), 0); assert.equal(says('/stra%C3%9Fe', '/stra-e', named), 0); assert.equal(says('/caf%C3%A9/men%C3%BC', '/cafe', named), 1); assert.equal(says('/caf%C3%A9', '/bar', named), 1); assert.equal(named.size, 2);
  assert.equal(linkKey('/100%-wool', at, ['www.x.test']), '/100-wool', 'a bare % stops nothing');
  assert.equal(says('/news/open-day-2026.', '/news/open-day-2026'), 0); assert.equal(says('/news/our-dogs!', '/news/our-dogs'), 0); assert.equal(says('/news/nobody.', '/news/nobody'), 1); assert.equal(says('/news/open-day-2026.', '/news/open-day-2026', null), 1); assert.equal(says('/news/open-day-2026.', '/news'), 1);
});
check('pageRow: a page whose check began and did not end passes nowhere, whatever it had', () => {
  const had = { slug: 'a', url: 'u', build: 'b', path: '/a', widths: { 360: { pass: true, pct: 0, reasons: [] }, 768: { pass: true, pct: 0, reasons: [] } } }; assert.equal(pageRow(had).pass, true);
  const r = pageRow({ ...had, pending: '360' }); assert.equal(r.pass, false); assert.match(r.reasons.join(), /not judged yet/); assert.equal(pageRow({ ...had, widths: {}, pending: '360' }).pass, false); assert.match(pageRow({ ...had, pending: '360', why: 'old code' }).reasons.join(), /old code/);
});
check('liveSite: only an aem.live address has a cache to clear', () => {
  assert.deepEqual(liveSite('https://main--site--org.aem.live'), { ref: 'main', site: 'site', org: 'org', preview: 'https://main--site--org.aem.page' });
  for (const u of ['https://main--site--org.aem.page', 'http://localhost:3000', 'https://www.example.com', 'https://main--site--org.aem.live.example.com']) assert.equal(liveSite(u), null, u);
});
check('pageRow: the worst width decides, in the shape the rollout ledger reads', () => {
  const page = (widths) => pageRow({ slug: 'a', path: '/a', build: 'https://x.test/a', widths });
  const good = widthResult(ok, read); const bad = widthResult(ok, { overflow: 30, missing: [] }); const err = widthResult({ error: 'missing capture', pct: null }, read);
  assert.equal(gateRowVerdict(page({ 360: good, 1440: good })), true);
  const r = page({ 360: bad, 1440: good }); assert.equal(gateRowVerdict(r), false); assert.deepEqual(r.reasons, ['360: overflow +30px']);
  assert.equal(gateRowVerdict(page({ 360: err, 1440: good })), null); assert.equal(gateRowVerdict(page({ 360: err, 1440: bad })), false);
  assert.deepEqual(page({ 360: bad, 768: bad }).reasons, ['360, 768: overflow +30px']);
  assert.equal(page({}).pass, false);
  assert.deepEqual(page({ 360: good, 1440: good }).unchecked, [768, 1024, 2560], 'the widths nobody looked at are named');
});
check('stillInWork: failed with rounds left and changed since, or ready and never judged; never one that nobody changed, that is out of rounds, or that could not be read', () => {
  const fails = (more = {}) => ({ inputs: 'a', widths: { 360: { pass: true, pct: 0.1 }, 768: { pass: false, pct: 3, fails: 1, ...more } } }); const at = (record, x = {}) => stillInWork({ record, inputs: 'b', ready: true, busy: false, ...x });
  assert.match(at(fails()), /failed, changed since/); assert.equal(at(fails(), { inputs: 'a' }), null); assert.equal(at(fails(), { inputs: null }), null); assert.equal(at(fails({ fails: 3 })), null); assert.equal(at(fails({ pct: null, error: 'x' })), null); assert.equal(at(fails({ owed: true })), null); assert.equal(at(fails({ pass: true })), null);
  assert.match(at(null), /not judged yet/); assert.equal(at(null, { ready: false }), null); assert.equal(at({ ...fails(), pending: '360' }), null, 'its check was stopped after an earlier verdict: any check judges it'); assert.match(at({ ...fails(), rounds: 0, pending: '360' }), /not judged yet/, 'stopped before the first one'); assert.match(at(fails({ pass: true }), { busy: true }), /another check/);
});
check('smoothingProblems: antialiased text that is not so here is a difference; a few words, a side without the value and a look at the live page are not', () => {
  const p = smoothingProblems({ antialiased: 970, auto: 30 }, { auto: 1000 }); assert.equal(p.length, 1); assert.match(p[0].text, /antialiased is on 97 % of the live page's text and on 0 % of ours/);
  assert.equal(smoothingProblems({ auto: 1000 }, { antialiased: 990 }).length, 1); assert.equal(smoothingProblems({ none: 900, auto: 100 }, { auto: 1000 }).length, 1);
  for (const [a, b] of [[{ antialiased: 970, auto: 30 }, { antialiased: 900, auto: 40 }], [undefined, { auto: 9 }], [{ antialiased: 9 }, undefined], [{}, {}], [{ unknown: 9 }, { auto: 9 }]]) assert.deepEqual(smoothingProblems(a, b), []);
  const r = widthResult({ pass: true, pct: 0.1 }, { overflow: 0, missing: [], content: p }); assert.equal(r.pass, false); assert.match(r.reasons[0], /^-webkit-font-smoothing/); assert.equal(lookAgain(r), false, 'the build is what differs');
});
check('entranceProblems: only where ours has entrances and the live record does not know them', () => {
  assert.match(entranceProblems({}, { entrances: 2 })[0].text, /start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze"/); for (const [a, b] of [[{ entrances: 0 }, { entrances: 2 }], [{}, { entrances: 0 }], [{}, {}]]) assert.deepEqual(entranceProblems(a, b), []);
});
check('dueAgain: said once most pages pass, never for one page', () => {
  assert.match(dueAgain(3, 3), /makes the 3 pages that pass due again: collect all such changes first/); assert.match(dueAgain(16, 19), /the 16 pages/); assert.equal(dueAgain(5, 19), null); assert.equal(dueAgain(2, 4), null); assert.equal(dueAgain(1, 1), null);
});
check('nothingLeft: only when every page passes or has used every check; a page not judged, owed or with a check left keeps the run open', () => {
  const ok = { slug: 'a', widths: { 360: { pass: true } } }; const over = { slug: 'b', again: true, late: true, widths: { 360: { pass: false, fails: 3 }, 768: { pass: true } } }; assert.deepEqual(nothingLeft([ok, over]), ['b']); assert.equal(nothingLeft([ok]), null, 'all pass: no such line');
  assert.deepEqual(nothingLeft([ok, { ...over, pending: '360' }]), ['b'], 'stopped, nobody judges it, and every check is used'); for (const x of [null, { ...ok, pending: '360' }, { ...over, pending: '360', by: 1 }, { ...ok, widths: {} }, { ...ok, widths: { 360: { pass: false, owed: 'x' } } }, { ...over, late: undefined }, { ...over, again: undefined }, { ...over, widths: { 360: { pass: false, fails: 2 } } }]) assert.equal(nothingLeft([ok, over, x]), null, JSON.stringify(x));
});
check('needsLook: one look for the picture, one with the actions when an action fails and no look had them', () => {
  const picture = { pixelPass: false }; const action = { actions: { problems: [{ what: 'x' }] } }; const header = { actions: { problems: [{ what: 'x', on: 'index' }] } }; const once = { pending: true, picturesOnly: false }; const half = { pending: false, picturesOnly: true }; const done = { pending: false, picturesOnly: false };
  assert.deepEqual([null, once, half, done].map((r) => needsLook(r, picture)), [false, true, false, false]); assert.deepEqual([once, half, done].map((r) => needsLook(r, action)), [true, true, false]); assert.equal(needsLook(half, header), false);
});
check('openNotes: what can hide a dead button comes before lists that were compared by name, whatever page it is on', () => {
  const note = (what, detail, ...control) => ({ control, what, detail }); const page = (slug, ...notes) => ({ slug, widths: { 1440: { actions: { notes } } } });
  const l = openNotes([page('a', note('compared by name', '', 'Menu', 'x')), page('b', note('not compared', 'not used on the live page: a choice with no form around it', 'Dusk')), page('c', note('not checked', 'on the live page only "1" changed', 'Next')), { slug: 'd', widths: { 768: {} } }]);
  assert.deepEqual(l.map((x) => x.replace(/^(\w) — 1440: .*?(NOT CHECKED|NOT TRIED|BY NAME ONLY).*$/, '$1 $2')), ['c NOT CHECKED', 'b NOT TRIED', 'a BY NAME ONLY']);
});
check('pickDetails: worst first, every template before a second page of one', () => {
  const row = (slug, template, pct) => ({ slug, template, widths: { 360: { pass: false, pixelPass: false, pct, missing: [], overflow: 0 }, 768: { pass: true }, 1024: { pass: false, pixelPass: true, pct: 0, overflow: 90 } } });
  assert.deepEqual(pickDetails([row('a', 't', 9), row('b', 't', 8), row('c', 'u', 2)], 2).map((d) => d.slug), ['a', 'c']);
  assert.deepEqual(pickDetails([{ slug: 'e', widths: { 360: { pass: false, error: 'x', missing: [] } } }], 5), []);
});
check('freezeOrder: one page of every type first', () => {
  assert.deepEqual(freezeOrder([['a', 't'], ['b', 't'], ['c', 't'], ['d', 'u'], ['e']].map(([slug, type]) => ({ slug, type }))).map((p) => p.slug), ['a', 'd', 'e', 'b', 'c']);
  assert.deepEqual(freezeOrder([['a', '/x'], ['b', '/y'], ['home', '/']].map(([slug, p]) => ({ slug, type: 't', url: `https://s.example${p}` })), '/').map((p) => p.slug), ['home', 'a', 'b']);
});
check('a page that fails again: final before its looks is only what no look of the live page can change', () => {
  const row = (missing, more = {}) => ({ pass: false, pct: 2, missing: missing.map((text) => ({ text })), content: [], reasons: ['2 % of the pixels differ', `missing text ${missing.length}: …`], ...more }); const what = (x) => x.map((r) => `${r.widths.join('+')} ${r.what}`);
  const base = { 360: row(['Our team', 'Open until 17', 'News of today']), 768: row(['Our team', 'Open until 17', 'News of today']), 1024: row(['Our team', 'Open until 17', 'News of today']), 1440: { pass: true }, 2560: { pass: false, owed: true, reasons: ['owed'] } };
  let r = finalNow(base, [360, 768, 1024], { changing: ['News of today'] }); assert.deepEqual(what(r.now), ['360+768+1024 missing text "Our team"']); assert.deepEqual(what(r.again).sort(), ['360+768+1024 2 % of the pixels differ', '360+768+1024 missing text "News of today"', '360+768+1024 missing text "Open until 17"']);
  r = finalNow(base, [360, 768, 1024], { late: [768] }); assert.deepEqual(r.now, [], 'two widths are not enough'); assert.match(finalLine('a', r), /^a fails again\. The live page is looked at again for: /);
  r = finalNow({ ...base, 768: { ...base[768], reasons: ['missing text 3: x', 'overflow +40px (div)'] }, 1024: row([]) }, [360, 768]); assert.deepEqual(what(r.now), ['768 overflow +40px (div)', '1024 2 % of the pixels differ']);
  const link = { kind: 'link', text: 'Shop', build: '/a', live: '/b' }; const act = '360 px: the menu does not open'; r = finalNow(Object.fromEntries([360, 768, 1440].map((w) => [w, row([], { content: [link, { kind: 'smoothing', text: 'type is smoothed' }], reasons: [act, 'type is smoothed'] })])), [360, 768, 1440]); assert.deepEqual(what(r.now), ['360+768+1440 link "Shop" goes to /a, on the live page to /b', '360+768+1440 type is smoothed']); assert.deepEqual(what(r.again), [`360+768+1440 ${act}`]);
  assert.match(finalLine('a', r), /^NOW: a fails again\. Repair now, no look changes it: 360, 768, 1440: link "Shop".*Not judged yet, no round is used$/);
});
check('hintSeconds: a safety net of half an hour to 6 hours, over 150 pages a day at most (run-bg refuses more); the summary lists failures first', () => {
  assert.equal(hintSeconds(1, 4, 3), 1800); assert.equal(hintSeconds(150, 5, 1), 21600); assert.equal(hintSeconds(151, 5, 3), 46200); assert.equal(hintSeconds(5000, 4, 3), 86400); assert.ok(hintSeconds(50, 4, 1) > hintSeconds(50, 4, 3));
  assert.equal(freezeHintSeconds(1, 5, 1), 1500); assert.equal(freezeHintSeconds(1, 5, 1, 1800), 3300); assert.equal(freezeHintSeconds(150, 5, 3), 21600); assert.equal(freezeHintSeconds(151, 5, 3), 46200); assert.equal(freezeHintSeconds(5000, 5, 3), 86400);
  const rows = [{ slug: 'good', pass: true, pct: 0, reasons: [], widths: { 360: widthResult(ok, read) } }, { slug: 'poor', pass: false, pct: 3, reasons: ['360: x'], widths: {} }];
  const md = formatSummary({ _provenance: { widths: [360], stage: 'published', threshold: 1, writtenAt: 'now' }, totals: { pages: 2, pass: 1 }, rows });
  assert.ok(md.indexOf('poor') < md.indexOf('good'));
});
check('what the features have to repair stands with the rest until a full replay no longer finds it; after a change the line says it may be done', () => {
  const f = [{ id: 'finder', feature: 'Finder' }, { id: 'gone', feature: 'Gone', status: 'decided-out: x' }]; const row = (id, more) => ({ id, feature: id, type: 'link-without-data', pass: true, repair: true, detail: 'shows no link', ...more });
  const report = { _provenance: { code: 'c1', writtenAt: '2026-01-02T03:04:05Z' }, results: [row('finder', { feature: 'Finder' }), row('gone'), row('other'), { id: 'finder', feature: 'Finder', pass: false, detail: 'broken' }] };
  assert.deepEqual(repairsOf(report, f, 'c1'), ['Finder: shows no link']); assert.match(repairsOf(report, f, 'c2')[0], /^Finder: shows no link \(found at 03:04, the build has changed since\. Repaired already\?/);
  assert.deepEqual([repairsOf(null, f, 'c1'), repairsOf(report, null, 'c1'), repairsOf({ results: [] }, f, 'c1')], [[], [], []]);
  const md = formatSummary({ _provenance: { widths: [360], stage: 'published', threshold: 1, writtenAt: 'now' }, totals: { pages: 1, pass: 1 }, rows: [{ slug: 'p', pass: true, reasons: [], widths: {} }], featureRepairs: ['REPAIR Finder: shows no link'] }); assert.match(md, /^REPAIR Finder: shows no link$/m); assert.match(md, /^# Quick check: 1 of 1 pages pass$/m, 'no reason to fail');
});
check('a frozen reference is reused by the prototype stage; the crawl screenshot never decides', () => {
  const g = mkdtempSync(join(tmpdir(), 'check-once-seed-')); const from = join(g, 'all-768', 'p'); mkdirSync(from, { recursive: true });
  assert.equal(seedReference('p', 768, g), false, 'nothing frozen');
  for (const f of ['baseline.json', 'baseline.png', 'live-snapshot.json']) writeFileSync(join(from, f), f);
  assert.equal(seedReference('p', 768, g), true); assert.deepEqual(readdirSync(join(g, 'p-768')).sort(), ['baseline.json', 'baseline.png', 'live-snapshot.json']);
  assert.equal(seedReference('p', 768, g), false, 'an existing archetype reference is kept'); rmSync(g, { recursive: true, force: true });
  assert.match(notLive({ instrument: 'crawl-fullpage', note: 'freeze exit 124' }, 768), /not captured.*freeze exit 124/);
  assert.equal(notLive({ instrument: 'stitch-live' }, 768), null); assert.equal(notLive({ instrument: 'crawl-fullpage' }, 1440, true), null, 'a blocked site keeps its one screenshot');
});
check('a missing text that our page holds without showing it is named with that', () => {
  const live = { url: 'https://a.example/x', items: ['Opening hours', 'Plan a visit'].map((text) => ({ kind: 'heading', text, state: 'visible', y: 1, h: 1 })), full: [], cuts: null }; const read = { overflow: 0, text: 'Welcome', held: 'Welcome Opening hours', links: [], alts: [], url: 'https://b.example/x' };
  const { missing } = textRead(live, read); assert.deepEqual(missing.map((m) => !!m.held), [true, false]); assert.match(widthResult({ pass: true, pct: 0 }, { overflow: 0, missing, content: [] }).reasons.join(), /missing text 2: "opening hours" \(it is in our page, but a visitor does not see it at this width\), "plan a visit"$/i);
});
check('--help answers in an empty directory and writes nothing', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'check-once-help-'));
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8', cwd });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /Usage/); assert.deepEqual(readdirSync(cwd), []); rmSync(cwd, { recursive: true, force: true });
});
// lateFiles: a host by what it answers for each file, now and after its cache is cleared
{
  const host = (live, preview = {}) => { const calls = []; return { calls, ask: async (f, p) => (p ? preview : live)[f] || 'same', clear: async (f) => { calls.push(f); live[f] = 'same'; return 'cleared'; } }; };
  const wait = async () => {}; const later = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message}`); } };
  await later('lateFiles: an old file in the live cache is cleared once and is right then', async () => { const h = host({ 'a.css': 'older' }); assert.equal((await lateFiles(['a.css', 'b.js'], { ...h, wait })).size, 0); assert.deepEqual(h.calls, ['a.css']); });
  await later('lateFiles: clearing refused: named, with the reason, and only the cache is behind; the full minute is not waited', async () => {
    let waited = 0; const l = await lateFiles(['a.css'], { ask: async (f, p) => (p ? 'same' : 'older'), clear: async () => 'refused, 403', wait: async (ms) => { waited += ms; } });
    assert.equal(l.get('a.css').newer, true); assert.match(l.get('a.css').why, /refused, 403/); assert.ok(waited <= 15000, waited);
  });
  await later('lateFiles: what was never pushed is not cleared and never called newer; a refusal keeps its number', async () => {
    const h = host({ 'a.css': 'older', 'b.js': 'answers 401' }, { 'a.css': 'older' }); const l = await lateFiles(['a.css', 'b.js'], { ...h, wait }); assert.deepEqual(h.calls, []); assert.deepEqual([...l].map(([f, x]) => [f, x.newer]), [['a.css', false], ['b.js', false]]); assert.match(l.get('a.css').why, /pushed\?/); assert.equal(l.get('b.js').why, 'answers 401');
  });
  await later('lateFiles: what arrives while waiting is right; a host without a cache is never cleared', async () => { let n = 0; const l = await lateFiles(['a.css'], { ask: async () => { n += 1; return n > 3 ? 'same' : 'older'; }, wait }); assert.equal(l.size, 0); });
}
check('actions: a problem fails the width and asks for a second look, a note does not; what is not recorded is an error, not a round', () => {
  const p = { control: ['Menu', 'Tours'], what: 'links missing', detail: '/night' }; const of = (actions) => widthResult({ pass: true, pct: 0 }, { overflow: 0, look: 'a', actions });
  const bad = of({ key: 'k1', problems: [p], notes: [] }); assert.deepEqual(bad.reasons, ['action "Menu › Tours" links missing: /night']); assert.equal(bad.pass, false); assert.equal(lookAgain(bad), true); const see = of({ key: 'k1', problems: [{ control: ['header'], what: 'see blog', detail: '2 faults of the header they share', on: 'blog' }], notes: [] }); assert.equal(see.pass, false); assert.equal(lookAgain(see), false);
  assert.equal(of({ key: 'k1', problems: [], notes: [p] }).pass, true); const none = of({ error: 'not recorded' }); assert.equal(none.pass, false); assert.equal(none.error, 'not recorded'); assert.equal(lookAgain(none), false); assert.equal(roundsUsed(null, none), 0);
  // a script is repaired without a pixel changing: a round when it still fails, one more check when it does not
  const old = { ...bad, fails: 1 }; assert.equal(roundsUsed(old, bad), 1); assert.equal(roundsUsed(old, of({ key: 'k2', problems: [p], notes: [] })), 2);
  assert.match(stillFailing({ 360: bad }, { 360: { look: 'a', overflow: 0, actions: { key: 'k1', problems: [p] } } }), /it draws what it drew/); assert.equal(stillFailing({ 360: bad }, { 360: { look: 'a', overflow: 0, actions: { key: 'k2', problems: [] } } }), null);
});
check('noTimeLine: controls the live page had no time for are counted and named, most first; what ours had no time for is not, nor a note', () => {
  const late = { control: ['Menu'], what: 'not compared', detail: 'not used on the live page: no time left' }; const other = { ...late, detail: "not used on the live page: another company's" }; const page = (slug, w, notes) => ({ slug, widths: { [w]: { pass: true, actions: { problems: [], notes } } } });
  assert.equal(noTimeLine([page('a', 360, [other]), { slug: 'b' }, { slug: 'c', widths: { 768: { pass: true } } }]), '');
  const open = (slug, width, ...names) => ({ slug, widths: { [width]: { actions: { notes: [other], problems: [...names.map((n) => ({ control: ['Map', n], what: 'not judged', time: true, there: true })), { control: ['Own'], what: 'cannot be used', time: true }] } } } });
  assert.match(noTimeLine([open('a', 360, 'P1'), open('b', 1440, 'P2', 'P3')]), /^3 control\(s\) not compared, no time left: b 1440 px \(2: "Map › P2", "Map › P3"\); a 360 px \(1: "Map › P1"\)\. /);
  const like = { ...late, detail: `not used on the live page: ${UNUSED.kind}` }; assert.equal(alikeLine([page('a', 360, [late, other])]), ''); assert.equal(noTimeLine([page('a', 360, [like])]), ''); assert.match(alikeLine([page('a', 360, [like, late]), page('b', 1440, [like, like])]), /^Not checked, 3 alike: b 1440 px \(2\), a 360 px \(1\)\. .*no script of your own/);
});
console.log(failed ? `\ncheck-once: ${failed} check(s) failed` : '\ncheck-once: all checks passed');
process.exit(failed ? 1 : 0);
