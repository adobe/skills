#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: the telemetry of our own page (sampleRUM in aem.js) counts one page view in a hundred by chance, and that view waits longer
 * and can look different. In a check it counts none, in the picture, the reading and the use of the actions. The live page is left as it is.
 *   node test/check-once-counted.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

// as aem.js: the page may set a rate; "off" chooses nobody. Whoever is chosen here gets a box of 300 px, on the live side whoever is not
const script = (side) => `<script>window.SAMPLE_PAGEVIEWS_AT_RATE = 'high'; const off = window.SAMPLE_PAGEVIEWS_AT_RATE === 'off'; if (off === ${side === 'live'}) { const d = document.createElement('div'); d.style.height = '300px'; d.textContent = 'Counted'; document.querySelector('main').prepend(d); setTimeout(() => {}, 10000); }</script>`;
const t = await siteFixture('check-once-counted', { slugs: ['home'], css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{background:#e8eef7}\n', body: (p, side) => `<main><h1>Page ${p}</h1><button onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">More</button><p hidden>More about it</p><p>Our news</p></main>${script(side)}` });
if (!t) process.exit(0);
const freeze = await t.freeze(); const r = await t.run();
await t.check('the live page keeps its rate, ours counts nobody: both without the box, and it passes with its actions', () => {
  assert.equal(freeze.code, 0, freeze.out); assert.equal(r.code, 0, r.out); assert.ok(!t.get('stardust/replica/gates/all-360/home/live-snapshot.json').includes('"Counted"')); assert.ok(t.record('home').pct < 0.1); assert.equal(t.steps('actions').length, 1);
});
await t.check('no picture waited for a timer of the telemetry', () => assert.ok(t.steps('picture').every((x) => !x.restless), JSON.stringify(t.steps('picture'))));
t.end();
