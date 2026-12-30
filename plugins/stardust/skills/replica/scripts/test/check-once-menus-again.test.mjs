#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a second look at the live page does not use the menus of a header that another page has as well. Where they are what
 * fails on ours, the page that holds them uses them again.
 *   node test/check-once-menus-again.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const G = 'stardust/replica/gates'; const more = new Set(); let menu = 'Tours';
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222} header{height:60px;background:#eee} header div{position:absolute;top:60px;left:0;width:300px;background:#fff} [hidden]{display:none}\n';
const JS = "for (const b of document.querySelectorAll('button')) b.onclick = () => { const x = b.parentNode.querySelector('[hidden],.on'); x.hidden = !x.hidden; x.className = 'on'; };\n";
const body = (p, side) => `<header><button aria-expanded="false">Menu</button><div hidden><ul><li><a href="/tours">${side === 'build' ? menu : 'Tours'}</a></li></ul></div></header><main><h1>Page ${p}</h1><section><button>Opening hours ${p}</button><p hidden>From nine to five.</p></section>${more.has(p) || (side === 'build' && more.has(`our ${p}`)) ? '<div style="height:300px;background:#c00">New this week</div>' : ''}<div style="height:700px;background:#cde"></div></main><script src="/scripts/scripts.js"></script>`;
const t = await siteFixture('check-once-menus-again', { slugs: ['index', 'shop', 'blog'], width: 1440, code: { 'scripts/scripts.js': JS }, css: CSS, body }); if (!t) process.exit(0);
const header = (slug, dir = 'actions') => JSON.parse(t.get(`${G}/all-1440/${slug}/${dir}/record.json`)).header; const looks = (slug) => JSON.parse(t.get(`${G}/all-1440/${slug}/rechecks.json`)).map((x) => x.action);
const again = async (...slugs) => { for (const s of slugs) t.put(`content/${s}.html`, `<main><div>${s}, edited ${Math.random()}</div></main>`); return t.run(); };

const freeze = await t.freeze(); assert.equal(freeze.code, 0, freeze.out); const first = await t.run();
await t.check('all pages pass, the menus are the first page\'s', () => { assert.equal(first.code, 0, first.out); assert.deepEqual(['index', 'shop', 'blog'].map((s) => header(s).same || null), [null, 'index', 'index']); });

let out = ''; menu = 'Trips'; out = (await again('index')).out + (await again('index')).out;
await t.check('the menus themselves fail: the page that holds them uses them in its second look', () => { assert.equal(t.record('index').pass, false, out); assert.equal(header('index', 'actions-2').same || null, null, out); });
menu = 'Tours';

more.add('shop'); more.add('our shop'); out = (await again('shop')).out; if (!t.record('shop').pass) out += (await again('shop')).out;
await t.check('a live page has changed: its new record shares the menus as the old one did', () => { assert.deepEqual(looks('shop'), ['replace'], out); assert.equal(header('shop').same, 'index', out); assert.equal(t.record('shop').pass, true, out); });

t.put('scripts/scripts.js', JS.replace('=> { ', "=> { if (/blog/.test(b.textContent)) return; ")); out = (await t.run()).out + (await again('blog')).out;
await t.check('a control of the page itself fails: its second look shares the menus', () => { assert.equal(t.record('blog').pass, false, out); assert.equal(header('blog', 'actions-2').same, 'index', out); });

await t.end();
