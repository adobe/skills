#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** font-fallback.mjs: which faces get a substitute, what it is called, where it is written, and that it is as wide and as high as the real font: measured with a font made here.   Run: node <this file> */
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { face, facesOf, put, sources, stacksOf, wordsOf } from '../font-fallback.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const TOOL = fileURLToPath(new URL('../font-fallback.mjs', import.meta.url));

/** A font whose letters are all boxes of one width: 1000 units, 900 above the line, 300 below, a gap of 100. `letters` false: it has only signs of the private area, as an icon font. */
function font(width, letters = true) {
  const u16 = (...v) => Buffer.concat(v.map((n) => { const b = Buffer.alloc(2); b.writeUInt16BE(n & 0xffff); return b; })); const u32 = (...v) => Buffer.concat(v.map((n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n >>> 0); return b; })); const all = Buffer.concat;
  const box = all([u16(1, 50, 0, 500, 700, 3, 0), Buffer.from([1, 1, 1, 1]), u16(50, 450, 0, -450), u16(0, 0, 700, 0), u16(0)]); const glyf = box.length % 2 ? all([box, Buffer.from([0])]) : box;
  const [first, last] = letters ? [0x20, 0x7e] : [0xe000, 0xe010]; const n = last - first + 1; const map = all([u16(4, 32 + n * 2, 0, 4, 4, 1, 0, last, 0xffff, 0, first, 0xffff, 0, 1, 4, 0), ...Array.from({ length: n }, () => u16(1))]);
  const names = ['Test', 'Regular', 'Test', 'Test Regular', '1', 'Test-Regular'].map((t, i) => [i + 1, Buffer.from(t, 'utf16le').swap16()]); let at = 0; const table = {
    'OS/2': all([u16(4, width, 400, 5, 0, 650, 600, 0, 75, 650, 600, 0, 350, 50, 300, 0), Buffer.alloc(10), u32(1, 0, 0, 0), Buffer.from('TEST'), u16(0x40, first, last, 900, -300, 100, 900, 300), u32(1, 0), u16(500, 700, 0, 32, 1)]), cmap: all([u16(0, 1, 3, 1), u32(12), map]), glyf,
    head: all([u32(0x10000, 0x10000, 0, 0x5f0f3cf5), u16(3, 1000), Buffer.alloc(16), u16(50, 0, 500, 700, 0, 8, 2, 1, 0)]), hhea: all([u32(0x10000), u16(900, -300, 100, width, 50, 50, 500, 1, 0, 0, 0, 0, 0, 0, 0, 2)]), hmtx: u16(width, 50, width, 50), loca: u32(0, 0, glyf.length), maxp: all([u32(0x10000), u16(2, 4, 1, 0, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0)]),
    name: all([u16(0, names.length, 6 + 12 * names.length), ...names.map(([id, b]) => { const r = u16(3, 1, 0x409, id, b.length, at); at += b.length; return r; }), ...names.map(([, b]) => b)]), post: u32(0x30000, 0, 0, 0, 0, 0, 0, 0) };
  const sum = (b) => { let s = 0; for (let i = 0; i < b.length; i += 4) s = (s + (b.subarray(i, i + 4).length === 4 ? b.readUInt32BE(i) : all([b.subarray(i), Buffer.alloc(4)]).readUInt32BE(0))) >>> 0; return s; }; const keys = Object.keys(table).sort(); let off = 12 + 16 * keys.length; const dir = []; const body = [];
  for (const k of keys) { const b = table[k]; dir.push(Buffer.from(k.padEnd(4)), u32(sum(b), off, b.length)); const pad = Buffer.alloc((4 - (b.length % 4)) % 4); body.push(b, pad); off += b.length + pad.length; } return all([u32(0x10000), u16(keys.length, 128, 3, keys.length * 16 - 128), ...dir, ...body]);
}
const FACES = `/* @font-face { font-family: Old; src: url(old.woff2) } */
@font-face { font-family: 'Brand Sans'; font-weight: 400; src: url('../fonts/brand.ttf') format('truetype'); }
@font-face { font-family: "Brand Sans"; font-weight: bold; src: url("../fonts/brand-bold.ttf"); }
@font-face { font-family: Icons; src: url(../fonts/icons.ttf); }
`;
const STYLES = `:root {
  --body-font-family: 'Brand Sans', brand-fallback, sans-serif;
}

@font-face {
  font-family: brand-fallback;
  size-adjust: 105%;
  src: local('Arial'), local('Liberation Sans');
}

body { font-family: var(--body-font-family); }
.quote { font-family: 'Brand Sans', sans-serif; }
`;

