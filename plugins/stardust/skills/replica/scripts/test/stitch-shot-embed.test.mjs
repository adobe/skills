#!/usr/bin/env node
// Another company's embed is a plain area in the picture and an address in the record; an own-origin frame is pictured as it is, and
// the snapshot read after the picture still holds the page's own attributes.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..'); const exec = promisify(execFile);
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.message).split('\n').join('\n  ')}`); } };
let PNG = null;
try { await import('playwright'); ({ PNG } = await import('pngjs')); } catch { console.log('skip  stitch-shot embed checks (playwright or pngjs not importable here)'); }

if (PNG) {
  const scratch = mkdtempSync(join(tmpdir(), 'stitch-shot-embed-')); let port; let other;
  const red = '<!doctype html><body style="margin:0;background:#f00">';
  const page = (src, w = 300) => `<!doctype html><meta charset="utf-8"><style>body{margin:0;font:16px sans-serif}iframe{display:block;width:${w}px;height:200px;border:0}</style><h1>Page</h1><div style="height:900px">Text</div><iframe loading="lazy" title="T" src="${src}"></iframe><p>End of the page</p>`;
  const fixed = (id, css) => `<div style="position:fixed;bottom:14px;width:300px;height:60px;${css}"><iframe title="${id}" style="width:300px;height:100%" src="${other}/form?id=${id}"></iframe></div>`;
  const serve = (routes) => new Promise((done) => { const s = createServer((q, r) => { const f = routes[q.url.split('?')[0]]; r.writeHead(f ? 200 : 404, { 'content-type': 'text/html; charset=utf-8' }); r.end(f ? f() : ''); }); s.listen(0, '127.0.0.1', () => done(s)); });
  const b = await serve({ '/form': () => red }); other = `http://127.0.0.1:${b.address().port}`;
  const a = await serve({ '/other': () => page(`${other}/form?id=12345678`), '/tiny': () => page(`${other}/form`, 40), '/own': () => page('/form'), '/edge': () => `${page(`${other}/form?id=1`)}${fixed('edge', 'right:-230px')}${fixed('gone', 'right:0;visibility:hidden')}${fixed('chat', 'right:0')}${fixed('film', 'right:0;height:300px;opacity:0')}`, '/form': () => red }); port = a.address().port;
  const count = (file, [R, G, B]) => { const { data } = PNG.sync.read(readFileSync(file)); let n = 0; for (let i = 0; i < data.length; i += 4) if (Math.abs(data[i] - R) + Math.abs(data[i + 1] - G) + Math.abs(data[i + 2] - B) < 9) n += 1; return n; };
  const shoot = async (name) => { const d = join(scratch, name); await exec(process.execPath, [join(DIR, 'reference.mjs'), 'freeze', `http://127.0.0.1:${port}/${name}`, d, '--width', '360', '--captures', '1']); return { png: join(d, 'baseline.png'), base: JSON.parse(readFileSync(join(d, 'baseline.json'), 'utf8')), snap: readFileSync(join(d, 'live-snapshot.json'), 'utf8') }; };
  const [o, own, tiny, edge] = await Promise.all(['other', 'own', 'tiny', 'edge'].map(shoot));
  await check('another origin: a plain area of the same size, and its address in the reference', () => { assert.equal(count(o.png, [255, 0, 0]), 0); assert.ok(count(o.png, [138, 127, 150]) >= 59000); assert.deepEqual(o.base.embeds, [{ src: `${other}/form?id=12345678` }]); });
  await check('the snapshot still has the address the page wrote', () => { assert.ok(o.snap.includes(`${other}/form?id=12345678`)); assert.ok(!o.snap.includes('about:blank')); });
  await check('an own-origin frame is pictured, a tiny one is ignored', () => { assert.ok(count(own.png, [255, 0, 0]) >= 59000); assert.deepEqual([own.base.embeds, tiny.base.embeds], [undefined, undefined]); });
  await check('a badge fixed to the edge, or hidden, is marked; a chat box in the window and a film in a hidden dialog are not', () => { assert.deepEqual(edge.base.embeds.map((e) => `${e.src.split('=')[1]}${e.aside ? ' aside' : ''}`), ['1', 'edge aside', 'gone aside', 'chat', 'film']); });
  a.close(); b.close(); rmSync(scratch, { recursive: true, force: true });
}
process.exit(failed ? 1 : 0);
