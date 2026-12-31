#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** Near which delivery point the live site answered, read from answers that come anyway. No browser, no request.   node test/served-from.test.mjs */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { NOT_KNOWN, keepPoints, placesLine, pointIn, pointsHere, watchPoints } from '../served-from.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
const FASTLY = { 'x-served-by': 'cache-iad-kiad7000001-IAD, cache-fra-eddf0000002-FRA' };

check('the last point of the list is the nearest', () => { assert.deepEqual(pointIn(FASTLY), ['fastly', 'FRA']); assert.deepEqual(pointIn({ 'x-served-by': 'cache-zrh1-ZRH' }), ['fastly', 'ZRH']); });
check('two networks: never the point the inner one names near the server, whatever `server` says', () => {
  assert.deepEqual(pointIn({ ...FASTLY, 'cf-ray': 'a1b2-IAD', server: 'cloudflare' }), ['fastly', 'FRA']); assert.deepEqual(pointIn({ ...FASTLY, 'x-amz-cf-pop': 'IAD12-P1' }), ['fastly', 'FRA']);
  assert.deepEqual(pointIn({ 'x-amz-cf-pop': 'MXP64-P1', 'cf-ray': 'a1b2-IAD' }), ['cloudfront', 'MXP']); assert.deepEqual(pointIn({ 'cf-ray': 'a1b2-ZRH' }), ['cloudflare', 'ZRH']);
});
check('an answer that names none, or something else under that name', () => { for (const h of [undefined, {}, { 'x-served-by': 'web-01' }, { 'x-served-by': 'node-ABC' }, { server: 'cloudflare' }, { 'x-amz-cf-pop': 'x' }]) assert.equal(pointIn(h), null, JSON.stringify(h)); });
check('of one load the first point of each network; none is said as not known', () => {
  let on; const page = { on: (what, fn) => { on = fn; } }; const points = watchPoints(page); assert.equal(points(), NOT_KNOWN); const answer = (h) => on({ headers: () => h }); answer({}); answer(FASTLY); answer({ 'x-served-by': 'cache-ams1-AMS' }); on({ headers: () => { throw new Error('gone'); } }); answer({ 'cf-ray': '1-ZRH' });
  assert.deepEqual(points(), { fastly: 'FRA', cloudflare: 'ZRH' });
});
check('the project keeps every point it has seen, once', () => {
  const dir = mkdtempSync(join(tmpdir(), 'served-from-')); const f = join(dir, 'a', 'b.json'); keepPoints(NOT_KNOWN, f); keepPoints(null, f); assert.equal(pointsHere(f), null); keepPoints({ fastly: 'FRA', cloudflare: 'ZRH' }, f); keepPoints(['fastly', 'AMS'], f); keepPoints(['fastly', 'FRA'], f); assert.deepEqual(pointsHere(f), { fastly: ['FRA', 'AMS'], cloudflare: ['ZRH'] }); rmSync(dir, { recursive: true, force: true });
});
check('one line only where both name points of one network and share none', () => {
  assert.equal(placesLine([{ fastly: 'FRA' }], { fastly: ['AMS', 'FRA'] }), ''); assert.equal(placesLine([{ fastly: 'FRA' }], { cloudflare: ['IAD'] }), ''); assert.equal(placesLine([{ fastly: 'FRA', cloudflare: 'ZRH' }], { fastly: ['HHN'], cloudflare: ['ZRH'] }), ''); assert.equal(placesLine([NOT_KNOWN, undefined], { fastly: ['IAD'] }), ''); assert.equal(placesLine([{ fastly: 'FRA' }], null), '');
  assert.match(placesLine([{ fastly: 'FRA' }, { fastly: 'AMS' }, NOT_KNOWN], { fastly: ['IAD'] }), /^the live pictures were answered from FRA, AMS, this project from IAD \(airport codes of the nearest delivery point, no proof of a country\): /);
});
console.log(failed ? `\nserved-from: ${failed} failed` : '\nserved-from: all checks passed'); process.exit(failed ? 1 : 0);
