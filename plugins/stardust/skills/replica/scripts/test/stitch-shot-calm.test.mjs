#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-restricted-syntax, no-await-in-loop */
/**
 * stitch-shot.mjs --when-still: the live page is captured when it is still, never before 9 s after its load and never later than with the fixed pauses. What
 * those would have seen is in the picture: a pop-up that comes late, announced or not, is closed; a slow answer and a late timer are waited for. The record
 * says what ended each wait. Real Chrome, local server. Run: node stitch-shot-calm.test.mjs
 */
import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http'; import { createRequire } from 'node:module'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { baselineProvenance, waitRecord } from '../stitch-shot.mjs'; import { captureArgs, parseArgs } from '../reference.mjs';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'); let PNG = null; try { createRequire(import.meta.url).resolve('playwright/package.json'); ({ PNG } = createRequire(import.meta.url)('pngjs')); } catch { PNG = null; }
if (!PNG) { console.log('skip  stitch-shot calm (playwright or pngjs not importable from the scripts dir)'); process.exit(0); }
const add = "document.querySelector('main').insertAdjacentHTML('beforeend','<div style=\"height:400px;background:#c00\"></div>')";
// the parts of a long page show themselves a moment after they came into view, too late for the picture of a screen; the pop-up stops the page behind it, as many do
const parts = `${Array.from({ length: 40 }, (_, n) => `<section style="height:200px;background:#eee">part ${n}</section>`).join('')}<script>
  const io=new IntersectionObserver((l)=>l.forEach((x)=>{if(x.isIntersecting){io.unobserve(x.target);setTimeout(()=>{x.target.style.background='#9c9'},700)}}));document.querySelectorAll('section').forEach((x)=>io.observe(x))</script>`;
const popup = `const d=document.createElement('div');d.id='newsletter-popup';d.style='position:fixed;top:100px;left:20px;width:300px;height:200px;background:#fc0';d.innerHTML='<p>Sign up and stay updated every week</p><button aria-label="Close">x</button>';
  document.body.append(d);const b=document.body.style;b.position='fixed';b.width='100%';d.lastChild.onclick=()=>{d.remove();b.position='';b.width=''}`;
