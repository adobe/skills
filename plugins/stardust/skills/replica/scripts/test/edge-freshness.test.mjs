#!/usr/bin/env node
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';

const tool = new URL('../edge-freshness.mjs', import.meta.url);
const page = 'https://main--site--org.aem.live/news/';
const path = '/blocks/cards/cards.css';
const css = '.cards { gap: 12px; }\n';
const hash = createHash('sha256').update(css).digest('hex');
const response = (body, status = 200) => new Response(body, {
  status, headers: { 'content-type': 'text/css; charset=utf-8' },
});

function project(t) {
  const root = mkdtempSync(join(tmpdir(), 'edge-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const dir of ['content/news', 'blocks/cards', 'blocks/unused']) {
    mkdirSync(join(root, dir), { recursive: true });
  }
  writeFileSync(join(root, path), css);
  writeFileSync(join(root, 'blocks/unused/unused.css'), '.unused {}');
  writeFileSync(join(root, 'content/news/index.html'),
    '<main><div class="cards wide"></div><div class="cards"></div></main>');
  return root;
}

test('help works through a symlink and touches no project files', (t) => {
  const root = mkdtempSync(join(tmpdir(), 'edge-cli-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const link = join(root, 'check.mjs');
  symlinkSync(tool, link);
  const r = spawnSync(process.execPath, [link, '--help'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /Usage:.*edge-freshness/);
  assert.deepEqual(readdirSync(root), ['check.mjs']);
});

test('a shot must match its capture record, and different source images never tie', (t) => {
  const root = project(t);
  const run = () => spawnSync(process.execPath, [tool.pathname, '--capture', root],
    { cwd: root, encoding: 'utf8' });
  const live = join(root, 'live.png');
  const build = join(root, 'build.png');
  writeFileSync(live, 'source');
  writeFileSync(build, 'shot');
  const imageHash = createHash('sha256').update('shot').digest('hex');
  const record = join(root, 'build.capture.json');
  writeFileSync(record, JSON.stringify({ imageHash }));
  assert.equal(run().status, 9, 'pre-upgrade shot has no stylesheet evidence');
  writeFileSync(record, JSON.stringify({ imageHash, css: {} }));
  const first = run();
  assert.equal(first.status, 0, first.stderr);
  assert.match(first.stdout.trim(), /^[0-9a-f]{64}$/);
  writeFileSync(live, 'another source');
  const next = run();
  assert.equal(next.status, 0, next.stderr);
  assert.notEqual(first.stdout, next.stdout);
  writeFileSync(build, 'old');
  const changed = run();
  assert.equal(changed.status, 9);
  assert.match(changed.stderr, /STALE EDS/);
});

test('an old 200 and a 404 do not end the wait. Share one check per CSS URL', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  const calls = [];
  const replies = [response('old'), response('not yet', 404), response(css)];
  const fetchImpl = async (url, options) => {
    calls.push([String(url), options.redirect]);
    return replies.shift() ?? response(css);
  };
  const opts = { root, fetchImpl, pollMs: 1, timeoutMs: 500, cache: new Map() };
  const checks = [checkEdge(page, opts), checkEdge(page + '?v=42', opts)];
  assert.deepEqual(await Promise.all(checks), [{ [path]: hash }, { [path]: hash }]);
  const get = ['https://main--site--org.aem.live' + path, 'manual'];
  assert.deepEqual(calls, [get, get, get]);
  await checkEdge(page.replace('.live', '.page'), opts);
  assert.equal(calls[3][0], 'https://main--site--org.aem.page' + path);
});

test('do not accept redirects, stale bodies, network errors or an unknown page', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  for (const fetchImpl of [async () => response(css, 302), async () => response('old'),
    async () => { throw new Error('offline'); }, async () => response(css, 403)]) {
    await assert.rejects(checkEdge(page, { root, fetchImpl, timeoutMs: 20, pollMs: 1 }),
      /main--site--org[.]aem[.]live\/blocks\/cards\/cards[.]css/);
  }
  await assert.rejects(checkEdge(page + 'unknown', { root }), /content.*unknown/);
  for (const url of ['https://other.example/', 'https://aem.live.example/', 'http://localhost/']) {
    assert.equal(await checkEdge(url, { root }), null);
  }
});

test('match the delivered page, not unused blocks or the other index file', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  writeFileSync(join(root, 'content/news.html'), '<div class="unused"></div>');
  writeFileSync(join(root, 'content/index.html'), "<div class='cards'></div>");
  const fetchImpl = async () => response(css);
  for (const url of [page, new URL('/', page).href]) {
    assert.deepEqual(await checkEdge(url, { root, fetchImpl, timeoutMs: 100 }), { [path]: hash });
  }
  const opts = { root, fetchImpl, timeoutMs: 100 };
  await assert.rejects(checkEdge(page.slice(0, -1), opts), /unused[.]css/);
});

test('lowercase delivery URLs find the original mixed-case local file', async (t) => {
  const root = project(t);
  const { expectedCss, deliveredFile } = await import(tool);
  writeFileSync(join(root, 'content/Story.html'), '<div class="cards"></div>');
  assert.deepEqual(expectedCss(new URL('/story', page), { root }), { [path]: hash });
  const dir = join(root, 'content');
  assert.equal(deliveredFile('/story', dir, 'migrated/Story.html').toLowerCase(), 'story.html');
});

test('link-generated blocks and widget styles must reach the selected host', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  const html = [
    '<p><a href="https://www.youtube.com/watch?v=1">Clip</a></p>',
    '<p><a href="/media/story.mp4?version=2">Story</a></p>',
    '<p><a href="/widgets/tools/calc.html?mode=1">Total</a></p>',
  ].join('');
  writeFileSync(join(root, 'content/news/index.html'), html);
  const sheets = ['/blocks/embed/embed.css', '/blocks/video/video.css',
    '/blocks/widget/widget.css', '/widgets/tools/calc.css'];
  for (const sheet of sheets) {
    mkdirSync(dirname(join(root, sheet)), { recursive: true });
    writeFileSync(join(root, sheet), css);
  }
  const sent = [];
  const fetchImpl = async (url) => {
    sent.push(url);
    return response(css);
  };
  await checkEdge(page, { root, fetchImpl, timeoutMs: 100 });
  assert.deepEqual(sent.sort(), sheets.map((p) => new URL(page).origin + p).sort());
  await assert.rejects(checkEdge(page, { root, timeoutMs: 20,
    fetchImpl: async (url) => response(url.endsWith('/calc.css') ? 'old' : css),
  }), /calc[.]css/);
});

