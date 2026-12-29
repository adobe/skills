#!/usr/bin/env node
/**
 * check-once.mjs: a home page that has used its rounds and --again gets one more check at once while other pages are in work, once. If it passes it
 * stands; if it fails, its last check is kept until no other page is in work. Unchanged it gets none, and never a second one.
 * Real Chrome, local servers. Run: node check-once-home-early.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:600px;padding:20px;box-sizing:border-box;background:#e8eef7}\n'; const more = { index: 60, calm: 40 };
const t = await siteFixture('check-once-home-early', { slugs: ['index', 'calm'], css: CSS, body: (p, side) => `<main><section><p>The page called ${p}</p></section>${side === 'build' && more[p] ? `<section style="height:${more[p]}px;background:#f7ede8"></section>` : ''}</main>` });
if (!t) process.exit(0); t.put('blocks/card/card.css', '.card { color: red; }\n'); // without blocks/ nothing says what a page is made of
const set = (p, h) => { more[p] = h; t.put(`content/${p}.html`, `<main><div>${p} ${h}</div></main>`); }; const FILE = 'stardust/replica/gates/check/pages/index.json'; let r; let spent;
const home = async (...a) => { r = await t.run('--only', 'index', ...a); return r; }; const KEPT = /keeps its last check until no other page is in work, because they share code: index\n {2}in work: calm \(failed, changed since\)/; const EARLY = /index: fixed after its last round, checked once more at once, beside the others: this once only/;
await t.check('it uses its rounds and --again while another page is in work; the last line names the one more check', async () => {
  set('index', 60); set('calm', 40); r = await t.freeze(); assert.equal(r.code, 0, r.out); for (const h of [60, 70, 80]) { set('index', h); await home(); assert.equal(r.code, 2, r.out); }
  assert.equal(t.record('calm').pass, false, r.out); set('calm', 50); set('index', 90); await home('--again'); assert.equal(t.file('index').again, true, r.out); assert.equal(t.record('index').fails, 3);
  assert.match(r.out.trim().split('\n').at(-1), /^NEXT: the home page\..*\(--only index: it gets one more check at once, this once only\), before/);
});
await t.check('not changed: no check, none used up, and it says what is missing', async () => {
  spent = t.get(FILE); await home(); assert.equal(r.code, 2, r.out); assert.match(r.out, /one more check at once, beside the others, when its cause is repaired: index/); assert.match(r.out, /index is not changed since it failed/); assert.doesNotMatch(r.out, KEPT); assert.equal(t.get(FILE), spent);
});
await t.check('repaired: judged at once by the whole check, and it passes; its last check is not used up', async () => {
  set('index', 0); await home(); assert.equal(r.code, 0, r.out); assert.match(r.out, EARLY); assert.match(r.out, /1 of 1 page/); const x = t.record('index'); assert.equal(x.pass, true); assert.ok(x.pixelPass, JSON.stringify(x)); assert.equal(t.file('index').early, true); assert.equal(t.file('index').late, undefined); assert.equal(t.steps('fixed early').length, 1);
});
await t.check('it fails there: no second one, its last check is kept while the other page is in work', async () => {
  t.put(FILE, spent); set('index', 100); await home(); assert.equal(r.code, 2, r.out); assert.match(r.out, EARLY); assert.equal(t.file('index').early, true); assert.equal(t.record('index').fails, 3); assert.doesNotMatch(r.out, /^NEXT: /m);
  set('index', 0); await home(); assert.equal(r.code, 2, r.out); assert.match(r.out, KEPT); assert.doesNotMatch(r.out, EARLY); assert.equal(t.record('index').pass, false); assert.equal(t.file('index').late, undefined);
});
await t.check('no other page is in work any more: its last check, and it passes', async () => {
  set('calm', 0); r = await t.run('--only', 'calm'); assert.equal(t.record('calm').pass, true, r.out); await home(); assert.equal(r.code, 0, r.out); assert.match(r.out, /index: fixed after its last round, checked once more\. This is its last check/); assert.equal(t.record('index').pass, true); assert.equal(t.file('index').late, true);
});
await t.check('nobody in work from the start: its next check is its last one, as for any other page', async () => {
  t.put(FILE, spent); set('index', 105); await home(); assert.equal(r.code, 2, r.out); assert.match(r.out, /checked once more\. This is its last check/); assert.doesNotMatch(r.out, /beside the others/); assert.equal(t.file('index').late, true); assert.equal(t.file('index').early, undefined); assert.doesNotMatch(r.out, /^NEXT: /m);
  set('index', 0); await home(); assert.equal(r.code, 2, r.out); assert.match(r.out, /failed after its last round, not measured: list it first in the report: index/); assert.equal(t.record('index').pass, false);
});
t.end();
