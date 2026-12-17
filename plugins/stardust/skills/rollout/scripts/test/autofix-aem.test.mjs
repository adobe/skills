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
  mkdirSync(join(cwd, 'content'));
  const file = join(cwd, 'content', 'news-room.html');
  writeFileSync(file, '<div>Title</div><div>Home</div>');
  const coverage = join(out, 'coverage', 'pages.json');
  const pages = [{ slug: 'News', path: '/NEWS-Room', delivery: { status: 'verified' } }];
  writeFileSync(coverage, JSON.stringify({ pages }));
  const findings = [{
    check: 'duplicate-title', status: 'open', scope: { level: 'page', ids: ['News'] },
    autofix: { available: true, status: 'pending', strategy: 'eds-disambiguate-title' },
  }];
  writeFileSync(join(out, 'optimize', 'findings.json'), JSON.stringify({ findings }));
  execFileSync(process.execPath, [script, '--project', '.'], { cwd });
  assert.match(readFileSync(file, 'utf8'), /News Room/);
  assert.equal(readFileSync(coverage, 'utf8'), JSON.stringify({ pages }));
});
