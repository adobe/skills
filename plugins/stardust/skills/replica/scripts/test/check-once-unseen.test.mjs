#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: an arrow of the live page takes its picture away, and the next one does not come while anybody looks. Ours does
 * nothing there: nobody knows whether that is right. The page stays open, and freeze uses the live page once more.
 *   node test/check-once-unseen.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const LIVE = "S.innerHTML='';const i=new Image();i.onload=()=>S.append(i);i.src='/never.png'"; const ways = { dead: '', same: LIVE };
const t = await siteFixture('check-once-unseen', { slugs: Object.keys(ways), css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:1500px}h1{margin:0}#stage{width:300px;height:200px}#stage b{display:block;height:200px;background:#c33}button{width:90px;height:30px}\n',
  body: (p, side) => `<main><h1>Page ${p}</h1><div id="stage"><b>The harbour in winter</b></div><button>Previous</button></main><script>const S=document.querySelector('#stage');document.querySelector('button').onclick=()=>{${side === 'live' ? LIVE : ways[p]}};</script>` });
if (!t) process.exit(0);
const why = (p) => t.record(p).reasons.join('\n'); const state = () => { const r = t.record('dead'); return [r.pass, r.owed, r.timeUp, r.fails]; }; const live = () => JSON.parse(t.get('stardust/replica/gates/all-360/dead/actions/record.json'));
let r = await t.freeze(); assert.equal(r.code, 0, r.out); const loads = t.loads.live;
r = await t.run();
await t.check('ours does nothing there: open, without a round, and told to use the live page once more; ours that does the same passes', () => {
  assert.equal(t.record('same').pass, true, why('same')); assert.deepEqual(state(), [false, true, 0, undefined], why('dead')); assert.match(why('dead'), /no fault of the page and no round used: .*action "Previous" has to be used on the live page once more/); assert.match(r.out, /dead — .*Start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze": it uses the live page once more/);
});
r = await t.run(); await t.check('another check without that changes nothing', () => assert.deepEqual(state(), [false, true, 0, undefined], why('dead')));
r = await t.freeze(); await t.check('freeze loads that page once, for its actions alone', () => { assert.equal(r.code, 0, r.out); assert.equal(t.loads.live, loads + 1); assert.match(r.out, /the actions of 1 recorded now/); assert.equal(live().again, true); });
r = await t.run(); await t.check('the live page showed the same: open and named', () => { assert.deepEqual(state(), [false, true, 1, undefined], why('dead')); assert.match(why('dead'), /action "Previous" not judged: .*in two looks/); });
r = await t.run(); await t.check('and so in the next check: nothing more to do for it', () => { assert.deepEqual(state(), [false, true, 2, undefined], why('dead')); assert.match(r.out, /dead — .*it stays open, list it in the report/); });
r = await t.freeze(); await t.check('freeze does not ask again', () => assert.equal(t.loads.live, loads + 1));
t.end();