await check('faces: one per weight and style; a variable font gets a plain and a bold half; of the parts of a font the one with the Latin letters; no comment, no local font', () => {
  const f = (css) => facesOf(css).map((x) => [x.family, x.style, x.from, x.to, x.weight]); assert.deepEqual(f(FACES), [['Brand Sans', 'normal', 400, 400, 400], ['Brand Sans', 'normal', 700, 700, 700], ['Icons', 'normal', 400, 400, 400]]);
  assert.deepEqual(f('@font-face{font-family:V;font-weight:100 900;src:url(v.woff2)}'), [['V', 'normal', 100, 599, 400], ['V', 'normal', 600, 900, 700]]); assert.deepEqual(f('@font-face{font-family:V;font-weight:500;font-style:italic;src:url(v.woff2)}@font-face{font-family:F;src:local("Arial")}'), [['V', 'italic', 500, 500, 500]]);
  assert.deepEqual(facesOf('@font-face{font-family:P;src:url(greek.woff2);unicode-range:U+0370-03FF}@font-face{font-family:P;src:url(latin.woff2);unicode-range:U+0000-00FF, U+2000-206F}').map((x) => x.url), ['latin.woff2']);
});
await check('the name is the one the stacks ask for, else the font\'s own with "-fallback"; serif where every stack ends so; the stacks without it are named', () => {
  assert.deepEqual(stacksOf(STYLES, 'Brand Sans'), { name: 'brand-fallback', serif: false, lack: ['font-family: Brand Sans, sans-serif'] }); assert.equal(stacksOf('h1{font-family:Gazpacho,serif}', 'Gazpacho').serif, true); assert.equal(stacksOf('', 'TT Norms Pro').name, 'tt-norms-pro-fallback');
  assert.equal(stacksOf(':root{--h:"Brand Serif","Brand Serif Fallback",serif;--heading-font-family:"Brand Serif","Brand Serif Fallback",serif}', 'Brand Serif').name, 'Brand Serif Fallback');
});
await check('sources: the cut asked for first, then the plain one, each with the font of the same widths on Linux', () => {
  assert.equal(sources('sans', false, false), "local('Arial'), local('ArialMT'), local('Liberation Sans'), local('LiberationSans')"); assert.match(sources('sans', true, true), /^local\('Arial Bold Italic'\), local\('Arial-BoldItalicMT'\), local\('Liberation Sans Bold Italic'\), local\('LiberationSans-BoldItalic'\), local\('Arial'\)/); assert.match(sources('serif', true, false), /^local\('Times New Roman Bold'\), local\('TimesNewRomanPS-BoldMT'\), local\('Liberation Serif Bold'\)/);
});
await check('written where the old substitutes of that name stood, a font with a file stays; without any behind :root', () => {
  const into = (css, text) => put(css, text, ['brand-fallback']).css; const own = '@font-face { font-family: Kept; src: url(k.woff2); }\n'; const a = into(STYLES + own, 'NEW');
  assert.equal((a.match(/105%/g) || []).length, 0); assert.ok(a.includes('Kept')); assert.ok(a.indexOf('NEW') > a.indexOf('}') && a.indexOf('NEW') < a.indexOf('body {')); assert.match(into(':root { --a: 1; }\nbody { color: red; }\n', 'NEW'), /^:root \{ --a: 1; \}\n\nNEW\n\nbody/); assert.equal(into('body{}', 'NEW'), 'NEW\n\nbody{}');
  const f = '@font-face {\n  font-family: brand-fallback;\n  src: local(\'Arial\');\n}\n'; const once = into(STYLES, f); assert.equal(into(once, f), once); assert.equal((once.match(/@font-face/g) || []).length, 1);
});
await check('a substitute of another name stays and is named', () => {
  const other = "@font-face { font-family: 'Other Fallback'; size-adjust: 93%; src: local('Georgia'); }\n"; const r = put(STYLES + other, 'NEW', ['Brand-Fallback']); assert.ok(r.css.includes(other)); assert.ok(!r.css.includes('105%')); assert.deepEqual(r.kept, ['Other Fallback']); assert.deepEqual(put(STYLES, 'NEW', ['brand-fallback']).kept, []);
});
await check('without a :root behind @charset and @import, which count only at the start', () => {
  const top = '@charset "utf-8";\n/* parts; */\n@import url("a.css;b") layer(x);\n@import \'c.css\' screen;'; assert.equal(put(`${top}\n/* the page */\nbody{}`, 'NEW', []).css, `${top}\n\nNEW\n\n/* the page */\nbody{}`); assert.equal(put('/* the page */\nbody{}', 'NEW', []).css, 'NEW\n\n/* the page */\nbody{}');
});
await check('the words of a live record, by font and weight', () => {
  const w = wordsOf([{ nodes: { 1: { ff: 'Brand Sans', fw: '700' }, 2: { ff: 'Brand Sans', fw: '400' } }, dom: [['h1', {}, 1, 'Big ', ['span', {}, 2, 'small']]] }]); assert.deepEqual([...w].map(([k, t]) => [k, t.trim()]), [['brand sans|700', 'Big'], ['brand sans|400', 'small']]);
});
await check('the words are taken in the case the page shows them in', () => {
  const of = (tt) => [...wordsOf([{ nodes: { 1: { ff: 'Brand', fw: '400', tt } }, dom: [['p', {}, 1, 'Opening hours (éclair) and more']] }]).values()][0].trim();
  assert.deepEqual(['uppercase', 'lowercase', 'capitalize', 'none', undefined].map(of), ['OPENING HOURS (ÉCLAIR) AND MORE', 'opening hours (éclair) and more', 'Opening Hours (Éclair) And More', 'Opening hours (éclair) and more', 'Opening hours (éclair) and more']);
});
await check('a face is written with all four numbers', () => { assert.match(face({ name: 'A b', style: 'normal', from: 600, to: 900, weight: 700, size: 97.26, ascent: 100, descent: 31.04, gap: 0 }), /font-family: 'A b';[\s\S]*font-weight: 600 900;\n {2}size-adjust: 97\.3%;\n {2}ascent-override: 100%;\n {2}descent-override: 31%;\n {2}line-gap-override: 0%;/); });

