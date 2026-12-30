#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * actions-compare.mjs: what a visitor can use on our page and not on the live one, at this width, fails it. Records only, no browser.
 *   node test/actions-only-ours.test.mjs
 */
import assert from 'node:assert/strict';
import { bothSay, compareActions, sayAction } from '../actions-compare.mjs';

const control = (text, x, y, more = {}) => ({ kind: 'page', text, says: text, at: 'page', x, y, w: 110, h: 50, did: { by: 'press', appeared: [], gone: [], media: [], scroll: 0, goes: `/news?page=${text}` }, ...more });
const record = (controls, words = [], links = []) => ({ header: {}, controls, words, links }); const place = (h) => h;
const said = (live, ours) => compareActions(live, ours, { place, width: 360 }).problems.filter((p) => /not on the live page/.test(p.what));
const next = control('Next', 274, 7447); const last = control('Last', 248, 7497);

// the last page's link, which the live page hides on a phone
const [one, ...none] = said(record([next], ['Previous', 'Next', 'on the last Thursday of each month']), record([next, last])); assert.equal(none.length, 0);
assert.equal(sayAction(one), 'action "Last" is not on the live page at this width: it stands at x 248, y 7497: hidden there, or never there');
// shown there in another way: as a link, as a text, inside a panel, under a longer text
for (const live of [record([next, last]), record([next], ['Last']), record([next], [], [{ t: 'Last', href: '/x' }]), record([{ ...next, inside: [last] }])]) assert.deepEqual(said(live, record([next, last])), []);
assert.deepEqual(said(record([next], ['Read the whole story of the village today']), record([next, control('the whole story', 10, 900)])), []);
// nothing a visitor reads, not used, late, another company's, the header's, Close and the steps of a slider
for (const more of [{ text: '' }, { did: undefined, unused: 'no time left' }, { late: true }, { foreign: true }, { at: 'header' }, { text: 'Close', says: 'Close' }, { text: 'Slide 3', says: 'Slide 3' }]) assert.deepEqual(said(record([next]), record([next, { ...last, ...more }])), [], JSON.stringify(more));
// a card used as one, whose number and title are two texts of the live page, the title cut off in the record; and a button that the frozen picture shows
assert.deepEqual(said(record([next], ['Set foot on the bridge', 'It is open every day']), record([next, control('1 Set foot on the bridge It is open eve', 10, 900)])), []); assert.equal(said(record([next], ['Set foot on the bridge']), record([next, control('1 Set foot on the bridge Buy a map', 10, 900)])).length, 1);
assert.deepEqual(compareActions(record([next]), record([next, last]), { place, width: 360, seen: ['Last'] }).problems, []);
// the live page's own has no name and is told as missing: ours may be its copy
const mute = { ...control('', 40, 7497), href: '/news?page=9' }; const both = compareActions(record([next, mute]), record([next, { ...last, did: { ...last.did, goes: '/shop' } }]), { place, width: 360 }).problems; assert.deepEqual(both.map((p) => p.what), ['missing']);
// a second look at the live page that has it takes the fault away; one that has it not leaves it
const live2 = record([next, last]); assert.equal(bothSay([one], said(live2, record([next, last])), live2).length, 0); assert.equal(bothSay([one], said(record([next]), record([next, last])), record([next])).length, 1);
console.log('actions-only-ours: all checks passed');
