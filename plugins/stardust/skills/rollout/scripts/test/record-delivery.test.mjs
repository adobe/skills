#!/usr/bin/env node
// skills/rollout/scripts/test/record-delivery.test.mjs — a two-page delivery on a local server is recorded in one
// command; a page that is not live, not checked or failed its check is named. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gaps, siteOf } from '../record-delivery.mjs';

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
await check('records what is live and checked, and names what is left', async () => {
  const cwd = mkdtempSync(join(tmpdir(), 'record-delivery-')); const live = new Set(['/a']);
  const server = createServer((q, r) => { const p = q.url.split('?')[0]; r.statusCode = live.has(p) ? 200 : 404; r.setHeader('content-type', 'text/html'); r.end(live.has(p) ? doc(p.slice(1)) : 'none'); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); }); const host = `http://127.0.0.1:${server.address().port}`;
  const run = () => new Promise((res) => { const c = spawn(process.execPath, [SCRIPT, '--source', 'https://x.test/', '--live', host], { cwd }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => res({ code, out })); });
  const status = () => Object.fromEntries(JSON.parse(readFileSync(join(cwd, 'stardust/rollout/coverage/pages.json'), 'utf8')).pages.map((p) => [p.slug, p.delivery.status]));
  const verdict = (rows) => { mkdirSync(join(cwd, 'stardust/replica/gates/check'), { recursive: true }); writeFileSync(join(cwd, 'stardust/replica/gates/check/summary.json'), JSON.stringify({ rows })); };
  const row = (slug, pass) => ({ slug, path: `/${slug}`, pass, pct: pass ? 0.2 : 4, reasons: pass ? [] : ['360: pixel 4% > 1%'], failing: pass ? [] : ['quick-check'] });
  for (const d of ['content', 'blocks/cards', 'stardust']) mkdirSync(join(cwd, d), { recursive: true });
  for (const n of ['a', 'b']) writeFileSync(join(cwd, `content/${n}.html`), doc(n));
  writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ pages: ['a', 'b', 'c'].map((slug) => ({ slug, type: 't', url: `https://x.test/${slug}` })) }));
  try {
    verdict([row('a', true)]); let r = await run();
    assert.equal(r.code, 2, r.out); assert.deepEqual(status(), { a: 'verified', b: 'pending' }, r.out);
    assert.match(r.out, /no document: 1 — c/); assert.match(r.out, /not live: 1 — \/b/); assert.match(r.out, /not checked: 1 — \/b/);
    live.add('/b'); verdict([row('a', true), row('b', false)]); r = await run(); assert.equal(status().b, 'failed', r.out); assert.match(r.out, /failed: 1 — \/b/);
    verdict([row('a', true), row('b', true)]); r = await run(); assert.deepEqual(status(), { a: 'verified', b: 'verified' }, r.out);
    assert.equal(JSON.parse(readFileSync(join(cwd, 'stardust/rollout/optimize/scorecard.json'), 'utf8')).current.severity.P1, 0, r.out);
  } finally { server.close(); rmSync(cwd, { recursive: true, force: true }); }
});
console.log(failed ? `\nrecord-delivery: ${failed} check(s) failed` : '\nrecord-delivery: all checks passed'); process.exit(failed ? 1 : 0);
