#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * check-once.mjs lookInPage: what draws nothing by itself does not change the look of a page (an element's margins, its least and largest size, where words may break, the order in which the families of
 * @font-face came, a font without a file that no text uses), and each of them does where it draws something. Real Chrome.   Run: node <this file>
 */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { lookInPage } from '../check-once.mjs';
import * as front from '../../../stardust/scripts/browser.mjs';

try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  check-once look (playwright not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
// a font of one sign, a box, made for this test
const BOX = 'd09GRgABAAAAAAJYAAoAAAAAA0AAAQAAAAAAAAAAAAAAAAAAAAAAAAAAAABPUy8yAAABZAAAACkAAABgRP9GAmNtYXAAAAGYAAAALgAAAPIAXwG+Z2x5ZgAAAdAAAAAlAAAANEkFSQNoZWFkAAAA9AAAADYAAAA2MOfncmhoZWEAAAEsAAAAHQAAACQGQgKMaG10eAAAAZAAAAAGAAAABgNSADJsb2NhAAAByAAAAAYAAAAGABoADW1heHAAAAFMAAAAFgAAACAABAAGbmFtZQAAAfgAAABKAAAAVPAPE4pwb3N0AAACRAAAABQAAAAqcH4DYgABAAAAAQAAUoN1AV8PPPUAAwPoAAAAAOdY0esAAAAA51jR6wAyAAAC7gK8AAAAAwACAAAAAAAAeJxjYGRgYFb4bwEiGYwYjJjeMQBFUAAjAEarAtUAAAB4nGNgZGBgYGJgYQDRIBYaAAABEgALAAB4nGNgZlZgnMDAysDCQBgwInPsgQBIKTDUMSuA+EDyBJp6oDgAkPEDigAAAAMgADIAMgAAeJxjYGBgYmBgYAZiESDJCKZZGO4BaRYgBPHr/v8HkgpgkhEoBiKHMAQAwpgGGwAAAAAADQAaAAB4nGNgZDBiYGB6x7SHgZmBwVhQUdCIaQ/Tnr8uDAw4ZQDzDAqTAAAAeJwtiMEJwCAUxfJVFD2UTtMBHMENPIgXQRAEx6+W5vDIC2B4EA6C/vagcPtpxPhdLOF3xcUd+0qlzpYHkc4iUahMGpnxAq5sCJYAAHicY2BiwA+A8oxMzEn5FQADJgFU';
const face = (name, src, more = '') => `@font-face{font-family:"${name}";src:${src};${more}}`; const FILE = `url(data:font/woff;base64,${BOX})`; const GONE = 'url(data:font/woff;base64,AAAA)'; const LOCAL = 'local("Arial"), local("Liberation Sans")';
const browser = await front.openBrowser({ mode: 'chrome' }); const p = await browser.newPage({ viewport: { width: 600, height: 400 } });
const look = async (css, body, before = async () => {}) => { await p.setContent(`<!doctype html><style>body{margin:0}${css}</style>${body}`); await before(); await p.evaluate(async () => { await document.fonts.ready; }); return p.evaluate(lookInPage); };
const state = (name) => p.evaluate((n) => [...document.fonts].find((x) => x.family.includes(n)).status, name); const load = (name) => () => p.evaluate((n) => document.fonts.load(`16px "${n}"`), name);
const TWO = '<div style="display:flex"><p>One</p><p class="b">Two</p></div>'; const T = (list) => `<p style="font:20px ${list}">Words</p>`;
try {
  await check('margins: another way to the same place is the same look; a box that moved is not, nor a margin that only ::before has', async () => {
    const at = (right, x) => look(`.b{width:100px;margin-right:${right}px;margin-left:${x}px}p{width:100px}`, TWO); const same = await at(0, 9); assert.equal(await at(50, 9), same, 'nothing stands to its right'); assert.notEqual(await at(0, 10), same);
    const sign = (m) => look(`.b::before{content:"x";float:left;margin-top:${m}px}p{width:100px;height:60px}`, TWO); assert.notEqual(await sign(4), await sign(5));
  });
  await check('where words may break and how large a box may be: the same look where every line and box stays, another one where one moves', async () => {
    const LONG = 'Donaudampfschifffahrtsgesellschaft'; const text = (css, words, tag = 'p') => look(`${tag}{width:120px;font:16px sans-serif}${css}`, `<${tag}>${words}</${tag}>`);
    for (const rule of ['overflow-wrap:break-word', 'overflow-wrap:anywhere', 'word-break:break-all', 'line-break:anywhere']) { const short = await text('', 'One two'); assert.equal(await text(`body{${rule}}`, 'One two'), short, rule); assert.notEqual(await text(`body{${rule}}`, LONG), await text('', LONG), rule); }
    for (const rule of ['max-width:200px', 'min-width:10px', 'max-height:900px', 'min-height:5px', 'max-inline-size:200px']) assert.equal(await text(`p{${rule}}`, 'One two'), await text('', 'One two'), rule);
    for (const rule of ['max-width:90px', 'min-width:130px', 'max-height:10px', 'min-height:50px', 'min-block-size:50px']) assert.notEqual(await text(`p{${rule}}`, 'One two'), await text('', 'One two'), rule);
    assert.notEqual(await text('textarea{overflow-wrap:normal}', LONG, 'textarea'), await text('textarea{overflow-wrap:anywhere}', LONG, 'textarea'), 'the lines of a field are not read');
    const put = (words, rule) => look(`p{width:120px;height:90px}p::before{content:"${words}";display:block;height:60px;${rule}}`, '<p>x</p>'); assert.notEqual(await put(LONG, 'overflow-wrap:anywhere'), await put(LONG, ''), 'nor those of words a style puts in'); assert.equal(await put('', 'overflow-wrap:anywhere'), await put('', ''));
  });
  await check('a change of colour that is still on its way is drawn as it ends: the look is the one of the page at rest', async () => {
    const css = 'p{color:#111;transition:color 5s}p.on{color:#c00}'; const rest = await look(css, '<p>Words</p>'); const back = () => p.evaluate(async () => { const e = document.querySelector('p'); const f = () => new Promise((r) => { requestAnimationFrame(() => requestAnimationFrame(r)); }); await f(); e.className = 'on'; await f(); e.getAnimations().forEach((a) => a.finish()); e.className = ''; await f(); e.removeAttribute('class'); });
    assert.equal(await look(css, '<p>Words</p>', back), rest); assert.equal(await p.evaluate(() => getComputedStyle(document.querySelector('p')).color), 'rgb(17, 17, 17)');
  });
  await check('@font-face: the families in another order are the same look; two rules of one family in another order are not', async () => {
    const [a, b] = [face('A', FILE), face('B', LOCAL)]; assert.equal(await look(a + b, T('A')), await look(b + a, T('A')));
    const [c, d] = [face('A', FILE), face('A', LOCAL)]; const one = await look(c + d, T('A')); const w = () => p.evaluate(() => { const r = document.createRange(); r.selectNodeContents(document.querySelector('p')); return r.getBoundingClientRect().width; }); const first = await w();
    const two = await look(d + c, T('A')); assert.notEqual(await w(), first, 'the last one draws'); assert.notEqual(one, two);
    const wide = (x, y) => face('A', FILE, 'font-weight:100 900') + face('B', LOCAL) + face('A', LOCAL, `font-weight:${x};unicode-range:${y}`); const [m, n] = [wide(400, 'U+0-7F'), wide(400, 'U+0-FF')]; assert.notEqual(await look(m, T('A')), await look(n, T('A')), 'what a rule covers counts');
  });
  await check('a font without a file: loaded or not is one look where the font before it draws the text; where it draws itself it counts', async () => {
    const css = face('A', FILE) + face('F', LOCAL); const no = await look(css, T('A, F')); assert.equal(await state('F'), 'unloaded'); const yes = await look(css, T('A, F'), load('F')); assert.equal(await state('F'), 'loaded'); assert.equal(no, yes);
    const other = await look(css, T('A, F') + T('F').replace('Words', '')); const there = await look(css, T('A, F') + T('F').replace('Words', ''), load('F')); assert.notEqual(other, there, 'one text names it first');
    const gone = face('A', GONE) + face('F', LOCAL); await look(gone, T('A, F')); assert.equal(await state('A'), 'error'); assert.notEqual(await look(gone, T('A, F')), no, 'the font failed, so the other one draws');
    const G = face('A', GONE) + css.replace('"A"', '"Z"'); assert.notEqual(await look(G, '<p style="font:20px A, F"></p>'), await look(G, '<p style="font:20px A, F"></p>', load('F')), 'the one before it failed: its state counts');
  });
  await check('a rule for a marker, a first letter, a placeholder: it counts on a page that has something it is for, and changes no other page of the same sheet', async () => {
    const LIST = '<div class="legal"><ul><li>One</li></ul><p>Words</p><input placeholder="Name"></div>'; const none = await look('', TWO); const bare = await look('', LIST);
    for (const rule of ['.legal li::marker{color:#c00}', '.legal > p::first-letter{color:#c00}', '.legal ::placeholder{color:#c00}', '.other, .legal li::marker{color:#c00}', '@media (width > 100px){.legal li::marker{color:#c00}}', '.legal{& li::marker{color:#c00}}']) { assert.notEqual(await look(rule, LIST), bare, rule); if (!rule.includes('&')) assert.equal(await look(rule, TWO), none, rule); }
    for (const rule of ['.legal input:not(:placeholder-shown)::placeholder{color:#c00}', '.legal :is(li, p)::marker{color:#c00}', '.legal input:is(:not(:placeholder-shown), .x)::-webkit-search-cancel-button{color:#c00}']) assert.notEqual(await look(rule, LIST), bare, rule);
    assert.notEqual(await look('::selection{color:#c00}', TWO), none, 'for everything'); assert.notEqual(await look('::-webkit-scrollbar{width:4px}', TWO), none);
  });
} finally { await browser.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
