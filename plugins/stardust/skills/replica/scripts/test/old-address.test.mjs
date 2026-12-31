#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** What still leads to the old site: a made-up project, files only.   node test/old-address.test.mjs */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { addressesOf, oldAddresses, oldAddressFile, oldAddressLine, pagesMoved, redirected } from '../old-address.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1200)}`); } };
const root = mkdtempSync(join(tmpdir(), 'old-address-')); const put = (f, t) => { mkdirSync(dirname(join(root, f)), { recursive: true }); writeFileSync(join(root, f), typeof t === 'string' ? t : JSON.stringify(t)); };
const source = 'https://www.old.test/'; const list = () => oldAddresses({ source, root }); const kinds = () => Object.fromEntries(list().map((e) => [e.path, e.kind]));

check('only the host itself, with or without www; not another subdomain, not a longer name', () => {
  assert.deepEqual(addressesOf('https://old.test/a "https://www.old.test/b?x=1&amp;q=2#c" http://old.test https://api.old.test/d https://old.test.evil/e https://old.test:81/f https://not-old.test/g', 'www.old.test').map((a) => a.path + a.query), ['/a', '/b?x=1&q=2', '/']);
});
check('a document, a redirect and a file of the repository answer; .html and a slash at the end are other addresses', () => {
  put('content/index.html', '<a href="https://www.old.test/">home</a>'); put('content/a.html', ['/a', '/a/', '/a.html', '/b/', '/moved', '/icons/x.svg', '/icons/y.svg'].map((p) => `<a href="https://old.test${p}">x</a>`).join('')); put('content/b/index.html', '');
  put('content/redirects.json', { data: [{ Source: '/moved', Destination: '/a' }] }); put('icons/x.svg', '<svg/>');
  assert.deepEqual(kinds(), { '/icons/y.svg': 'file', '/a.html': 'page', '/a/': 'page' });
});
check('code, menu, pages, lists: each address once, where a visitor uses it first', () => {
  put('content/a.html', '<a href="https://old.test/team">x</a><a href="https://old.test/blog/search?query=a">x</a><a href="https://old.test/google-search-console">x</a>'); put('content/nav.html', '<a href="https://old.test/team">x</a>'); put('content/posts.json', { data: [{ path: 'https://old.test/post' }, { path: '/by-path' }] });
  put('blocks/form/form.js', "// see https://old.test/comment\n/* https://old.test/other */\nconst a = 'https://old.test/thanks'; const b = `https://old.test/list/${n}`;"); put('scripts/aem.js', "'https://old.test/never'");
  assert.deepEqual(kinds(), { '/blog/search': 'use', '/list/': 'use', '/thanks': 'use', '/team': 'chrome', '/google-search-console': 'page', '/post': 'list' });
});
check('one line with the counts, search first; the list in full; nothing when nothing leads back', () => {
  const line = oldAddressLine(list(), source, 'moves.md'); assert.match(line, /^before www\.old\.test points to the new site: 6 addresses .*search, forms and code 3 \(\/blog\/search, .*menu and footer 1 \(\/team\).*The list: moves\.md$/); assert.equal(line.split('\n').length, 1);
  assert.match(oldAddressFile(list(), source), /## Menu and footer: 1\n\n\| Address \| Where \|\n\|---\|---\|\n\| \/team \| content\/a\.html, content\/nav\.html \|/); assert.equal(oldAddressLine([], source, 'x'), '');
});
check('a page whose own address is another one here: named once, a "%" for the CDN; not when a row has it, nor without a document', () => {
  const ours = { '/': null, '/a': '/a', '/b.html': '/b', '/c/': '/c', '/D_e': '/d-e', '/f/': '/f/', '/caf%C3%A9': '/cafe', '/later.html': null };
  const pages = [...Object.keys(ours), '/b.html'].map((p) => ({ url: `https://www.old.test${p}` })); const go = (has) => pagesMoved([...pages, { url: null }], (u) => ours[new URL(u).pathname], has);
  assert.deepEqual(go(), { rows: [['/b.html', '/b'], ['/c/', '/c'], ['/D_e', '/d-e']], cdn: [['/caf%C3%A9', '/cafe']] }); assert.deepEqual(go(new Set(['/b.html', '/c/'])).rows, [['/D_e', '/d-e']]); assert.deepEqual(pagesMoved(undefined, () => '/x'), { rows: [], cdn: [] });
});
await (async () => {
  put('redirects.tsv', 'source\ttarget\n/g.html\t/g\n'); put('content/redirects.json', { data: [{ source: '/c/', destination: '/c' }] }); const files = { tsv: join(root, 'redirects.tsv'), json: join(root, 'content/redirects.json') };
  const says = async (ask, f = files) => [...await redirected('https://build.test', { ...f, ask })].filter((x) => x.startsWith('/')); const answer = (status, body) => async () => ({ status, ok: status === 200, json: async () => body });
  const got = { sheet: await says(answer(200, { data: [{ Source: '/b.html', Destination: '/b' }] })), none: await says(answer(404)), down: await says(answer(503)), away: await says(async () => { throw new Error('no network'); }), empty: await says(answer(503), { tsv: join(root, 'x'), json: join(root, 'x') }) };
  check('redirected: the published sheet decides, no sheet is no redirect; without an answer the lists here', () => assert.deepEqual(got, { sheet: ['/b.html'], none: [], down: ['/g.html', '/c/'], away: ['/g.html', '/c/'], empty: [] }));
})();
rmSync(root, { recursive: true, force: true }); process.exit(failed ? 1 : 0);
