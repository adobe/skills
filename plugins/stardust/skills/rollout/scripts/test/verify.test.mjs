import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const scripts = dirname(import.meta.dirname);
const { resolveLocalFile } = await import(pathToFileURL(join(scripts, 'lib.mjs')));
const verify = join(scripts, 'verify.mjs');
const html = '<h1>Story</h1><a href="/News/Story">Read</a>';

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), 'verify-coverage-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, 'stardust', 'rollout', 'coverage');
  mkdirSync(dir, { recursive: true });
  const source = {
    sourceUrl: 'https://example.com/News/Story.html',
    migratedHtml: 'stardust/migrated/News/Story.html',
  };
  const page = { slug: 'Story', path: '/News/Story', source, delivery: { status: 'deployed' } };
  const file = join(dir, 'pages.json');
  writeFileSync(file, JSON.stringify({ pages: [page] }));
  return { cwd, page, read: () => JSON.parse(readFileSync(file, 'utf8')).pages[0] };
}

test('gates, sitemap and verification agree on old folder and leaf URLs', async (t) => {
  const { cwd, page, read } = fixture(t);
  const folder = {
    slug: 'News', path: '/News', delivery: { status: 'verified' },
    source: {
      sourceUrl: 'https://example.com/News/', migratedHtml: 'stardust/migrated/News/index.html',
    },
  };
  const file = join(cwd, 'stardust/rollout/coverage/pages.json');
  const pages = [page, folder];
  writeFileSync(file, JSON.stringify({ pages }));
  const paths = ['/news/story', '/news/'];
  const requested = [];
  const server = createServer((req, res) => {
    requested.push(req.url);
    res.statusCode = paths.includes(req.url) ? 200 : 404;
    res.end(html);
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const gate = join(dirname(dirname(scripts)), 'replica', 'scripts', 'gate-all.mjs');
  const { selectPages } = await import(pathToFileURL(gate));
  const selected = selectPages({ coverage: pages, edsHost: base });
  assert.deepEqual(selected.pages.map((p) => p.liveUrl), paths.map((p) => base + p));
  await promisify(execFile)(process.execPath, [join(scripts, 'assemble.mjs')], { cwd });
  const sitemap = readFileSync(join(cwd, 'stardust/rollout/site/sitemap.xml'), 'utf8');
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), paths);
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify({ pages }));
  await promisify(execFile)(process.execPath, [verify, '--base', base], { cwd });
  assert.deepEqual(requested.sort(), [...paths].sort());
  const saved = read();
  assert.equal(saved.delivery.status, 'verified');
  assert.equal(saved.path, '/news/story');
  assert.equal(saved.slug, page.slug);
  assert.deepEqual(saved.source, page.source);
  const savedFolder = JSON.parse(readFileSync(file, 'utf8')).pages[1];
  assert.equal(savedFolder.path, '/news');
  assert.deepEqual(savedFolder.source, folder.source);
});

test('offline verification finds mixed-case files only under the requested root', (t) => {
  const { cwd, page, read } = fixture(t);
  mkdirSync(join(cwd, 'stardust/migrated/News'), { recursive: true });
  writeFileSync(join(cwd, page.source.migratedHtml), html);
  const check = (root) => spawnSync(process.execPath, [verify, '--root', root], { cwd });
  mkdirSync(join(cwd, 'empty-export'));
  const first = check('stardust/migrated');
  assert.equal(first.status, 0, first.stdout.toString());
  assert.equal(read().path, '/news/story');
  assert.equal(check('stardust/migrated').status, 0);
  assert.equal(check('empty-export').status, 1);
  assert.match(read().delivery.error, /not found under empty-export/);
});

test('verification reports only the missing link and keeps its spelling', (t) => {
  const { cwd, read } = fixture(t);
  mkdirSync(join(cwd, 'content/news'), { recursive: true });
  const links = '<a href="/NEWS/Story/?id=1#top">Story</a><a href="/News/Missing">Missing</a>';
  writeFileSync(join(cwd, 'content/news/story.html'), html + links);
  const result = spawnSync(process.execPath, [verify, '--root', 'content'], { cwd });
  assert.equal(result.status, 1);
  assert.equal(read().delivery.error, 'broken internal links: /News/Missing');
});

test('a local export keeps the original file spelling under its own root', (t) => {
  const { cwd, page } = fixture(t);
  const root = join(cwd, 'copy');
  const file = join(root, 'News', 'Story.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  const source = join(cwd, page.source.migratedHtml);
  const actual = (path, hint) => {
    const local = resolveLocalFile(root, path, hint);
    return local && realpathSync.native(local);
  };
  assert.equal(actual('/news/story', source), realpathSync.native(file));
  assert.equal(resolveLocalFile(root, '/missing', source), null);
  const index = join(root, 'News', 'index.html');
  writeFileSync(index, html);
  assert.equal(actual('/news', 'migrated/News/index.html'), realpathSync.native(index));
  assert.equal(actual('/news/', 'migrated/News/index.html'), realpathSync.native(index));
  const delivered = join(root, 'news', 'story.html');
  mkdirSync(dirname(delivered), { recursive: true });
  writeFileSync(delivered, '<h1>Delivered</h1>');
  assert.equal(actual('/news/story', source), realpathSync.native(delivered));
});
