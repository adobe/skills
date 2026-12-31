#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * photo-sums.mjs through check-once.mjs freeze, with a real Chrome: the live record has a checksum of the bytes of each photo, also of one from another host, one that redirects and one of a style sheet; an address that
 * answers with another file is told from one that answers with the same. Nothing is asked for twice, and drawings and counting pixels are not in it.
 *   node test/photo-sums.test.mjs
 */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createServer } from 'node:http';
import { watchPhotos } from '../photo-sums.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const sum = (b) => createHash('sha256').update(b).digest('hex').slice(0, 16); const none = await watchPhotos({ context: () => ({ newCDPSession: async () => { throw new Error('no protocol'); } }) }); assert.equal(await none(), null, 'no protocol: nothing is known, and no error');
{ // a body that never comes holds nobody up, one that is gone is left out
  const on = {}; const cdp = { on: (k, f) => { on[k.split('.')[1]] = f; }, send: async (k, a) => { if (!a) return {}; if (a.requestId === 'gone') throw new Error('No resource'); if (a.requestId === 'never') return new Promise(() => {}); return { body: Buffer.alloc(300, 'a').toString('base64'), base64Encoded: true }; } };
  const take = await watchPhotos({ context: () => ({ newCDPSession: async () => cdp }) }); for (const id of ['gone', 'never', 'here']) { on.requestWillBeSent({ type: 'Image', requestId: id, request: { url: `https://a.example/${id} 1.jpg` } }); on.responseReceived({ requestId: id, response: { status: 200, mimeType: 'image/jpeg' } }); on.loadingFinished({ requestId: id }); }
  const from = Date.now(); assert.deepEqual(await take(100), [`${sum(Buffer.alloc(300, 'a'))} 300 https://a.example/here 1.jpg`]); assert.ok(Date.now() - from < 1500);
}
let PNG; try { ({ PNG } = await import('pngjs')); } catch { console.log('skip  photo-sums (pngjs not importable)'); process.exit(0); }
const photo = (n) => { const p = new PNG({ width: 40, height: 30 }); for (let i = 0; i < p.data.length; i += 1) p.data[i] = i % 4 === 3 ? 255 : (i * n * 7919) % 251; return PNG.sync.write(p); }; const [A, B, C, D] = [1, 2, 3, 4].map(photo); const dot = PNG.sync.write(new PNG({ width: 1, height: 1 })); assert.ok(A.length > 200 && dot.length < 200);
const asked = {}; const files = createServer((q, r) => {
  asked[q.url] = (asked[q.url] || 0) + 1; if (q.url === '/old.png') { r.writeHead(302, { location: '/new.png' }); r.end(); return; }
  const [type, body] = { '/a.png': ['image/png', A], '/new.png': ['image/png', B], '/turns.png': ['image/png', asked['/turns.png'] % 2 ? C : D], '/back.png': ['image/png', D], '/dot.png': ['image/png', dot], '/line.svg': ['image/svg+xml', `<svg xmlns="http://www.w3.org/2000/svg" width="40" height="30"><!--${'x'.repeat(300)}--><path d="M0 0h40v30z"/></svg>`] }[q.url] || ['text/html', 'none'];
  r.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' }); r.end(body);
});
await new Promise((ok) => { files.listen(0, '127.0.0.1', ok); }); const at = `http://localhost:${files.address().port}`;
const t = await siteFixture('photo-sums', { slugs: ['one', 'two', 'bare'], css: `body{margin:0;font:16px/24px sans-serif}.back{height:60px;background:url(${at}/back.png)}img{width:40px;height:30px}\n`,
  body: (p) => `<main><h1>Page ${p}</h1>${p === 'bare' ? '' : `<div class="back"></div>${['a.png', 'old.png', 'turns.png', 'dot.png', 'line.svg'].map((f) => `<img src="${at}/${f}" alt="${f}">`).join('')}`}</main>` });
if (!t) process.exit(0);
const r = await t.freeze(); const of = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`)).photos; const row = (f, b) => `${sum(b)} ${b.length} ${at}/${f}`;
await t.check('each photo is there with the sum of its bytes, under the address the page wrote; no drawing and no counting pixel', () => { assert.equal(r.code, 0, r.out); const rows = of('one'); assert.deepEqual(rows.filter((x) => !/turns/.test(x)), [row('a.png', A), row('back.png', D), row('old.png', B)]); assert.deepEqual(of('bare'), []); });
await t.check('an address that answers with another file has another sum, all others the same', () => { const [x, y] = [of('one'), of('two')]; assert.equal(x.length, 4); assert.deepEqual(x.filter((l) => !y.includes(l)).length, 1); assert.deepEqual([...x, ...y].filter((l) => /turns/.test(l)).sort(), [row('turns.png', C), row('turns.png', D)].sort()); });
await t.check('nothing is asked for a second time', () => { assert.equal(t.loads.live, 3); for (const f of ['a.png', 'old.png', 'new.png', 'turns.png', 'back.png']) assert.equal(asked[`/${f}`], 2, f); });
files.closeAllConnections(); files.close(); await t.end();
