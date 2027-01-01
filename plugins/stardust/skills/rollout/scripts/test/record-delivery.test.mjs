#!/usr/bin/env node
// skills/rollout/scripts/test/record-delivery.test.mjs — a two-page delivery on a local server is recorded in one
// command; a page that is not live, not checked, failed its check or was changed since is named. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as gateAll from '../../../replica/scripts/gate-all.mjs';
import { compareHosts, gaps, headPictures, imageRow, plain, siteOf, socialFault, socialPictures } from '../record-delivery.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'record-delivery.mjs'); let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message}`); } };
const doc = (t) => `<!doctype html><html lang="en"><head><title>${t} of the example site</title><meta name="description" content="A page about ${t} with a description that is long enough to be useful to a reader."></head><body><header></header><main><div><h1>${t}</h1><p>Text of ${t}.</p><div class="cards"><div><div>one</div></div></div></div></main><footer></footer></body></html>`;

await check('siteOf: branch, site and org from the live host', () => {
  assert.deepEqual(siteOf('https://main--my-site--acme.aem.live'), { ref: 'main', site: 'my-site', org: 'acme' }); assert.equal(siteOf('http://localhost:3000'), null);
});
await check('gaps: failed pages come first; a check at fewer widths or a looser bar is not done', () => {
  const pages = [{ slug: 'a', path: '/a', delivery: { status: 'verified' } }, { slug: 'b', path: '/b', delivery: { status: 'failed' } }];
  const checked = { _provenance: { threshold: 5 }, rows: [{ slug: 'a', path: '/a', unchecked: [2560] }, { slug: 'b', path: '/b', unchecked: [] }] };
  const l = gaps({ pages, checked, p1: 0, noDocument: ['c'] });
  assert.match(l[0], /^failed: 1 — \/b/); assert.match(l.join('\n'), /every width: 1 — \/a \(2560\)/); assert.match(l.join('\n'), /checked at 5 % instead of 1 %/);
  assert.deepEqual(gaps({ pages: pages.slice(0, 1), checked: { _provenance: { threshold: 1 }, rows: [{ slug: 'a', unchecked: [] }] }, p1: 0 }), []);
});
const P = 'https://main--s--o.aem.page'; const L = 'https://main--s--o.aem.live';
const hosts = (page, live) => async (u) => { const side = u.startsWith(P) ? page : live; const t = side[u.slice(P.length)] ?? side[u.slice(P.length).split('?')[0]]; return typeof t === 'string' ? { status: 200, text: t } : { status: t || 404, text: '' }; };
const html = (h, t = 'hello', nonce = 'AAA=') => `<link rel="canonical" href="${h}/a"><meta content="script-src 'nonce-${nonce}'"><script nonce="${nonce}" src="/scripts/aem.js"></script><p>${t}</p>`;
await check('two hosts: their names and one-time script code are no difference; a word is', async () => {
  assert.equal(plain(html(P, `see ${L}/b`), P, L), plain(html(L, 'see /b', 'B+/B'), P, L));
  const same = await compareHosts({ preview: P, live: L, docs: ['/a', '/a', '/draft'], get: hosts({ '/a': html(P) }, { '/a': html(L, 'hello', 'BBB=') }) }); assert.deepEqual(same, { gaps: [], notes: [] });
  const other = await compareHosts({ preview: P, live: L, docs: ['/a', '/nav', '/b'], get: hosts({ '/a': html(P, 'new'), '/nav': 'menu', '/b': 'b' }, { '/a': html(L, 'old'), '/b': 401 }) });
  assert.deepEqual(other.gaps, ['not on both hosts, publish: 2 — /nav (preview 200, live 404), /b (preview 200, live 401)', 'the live host has another version than the one judged, publish again: 1 — /a']);
});
await check('the pictures named in a page\'s head are opened on the preview host: a missing one and an error page are left; an empty tag names none', async () => {
  const head = (...m) => `<html><head>${m.map((u) => `<meta property="og:image" content="${u}"><meta name="twitter:image" content="${u}">`).join('')}<link rel="icon" href="/favicon.ico"></head><body><meta property="og:image" content="/in-the-text.png"></body></html>`;
  assert.deepEqual(headPictures(head('https://www.example.org/media_1.png?width=1200&#x26;format=pjpg', `${L}/icons/a.png`, 'https://cdn.test/x.png', ''), `${P}/a`), [`${P}/media_1.png?width=1200&format=pjpg`, `${P}/icons/a.png`, 'https://cdn.test/x.png', `${P}/favicon.ico`]);
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1]); const files = { '/media_1.png': png, '/media_2.png': Buffer.from('<html><title>Busy</title></html>'), '/favicon.ico': Buffer.from([0, 0, 1, 0]) };
  const side = { '/a': head('/media_1.png?w=1'), '/b': head('/media_2.png?w=1'), '/c': head('/default-meta-image.png'), '/d': head(''), '/nav': head('/default-meta-image.png') };
  const r = await compareHosts({ preview: P, live: L, docs: Object.keys(side), pages: ['/a', '/b', '/c', '/d'], get: hosts(side, side), bytes: async (u) => { const b = files[new URL(u).pathname]; return b ? { status: 200, body: b } : { status: 404 }; } });
  assert.deepEqual(r.gaps.map((g) => g.split(' — ')[0]), ['a picture named in the head is none: 2']); assert.match(r.gaps[0], /\/media_2\.png on \/b \(a text, not a picture: Busy\)/); assert.match(r.gaps[0], /\/default-meta-image\.png on \/c \(404\)/);
});
await check('social picture: named and there, named and missing, named while ours would take the first picture of the page, none named with an empty row, none named without it', () => {
  const page = (row, body = '<p>Hi</p>') => `<main><div>${body}</div><div><div class="metadata"><div><div>Title</div><div>A</div></div>${row}</div></div></main>`;
  const pic = '<div><div>Image</div><div><picture><img src="https://content.test/a.png" alt=""></picture></div></div>'; const empty = '<div><div><p>Image</p></div><div></div></div>';
  assert.equal(socialFault(true, page(pic)), null); assert.match(socialFault(true, page('')), /names one, the Image row is missing/); assert.match(socialFault(true, page(empty)), /is empty/);
  const first = '<div class="cards"><div><div>Image</div><div><img src="/first.png"></div></div></div>'; assert.match(socialFault(true, page('', first)), /is missing/); // a block's own row is no metadata
  assert.equal(socialFault(false, page(empty)), null); assert.match(socialFault(false, page('')), /names none, the Image row is missing/); assert.match(socialFault(false, page(pic)), /holds one/);
  assert.equal(imageRow(page('<div><div>Image</div><div><a href="https://a.test/x.png">https://a.test/x.png</a></div></div>')), 'picture'); assert.equal(imageRow('<main></main>'), null);
  const cwd = mkdtempSync(join(tmpdir(), 'social-')); const put = (f, t) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), t); };
  put('c/index.html', page('')); put('c/a.html', page(pic)); put('c/b.html', page(pic)); put('c/t.html', page(empty)); put('c/new.html', page('')); const og = (image) => JSON.stringify({ og: { image } });
  put('p/home.json', og('https://x.test/i.png')); put('p/a.json', og('https://x.test/i.png')); put('p/b.json', og(null)); put('p/b.html', '<meta property="og:image" data-next-head=""><meta name="twitter:image" data-x="">');
  put('p/t.json', og(null)); put('p/t.html', '<meta content="https://x.test/t.png" name="twitter:image">');
  const r = socialPictures([{ slug: 'home', path: '/' }, { slug: 'a', path: '/a' }, { slug: 'b', path: '/b' }, { slug: 't', path: '/t' }, { slug: 'new', path: '/new' }, { slug: 'none', path: '/none' }], { content: join(cwd, 'c'), captured: join(cwd, 'p') });
  assert.deepEqual(r.gaps, ['social picture (the original names one, the Image row is missing): 1 — /', 'social picture (the original names none, the Image row holds one): 1 — /b', 'social picture (the original names one, the Image row is empty): 1 — /t']);
  assert.match(r.notes[0], /the picture itself was not/); assert.match(r.notes[1], /no captured page .*: 1 — \/new/); rmSync(cwd, { recursive: true, force: true });
});
await check('an index: the order and the time of a row are no difference; an old copy in the cache is a note, a missing entry a gap', async () => {
  const ix = (...rows) => JSON.stringify({ total: rows.length, data: rows.map((path, i) => ({ path, lastModified: `${i}` })) }); const go = (live, page = { '/i.json': ix('/x', '/y') }) => compareHosts({ preview: P, live: L, docs: [], indexes: ['/i.json'], get: hosts(page, live) });
  assert.deepEqual(await go({ '/i.json': ix('/y', '/x') }), { gaps: [], notes: [] });
  assert.deepEqual((await go({ '/i.json': ix('/x') })).gaps, ['index differs on the live host: 1 — /i.json']);
  const fresh = hosts({ '/i.json': ix('/x', '/y') }, { '/i.json': ix('/x') }); const r = await compareHosts({ preview: P, live: L, docs: [], indexes: ['/i.json'], get: (u) => (u.includes('?limit=') ? fresh(`${P}/i.json`) : fresh(u)) });
  assert.deepEqual(r.gaps, []); assert.match(r.notes[0], /older in the live host's cache/);
  assert.match((await go({})).gaps[0], /index differs.*live 404/);
});
await check('redirects have to work on the live host; an old code file in its cache is a note, code that was not pushed a gap', async () => {
  const get = hosts({ '/redirects.json': JSON.stringify({ data: [{ Source: '/old', Destination: '/a' }, { Source: '/gone', Destination: '/a' }] }) }, { '/old': 301 });
  const r = await compareHosts({ preview: P, live: L, docs: [], late: new Map([['styles/styles.css', { newer: true, why: '' }], ['blocks/x/x.js', { newer: false, why: 'older than the one here: pushed?' }]]), get });
  assert.deepEqual(r.gaps, ['redirect does not work on the live host: 1 — /gone (404)', 'code is not what is here, push: 1 — blocks/x/x.js (older than the one here: pushed?)']);
  assert.match(r.notes[0], /1 code file\(s\) are older in the live host's cache, .*styles\/styles\.css/);
});
await check('records what is live and checked, and names what is left', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'record-delivery-')); const live = new Set(['/a']);
  const server = createServer((q, r) => { const p = q.url.split('?')[0]; r.statusCode = live.has(p) ? 200 : 404; r.setHeader('content-type', 'text/html'); r.end(live.has(p) ? doc(p.slice(1)) : 'none'); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); }); const host = `http://127.0.0.1:${server.address().port}`;
  const run = (...more) => new Promise((res) => { const c = spawn(process.execPath, [SCRIPT, '--source', 'https://x.test/', '--live', host, ...more], { cwd }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
  const status = () => Object.fromEntries(JSON.parse(readFileSync(join(cwd, 'stardust/rollout/coverage/pages.json'), 'utf8')).pages.map((p) => [p.slug, p.delivery.status]));
  const put = (f, t) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), t); };
  const verdict = (rows) => { // as a check leaves it: every pass with the document and the code it was given for
    const at = new Date().toISOString(); const inputs = gateAll.localInputs({ root: cwd });
    put('stardust/replica/gates/check/summary.json', JSON.stringify({ rows: rows.map((r) => {
      put(`stardust/replica/gates/all-360/${r.slug}/pixel.json`, JSON.stringify({ capturesDropped: { at, key: gateAll.inputEntries(inputs({ slug: r.slug, liveUrl: `${host}/${r.slug}` })) } }));
      return { ...r, liveUrl: `${host}/${r.slug}`, widths: { 360: { pass: r.pass, measuredAt: at, doc: gateAll.digest(readFileSync(join(cwd, `content/${r.slug}.html`), 'utf8')) } } };
    }) }));
  };
  const row = (slug, pass) => ({ slug, path: `/${slug}`, pass, pct: pass ? 0.2 : 4, reasons: pass ? [] : ['360: pixel 4% > 1%'], failing: pass ? [] : ['quick-check'] });
  for (const d of ['content', 'blocks/cards', 'stardust']) mkdirSync(join(cwd, d), { recursive: true });
  put('styles/styles.css', 'body{}'); put('blocks/cards/cards.js', ''); put('blocks/other/other.css', 'i{}'); put('content/fragments/note.html', '<p>note</p>');
  for (const n of ['a', 'b']) writeFileSync(join(cwd, `content/${n}.html`), doc(n));
  writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ pages: ['a', 'b', 'c'].map((slug) => ({ slug, type: 't', url: `https://x.test/${slug}` })) }));
  try {
    verdict([row('a', true)]); let r = await run();
    assert.equal(r.code, 2, r.out); assert.deepEqual(status(), { a: 'verified', b: 'pending' }, r.out);
    assert.match(r.out, /no document: 1 — c/); assert.match(r.out, /not live: 1 — \/b/); assert.match(r.out, /not checked: 1 — \/b/);
    live.add('/b'); verdict([row('a', true), row('b', false)]); r = await run(); assert.equal(status().b, 'failed', r.out); assert.match(r.out, /failed: 1 — \/b/);
    verdict([row('a', true), row('b', true)]); r = await run(); assert.deepEqual(status(), { a: 'verified', b: 'verified' }, r.out);
    assert.equal(JSON.parse(readFileSync(join(cwd, 'stardust/rollout/optimize/scorecard.json'), 'utf8')).current.severity.P1, 0, r.out);
    assert.match(r.out, /note — the live host was not compared: no --preview/); assert.deepEqual(r.out.match(/^left — .*$/gm), ['left — no document: 1 — c'], r.out);
    const barred = (slug) => put('stardust/replica/live-stopped/x.test.json', JSON.stringify({ phase: 'slow', refusals: [{ url: `https://x.test/${slug}`, marker: 'HTTP 403', at: '2027-01-01T03:00:00.000Z', own: true, sure: true }] })); // the live site gives it to nobody
    barred('c'); r = await run(); assert.equal(r.code, 0, r.out); assert.equal(r.out.match(/^left — /gm), null, r.out); assert.match(r.out, /2 of 2 page\(s\) verified on \S+, 1 refused by the live site/); assert.deepEqual(JSON.parse(readFileSync(join(cwd, 'stardust/rollout/left.json'), 'utf8')).refused, ['c']);
    barred('a'); r = await run(); assert.match(r.out, /^left — no document: 1 — c$/m); assert.doesNotMatch(r.out, /refused by the live site/, 'captured and passed before it was refused'); rmSync(join(cwd, 'stardust/replica/live-stopped'), { recursive: true });
    // changed after the last check: named without another check. The records' own copies and lists, and a block no page has, are no change
    const since = async (f, t) => { const was = readFileSync(join(cwd, f), 'utf8'); put(f, t); const x = await run(); put(f, was); return (/changed since it was checked[^\n]*: (\d+ — .*)/.exec(x.out) || [])[1]; };
    assert.equal(await since('blocks/other/other.css', 'i{color:red}'), undefined); assert.equal(await since('styles/styles.css', 'body{margin:0}'), '2 — /a, /b');
    assert.equal(await since('blocks/cards/cards.js', '//'), '2 — /a, /b'); assert.equal(await since('content/fragments/note.html', '<p>new</p>'), '2 — /a, /b'); assert.equal(await since('content/b.html', doc('b2')), '1 — /b');
    const pre = createServer((q, x) => { const p = q.url.split('?')[0]; const css = p.startsWith('/blocks/'); x.statusCode = live.has(p) || css ? 200 : 404; x.end(css ? 'a{}' : live.has(p) ? doc(p === '/b' ? 'b, reworded,' : p.slice(1)) : 'none'); });
    await new Promise((ok) => { pre.listen(0, '127.0.0.1', ok); }); put('blocks/cards/cards.css', 'a{}'); for (const f of ['styles/styles.css', 'blocks/cards/cards.js', 'blocks/other/other.css']) rmSync(join(cwd, f)); put('styles/styles.css', 'a{}'); verdict([row('a', true), row('b', true)]);
    try { r = await run('--preview', `http://127.0.0.1:${pre.address().port}`); } finally { pre.close(); }
    assert.equal(r.code, 2, r.out); assert.match(r.out, /another version than the one judged, publish again: 1 — \/b/); assert.match(r.out, /push: 2 — blocks\/cards\/cards\.css \(answers 404\), styles/); assert.doesNotMatch(r.out, /publish again: .*\/a/);
  } finally { server.close(); rmSync(cwd, { recursive: true, force: true }); }
});
console.log(failed ? `\nrecord-delivery: ${failed} check(s) failed` : '\nrecord-delivery: all checks passed'); process.exit(failed ? 1 : 0);
