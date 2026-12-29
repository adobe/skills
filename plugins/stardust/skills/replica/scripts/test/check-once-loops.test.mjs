#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: what turns by itself on the live page by an interval or by the end of a script animation. Both stand still in every
 * picture; each is run once by hand when all is recorded. A copy that never turns fails, one that turns in another way does not.
 *   node test/check-once-loops.test.mjs
 */
import assert from 'node:assert/strict';
import { turnRepairs, turning } from '../capture-clock.mjs';
import { firstDelays } from '../stitch-shot.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const big = { every: 8000, at: 'div.news', y: 120, by: 'interval' }; const tiny = { every: 3000, at: 'p', y: 10, by: 'interval', small: true }; const ours = (t) => ({ hold: 2000, held: 0, delays: [], first: 0, other: 0, ...t });
assert.match(turning([big], ours()).still, /every 8 s on the live page, ours never does$/); assert.equal(turning([big], ours({ held: 1, delays: [8000] })), null); assert.match(turning([big, tiny], ours({ held: 1, delays: [3000] })).unsure, /the check cannot tell$/); assert.equal(turning([big], ours({ held: 1, ends: [8000] })), null, 'by an animation of that length');
assert.match(turning([tiny], ours()).unsure, /every 3 s on the live page, a small part of it only: look whether ours does$/); assert.match(turning([tiny, big], ours()).still, /^div\.news/); assert.equal(turnRepairs({ 360: turning([tiny], ours()) }).length, 1);
assert.deepEqual([firstDelays([big, { every: 5000 }]), firstDelays([big, { every: 5000 }], true)], [[8000, 5000], [5000]], 'an interval never runs: the live page needs no timeout held for it');

const SLIDES = ['Harbour news', 'Island news', 'Mountain news'];
const slider = `<div id="news"><div id="track">${SLIDES.map((x, i) => `<div class="slide s${i}"><h2>${x}</h2></div>`).join('')}</div></div><p id="dot">.</p>`;
const NEXT = "const t = document.querySelector('#track'); let i = 0; const next = () => { i = (i + 1) % 3; t.style.transform = `translateX(${-360 * i}px)`; };"; const js = (code) => `<script>${NEXT}${code}</script>`;
const INTERVAL = js('setInterval(next, 3000);'); const CHAIN = js('const arm = () => setTimeout(() => { next(); arm(); }, 3000); arm();');
const SHOW = (how) => js(`const bar = document.querySelector('#dot'); const run = () => { const a = bar.animate([{ opacity: 1 }, { opacity: 0.9 }], 4000); const end = () => { next(); run(); }; ${how} }; run();`);
const ways = { // the live page, then ours
  same: [INTERVAL, INTERVAL], chain: [INTERVAL, CHAIN], still: [INTERVAL, ''], ended: [SHOW('a.onfinish = end;'), SHOW("a.addEventListener('finish', end);")], show: [SHOW('a.finished.then(end);'), ''],
  small: [js("setInterval(() => { const d = document.querySelector('#dot'); d.textContent = d.textContent === '.' ? ',' : '.'; }, 3000);"), ''],
  asks: [js("setInterval(() => { fetch('/asks'); navigator.sendBeacon('/asks'); new Image().src = '/asks'; location.href = '/asks'; next(); }, 3000);"), ''], // it would leave the page: that moves nothing
  breaks: [js("setInterval(() => { throw new Error('no such slide'); }, 3000); setInterval(next, 4000);"), js('setInterval(next, 4000);')],
  gone: [js('const k = setInterval(next, 3000); clearInterval(k);'), ''], once: [js("document.querySelector('#dot').animate([{ opacity: 1 }, { opacity: 1 }], 2500).onfinish = next;"), ''],
};
const t = await siteFixture('check-once-loops', { slugs: Object.keys(ways), css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:1600px;background:#e8eef7}h1,h2,p{margin:0}#dot{width:12px;height:12px;overflow:hidden}#news{width:360px;height:200px;overflow:hidden}#track{display:flex;width:1080px}.slide{width:360px;height:200px}.s0{background:#c33}.s1{background:#3c3}.s2{background:#33c}\n',
  body: (p, side) => `<main><h1>Page ${p}</h1>${slider}<button onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">More</button><p hidden>More about it</p></main>${ways[p][side === 'live' ? 0 : 1]}` });
if (!t) process.exit(0);
const n = Object.keys(ways).length; const base = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`)); const why = (p) => t.record(p).reasons.join('; ');
let r = await t.freeze(); assert.equal(r.code, 0, r.out);
await t.check('each live page is loaded once, and nothing left it while its timers were run', () => assert.equal(t.loads.live, n, r.out));
await t.check('the live record names what turns, how, and what its own code threw', () => {
  const turns = (p) => base(p).timers.turns; for (const p of ['same', 'chain', 'still']) assert.deepEqual(turns(p), [{ by: 'interval', every: 3000, at: 'div#news', y: 24 }], p); for (const p of ['ended', 'show']) assert.deepEqual(turns(p), [{ by: 'animation', every: 4000, at: 'div#news', y: 24 }], p);
  assert.equal(turns('small').length, 1); assert.equal(turns('small')[0].small, true); assert.deepEqual(turns('asks'), []); assert.deepEqual(turns('breaks').map((x) => x.every), [4000]); assert.deepEqual(base('breaks').timers.errors, ['no such slide']); assert.deepEqual(turns('once'), [], 'the end of something that happens once'); assert.equal(turns('gone'), undefined, 'it was not running');
});
await t.check('its actions were used before that, on its first slide', () => assert.ok(JSON.parse(t.get('stardust/replica/gates/all-360/same/actions/record.json')).controls.some((c) => c.text === 'More' && c.did.appeared.length)));
r = await t.run();
await t.check('a copy that turns passes, by an interval, a chain of timeouts or an animation, and is pictured on its first slide', () => { for (const p of ['same', 'chain', 'ended', 'breaks']) { assert.equal(t.record(p).pass, true, `${p}: ${why(p)}`); assert.equal(t.record(p).unsure, undefined, p); assert.ok(t.record(p).pct < 0.1, p); } });
await t.check('a copy that never turns fails, and is told what turns and how often', () => { for (const [p, s] of [['still', 3], ['show', 4]]) { assert.equal(t.record(p).pass, false, p); assert.match(why(p), new RegExp(`div#news at y 24 turns by itself every ${s} s on the live page, ours never does`)); } });
await t.check('a small part that turns fails nothing and is a line to repair; what moved nothing says nothing', () => { assert.equal(t.record('small').pass, true, why('small')); assert.match(r.out, /REPAIR small — [^\n]*a small part of it only/); for (const p of ['asks', 'gone', 'once']) { assert.equal(t.record(p).pass, true, `${p}: ${why(p)}`); assert.equal(t.record(p).unsure, undefined, p); } });
t.end();
