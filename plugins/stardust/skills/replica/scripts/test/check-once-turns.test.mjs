#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a slider that turns by itself on a chain of timeouts, only while it is in view. Both sides are pictured on its first
 * slide. A copy that never turns fails, a copy that turns in another way does not.
 *   node test/check-once-turns.test.mjs
 */
import assert from 'node:assert/strict';
import { turning, untried } from '../capture-clock.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const LONG = [{ every: 8000, at: 'div.news', y: 120 }]; const at = (t) => turning(LONG, { hold: 2000, held: 0, delays: [], first: 0, other: 0, ...t });
assert.match(at({}).still, /^div\.news at y 120 turns by itself every 8 s on the live page, ours never does$/);
assert.equal(at({ first: 1, held: 1 }), null); assert.equal(at({ held: 1, delays: [8000] }), null); assert.equal(turning([], {}), null); assert.equal(turning(LONG, { held: 0, delays: [] }), null); // the last: a picture from before
for (const t of [{ held: 1, delays: [7500] }, { other: 1 }, { held: 1, animations: 1 }]) assert.match(at(t).unsure, /the check cannot tell$/);
assert.deepEqual([untried({ chains: 1 }), untried({ chains: 1, turns: [] }), untried({ chains: 0 }), untried(null)], [true, false, false, false]);

const SLIDES = ['Harbour news', 'Island news', 'Mountain news'];
const slider = `<div id="news"><div id="track">${SLIDES.map((x, i) => `<div class="slide s${i}"><h2>${x}</h2><a href="/news/${i}">Read</a></div>`).join('')}</div></div>`;
const NEXT = "const t = document.querySelector('#track'); let i = 0; const next = () => { i = (i + 1) % 3; t.style.transform = `translateX(${-360 * i}px)`; };";
// 2.2 s, and from the start: the capture looks for as long as 3 s on this machine's address, 9 s on a live one, and a busy machine tells late what is in view
const CHAIN = `<script>${NEXT} let k; const arm = () => { clearTimeout(k); k = setTimeout(() => { next(); setTimeout(arm, 300); }, 2200); }; arm(); new IntersectionObserver((l) => { if (!l[0].isIntersecting) { clearTimeout(k); k = 0; } else if (!k) arm(); }).observe(document.querySelector('#news'));</script>`;
const ways = { // how our copy turns
  same: CHAIN, still: '', interval: `<script>${NEXT} setInterval(next, 2200);</script>`, slower: `<script>${NEXT} setInterval(next, 4000);</script>`,
  styles: '<style>#track{animation:turn 60s infinite}@keyframes turn{0%,90%{transform:none}100%{transform:translateX(-360px)}}</style>',
  frames: `<script>${NEXT} let from = 0; const loop = (now) => { from = from || now; if (now - from > 60000) { from = now; next(); } requestAnimationFrame(loop); }; requestAnimationFrame(loop);</script>`,
};
let shift = ''; // what our page has too much, later
const t = await siteFixture('check-once-turns', { slugs: Object.keys(ways), css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:2600px;background:#e8eef7}h1,h2{margin:0}#news{width:360px;height:200px;overflow:hidden}#track{display:flex;width:1080px}.slide{width:360px;height:200px}.s0{background:#c33}.s1{background:#3c3}.s2{background:#33c}\n',
  body: (p, side) => `<main><h1>Page ${p}</h1>${slider}</main>${side === 'live' ? CHAIN : ways[p] + (p === 'still' ? shift : '')}` });
if (!t) process.exit(0);
const n = Object.keys(ways).length; const base = (p) => `stardust/replica/gates/all-360/${p}/baseline.json`; const why = (p) => t.record(p).reasons.join('; ');
let r = await t.freeze(); assert.equal(r.code, 0, r.out);
await t.check('the live page is loaded twice, once to find the slider and once for everything; its record names it', () => {
  assert.equal(t.loads.live, 2 * n, r.out); const { timers } = JSON.parse(t.get(base('same'))); assert.equal(timers.chains, 0); assert.deepEqual(timers.turns, [{ every: 2200, at: 'div#news', y: 24 }]);
});
r = await t.run();
await t.check('a copy that turns the same way passes: both are on the first slide', () => { assert.equal(t.record('same').pass, true, why('same')); assert.ok(t.record('same').pct < 0.1, String(t.record('same').pct)); assert.equal(t.record('same').unsure, undefined); });
await t.check('a copy with an interval of that length passes', () => { assert.equal(t.record('interval').pass, true, why('interval')); assert.equal(t.record('interval').unsure, undefined); });
await t.check('a copy that never turns fails, and is told what turns and how often', () => { assert.equal(t.record('still').pass, false); assert.match(why('still'), /div#news at y 24 turns by itself every 2.2 s on the live page, ours never does/); });
await t.check('a copy that turns in another way, or may, passes and is named to look at', () => {
  for (const p of ['slower', 'styles', 'frames']) { assert.equal(t.record(p).pass, true, `${p}: ${why(p)}`); assert.match(t.record(p).unsure, /div#news .*the check cannot tell/, p); assert.match(r.out, new RegExp(`REPAIR ${p} — div#news`)); }
});
let asked = t.loads.live; t.put('content/still.html', '<main><div>still, again</div></main>'); shift = '<p>Only here</p>'; r = await t.run('--only', 'still'); // it is looked at again where a page fails twice for what the live page may have changed
t.put('content/still.html', '<main><div>still, once more</div></main>'); r = await t.run('--only', 'still');
await t.check('a second look at the live page is one load: its slider is known by then', () => { const looks = t.steps('second look').length; assert.ok(looks >= 1, r.out); assert.equal(t.loads.live, asked + looks); assert.match(why('still'), /ours never does/); });
const old = JSON.parse(t.get(base('same'))); delete old.timers.turns; old.timers.chains = 1; t.put(base('same'), JSON.stringify(old)); asked = t.loads.live;
await t.check('a record from before this, with a chain in it, is not judged against, and that is said', async () => { r = await t.run('--only', 'same'); assert.match(r.out, /left out, neither passed nor failed: same \(nobody tried whether a timer of its live page turns something \(a slider\), its pictures may show the second slide: start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze"/); assert.equal(t.loads.live, asked); });
await t.check('freeze records that page again and no other', async () => { r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.equal(t.loads.live, asked + 2, r.out); r = await t.run('--only', 'same'); assert.equal(t.record('same').pass, true, r.out); });
t.end();
