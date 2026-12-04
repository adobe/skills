#!/usr/bin/env node
// skills/rollout/scripts/test/delivery-lint.test.mjs — internal link hygiene judged by the target: a trailing slash on a leaf is P1 (404), on a folder index it is right, a folder index without it is P1 (404), an unknown target is a P2 advisory, .html stays P1 — except the widget mount /widgets/<path>/<name>.html?<params>, which must exist under widgets/ (P1 unknown-widget) and carry a block-safe stem (P1 widget-name).
// Run: node plugins/stardust/skills/rollout/scripts/test/delivery-lint.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const root = mkdtempSync(join(tmpdir(), 'delivery-lint-'));
const content = join(root, 'content'); mkdirSync(join(content, 'en', 'news'), { recursive: true });
writeFileSync(join(content, 'en', 'news', 'index.html'), '<main></main>');
writeFileSync(join(content, 'en', 'news', 'story.html'), '<main></main>');
mkdirSync(join(root, 'widgets', 'search'), { recursive: true }); writeFileSync(join(root, 'widgets', 'search', 'site-search.html'), '<div></div>');
const links = ['/en/news/', '/en/news', '/en/news/story/', '/en/news/story', '/en/other/', '/en/news/story.html', '/widgets/search/site-search.html?q=docs', '/widgets/search/finder.html', '/widgets/search/widget.html', '/widgets/search/results-wrapper.html'];
const page = join(content, 'page.html');
writeFileSync(page, `<main><div><p>${links.map((h) => `<a href="${h}">x</a>`).join(' ')}</p></div><div class="metadata"></div></main>`);
const lint = (...extra) => { const r = spawnSync(process.execPath, [join(HERE, '..', 'delivery-lint.mjs'), '--file', page, '--json', ...extra], { cwd: root, encoding: 'utf8' }); return JSON.parse(r.stdout).findings.filter((f) => /slash|html-extension|widget/.test(f.rule)); };
const by = (fs) => Object.fromEntries(fs.map((f) => [f.msg.match(/: (\/\S*)/)[1], `${f.sev} ${f.rule}`]));

check('with the content tree: each link judged by its target', () => {
  assert.deepEqual(by(lint()), {
    '/en/news': 'P1 folder-index-slash',
    '/en/news/story/': 'P1 trailing-slash',
    '/en/other/': 'P2 trailing-slash',
    '/en/news/story.html': 'P1 html-extension',
    '/widgets/search/finder.html': 'P1 unknown-widget',
    '/widgets/search/widget.html': 'P1 widget-name',
    '/widgets/search/results-wrapper.html': 'P1 widget-name',
  }, 'the one sanctioned .html link is the widget mount; it is judged by its code file and stem, never by html-extension');
});
check('without a content tree: a trailing slash is only an advisory (it may be a folder index)', () => {
  const fs = by(lint('--content', join(root, 'missing')));
  assert.equal(fs['/en/news/'], 'P2 trailing-slash'); assert.equal(fs['/en/news/story/'], 'P2 trailing-slash'); assert.equal(fs['/en/news'], undefined);
  assert.equal(fs['/widgets/search/finder.html'], 'P1 unknown-widget', 'the code tree is the content tree\'s parent, missing content dir or not'); assert.equal(fs['/widgets/search/widget.html'], 'P1 widget-name');
});
check('no widgets/ in the code tree: the existence check is skipped, the stem rule still applies', () => {
  const other = mkdtempSync(join(tmpdir(), 'delivery-lint-nocode-')); mkdirSync(join(other, 'content'));
  const r = spawnSync(process.execPath, [join(HERE, '..', 'delivery-lint.mjs'), '--file', page, '--json', '--content', join(other, 'content')], { cwd: other, encoding: 'utf8' });
  const fs = by(JSON.parse(r.stdout).findings.filter((f) => /widget/.test(f.rule)));
  assert.deepEqual(fs, { '/widgets/search/widget.html': 'P1 widget-name', '/widgets/search/results-wrapper.html': 'P1 widget-name' });
  rmSync(other, { recursive: true });
});
const blockRoot = mkdtempSync(join(tmpdir(), 'delivery-lint-blocks-'));
mkdirSync(join(blockRoot, 'content'));
for (const b of ['hero', 'table']) { mkdirSync(join(blockRoot, 'blocks', b), { recursive: true }); writeFileSync(join(blockRoot, 'blocks', b, `${b}.js`), ''); }
mkdirSync(join(blockRoot, 'blocks', 'quote')); writeFileSync(join(blockRoot, 'blocks', 'quote', 'quote.css'), '');
const blockPage = join(blockRoot, 'content', 'page.html');
writeFileSync(blockPage, '<body><header></header><main><div><div class="hero"><div><div class="hero-copy"><h1>T</h1></div></div></div>'
  + '<div class="quote"><div><div><div class="attribution">A. Author</div></div></div></div>'
  + '<table><tbody><tr><th><p>GOLD stage</p></th><th><p>FEV₁</p></th></tr><tr><td><p>GOLD 1</p></td><td><p>≥ 80 %</p></td></tr></tbody></table>'
  + '<table><tr><td colspan="2">Cards (horizontal)</td></tr><tr><td>a</td><td>b</td></tr></table>'
  + '<div class="teaser dark"><div><div>x</div></div></div><div class="table"><div><div>a</div><div>b</div></div></div>'
  + '<div class="section-metadata"><div><div>style</div><div>dark</div></div></div></div><div class="metadata"></div></main><footer></footer></body>');