const pages = {
  plain: '', parts, announced: `${parts}<script>setTimeout(()=>{${popup}},7000)</script>`,
  // nothing says that it will come: it does when the reader has scrolled so far
  unannounced: `${parts}<script>addEventListener('scroll',function far(){if(scrollY>2500){removeEventListener('scroll',far);${popup}}})</script>`,
  // one that its button does not close gives its place to another one, which has as many buttons: by their number nothing came
  swapped: `${parts}<script>setTimeout(()=>{${popup};d.lastChild.onclick=null;d.id='first-popup'},3500);setTimeout(()=>{document.getElementById('first-popup').remove();document.body.style.position='';second()},7500);function second(){${popup}}</script>`,
  // one that changes with every press, more often than is looked, and then becomes one that can be closed
  restless: `${parts}<script>setTimeout(()=>{${popup};let n=0;d.lastChild.onclick=()=>{n+=1;const k=n;setTimeout(()=>{if(k===11)setTimeout(()=>{d.remove();b.position='';b.width='';second()},1500);if(k%2)d.insertAdjacentHTML('beforeend','<button class="close">y</button>');else d.lastChild.remove()},1200)}},3500);function second(){${popup}}</script>`,
  // two pop-ups, one after the other. The first is there at once; the page never gets still before the scroll, and the second comes after its beginning
  two: `${parts}<script>{${popup}}setInterval(()=>{document.body.dataset.n=Math.random()},500);setTimeout(()=>{${popup}},9000)</script>`,
  // the second takes the place of another one that cannot be closed, with as many buttons: only a full look finds it
  twoSwapped: `${parts}<script>{${popup}}setTimeout(()=>{${popup};d.lastChild.onclick=null;d.id='first-popup'},4500);setTimeout(()=>{document.getElementById('first-popup').remove();document.body.style.position='';second()},9500);function second(){${popup}}</script>`,
  // an answered cookie question is no pop-up that was closed: the fixed pauses still wait for one then
  cookies: `<p id="n"></p><div id="onetrust-banner-sdk" style="position:fixed;bottom:0;background:#fff"><button id="onetrust-accept-btn-handler" onclick="this.parentNode.remove()">Accept all</button></div><script>setInterval(()=>{document.getElementById("n").textContent=Math.random()},100)</script>`,
  // a timer that the fixed pauses would have seen, and one that they would not
  late: `<script>setTimeout(()=>{${add}},13000);setTimeout(()=>{${add}},45000)</script>`,
  answer: `<script>fetch('/slow').then(()=>{${add}})</script>`,
  never: '<p id="n"></p><script>setInterval(()=>{document.getElementById("n").textContent=Math.random()},100)</script>',
  // what never rests but changes nothing: an endless animation, a slideshow the hold stops, a class written again and again
  rests: `<style>@keyframes g{to{transform:translateX(200px)}}#g{width:50px;height:50px;background:#00c;animation:g 1s linear infinite}</style><div id="g"></div><p id="s">1</p><script>setInterval(()=>{s.textContent=Number(s.textContent)+1},3000);setInterval(()=>{document.body.className=document.body.className?'':'x'},300)</script>`,
};
const srv = createServer((q, r) => { const p = q.url.slice(1); if (p === 'slow') { setTimeout(() => r.end('{}'), 5000); return; } r.setHeader('content-type', 'text/html'); if (!(p in pages)) { r.statusCode = 404; r.end(); return; } r.end(`<!doctype html><title>A page</title><body style="margin:0;font:16px/24px sans-serif"><main><h1>A page</h1><div style="height:1500px;background:#eee">text</div>${pages[p]}</main>`); });
await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const dir = mkdtempSync(join(tmpdir(), 'calm-')); let failed = 0;
const run = (p, name, ...args) => new Promise((ok) => { const f = join(dir, `${name}.png`); const c = spawn(process.execPath, [join(HERE, 'stitch-shot.mjs'), `http://127.0.0.1:${srv.address().port}/${p}`, f, '--width', '360', '--settle', '--hold-timers', ...(args.includes('--not-live') ? args.filter((a) => a !== '--not-live') : ['--as-live', ...args])]); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.stdout.on('data', () => {}); c.on('close', (code) => { if (code) { ok({ code, err }); return; } ok({ code, err, png: PNG.sync.read(readFileSync(f)), ...JSON.parse(readFileSync(f.replace('.png', '.capture.json'), 'utf8')) }); }); });
const calm = async (p, ...args) => { const r = await run(p, p, '--when-still', ...args); assert.equal(r.code, 0, r.err); assert.deepEqual(r.waits.slice(0, 2).map((w) => w.wait), ['before the scroll', 'after the scroll']); for (const w of r.waits) assert.ok(w.at <= w.latest + 1.5, JSON.stringify(w)); assert.ok(r.waits[1].at >= 9, JSON.stringify(r.waits)); return r; };
const same = (a, b) => { assert.equal(a.png.height, b.png.height, 'height'); assert.ok(a.png.data.equals(b.png.data), 'the same picture'); };
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 900)}`); } };
const checks = [
  ['a page that rests: the same picture, both waits ended by it, the picture 9 s after the load', async () => { const [a, b] = await Promise.all([calm('plain'), run('plain', 'plain-fixed')]); same(a, b); assert.deepEqual(a.waits.map((w) => w.by), ['still', 'still']); assert.ok(a.waits[0].at < 4.5 && a.waits[1].at < 10.5, JSON.stringify(a.waits)); assert.equal(b.waits, undefined); assert.deepEqual(a.overlays, []); }],
  ['a pop-up that announced itself by a timer is waited for and closed, and the record says when it came', async () => { const [a, b] = await Promise.all([calm('announced'), run('parts', 'parts-fixed')]); same(a, b); assert.equal(a.overlays.length, 1); assert.ok(a.overlays[0].at >= 7 && a.overlays[0].after < 7.5 && a.overlays[0].at < 9, JSON.stringify(a.overlays)); assert.ok(a.waits[0].held['a timer of 7000 ms is to fire'] >= 6, JSON.stringify(a.waits)); }],
  ['one that nothing announced comes during the scroll and stops it: closed, and the part it hid is passed again', async () => { const [a, b] = await Promise.all([calm('unannounced', '--vh', '500'), run('parts', 'parts-fixed-2', '--vh', '500')]); assert.equal(a.closedNotes.length, 1); assert.equal(a.overlays.length, 1); same(a, b); }],
  ['a pop-up that takes the place of another one is found by the last look, which is always the full one', async () => { const [a, b] = await Promise.all([calm('swapped'), run('parts', 'parts-fixed-3')]); same(a, b); assert.equal(a.closedNotes.length, 1); }],
  ['one that keeps changing is not looked at without end, the record says so, and the last look still closes it', async () => { const [a, b] = await Promise.all([calm('restless'), run('parts', 'parts-fixed-4')]); same(a, b); assert.ok(a.waits.some((w) => w.skipped > 0), JSON.stringify(a.waits)); assert.ok(a.closedNotes.length >= 1); }],
  ['once a pop-up was closed the scroll begins, still or not; a second one that comes late is closed as well, and nothing is waited for longer than with the fixed pauses', async () => { const [a, b, c] = await Promise.all([calm('two'), run('parts', 'parts-fixed-5'), run('two', 'two-fixed')]); same(a, b); same(c, b); assert.equal(a.waits[0].by, 'closed'); assert.ok(a.waits[0].at < 6, JSON.stringify(a.waits)); assert.equal(a.overlays.length, 2); assert.ok(a.overlays[1].at >= 9, JSON.stringify(a.overlays)); assert.ok(a.waits.at(-1).at < a.waits[0].at + 22, JSON.stringify(a.waits)); }],
  ['a second one that only the full look finds is closed before the picture', async () => { const [a, b] = await Promise.all([calm('twoSwapped'), run('parts', 'parts-fixed-6')]); assert.equal(a.waits[0].by, 'closed'); assert.ok(a.waits[0].at < 6, JSON.stringify(a.waits)); assert.equal(a.overlays.length, 2, JSON.stringify(a.overlays)); same(a, b); }],
  ['an answered cookie question alone does not end the wait before the scroll', async () => { const a = await calm('cookies'); assert.deepEqual(a.overlays.map((x) => x.what), ['consent']); assert.equal(a.waits[0].by, 'latest'); assert.ok(a.waits[0].at >= 9, JSON.stringify(a.waits)); }],
  ['a timer the fixed pauses would have seen is waited for by name; a later one is not', async () => { const a = await calm('late'); assert.ok(a.png.height > 1900 && a.png.height < 2300, `${a.png.height}`); assert.ok(a.waits[1].at >= 13, JSON.stringify(a.waits)); assert.ok(a.waits[1].held['a timer of 13000 ms is to fire'] >= 12); assert.equal(a.waits[1].by, 'still'); assert.ok(a.waits[0].at < 5, 'not before the scroll: its end comes first'); }],
  ['a page served here has no late pop-ups: no 9 s, and never later than its own fixed pauses', async () => { const r = await run('never', 'local', '--when-still', '--not-live'); assert.equal(r.code, 0, r.err); assert.ok(r.waits[1].at >= 6 && r.waits[1].at < 9, JSON.stringify(r.waits)); }],
  ['a slow answer is waited for, before the scroll already', async () => { const a = await calm('answer'); assert.ok(a.png.height > 1900); assert.ok(a.waits[0].at >= 5 && a.waits[0].by === 'still', JSON.stringify(a.waits)); assert.ok('a request is open (127.0.0.1)' in a.waits[0].held); }],
  ['a page that is never still: captured when the fixed pauses would have ended, and the record says why', async () => { const a = await calm('never'); assert.deepEqual(a.waits.map((w) => w.by), ['latest', 'latest']); assert.equal(a.waits[1].why, 'it changed a moment ago'); assert.ok(a.waits[0].at >= 9 && a.waits[1].at >= 18, JSON.stringify(a.waits)); }],
  ['what moves without an end, a slideshow the hold stops and a class that changes nothing keep nobody waiting', async () => { const a = await calm('rests'); assert.deepEqual(a.waits.map((w) => w.by), ['still', 'still'], JSON.stringify(a.waits)); }],
];
await Promise.all([0, 1].map(async () => { while (checks.length) await check(...checks.shift()); }));
await check('only for a live page, and only with the scroll', async () => { for (const more of [['--build'], []]) { const r = await new Promise((ok) => { const c = spawn(process.execPath, [join(HERE, 'stitch-shot.mjs'), 'http://127.0.0.1:1/', join(dir, 'x.png'), '--when-still', ...(more.length ? ['--settle', ...more] : [])]); let e = ''; c.stderr.on('data', (d) => { e += d; }); c.on('close', () => ok(e)); }); assert.match(r, /--when-still needs --settle and is for the live page/); } });
await check('the reference passes the flag on, and the record of the live page keeps what ended the waits', () => {
  assert.ok(captureArgs(parseArgs(['freeze', 'https://a.test/', 'x', '--width', '360', '--when-still'])).includes('--when-still')); assert.ok(!captureArgs(parseArgs(['freeze', 'https://a.test/', 'x', '--width', '360'])).includes('--when-still'));
  const w = waitRecord('after the scroll', 1000, { by: 'latest', at: 21040, since: 20900, why: 'loading', held: { loading: 21000 } }, 21000); assert.deepEqual(w, { wait: 'after the scroll', at: 20, by: 'latest', why: 'loading', latest: 20, changed: 19.9, held: { loading: 20 } });
  assert.deepEqual(baselineProvenance({ url: 'https://a.test/', width: 360, height: 10, waits: [w] }).waits, [w]); assert.ok(!('waits' in baselineProvenance({ url: 'https://a.test/', width: 360, height: 10 })));
});
srv.close(); rmSync(dir, { recursive: true, force: true }); console.log(failed ? `\nstitch-shot calm: ${failed} check(s) failed` : '\nstitch-shot calm: all checks passed'); process.exit(failed ? 1 : 0);
