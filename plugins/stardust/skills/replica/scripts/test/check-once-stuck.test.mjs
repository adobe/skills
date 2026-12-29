#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a live page that is slow but advances is captured, however long it takes; one that stops is given up, named at
 * once and taken once more by itself. Where only its menus stopped, its pictures stand, and they are judged even when the menus stop again: its faults
 * are named, no round is used where the pictures are right, and it cannot pass. Then: one check at a time, and what can be checked next.
 *   node test/check-once-stuck.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const STUCK = 20; const seen = {}; let opened = false;
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:4500px;background:#e8eef7}[hidden]{display:none}\n';
const busy = (ms) => `{ const e = Date.now() + ${ms}; while (Date.now() < e); }`;
const script = (p, side) => { // the live side only, one of them always, two at their first load only
  if (side !== 'live') return ''; seen[p] = (seen[p] || 0) + 1; const first = seen[p] === 1;
  if (p === 'slow') return `addEventListener('scroll', () => ${busy(1500)});`;
  if (p === 'halts' && first) return "addEventListener('scroll', () => { if (scrollY > 1000) for (;;); });";
  return (p === 'menu' && first) || (p === 'never' && !opened) ? "document.querySelector('button').addEventListener('click', () => { for (;;); });" : '';
};
const open = "document.querySelector('button').addEventListener('click', (e) => { const p = e.target.nextElementSibling; p.hidden = !p.hidden; });";
const t = await siteFixture('check-once-stuck', { slugs: ['slow', 'halts', 'menu', 'never'], css: CSS, env: { STARDUST_STUCK_S: String(STUCK) }, body: (p, side) => `<main><h1>Page ${p}</h1><button>Hours of ${p}</button><p hidden>From nine to five.</p></main><script>${open}${script(p, side)}</script>` });
if (!t) process.exit(0);
t.put('blocks/card/card.css', '.card { color: red; }\n'); let r;

await t.check('slow is not stuck; what stopped is named at once, taken again, and complete in the end', async () => {
  const from = Date.now(); r = await t.freeze(); assert.equal(r.code, 2, r.out); /* `never` */ assert.ok(Date.now() - from > STUCK * 1000);
  const took = t.steps('capture').find((x) => x.slug === 'slow').took; assert.ok(took > STUCK, `the slow page took ${took} s, more than the limit for a page that stopped`); assert.doesNotMatch(r.out, /freeze slow/);
  assert.match(r.out, /^NOW: freeze halts 360: NOT captured yet: the live page stopped advancing/m); assert.match(r.out, /^NOW: freeze menu 360: NOT captured yet: its pictures are there, its menus and actions are not/m);
  assert.equal(t.steps('start')[0].stuck, STUCK, 'the limit it ran with is in the log');
  assert.deepEqual(t.steps('capture stuck').map((x) => [x.slug, x.actions]).sort(), [['halts', false], ['menu', true], ['never', true]]);
  for (const p of ['slow', 'halts', 'menu']) assert.ok(JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/actions/record.json`)).at, p);
});
await t.check('a second check waits for the first one and says so; the first names what can be checked next', async () => {
  const one = t.run('--only', 'halts'); await new Promise((ok) => { setTimeout(ok, 1000); }); const two = await t.run(); const first = await one;
  assert.equal(first.code, 0, first.out); assert.equal(two.code, 2, two.out); assert.equal(t.record('never').owed, true); for (const p of ['slow', 'halts', 'menu']) assert.equal(t.record(p).pass, true, two.out); assert.match(two.out, /^NOW: another check is running\./m); assert.doesNotMatch(first.out, /another check/);
  assert.match(first.out, /^3 more page\(s\) can be checked now: [^\n]*never[^\n]*\. Check them next/m); assert.doesNotMatch(two.out, /can be checked now/);
  assert.deepEqual(t.steps('done').slice(-2).map((x) => x.of), [1, 4]); assert.ok(t.steps('pages').at(-1).at >= t.steps('done').at(-2).at, 'one after the other');
});
await t.check('menus stuck twice: the pictures are judged and their faults named; right, they use no round, and the page cannot pass before its menus are recorded', async () => {
  assert.match(r.out, /freeze never 360: its actions are not recorded, its pictures can be judged, but it cannot pass/); const wrong = '.build.never main{height:4800px}\n'; t.put('styles/styles.css', CSS + wrong); const go = () => t.run('--only', 'never');
  r = await go(); assert.equal(r.code, 2, r.out); assert.match(r.out, /✗ never — 360: [^\n]*(height|Δh)/); assert.equal(t.record('never').fails, 1); assert.match(r.out, /cannot pass yet, the live page's menus and actions are not recorded: never \(360\)\. Start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze" again/);
  t.put('styles/styles.css', CSS); r = await go(); assert.equal(r.code, 2, r.out); const x = t.record('never'); assert.equal(x.owed, true, r.out); assert.equal(x.pass, false); assert.equal(x.fails, 1, 'the one for its pictures'); const { rounds } = t.file('never');
  r = await go(); assert.equal(t.record('never').owed, true, r.out); assert.equal(t.file('never').rounds, rounds, 'no round for what is missing');
  opened = true; r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await go(); assert.equal(t.record('never').pass, true, r.out); assert.equal(t.steps('actions').filter((a) => a.slug === 'never').length, 1);
});
t.end();
