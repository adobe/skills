#!/usr/bin/env node
// skills/rollout/scripts/test/verify.test.mjs: verify.mjs against a local HTTP server. A page that answers 200 with one
// <h1> is verified, a page that answers 404 is failed, and a host that keeps answering 429 changes no page: the
// coverage status stays as it was, the run says it was rate-limited, and it exits 3 (#1017).
// Run: node --test <this file>   (or node <this file>).
import assert from 'node:assert/strict';
import { execFile, spawn, spawnSync } from 'node:child_process';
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
const SCRIPT = join(scripts, 'verify.mjs');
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

test('sitemap and verification agree on old folder and leaf URLs', async (t) => {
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
  await promisify(execFile)(process.execPath, [join(scripts, 'assemble.mjs')], { cwd });
  const sitemap = readFileSync(join(cwd, 'stardust/rollout/site/sitemap.xml'), 'utf8');
  assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), paths);
  assert.equal(readFileSync(file, 'utf8'), JSON.stringify({ pages }));
  await promisify(execFile)(process.execPath, [SCRIPT, '--base', base], { cwd });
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

test('every script uses the URL of the delivered document (#1091)', async (t) => {
  const { cwd } = fixture(t);
  const file = join(cwd, 'stardust/rollout/coverage/pages.json');
  // Migrate wrote blog/index.html, deploy sent blog.html. The roster gave /c/x/, deploy sent c/x.html.
  const delivery = { status: 'deployed', deployedAt: '2026-12-01T00:00:00Z' };
  const pages = [
    { slug: 'blog', path: '/blog', source: { migratedHtml: 'm/blog/index.html' }, delivery },
    { slug: 'x', path: '/c/x/', source: { migratedHtml: null }, delivery },
  ];
  mkdirSync(join(cwd, 'content/c'), { recursive: true });
  for (const doc of ['blog.html', 'c/x.html']) writeFileSync(join(cwd, 'content', doc), html);
  const urls = ['/blog', '/c/x'];
  let requested = [];
  const server = createServer((req, res) => {
    requested.push(req.url);
    res.statusCode = urls.includes(req.url) ? 200 : 404;
    res.end('<h1>Page</h1>');
  });
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  const out = join(cwd, 'stardust/rollout');
  const run = (script, ...args) => promisify(execFile)(process.execPath,
    [join(scripts, script), '--out', out, ...args], { cwd: tmpdir() }).catch((e) => e);
  for (const [script, flag] of [
    ['verify.mjs', '--base'], ['optimize.mjs', '--base'], ['done-check.mjs', '--live-host'],
  ]) {
    await t.test(script, async () => {
      writeFileSync(file, JSON.stringify({ pages }));
      requested = [];
      const { stdout } = await run(script, flag, base);
      assert.deepEqual(requested.sort(), urls);
      assert.doesNotMatch(stdout, /\b404\b|not_live/); // a status of its own, not a part of the server's port
    });
  }
  await t.test('assemble.mjs', async () => {
    writeFileSync(file, JSON.stringify({ pages }));
    await run('assemble.mjs');
    const sitemap = readFileSync(join(out, 'site/sitemap.xml'), 'utf8');
    assert.deepEqual([...sitemap.matchAll(/<loc>([^<]+)<\/loc>/g)].map((m) => m[1]), urls);
  });
});

test('a saved URL that disagrees with the delivered document gives one warning', async (t) => {
  const { cwd } = fixture(t);
  const file = join(cwd, 'stardust/rollout/coverage/pages.json');
  const H = 'https://main--s--o.aem.page';
  const row = (slug, path, deployedUrl, status = 'deployed') => ({
    slug, path, source: { migratedHtml: null }, delivery: { status, deployedUrl },
  });
  const quiet = [
    row('same', '/same', `${H}/same`), row('query', '/query', `${H}/query?a=/B#c`),
    row('case', '/news/a', `${H}/News/A`), row('safe', '/about_us', `${H}/about-us`),
    row('space', '/our team', `${H}/our-team`), row('accent', '/café', `${H}/caf%C3%A9`),
    row('text', '/text', 'not a url'), row('escape', '/escape', `${H}/%E0%A4%A`),
    row('host', '/host', H), row('slash', '/slash', `${H}/`), row('none', '/none', null),
    row('both', '/both', `${H}/typo`), row('neither', '/neither', `${H}/typo`),
    row('waits', '/waits', `${H}/typo`, 'pending'), row('home', '/', `${H}/typo`),
  ];
  const loud = [
    row('leaf', '/leaf', `${H}/leaf/`), row('folder', '/folder', `${H}/folder`),
    row('typo', '/typo', `${H}/tipo`),
  ];
  const docs = ['index', 'same', 'query', 'news/a', 'about_us', 'our team',
    'café', 'text', 'escape', 'host', 'slash', 'none', 'both',
    'both/index', 'waits', 'leaf', 'folder/index', 'typo'];
  for (const doc of docs) {
    mkdirSync(dirname(join(cwd, 'content', doc)), { recursive: true });
    writeFileSync(join(cwd, 'content', `${doc}.html`), '<h1>Page</h1>');
  }
  const server = createServer((req, res) => res.end('<h1>Page</h1>'));
  t.after(() => server.close());
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const base = `http://127.0.0.1:${server.address().port}`;
  mkdirSync(join(cwd, 'stardust/current'), { recursive: true });
  writeFileSync(join(cwd, 'stardust/current/_crawl-log.json'), '{}');
  for (const [script, ...args] of [
    ['verify.mjs', '--base', base], ['optimize.mjs', '--base', base], ['assemble.mjs'],
    ['done-check.mjs', '--live-host', base, '--json'], ['seed-redirects.mjs'],
  ]) {
    await t.test(script, async () => {
      writeFileSync(file, JSON.stringify({ pages: [...quiet, ...loud] }));
      const { stdout, stderr } = await promisify(execFile)(process.execPath,
        [join(scripts, script), ...args], { cwd }).catch((e) => e);
      const warnings = stderr.split('\n').filter((line) => line.startsWith('rollout: warning:'));
      assert.equal(warnings.length, 3, stderr);
      for (const [i, { slug, delivery }] of loud.entries()) {
        const url = slug === 'folder' ? '/folder/' : `/${slug}`;
        const want = `"${slug}" is saved as ${delivery.deployedUrl}, but its document is served at ${url}`;
        assert.ok(warnings[i].includes(want), warnings[i]);
      }
      assert.doesNotMatch(stdout, /warning/);
      if (args.includes('--json')) assert.equal(JSON.parse(stdout).liveChecked, true);
    });
  }
});

