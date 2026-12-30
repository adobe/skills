#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: every live picture keeps the delivery point its page was answered from, and the check says it in one line when the
 * project itself was answered from another one. It changes no verdict.
 *   node test/check-once-served-from.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const G = 'stardust/replica/gates'; const SEEN = 'stardust/replica/served-from.json'; const LINE = /the live pictures were answered from FRA, this project from IAD \(airport codes of the nearest delivery point, no proof of a country\)/;
const t = await siteFixture('check-once-served-from', { slugs: ['news', 'quiet'], css: 'body{margin:0;font:16px/24px sans-serif}main{height:900px}\n', body: (p) => `<main><h1>${p} of the village</h1><p>The end of it</p></main>`,
  headers: (p, side) => (side === 'live' && p === 'news' ? { 'x-served-by': 'cache-iad-kiad7000001-IAD, cache-fra-eddf0000002-FRA', 'cf-ray': 'a1b2-IAD', server: 'cloudflare' } : {}) });
if (!t) process.exit(0);
const freeze = await t.freeze(); assert.equal(freeze.code, 0, freeze.out); const from = (slug) => JSON.parse(t.get(`${G}/all-360/${slug}/baseline.json`)).servedFrom;

await t.check('the live picture keeps the point nearest to us; one that names none says so; the project keeps the list', () => { assert.deepEqual(from('news'), { fastly: 'FRA' }); assert.equal(from('quiet'), 'not known'); assert.deepEqual(JSON.parse(t.get(SEEN)), { fastly: ['FRA'] }); });
await t.check('the same place: no line', async () => { const r = await t.run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /were answered from/); assert.doesNotMatch(t.get(`${G}/check/summary.md`), /were answered from/); });
await t.check('another place: one line in the output and in the summary, and the pages pass all the same', async () => {
  t.put(SEEN, JSON.stringify({ fastly: ['IAD'] })); const r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal(r.out.match(/were answered from/g)?.length, 1, r.out); assert.match(r.out, LINE); assert.match(t.get(`${G}/check/summary.md`), LINE); assert.equal(t.record('news').pass, true);
});
await t.end();
