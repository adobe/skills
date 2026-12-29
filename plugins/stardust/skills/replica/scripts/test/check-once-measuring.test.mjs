#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: our copy loads the customer's tag manager after "Accept", which every load of the check presses. Nothing is sent, the
 * page draws as if the tag had come, no picture waits for it, and the check says which pages ask.
 *   node test/check-once-measuring.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

// the name leads nowhere: a request that is let out fails, and the page shows it. On the live side nothing is asked
const tag = `const s = document.createElement('script'); s.src = 'http://none.googletagmanager.com/tag.js'; s.onerror = () => { const d = document.createElement('div'); d.style.height = '300px'; d.textContent = 'The tag failed'; document.querySelector('main').append(d); }; document.head.append(s);`;
const bar = (side) => `<div id="onetrust-banner-sdk" style="position:fixed;bottom:0;left:0;right:0;height:80px;background:#ccc"><button id="onetrust-accept-btn-handler">Accept</button></div><script>document.querySelector('#onetrust-accept-btn-handler').onclick = () => { document.querySelector('#onetrust-banner-sdk').remove(); ${side === 'live' ? '' : tag} };</script>`;
const t = await siteFixture('check-once-measuring', { slugs: ['home'], css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{background:#e8eef7}\n', body: (p, side) => `<main><h1>Page ${p}</h1><p>Some words of the page.</p></main>${bar(side)}` });
if (!t) process.exit(0);
const freeze = await t.freeze(); const r = await t.run();
await t.check('the page passes: the tag was answered here', () => { assert.equal(freeze.code, 0, freeze.out); assert.equal(r.code, 0, r.out); assert.ok(t.record('home').pct < 0.1); });
await t.check('the check says so, and the capture keeps it', () => {
  assert.match(r.out, /1 page\(s\) ask for measuring services on this test address \(home: none\.googletagmanager\.com\)/);
  assert.deepEqual(JSON.parse(t.get('stardust/replica/gates/all-360/home/eds.capture.json')).keptIn, { 'none.googletagmanager.com': 1 });
});
await t.check('the live page is let alone', () => assert.ok(!t.get('stardust/replica/gates/all-360/home/live-snapshot.json').includes('keptIn')));
await t.check('no picture waited for it', () => assert.ok(t.steps('picture').every((x) => !x.restless), JSON.stringify(t.steps('picture'))));
t.end();
