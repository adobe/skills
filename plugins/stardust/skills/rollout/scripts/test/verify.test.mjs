#!/usr/bin/env node
// skills/rollout/scripts/test/verify.test.mjs: verify.mjs against a local HTTP server. A page that answers 200 with one
// <h1> is verified, a page that answers 404 is failed, and a host that keeps answering 429 changes no page: the
// coverage status stays as it was, the run says it was rate-limited, and it exits 3 (#1017).
// Run: node --test <this file>   (or node <this file>).
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'verify.mjs');
const row = (slug, status = 'deployed') => ({ slug, path: `/${slug}`, delivery: { status } });

async function verify(answer, pages, asked = []) {
  const server = createServer((req, res) => { asked.push(req.url); const [status, body = '', more = {}] = answer(req.url, asked.filter((x) => x === req.url).length); if (!status) { req.socket.destroy(); return; } res.writeHead(status, { 'retry-after': '0', ...more }); res.end(body); });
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

const page = (...links) => [200, `<main><h1>A</h1>${links.map((l) => `<a href="${l}">x</a>`).join('')}</main>`]; const to = (location, status = 301) => [status, '', { location }];

test('a link to a document that is no page of the roster is good when the host answers it with a document, directly or over a redirect; each address is asked for once', async () => {
  const host = { '/a': page('/fragments/offer', '/home', '/old', '/fragments/offer?x=1#top'), '/b': page('/fragments/offer', '/home', '/older'), '/': page(), '/fragments/offer': [200, '<main><div>Offer</div></main>'], '/home': to('/'), '/older': to('/old', 302), '/old': to('/fragments/offer') };
  const asked = []; const r = await verify((url) => host[url] || [404], [row('a'), row('b')], asked);
  assert.equal(r.code, 0, r.stdout + r.stderr); assert.deepEqual(r.after.map((p) => p.delivery.status), ['verified', 'verified']);
  assert.deepEqual([...asked].sort(), ['/', '/a', '/b', '/fragments/offer', '/home', '/old', '/older']);
});

test('a document that is not there stays a broken link: a 404, a redirect that ends in one, in a circle or on another host, an empty answer, a file that is no document', async () => {
  const host = { '/a': page('/fragments/none', '/moved', '/round', '/away', '/empty', '/data'), '/moved': to('/nowhere'), '/round': to('/round-2'), '/round-2': to('/round'), '/away': to('https://files.example/'), '/empty': [200, ''], '/data': [200, '{}', { 'content-type': 'application/json' }] };
  for (const [link, only] of Object.entries({ '/fragments/none': 1, '/moved': 1, '/round': 1, '/away': 1, '/empty': 1, '/data': 1 })) {
    const asked = []; const r = await verify((url) => (url === '/a' ? page(link) : host[url] || [404]), [row('a')], asked);
    assert.equal(r.code, only, link); assert.equal(r.after[0].delivery.error, `broken internal links: ${link}`); assert.equal(new Set(asked).size, asked.length, `${link}: ${asked}`);
  }
});

test('a redirect to a page of the roster asks for that page once, for its own check', async () => {
  const asked = []; const r = await verify((url) => ({ '/a': page('/old-b'), '/b': page(), '/old-b': to('/b') }[url] || [404]), [row('a'), row('b')], asked);
  assert.equal(r.code, 0, r.stdout); assert.deepEqual(asked.sort(), ['/a', '/b', '/old-b']);
});

test('a link the host would not answer for (429) decides nothing: the page keeps its status, exit 3', async () => {
  const r = await verify((url) => (url === '/a' ? page('/fragments/offer') : [429]), [row('a', 'verified')]);
  assert.equal(r.code, 3, r.stdout); assert.equal(r.after[0].delivery.status, 'verified'); assert.match(r.stdout, /1 rate-limited/);
});

test('a link whose address gave no answer at all is asked for once more: one hiccup breaks no page, two do', async () => {
  const run = (bad) => verify((url, n) => (url === '/a' ? page('/fragments/offer') : n <= bad ? [0] : page()), [row('a')]);
  const one = await run(1); assert.equal(one.code, 0, one.stdout + one.stderr); const two = await run(2); assert.equal(two.code, 1); assert.equal(two.after[0].delivery.error, 'broken internal links: /fragments/offer');
});
