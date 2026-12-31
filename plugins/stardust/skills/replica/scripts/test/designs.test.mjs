#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * designs.mjs: a place where the live page shows one of several designs. Pure: what settles it. Then check-once.mjs with a real Chrome: a card that changes by itself
 * on the live page fails when ours stands still or changes to something else, and passes when ours changes between the same designs. One that a button changes, and
 * one that never changes, wait for somebody who reads the live page's script and enters it (not-seen.mjs). The live page changes the card only from its second load on, as if its first picture had held it.
 * Four that were taken for settled once: quotes on a white ground, a strip that never rests, the same list twice with one of them turning, a place that stands 300 px lower now. And two that fade: no picture shows two designs at once.
 *   node test/designs.test.mjs
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { judgeOurs, stillReasons, unsettled } from '../designs.mjs';
import { stackKeys } from '../page-file.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
const place = (y = 0) => ({ key: 'div.list > div.card', name: 'div.card', n: 3, box: [16, y, 300, 200] });
check('what nobody saw is open and is to be watched once, at the desktop width; seen standing still it is settled, seen changing it is not', () => {
  const places = { 360: [place()], 1440: [place(500)], 2560: [place(700)] }; const none = unsettled(places); const seen = (x) => ({ places: [{ key: place().key, name: 'div.card', width: 1440, ...x }] });
  assert.deepEqual(Object.keys(none.open), ['360', '1440', '2560']); assert.deepEqual(none.toWatch.map((x) => x.width), [1440]); assert.deepEqual(unsettled(places, seen({ still: true })), { open: {}, toWatch: [] });
  const live = unsettled(places, seen({ after: 7, shots: ['a.png', 'b.png'] })); assert.deepEqual(live.toWatch, []); const mine = (enough, changed = enough) => [{ key: place().key, enough, changed }];
  assert.match(stillReasons(none.open[360], mine(true))[0], /Whether it changes by itself nobody has seen: start the job freeze/, 'ours alone settles nothing');
  assert.match(stillReasons(live.open[360], mine(false))[0], /^3 designs stand in one place .*div\.card at 16,0 \(300 × 200\)\. It changes by itself, seen after 7 s; ours never changes there in 30 s$/); assert.deepEqual(stillReasons(live.open[360], mine(true)), []);
  const lost = unsettled(places, seen({ lost: true })); assert.equal(lost.toWatch.length, 1, 'the next freeze tries again'); assert.match(stillReasons(lost.open[360], [])[0], /could not be watched there: look at it by hand, or tell the owner/);
});

check('the place keeps its key whichever of its designs is seen', () => {
  const el = (sel, parent, flags) => ({ sel, parent, flags, box: [0, 0, 300, 200] }); const key = (seen) => stackKeys({ els: [{ sel: 'div.list', parent: -1, flags: 1, box: [0, 0, 300, 200] }, ...[1, 2, 3].map((k) => el(`div.design-${k}${k === seen ? '.on' : ''}`, 0, k === seen ? 1 : 0))] }).map((x) => x.key);
  assert.deepEqual(key(1), ['div.list > div.design-1 div.design-2 div.design-3']); assert.deepEqual(key(1), key(3));
});

const cards = (script = '', green = 'Card of green') => `<main><h1>Cards</h1><div class="list"><div class="card a">${green}</div><div class="card b">Card of blue</div><div class="card c">Card of red</div></div><p>After it</p>${script}</main>`;
const next = 'const l = document.querySelector(".list"); let n = 0; const go = (of = 3) => { n = (n + 1) % of; [...l.children].forEach((e, i) => { e.style.visibility = i === n ? "visible" : "hidden"; }); };';
const css = `body{margin:0;font:16px/24px sans-serif;color:#222}.list{position:relative;height:200px;margin:16px}
.card{position:absolute;inset:0;visibility:hidden;color:#fff}.card.a{visibility:visible;background:#070}.card.b{background:#007}.card.c{background:#700}\n`;
const turns = `<script>${next} setInterval(go, 3000);</script>`; const button = `<button onclick="go()">Next card</button><script>${next}</script>`; let better = false; const visits = {};
const other = '<script>const a = document.querySelector(".card.a"); setInterval(() => { a.style.background = a.style.background ? "" : "#e80"; }, 3000);</script>'; // it changes, but to none of the three
const list = (words) => `<div class="list">${words.map((w, i) => `<div class="card ${'abc'[i]}">${w}</div>`).join('')}</div>`; const body = (inner, script = '') => `<main><h1>Cards</h1>${inner}<p>After it</p>${script}</main>`;
const quotes = `<div class="white">${list(['They did it well.', 'We would ask again.', 'Good from the start.'])}</div>`; const dot = '<script>const d = document.createElement("i"); d.className = "dot"; document.querySelector(".card.a").append(d); setInterval(() => { d.hidden = !d.hidden; }, 700);</script>';
const runs = '<script>const once = setInterval(() => { clearInterval(once); const l = document.querySelector(".list"); [...l.children].forEach((e, i) => { let x = i * 328; setInterval(() => { l.style.overflow = "hidden"; e.style.visibility = "visible"; x = x < -328 ? x + 984 : x - 2; e.style.transform = `translateX(${x}px)`; }, 20); }); }, 3000);</script>';
const twice = list(['Card of green', 'Card of blue', 'Card of red']).repeat(2); const second = turns.replace('querySelector(".list")', 'querySelectorAll(".list")[1]'); const one = list(['Card of green', 'Card of blue', 'Card of red']);
const slow = turns.replace('e.style.visibility = i === n ? "visible" : "hidden";', 'e.style.visibility = "visible"; e.style.opacity = i === n ? 1 : 0;'); // each fades into the next in 0.7 s
const both = { quotes: [quotes, turns, dot], strip: [one, runs, ''], twice: [twice, second, turns], moved: [one, turns, ''],
  fade: [`<div class="fade">${one}</div>`, slow, ''], words: [`<div class="white words">${list(['<b>One</b>', '<b>Two</b>', '<b>Six</b>'])}</div>`, turns, ''] }; // [what stands there, what the live page does, what ours does at first]
