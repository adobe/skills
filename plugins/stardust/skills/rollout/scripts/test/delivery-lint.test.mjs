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
check('a folder in one call: each page by its place in the tree, the same fault once with its pages, clean pages counted; --json has all', () => {
  const dir = mkdtempSync(join(tmpdir(), 'delivery-lint-all-')); const at = (f, t) => { mkdirSync(dirname(join(dir, 'content', f)), { recursive: true }); writeFileSync(join(dir, 'content', f), t); }; const run = (...a) => spawnSync(process.execPath, [join(HERE, '..', 'delivery-lint.mjs'), ...a], { cwd: dir, encoding: 'utf8' });
  const doc = (inner, h1 = '<h1>t</h1>') => `<body><header></header><main><div>${h1}${inner}</div><div class="metadata"></div></main><footer></footer></body>`; const bad = '<p><a href="/x.html">x</a></p>';
  at('index.html', doc('')); at('a.html', doc(bad + bad)); at('en/b.html', doc(bad)); at('en/Bad_Name.html', doc('')); at('nav.html', doc('', '')); at('footer.html', doc('', ''));
  let r = run('content/'); assert.equal(r.status, 1, r.stderr); assert.doesNotMatch(r.stdout, /draft/); const lines = r.stdout.split('\n').filter((l) => /^  P/.test(l));
  assert.deepEqual(lines, ['  P0 path-safety            content/en/Bad_Name.html: path is not delivery-safe; normalize /en/Bad_Name → /en/bad-name (record in redirects.tsv)', '  P1 html-extension         3× on 2 pages (content/a.html 2×, content/en/b.html): internal link ends in .html (EDS serves extensionless): /x.html']); assert.match(r.stdout, /1 P0 · 3 P1 · 0 P2; 3 of 6 pages clean/);
  const j = JSON.parse(run('content/', '--json').stdout); assert.equal(j.gate, 'FAIL'); assert.deepEqual(j.pages.map((p) => [p.path, p.type, p.findings.length, p.gate]).sort(), [['/', 'page', 0, 'PASS'], ['/a', 'page', 2, 'FAIL'], ['/en/Bad_Name', 'page', 1, 'FAIL'], ['/en/b', 'page', 1, 'FAIL'], ['/footer', 'fragment', 0, 'PASS'], ['/nav', 'fragment', 0, 'PASS']]);
  for (const p of j.pages) assert.deepEqual(JSON.parse(run('--file', p.file, '--path', p.path, '--json').stdout).findings, p.findings, `${p.path}: one page by itself says the same`);
  r = run('content/index.html', 'content/nav.html'); assert.equal(r.status, 0, r.stdout + r.stderr); assert.match(r.stdout, /2 of 2 pages clean/); for (const a of [['nothing/'], ['content/', '--path', '/x'], ['--json'], [page]]) assert.equal(run(...a).status, 2, a.join(' '));
  assert.deepEqual(JSON.parse(run('content/en/', '--json').stdout).pages.map((p) => p.path).sort(), ['/en/Bad_Name', '/en/b'], 'a part of the tree keeps its place in it');
  const good = ['content/index.html', 'content/nav.html']; for (const f of ['a.html', 'en']) rmSync(join(dir, 'content', f), { recursive: true }); at('drafts/try.html', doc('', '')); r = run('content/'); assert.equal(r.status, 0, r.stdout); assert.match(r.stdout, /3 of 3 pages clean; 1 draft not judged/); assert.deepEqual(JSON.parse(run('content/', '--json').stdout).drafts.length, 1);
  r = run(...good, 'content/drafts/try.html'); assert.equal(r.status, 1, 'named by itself, a draft is judged'); assert.match(r.stdout, /P0 h1 +content\/drafts\/try\.html/); assert.doesNotMatch(r.stdout, /not judged/); assert.equal(run('--file', 'content/drafts/try.html', '--path', '/drafts/try').status, 1); assert.deepEqual(JSON.parse(run('content/drafts/', '--json').stdout).pages.map((p) => p.path), ['/drafts/try'], 'the folder named by itself too');
  rmSync(dir, { recursive: true });
});
check('--help prints usage before any I/O', () => { const r = spawnSync(process.execPath, [join(HERE, '..', 'delivery-lint.mjs'), '--help'], { encoding: 'utf8' }); assert.equal(r.status, 0); assert.match(r.stdout, /delivery-lint/); });
rmSync(root, { recursive: true });
process.exit(failed ? 1 : 0);
