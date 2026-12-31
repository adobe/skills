#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * capture-moves.mjs through check-once.mjs, with a real Chrome: an animation that repeats every second or twice a second looks the same in pictures one and three
 * seconds apart. It is seen all the same, on the live page and on ours, and one of ours that stands still fails.
 *   node test/check-once-moves-period.test.mjs
 */
import assert from 'node:assert/strict';
import { bar, drawings } from './lib/drawings.mjs';

const every = (s, still = '') => `<style>.bar{animation-duration:${s}s!important;${still}}</style>${bar}`;
const t = await drawings('check-once-moves-period', { second: [every(1), every(1)], half: [every(0.5), every(0.5)], stands: [every(1), every(1, 'animation:none!important')] });
if (!t) process.exit(0);
const f = await t.freeze(); assert.equal(f.code, 0, f.out); const moves = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`)).moves.map(({ kind, moves: m, share }) => ({ kind, m, share }));
await t.check('the live page: both are seen to move', () => { for (const p of ['second', 'half', 'stands']) { const l = moves(p); assert.equal(l.length, 1, p); assert.equal(l[0].m, true, `${p}: ${JSON.stringify(l)}`); } });
await t.run();
await t.check('ours moves the same way and passes; one that stands still fails', () => {
  for (const p of ['second', 'half']) assert.equal(t.record(p).pass, true, t.record(p).reasons.join()); assert.equal(t.record('stands').pass, false); assert.match(t.record('stands').reasons.join(), /moves on the live page and stands still here/);
});
t.end();
