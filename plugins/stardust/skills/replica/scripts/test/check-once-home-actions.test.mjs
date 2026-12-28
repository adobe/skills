#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * check-once.mjs: the menus and the home page's own controls are used in its first check, also where its picture fails, so that both are repaired in one
 * round. Not those of another page that fails for the first time, not where the home page could not be judged: then nobody waits for its menus, and its
 * first check is still to come. Real Chrome, local servers.
 * Run: node check-once-home-actions.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const JS = `const b = document.querySelector('header button'); const p = document.querySelector('header div');
b.addEventListener('click', () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); p.hidden = !o; });
document.querySelectorAll('main button').forEach((x) => x.addEventListener('click', () => { x.nextElementSibling.hidden = !x.nextElementSibling.hidden; }));\n`;
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222} header{height:60px;background:#eee} header div{position:absolute;top:60px;left:0;width:300px;background:#fff} [hidden]{display:none}\n';
const body = (p) => `<header><button aria-expanded="false">Menu</button><a href="#">Top</a><div hidden><ul><li><a href="/tours">Tours</a></li></ul></div></header><main><h1>Page ${p}</h1><button>Opening hours ${p}</button><p hidden>From nine to five.</p><div style="height:700px;background:#cde"></div></main><script src="/scripts/scripts.js"></script>`;
let down = true; // ours answers with an error at first
const f = await siteFixture('check-once-home-actions', { status: (p, side) => (side === 'build' && p === 'index' && down ? 500 : 200), slugs: ['index', 'blog', 'shop'], width: 1440, code: { 'scripts/scripts.js': JS }, css: CSS, body });
if (!f) process.exit(0);
const { check } = f; const acted = () => f.steps('actions').map((x) => x.slug); const shift = (px, pages) => f.put('styles/styles.css', CSS + pages.map((p) => `.build.${p} h1{margin-top:${px}px}\n`).join(''));
const broken = "b.addEventListener('click', () => {});\ndocument.querySelectorAll('main button').forEach((x) => x.addEventListener('click', () => {}));\n"; let r;

assert.equal((await f.freeze()).code, 0); const run = f.run(); let t; r = await Promise.race([run, new Promise((ok) => { t = setTimeout(ok, 240000, { code: 'still waiting', out: '' }); })]); clearTimeout(t);
await check('the home page answers with an error in its first check: the others use the menus themselves and pass, the check ends, no round is used', () => {
  assert.equal(r.code, 2, r.out); assert.deepEqual([...new Set(acted())].sort(), ['blog', 'shop']); assert.match(r.out, /2 of 3 page\(s\) pass/); assert.equal(f.record('index').pass, false); assert.ok(!f.record('index').fails); assert.equal(f.record('index').actions, undefined);
});
down = false; const before = acted().length; f.put('scripts/scripts.js', `${JS.split('\n')[0]}\n${broken}`); shift(90, ['index', 'blog']); r = await f.run('--only', 'index,blog');
await check('its first check that judges it: both pages fail their pictures; the menu and the button of the home page are on its list, the other page is not used', () => {
  assert.equal(r.code, 2, r.out); assert.deepEqual([...new Set(acted().slice(before))], ['index']); const x = f.record('index'); assert.equal(x.pixelPass, false); assert.equal(x.fails, 1); assert.equal(f.file('index').rounds, 1);
  assert.match(x.reasons.join(), /px/); assert.match(x.reasons.join(), /action "Menu"/); assert.match(x.reasons.join(), /action "Opening hours index" does nothing/); assert.equal(f.record('blog').actions, undefined);
});
f.put('scripts/scripts.js', JS); shift(0, []); r = await f.run(); await check('repaired in one round: it passes with its actions', () => { assert.equal(r.code, 0, r.out); assert.equal(f.record('index').pass, true); assert.equal(f.record('blog').pass, true); });
shift(90, ['index']); const n = acted().length; r = await f.run('--only', 'index');
await check('it passed once and a style moves its picture: that is no first check, its actions wait as those of every page', () => { assert.equal(r.code, 2, r.out); assert.equal(acted().length, n); assert.equal(f.record('index').fails, 1); });
f.end();
