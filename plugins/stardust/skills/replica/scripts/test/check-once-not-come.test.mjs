#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * A list that stands in the live page's frozen picture and had not come in the load in which the page was used: the page is used once more, once; what is missing again is said of the page,
 * which can pass; where the site has shown an error page nothing is loaded for it. Pure parts first, then with a real Chrome.
 *   node test/check-once-not-come.test.mjs
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { compareActions, notCome, sayNotCome } from '../actions-compare.mjs';
import { notComeLine } from '../check-once.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const item = (kind, text, y = 900, more = {}) => ({ kind, text, y, x: 40, w: 200, h: 20, state: 'visible', ...more }); const live = (words, more = {}) => ({ words, links: [], controls: [], ...more });
assert.deepEqual(notCome([item('heading', 'Our best walks'), item('text', 'Ten miles by the sea')], live(['Our best walks', 'Ten miles', 'by the sea'])), [], 'cut at another place is there');
assert.deepEqual(notCome([item('heading', 'Our best walks')], live(['Something else'])).map((x) => x.t), ['Our best walks'], 'a heading is enough');
assert.equal(notCome([item('text', 'One line of it'), item('text', 'Another small note')], live(['Something else'])).length, 0); assert.equal(notCome(['One line of it', 'Another small note', 'Third remark here'].map((t) => item('text', t)), live(['Something else'])).length, 3);
assert.deepEqual(notCome([item('heading', 'Our best walks', 900, { state: 'hidden' }), item('heading', 'Off the page', -10000), item('image', 'A picture of a dog')], live(['Something else'])), []);
assert.deepEqual(notCome([item('heading', 'Scene two of it')], live(['Something else'], { plays: [{ x: 0, y: 800, w: 600, h: 300 }] })), [], 'what plays by itself shows other words each time'); assert.deepEqual(notCome([item('heading', 'Our best walks')], live([])), [], 'nothing is known of that load');
assert.equal(notCome([item('button', 'Filters now please')].concat([1, 2].map((n) => item('text', `Card number ${n} here`))), live(['Else'], { controls: [{ text: 'Filters now please', says: '' }] })).length, 0, 'a control was there');
const l = notCome([item('heading', 'Our best walks', 1200)], live(['Else'])); const rec = { version: 11, url: 'https://a.test/', header: {}, controls: [], links: [], words: ['x'], notCome: l }; const { problems, notes } = compareActions(rec, { ...rec, notCome: undefined }, { place: (h) => h }); assert.deepEqual([problems, notes.map((n) => [n.what, n.detail])], [[], [['not compared', sayNotCome(l)]]]);
assert.match(notComeLine([{ slug: 'a', widths: { 360: { actions: { notes } } } }, { slug: 'b', widths: { 360: {} } }]), /^Not compared, for the live page itself was not complete: a 360 px: 1 text\(s\) of the live page had not come when it was used: "Our best walks" \(y 1200 to 1200\)\. /); assert.equal(notComeLine([{ slug: 'b' }]), '');
console.log('✓ what is missing is found by its words: a heading or three texts, not what is hidden, plays or was a control');

// The pictures are taken with every list there; then the pages are used in a load of their own, as a restarted freeze does: `once` lacks its list in the first of these loads, `never` in all.
let later = false; const uses = {}; const LIST = '<section><h2>Forty recipes for the winter</h2><p>A soup of roots and beans</p><p>Bread from the old oven</p></section>';
const gone = (p) => { if (!later) return false; uses[p] = (uses[p] || 0) + 1; return p === 'never' || (p === 'once' && uses[p] === 1); };
const t = await siteFixture('check-once-not-come', { slugs: ['once', 'never', 'fine'], css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:1800px;background:#e8eef7}[hidden]{display:none}\n', body: (p, side) => `<main><h1>Page ${p}</h1><button>Hours of ${p}</button><p hidden>From nine to five.</p>${side === 'live' && gone(p) ? '' : LIST}</main><script>document.querySelector('button').addEventListener('click', (e) => { const x = e.target.nextElementSibling; x.hidden = !x.hidden; });</script>` });
if (!t) process.exit(0);
const record = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/actions/record.json`));
await t.check('a list that had not come: the page is used once more; there it is, or it is named', async () => {
  const first = await t.freeze(); assert.equal(first.code, 0, first.out); for (const p of ['once', 'never', 'fine']) { assert.deepEqual(record(p).notCome, []); rmSync(join(t.cwd, `stardust/replica/gates/all-360/${p}/actions`), { recursive: true }); }
  later = true; const r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.deepEqual(Object.fromEntries(t.steps('used again').map((x) => [x.slug, [x.lacked, x.left]])), { once: [3, 0], never: [3, 3] }); assert.deepEqual(uses, { once: 2, never: 2, fine: 1 });
  assert.deepEqual(record('fine').notCome, []); assert.deepEqual(record('once').notCome, []); assert.equal(record('never').notCome.length, 3); assert.match(r.out, /freeze once 360: .* now it is there/); assert.match(r.out, /freeze never 360: a part of the live page had not come when it was used\. It was used once more: 3 text\(s\)/);
});
await t.check('the page passes, and the result says what was not compared', async () => { const r = await t.run(); assert.equal(t.record('never').pass, true, r.out); assert.match(r.out, /^Not compared, for the live page itself was not complete: never 360 px: 3 text\(s\)/m); });
await t.check('asked for once: a second freeze loads nothing for it', async () => { const n = t.steps('used again').length; const r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.equal(t.steps('used again').length, n); });
t.end();
