#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** Numbers the live page changes by itself, read from the frozen looks. No browser.   node test/changing.test.mjs */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { changing, judgeChanging, looksOf } from '../changing.mjs';
import { ownerPart, widthPart } from '../dynamics-check.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const look = (...own) => ({ dom: { children: own.map((t) => ({ own: t })) } });

check('the same text with other digits at another width is found, once, without the texts around it', () => {
  assert.deepEqual(changing([look('Since 1999', '105 shares', 'Now 105 shares here'), look('Since 1999', '142 shares', 'Now 142 shares here')]), [['105 shares', '142 shares']]);
});
check('no change of the page: a text at one width only, and a list whose numbers differ inside one look', () => {
  assert.deepEqual(changing([look('Step 1', 'Step 2', 'Call 555'), look('Step 2')]), []); assert.deepEqual(changing([look('Since 1999')]), []);
});
const count = (own, more = {}) => ({ nodes: [{ own }], dom: ['main', null, -1, ['p', { class: 'n' }, own === null ? -1 : 0], ...(more.list ? [['p', { class: 'n' }, 0]] : [])] });
check('a number in one look and nothing in another is found; hidden there, a word, one digit or one of a list is not', () => {
  assert.deepEqual(changing([count('8,092'), count('')]), [['8,092']]); assert.deepEqual(changing([count('8,092'), { nodes: [], dom: ['main', null, -1] }]), [['8,092']]);
  for (const [a, b] of [[count('8,092'), count(null)], [count('Since 1999'), count('')], [count('5'), count('')], [count('8,092', { list: 1 }), count('')], [count('8,092'), count('8,092')]]) assert.deepEqual(changing([a, b]), []);
  assert.deepEqual(changing([count('105'), count('142'), count('')]).length, 1, 'named once');
});
const digits = (t) => ({ nodes: [...t].map((own) => ({ own })), dom: ['p', null, -1, ...[...t].map((x, i) => ['span', null, i])] });
check('what goes by the width is no change: a carousel\'s position, the links of a pager; a text with words is', () => {
  for (const [a, b] of [['1 / 5', '1 / 3'], ['1/12', '1/4'], ['2 of 3', '2 of 6'], ['1–4', '1–2']]) assert.deepEqual(changing([look(a), look(b)]), [], a);
  assert.deepEqual(changing([digits('12345'), digits('123')]), []); assert.equal(changing([look('6 of 7 available'), look('4 of 7 available')]).length, 1);
});
check('a running number with one element per digit is found, as one number', () => {
  assert.deepEqual(changing([digits('1.77407962%'), digits('1.77408038%')]), [['1.77407962%', '1.77408038%']]); assert.deepEqual(changing([digits('1.774%'), digits('1.774%')]), []); assert.equal(changing([digits('8092'), digits('8114')]).length, 1);
});
check('the looks of a page are found in both places, and those of a page with a longer name are not taken', () => {
  const g = mkdtempSync(join(tmpdir(), 'looks-')); for (const d of ['all-360/a', 'a-1440', 'a-b-1440', 'all-360/a-b']) { mkdirSync(join(g, d), { recursive: true }); writeFileSync(join(g, d, 'live-snapshot.json'), JSON.stringify(look(d))); }
  assert.deepEqual(looksOf(g, 'a').map((l) => l.dom.children[0].own).sort(), ['a-1440', 'all-360/a']); rmSync(g, { recursive: true });
});
const page = { path: '/a', values: [['105 shares', '142 shares']], html: '<p>105 <b>shares</b></p>' }; const loaded = { ...page, html: '<div class="count"></div>' };
const feature = (here) => [{ updates: { source: 'https://api.example.org', here }, checks: [{ type: 'dom-count', path: '/a' }] }]; const ok = (x) => judgeChanging({ pages: [page], ...x })[0].pass;
check('it fails until it is loaded by a feature of that page, or named with its source', () => {
  assert.equal(ok({}), false); assert.match(judgeChanging({ pages: [page] })[0].detail, /"105 shares" \/ "142 shares"/);
  assert.equal(ok({ pages: [loaded] }), false, 'not in our document, and no feature brings it'); assert.equal(ok({ pages: [loaded], features: feature('/shares.json') }), true); assert.equal(ok({ pages: [loaded], features: feature('author') }), false); assert.equal(ok({ pages: [loaded], features: feature('nobody') }), false, 'the page\'s menu does not bring a number');
  assert.equal(ok({ fixed: [{ value: '120 shares', on: ['/a', '/b'], source: 'its API' }] }), true, 'typed on another day'); assert.equal(ok({ fixed: [{ value: '120 shares', on: '/b', source: 'its API' }] }), false); assert.equal(ok({ fixed: [{ value: '120 shares', on: '/a' }] }), false, 'no source');
  assert.equal(ok({ fixed: [{ value: '105 shares', on: '/a', why: 'by width' }] }), true); assert.equal(ok({ fixed: [{ value: '105 shares', on: '/a', why: 'it changes' }] }), false, 'no other reason counts');
});
check('the report names a written value to the owner', () => assert.match(ownerPart([], [{ value: '120 shares', on: '/a', source: 'its API' }]).join('\n'), /Written down, gets old\*\*: "120 shares" on \/a\. On the source it comes from its API/));
check('a number that differs by width on purpose is listed, and is not the owner\'s', () => {
  const by = [{ value: 'Slide 1 of 5', on: '/a', why: 'by width' }]; assert.deepEqual(ownerPart([], by), []); assert.match(widthPart(by).join('\n'), /by width[\s\S]*no check has proved it[\s\S]*"Slide 1 of 5" on \/a/); assert.deepEqual(widthPart([{ value: '1', on: '/a', source: 's' }]), []);
});
console.log(failed ? `\nchanging: ${failed} check(s) failed` : '\nchanging: all checks passed'); process.exit(failed ? 1 : 0);
