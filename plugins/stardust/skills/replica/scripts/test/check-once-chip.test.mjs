#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: both sides are drawn with the chip's work done in software, the live picture says so, and one that was drawn as this machine's own
 * Chrome draws is never compared with ours: the check refuses it and names the command, the freeze takes it again. The same for a drawing whose shaders were not put in order.
 *   node test/check-once-chip.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const B = 'stardust/replica/gates/all-360/news/baseline.json'; const NOTE = '<p id="chip">?</p><script>const g=document.createElement("canvas").getContext("webgl");const x=g&&g.getExtension("WEBGL_debug_renderer_info");document.querySelector("#chip").textContent=x?g.getParameter(x.UNMASKED_RENDERER_WEBGL):"none"</script>';
const t = await siteFixture('check-once-chip', { slugs: ['news'], css: 'body{margin:0;font:16px/24px sans-serif}main{height:900px}\n', body: () => `<main><h1>News of the village</h1>${NOTE}<canvas width="40" height="20"></canvas><p>The end of it</p></main>` });
if (!t) process.exit(0);
const freeze = await t.freeze(); assert.equal(freeze.code, 0, freeze.out); const base = () => JSON.parse(t.get(B)); const { capturedAt } = base();

await t.check('the live picture says how it was drawn, and Chrome did draw so', () => { assert.equal(base().drawn, 'swiftshader'); assert.match(t.get('stardust/replica/gates/all-360/news/live-snapshot.json'), /SwiftShader/); });
await t.check('both sides alike: compared, and it passes', async () => { const r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal(t.record('news').pass, true); });
await t.check('one that was drawn in another way is not compared: no pass, and the command stands there', async () => {
  const { drawn, ...rest } = base(); assert.ok(drawn); t.put(B, JSON.stringify(rest)); t.put('content/news.html', '<main><div>news, edited</div></main>'); const r = await t.run(); assert.notEqual(r.code, 0, r.out); assert.match(r.out, /its live pictures were recorded by another version of these scripts: start [^\n]*freeze/);
});
await t.check('the freeze takes it again, and the check goes on', async () => { const f = await t.freeze(); assert.equal(f.code, 0, f.out); assert.equal(base().drawn, 'swiftshader'); assert.notEqual(base().capturedAt, capturedAt); const r = await t.run(); assert.equal(r.code, 0, r.out); assert.equal(t.record('news').pass, true); });
await t.check('nor is one from before a drawing\'s shaders were put in order, of a page with a drawing', async () => {
  const { shaders, ...rest } = base(); assert.deepEqual(shaders, { changed: 0, refused: 0, left: 0 }); t.put(B, JSON.stringify(rest)); t.put('content/news.html', '<main><div>news, edited again</div></main>'); const r = await t.run(); assert.notEqual(r.code, 0, r.out); assert.match(r.out, /its live pictures were recorded by another version of these scripts: start [^\n]*freeze/);
  const f = await t.freeze(); assert.equal(f.code, 0, f.out); assert.deepEqual(base().shaders, shaders);
});
await t.check('nor is one of a page under two windows high from before its first piece was kept', async () => {
  const { fixedLayers, ...rest } = base(); assert.equal(fixedLayers.top, 'kept'); const { top, ...before } = fixedLayers; t.put(B, JSON.stringify({ ...rest, height: 908, fixedLayers: before })); t.put('content/news.html', '<main><div>news, edited once more</div></main>'); const r = await t.run(); assert.notEqual(r.code, 0, r.out); assert.match(r.out, /its live pictures were recorded by another version of these scripts: start [^\n]*freeze/);
  const f = await t.freeze(); assert.equal(f.code, 0, f.out); assert.deepEqual(base().fixedLayers, fixedLayers); assert.notEqual(base().height, 908);
});
await t.end();
