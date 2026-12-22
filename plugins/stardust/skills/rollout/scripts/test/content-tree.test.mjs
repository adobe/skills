#!/usr/bin/env node
// skills/rollout/scripts/test/content-tree.test.mjs — the documents of a directly built site become the tree rollout
// reads: path matching, block names, archetypes, and inventory.mjs over the result (siblings under their archetype,
// delivery kept, a changed document re-flagged). Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { blocksOf, docPath, pair, titleOf } from '../content-tree.mjs';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..'); let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message}`); } };
const doc = (body, title = 'T') => `<body><header></header><main><div>${body}<div class="metadata"><div><div>Title</div><div>${title}</div></div></div></div></main><footer></footer></body>`;

check('docPath: one form for every way a URL names a page', () => {
  assert.deepEqual(['/', '/index.html', '/a/', '/a.html', '/a/index.html', '/a/b'].map(docPath), ['/', '/', '/a', '/a', '/a', '/a/b']);
});
check('blocksOf: only blocks, once each; nested divs and metadata are not blocks', () => {
  const html = doc('<h1>x</h1><div class="hero dark"><div><div class="inner">a</div></div></div><div class="cards"><div><div>b</div></div></div><div class="cards wide"><div><div>c</div></div></div>');
  assert.deepEqual(blocksOf(html), ['hero', 'cards']); assert.equal(titleOf(doc('<h1>Head</h1>', 'Meta &amp; more')), 'Meta &amp; more');
});
check('pair: a named archetype leads its type; gaps on either side are listed', () => {
  const docs = ['/', '/a', '/b', '/nav'].map((path) => ({ path, file: path }));
  const st = [['home', '/', 'home'], ['a', '/a.html', 'art'], ['b', '/b/', 'art'], ['c', '/c', 'art']].map(([slug, p, type]) => ({ slug, type, url: `https://x.test${p}` }));
  const r = pair(docs, st, ['b']); assert.deepEqual(r.pages.map((p) => p.archetype), ['home', 'b', 'b']); assert.deepEqual(r.noPage, ['/nav']); assert.deepEqual(r.noDocument, ['c']);
});
check('inventory.mjs reads the tree: template groups, blocks, and a changed document goes stale', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'content-tree-'));
  const run = (s, ...a) => spawnSync(process.execPath, [join(DIR, s), ...a], { cwd, encoding: 'utf8' });
  const rows = () => JSON.parse(readFileSync(join(cwd, 'stardust/rollout/coverage/pages.json'), 'utf8')).pages;
  mkdirSync(join(cwd, 'content/news'), { recursive: true }); mkdirSync(join(cwd, 'stardust'));
  writeFileSync(join(cwd, 'content/index.html'), doc('<div class="hero"><div><div>h</div></div></div>'));
  for (const n of ['one', 'two']) writeFileSync(join(cwd, `content/news/${n}.html`), doc('<div class="article"><div><div>h</div></div></div>', n));
  writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ pages: [['index', '/', 'home'], ['news-one', '/news/one', 'news'], ['news-two', '/news/two', 'news']].map(([slug, p, type]) => ({ slug, type, url: `https://x.test${p}` })) }));
  assert.equal(run('content-tree.mjs').status, 0); assert.equal(run('inventory.mjs').status, 0);
  assert.deepEqual(rows().map((r) => [r.slug, r.path, r.templateId, r.blocks.join()]), [['index', '/', 'index', 'hero'], ['news-one', '/news/one', 'news-one', 'article'], ['news-two', '/news/two', 'news-one', 'article']]);
  assert.equal(run('update-coverage.mjs', 'news-two', '--status', 'deployed', '--url', 'https://y.test/news/two').status, 0);
  writeFileSync(join(cwd, 'content/news/two.html'), doc('<p>new</p>', 'two')); run('content-tree.mjs'); run('inventory.mjs');
  assert.equal(rows().find((r) => r.slug === 'news-two').delivery.status, 'stale');
  rmSync(cwd, { recursive: true, force: true });
});
console.log(failed ? `\ncontent-tree: ${failed} check(s) failed` : '\ncontent-tree: all checks passed'); process.exit(failed ? 1 : 0);
