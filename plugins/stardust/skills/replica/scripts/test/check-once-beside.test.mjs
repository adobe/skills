#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: what our page says is read in the load that takes its picture, in the state of that picture, as the live page was read.
 * One load a page then. A text only a scroll shows is there, one that never shows is missing, as before; where a text lacks the page is read once more in a
 * load of its own. The look of both loads is the same, also where a note was closed for the picture: what did not change is not photographed again.
 *   node test/check-once-beside.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:2600px;background:#e8eef7}.low{margin-top:1800px}.fade{opacity:0;transition:opacity .3s}.fade.on{opacity:1}.never{opacity:0}.n{display:none;position:fixed;top:60px;right:20px;width:300px;height:160px;background:#cde}.n.on{display:block}\n';
const fade = '<p class="low fade">Shown by a scroll</p><script>new IntersectionObserver((l) => l.forEach((e) => { if (e.isIntersecting) e.target.classList.add("on"); })).observe(document.querySelector(".fade"));</script>';
const note = '<div class="n popup"><h3>Our letter once a month</h3><p>News from the house</p><button type="button" aria-label="Close"></button></div><script>const n = document.querySelector(".n"); setTimeout(() => n.classList.add("on"), 300); n.querySelector("button").onclick = () => n.classList.remove("on");</script>';
const more = { noted: 80 }; // px that ours is too high
// a question that no list of ours knows: only the freeze was told which button answers it
const asks = '<div id="q" style="position:fixed;inset:0;background:#dec"><p>May we count this visit?</p><button type="button" id="q-no" onclick="this.parentNode.remove()">Rather go on</button></div>';
const t = await siteFixture('check-once-beside', { slugs: ['fades', 'hides', 'lacks', 'noted', 'asks'], width: 768, css: CSS, body: (p, side) => `<main><h1>Page ${p}</h1><p><a href="/there">The way there</a></p>${{
  fades: fade, hides: `<p${side === 'build' ? ' class="never"' : ''}>A line that ours never shows</p>`, lacks: side === 'live' ? '<p>A line that ours lacks</p>' : '<p>Another line</p>', noted: note, asks }[p]}</main>${side === 'build' && more[p] ? `<div style="height:${more[p]}px;background:#f7ede8"></div>` : ''}` });
if (!t) process.exit(0);
mkdirSync(join(t.cwd, 'blocks')); // without this folder no pass has a key, and nothing could stand
const G = 'stardust/replica/gates/all-768'; const freeze = await t.freeze('--consent', '#q-no'); const read = (slug) => t.steps('read').filter((x) => x.slug === slug).map(({ alone, beside }) => alone || beside);
let r;
await t.check('a page whose text comes with a scroll passes in one load, read beside its picture', async () => {
  assert.equal(freeze.code, 0, freeze.out); const before = t.loads.build; r = await t.run('--only', 'fades'); assert.equal(r.code, 0, r.out); assert.deepEqual(read('fades'), [true]); assert.equal(t.loads.build - before, 1, 'loads of our page');
  const said = JSON.parse(t.get(`${G}/fades/eds.read.json`)); assert.match(said.look, /^[0-9a-f]{16}$/);
});
await t.check('a text that ours never shows, or does not have, is missing; that is said after a load of its own', async () => {
  for (const [slug, text] of [['hides', 'A line that ours never shows'], ['lacks', 'A line that ours lacks']]) { r = await t.run('--only', slug); assert.equal(r.code, 2, r.out); assert.match(t.record(slug).reasons.join('\n'), new RegExp(text)); assert.deepEqual(read(slug), ['1 text(s) not there']); }
});
await t.check('a note closed for the picture: the look is the same in a load of its own, so an unchanged page is not photographed again and uses no round', async () => {
  r = await t.run('--only', 'noted'); assert.equal(r.code, 2, r.out); assert.deepEqual(JSON.parse(t.get(`${G}/noted/baseline.json`)).closedNotes, ['Our letter once a month News from the house']); assert.deepEqual(read('noted'), [true]); const { look, fails } = t.record('noted'); assert.ok(look); assert.equal(fails, 1);
  r = await t.run('--only', 'noted'); assert.equal(t.record('noted').look, look, r.out); assert.equal(t.record('noted').fails, 1, r.out);
  more.noted = 0; t.put('content/noted.html', '<main><div>noted, repaired</div></main>'); r = await t.run('--only', 'noted'); assert.equal(r.code, 0, r.out); const was = t.record('noted').look;
  t.put('content/noted.html', '<main><div>noted, other source, same page</div></main>'); r = await t.run('--only', 'noted'); assert.equal(r.code, 0, r.out); const { due, stands } = t.steps('pages that draw the same').pop() || {}; assert.deepEqual([due, stands], [1, 1], `its picture stands: it draws the same ${JSON.stringify([was, JSON.parse(t.get(`${G}/noted/eds.read.json`)).look])} ${r.out}`);
});
await t.check('what closes the cookie question is told to the freeze once: a check without it closes it too', async () => {
  r = await t.run('--only', 'asks'); assert.equal(r.code, 0, r.out); const { look } = t.record('asks'); t.put('content/asks.html', '<main><div>asks, other source, same page</div></main>'); r = await t.run('--only', 'asks'); assert.equal(r.code, 0, r.out);
  const { due, stands } = t.steps('pages that draw the same').pop() || {}; assert.deepEqual([due, stands, t.record('asks').look], [1, 1, look], r.out);
});
t.end();
