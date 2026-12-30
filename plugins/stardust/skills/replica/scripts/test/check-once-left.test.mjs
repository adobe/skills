#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, a site whose button leaves the page by a script, with a real Chrome: freeze loads the first page that has it once more, uses the button last then and keeps the whole record;
 * the next page knows it already and is loaded once; ours is used in the same turn and passes.
 *   node test/check-once-left.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const JS = `document.querySelector('#go').addEventListener('click', () => setTimeout(() => { history.pushState({}, '', '/far'); document.querySelector('main').innerHTML = '<h1>Another page</h1><p>Its words</p>'; }, 200));
document.querySelector('#more').addEventListener('click', (e) => { e.target.nextElementSibling.hidden = !e.target.nextElementSibling.hidden; });\n`;
const s = await siteFixture('check-once-left', { slugs: ['index', 'shop'], width: 1440, code: { 'scripts/scripts.js': JS }, css: 'body{margin:0;font:16px/24px sans-serif}main{padding:20px}',
  body: (p) => `<main><h1>Page ${p}</h1><button id="go">Living places</button><p>Words of ${p}</p><button id="more">Opening hours</button><p hidden>From nine to five.</p><div style="height:900px;background:#cde"></div></main><script src="/scripts/scripts.js"></script>` });
if (!s) process.exit(0);
const live = (p) => JSON.parse(s.get(`stardust/replica/gates/all-1440/${p}/actions/record.json`)); const used = (r, name) => r.controls.find((c) => c.text === name).did;
const only = (p) => ['--only', p];
await s.check('the page is loaded once more, everything is used, and that is said nowhere as a fault', async () => {
  const r = await s.freeze(...only('index')); assert.equal(r.code, 0, r.out + r.err); assert.equal(s.loads.live, 2, r.out); const x = live('index'); assert.equal(x.left, undefined); assert.equal(x.again, true); assert.equal(used(x, 'Living places').goes, '/far'); assert.ok(used(x, 'Opening hours').appeared.length);
});
await s.check('the next page knows it and is loaded once; a freeze that is started again loads nothing', async () => {
  await s.freeze(...only('shop')); assert.equal(s.loads.live, 3); assert.equal(live('shop').left, undefined); assert.ok(used(live('shop'), 'Opening hours').appeared.length); await s.freeze(); assert.equal(s.loads.live, 3);
});
await s.check('ours is used in the same turn: both pages pass', async () => { const r = await s.run(); assert.equal(r.code, 0, r.out + r.err); assert.equal(s.record('shop').actions.problems.length, 0, r.out); });
s.end();
