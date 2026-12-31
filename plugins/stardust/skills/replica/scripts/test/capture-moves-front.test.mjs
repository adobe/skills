#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop, no-restricted-syntax */
/**
 * capture-moves.mjs, with a real Chrome: something that changes lies in front of a drawing. Only what the drawing itself paints says whether it moves, on both
 * sides and with less motion too; and looking at it alone leaves no trace in the page.
 *   node test/capture-moves-front.test.mjs
 */
import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'; import { createServer } from 'node:http'; import { createRequire } from 'node:module'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs'; import { alike, measureDrawings, moveProblems, roundsOf } from '../capture-moves.mjs'; import { wave } from './lib/drawings.mjs';

assert.deepEqual(roundsOf([0, 1, 2], new Map([[0, [0, 0, 100, 100]], [1, [50, 50, 100, 100]], [2, [300, 0, 50, 50]]])), [[0, 2], [1]]);
const place = { kind: 'canvas', at: [20, 100, 320, 240] }; assert.equal(alike(place, [{ kind: 'animation', at: [20, 100, 320, 240] }, { kind: 'canvas', at: [20, 180, 320, 240] }, { kind: 'canvas', at: [20, 110, 90, 60] }]), 1); assert.equal(alike(place, [{ kind: 'canvas', at: [20, 110, 90, 60] }]), null);

const HERE = join(dirname(fileURLToPath(import.meta.url)), '..'); let PNG = null; try { createRequire(import.meta.url).resolve('playwright/package.json'); ({ PNG } = createRequire(import.meta.url)('pngjs')); } catch { PNG = null; }
if (!PNG) { console.log('skip  capture-moves in front (playwright or pngjs not importable from the scripts dir)'); process.exit(0); }
// a card over two thirds of the drawing that changes its colour, whatever the visitor asked for
const card = '<div class="card"></div><script>{const c=document.currentScript.previousElementSibling;let n=0;setInterval(()=>{n+=1;c.style.background=n%2?"#fff":"#bcd"},300)}</script>'; const box = (inner, more = '') => `<div class="box"${more}>${inner}</div>`;
const paint = (n) => `linear-gradient(135deg,${Array.from({ length: 9 }, (_, i) => `rgb(${[90, 60, 200].map((k) => Math.round(k * (0.75 + 0.25 * Math.sin(i * 2 + n)))).join()})`).join()})`;
const pages = {
  live: box(wave() + card), moves: box(wave({ first: 5 }) + card), stands: box(wave({ still: true }) + card),
  // no canvas at all: a still picture under the card; the same painted by a script that writes its background
  picture: box(`<div style="height:240px;background:${paint(0)}"></div>${card}`), script: box(`<div style="height:240px"></div><script>{const d=document.currentScript.previousElementSibling;(function step(t){d.style.backgroundImage='${'@'}'.replace('@',window.paint((t||0)/500));requestAnimationFrame(step)})()}</script>${card}`),
};
// a card with an animation of its own, seen through, and wholly on the drawing: each of the two is asked for by itself
const glass = (moves) => `<div class="card glass${moves ? ' on' : ''}"></div>`; pages.both = box(wave() + glass(true)); pages.onlycard = box(wave({ still: true }) + glass(true)); pages.onlywave = box(wave({ first: 5 }) + glass(false)); pages.none = box(wave({ still: true }) + glass(false));
// a note that stops the page behind it, in every load; and a drawing below the first screen that stands in our first load and moves in the next
const note = `<div class="site-popup" id="n" style="display:none;position:fixed;top:40px;left:20px;width:300px;height:160px;background:#fc0"><p>Sign up and stay updated every week</p><button aria-label="Close">x</button></div><script>setTimeout(()=>{n.style.display='block';document.body.style.cssText='position:fixed;width:100%'},800);n.lastChild.onclick=()=>{n.style.display='none';document.body.style.cssText=''}</script>`;
const below = (o) => `${note}<div style="height:1800px">text</div>${box(wave(o))}`; pages.noted = below({}); let loads = 0;
// our copy loads a tag manager after "Accept" and tells this server whether it was answered in the browser or let out (the name leads nowhere), and in which load
const told = []; let tagged = 0; const tag = (n) => `<div id="onetrust-banner-sdk" style="position:fixed;bottom:0;left:0;right:0;height:80px;background:#ccc"><button id="onetrust-accept-btn-handler">Accept</button></div><script>document.querySelector('#onetrust-accept-btn-handler').onclick=()=>{document.querySelector('#onetrust-banner-sdk').remove();
  const which=matchMedia('(prefers-reduced-motion: reduce)').matches?'less':'load ${n}';const s=document.createElement('script');s.src='http://none.googletagmanager.com/tag.js';s.onload=()=>fetch('/told/kept in, '+which);s.onerror=()=>fetch('/told/let out, '+which);document.head.append(s)}</script>`;