const page = (p, side) => {
  const later = side === 'live' && (visits[p] = (visits[p] || 0) + 1) > 1; if (both[p]) { const [inner, live, mine] = both[p]; return body(p === 'moved' && later ? `<div class="notice">New today</div>${inner}` : inner, side === 'live' ? (later ? live : '') : better ? live : mine); }
  if (side === 'live') return cards(p === 'button' ? button : p !== 'quiet' && later ? turns : '');
  return p === 'self' ? cards(better ? turns : '') : p === 'other' ? cards(other) : p === 'button' ? cards(button) : '<main><h1>Cards</h1><div class="list"><div class="card a">Card of green</div></div><p>After it</p></main>';
};
const more = '.white .card.card{background:#fff;color:#222}.dot{position:absolute;left:100px;top:100px;width:14px;height:14px;background:#222}.dot[hidden]{display:none}.notice{height:300px;background:#eee}'
  + '.fade .card{transition:opacity .7s}.words b{position:absolute;left:0;opacity:0;transition:opacity .7s;visibility:visible}.words .b b{left:100px}.words .c b{left:200px}.words .card:not([style*=hidden]) b{opacity:1}.words .card:not([style]):not(.a) b{opacity:0}\n';
const t = await siteFixture('designs', { slugs: ['self', 'other', 'button', 'quiet', ...Object.keys(both)], css: css + more, body: page });
if (!t) process.exit(failed ? 1 : 0);
check('where no live picture says how it has to look, an entrance that is still running at the first look is no change; a change after it is, and so is what never rests', () => {
  const { PNG } = createRequire(import.meta.url)('pngjs'); const pic = (v) => { const p = new PNG({ width: 40, height: 40 }); p.data.fill(255); for (let i = 0; i < 1600; i += 1) p.data.fill(v, i * 4, i * 4 + 3); return p; };
  const enough = (...looks) => { const say = judgeOurs({ least: 0.9 }); return looks.some((v) => say(pic(v))); }; assert.equal(enough(250, 120, 0, 0, 0, 0), false); assert.equal(enough(250, 120, 0, 0, 0, 200), true); assert.equal(enough(...[...Array(30)].map((_, i) => (i % 2) * 200)), true);
});
const freeze = await t.freeze(); const first = await t.run(); const seenAt = (p) => JSON.parse(t.get(`stardust/replica/gates/check/designs/${p}.json`)).places;
await t.check('the freeze watches each such place on the live page and says what it saw', () => {
  assert.equal(freeze.code, 0, freeze.out); assert.match(freeze.out, /freeze self: several designs in one place, div\.card.*: the live page changes it by itself, seen after \d+ s\. Build the change: 3 design\(s\) in /);
  for (const p of ['quiet', 'button']) assert.match(freeze.out, new RegExp(`freeze ${p}: .* watched, untouched for 30 s on this machine, it stood still\\. That proves nothing: read in the live page`)); assert.equal(visits.self, 2, 'one load more');
});
await t.check('a still picture of the card fails, with its place, and so does one that changes to something else; the button and the quiet one stay open until somebody has read the script', () => {
  assert.equal(first.code, 2, first.out); const say = (p) => t.record(p).reasons.join('; '); assert.match(say('self'), /^3 designs stand in one place on the live page, one is seen: div\.card\S* at 16,\d+ \(328 × 200\)\. It changes by itself, seen after \d+ s; ours never changes there in 30 s$/);
  assert.match(say('other'), /ours changes there, but not from one of these designs to another$/); for (const p of ['button', 'quiet']) { assert.ok(!t.record(p).pass); assert.match(say(p), /^several designs in one place, div\.card[^;]*it stood still\. That proves nothing[^]*not-seen\.mjs --page \w+ --name "div\.card[^"]*"[^;]*$/, 'and nothing else'); }
});
await t.check('quotes on a white ground differ in a few pixels only and are designs; a dot that blinks on ours is none', () => {
  const [q] = seenAt('quotes'); assert.equal(q.shots.length, 3, JSON.stringify(q)); assert.ok(q.least < 0.1, `least ${q.least}`); assert.match(t.record('quotes').reasons.join('; '), /ours changes there, but not from one of these designs to another/);
});
await t.check('a strip that never rests is not said to stand still', () => { const [q] = seenAt('strip'); assert.ok(q.after && !q.still && q.shots.length, JSON.stringify(q)); assert.match(t.record('strip').reasons.join('; '), /It changes by itself, seen after \d+ s; ours never changes there/); });
await t.check('the same list twice: each has its own answer, and the one that turns has to turn on ours', () => {
  const q = seenAt('twice'); assert.deepEqual(q.map((x) => [x.key.slice(-8), Boolean(x.still)]), [['(1 of 2)', true], ['(2 of 2)', false]]); const r = t.record('twice').reasons.filter((x) => x.includes('designs stand')); assert.equal(r.length, 1, r.join('\n')); assert.ok(Number(/at 16,(\d+)/.exec(r[0])[1]) > 200, r[0]);
});
await t.check('a place that stands 300 px lower now is found again', () => { const [q] = seenAt('moved'); assert.equal(q.shots && q.shots.length, 3, JSON.stringify(q)); assert.match(t.record('moved').reasons.join('; '), /ours never changes there/); });
await t.check('three designs that fade into each other in 0.7 s: three pictures, each of one design; also where only their words fade, less than 1 % of the place', () => {
  const { PNG } = createRequire(import.meta.url)('pngjs'); const shots = (p) => seenAt(p)[0].shots.map((f) => PNG.sync.read(readFileSync(join(t.cwd, 'stardust/replica/gates/check/designs', f)))); const at = (g, x, y) => [...g.data.subarray((y * g.width + x) * 4, (y * g.width + x) * 4 + 3)].join();
  assert.deepEqual(shots('fade').map((g) => at(g, 300, 150)).sort(), ['0,0,119', '0,119,0', '119,0,0']);
  const inked = (g) => [0, 100, 200].map((x) => { for (let y = 0; y < 30; y += 1) for (let i = x; i < x + 60; i += 1) if (g.data[(y * g.width + i) * 4] < 250) return 1; return 0; }).join(''); assert.deepEqual(shots('words').map(inked).sort(), ['001', '010', '100']); assert.ok(seenAt('words')[0].most < 0.01);
});
const pages = ['self', ...Object.keys(both)]; for (const p of pages) t.put(`content/${p}.html`, `<main><div>${p}, it changes now</div></main>`); better = true; t.put('live.txt', `next.addEventListener("click", go);${' '.repeat(80)}later.setInterval(go, 40000);`);
const enter = (p, ...args) => new Promise((ok) => { execFile(process.execPath, ['stardust/scripts/replica/not-seen.mjs', '--page', p, '--name', t.record(p).unseen[0].name, '--script', 'live.txt', '--words', 'addEventListener("click"', '--why', 'a button changes it', ...args], { cwd: t.cwd }, (e, out, err) => ok(`${e ? e.code : 0} ${out}${err}`)); });
await t.check('what was read is entered: it never changes by itself, or it does and a person looks at ours once', async () => {
  for (const p of ['quiet', 'twice']) assert.match(await enter(p), new RegExp(`^0 entered: ${p} at 360: div\\.card.* does not change by itself on the live page`)); assert.match(await enter('button', '--built', 'styles/styles.css'), /^1 .*nothing there moves by itself/, 'a press is no change by itself'); assert.match(await enter('button', '--built', 'styles/styles.css', '--words', 'setInterval(go, 40000)'), /^0 entered: button .* a person looks at it once/);
});
const now = [...pages, 'quiet', 'button']; const again = await t.run('--only', now.join(','));
await t.check('ours changes as the live page does, or its place is answered: they pass', () => { for (const p of now) assert.ok(t.record(p).pass, `${p}: ${t.record(p).reasons.join('; ')}\n${again.out}`); });
await t.end(); process.exitCode ||= failed ? 1 : 0;
