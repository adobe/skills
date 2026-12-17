import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const scripts = dirname(import.meta.dirname);
const { resolveLocalFile } = await import(pathToFileURL(join(scripts, 'lib.mjs')));
const verify = join(scripts, 'verify.mjs');
const html = '<h1>Story</h1><a href="/news/story">Read</a>';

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

test('verify checks the lowercase URL and saves it without changing the source', async (t) => {
  const { cwd, page, read } = fixture(t);
  const server = createServer((req, res) => {
    res.statusCode = req.url === '/news/story' ? 200 : 404;
    res.end(html);
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  await promisify(execFile)(process.execPath, [verify, '--base', base], { cwd });
  const saved = read();
  assert.equal(saved.delivery.status, 'verified');
  assert.equal(saved.path, '/news/story');
  assert.equal(saved.slug, page.slug);
  assert.deepEqual(saved.source, page.source);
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

test('a local export keeps the original file spelling under its own root', (t) => {
  const { cwd, page } = fixture(t);
  const root = join(cwd, 'copy');
  const file = join(root, 'News', 'Story.html');
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, html);
  const source = join(cwd, page.source.migratedHtml);
  assert.equal(resolveLocalFile(root, '/news/story', source), file);
  assert.equal(resolveLocalFile(root, '/missing', source), null);
  const index = join(root, 'News', 'index.html');
  writeFileSync(index, html);
  assert.equal(resolveLocalFile(root, '/news', 'migrated/News/index.html'), index);
});
