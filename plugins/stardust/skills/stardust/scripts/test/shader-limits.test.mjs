#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * lib/shader-limits.mjs: a drawing whose shader has its limits the wrong way round is seen in software as with a chip, one in order looks the same to the pixel, and what
 * cannot be read stays as the page wrote it. The drawings with a real Chrome, before and after.   node test/shader-limits.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DRAW_ARGS, loadPlaywright, openBrowser, shadersOf } from '../browser.mjs';
import { drawingUnsure, limitsWritten } from '../lib/shader-limits.mjs';

let failed = 0; const check = async (name, fn) => { try { await fn(); console.log(`ok    ${name}`); } catch (e) { failed += 1; console.log(`FAIL  ${name}\n      ${e.message}`); } };
const says = (source, text, changed, left = 0) => assert.deepEqual(limitsWritten(source), { text, changed, left });

await check('written out: limits that may be the wrong way round, in brackets, in each other, over two lines', () => {
  says('float d = clamp(0.0, 1.0, v.z * 6.0);', 'float d = min(max(0.0, 1.0), v.z * 6.0);', 1);
  says('clamp(clamp(x, lo, hi), vec2(0., 1.), max(a[0], b))', 'min(max(min(max(x, lo), hi), vec2(0., 1.)), max(a[0], b))', 2);
  says('i = clamp(i, 0, n);\nx = clamp (x, 1., 0.);', 'i = min(max(i, 0), n);\nx = min(max(x, 1.), 0.);', 2);
  says('clamp(x, /* a, b */ lo, // c)\n hi)', 'min(max(x, /* a, b */ lo), // c)\n hi)', 1);
});
await check('as it was: two numbers in order, another name, words in a note, and what cannot be read', () => {
  for (const s of ['clamp(f(x, y), 0.0, 1.0)', 'clamp(x, -1e-3, .5)', 'reclamp(a, b, c)', '// clamp(a, b, c)\nx = 1.;', '#define S(a) clamp(a, 0., 1.)']) says(s, s, 0);
  for (const s of ['clamp(x,\n#ifdef A\n1.,\n#else\n0.,\n#endif\nhi)', 'clamp(a, b)', 'clamp(a, , c)', 'clamp(a, b, c', '#define clamp(a, b, c) a\nclamp(x, y, z)', 'vec2 clamp(vec2 a, float b, float c) { return a; }\nclamp(x, y, z)']) says(s, s, 0, 1);
  says('clamp(a, clamp(x, lo, hi))', 'clamp(a, min(max(x, lo), hi))', 1, 1);
});
await check('live pictures from before: taken again only where the page has a drawing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shader-limits-')); const put = (sel) => writeFileSync(join(dir, 'live-snapshot.json'), JSON.stringify({ elements: { rows: [[1, -1, -1, 'body'], [1, 0, -1, sel]] } }));
  try {
    assert.equal(drawingUnsure(dir, {}), false); put('canvas.wave'); assert.equal(drawingUnsure(dir, {}), true); assert.equal(drawingUnsure(dir, { shaders: { changed: 0 } }), false); put('div.canvas'); assert.equal(drawingUnsure(dir, {}), false);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// a wave of thin lines that fades with its depth, as a site draws it; `u` counts from 0 to 1 across the place
const WAVE = 'float depthFade = clamp(0.0, 1.0, u.y * 0.2); float a = smoothstep(0.9, 0.0, abs(sin(u.x * 40.0 + u.y * 6.0))); gl_FragColor = vec4(mix(back, vec3(0.6, 0.2, 1.0), a * (1.0 - depthFade)), 1.0);';
const ORDER = 'gl_FragColor = vec4(clamp(u.x * 2.0 - 0.5, low, high), clamp(vec2(u.y, u.x) * 1.7 - 0.3, vec2(low), vec2(high)), 1.0);';
const UNREAD = 'gl_FragColor = vec4(clamp(u.x,\n#ifdef NEVER\n0.5,\n#else\nlow,\n#endif\nhigh), u.y, 0.0, 1.0);';
const OWN = 'mat2 m = clamp(mat2(u.x), mat2(low), mat2(high)); gl_FragColor = vec4(m[0], u.y, 1.0);'; const OWNS = 'mat2 clamp(mat2 a, mat2 b, mat2 c) { return a + b * 0.0 + c * 0.0; }';
const page = (main, before = '') => `<!doctype html><canvas width="160" height="90"></canvas><script>
  const c = document.querySelector('canvas'); const gl = c.getContext('webgl', { preserveDrawingBuffer: true }); const p = gl.createProgram();
  const add = (t, s) => { const h = gl.createShader(t); gl.shaderSource(h, s); gl.compileShader(h); window.log = (window.log || '') + (gl.getShaderInfoLog(h) || ''); gl.attachShader(p, h); };
  add(gl.VERTEX_SHADER, 'attribute vec2 at; varying vec2 u; void main() { u = at * 0.5 + 0.5; gl_Position = vec4(at, 0.0, 1.0); }');
  add(gl.FRAGMENT_SHADER, ${JSON.stringify(`precision highp float; varying vec2 u; uniform float low; uniform float high; uniform vec3 back; ${before}\nvoid main() { ${main} }`)});
  gl.linkProgram(p); gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.bindAttribLocation(p, 0, 'at'); gl.linkProgram(p); gl.useProgram(p); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  gl.uniform1f(gl.getUniformLocation(p, 'low'), 0.1); gl.uniform1f(gl.getUniformLocation(p, 'high'), 0.8); gl.uniform3f(gl.getUniformLocation(p, 'back'), 0.0, 0.0, 0.2);
  gl.drawArrays(gl.TRIANGLES, 0, 3); const out = new Uint8Array(160 * 90 * 4); gl.readPixels(0, 0, 160, 90, gl.RGBA, gl.UNSIGNED_BYTE, out); window.out = [...out];
</script>`;
let browsers = null;
try { const { chromium } = await loadPlaywright(); browsers = await Promise.all([chromium.launch({ channel: 'chrome', args: [...DRAW_ARGS] }), openBrowser()]); } catch (e) { console.log(`skip  the drawings (${e.message.split('\n')[0]})`); }
if (browsers) {
  const drawn = async (...what) => {
    const [before, after] = await Promise.all(browsers.map(async (b) => { const p = await (await b.newContext()).newPage(); await p.setContent(page(...what)); const r = { px: await p.evaluate(() => window.out), log: await p.evaluate(() => window.log), shaders: await shadersOf(p) }; await p.context().close(); return r; }));
    const colours = (r) => new Set(Array.from({ length: r.px.length / 4 }, (_, i) => r.px.slice(i * 4, i * 4 + 4).join())).size; return { before, after, was: colours(before), is: colours(after) };
  };
  await check('the wave: an empty place before, seen now', async () => { const r = await drawn(WAVE); assert.equal(r.was, 1, `${r.was} colours before`); assert.ok(r.is > 50, `${r.is} colours after`); assert.deepEqual(r.after.shaders, { changed: 1, refused: 0, left: 0 }); });
  await check('limits in the right order: the same picture, pixel for pixel', async () => { const r = await drawn(ORDER); assert.ok(r.was > 50); assert.deepEqual(r.after.px, r.before.px); assert.deepEqual(r.after.shaders, { changed: 1, refused: 0, left: 0 }); });
  await check('one that cannot be read: left alone, the same picture', async () => { const r = await drawn(UNREAD); assert.ok(r.was > 50); assert.deepEqual(r.after.px, r.before.px); assert.deepEqual(r.after.shaders, { changed: 0, refused: 0, left: 1 }); });
  await check('one that does not compile once it is changed: handed over as the page wrote it, the same picture', async () => { const r = await drawn(OWN, OWNS); assert.ok(r.was > 50, r.before.log); assert.deepEqual(r.after.px, r.before.px); assert.deepEqual(r.after.shaders, { changed: 0, refused: 1, left: 0 }); });
  await check('the page finds the functions as Chrome has them', async () => { const p = await (await browsers[1].newContext()).newPage(); const t = await p.evaluate(() => ['shaderSource', 'compileShader'].map((k) => `${WebGLRenderingContext.prototype[k]} ${WebGLRenderingContext.prototype[k].name}`)); for (const x of t) assert.match(x, /native code.*(shaderSource|compileShader)$/s); assert.ok(!(await p.evaluate(() => Object.keys(window).join())).includes('stardust')); });
  await Promise.all(browsers.map((b) => b.close()));
}
process.exit(failed ? 1 : 0);