let playwright = true; try { createRequire(import.meta.url).resolve('playwright'); } catch { playwright = false; }
if (!playwright) console.log('– skipped: playwright is not installed');
else {
  const { newPage, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); const root = mkdtempSync(join(tmpdir(), 'fonts-')); for (const d of ['styles', 'fonts', 'content']) mkdirSync(join(root, d)); writeFileSync(join(root, 'fonts/brand.ttf'), font(600)); writeFileSync(join(root, 'fonts/brand-bold.ttf'), font(500)); writeFileSync(join(root, 'fonts/icons.ttf'), font(1000, false)); writeFileSync(join(root, 'styles/fonts.css'), FACES); writeFileSync(join(root, 'styles/styles.css'), STYLES);
  const run = (...a) => spawnSync('node', [TOOL, ...a], { cwd: root, encoding: 'utf8' });
  try {
    await check('a run of the tool: both cuts written, the icon font told and left, the stack that lacks it named; a second run changes nothing', () => {
      const r = run('--write', 'styles/styles.css'); assert.equal(r.status, 0, r.stderr); const css = readFileSync(join(root, 'styles/styles.css'), 'utf8'); assert.equal((css.match(/font-family: brand-fallback;/g) || []).length, 2); assert.ok(!css.includes('105%')); assert.match(r.stdout, /Icons 400 normal: has no letters/); assert.match(r.stdout, /put "brand-fallback" behind "Brand Sans" in: font-family: Brand Sans, sans-serif/); assert.match(r.stdout, /2 substitutes written/);
      run('--write', 'styles/styles.css'); assert.equal(readFileSync(join(root, 'styles/styles.css'), 'utf8'), css);
    });
    await check('two fonts, one without its file, a hand-written substitute for each: the one measured is replaced, the other stays and is named', () => {
      const [fonts, styles] = ['styles/fonts.css', 'styles/styles.css'].map((f) => join(root, f)); const before = [fonts, styles].map((f) => readFileSync(f, 'utf8')); const lost = "@font-face {\n  font-family: lost-fallback;\n  size-adjust: 91%;\n  src: local('Georgia');\n}\n";
      writeFileSync(fonts, `${FACES}@font-face { font-family: Lost; src: url(../fonts/lost.woff2); }\n`); writeFileSync(styles, `${STYLES}${lost}h1 { font-family: Lost, lost-fallback, serif; }\n`); const r = run('--write', 'styles/styles.css'); const css = readFileSync(styles, 'utf8'); [fonts, styles].forEach((f, i) => writeFileSync(f, before[i]));
      assert.equal(r.status, 0, r.stderr); assert.ok(css.includes(lost)); assert.ok(!css.includes('105%')); assert.equal((css.match(/font-family: brand-fallback;/g) || []).length, 2); assert.match(r.stdout, /Lost 400: no file in the project/); assert.match(r.stdout, /left as they are, not measured: lost-fallback/);
    });
    await check('a line in the substitute is as wide and as high as in the font', async () => {
      const css = readFileSync(join(root, 'styles/styles.css'), 'utf8'); const real = FACES.replace(/url\(['"]?\.\.\/fonts\/([\w-]+\.ttf)['"]?\)/g, (_, f) => `url(data:font/ttf;base64,${readFileSync(join(root, 'fonts', f)).toString('base64')})`); const b = await openBrowser({ mode: 'chrome' });
      try {
        const page = await newPage(b); await page.setContent(`<style>${css}${real} p{position:absolute;margin:0;white-space:nowrap;font-size:40px;line-height:normal}.b{font-weight:700}.s{font-family:brand-fallback}.r{font-family:'Brand Sans'}</style>${['r', 's', 'r b', 's b'].map((c) => `<p class="${c}">The quick brown fox jumps over the lazy dog. She had a good look at the page and then read on for another hour about the places they went to in the summer.</p>`).join('')}`);
        const got = await page.evaluate(async () => { await document.fonts.ready; return [[...document.querySelectorAll('p')].map((e) => { const r = e.getBoundingClientRect(); return [r.width, r.height]; }), [...document.fonts].filter((f) => f.status === 'error').map((f) => f.family)]; }); assert.deepEqual(got[1], []);
        for (const i of [0, 2]) { const [a, z] = [got[0][i], got[0][i + 1]]; assert.ok(Math.abs(a[0] - z[0]) < a[0] * 0.002, `wide ${a[0]} and ${z[0]}`); assert.ok(Math.abs(a[1] - z[1]) <= 1.5, `high ${a[1]} and ${z[1]}`); } assert.ok(got[0][0][0] > got[0][2][0] * 1.15, 'the two cuts are not alike');
      } finally { await b.close(); }
    });
    await check('printed without --write; nothing to do is said with exit 1', () => {
      const r = run(); assert.equal(r.status, 0); assert.match(r.stdout, /^@font-face/); assert.match(r.stderr, /Brand Sans 700 is/); writeFileSync(join(root, 'styles/fonts.css'), ''); const n = run(); assert.equal(n.status, 1); assert.match(n.stderr, /no @font-face with a file/); assert.equal(run('--write', 'no.css').status, 1);
    });
    await check('--help names the usage', () => assert.match(execFileSync('node', [TOOL, '--help'], { encoding: 'utf8' }), /Usage: node font-fallback\.mjs/));
  } finally { rmSync(root, { recursive: true, force: true }); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
