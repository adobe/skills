#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * actions-compare.mjs: what a press opens has to be readable on the screen where it is on the live page. Records only, no browser.
 *   node test/actions-past-screen.test.mjs
 */
import assert from 'node:assert/strict';
import { bothSay, compareActions, sayAction } from '../actions-compare.mjs';

const text = (t, x, y, w, h) => ({ k: 'text', t, x, y, w, h }); const place = (h) => h; const mail = 'builders@example.org';
const record = (...appeared) => ({ header: {}, words: [], links: [], controls: [{ kind: 'button', text: 'Who builds it?', says: 'Who builds it?', at: 'page', x: 20, y: 500, w: 320, h: 40, did: { by: 'press', appeared, gone: [], media: [], scroll: 0 } }] });
const said = (live, ours, width = 360) => compareActions(live, ours, { place, width }).problems.filter((p) => p.what === 'ends past the screen'); const live = record(text('Please write to', 47, 560, 266, 80), text(mail, 47, 618, 291, 22));

// larger type that does not wrap, in a box that scrolls sideways: the address is named, not the sentence around it
const wide = record(text('Please write to', 47, 560, 364, 85), text(mail, 47, 618, 364, 27)); const [one, ...none] = said(live, wide); assert.equal(none.length, 0);
assert.equal(sayAction(one), `action "Who builds it?" ends past the screen: "${mail}" by 51 px, on the live page it fits: 364 × 27 px here, 291 × 22 there`);
// not where it fits, where the screen is wider, where the live page's own ends there too, where it stands outside altogether, or where the same words come twice
assert.deepEqual([said(live, live), said(live, wide, 1440), said(wide, wide), said(live, record(text(mail, 400, 618, 364, 27))), said(live, record(text(mail, 47, 618, 364, 27), text(mail, 47, 900, 364, 27)))].map((p) => p.length), [0, 0, 0, 0, 0]);
// a second look at the live page where it runs out as well takes the fault away
assert.equal(bothSay([one], said(wide, wide), wide).length, 0); assert.equal(bothSay([one], said(live, wide), live).length, 1);
// a panel that ends elsewhere because a text in it is higher: that text is said first
const lower = compareActions(live, record(text('Please write to', 47, 560, 256, 175), text(mail, 47, 618, 256, 57)), { place, width: 360 }).problems.find((p) => p.what === 'another place'); assert.match(lower.detail, /^"builders@example\.org" is 256 × 57 px here, 291 × 22 there; .*bottom \+/);
console.log('actions-past-screen: all checks passed');
