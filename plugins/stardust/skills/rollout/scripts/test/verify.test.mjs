#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const script = join(import.meta.dirname, '..', 'verify.mjs');

test('verify --all does not turn stale evidence into a delivery or erase an earlier failure', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'verify-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, 'stardust/rollout/coverage');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'pages.json');
  const pages = ['pending', 'failed', 'deployed'].map((status) => ({
    slug: status, path: '/' + status,
    delivery: { status, gate: { pass: null, staleWidths: ['360'], error: 'STALE EDS: cards' } },
  }));
  writeFileSync(file, JSON.stringify({ pages }));
  const r = spawnSync(process.execPath, [script, '--all', '--root', cwd], { cwd, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /3 open/);
  const current = JSON.parse(readFileSync(file, 'utf8')).pages;
  assert.deepEqual(current.map((p) => p.delivery.status), ['pending', 'failed', 'deployed']);
});
