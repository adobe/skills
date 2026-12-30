import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const script = join(dirname(import.meta.dirname), 'autofix-aem.mjs');

test('autofix uses the delivered path and leaves old coverage alone', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'autofix-coverage-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const out = join(cwd, 'stardust', 'rollout');
  mkdirSync(join(out, 'optimize'), { recursive: true });
  mkdirSync(join(out, 'coverage'));
  mkdirSync(join(cwd, 'content/News'), { recursive: true });
  const file = join(cwd, 'content', 'news-room.html');
  const story = join(cwd, 'content/News/Story.html');
  const html = '<div>Title</div><div>Home</div>';
  writeFileSync(file, html);
  writeFileSync(story, html);
  const coverage = join(out, 'coverage', 'pages.json');
  const source = { migratedHtml: 'stardust/migrated/News/Story.html' };
  const pages = [
    { slug: 'News', path: '/NEWS-Room', delivery: { status: 'verified' } },
    { slug: 'Story', path: '/news/story', source, delivery: { status: 'verified' } },
  ];
  writeFileSync(coverage, JSON.stringify({ pages }));
  const findings = pages.map(({ slug }) => ({
    check: 'duplicate-title', status: 'open', scope: { level: 'page', ids: [slug] },
    autofix: { available: true, status: 'pending', strategy: 'eds-disambiguate-title' },
  }));
  writeFileSync(join(out, 'optimize', 'findings.json'), JSON.stringify({ findings }));
  execFileSync(process.execPath, [script, '--project', '.'], { cwd });
  assert.match(readFileSync(file, 'utf8'), /News Room/);
  assert.match(readFileSync(story, 'utf8'), /Story/);
  assert.equal(readFileSync(coverage, 'utf8'), JSON.stringify({ pages }));
});

test('a title suffix keeps the source spelling and is added only once', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'autofix-title-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const out = join(cwd, 'stardust/rollout');
  const put = (file, body) => {
    mkdirSync(dirname(join(cwd, file)), { recursive: true });
    writeFileSync(join(cwd, file), body);
  };
  const migrated = (file) => ({ migratedHtml: `stardust/migrated/${file}` });
  const cases = [
    ['new file', '/USA', migrated('USA.html'), 'Tours', 'Tours — USA'],
    ['new roster page', '/visit/UK', { sourceUrl: 'https://s.example/visit/UK' },
      'Tours', 'Tours — UK'],
    ['home', '/', migrated('index.html'), 'Tours', 'Tours — Home'],
    ['fixed before', '/iPhone-Deals', migrated('iPhone-Deals.html'), 'Deals — IPhone Deals'],
    ['fixed since the fold', '/ipad-deals', migrated('iPad-Deals.html'), 'Deals — Ipad Deals'],
    ['fixed manual page', '/FAQ', { migratedHtml: 'manual:faq' }, 'Help — FAQ'],
  ];
  const files = cases.map(([, path]) => `content/${path.slice(1).toLowerCase() || 'index'}.html`);
  const title = (text) => `<div>Title</div><div>${text}</div>`;
  cases.forEach(([, , , before], i) => put(files[i], title(before)));
  const pages = cases.map(([slug, path, source]) => ({ slug, path, source }));
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages }));
  const findings = pages.map(({ slug }) => ({
    check: 'duplicate-title', status: 'open', scope: { level: 'page', ids: [slug] },
    autofix: { available: true, status: 'pending', strategy: 'eds-disambiguate-title' },
  }));
  put('stardust/rollout/optimize/findings.json', JSON.stringify({ findings }));
  execFileSync(process.execPath, [script, '--project', '.', '--out', out], { cwd });
  const titles = files.map((file) => readFileSync(join(cwd, file), 'utf8'));
  assert.deepEqual(titles, cases.map(([, , , before, after]) => title(after || before)));
});
