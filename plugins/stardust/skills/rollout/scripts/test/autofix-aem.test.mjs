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
