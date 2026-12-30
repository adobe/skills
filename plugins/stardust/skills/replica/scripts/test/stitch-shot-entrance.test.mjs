#!/usr/bin/env node
/**
 * stitch-shot.mjs: an entrance that starts when its part comes into view is in the picture at its end, for a live page and for ours (--still):
 * not at its first frame, cut off by its box or not there at all. What never ends, what the page holds itself and an autoplay stay as they are.
 * And no part is in its mouse-over state, wherever the mouse is parked; a sticky card that crosses the edge between two pieces is whole, once;
 * the same inside a widget's shadow root; and with --hold-timers a slideshow whose clock is a script animation stays on its first slide. Real Chrome, local server. Run: node stitch-shot-entrance.test.mjs
 */
import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http'; import { createRequire } from 'node:module'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'); let PNG = null; try { createRequire(import.meta.url).resolve('playwright/package.json'); ({ PNG } = createRequire(import.meta.url)('pngjs')); } catch { PNG = null; }
if (!PNG) { console.log('skip  stitch-shot entrance (playwright or pngjs not importable from the scripts dir)'); process.exit(0); }
// each box: 100 px high, cuts off what leaves it; its red block is 100 px high too. Boxes are 1000 px apart, so each comes into view with a piece of its own
const box = (id, cls) => `<div class="gap" style="height:900px"></div><div id="${id}" class="box"><div class="red ${cls}"></div></div>`;
const page = `<!doctype html><title>x</title><style>body{margin:0}.gap:hover,.gap.js{background:#0f0}.box{height:100px;overflow:hidden;background:#fff}.red{height:100px;background:#f00}
.up.in{animation:up .6s both}.fade.in{animation:fade .6s .3s both}.none.in{animation:up .6s}.half.in{animation:up .6s both paused}.turn{animation:turn 1s steps(2,jump-none) infinite}.bar{height:9px;animation:up 60s linear}
@keyframes up{from{transform:translate3d(0,100%,0)}to{transform:none}}@keyframes fade{from{opacity:0}to{opacity:1}}@keyframes turn{from{opacity:1}to{opacity:.5}}</style>
${box('a', 'up see')}${box('b', 'fade see')}${box('c', 'none see')}${box('d', 'half see')}${box('e', 'turn')}<div style="height:900px"></div><i class="bar" style="display:block"></i>
<div style="height:191px"></div><div style="height:1800px"><div id="s" style="position:sticky;top:48px;height:400px;background:#00f"></div></div>
<script>const o=new IntersectionObserver((l)=>l.forEach((e)=>e.target.firstElementChild.classList.toggle('in',e.isIntersecting)));document.querySelectorAll('.box').forEach((e)=>{if(e.firstElementChild.matches('.see'))o.observe(e)});
document.querySelectorAll('.gap').forEach((e)=>{e.onmouseenter=()=>e.classList.add('js');e.onmouseleave=()=>e.classList.remove('js')});document.documentElement.addEventListener('mouseleave',()=>{document.title='left'});document.addEventListener('animationend',(e)=>{if(e.target.classList.contains('bar'))document.body.style.background='#00f'});</script>`;
let html = page; const srv = createServer((q, r) => { r.setHeader('content-type', 'text/html'); r.end(html); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const dir = mkdtempSync(join(tmpdir(), 'entrance-')); let failed = 0;
const shot = (...args) => new Promise((ok) => { const f = join(dir, `${args.length}.png`); const c = spawn(process.execPath, [join(HERE, 'stitch-shot.mjs'), `http://127.0.0.1:${srv.address().port}/`, f, '--width', '360', '--settle', ...args]); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('exit', (code) => ok(code ? { code, err } : { code, img: PNG.sync.read(readFileSync(f)), record: JSON.parse(readFileSync(f.replace('.png', '.capture.json'), 'utf8')) })); });
const red = (img, n) => { let k = 0; for (let y = 0; y < 100; y += 1) { const i = ((n * 1000 + 900 + y) * img.width + 50) * 4; if (img.data[i] > 200 && img.data[i + 1] < 30) k += 1; } return k; };
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 600)}`); } };
for (const [side, args] of [['a live page', []], ['a page of ours', ['--still', '--build']]]) {
  const r = await shot(...args); check(`${side}: captured`, () => assert.equal(r.code, 0, r.err)); if (r.code) continue;
  check(`${side}: moved in, faded in after a delay, without a fill: each whole`, () => assert.deepEqual([0, 1, 2].map((n) => red(r.img, n)), [100, 100, 100]));
  check(`${side}: one the page holds at its start stays there; an endless one is stopped, not removed`, () => { assert.equal(red(r.img, 3), 0); assert.ok(red(r.img, 4) === 100 || red(r.img, 4) === 0); });
  check(`${side}: no autoplay goes on: the bar that ends it did not`, () => { const i = (500 * r.img.width + 300) * 4; assert.deepEqual([...r.img.data.subarray(i, i + 3)], [255, 255, 255]); });
  check(`${side}: nothing is in its mouse-over state`, () => { let n = 0; for (let i = 0; i < r.img.data.length; i += 4) if (r.img.data[i] < 50 && r.img.data[i + 1] > 200 && r.img.data[i + 2] < 50) n += 1; assert.equal(n, 0); });
  check(`${side}: a sticky card across the edge of two pieces (y 6100 to 6500) is whole, at its own place, once`, () => { const blue = []; for (let y = 0; y < r.img.height; y += 1) { const i = (y * r.img.width + 50) * 4; if (r.img.data[i + 2] > 200 && r.img.data[i] < 30 && r.img.data[i + 1] < 30) blue.push(y); } assert.deepEqual([blue.length, blue[0], blue.at(-1)], [400, 6100, 6499]); });
  check(`${side}: the record says how many`, () => assert.ok(r.record.entrances >= 3, JSON.stringify(r.record.entrances)));
}
// the same in a widget's shadow root, whose cards ask for the mouse themselves: two lie in the corner where the mouse is parked, across the edge of two pieces; one
// more does and is made only when it comes into view. What fades or moves in is whole, and a layer that is really there stays
html = `<!doctype html><title>x</title><style>body{margin:0;height:7200px;position:relative}</style><div id="w"></div><div id="l" style="position:absolute;top:5392px"></div><script>
const css='<style>.c{position:absolute;left:0;width:200px;height:300px;background:#f00;pointer-events:auto}.o{position:absolute;inset:0;background:#0f0;opacity:0;transition:opacity .3s}.css:hover .o,.js.on .o{opacity:1}.fade{opacity:0;transition:opacity .4s}.fade.in{opacity:1}.up{overflow:hidden;background:none}.up i{display:block;height:300px;background:#f00}.up.in i{animation:up .6s .2s both}@keyframes up{from{transform:translateY(100%)}to{transform:none}}</style>';
const card=(y,k,o='')=>'<div class="c '+k+'" style="top:'+y+'px"><i></i><b class="o" style="'+o+'"></b></div>';const r=w.attachShadow({mode:'open'});r.innerHTML=css+card(892,'css')+card(1792,'js')+card(2900,'fade')+card(3800,'up')+card(4500,'','opacity:1');
const j=r.querySelector('.js');j.onmouseenter=()=>j.classList.add('on');j.onmouseleave=()=>j.classList.remove('on');const o=new IntersectionObserver((es)=>es.forEach((e)=>e.target.classList.toggle('in',e.isIntersecting)));r.querySelectorAll('.fade,.up').forEach((e)=>o.observe(e));
new IntersectionObserver((es)=>{if(!es[0].isIntersecting)return;l.replaceChildren();const h=document.createElement('div');l.append(h);h.attachShadow({mode:'open'}).innerHTML=css+card(0,'css')}).observe(l)</script>`;
for (const [side, args] of [['a live page', []], ['a page of ours', ['--still', '--build']]]) {
  const r = await shot(...args); check(`${side}, a widget: captured`, () => assert.equal(r.code, 0, r.err)); if (r.code) continue; const rows = (y0, want) => { let k = 0; for (let y = y0; y < y0 + 300; y += 1) { const i = (y * r.img.width + 50) * 4; if (want.every((v, q) => Math.abs(r.img.data[i + q] - v) < 6)) k += 1; } return k; };
  check(`${side}, a widget: no card across the edge of two pieces is in its mouse-over state, by style, by script, or made late`, () => assert.deepEqual([892, 1792, 5392].map((y) => rows(y, [255, 0, 0])), [300, 300, 300]));
  check(`${side}, a widget: what fades in or moves in is whole`, () => assert.deepEqual([2900, 3800].map((y) => rows(y, [255, 0, 0])), [300, 300]));
  check(`${side}, a widget: a layer that is there without the mouse stays in the picture`, () => assert.equal(rows(4500, [0, 255, 0]), 300));
}
// a slideshow whose clock is a script animation of 2.5 s (y 0, the bar under it), and words that wait for the end of one (y 200)
for (const [how, tell] of [['onfinish', 'a.onfinish=f'], ['the finish event', "a.addEventListener('finish',f)"], ['finished', 'a.finished.then(f)']]) {
  html = `<!doctype html><title>x</title><style>body{margin:0}div{height:100px}</style><div id="s" style="background:#f00"></div><div id="b" style="width:0;background:#00f"></div><div id="w"></div><div style="height:3000px"></div><script>
