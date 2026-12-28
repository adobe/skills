#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a live page that is slow but advances is captured, however long it takes; one that stops is given up, named at
 * once and taken once more by itself. Where only its menus stopped, its pictures stand. Then: one check at a time, and what can be checked next.
 *   node test/check-once-stuck.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const STUCK = 20; const seen = {};
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:4500px;background:#e8eef7}[hidden]{display:none}\n';
const busy = (ms) => `{ const e = Date.now() + ${ms}; while (Date.now() < e); }`;
const script = (p, side) => { // the live side only, the last two at their first load only
  if (side !== 'live') return ''; seen[p] = (seen[p] || 0) + 1; const first = seen[p] === 1;
  if (p === 'slow') return `addEventListener('scroll', () => ${busy(1500)});`;
  if (p === 'halts' && first) return "addEventListener('scroll', () => { if (scrollY > 1000) for (;;); });";
  return p === 'menu' && first ? "document.querySelector('button').addEventListener('click', () => { for (;;); });" : '';
};
const open = "document.querySelector('button').addEventListener('click', (e) => { const p = e.target.nextElementSibling; p.hidden = !p.hidden; });";
const t = await siteFixture('check-once-stuck', { slugs: ['slow', 'halts', 'menu'], css: CSS, env: { STARDUST_STUCK_S: String(STUCK) }, body: (p, side) => `<main><h1>Page ${p}</h1><button>Hours of ${p}</button><p hidden>From nine to five.</p></main><script>${open}${script(p, side)}</script>` });
if (!t) process.exit(0);
t.put('blocks/card/card.css', '.card { color: red; }\n'); let r;

await t.check('slow is not stuck; what stopped is named at once, taken again, and complete in the end', async () => {
  const from = Date.now(); r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.ok(Date.now() - from > STUCK * 1000);
  const took = t.steps('capture').find((x) => x.slug === 'slow').took; assert.ok(took > STUCK, `the slow page took ${took} s, more than the limit for a page that stopped`); assert.doesNotMatch(r.out, /freeze slow/);
  assert.match(r.out, /^NOW: freeze halts 360: NOT captured yet: the live page stopped advancing/m); assert.match(r.out, /^NOW: freeze menu 360: NOT captured yet: its pictures are there, its menus and actions are not/m);
  assert.deepEqual(t.steps('capture stuck').map((x) => [x.slug, x.actions]).sort(), [['halts', false], ['menu', true]]);
  for (const p of ['slow', 'halts', 'menu']) assert.ok(JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/actions/record.json`)).at, p);
});
await t.check('a second check waits for the first one and says so; the first names what can be checked next', async () => {
  const one = t.run('--only', 'halts'); await new Promise((ok) => { setTimeout(ok, 1000); }); const two = await t.run(); const first = await one;
  assert.equal(first.code, 0, first.out); assert.equal(two.code, 0, two.out); assert.match(two.out, /^NOW: another check is running\./m); assert.doesNotMatch(first.out, /another check/);
  assert.match(first.out, /^2 more page\(s\) can be checked now: (slow, menu|menu, slow)\. Check them next/m); assert.doesNotMatch(two.out, /can be checked now/);
  assert.deepEqual(t.steps('done').map((x) => x.of), [1, 3]); assert.ok(t.steps('pages')[1].at >= t.steps('done')[0].at, 'one after the other');
});
t.end();
