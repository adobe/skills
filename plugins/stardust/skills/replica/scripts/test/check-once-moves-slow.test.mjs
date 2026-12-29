#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * capture-moves.mjs through check-once.mjs, with a real Chrome: a slow drawing, one that is gone when less motion is asked for, and animations without an end.
 *   node test/check-once-moves-slow.test.mjs
 */
import assert from 'node:assert/strict';
import { bar, drawings, wave } from './lib/drawings.mjs';

const t = await drawings('check-once-moves-slow', { // [live, ours]
  slow: [wave({ speed: 0.07, first: 0 }), wave({ speed: 0.07, first: 4 })], nothing: [wave({ empty: true }), wave({ empty: true })], bars: [wave() + bar, wave() + bar], barstill: [bar, bar],
});
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); const G = 'stardust/replica/gates/all-360'; const base = (p) => JSON.parse(t.get(`${G}/${p}/baseline.json`)); const said = (p) => `${t.record(p).reasons.join('\n')}\n${JSON.stringify(base(p).moves.map(({ cells, colours, ...x }) => x))}\n${r.out}`;
await t.check('a slow one is found by a second pair, three seconds apart; an animation has its name; with nothing drawn when less motion is asked for, the record says so', () => {
  assert.equal(base('slow').moves[0].gap, 3); assert.equal(base('slow').moves[0].moves, true, JSON.stringify(base('slow').moves[0])); assert.equal(base('barstill').moves[0].kind, 'animation'); assert.match(base('barstill').moves[0].name, /div\.bar \(run\)/);
  assert.equal(base('nothing').moves[0].still.replaced, false); assert.match(base('nothing').moves[0].still.why, /shows no drawing there/); assert.equal(t.loads.live, 4 + 3);
});
r = await t.run(); const summary = t.get('stardust/replica/gates/check/summary.md');
await t.check('ours is as slow: it passes', () => { assert.equal(t.record('slow').pass, true, said('slow')); });
await t.check('an animation without an end: ours has to move too; that it goes on when less motion is asked for is only told', () => {
  assert.equal(t.record('bars').pass, true, said('bars')); assert.match(summary, /bars: 360: the animation at y \d+ [^\n]*stands still on the live page when less motion is asked for, ours goes on\. Only told/);
  assert.equal(t.record('barstill').pass, false); assert.match(t.record('barstill').reasons.join(), /an animation at y \d+ [^\n]*moves on the live page and stands still here/, said('barstill'));
});
await t.check('no full drawing with less motion: the moment of the picture counts as before, and the note says why', () => { assert.match(summary, /nothing: 360: the drawing at y \d+ [^\n]*is compared at the moment of the picture: it shows no drawing there/); });
t.end();