const html = (p) => `<!doctype html><title>A page</title><style>body{margin:0;font:16px/24px sans-serif}main{padding:20px}.box{position:relative;width:320px;height:240px}.card{position:absolute;left:10px;top:10px;width:300px;height:160px;background:#fff;transition:color 1s}.glass{opacity:.75}.on{animation:g 2.4s linear infinite}@keyframes g{45%{background:#fff}55%,95%{background:#d8e2f0}}canvas{display:block}</style><script>window.paint=(n)=>'linear-gradient(135deg,'+Array.from({length:9},(_,i)=>'rgb('+[90,60,200].map((k)=>Math.round(k*(0.75+0.25*Math.sin(i*2+n)))).join()+')').join()+')'</script><main><h1>A page</h1>${pages[p] || p}<div style="height:1500px">text</div></main>`;
const trace = `<style>*{transition:all .2s}</style><input id="f" autofocus style="color: red !important">${box(wave() + card, ' style="top:0px;visibility:inherit"')}<p style="visibility:hidden">not shown</p><script>window.heard=[];for(const e of ['transitionrun','blur','focus'])addEventListener(e,(x)=>{if(!x.target.matches||!x.target.matches('.card'))heard.push(e)},true)</script>`;
const srv = createServer((q, r) => { const p = q.url.slice(1); r.setHeader('content-type', 'text/html'); if (p.startsWith('told/')) { told.push(decodeURIComponent(p.slice(5))); r.end(); return; } if (p === 'tagged') { tagged += 1; r.end(html(box(wave({ still: tagged === 1 })) + tag(tagged))); return; } if (p === 'later') { loads += 1; r.end(html(below({ still: loads === 1 }))); return; } if (p !== 'trace' && !(p in pages)) { r.statusCode = 404; r.end(); return; } r.end(html(p === 'trace' ? trace : p)); }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const at = `http://127.0.0.1:${srv.address().port}`; const dir = mkdtempSync(join(tmpdir(), 'front-'));
const shot = (p, out, ...args) => new Promise((ok) => { const c = spawn(process.execPath, [join(HERE, 'stitch-shot.mjs'), `${at}/${p}`, out, '--settle', ...args], { env: { ...process.env, STARDUST_MOMENT_MS: '3000' } }); let err = ''; c.stderr.on('data', (d) => { err += d; }); c.stdout.on('data', () => {}); c.on('close', (code) => ok({ code, err })); });
let failed = 0; const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 900)}`); } };
const plain = ({ cells, colours, ...m }) => m; const said = {};
await Promise.all([360, 1440].map(async (w) => {
  const d = join(dir, String(w)); const live = await shot('live', join(d, 'live.png'), '--width', String(w), '--hold-timers', '--freeze-baseline'); const base = live.code ? {} : JSON.parse(readFileSync(join(d, 'baseline.json'), 'utf8')); const ours = {};
  for (const p of live.code ? [] : ['moves', 'stands', 'picture', 'script']) { const f = join(d, `${p}.png`); const r = await shot(p, f, '--width', String(w), '--build', '--still', '--moving', join(d, 'baseline.json')); ours[p] = r.code ? r : JSON.parse(readFileSync(f.replace('.png', '.capture.json'), 'utf8')); } said[w] = { live, base, ours };
}));
for (const w of [360, 1440]) {
  const { live, base, ours } = said[w]; const tell = (p) => `${JSON.stringify((base.moves || []).map(plain))} ${p ? JSON.stringify((ours[p].moves || ours[p])) : ''}`; const fails = (p) => { assert.ok(ours[p].moves, tell(p)); return moveProblems(base.moves, ours[p].moves).map((x) => x.text).join(); };
  await check(`${w}: the live drawing moves by itself, and with less motion it stands: the card in front says nothing about it`, () => { assert.equal(live.code, 0, live.err); assert.equal(base.moves.length, 1); const [m] = base.moves; assert.equal(m.moves, true, tell()); assert.equal(m.still.replaced, true, tell()); assert.ok(m.share > 0.5, tell()); });
  await check(`${w}: one of ours that moves passes; one that stands is named, though the card changes`, () => { assert.equal(fails('moves'), '', tell('moves')); assert.match(fails('stands'), /stands still here/, tell('stands')); assert.equal(ours.stands.moves[0].share, 0); });
  await check(`${w}: a still picture in place of the canvas is named too; one that a script moves without a canvas passes`, () => { assert.match(fails('picture'), /stands still here/, tell('picture')); assert.equal(fails('script'), '', tell('script')); });
}
await check('a card that moves on a drawing that moves: both are asked for, and each says only what it does itself', async () => {
  const f = join(dir, 'both', 'live.png'); const live = await shot('both', f, '--width', '360', '--hold-timers', '--freeze-baseline'); assert.equal(live.code, 0, live.err); const base = JSON.parse(readFileSync(join(dir, 'both', 'baseline.json'), 'utf8')); const list = base.moves.filter((m) => m.moves); assert.deepEqual(list.map((m) => m.kind).sort(), ['animation', 'canvas'], JSON.stringify(base.moves.map(plain)));
  for (const [p, canvas, animation] of [['both', true, true], ['onlycard', false, true], ['onlywave', true, false], ['none', false, false]]) {
    const o = join(dir, 'both', `${p}.png`); const r = await shot(p, o, '--width', '360', '--build', '--still', '--moving', join(dir, 'both', 'baseline.json')); assert.equal(r.code, 0, r.err); const { moves } = JSON.parse(readFileSync(o.replace('.png', '.capture.json'), 'utf8')); list.forEach((m, i) => assert.equal(moves[i].moved && moves[i].colour !== false, { canvas, animation }[m.kind], `${p} ${m.kind}: ${JSON.stringify(moves)}`));
  }
});
await check('the second load of ours is one of its own: a note that stops the page is closed there again', async () => {
  const d = join(dir, 'noted'); const live = await shot('noted', join(d, 'live.png'), '--width', '360', '--hold-timers', '--freeze-baseline'); assert.equal(live.code, 0, live.err); const base = JSON.parse(readFileSync(join(d, 'baseline.json'), 'utf8')); assert.equal(base.moves[0].moves, true); const notes = join(d, 'notes.json'); writeFileSync(notes, JSON.stringify({ closedNotes: ['Sign up and stay updated every week'] }));
  const r = await shot('later', join(d, 'ours.png'), '--width', '360', '--build', '--still', '--moving', join(d, 'baseline.json'), '--notes', notes); assert.equal(r.code, 0, r.err); const ours = JSON.parse(readFileSync(join(d, 'ours.capture.json'), 'utf8')); assert.equal(ours.moves[0].looks, 2, JSON.stringify(ours.moves)); assert.equal(moveProblems(base.moves, ours.moves).length, 0, JSON.stringify(ours.moves)); assert.equal(ours.closedNotes.length, 1);
});
await check('nothing is counted in the customer\'s figures: a tag asked for after "Accept" stays in the browser in the second look and in the load with less motion too', async () => {
  const o = join(dir, 'tagged.png'); assert.equal(said[360].base.moves[0].still.replaced, true); const r = await shot('tagged', o, '--width', '360', '--build', '--still', '--moving', join(dir, '360', 'baseline.json')); assert.equal(r.code, 0, r.err); const { moves } = JSON.parse(readFileSync(o.replace('.png', '.capture.json'), 'utf8'));
  assert.equal(moves[0].looks, 2, JSON.stringify(moves)); assert.deepEqual(told.sort(), ['kept in, less', 'kept in, load 1', 'kept in, load 2']);
});
await check('the page is as it was: the same styles, the same focus, and it has heard nothing', async () => {
  const b = await openBrowser({ mode: 'chrome' }); try {
    const c = await newContext(b, { viewport: { width: 800, height: 900 } }); const page = await c.newPage(); await page.goto(`${at}/trace`); await page.waitForTimeout(500);
    const state = () => page.evaluate(() => ({ styles: [...document.querySelectorAll('body *:not(.card)')].map((e) => e.hasAttribute('style') && e.style.cssText), shows: [...document.querySelectorAll('body *')].map((e) => getComputedStyle(e).visibility).join(), focus: document.activeElement.id, sheets: document.adoptedStyleSheets.length })); const before = await state(); await page.evaluate(() => { window.heard.length = 0; });
    const { moves: m } = await measureDrawings(page, { shot: async () => PNG.sync.read(await page.screenshot()), vh: 900 }); assert.equal(m.length, 1); assert.equal(m[0].moves, true); await page.waitForTimeout(500);
    assert.deepEqual(await state(), before); assert.equal(before.focus, 'f'); assert.deepEqual(await page.evaluate(() => window.heard), []);
    let n = 0; await assert.rejects(measureDrawings(page, { shot: async () => { n += 1; if (n === 6) throw new Error('no picture'); return PNG.sync.read(await page.screenshot()); }, vh: 900 }), /no picture/); await page.waitForTimeout(500); assert.deepEqual(await state(), before, 'also when a picture fails in between');
  } finally { await b.close(); }
});
srv.close(); rmSync(dir, { recursive: true, force: true }); console.log(failed ? `\ncapture-moves in front: ${failed} check(s) failed` : '\ncapture-moves in front: all checks passed'); process.exit(failed ? 1 : 0);
