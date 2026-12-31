#!/usr/bin/env node
/**
 * stitch-shot.mjs --still: a page of ours is captured as soon as it is still, and never before something it announced: a
 * delayed script, a slow answer, a slow picture. A page that never gets still is captured after today's pauses. Real
 * Chrome, local server. Run: node stitch-shot-still.test.mjs
 */
import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http'; import { createRequire } from 'node:module'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';

import { A, S } from './lib/film.mjs';
const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'); let PNG = null; try { createRequire(import.meta.url).resolve('playwright/package.json'); ({ PNG } = createRequire(import.meta.url)('pngjs')); } catch { PNG = null; }
if (!PNG) { console.log('skip  stitch-shot still (playwright or pngjs not importable from the scripts dir)'); process.exit(0); }
const late = "document.querySelector('main').insertAdjacentHTML('beforeend','<div style=\"height:400px;background:#c00\"></div>')"; const box = '<div style="height:1500px;background:#eee">text</div>';
const NOTE = '<div role="dialog" class="modal" style="position:fixed;top:0;left:0;width:300px;height:80px;background:#fff">News of ours <button aria-label="Close" onclick="this.parentNode.remove()">×</button></div>';
const SOUND = `${[1, 2, 3].map((n) => `<div style="height:2500px"></div><video id="s${n}" src="/sound.webm" loop playsinline ${n === 3 ? 'autoplay' : ''} style="display:block;width:320px;height:180px"></video>`).join('')}<div style="height:2500px"></div><script>
  new IntersectionObserver(([x])=>{if(x.isIntersecting)s1.play().catch(()=>{s1.muted=true;return s1.play()}).catch(()=>{});else s1.pause()}).observe(s1);s2.onclick=()=>s2.play()</script>`;
