#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a block of ours that comes late, as a widget from another company does. Its picture waits until the page is
 * still, so its texts are read again then, before they count as missing: after one more scroll, for a widget that starts when a visitor comes to it. What is
 * not there after that is missing.
 *   node test/check-once-arrives.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const ICON = "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='40' height='40'%3E%3Crect width='40' height='40' fill='%23357'/%3E%3C/svg%3E";
const WALL = `<p>Seven hundred posts</p><p><a href="/same">Follow the harbour</a></p><img alt="Boats at noon" width="40" height="40" src="${ICON}">`;
const get = (file, then) => `<script>fetch('/${file}').then((r) => r.text()).then((t) => { const w = document.querySelector('#wall'); ${then} })</script>`;
const NEAR = (file = 'wall.html') => `<script>setTimeout(() => new IntersectionObserver((l, o) => { if (l.some((x) => x.isIntersecting)) { o.disconnect(); fetch('/${file}').then((r) => r.text()).then((t) => { document.querySelector('#wall').innerHTML = t; }); } }).observe(document.querySelector('#wall')), 1500)</script>`;
const pages = { // what stands in the box: on the live page at once, on ours as said
  wall: { live: WALL, build: '', script: get('wall.html', 'w.innerHTML = t;') }, // after 3 s
  never: { live: WALL, build: '', script: get('slow.html', 'w.innerHTML = t;') }, // after more than the check waits
  gone: { live: WALL, build: '<p>Seven hundred posts</p>' }, // never
  swap: { live: '<p>Morning tide</p><p>Evening tide</p>', build: '<p>Morning tide</p>', script: get('wall2.html', 'w.innerHTML = t;') }, // one comes, the other goes
  plain: { live: WALL, build: WALL },
  // a widget far down that starts when a visitor comes to it, on both sides, and whose script is there only after the page was scrolled through
  near: { live: '', build: '', script: NEAR(), both: true, far: true }, nowhere: { live: WALL, build: '', script: NEAR('silent.html'), far: true }, // the second one never answers
  pressed: { live: WALL, build: `<button onclick="this.nextElementSibling.hidden=false">More</button><div hidden>${WALL}</div>`, far: true }, // ours shows it after a press only
};
const t = await siteFixture('check-once-arrives', { slugs: Object.keys(pages), waits: { 'silent.html': 60000, 'wall.html': 3000, 'wall2.html': 3000, 'slow.html': 20000 }, code: { 'wall.html': WALL, 'wall2.html': '<p>Evening tide</p>', 'slow.html': WALL, 'silent.html': WALL },
  css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:2400px;background:#e8eef7}h1{margin:0}#wall{height:160px;overflow:hidden}p{margin:0}\n',
  body: (p, side) => `<main><h1>Page ${p}</h1>${pages[p].far ? '<div style="height:1700px"></div>' : ''}<div id="wall">${pages[p][side]}</div></main>${((side === 'build' || pages[p].both) && pages[p].script) || ''}` });
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); const texts = (p) => t.record(p).missing.map((m) => m.text.toLowerCase()); const waited = (p) => t.steps('read again').filter((x) => x.slug === p);
await t.check('a block that comes after 3 s: its text, link and picture name are there, the page passes', () => { const x = t.record('wall'); assert.deepEqual([x.missing, x.content], [[], []]); assert.equal(x.pass, true, x.reasons.join('; ')); });
await t.check('the log says how long that took and how much came', () => { const [x, ...more] = waited('wall'); assert.equal(more.length, 0); assert.ok(x.waited >= 1 && x.waited < 8, JSON.stringify(x)); assert.ok(x.came >= 3 && x.left === 0, JSON.stringify(x)); });
await t.check('what comes later than the check waits is missing', () => { assert.ok(texts('never').some((x) => /seven hundred/.test(x)), texts('never').join()); const [x] = waited('never'); assert.ok(x.waited >= 11 && x.waited < 14 && x.came === 0, JSON.stringify(x)); });
await t.check('what never comes is missing, and that is known soon', () => { assert.ok(texts('gone').some((x) => /follow the harbour/.test(x)), texts('gone').join()); const [x] = waited('gone'); assert.ok(x.waited < 2, JSON.stringify(x)); });
await t.check('one moment is judged, not two: a text that was there at first and went is missing', () => assert.deepEqual(texts('swap'), ['morning tide']));
await t.check('a widget that starts when a visitor comes to it: its text, link and picture name are there, from one read', () => { const x = t.record('near'); assert.deepEqual([x.missing, x.content], [[], []], x.reasons.join('; ')); assert.equal(x.pass, true, x.reasons.join('; ')); const [w] = waited('near'); assert.ok(w && w.came >= 3 && w.left === 0, JSON.stringify(w)); });
await t.check('the same widget whose service never answers: its text, link and picture name are missing', () => { const x = t.record('nowhere'); assert.equal(x.pass, false); assert.ok(texts('nowhere').some((q) => /seven hundred/.test(q)), texts('nowhere').join()); assert.match(x.reasons.join('; '), /alt text missing: "boats at noon"/i); const [w] = waited('nowhere'); assert.ok(w.came === 0, JSON.stringify(w)); });
await t.check('what our page shows after a press only is missing', () => { assert.equal(t.record('pressed').pass, false); assert.ok(texts('pressed').some((q) => /seven hundred/.test(q)), texts('pressed').join()); });
await t.check('nothing missing: no wait', () => { assert.equal(t.record('plain').pass, true, t.record('plain').reasons.join('; ')); assert.equal(waited('plain').length, 0); });
t.end();
