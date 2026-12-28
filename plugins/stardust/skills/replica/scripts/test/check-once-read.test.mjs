#!/usr/bin/env node
/**
 * check-once.mjs reads a page of the build: a page that never gets done is stopped, tried once more and reported, and the others are
 * judged. Real Chrome, local servers. Run: node check-once-read.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const text = { plain: 'A page without anything special', stuck: 'A page that waits for a picture for ever', loop: 'A page with a script that never ends' };
// the picture is not visible, and the endless script leaves the capture alone, which does not ask for reduced motion: only reading hangs
const bad = { stuck: '<img src="/never.png" alt="" style="position:absolute;width:0;height:0">', loop: '<script>addEventListener("scroll",()=>{if(matchMedia("(prefers-reduced-motion: reduce)").matches)for(;;);});</script>' };
const t = await siteFixture('check-once-read', { slugs: Object.keys(text), env: { STARDUST_READ_LIMIT_MS: '6000' }, css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box;background:#e8eef7}\n', body: (p, side) => `<main><section><p>${text[p]}</p></section><section><p>Second part</p></section></main>${side === 'build' ? bad[p] || '' : ''}` });
if (!t) process.exit(0);
await t.check('a page that never finishes loading and one whose script never ends: each stopped, tried once more and reported; the other page is judged', async () => {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out);
  r = await t.run(); assert.equal(r.code, 2, r.out); assert.equal(t.record('plain').pass, true, r.out); assert.match(r.out, /check: 1 of 3 page/, r.out);
  for (const p of ['stuck', 'loop']) { const x = t.record(p); assert.equal(x.pass, false); assert.match(x.reasons.join(), /not read: the page was not done after 6 s, twice/); assert.equal(x.fails, undefined, 'no round is used up'); assert.deepEqual(t.steps('read stopped').filter((s) => s.url.endsWith(p)).map((s) => s.try), [1, 2]); }
  const reads = t.steps('reads').at(-1); assert.equal(reads.n, 1); assert.equal(reads.stopped, 2);
});
await t.check('when the cause is gone the same command judges them', async () => {
  bad.stuck = ''; bad.loop = ''; const r = await t.run(); assert.equal(r.code, 0, r.out); assert.match(r.out, /3 of 3 page/, r.out);
});
t.end();