const pages = {
  plain: '', delayed: `<script>window.addEventListener('load',()=>setTimeout(()=>{${late}},3000))</script>`,
  answer: `<script>fetch('/slow.json').then(()=>{${late}})</script>`, picture: '<img src="/slow.png" loading="lazy" style="display:block;width:300px;height:auto">',
  chain: `<script>setTimeout(function next(){document.title+='.';setTimeout(next,2500)},2500);setTimeout(()=>{${late}},1000)</script>`,
  // a player that looks every 100 ms for ever; and one that looks for 2 s, then shows something
  looks: `<div style="height:12000px"></div><script>(function look(){setTimeout(look,100)})()</script>`, finds: `<script>let n=0;(function look(){n+=1;if(n<20)setTimeout(look,100);else{${late}}})()</script>`,
  // something that starts once the reader stays near it for a second, and a class that is written again at every scroll
  stays: `<div id="s"></div><div style="height:9000px"></div><script>let t;new IntersectionObserver((e)=>{clearTimeout(t);if(e.pop().isIntersecting)t=setTimeout(()=>{${late}},1000)},{rootMargin:'1000px'}).observe(document.getElementById('s'))</script>`,
  again: `<div style="height:27030px"></div><script>addEventListener('scroll',()=>{document.body.classList.remove('x');document.body.classList.add('x')})</script>`,
  // three films, each a screen from the next: put in when it is near and played while it is in view; played after a second in view; never played
  films: `${[1, 2, 3].map((n) => `<div style="height:2500px"></div><div class="f" id="f${n}" style="width:320px;height:180px"></div>`).join('')}<div style="height:2500px"></div><script>
    const put=(e)=>{const v=document.createElement('video');v.muted=true;v.loop=true;v.src='/film.webm';v.style='width:320px;height:180px';e.append(v);return v};
    new IntersectionObserver((l,o)=>{if(l.some((x)=>x.isIntersecting)){o.disconnect();const v=put(f1);let seen;new IntersectionObserver(([x])=>{if(x.isIntersecting){seen=1;v.play().catch(()=>{})}else if(seen)v.pause()}).observe(v)}},{rootMargin:'1200px'}).observe(f1);
    const b=put(f2);let t;new IntersectionObserver(([x])=>{clearTimeout(t);if(x.isIntersecting)t=setTimeout(()=>b.play().catch(()=>{}),1000);else b.pause()}).observe(b);put(f3)</script>`,
  // films with a sound track, as an outside player starts them when they come into view: with sound where the browser allows it, else muted. Below the first: one that only a click starts, one with autoplay and sound, which stands still for a visitor
  sound: `${NOTE}${SOUND}`, quiet: SOUND,
  field: '<input style="display:block;height:30px" autofocus><div style="height:27000px"></div>', bare: '<div style="height:27030px"></div>',
  // a cookie step; the answer lets something in a little later
  cookies: `<div id="ck" style="position:fixed;bottom:0;left:0;width:300px;height:90px;background:#fff">We use cookies on this site <button id="onetrust-accept-btn-handler">Accept all cookies</button></div><script>document.querySelector('#ck button').onclick=()=>{ck.remove();setTimeout(()=>{${late}},700)}</script>`,
  answered: `<div id="ck" style="position:fixed;bottom:0;left:0;width:300px;height:90px;background:#fff">We use cookies on this site <button id="onetrust-accept-btn-handler">Accept all cookies</button></div><script>document.querySelector('#ck button').onclick=()=>ck.remove()</script>`,
  never: '<p id="n"></p><script>setInterval(()=>{document.getElementById("n").textContent=Math.random()},100)</script>',
  moves: `<style>@keyframes g{from{height:0}to{height:400px}}#g{background:#c00;height:400px;animation:g 1.5s linear}</style><div id="g"></div>`,
  // inside a shadow root, open and closed: something grows; something is changed at every frame for 2 s, then an element comes
  grows: `<x-map></x-map><script>customElements.define('x-map',class extends HTMLElement{connectedCallback(){this.attachShadow({mode:'open'}).innerHTML='<style>@keyframes g{from{height:0}to{height:400px}}div{background:#c00;height:400px;animation:g 1.5s linear}</style><div></div>'}})</script>`,
  rolls: `<x-row></x-row><script>customElements.define('x-row',class extends HTMLElement{connectedCallback(){const r=this.attachShadow({mode:'closed'});r.innerHTML='<p style="height:20px">0</p>';const p=r.firstChild;const from=performance.now();(function step(t){p.style.marginLeft=(t%50)+'px';if(t-from<2000)requestAnimationFrame(step);else{p.style.marginLeft=0;r.append(Object.assign(document.createElement('div'),{style:'height:400px;background:#c00'}))}})(from)}})</script>`,
};
const png = new PNG({ width: 30, height: 40 }); png.data.fill(200); const image = PNG.sync.write(png);
// the film answers late: the scroll is past it before it plays
const srv = createServer((q, r) => { const p = q.url.slice(1); if (p.endsWith('.webm')) { const f = p === 'sound.webm' ? S : A; setTimeout(() => { r.setHeader('content-type', 'video/webm'); r.setHeader('content-length', f.length); r.end(f); }, 600); return; } if (p.startsWith('slow')) { setTimeout(() => { r.setHeader('content-type', p.endsWith('png') ? 'image/png' : 'application/json'); r.end(p.endsWith('png') ? image : '{}'); }, 1500); return; } r.setHeader('content-type', 'text/html'); if (!(p in pages)) { r.statusCode = 404; r.end(); return; } r.end(`<!doctype html><html><head><title>t</title></head><body style="margin:0"><main>${box}</main>${pages[p]}</body></html>`); });
await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const dir = mkdtempSync(join(tmpdir(), 'still-')); let failed = 0;
const shot = (p, ...args) => new Promise((ok) => { const from = Date.now(); const f = join(dir, `${p}${args.length}.png`); const c = spawn(process.execPath, [join(HERE, 'stitch-shot.mjs'), `http://127.0.0.1:${srv.address().port}/${p}`, f, '--width', '360', '--settle', '--build', ...args]); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => { const s = (Date.now() - from) / 1000; if (code) ok({ code, err, s }); else { const i = PNG.sync.read(readFileSync(f)); ok({ code, err, s, height: i.height, data: i.data, record: JSON.parse(readFileSync(f.replace(/\.png$/, '.capture.json'), 'utf8')) }); } }); });
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 600)}`); } };
const same = async (p, ...args) => { const [a, b] = [await shot(p, '--still', ...args), await shot(p, ...args)]; assert.equal(a.code, 0, a.err); assert.equal(b.code, 0, b.err); assert.equal(a.height, b.height, 'height'); assert.ok(a.data.equals(b.data), 'the same picture'); return [a, b]; };
await check('a plain page: the same picture, in less than two thirds of the time', async () => { const [a, b] = await same('plain'); assert.equal(a.record.still, true); assert.equal(b.record.still, undefined); assert.ok(a.s < b.s * 0.67, `${a.s} s, with pauses ${b.s} s`); });
await Promise.all([
  check('a script that runs 3 s after the load: its element is in the picture', async () => { const [a] = await same('delayed'); assert.ok(a.height >= 1900, `${a.height}`); assert.equal(a.record.still, true); }),
  check('a slow answer that adds an element', async () => { const [a] = await same('answer'); assert.ok(a.height >= 1900); }),
  check('a slow lazy picture', async () => { const [a] = await same('picture'); assert.ok(a.height >= 1890, `${a.height}`); }),
]);
await Promise.all([
  check('a chain of timers that is held is not waited for; the timer beside it is', async () => { const [a] = await same('chain', '--hold-timers'); assert.ok(a.height >= 1900); assert.equal(a.record.still, true); }),
  check('after the cookie step: what the answer lets in is waited for, and nothing else', async () => { const [a] = await same('cookies'); assert.ok(a.height >= 1900, `${a.height}`); const [b, c] = await same('answered'); assert.equal(b.record.looks['a timer is to fire'], undefined); assert.ok(b.record.seconds.load < c.record.seconds.load, `${b.record.seconds.load} s, with pauses ${c.record.seconds.load} s`); }),
  check('an entrance that is still moving', async () => { const [a] = await same('moves'); assert.ok(a.height >= 1900); }),
  check('inside a shadow root: what still grows, and what is changed until an element comes, is waited for', async () => { for (const p of ['grows', 'rolls']) { const [a] = await same(p); assert.ok(a.height >= 1900, `${p} ${a.height}`); assert.equal(a.record.still, true, p); } }),
  check('a page that never gets still is captured, no later than with pauses, and the record says why', async () => { const [a, b] = [await shot('never', '--still'), await shot('never')]; assert.equal(a.code, 0, a.err); assert.equal(typeof a.record.still, 'string'); assert.ok(a.s <= b.s * 1.5 + 2.5, `${a.s} s, with pauses ${b.s} s`); }),
]);
await Promise.all([
  check('a timer that sets itself again for ever is waited for 3 s, not to the end', async () => { const [a, b] = await same('looks'); assert.equal(a.record.still, true); assert.ok(a.record.seconds.settle < 6, JSON.stringify(a.record.seconds)); assert.ok(a.s < b.s, `${a.s} s, with pauses ${b.s} s`); }),
  check('one that finds something after 2 s: it is in the picture', async () => { const [a] = await same('finds'); assert.ok(a.height >= 1900, `${a.height}`); }),
  check('something that starts when the reader stays for a second: it is in the picture', async () => { const a = await shot('stays', '--still'); assert.ok(a.height >= 10900, `${a.height}`); }),
  check('a film the page plays only while it is in view is recorded, with one that waits a second there; one that is never played is not', async () => { const a = await shot('films', '--still'); assert.equal(a.code, 0, a.err); assert.deepEqual(a.record.films.map((f) => f.area[1]), [4000, 6680], JSON.stringify(a.record.films)); assert.equal(a.record.still, true); }),
  check('the same without --still, as the live page is captured', async () => { const a = await shot('films'); assert.equal(a.code, 0, a.err); assert.deepEqual(a.record.films.map((f) => f.area[1]), [4000, 6680], JSON.stringify(a.record.films)); }),
  check('a film the page starts with its sound is recorded, with a note before it and without; one that waits for a click, or has autoplay and sound, is not', async () => {
    for (const p of ['quiet', 'sound']) for (const how of [[], ['--still']]) { const a = await shot(p, ...how); assert.equal(a.code, 0, a.err); assert.deepEqual(a.record.films.map((f) => f.area[1]), [4000], `${p} ${how}: ${JSON.stringify(a.record.films)}`); }
  }),
  check('a field, a class written again at every scroll: no part of the picture waits for them', async () => { const [field] = await same('field'); const changed = (r) => r.record.looks['it changed a moment ago'] || 0; // looks are counted, not seconds: those follow the machine
    assert.deepEqual([changed(field), changed(await shot('again', '--still'))], [0, 0]); assert.ok(changed(await shot('never', '--still')) > 3); }),
]);
await check('only for a page of ours', async () => { const c = await new Promise((ok) => { const x = spawn(process.execPath, [join(HERE, 'stitch-shot.mjs'), 'http://127.0.0.1:1/', join(dir, 'x.png'), '--settle', '--still']); let e = ''; x.stderr.on('data', (d) => { e += d; }); x.on('close', () => ok(e)); }); assert.match(c, /--still needs --build/); });
srv.close(); rmSync(dir, { recursive: true, force: true }); console.log(failed ? `\nstitch-shot still: ${failed} check(s) failed` : '\nstitch-shot still: all checks passed'); process.exit(failed ? 1 : 0);
