#!/usr/bin/env node
/**
 * check-once.mjs: a film that plays by itself. Its moment never decides (the hosts here cannot rewind it, as slow real ones); the film, its place, its
 * size and everything on it do. Real Chrome, local servers. Run: node check-once-film.test.mjs
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { openBrowser } from '../../../stardust/scripts/browser.mjs';
import { askFilms, coverFilms, filmBytes, markFilms } from '../stitch-shot.mjs';
import { siteFixture } from './lib/check-fixture.mjs';
import { A } from './lib/film.mjs';

// 160×90 px: A (lib/film.mjs) is red, then blue, 4 s; B is green, then yellow, 6 s
const B = Buffer.from('GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQJChYECGFOAZwEAAAAAAAVkEU2bdLpNu4tTq4QVSalmU6yBoU27i1OrhBZUrmtTrIHWTbuMU6uEElTDZ1OsggEjTbuMU6uEHFO7a1OsggU77AEAAAAAAABZAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAVSalmsCrXsYMPQkBNgIxMYXZmNjIuMy4xMDBXQYxMYXZmNjIuMy4xMDBEiYhAt3AAAAAAABZUrmvIrgEAAAAAAAA/14EBc8WIduhvtYzGP6icgQAitZyDdW5kiIEAhoVWX1ZQOIOBASPjg4QL68IA4JCwgaC6gVqagQJVsIRVuYEBElTDZ/tzc59jwIBnyJlFo4dFTkNPREVSRIeMTGF2ZjYyLjMuMTAwc3PWY8CLY8WIduhvtYzGP6hnyKFFo4dFTkNPREVSRIeUTGF2YzYyLjExLjEwMCBsaWJ2cHhnyKFFo4hEVVJBVElPTkSHkzAwOjAwOjA2LjAwMDAwMDAwMAAfQ7Z1QyHngQCj1oEAAIAwBgCdASqgAFoAAEcIhYWIhYSIAgICdaoD+AP6AgbKk+CGqpNdxDqqTXcQ6qk13EOqpNdxDqqTXcQYAP79bvP/4rWHWcX/it//02TxV4z/6YsAo5iBAMgAEQIAARAQABgAGFgv9AAIgIEAAACjmIEBkAARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQJYABECAAEQEAAYABhYL/QACICBAAAAo5iBAyAAEQIAARAQABgAGFgv9AAIgIEAAACjmIED6AARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQSwABECAAEQEAAYABhYL/QACICBAAAAo5eBBXgA8QEAARAQFGAAYWC/0AAiAgQAAKOYgQZAABECAAEQEAAYABhYL/QACICBAAAAo5iBBwgAEQIAARAQABgAGFgv9AAIgIEAAACjmIEH0AARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQiYABECAAEQEAAYABhYL/QACICBAAAAo5iBCWAAEQIAARAQABgAGFgv9AAIgIEAAACjmIEKKAARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQrwABECAAEQEAAYABhYL/QACICBAAAAo9aBC7iA8AUAnQEqoABaAABHCIWFiIWEiAICAnWqA/gCBpoT4Iaqk13EOqpNdxDqqTXcQ6qk13EOqpNdxBgA/v8TS3/8XxfxfF/F8X/xfF/89M15g/wsAKOYgQyAABECAAEQEAAYABhYL/QACICBAAAAo5iBDUgAEQIAARAQABgAGFgv9AAIgIEAAACjmIEOEAARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQ7YABECAAEQEAAYABhYL/QACICBAAAAo5iBD6AAEQIAARAQABgAGFgv9AAIgIEAAACjmIEQaAARAgABEBAAGAAYWC/0AAiAgQAAAKOXgREwAPEBAAEQEBRgAGFgv9AAIgIEAACjmIER+AARAgABEBAAGAAYWC/0AAiAgQAAAKOYgRLAABECAAEQEAAYABhYL/QACICBAAAAo5iBE4gAEQIAARAQABgAGFgv9AAIgIEAAAAfQ7Z17OeCFFCjmIEAAAARAgABEBAAGAAYWC/0AAiAgQAAAKOYgQDIABECAAEQEAAYABhYL/QACICBAAAAo5iBAZAAEQIAARAQABgAGFgv9AAIgIEAAACjmIECWAARAgABEBAAGAAYWC/0AAiAgQAAABxTu2uku4+zgQC3iveBAfGCAaPwgQO7kbOCC7i3i/eBAfGCAaPwggHG', 'base64');
const CSS = 'body{margin:0;font:16px/1.4 sans-serif}.hero{position:relative;height:400px;overflow:hidden;background:#222}.hero video,.hero .pic{position:absolute;left:0;top:0;width:100%;height:100%;object-fit:cover}.hero p{position:absolute;left:20px;top:60px;margin:0;color:#fff;font-size:32px}section{height:900px;padding:20px;box-sizing:border-box;background:#e8eef7}\n';
const film = (src, style = '', more = 'autoplay loop') => `<video muted playsinline ${more} src="/${src}" style="${style}"></video>`;
const build = { same: film('copy.webm'), none: '<div class="pic" style="background:#f00"></div>', other: film('b.webm'), moved: film('a.webm', 'left:120px'), small: film('a.webm', 'height:330px'), fit: film('a.webm', 'object-fit:contain'), text: film('a.webm'), paused: film('a.webm', '', 'loop'), wide: film('a.webm', 'width:712px;left:-176px;max-width:none'), extra: film('a.webm') };
const words = (p, side) => (p === 'text' && side === 'build' ? 'A quieter headline' : 'A bright headline');
const slugs = Object.keys(build);
const t = await siteFixture('check-once-film', { slugs, css: CSS, files: { 'a.webm': A, 'copy.webm': A, 'b.webm': B }, body: (p, side) => `<main><div class="hero">${side === 'build' ? build[p] : p === 'extra' ? '<div class="pic" style="background:#f00"></div>' : film('a.webm')}<p>${words(p, side)}</p></div><section><p>The page called ${p}</p></section></main>` });
if (!t) process.exit(0);
let r = await t.freeze(); const base = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`)); const why = (p) => t.record(p).reasons.join('; ');
await t.check('the reference names the film, its running time, its length in bytes, its place and where its whole picture lies', () => {
  assert.equal(r.code, 0, r.out); const [f] = base('same').films; assert.match(f.src, /\/a\.webm$/); assert.deepEqual([f.seconds, f.size, f.bytes, f.area, f.frame], [4, [160, 90], A.length, [0, 0, 360, 400], [-176, 0, 711, 400]]); assert.deepEqual(base('extra').films, []);
});
r = await t.run();
await t.check('the same film passes, from another address too, and when its box is cut out by the part around it', () => { for (const p of ['same', 'wide']) { assert.equal(t.record(p).pass, true, `${p}: ${why(p)}`); assert.ok(t.record(p).pct < 0.1, `${p} ${t.record(p).pct}`); } });
await t.check('no film, another film, one that stands still, one the live page does not have: fails and says so', () => {
  for (const p of ['none', 'other', 'paused', 'extra']) assert.equal(t.record(p).pass, false, p);
  assert.match(why('none'), /film: a\.webm does not play here/); assert.match(why('other'), /film: b\.webm \(6 s\) is not the live page's a\.webm \(4 s\)/); assert.match(why('paused'), /film: a\.webm does not play here/); assert.match(why('extra'), /film: a\.webm does not play on the live page/);
});
await t.check('the log keeps the verdict of each page, for summary.json is written over', () => { const l = t.steps('verdict'); assert.equal(l.length, slugs.length); const x = l.find((v) => v.slug === 'other'); assert.deepEqual([x.is, x.was], ['fail', null]); assert.match(x.why[0], /film: b\.webm/); });
await t.check('moved, smaller, or fitted differently: fails', () => {
  for (const p of ['moved', 'small', 'fit']) assert.equal(t.record(p).pass, false, p);
  assert.match(why('moved'), /film: a\.webm has another place or size: 240×400 at 120, 0, on the live page 360×400 at 0, 0/); assert.match(why('small'), /another place or size: 360×330 at 0, 0/); assert.match(why('fit'), /cut or stretched differently/);
});
await t.check('another text on the film fails', () => { assert.equal(t.record('text').pass, false); assert.match(why('text'), /missing text/); });
await t.check('a reference from before films were compared says that it has to be frozen again', async () => {
  const f = 'stardust/replica/gates/all-360/same/baseline.json'; const j = base('same'); delete j.films; t.put(f, JSON.stringify(j)); t.put('styles/styles.css', `${CSS}p{letter-spacing:0.01px}\n`); r = await t.run('--only', 'same'); assert.equal(t.record('same').pass, false, r.out); assert.match(why('same'), /delete its baseline\.json/);
});
await t.check('a film whose address answers with a page first is asked for once more; the length of that page is no film\'s, and one that never comes has none', async () => {
  let asked = 0; const srv = createServer((q, a) => {
    if (q.url === '/') { a.setHeader('content-type', 'text/html'); a.end('<!doctype html><video muted autoplay loop width="300" height="200" src="/late.webm"></video><video muted autoplay loop width="300" height="200" src="/never.webm"></video><video muted autoplay src=""></video><video muted autoplay><source data-src="/swapped.webm"></video><video muted preload="none" src="/rests.webm"></video><script>window.loads=0;setTimeout(()=>document.querySelectorAll("video").forEach((v,i)=>{if(i>1)v.addEventListener("loadstart",()=>{loads+=1})}),200)</script>'); return; } if (/swapped|rests/.test(q.url)) asked += 10;
    if (q.url === '/late.webm' && (asked += 1) > 1) { a.setHeader('content-type', 'video/webm'); a.setHeader('content-length', A.length); a.end(A); return; } a.setHeader('content-type', 'text/html'); a.setHeader('content-length', 3038); a.end('x'.repeat(3038));
  }); await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const b = await openBrowser({ mode: 'plain' });
  try {
    const p = await b.newPage(); const bytes = filmBytes(p); await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction(() => [...document.querySelectorAll('video')].slice(0, 2).every((v) => v.error)); await p.waitForTimeout(400); await markFilms(p); assert.equal(await askFilms(p), 2); await p.waitForFunction(() => document.querySelector('video').readyState >= 1 && document.querySelectorAll('video')[1].error);
    const [x, y] = await coverFilms(p, bytes); assert.deepEqual([x.seconds, x.size, x.bytes], [4, [160, 90], A.length]); assert.deepEqual([y.seconds, y.size, y.bytes], [null, null, null]); assert.equal(asked, 2); assert.equal(await askFilms(p), 1, 'only what did not load'); assert.equal(await p.evaluate(() => window.loads), 0, 'one without an address, and one that waits to be asked for, stay as they are');
  } finally { await b.close(); srv.closeAllConnections(); srv.close(); }
});
t.end();