const run=(f)=>{const a=b.animate([{width:0},{width:'100%'}],{duration:2500,fill:'forwards'});${tell}};const next=()=>{s.style.background='#0f0';w.style.background='#f00';run(next)};run(next);
const c=s.animate([{opacity:.5},{opacity:1}],300);c.onfinish=()=>{document.body.style.background='#ff0'}</script>`;
  const at = (img, y) => [...img.data.subarray((y * img.width + 340) * 4, (y * img.width + 340) * 4 + 3)].join(); const off = await shot('--wait', '3500'); const on = await shot('--wait', '3500', '--hold-timers');
  check(`a slideshow by ${how}: with --hold-timers it stays on its first slide, its bar is drawn to its end, a short animation is told as before`, () => assert.deepEqual([at(on.img, 50), at(on.img, 150), at(on.img, 1000)], ['255,0,0', '0,0,255', '255,255,0']));
  check(`a slideshow by ${how}: what waits for the long one is not there, and the record counts it and says what turns`, () => assert.deepEqual([at(on.img, 250), on.record.timers], ['255,255,0', { hold: 2000, held: 1, intervals: 0, chains: 0, animations: 1, delays: [], turns: [{ by: 'animation', every: 2500, at: 'div#s', y: 0 }], loops: 1 }]));
  check(`a slideshow by ${how}: without --hold-timers it goes on`, () => assert.equal(at(off.img, 50), '0,255,0'));
}
// a menu with light words over a dark footer asks what lies under it when the page is scrolled: at the top its words are dark again
html = `<!doctype html><title>x</title><style>body{margin:0}main{display:block;height:3000px}footer{height:1200px;background:#222}nav{position:fixed;top:0;left:0;width:100%;height:60px;background:#f00}nav.on-dark{background:#0f0}</style><nav></nav><main></main><footer></footer><script>
const n=document.querySelector('nav');let t;addEventListener('scroll',()=>{clearTimeout(t);t=setTimeout(()=>{const u=document.elementsFromPoint(100,30).find((e)=>e.matches('main,footer'));if(u)n.classList.toggle('on-dark',u.matches('footer'))},60)})</script>`;
for (const [side, args] of [['a live page', []], ['a page of ours', ['--still', '--build']]]) {
  const r = await shot(...args); check(`${side}: captured`, () => assert.equal(r.code, 0, r.err)); if (r.code) continue;
  check(`${side}: a menu that takes its colour from what lies under it has the one of the top`, () => assert.deepEqual([...r.img.data.subarray((30 * r.img.width + 100) * 4, (30 * r.img.width + 100) * 4 + 3)], [255, 0, 0]));
}
srv.close(); rmSync(dir, { recursive: true, force: true }); console.log(failed ? `\nstitch-shot entrance: ${failed} check(s) failed` : '\nstitch-shot entrance: all checks passed'); process.exit(failed ? 1 : 0);
