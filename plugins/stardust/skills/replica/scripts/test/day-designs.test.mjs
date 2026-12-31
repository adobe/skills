#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * day-designs.mjs: a place of ours that follows the clock is looked at once at every hour. What it says of 24 answers, and through check-once.mjs with a real Chrome: one design
 * that stays on is named with its hours and the rule that shows it, one that never changes is named, the right one is not, and a page whose code reads no hour is not opened again.
 *   node test/day-designs.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { atHour, dayLines, hoursText, readsHour } from '../day-designs.mjs';

// the fade begins 0.9 s late, as it does on a busy machine: until then nothing changes, and none of the designs is seen
const sky = `{ const s = document.querySelector('.sky'); const h = new Date().getHours(); s.dataset.time = document.body.matches('.build.same') ? 'night' : h < 8 ? 'night' : h < 16 ? 'day' : 'dusk'; }`;
const css = `body{margin:0}main{padding:20px}.sky{position:relative;height:300px}.sky>div{position:absolute;inset:0;opacity:0;transition:opacity .4s .9s}.sky .night{background:#113}.sky .day{background:#8cf}.sky .dusk{background:#c63}
.sky[data-time=night] .night,.sky[data-time=day] .day,.sky[data-time=dusk] .dusk{opacity:1}.build.stays .sky .night{opacity:1}`;
const t = await siteFixture('day-designs', { slugs: ['right', 'stays', 'same', 'plain'], css, code: { 'blocks/sky/sky.js': sky }, body: (p) => `<main><h1>Page ${p}</h1><div class="sky"${p === 'plain' ? ' data-time="day"' : ''}><div class="night"></div><div class="day"></div><div class="dusk"></div></div></main>${p === 'plain' ? '' : '<script src="/blocks/sky/sky.js"></script>'}` });
if (!t) process.exit(0);
await t.check('which code reads the hour, and which block it is of', () => { assert.deepEqual(readsHour([{ file: 'blocks/sky/sky.js', text: 'new Date().getHours()' }, { file: 'scripts/a.js', text: 'x({ hour: "2-digit" })' }, { file: 'scripts/b.js', text: 'getMinutes()' }, { file: 'blocks/sky/sky.css', text: 'getHours' }]), [{ file: 'blocks/sky/sky.js', block: 'sky' }, { file: 'scripts/a.js', block: null }]); });
await t.check('an hour of that day where the page was opened', () => { const at = (h) => atHour({ at: '2026-07-01T22:10:05.000Z', zone: 'Europe/Rome' }, h).at; assert.equal(at(0), '2026-07-01T22:30:05.000Z'); assert.equal(at(12), '2026-07-02T10:30:05.000Z'); });
await t.check('hours as a visitor says them', () => { assert.equal(hoursText([5, 6, 7, 20]), '5:00 to 8:00 and 20:00 to 21:00'); assert.equal(hoursText([23, 0, 1]), '23:00 to 2:00'); });
const place = [{ n: 3, name: 'div.a', box: [0, 0, 300, 300] }]; const code = [{ file: 'scripts/a.js', block: null }]; const day = (seen, more = () => ({})) => Array.from({ length: 24 }, (_, h) => [{ of: 3, own: false, look: seen(h).join(), seen: seen(h).map((name) => ({ name, by: null })), ...more(h) }]); const now = (h) => (h < 8 ? 'night' : 'day');
await t.check('something of ours that lies there all day is no fault; nothing seen is one; and few answers say nothing', () => {
  assert.deepEqual(dayLines(day((h) => [now(h), 'grid']), place, code), []); assert.match(dayLines(day((h) => (h < 8 ? [] : ['day'])), place, code)[0], /none of ours is seen from 0:00 to 8:00/);
  assert.deepEqual(dayLines(day((h) => (h < 8 ? [] : ['day'])).map((d, h) => (h > 8 ? null : d)), place, code), []); assert.deepEqual(dayLines(day(() => ['one']), place, code), [], 'a carousel beside code that reads the hour for something else');
});
const f = await t.freeze(); assert.equal(f.code, 0, f.out); const r = await t.run(); const lines = (p) => r.out.split('\n').filter((l) => l.startsWith(`REPAIR ${p} — `) && /designs stand in one place/.test(l));
await t.check('one that stays on is named, with its hours and its rule', () => { assert.equal(lines('stays').length, 1, r.out); assert.match(lines('stays')[0], /2 of ours are seen on each other from 8:00 to 0:00 \(at 8:30 div\.night and div\.day\)\. div\.night stays: "opacity: 1" of "\.build\.stays \.sky \.night" in styles\/styles\.css shows it/); });
await t.check('one that is the same all day is named; the right one is not, though its designs fade; no fault of either', () => { assert.equal(lines('same').length, 1, r.out); assert.match(lines('same')[0], /reads the hour \(blocks\/sky\/sky\.js\), and ours looks the same there at every hour/); assert.deepEqual(lines('right'), []); for (const p of ['right', 'stays', 'same']) assert.doesNotMatch(t.record(p).reasons.join(), /our code reads the hour|follows the clock/i); });
await t.check('no live load for it, and a page without such code is not opened again', () => { assert.deepEqual(t.steps('every hour').filter((x) => x.slug).map((x) => x.slug).filter((s, i, l) => l.indexOf(s) === i).sort(), ['right', 'same', 'stays']); assert.deepEqual(lines('plain'), []); });
await t.end();
