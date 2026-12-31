#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * menu-reach.mjs in check-once.mjs: a menu that lies behind its own bar looks in the picture as the live one and answers no click: the page fails and says what lies over it. Silent where
 * the live page's own is covered too, where only an edge is covered, under a cookie question, and where the live page doesn't show the entry. Real Chrome.   Run: node <this file>
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';
import { liveSays, liveTwin, reachInPage, unreached } from '../menu-reach.mjs';

const faults = (...a) => unreached(...a).faults;
const CSS = `body{margin:0;font:16px/20px sans-serif;color:#222}main{height:2400px;padding:20px;background:#eef}h1{margin:0}a{color:#123}header{position:sticky;top:0;z-index:5;background:#fff}.bar{display:flex;height:60px;align-items:center;gap:20px;padding:0 20px}nav{display:flex;gap:16px}
footer{position:relative;height:100px;padding:20px;background:#ddd}.behind nav{z-index:-3}.down .bar.moved nav{z-index:-3}.veil::after{content:"";position:absolute;inset:0}.off nav a{pointer-events:none}.edge .bar{position:relative}.edge .bar i{position:absolute;left:0;top:0;height:60px;width:40px}`;
const page = (kind, script = '') => `<div class="${kind}"><header><div class="bar"><a href="/" class="logo">Harbour</a><nav id="menu"><a href="/boats">Boats</a><a href="/crew">Crew</a></nav><i></i></div></header><main><h1>Hello</h1><p>Words of the page</p></main><footer class="${kind === 'foot' ? 'veil' : ''}"><a href="/terms">Terms</a></footer></div>${script}`;
const MOVES = '<script>addEventListener("scroll", () => document.querySelector(".bar").classList.toggle("moved", scrollY > 50));</script>';
const LIVE = { both: 'behind', offboth: 'off' }; const OURS = { fine: '', behind: 'behind', both: 'behind', unsaved: 'behind', off: 'off', offboth: 'off', offunsaved: 'off', foot: 'foot', down: 'down', edge: 'edge' };
const t = await siteFixture('menu-reach', { slugs: Object.keys(OURS), css: CSS, body: (p, side) => page(side === 'live' ? LIVE[p] || '' : OURS[p], side !== 'live' && p === 'down' ? MOVES : '') });
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out);
for (const p of Object.keys(OURS)) if (!/unsaved$/.test(p)) t.put(`stardust/current/pages/${p}.html`, `<!doctype html><html><head><style>${CSS}</style></head><body>${page(LIVE[p] || '')}</body></html>`);
r = await t.run(); const why = (p) => t.record(p).reasons.join('; ');
await t.check('a menu behind its own bar fails, and the sentence names the entries, what lies over them and what put them there', () => {
  assert.equal(t.record('behind').pixelPass, true, 'the picture shows nothing of it'); assert.equal(t.record('behind').pass, false);
  assert.match(why('behind'), /^the mouse does not reach "Boats", "Crew" in the header: div\.bar lies over them \(z-index: -3 on nav#menu puts them behind it, [^)]*\)\. A click there never gets to them, on the live page it does$/);
});
await t.check('it fails without a saved page of the source too: the live page shows the entries, and no place of ours answers', () => assert.match(why('unsaved'), /^the mouse does not reach "Boats", "Crew" in the header: div\.bar lies over them .*, and the live page shows them there$/));
await t.check('a link of the footer under a layer, and a menu that goes behind only when the page is scrolled', () => {
  assert.match(why('foot'), /^the mouse does not reach "Terms" in the footer: footer\.veil lies over it\. /); assert.match(why('down'), /^the mouse does not reach "Boats", "Crew" in the header once the page is scrolled one screen down: div\.bar lies over them/);
});
await t.check('entries that our own style switches off: a fault where the live page answers there, silent where it does not either, a note where nothing is known', () => {
  assert.match(why('off'), /^the mouse does not reach "Boats", "Crew" in the header: pointer-events: none switches them off\. A click there never gets to them, on the live page it does$/); const said = (p) => (t.record(p).notes || []).filter((n) => /switched off/.test(n));
  assert.deepEqual([t.record('offboth').pass, said('offboth')], [true, []], why('offboth')); assert.equal(t.record('offunsaved').pass, true, why('offunsaved')); assert.equal(said('offunsaved').length, 1); assert.match(said('offunsaved')[0], /^360: "Boats", "Crew" in the header: switched off by pointer-events: none, and nothing here says/);
});
await t.check('silent: a menu that answers, one whose live page is covered too, and a link with one covered edge', () => { for (const p of ['fine', 'both', 'edge']) assert.equal(t.record(p).pass, true, `${p}: ${why(p)}`); });
await t.check('what the live page does not show, or shows elsewhere than its saved page, is not judged by that page', () => {
  const x = { text: 'Boats', href: 'http://a.test/boats', where: 'header', at: [false, false, false], over: 'div.bar', box: [100, 20, 50, 20] }; const item = { kind: 'link', state: 'visible', text: 'boats', href: '/boats', inChrome: true, x: 100, y: 20, w: 50, h: 20 }; const live = (items) => ({ items, url: 'http://a.test/', width: 360, follows: [] }); const reach = (at) => ({ asked: 1, rest: [{ ...x, at }], down: [] });
  assert.equal(liveTwin(x, [{ ...item, state: 'hidden' }], 'http://a.test/'), null); assert.deepEqual(faults(reach(x.at), live([]), []), []); const burger = { ...x, text: 'Open menu', href: undefined }; assert.equal(liveTwin(burger, [{ ...item, kind: 'button', text: '', href: undefined }], 'http://a.test/').kind, 'button', 'a button without words, by its place'); assert.equal(liveTwin(burger, [{ ...item, x: 200 }], 'http://a.test/'), null); const away = [{ ...x, at: [true, true, true], box: [8, 900, 344, 20] }]; assert.equal(liveSays(item, away, 'http://a.test/'), null); assert.equal(faults(reach(x.at), live([item]), away).length, 1);
  assert.deepEqual(faults(reach([false, true, false]), live([item]), away), [], 'one place answers and nothing is known of the live page'); assert.equal(faults(reach([false, true, false]), live([item]), [{ ...x, at: [true, true, true] }]).length, 1); assert.deepEqual(faults(reach(x.at), live([item]), [x]), []);
});
const browser = await (await import('../../../stardust/scripts/browser.mjs')).openBrowser({ mode: 'chrome' });
try {
  const p = await browser.newPage({ viewport: { width: 360, height: 900 } }); const ask = async (html) => { await p.setContent(html); return p.evaluate(reachInPage, {}); };
  await t.check('a link on the lower edge of the window is asked as any other, one far down too, and the page stands where it stood', async () => {
    const l = await ask('<body style="margin:0"><main style="height:890px"></main><footer style="height:3000px"><a href="/a" style="display:block;height:19.4px;width:90px">Edge</a><a href="/b" style="position:absolute;top:3000px">Far</a></footer>'); assert.deepEqual(l.map((x) => [x.text, x.at.every(Boolean)]), [['Edge', true], ['Far', true]]); assert.equal(await p.evaluate(() => window.scrollY), 0);
  });
  await t.check('under a cookie question or a note the menu is asked all the same, not under a layer that nobody sees; not asked: a closed menu, a link of the content', async () => {
    const l = await ask('<header><nav><a href="/a">Open</a><div style="height:0;overflow:hidden"><a href="/b">Shut</a></div></nav></header><main><nav><a href="/c">Crumb</a></nav></main><div style="position:fixed;inset:0"><p>We use cookies</p></div>'); assert.deepEqual(l.map((x) => [x.text, x.at.every(Boolean)]), [['Open', true]]);
    const under = (style, words) => ask(`<header><nav><a href="/a">Open</a></nav></header><div style="position:fixed;top:0;left:0;width:200px;height:60px;${style}">${words}</div>`); for (const [style, words, at] of [['', 'You are in another country', true], ['opacity:0', 'You are in another country', false], ['', '', false]]) assert.equal((await under(style, words))[0].at[0], at, style + words);
  });
} finally { await browser.close(); }
t.end();
