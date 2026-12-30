#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, a page with two buttons that leave it by a script, with a real Chrome: on ours the first one that is pressed leaves the page, and the other one is used in a load of its own. It never
 * gets the live page's answer for its own: one that is dead here fails the page, and so does a button that leaves the page only here.
 *   node test/check-once-left-ours.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const script = (p, side) => { // `dead`: ours does nothing where the live one leaves. `away`: ours leaves the page where the live one opens a line
  const ours = side === 'build'; const leaves = "const leave = (to) => setTimeout(() => { history.pushState({}, '', to); document.querySelector('main').innerHTML = '<h1>Another page</h1><p>Its words</p>'; }, 200);";
  return `<script>${leaves}document.querySelector('#go').onclick = () => { ${ours && p === 'dead' ? '' : "leave('/far')"} }; document.querySelector('#look').onclick = () => leave('/looked');
document.querySelector('#hours').onclick = (e) => { ${ours && p === 'away' ? "leave('/hours')" : 'const n = e.target.nextElementSibling; n.hidden = !n.hidden'} };</script>`;
};
const s = await siteFixture('check-once-left-ours', { slugs: ['index', 'dead', 'away'], width: 1440, css: 'body{margin:0;font:16px/24px sans-serif}main{padding:20px}',
  body: (p, side) => `<main><h1>Page ${p}</h1><button id="hours">Opening hours</button><p hidden>From nine to five.</p><p>Words of ${p}</p><button id="go">Living places</button><p>More words</p><button id="look">Look up</button><div style="height:900px;background:#cde"></div></main>${script(p, side)}` });
if (!s) process.exit(0);
const live = (p) => JSON.parse(s.get(`stardust/replica/gates/all-1440/${p}/actions/record.json`)); const said = (p) => s.record(p).actions.problems; const did = (r, name) => r.controls.find((c) => c.text === name).did;
await s.check('live: both are known by where they lead, one of them from the load before, and that is in the record', async () => {
  const r = await s.freeze(); assert.equal(r.code, 0, r.out); for (const p of ['index', 'dead', 'away']) { assert.equal(live(p).left, undefined, p); assert.deepEqual([did(live(p), 'Look up').goes, did(live(p), 'Living places').goes, did(live(p), 'Living places').before], ['/looked', '/far', true], p); }
});
const run = await s.run();
await s.check('ours like the live page: the second one is pressed in a load of its own, and the page passes', async () => {
  assert.deepEqual(said('index'), [], run.out); assert.ok(s.record('index').pass, run.out); assert.deepEqual(s.steps('actions').filter((x) => x.owed).map((x) => [x.slug, x.owed, x.left]).sort(), [['away', 'Living places', 0], ['dead', 'Living places', 0], ['index', 'Living places', 0]]);
});
await s.check('one that is dead on ours is a fault, though the live page leaves by it', async () => { assert.ok(!s.record('dead').pass, run.out); assert.deepEqual(said('dead').map((p) => [p.control.join(), p.what]), [['Living places', 'does nothing']]); });
await s.check('one that leaves only our page is named', async () => { assert.ok(!s.record('away').pass, run.out); assert.ok(said('away').some((p) => p.control.join() === 'Opening hours' && !p.time), JSON.stringify(said('away'))); assert.ok(!said('away').some((p) => p.control.join() === 'Living places'), 'it was used in its own load'); });
s.end();
