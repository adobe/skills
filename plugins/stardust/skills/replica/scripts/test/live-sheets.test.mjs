#!/usr/bin/env node
/**
 * live-sheets.mjs: a freeze keeps the live page's style sheets from the answers it got: its own, one of another host, one that a sheet imports, and what a script wrote into
 * an empty style element; each once per content, no address with its query, no request more than the browser made; page-file.mjs then finds them. The font files
 * the page loads the same way, with the family that its rules give them. Real Chrome, local servers.
 */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';
import { facesOf, fontKind, saveFonts, saveSheets, sheetAt, watchSheets } from '../live-sheets.mjs';
import { savedSheets } from '../page-file.mjs';

const asked = []; const FONT = Buffer.from('wOF2 not really a font'); const FACE = (name, weight, file) => `@font-face{font-family:"${name}";font-weight:${weight};src:url(${file}) format("woff2")}`;
const SHEETS = { '/a/theme.css': `@import url("more/extra.css");${FACE('Brand Sans', 700, '../f/brand-bold.woff2?key=SECRET')}${FACE('Unused', 400, '../f/unused.woff2')}.card:hover{color:#c00}`, '/a/more/extra.css': '.card:focus-visible{outline:3px solid #06c}', '/a/gone.css': '' };
const other = createServer((q, r) => { asked.push(q.url); const css = SHEETS[q.url.split('?')[0]]; if (q.url.startsWith('/f/')) { r.setHeader('content-type', 'font/woff2'); r.setHeader('access-control-allow-origin', '*'); r.end(q.url.startsWith('/f/error') ? '<html>busy' : FONT); return; } r.setHeader('content-type', 'text/css'); r.statusCode = css ? 200 : 404; r.end(css || 'none'); }); await new Promise((ok) => { other.listen(0, '127.0.0.1', ok); }); const HOST = `http://127.0.0.1:${other.address().port}`;
const head = () => `<link rel="stylesheet" href="${HOST}/a/theme.css?key=SECRET"><link rel="stylesheet" href="${HOST}/a/gone.css"><style>${FACE('Inline', 400, `${HOST}/f/inline.woff2`)}${FACE('Broken', 400, `${HOST}/f/error.woff2`)}h1{font-family:'Brand Sans';font-weight:700}main{font-family:Inline}p{font-family:Broken}</style><style id="s"></style><script>document.getElementById('s').sheet.insertRule('.card{letter-spacing:1px}')</script>`;
const PAGES = ['one', 'two']; const t = await siteFixture('live-sheets', { slugs: PAGES, css: 'body{margin:0}main{height:500px}', head: (p, side) => (side === 'live' ? head() : ''), body: (p) => `<main><h1>Page ${p}</h1><p>Text</p><a class="card" href="/${p}">Card</a></main>` });
if (!t) { other.close(); process.exit(0); }
const DIR = 'stardust/current/assets/css'; const kept = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`)).sheets;
await t.check('an address: without its query, whose sum stands instead; no address of a file or of data', () => { assert.match(sheetAt('/x/a.css?key=1', 'https://a.example/p'), /^a\.example\/x\/a\.css\?[0-9a-f]{8}$/); assert.equal(sheetAt('a.css', 'https://a.example/x/p'), 'a.example/x/a.css'); assert.equal(sheetAt('data:text/css,a{}'), null); });
await t.check('kept by the freeze: once per content for both pages, and nothing was asked for once more', async () => {
  t.put('stardust/current/pages/one.html', `<html><head>${head()}</head><body></body></html>`); const r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.match(r.out, /^freeze: 2 of 2 references ready.*; 4 style sheets of the live pages kept, \d+ KB; 2 font files of the live pages kept in stardust\/current\/assets\/fonts, 1 KB$/m); const files = readdirSync(join(t.cwd, DIR)).sort();
  assert.deepEqual(files.map((f) => f.replace(/\.[0-9a-f]{8}\.css$/, '')), ['extra', 'style', 'styles', 'theme']); assert.deepEqual(kept('one').map((s) => s.file).sort(), files); assert.deepEqual(kept('two'), kept('one')); assert.ok(!JSON.stringify(kept('one')).includes('SECRET'));
  assert.equal(asked.filter((u) => u.startsWith('/a/theme')).length, t.loads.live, 'as often as the pages were opened'); assert.match(t.get(`${DIR}/${files[1]}`), /letter-spacing: 1px/);
});
await t.check('the font files the pages loaded: once for both pages, each address with its face; not one that no text asked for, not an error page', () => {
  const files = readdirSync(join(t.cwd, 'stardust/current/assets/fonts')); assert.deepEqual(files.map((f) => f.replace(/[0-9a-f]{8}/, '#')).sort(), ['brand-bold.#.woff2', 'inline.#.woff2']); assert.deepEqual(readFileSync(join(t.cwd, 'stardust/current/assets/fonts', files[0])), FONT);
  const l = JSON.parse(t.get('stardust/replica/gates/all-360/two/baseline.json')).fontFiles; assert.deepEqual(l.map((x) => x.face).sort(), ['Brand Sans 700', 'Inline 400']); assert.deepEqual(l.map((x) => x.file).sort(), files.sort()); assert.ok(!JSON.stringify(l).includes('SECRET'));
  assert.equal(asked.filter((u) => u.startsWith('/f/brand')).length, t.loads.live, 'as often as the pages were opened');
});
await t.check('a font by its first bytes, a face by the rules of a sheet: comments, quotes, several addresses in one rule', () => {
  assert.deepEqual(['wOF2', 'wOFF', 'OTTO', '\0\x01\0\0', '<htm', ''].map((x) => fontKind(Buffer.from(x, 'latin1'))), ['woff2', 'woff', 'otf', 'ttf', '', '']);
  assert.deepEqual([...facesOf([{ at: 'a.example/c/x.css', css: "/* @font-face{font-family:No;src:url(no.woff2)} */@font-face { src: url( 'f/b.woff2' ) format('woff2'), url(/b.woff); font-style: italic; font-family: 'Brand' }" }])], [['a.example/c/f/b.woff2', ['Brand 400 italic']], ['a.example/b.woff', ['Brand 400 italic']]]);
  assert.deepEqual(saveFonts(join(t.cwd, 'odd'), [{ at: 'a.example/l?0a0b0c0d', bytes: FONT }]).map((x) => x.file.replace(/[0-9a-f]{8}/, '#')), ['l.#.woff2']);
});
await t.check('and found: in the order of the page, what is not there is named, the script\'s rules are no longer unknown', () => {
  const files = readdirSync(join(t.cwd, DIR)).map((f) => join(t.cwd, DIR, f)); const s = savedSheets(t.get('stardust/current/pages/one.html'), 'http://x.example/one', files, kept('one'));
  assert.deepEqual(s.sheets.filter((c) => !/^@font-face/.test(c)).map((c) => /outline|c00|letter/.exec(c)[0]), ['outline', 'c00', 'letter']); assert.deepEqual(s.missing, [`${HOST}/a/gone.css`]); assert.equal(s.scripted, 0); assert.equal(savedSheets(t.get('stardust/current/pages/one.html'), 'http://x.example/one', []).scripted, 1);
});
await t.check('one whose answer never ends holds nothing: the others are kept, it is not', async () => {
  let hear; const frame = {}; const page = { on: (_, f) => { hear = f; }, mainFrame: () => frame }; const answer = (name, text) => ({ request: () => ({ resourceType: () => 'stylesheet' }), frame: () => frame, ok: () => true, url: () => `https://a.example/${name}.css`, text: () => text });
  const w = watchSheets(page); hear(answer('endless', new Promise(() => {}))); hear(answer('b', Promise.resolve('b{}'))); hear(answer('gone', Promise.reject(new Error('gone')))); const from = Date.now(); assert.deepEqual(await w.all(200), [{ at: 'a.example/b.css', css: 'b{}' }]); assert.ok(Date.now() - from < 2000);
});
await t.check('the same content from two addresses is one file, another content of one address a second one', () => {
  const dir = join(t.cwd, 'twice'); const l = saveSheets(dir, [{ at: 'a.example/x/a.css', css: 'a{}' }, { at: 'b.example/a.css', css: 'a{}' }, { at: 'a.example/x/a.css', css: 'b{}' }, { at: 'a.example/x/a.css', css: 'a{}' }]);
  assert.equal(l.length, 3); assert.equal(readdirSync(dir).length, 2); writeFileSync(join(dir, l[0].file), 'kept'); saveSheets(dir, [{ at: 'a.example/x/a.css', css: 'a{}' }]); assert.equal(readdirSync(dir).length, 2);
});
other.closeAllConnections(); other.close(); t.end();
