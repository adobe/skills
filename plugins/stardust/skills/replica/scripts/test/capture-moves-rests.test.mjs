#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * capture-moves.mjs with a real Chrome: a drawing of ours that rests between its movements, after every load at the same moment, gets the later pair of pictures too.
 *   node test/capture-moves-rests.test.mjs
 */
import assert from 'node:assert/strict';
import { PNG } from 'pngjs';
import { newContext, newPage, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { measureDrawings, measureOurs } from '../capture-moves.mjs';
import { wave } from './lib/drawings.mjs';

const browser = await openBrowser({ mode: 'chrome' }).catch(() => null); if (!browser) { console.log('skipped: no Chrome'); process.exit(0); }
const context = await newContext(browser, { viewport: { width: 360, height: 640 } }); let loads = 0;
/** `rest`: this many ms after the second picture of a load it begins to move; null = it always moves. */
const open = async (rest) => {
  const page = await newPage(context); loads += 1; let shots = 0;
  await page.setContent(`<body style="margin:0">${rest === null ? wave({ first: 0 }) : wave({ first: 0 }).replace('const t = first + now / 1000;', `const t = window.begun ? Math.max(0, now - window.begun - ${rest}) / 1000 : 0;`)}</body>`);
  return { page, close: () => page.close(), shot: async () => { shots += 1; if (shots === 2) await page.evaluate(() => { window.begun = performance.now(); }); return PNG.sync.read(await page.screenshot()); } };
};
try {
  const there = await open(null); const { moves: live } = await measureDrawings(there.page, { shot: there.shot, vh: 640 }); await there.close(); assert.equal(live.length, 1); assert.equal(live[0].moves, true); assert.equal(live[0].gap, 1);
  const look = async (rest) => { loads = 0; const o = await open(rest); const [r] = await measureOurs(o.page, live, { shot: o.shot, vh: 640, again: () => open(rest) }); await o.close(); return { ...r, loads }; };
  const rests = await look(2000); assert.equal(rests.moved, true, JSON.stringify(rests)); assert.equal(rests.loads, 1); console.log('ok - it rests while the first pair is taken and moves in the later one: it moves, no second load');
  const stands = await look(1e7); assert.equal(stands.moved, false, JSON.stringify(stands)); assert.equal(stands.loads, 2); console.log('ok - one that never moves still stands still, and two loads say so');
} finally { await browser.close(); }