test('probe identity ignores run metadata, not measured differences', async () => {
  const { probeDigest } = await import(tool);
  const record = (at, dx) => ({
    _provenance: { at, liveSnapshot: { capturedAt: at } },
    origin: { at, settlePasses: at, docH: 100 }, eds: { at, docH: 100 },
    results: [{ units: [{ index: 0, rows: [{ dx }] }] }],
  });
  const first = probeDigest(record(1, 2));
  assert.equal(probeDigest(record(2, 2)), first);
  assert.notEqual(probeDigest(record(2, 3)), first);
  assert.equal(probeDigest(null), null);
});

test('the browser must check project styles that only the runtime discovers', async (t) => {
  const root = project(t);
  const { watchCss } = await import(tool);
  const { EventEmitter } = await import('node:events');
  const capture = async (bytes) => {
    const tab = new EventEmitter();
    tab.url = () => page;
    const checks = watchCss(tab, page, {}, { root });
    const reply = (url, body) => tab.emit('request', {
      url: () => url, resourceType: () => 'stylesheet',
      response: async () => ({ body: async () => Buffer.from(body), status: () => 200 }),
    });
    reply('https://cdn.example/blocks/cards/cards.css', 'external');
    reply(new URL('/styles/styles.css', page).href, 'foundation');
    reply(new URL(path + '?v=3', page).href, bytes);
    const css = await checks.ready();
    checks.finish();
    return css;
  };
  await assert.rejects(capture('old'), /STALE EDS:.*cards[.]css/);
  assert.deepEqual(await capture(css), { [path]: hash });
});

