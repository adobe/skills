#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * check-once.mjs: on a site with two headers the first page with the second one uses its menus in its first check, also where its picture fails; not every page of
 * that header, and not one whose menu the home page has. menuOf: which menu it is. Real Chrome, local servers.   node check-once-second-menu.test.mjs
 */
import assert from 'node:assert/strict';
import { menuOf } from '../actions-compare.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const c = (text, x, more = {}) => ({ at: 'header', text, x, y: 38, w: 99, h: 40, ...more }); const one = { controls: [c('Products', 325), c('Prices', 425)] };
const pure = () => {
  assert.equal(menuOf(one), menuOf({ controls: [c('Prices', 900, { h: 41 }), c('Products', 800), { ...c('Next', 5), at: 'page' }, c('Follow us', 9, { y: 6000 }), c('Chat', 9, { foreign: true })] }), 'moved to the side, and what is no part of it'); assert.notEqual(menuOf(one), menuOf({ controls: [c('Products', 325, { w: 77 }), c('Prices', 425)] })); assert.notEqual(menuOf(one), menuOf({ controls: [c('Products', 325)] }));
  assert.equal(menuOf(null), ''); assert.equal(menuOf({ controls: [{ ...c('Next', 5), at: 'page' }] }), '');
};
const JS = `const b = document.querySelector('header button'); const p = document.querySelector('header div'); b.addEventListener('click', () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); p.hidden = !o; });\n`;
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222} header{height:60px;background:#eee} header div{position:absolute;top:60px;left:0;width:300px;background:#fff} [hidden]{display:none}\n'; const old = (p) => p.startsWith('old');
const body = (p) => `<header><button aria-expanded="false">${old(p) ? 'All products' : 'Menu'}</button><a href="/${p}">${p}</a><div hidden><ul><li><a href="/tours">Tours</a></li></ul></div></header><main><h1>Page ${p}</h1><div style="height:700px;background:#cde"></div></main><script src="/scripts/scripts.js"></script>`;
const f = await siteFixture('check-once-second-menu', { slugs: ['index', 'blog', 'old1', 'old2', 'old3'], width: 1440, code: { 'scripts/scripts.js': JS }, css: CSS, body }); if (!f) { pure(); process.exit(0); }
const { check } = f; const acted = () => f.steps('actions').map((x) => x.slug); const shift = (px, l) => f.put('styles/styles.css', CSS + l.map((p) => `.build.${p} h1{margin-top:${px}px}\n`).join('')); let r;
await check('which menu it is: its own controls, wherever they stand from side to side', pure);
assert.equal((await f.freeze()).code, 0); f.put('scripts/scripts.js', "document.querySelector('header button').addEventListener('click', () => {});\n"); shift(90, ['index', 'blog', 'old1', 'old2', 'old3']); r = await f.run('--only', 'index,blog,old1,old2');
await check('first check, every picture fails: the menu is used on the home page and on one of the two with the other header, and is on their lists', () => {
  assert.equal(r.code, 2, r.out); const l = acted(); assert.equal(l.length, 2, l.join()); assert.ok(l.includes('index')); const it = l.find(old); assert.ok(it, l.join()); const x = f.record(it); assert.equal(x.pixelPass, false); assert.equal(x.fails, 1); assert.match(x.reasons.join(), /action "All products"/); assert.equal(f.record('blog').actions, undefined); assert.equal(f.record(it === 'old1' ? 'old2' : 'old1').actions, undefined);
});
const n = acted().length; r = await f.run('--only', 'old3'); await check('a later page with a menu that was used before waits as every page', () => { assert.equal(r.code, 2, r.out); assert.equal(acted().length, n); assert.equal(f.record('old3').fails, 1); });
f.put('scripts/scripts.js', JS); shift(0, []); r = await f.run(); await check('repaired in one round: all pass with their actions', () => { assert.equal(r.code, 0, r.out); });
f.end();
