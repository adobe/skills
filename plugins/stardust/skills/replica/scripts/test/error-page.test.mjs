#!/usr/bin/env node
/* eslint-disable max-len */
/**
 * check-once.mjs freeze: a live page that shows an error at one width is captured there once more, later, and never a third time. The pure parts first (--pure: only
 * those), then real Chrome with local servers.   node test/error-page.test.mjs [--pure]
 */
import assert from 'node:assert/strict';
import { errorLines, errorTexts, errorWidths } from '../error-page.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

let failed = 0; const check = (n, f) => { try { f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${e.message}`); } };
check('the words of a failure, drawn; not a plain sentence with one of them, not a hidden one', () => {
  const page = (...l) => ({ elements: { rows: l.map(([, flags = 1]) => [0, -1, -1, 'p', 0, 0, 9, 9, flags]) }, nodes: Object.fromEntries(l.map(([own], i) => [i, { own }])) });
  for (const t of ['Sorry, something went wrong. Please try again in a few minutes', 'This content is unavailable', 'Results could not be loaded', 'We’re unable to load the map', 'An error occurred', '502 Bad Gateway', 'Too many requests']) assert.deepEqual(errorTexts(page([t])), [t], t);
  for (const t of ['How to avoid errors in your garden', 'Try again and again: the art of bread', 'What went wrong at the battle', 'Unable to swim? Learn here', 'We were unable to find a match.', '']) assert.deepEqual(errorTexts(page([t])), [], t); assert.deepEqual(errorTexts(page(['Something went wrong', 0])), []); assert.deepEqual(errorTexts(), []);
});
check('an error is what most other widths do not show; words that stand at every width, or at half of them, are the page\'s own', () => {
  const l = (...x) => new Map(x.map((t, i) => [[360, 768, 1024, 1440][i], t])); assert.deepEqual(errorWidths(l([], ['a'], [], [])), [{ width: 768, words: ['a'] }]); assert.deepEqual(errorWidths(l(['a'], ['a'], ['a'], ['a'])), []); assert.deepEqual(errorWidths(l(['a'], ['a'], ['a', 'b'], [])), [{ width: 1024, words: ['b'] }]); assert.deepEqual(errorWidths(l(['a'])), []);
});
check('both ends are said', () => { const x = errorLines([{ slug: 'p', width: 768, error: ['a'], taken: true }, { slug: 'q', width: 360, error: ['b'], taken: false }, { slug: 'r', elements: [] }]); assert.equal(x.length, 2); assert.match(x[0], /captured again: p 768 \("a"\)$/); assert.match(x[1], /a minute later too: q 360 \("b"\)\. /); assert.deepEqual(errorLines([]), []); });
if (failed || process.argv.includes('--pure')) process.exit(failed ? 1 : 0);

process.env.STARDUST_ERROR_AGAIN_MS = '3000'; const n = {}; const came = {}; const bad = { once: [2], stays: [2, 4, 5, 6] };
const t = await siteFixture('error-page', { slugs: ['once', 'stays', 'help'], css: 'body{margin:0;font:16px/24px sans-serif}main{height:900px;background:#eef}\n', width: '360,768,1024', body: (p, side) => {
  const k = side === 'live' ? (n[p] = (n[p] || 0) + 1) : 0; if (k) (came[p] = came[p] || []).push(Date.now()); return `<main><h1>Page ${p}</h1>${(bad[p] || []).includes(k) || p === 'help' ? '<p class="fail">Sorry, something went wrong. Please try again later.</p>' : '<ul><li>One</li><li>Two</li></ul>'}</main>`;
} });
if (!t) process.exit(0);
const G = 'stardust/replica/gates'; const again = (slug) => { try { return JSON.parse(t.get(`${G}/check/frozen-again.json`)).filter((x) => x.slug === slug); } catch { return []; } }; const wrong = (slug, w) => /went wrong/.test(t.get(`${G}/all-${w}/${slug}/live-snapshot.json`)); const freeze = (slug) => t.freeze('--max-browsers', '1', '--only', slug);
let r = await freeze('once');
await t.check('an error at one width: one more load, after the pause, and that one is the reference', () => { assert.equal(r.code, 0, r.out); assert.equal(n.once, 4); assert.ok(came.once[3] - came.once[1] >= 3000); assert.deepEqual([360, 768, 1024].map((w) => wrong('once', w)), [false, false, false]); assert.deepEqual(again('once').map((x) => [x.width, x.taken, x.loads]), [[768, true, 1]]); assert.match(r.out, /showed an error at first and was captured again: once 768/); });
r = await freeze('stays');
await t.check('the error is there again: said, and nobody loads a third time, not to compare its elements either', async () => { assert.equal(r.code, 0, r.out); assert.equal(n.stays, 4); assert.equal(wrong('stays', 768), true); assert.match(r.out, /an error, a minute later too: stays 768/); r = await freeze('stays'); assert.equal(n.stays, 4); });
r = await freeze('help');
await t.check('a page that says it at every width means it', () => { assert.equal(r.code, 0, r.out); assert.equal(n.help, 3); assert.deepEqual(again('help'), []); });
t.end();