const blockLint = (cwd, ...extra) => JSON.parse(spawnSync(process.execPath, [join(HERE, '..', 'delivery-lint.mjs'), '--file', blockPage, '--json', ...extra], { cwd, encoding: 'utf8' }).stdout).findings;
const rule = (fs, r) => fs.filter((f) => f.rule === r).map((f) => `${f.sev} ${f.msg}`);
check('raw-table: a <table> whose first row has several cells is P0 — DA reads its first cell as a block name', () => {
  const fs = rule(blockLint(blockRoot), 'raw-table');
  assert.equal(fs.length, 1, fs.join('\n'));
  assert.match(fs[0], /^P0 /); assert.match(fs[0], /gold-stage/); assert.match(fs[0], /table block/);
});
check('block-code: an authored block with no blocks/<name>/<name>.js is P0; metadata blocks are exempt', () => {
  const fs = rule(blockLint(blockRoot), 'block-code');
  assert.deepEqual(fs.map((f) => f.match(/blocks\/([\w-]+)\//)[1]).sort(), ['cards', 'gold-stage', 'teaser'], fs.join('\n'));
  assert.ok(fs.every((f) => f.startsWith('P0 ')), fs.join('\n'));
});
check('block-code: a CSS-only block has code, and a class inside a block is not a block', () => {
  const fs = rule(blockLint(blockRoot), 'block-code').join('\n');
  for (const name of ['quote', 'hero-copy', 'attribution']) assert.doesNotMatch(fs, new RegExp(`"${name}"`), fs);
});
check('block-code: skipped when the code tree has no blocks/', () => {
  const other = mkdtempSync(join(tmpdir(), 'delivery-lint-noblocks-')); mkdirSync(join(other, 'content'));
  assert.deepEqual(rule(blockLint(other, '--content', join(other, 'content')), 'block-code'), []);
  rmSync(other, { recursive: true });
});
check('h1: a page is held to --h1 (the source\'s count), one by default', () => {
  const h1 = (...extra) => rule(blockLint(blockRoot, ...extra), 'h1');
  assert.deepEqual(h1(), []);
  assert.deepEqual(h1('--h1', '1'), []);
  assert.match(h1('--h1', '2')[0], /^P1 expected 2 <h1>, found 1/);
  assert.match(h1('--h1', '0')[0], /^P1 expected 0 <h1>, found 1/);
});
rmSync(blockRoot, { recursive: true });
check('--help prints usage before any I/O', () => { const r = spawnSync(process.execPath, [join(HERE, '..', 'delivery-lint.mjs'), '--help'], { encoding: 'utf8' }); assert.equal(r.status, 0); assert.match(r.stdout, /delivery-lint/); });
rmSync(root, { recursive: true });
process.exit(failed ? 1 : 0);
