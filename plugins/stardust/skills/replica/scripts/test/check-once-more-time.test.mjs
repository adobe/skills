#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: the live page has more controls than one load has time for. The freeze loads it again for the rest alone, two times at most, after all first records, and what is seen then goes
 * into the same record; ours is compared with all of it. A live page that is another one in every load (another height) is joined with nothing: its controls stay open, named, and the page does not pass.
 *   node test/check-once-more-time.test.mjs
 */
import assert from 'node:assert/strict';
import { UNUSED, nameOf } from '../actions-compare.mjs';
import { joinMissing, missingOf, waysTo } from '../actions-use.mjs';
import { noTimeLine } from '../check-once.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const c = (text, more = {}) => ({ kind: 'button', at: 'main', text, ...more }); const did = (t) => ({ did: { appeared: [{ k: 'text', t }], gone: [], picture: { f: '1.png', y: 0 } } }); const time = { unused: UNUSED.time };
const rec = (controls, more = {}) => ({ version: 12, header: { key: 'h' }, height: 900, controls, forms: [], requests: [], restless: [], ms: 10, used: 1, tries: 1, late: 0, ...more });
const first = () => rec([c('A', { ...did('a'), inside: [c('In', did('in')), c('In', time)] }), c('B', time), c('C', time)], { left: { after: 'A', to: '/x', lost: 0 } });
assert.deepEqual(waysTo([c('Pin', { ...did('a'), closed: false }), c('B', { ...did('b'), closed: true }), c('×', { ...time, late: true, came: 'Pin' })]), ['button × 0', 'button Pin 0\n'], 'one that came later is brought by the press before it'); assert.deepEqual(waysTo(first().controls), missingOf(first().controls)); assert.deepEqual(missingOf(first().controls), ['button A 0\nbutton In 1', 'button B 0', 'button C 0']);
{
  const r = first(); const next = rec([c('A', { ...did('other'), inside: [c('In', { unused: UNUSED.left }), c('In', did('second'))] }), c('B', did('b')), c('C', { unused: UNUSED.reach })]); assert.deepEqual(joinMissing(r, next, (f) => `more-${f}`), { joined: 2, why: null });
  assert.equal(r.controls[0].did.appeared[0].t, 'a', 'what was seen first stands'); assert.equal(r.controls[0].inside[1].did.appeared[0].t, 'second'); assert.equal(r.controls[1].did.picture.f, 'more-1.png'); assert.deepEqual(missingOf(r.controls), ['button C 0']); assert.deepEqual([r.late, r.more.loads, r.more.joined, r.left], [1, 1, 2, undefined]);
}
for (const [next, why] of [[rec(first().controls, { height: 901 }), /901 px high, not 900/], [rec(first().controls, { header: { key: 'x' } }), /header/], [rec(first().controls, { version: 13 }), /version/], [rec([c('B', did('b')), c('A'), c('C')]), /list/], [null, /could not be used/]]) { const r = first(); const x = joinMissing(r, next); assert.equal(x.joined, 0); assert.match(x.why, why); assert.equal(missingOf(r.controls).length, 3); assert.equal(r.more.loads, 1); }
{ const r = first(); joinMissing(r, rec([c('A', { ...did('a'), inside: [c('Out'), c('In', did('x'))] }), c('B', did('b')), c('C', did('c'))])); assert.deepEqual(missingOf(r.controls), ['button A 0\nbutton In 1'], 'a panel with another list in it is not joined'); }
assert.equal(noTimeLine([{ slug: 'a', widths: { 360: { actions: { problems: [{ control: ['A', 'In'], there: true, time: true }, { control: ['Own'], time: true }] } } } }]).split('. ')[0], '1 control(s) not compared, no time left: a 360 px (1: "A › In")');

let heights = 0; const list = (side, dead) => Array.from({ length: 12 }, (_, i) => `<div><button>Place ${i + 1}</button><p hidden>Open on day ${i + 1}</p></div>`).join('') + `<script>document.querySelectorAll('button').forEach((b,i)=>{b.onclick=()=>{const p=b.nextElementSibling;if(${side === 'live' ? 'true' : `i!==${dead}`}){if(p.hidden)setTimeout(()=>{p.hidden=false},700);else p.hidden=true}}})</script>`;
const body = { many: (side) => list(side, -1), dead: (side) => list(side, 11), other: (side) => { heights += side === 'live' ? 1 : 0; return `${list(side, -1)}<div style="height:${side === 'live' ? 100 + heights : 101}px"></div>`; } };
const slugs = Object.keys(body); const t = await siteFixture('check-once-more-time', { slugs, env: { STARDUST_ACTION_LIMIT_MS: '8000', STARDUST_LIVE_PACE_MS: '0' }, css: 'body{margin:0;font:16px/24px sans-serif}main{padding-bottom:900px}p{margin:0}button{width:90px;height:30px;padding:0}\n', body: (p, side) => `<header><a href="/about-${p}">About ${p}</a></header><main><h1>Page ${p}</h1>${body[p](side)}</main>` }); if (!t) process.exit(0);
const live = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/actions/record.json`)); const why = (p) => t.record(p).reasons.join('\n');
let r = await t.freeze(); const loads = t.loads.live;
await t.check('the freeze loads the pages again for the rest, after all first records, two times at most', () => {
  assert.equal(r.code, 0, r.out); assert.match(r.out, /NOW: freeze: every page has its record\. 3 of them/); for (const p of ['many', 'dead']) { const x = live(p); assert.deepEqual([missingOf(x.controls).length, x.late], [0, 0], `${p}: ${JSON.stringify(x.more)}\n${r.out}`); assert.ok(x.more.loads <= 2 && x.more.joined > 1); assert.ok([...Array(12).keys()].every((i) => x.controls.find((y) => nameOf(y) === `Place ${i + 1}`).did.appeared[0].t === `Open on day ${i + 1}`), 'each with its own'); assert.ok(x.controls.some((y) => /^more1-/.test(y.did.picture?.f)) && x.controls.filter((y) => y.did.picture).every((y) => { try { t.get(`stardust/replica/gates/all-360/${p}/actions/${y.did.picture.f}`); return true; } catch { return false; } }), 'with its picture'); }
});
await t.check('a live page that is another one each time is joined with nothing', () => { const x = live('other'); assert.equal(x.more.loads, 2); assert.equal(x.more.joined, 0); assert.ok(missingOf(x.controls).length > 1); assert.match(r.out, /freeze other 360: used once more for what there had been no time for: not joined, it is \d+ px high, not \d+, \d+ still open/); });
await t.check('another freeze loads nothing', async () => { const x = await t.freeze(); assert.equal(x.code, 0, x.out); assert.equal(t.loads.live, loads); });
await t.check('ours is compared with all of it: the same passes, one that is dead at the very end fails, and what nobody saw on the live page is no pass and no fault', async () => {
  r = await t.run(); assert.equal(t.record('many').pass, true, why('many')); assert.equal(t.record('dead').pass, false); assert.match(why('dead'), /action "Place 12" does nothing/); const o = t.record('other'); assert.deepEqual([o.pass, o.owed, o.fails], [false, true, undefined], why('other')); assert.match(why('other'), /nobody saw what the live page does there.*action "Place \d+" not judged: not used on the live page, in 3 loads: no time left/); assert.match(r.out, /control\(s\) not compared, no time left: other 360 px \(\d+: "Place /);
});
await t.end();
