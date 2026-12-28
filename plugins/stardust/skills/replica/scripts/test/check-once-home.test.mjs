#!/usr/bin/env node
/**
 * check-once.mjs --again: the home page gets its last round as soon as it was changed, whoever else is in work; every other page waits, and
 * an unchanged home page spends nothing. Real Chrome, local servers. Run: node check-once-home.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box;background:#e8eef7}\n';
const t = await siteFixture('check-once-home', { slugs: ['index', 'other', 'calm'], css: CSS, body: (p) => `<main><section><p>The page ${p}</p></section><section><p>Second part</p></section></main>` });
if (!t) process.exit(0); t.put('blocks/card/card.css', '.card { color: red; }\n');
const code = (px) => t.put('styles/styles.css', CSS + Object.entries(px).map(([p, h]) => `body.build.${p} section{height:${h}px}\n`).join('')); let r;
await t.check('the home page and another one use up their rounds, a third page is in work', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out);
  for (const n of [600, 620, 640]) { code({ index: n, other: n, ...(n === 640 ? { calm: 600 } : {}) }); r = await t.run(); assert.equal(r.code, 2, r.out); }
  for (const p of ['index', 'other']) assert.equal(t.record(p).fails, 3); assert.equal(t.record('calm').fails, 1);
});
await t.check('the home page did not change: --again says so and is not used up', async () => {
  t.put('content/calm.html', '<main><div>calm, rewritten</div></main>'); r = await t.run('--only', 'index', '--again'); assert.equal(r.code, 2, r.out);
  assert.match(r.out, /index is not changed since it failed/); assert.doesNotMatch(r.out, /keeps its last check/); assert.equal(t.file('index').again, undefined); assert.equal(t.record('index').fails, 3);
});
await t.check('both are repaired while the third page is in work: --again judges the home page now, the other one is kept', async () => {
  code({ calm: 600 }); r = await t.run('--only', 'index,other', '--again'); assert.equal(r.code, 2, 'the other page is not judged'); assert.match(r.out, /1 of 1 page/); assert.equal(t.record('index').pass, true); assert.equal(t.file('index').again, true);
  assert.match(r.out, /keeps its last check until no other page is in work, because they share code: other\n {2}in work: calm \(failed, changed since\)/); assert.equal(t.file('other').again, undefined); assert.equal(t.record('other').fails, 3);
});
t.end();
