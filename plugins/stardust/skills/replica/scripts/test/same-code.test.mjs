#!/usr/bin/env node
/** same-code.mjs: two versions of a code file that differ in their comments only are the same for a page; whatever else differs is not, and a doubt is a difference. Then lateFiles of check-once.mjs with it. No browser. */
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { sameButComments, withoutComments } from '../same-code.mjs';
import { lateFiles } from '../check-once.mjs';

const HERE = dirname(fileURLToPath(import.meta.url)); let failed = 0;
const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const js = (a, b) => sameButComments(a, b, 'blocks/x/x.js'); const css = (a, b) => sameButComments(a, b, 'styles/styles.css');

await check('a comment more, less or another one, and space around it: the same', () => {
  const code = "export default function decorate(block) {\n  const a = block.querySelector('a');\n  return a / 2;\n}\n";
  assert.ok(js(code, `/* eslint-disable max-len */\n${code}`)); assert.ok(js(code, code.replace('  return', '  // what is left\n  return'))); assert.ok(js(`// one\n${code}`, `/* two\n   lines */\n${code}// end`)); assert.ok(js(code, code.replaceAll('\n', '\r\n')));
  assert.ok(js('const a = `x ${b /* why */ + 1} y`;', 'const a = `x ${b + 1} y`;')); assert.ok(css('.a { color: red; }\n', '/* one */\n.a { color: red; /* two */ }\n'));
});
await check('anything else differs: a word, a text that looks like a comment, space in a text, a template, a pattern, an address', () => {
  assert.ok(!js('a = 1;', 'a = 2;')); assert.ok(!js("a = '// one';", "a = '// two';")); assert.ok(!js("a = 'a b';", "a = 'a  b';")); assert.ok(!js('a = `\n// one\n`;', 'a = `\n// two\n`;')); assert.ok(!js('a = `${b}/* one */`;', 'a = `${b}/* two */`;')); assert.ok(!js("a = b.replace(/'/g, '// one');", "a = b.replace(/'/g, '// two');"));
  assert.ok(!js('a = /[/*]x/; b = 1; /* */', 'a = /[/*]y/; b = 1; /* */')); assert.ok(!css('.a { background: url(//x.example/1.png); }', '.a { background: url(//x.example/2.png); }')); assert.ok(!css('.a { content: "/* 1 */"; }', '.a { content: "/* 2 */"; }')); assert.ok(!css('.a { color: red; }', '.a { color: blue; }'));
});
await check('a comment that parts or joins what stands beside it, a line that ends, a file that cannot be read: a difference', () => {
  assert.ok(!css('.a/* */.b { color: red; }', '.a .b { color: red; }')); assert.ok(css('.a /* */.b { color: red; }', '.a .b { color: red; }')); assert.ok(!js('return /* \n */ a', 'return a')); assert.ok(!js('a = "x', 'a = "x')); assert.equal(withoutComments('/* open'), null); assert.equal(withoutComments('a = `x'), null);
});
await check('the code here: every file is read to its end, a comment on top changes nothing, and without its comments it still differs from any other', () => {
  const files = readdirSync(join(HERE, '..')).filter((f) => f.endsWith('.mjs')); const texts = files.map((f) => withoutComments(readFileSync(join(HERE, '..', f), 'utf8'))); assert.deepEqual(files.filter((f, i) => texts[i] === null), []); assert.equal(new Set(texts).size, files.length);
  for (const [i, f] of files.entries()) { const t = readFileSync(join(HERE, '..', f), 'utf8').replace(/^#!.*\n/, ''); assert.ok(js(t, `// new\n${t}`), f); assert.ok(texts[i].length > 100, f); }
});
await check('lateFiles: it is named and does not wait for it; beside a file that differs it waits as before; an old cache is still cleared', async () => {
  let waited = 0; const wait = async () => { waited += 1; }; const ask = (is) => async (f) => is[f]; let r = await lateFiles(['a.js', 'b.js'], { ask: ask({ 'a.js': 'comments', 'b.js': 'same' }), wait });
  assert.deepEqual([...r], [['a.js', { newer: false, comments: true, why: 'differs from the one here in its comments only: pushed?' }]]); assert.equal(waited, 0);
  r = await lateFiles(['a.js', 'b.js'], { ask: ask({ 'a.js': 'comments', 'b.js': 'older' }), wait, waitMs: 10000 }); assert.equal(waited, 2); assert.deepEqual([...r.values()].map((x) => !!x.comments), [true, false]);
  r = await lateFiles(['a.js'], { ask: async (f, preview) => (preview ? 'same' : 'comments'), clear: async () => 'refused, 403', wait, waitMs: 0 }); assert.equal(r.get('a.js').newer, true); assert.equal(r.get('a.js').comments, true);
});
console.log(failed ? `\nsame-code: ${failed} check(s) failed` : '\nsame-code: all checks passed'); process.exitCode = failed ? 1 : 0;