test('a wrong-case link names the URL of the delivered document', (t) => {
  const { cwd, page, read } = fixture(t);
  const blog = {
    slug: 'blog', path: '/blog', source: { migratedHtml: 'm/blog/index.html' },
    delivery: { status: 'verified' },
  };
  const file = join(cwd, 'stardust/rollout/coverage/pages.json');
  writeFileSync(file, JSON.stringify({ pages: [page, blog] }));
  mkdirSync(join(cwd, 'content/news'), { recursive: true });
  writeFileSync(join(cwd, 'content/blog.html'), html);
  writeFileSync(join(cwd, 'content/news/story.html'), `${html}<a href="/Blog">Blog</a>`);
  spawnSync(process.execPath, [SCRIPT, '--root', 'content'], { cwd });
  assert.equal(read().delivery.error, 'internal links in the wrong case (404 on EDS): /Blog → /blog');
});

test('offline verification finds mixed-case files only under the requested root', (t) => {
  const { cwd, page, read } = fixture(t);
  mkdirSync(join(cwd, 'stardust/migrated/News'), { recursive: true });
  writeFileSync(join(cwd, page.source.migratedHtml), html);
  const check = (root) => spawnSync(process.execPath, [SCRIPT, '--root', root], { cwd });
  mkdirSync(join(cwd, 'empty-export'));
  const first = check('stardust/migrated');
  assert.equal(first.status, 0, first.stdout.toString());
  assert.equal(read().path, '/news/story');
  assert.equal(check('stardust/migrated').status, 0);
  assert.equal(check('empty-export').status, 1);
  assert.match(read().delivery.error, /not found under empty-export/);
});

test('a link in the wrong case fails apart from a link to an unknown page', (t) => {
  const { cwd, read } = fixture(t);
  mkdirSync(join(cwd, 'content/news'), { recursive: true });
  const links = '<a href="/NEWS/Story/?id=1#top">Story</a><a href="/News/Missing">Missing</a>';
  writeFileSync(join(cwd, 'content/news/story.html'), html + links);
  const result = spawnSync(process.execPath, [SCRIPT, '--root', 'content'], { cwd });
  assert.equal(result.status, 1);
  assert.equal(read().delivery.error, 'broken internal links: /News/Missing; '
    + 'internal links in the wrong case (404 on EDS): /NEWS/Story → /news/story');
  const query = '<a href="/news/story/?Id=A#Top">A</a>';
  writeFileSync(join(cwd, 'content/news/story.html'), html + query);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--root', 'content'], { cwd }).status, 0);
});

test('a wrong-case link names the served folder URL, and escapes have no case', (t) => {
  const { cwd, page, read } = fixture(t);
  const folder = { slug: 'News', path: '/news', source: { migratedHtml: 'm/News/index.html' } };
  const cafe = { slug: 'cafe', path: '/caf%c3%a9' };
  const file = join(cwd, 'stardust/rollout/coverage/pages.json');
  writeFileSync(file, JSON.stringify({ pages: [page, folder, cafe] }));
  mkdirSync(join(cwd, 'content/news'), { recursive: true });
  const links = '<a href="/News/">News</a><a href="/caf%C3%A9">Café</a>';
  writeFileSync(join(cwd, 'content/news/story.html'), html + links);
  spawnSync(process.execPath, [SCRIPT, '--root', 'content'], { cwd });
  const expected = 'internal links in the wrong case (404 on EDS): /News → /news/';
  assert.equal(read().delivery.error, expected);
});

test('a row without a migrated filename still finds its mixed-case file', (t) => {
  for (const migratedHtml of [null, 'dynamics:story']) {
    const { cwd, page, read } = fixture(t);
    const file = join(cwd, 'stardust/rollout/coverage/pages.json');
    writeFileSync(file, JSON.stringify({ pages: [{ ...page, source: { migratedHtml } }] }));
    mkdirSync(join(cwd, 'content/News'), { recursive: true });
    writeFileSync(join(cwd, 'content/News/Story.html'), html);
    // The first run saves the lowercase path, so the second has no other spelling to use.
    for (const run of ['old path', 'saved path']) {
      const r = spawnSync(process.execPath, [SCRIPT, '--root', 'content'], { cwd });
      assert.equal(r.status, 0, `${migratedHtml}, ${run}: ${r.stdout}`);
      assert.equal(read().path, '/news/story');
    }
  }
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

test('one page the host keeps refusing is rate-limited; the pages after it are still checked (#1055 item 1)', async () => {
  const r = await verify((url) => (url === '/b' ? [429] : [200, '<main><h1>ok</h1></main>']), [row('a'), row('b'), row('c'), row('d')]);
  assert.deepEqual(r.after.map((p) => p.delivery.status), ['verified', 'deployed', 'verified', 'verified'], r.stdout);
  assert.equal(r.code, 3);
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
