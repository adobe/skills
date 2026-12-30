#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * actions-compare.mjs: a Close button has to take away what it takes away on the live page. Records only, no browser.
 *   node test/actions-close.test.mjs
 */
import assert from 'node:assert/strict';
import { compareActions, sayAction } from '../actions-compare.mjs';

const text = (t, y) => ({ k: 'text', t, x: 40, y, w: 200, h: 20 });
const record = (...gone) => ({ header: {}, words: [], links: [], controls: [{ kind: 'button', text: 'Close', says: 'Close', at: 'page', x: 300, y: 20, w: 40, h: 40, did: { by: 'press', appeared: [], gone, media: [], scroll: 0 } }] });
const said = (live, ours) => compareActions(live, ours, { place: (h) => h, width: 360 }).problems.map(sayAction); const live = record(text('Our newsletter', 40), text('Once a month', 80));

assert.deepEqual(said(live, record(text('Our newsletter', 60), text('Once a month', 90))), []);
assert.deepEqual(said(live, record(text('Our newsletter', 40))), ['action "Close" hides something else: stays: once a month']);
assert.match(said(live, record(text('Our newsletter', 40), text('Once a month', 80), text('Opening hours', 300)))[0], /^action "Close" hides something else: is gone: opening hours$/);
assert.match(said(live, record())[0], /^action "Close" hides nothing/);
console.log('actions-close: all checks passed');