test('a missing runtime stylesheet stays valid only while it is absent', async (t) => {
  const root = project(t);
  const { watchCss, cssIssue, validCss } = await import(tool);
  const { EventEmitter } = await import('node:events');
  const sheet = '/blocks/banner/banner.css';
  const capture = async (expected = {}, status = 404) => {
    const tab = new EventEmitter();
    tab.url = () => page;
    const check = watchCss(tab, page, expected, { root });
    tab.emit('request', {
      url: () => new URL(sheet, page).href, resourceType: () => 'stylesheet',
      response: async () => ({ status: () => status }),
    });
    const proof = await check.ready();
    check.finish();
    return proof;
  };
  const proof = await capture();
  assert.equal(cssIssue(proof, root), null);
  assert.equal(validCss({ [sheet]: null }), false, 'expected hashes can never be null');
  assert.match(cssIssue({ '/other.css': null }, root), /missing CSS/);
  await assert.rejects(capture({ [sheet]: hash }), /STALE EDS/);
  await assert.rejects(capture({}, 403), /STALE EDS/);
  mkdirSync(join(root, 'blocks/banner'));
  writeFileSync(join(root, sheet), css);
  assert.match(cssIssue(proof, root), /banner changed/);
  await assert.rejects(capture(), /STALE EDS/);
});

test('an absent runtime sheet needs a fresh 404 on the selected host', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  const banner = '/blocks/banner/banner.css';
  const options = { root, observed: [banner], timeoutMs: 50 };
  const calls = [];
  const get = (status) => async (url) => {
    if (url.endsWith(path)) return response(css);
    calls.push(url);
    return response('old', status);
  };
  const cache = new Map();
  const opts = { ...options, cache, fetchImpl: get(404) };
  assert.deepEqual(await checkEdge(page, opts), { [path]: hash });
  await checkEdge(page, opts);
  assert.deepEqual(calls, [new URL(banner, page).href]);
  for (const status of [200, 302, 403, 500]) {
    const preview = page.replace('.live', '.page');
    await assert.rejects(checkEdge(preview, { ...options, fetchImpl: get(status) }),
      /aem[.]page.*banner[.]css/);
  }
  const replies = [200, 404];
  const fetchImpl = (url) => get(url.endsWith(banner) ? replies.shift() : 200)(url);
  const answer = await checkEdge(page, { ...options, fetchImpl, pollMs: 1, timeoutMs: 500 });
  assert.deepEqual(answer, { [path]: hash }, 'only required hashes go to the browser');
  assert.deepEqual(replies, []);
});

test('check shared header and footer on the same host, even outside main', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  const paths = [path];
  for (const name of ['header', 'footer']) {
    const sheet = '/blocks/' + name + '/' + name + '.css';
    mkdirSync(join(root, 'blocks', name));
    writeFileSync(join(root, sheet), css);
    paths.push(sheet);
  }
  const sent = [];
  const fetchImpl = async (url) => {
    sent.push(new URL(url).pathname);
    return response(css);
  };
  await checkEdge(page, { root, fetchImpl, timeoutMs: 200 });
  assert.deepEqual(sent.sort(), paths.sort());
});

test('missing blocks and invalid wait bounds stop before any request', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  const fetchImpl = async () => response(css);
  for (const timeoutMs of [0, NaN, 180001]) {
    await assert.rejects(checkEdge(page, { root, fetchImpl, timeoutMs }), /GATE_EDGE_TIMEOUT/);
  }
  rmSync(join(root, 'blocks'), { recursive: true });
  await assert.rejects(checkEdge(page, { root, fetchImpl }), /blocks/);
});

test('a JS-only block does not require a CSS request', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  rmSync(join(root, path));
  writeFileSync(join(root, 'blocks/cards/cards.js'), 'export default () => {};');
  const fetchImpl = () => { throw new Error('unexpected request'); };
  assert.deepEqual(await checkEdge(page, { root, fetchImpl, timeoutMs: 30 }), {});
});

test('a stalled CSS request cannot outlive the check', async (t) => {
  const root = project(t);
  const { checkEdge } = await import(tool);
  const fetchImpl = async (_, { signal }) => new Promise((resolve) => {
    const timer = setTimeout(() => resolve(response(css)), 500);
    signal.addEventListener('abort', () => { clearTimeout(timer); resolve(response('old')); });
  });
  await assert.rejects(checkEdge(page, { root, fetchImpl, timeoutMs: 25 }), /cards[.]css/);
});
