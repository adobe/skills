#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * When check-once.mjs uses a page's actions, with a real Chrome: after its pictures pass or fail a second time, at once where a fault is likely,
 * else owed until nothing else is open. Owed is never a pass, the last check finds a menu that only a shared style broke, nobody waits for a page that does not use its
 * menus. And a page without live pictures is left out: no live load, no verdict, no exit 0.
 *   node test/check-once-owed.test.mjs
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const JS = `const b = document.querySelector('header button'); const p = document.querySelector('header div');
b.addEventListener('click', () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); p.hidden = !o; });
document.querySelectorAll('main button').forEach((x) => x.addEventListener('click', () => { x.nextElementSibling.hidden = !x.nextElementSibling.hidden; }));\n`;
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222} header{height:60px;background:#eee} header div{position:absolute;top:60px;left:0;width:300px;background:#fff} [hidden]{display:none}\n';
const slugs = ['index', 'blog', 'shop']; const body = (p) => `<header><button aria-expanded="false">Menu</button><a href="#">Top</a><div hidden><ul><li><a href="/tours">Tours</a></li></ul></div></header><main><h1>Page ${p}</h1><button>Opening hours ${p}</button><p hidden>From nine to five.</p><div style="height:700px;background:#cde"></div></main><script src="/scripts/scripts.js"></script>`;
const proto = `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><link rel="stylesheet" href="/styles/styles.css"></head><body class="build blog">${body('blog').replace('"#"', '"/blog"')}</body></html>`;
const f = await siteFixture('check-once-owed', { slugs, width: 1440, code: { 'scripts/scripts.js': JS, 'blog-proposed.html': proto }, css: CSS, body });
if (!f) process.exit(0);
f.put('blocks/card/card.css', '.card { color: red; }\n');
const { check } = f; const G = 'stardust/replica/gates'; const json = (x) => JSON.parse(f.get(x)); const acted = () => f.steps('actions').map((x) => x.slug); const totals = () => json(`${G}/check/summary.json`).totals; const same = (s) => json(`${G}/all-1440/${s}/actions-here/record.json`).header.same || null;
const style = (more) => f.put('styles/styles.css', CSS + more); const since = async (...args) => { const n = acted().length; const r = await f.run(...args); return { ...r, acted: acted().slice(n).sort() }; };

assert.equal((await f.freeze()).code, 0); let r = await since(); assert.equal(r.code, 0, r.out); assert.match(r.out, /makes the 3 pages that pass due again/); assert.deepEqual(r.acted, ['blog', 'index', 'shop']);

style('.none{color:red}\n'); r = await since('--only', 'blog,shop');
await check('only a shared style changed and a page is not judged with it yet: the pictures stand, the actions are owed, and that is no pass', () => {
  assert.equal(r.code, 2, r.out); assert.deepEqual(r.acted, []); assert.match(r.out, /pictures pass, actions owed[^\n]*: (blog, shop|shop, blog)\. [^\n]*without --only\. Open: index \(changed since it was judged\)/); assert.match(r.out, /0 of 2 page\(s\) pass/); assert.doesNotMatch(r.out, /✗/);
  const x = f.record('blog'); assert.equal(x.pass, false); assert.equal(x.owed, true); assert.equal(x.fails, undefined); assert.equal(f.file('blog').rounds, 1); const t = totals(); assert.equal(t.pass, 1); assert.equal(t.owed, 2); assert.equal(t.flagged, 0); assert.match(f.get(`${G}/check/summary.md`), /blog \| 0\.00 owed \| 1440: pictures pass, actions owed/);
});
r = await since('--only', 'blog'); await check('asked again, unchanged: still owed, nothing is loaded', () => { assert.equal(r.code, 2, r.out); assert.deepEqual(r.acted, []); assert.match(r.out, /\(0 page loads, 1 reused\)/); });
r = await since('--only', 'index'); await check('the check that finds nothing else open uses all of them, also of pages it was not asked for', () => { assert.equal(r.code, 0, r.out); assert.deepEqual(r.acted, ['blog', 'index', 'shop']); assert.match(r.out, /3 of 3 page\(s\) pass/); assert.equal(totals().pass, 3); });

style('header div{display:none!important}\n'); r = await since();
await check('a shared style breaks the menu and no picture shows it: the last check finds it', () => { assert.equal(r.code, 2, r.out); assert.match(r.out, /3 of 3 page × width draw exactly/); assert.match(r.out, /nothing else is open/); assert.match(r.out, /✗ index — 1440: action "Menu"/); assert.equal(f.record('index').fails, 1); assert.equal(totals().pass, 2); });
style('.none{color:blue}\n'); r = await since();
await check('repaired: the page with the fault is used at once, the others when it passes', () => { assert.equal(r.code, 0, r.out); assert.equal(f.steps('actions').at(-3).slug, 'index'); assert.equal(r.acted.length, 3); });

style('.index h1{margin-top:90px}\n'); f.put('scripts/scripts.js', `${JS}// changed\n`); const from = Date.now(); r = await since();
await check('the page with the shared menus fails its picture: its actions are not used, the next page uses the menus, nobody waits', () => {
  assert.equal(r.code, 2, r.out); assert.deepEqual(r.acted, ['blog', 'shop']); assert.match(r.out, /2 of 3 page\(s\) pass/); assert.deepEqual([same('blog'), same('shop')].filter(Boolean).length, 1); assert.ok(Date.now() - from < 60000);
  assert.equal(f.record('index').pass, false); assert.equal(f.record('index').actions, undefined);
}); const was = f.file('index').rounds;
style('.index h1{margin-top:95px}\n'); f.put('scripts/scripts.js', JS.replace('x.nextElementSibling.hidden = !x.nextElementSibling.hidden;', "if (!/index/.test(x.textContent)) x.nextElementSibling.hidden = !x.nextElementSibling.hidden;")); r = await since('--only', 'index');
await check('it fails its picture a second time: its actions are used all the same, and both faults are on the list; its round is one', () => {
  assert.equal(r.code, 2, r.out); assert.ok(r.acted.includes('index')); const x = f.record('index'); assert.equal(x.pixelPass, false); assert.equal(x.fails, 2); assert.equal(f.file('index').rounds, was + 1); assert.match(x.reasons.join(), /px[\s\S]*action "Opening hours index" does nothing/);
});
f.put('scripts/scripts.js', `${JS}// changed\n`);
style(''); r = await since(); await check('repaired: it passes with its actions, the others too', () => { assert.equal(r.code, 0, r.out); assert.ok(r.acted.includes('index')); });
await f.freeze('--widths', '768'); r = await since('--widths', '768,1440'); assert.equal(r.code, 0, r.out);
f.put('scripts/scripts.js', JS); style('@media (width<1000px){.shop h1{margin-top:90px}}\n'); r = await since('--widths', '768,1440');
await check('one width fails: the actions of the page wait for all widths, and the right width is no pass', () => { assert.equal(r.code, 2, r.out); assert.ok(!r.acted.includes('shop')); const w = f.file('shop').widths; assert.equal(w[768].pixelPass, false); assert.equal(w[1440].pixelPass, true); assert.equal(w[1440].pass, false); assert.match(r.out, /✗ shop — 768: [^\n]*/); assert.doesNotMatch(r.out, /✗ shop[^\n]*owed/); });
style(''); r = await since('--widths', '768,1440'); assert.equal(r.code, 0, r.out);

style('.none{color:green}\n'); f.put('content/blog.html', '<main><div>blog, edited</div></main>'); r = await since('--only', 'blog');
await check('a page that is used now does not take over the menus of one that is owed', () => { assert.deepEqual(r.acted, ['blog']); assert.equal(same('blog'), null); assert.equal(r.code, 0, r.out); });
r = await since(); assert.equal(r.code, 0, r.out);

const shop = join(f.cwd, G, 'all-1440/shop'); rmSync(shop, { recursive: true }); const loads = { ...f.loads }; const kept = f.get(`${G}/check/pages/shop.json`); r = await since();
await check('a page without live pictures is left out: named, not captured, no verdict, no exit 0', () => { assert.equal(r.code, 2, r.out); assert.match(r.out, /left out, neither passed nor failed: shop \(no live pictures yet: start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze"\)/); assert.match(r.out, /2 of 2 page\(s\) pass/); assert.equal(f.loads.live, loads.live); const t = totals(); assert.deepEqual([t.pages, t.pass, t.left], [2, 2, 1]); assert.equal(f.get(`${G}/check/pages/shop.json`), kept); });
r = await since('--only', 'shop'); await check('nothing left to check: it ends at once', () => { assert.equal(r.code, 2, r.out); assert.match(r.out, /left out[^\n]*shop/); assert.match(r.out, /nothing to check yet/); assert.deepEqual(f.loads, loads); });
f.put(`${G}/check/freeze.json`, JSON.stringify({ running: { [process.pid]: Date.now() }, failed: {} })); r = await since('--only', 'shop'); await check('a freeze is running: it says so', () => assert.match(r.out, /shop \(its live pictures are still being captured\)/));
f.put(`${G}/check/freeze.json`, JSON.stringify({ running: {}, failed: { 'shop 1440': 'the page answered 503' } })); r = await since('--only', 'shop'); await check('its capture failed: the reason', () => assert.match(r.out, /not captured at 1440 px: the page answered 503\. Start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze" again/));
r = await f.freeze(); await check('freeze takes it, and the note is gone', () => { assert.equal(r.code, 0, r.out); assert.deepEqual(json(`${G}/check/freeze.json`), { running: {}, failed: {} }); }); r = await since(); assert.equal(r.code, 0, r.out);

f.put('stardust/prototypes/blog-proposed.html', proto); const live = f.loads.live; r = await f.run('--stage', 'prototype', '--proto-base', f.page, '--only', 'blog');
await check('the prototype stage takes the frozen pictures and uses no actions', () => { assert.equal(r.code, 0, r.out); assert.equal(f.loads.live, live); assert.match(r.out, /1 of 1 page\(s\) pass at 1440 px \(1 page loads, 0 reused\) →/); });
f.end();
