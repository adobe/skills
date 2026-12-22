#!/usr/bin/env node
// skills/rollout/scripts/test/verify.test.mjs: verify.mjs against a local HTTP server. A page that answers 200 with one
// <h1> is verified, a page that answers 404 is failed, and a host that keeps answering 429 changes no page: the
// coverage status stays as it was, the run says it was rate-limited, and it exits 3 (#1017).
// Run: node --test <this file>   (or node <this file>).
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'verify.mjs');
const row = (slug, status = 'deployed') => ({ slug, path: `/${slug}`, delivery: { status } });

async function verify(answer, pages) {
  const server = createServer((req, res) => { const [status, body = ''] = answer(req.url); res.writeHead(status, { 'retry-after': '0' }); res.end(body); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const proj = mkdtempSync(join(tmpdir(), 'rollout-verify-'));
  const out = join(proj, 'stardust', 'rollout');
  mkdirSync(join(out, 'coverage'), { recursive: true });
  writeFileSync(join(out, 'coverage', 'pages.json'), JSON.stringify({ pages }));
  const r = await new Promise((resolve) => {
    // the waits after a 429 are the deploy-batch test hook's: short, so the test does not wait minutes
    const p = spawn(process.execPath, [SCRIPT, '--base', `http://127.0.0.1:${server.address().port}`, '--out', out], { cwd: proj, env: { ...process.env, ROLLOUT_EDS_BACKOFF_MS: '1' } });
    let stdout = ''; let stderr = '';
    p.stdout.on('data', (d) => { stdout += d; }); p.stderr.on('data', (d) => { stderr += d; });
    p.on('close', (code) => resolve({ code, stdout, stderr }));
  });
  server.close();
  const after = JSON.parse(readFileSync(join(out, 'coverage', 'pages.json'), 'utf8')).pages;
  rmSync(proj, { recursive: true, force: true });
  return { ...r, after };
}

test('a page that renders is verified, a 404 is failed (exit 1)', async () => {
  const r = await verify((url) => (url === '/a' ? [200, '<main><h1>A</h1></main>'] : [404]), [row('a'), row('b')]);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.deepEqual(r.after.map((p) => p.delivery.status), ['verified', 'failed']);
});

test('a host that answers 503 through every retry fails the page with HTTP 503, not a body error (#1016 round 2)', async () => {
  const r = await verify(() => [503, 'unavailable'], [row('a')]);
  assert.equal(r.code, 1, r.stdout + r.stderr);
  assert.equal(r.after[0].delivery.status, 'failed');
  assert.equal(r.after[0].delivery.error, 'HTTP 503');
});

test('a host that keeps answering 429 changes no page: the status stays, the run says rate-limited, exit 3 (#1017)', async () => {
  const r = await verify((url) => (url === '/a' ? [200, '<main><h1>A</h1></main>'] : [429]), [row('a'), row('b', 'verified'), row('c')]);
  assert.equal(r.code, 3, r.stdout + r.stderr);
  assert.deepEqual(r.after.map((p) => p.delivery.status), ['verified', 'verified', 'deployed']);
  assert.equal(r.after[2].delivery.error, undefined, 'no error written for a page the host would not answer');
  assert.match(r.stdout, /2 rate-limited/);
  assert.match(r.stdout, /the live host answered 429: wait 10 minutes, then run verify again \(never republish for it\)/);
});

test('a stale page stays open when a different page is rate-limited', async () => {
  const stale = row('old');
  stale.delivery.gate = { pass: null, staleEds: { 360: 1 }, error: 'STALE EDS: cards' };
  const result = await verify(() => [429], [stale, row('busy')]);
  assert.equal(result.code, 1, result.stdout + result.stderr);
  assert.match(result.stdout, /1 open/);
  assert.match(result.stdout, /1 rate-limited/);
  assert.match(result.stdout, /old .*STALE EDS/);
  assert.deepEqual(result.after.map((p) => p.delivery.status), ['deployed', 'deployed']);
});

test('verify --all preserves delivery status while the gate is stale', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'verify-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, 'stardust/rollout/coverage');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, 'pages.json');
  const pages = ['pending', 'failed', 'deployed'].map((status) => ({
    slug: status, path: '/' + status,
    delivery: { status, gate: { pass: null, staleEds: { 360: 1 }, error: 'STALE EDS: cards' } },
  }));
  writeFileSync(file, JSON.stringify({ pages }));
  const args = [SCRIPT, '--all', '--root', cwd];
  const r = spawnSync(process.execPath, args, { cwd, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stderr);
  assert.match(r.stdout, /3 open/);
  const current = JSON.parse(readFileSync(file, 'utf8')).pages;
  assert.deepEqual(current.map((p) => p.delivery.status), ['pending', 'failed', 'deployed']);
});

test('one page the host keeps refusing is rate-limited; the pages after it are still checked (#1055 item 1)', async () => {
  const r = await verify((url) => (url === '/b' ? [429] : [200, '<main><h1>ok</h1></main>']), [row('a'), row('b'), row('c'), row('d')]);
  assert.deepEqual(r.after.map((p) => p.delivery.status), ['verified', 'deployed', 'verified', 'verified'], r.stdout);
  assert.equal(r.code, 3);
});
