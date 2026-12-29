#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * capture-moves.mjs through check-once.mjs, with a real Chrome, at a width where nobody asks whether ours moves: both sides stand at the first frame.
 *   node test/check-once-moves-wide.test.mjs
 */
import assert from 'node:assert/strict';
import { bar, drawings } from './lib/drawings.mjs';

const t = await drawings('check-once-moves-wide', { bars: [bar, bar] }, { width: 768 }); if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out); const base = JSON.parse(t.get('stardust/replica/gates/all-768/bars/baseline.json')); r = await t.run();
await t.check('an animation without an end is not asked for at 768, and compared at its first frame', () => { assert.deepEqual(base.moves, []); assert.equal(t.record('bars').pass, true, r.out); assert.ok(t.record('bars').pct < 0.1, r.out); });
t.end();
