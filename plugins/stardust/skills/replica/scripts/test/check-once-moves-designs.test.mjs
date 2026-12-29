#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, real Chrome: a page with a drawing that moves by itself (capture-moves.mjs) and a place that shows one of several designs in turn (designs.mjs).
 * Both are asked in one run, each fails by itself, and with both right the page passes.
 *   node test/check-once-moves-designs.test.mjs
 */
import assert from 'node:assert/strict';
import { drawings, wave } from './lib/drawings.mjs';

const cards = (turns) => `<div class="list" style="position:relative;height:200px">${['070', '007', '700'].map((c, i) => `<div class="card" style="position:absolute;inset:0;color:#fff;background:#${c};visibility:${i ? 'hidden' : 'visible'}">Card ${i + 1}</div>`).join('')}</div>${turns ? '<script>{ const l = [...document.querySelectorAll(".card")]; let n = 0; setInterval(() => { n = (n + 1) % 3; l.forEach((e, i) => { e.style.visibility = i === n ? "visible" : "hidden"; }); }, 3000); }</script>' : ''}`;
const live = wave() + cards(true); const t = await drawings('check-once-moves-designs', { both: [live, live], card: [live, wave() + cards(false)], drawing: [live, wave({ still: true }) + cards(true)] });
if (!t) process.exit(0);
const freeze = await t.freeze(); const r = await t.run(); const said = (p) => t.record(p).reasons.join('\n');
await t.check('the freeze notes the drawing and watches the cards of each page', () => { // on a slow machine one of the three can be missed in 30 s: two are enough to compare with
  assert.equal(freeze.code, 0, freeze.out); for (const p of ['both', 'card', 'drawing']) { assert.equal(JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`)).moves[0].moves, true, p); const [x] = JSON.parse(t.get(`stardust/replica/gates/check/designs/${p}.json`)).places; assert.ok(x.shots && x.shots.length > 1, `${p}: ${JSON.stringify(x)}`); }
});
await t.check('both right: it passes', () => assert.equal(t.record('both').pass, true, `${said('both')}\n${r.out}`));
await t.check('cards that stand still fail, and the drawing beside them does not', () => { assert.match(said('card'), /3 designs stand in one place .*ours never changes there/); assert.doesNotMatch(said('card'), /a drawing at/); });
await t.check('a drawing that stands still fails, and the cards beside it do not', () => { assert.match(said('drawing'), /a drawing at y \d+ \(canvas, 320×240\) moves on the live page and stands still here/); assert.doesNotMatch(said('drawing'), /designs stand in one place/); });
await t.end();
