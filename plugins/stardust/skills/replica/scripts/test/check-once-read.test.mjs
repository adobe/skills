#!/usr/bin/env node
/**
 * check-once.mjs reads a page of the build: a page that never gets done is stopped, tried once more and reported, and the others are
 * judged. Real Chrome, local servers. Run: node check-once-read.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); let modules = null;
try { modules = dirname(dirname(createRequire(import.meta.url).resolve('playwright/package.json'))); createRequire(import.meta.url).resolve('pixelmatch'); } catch { modules = null; }
if (!modules) { console.log('skip  check-once read (playwright or pixelmatch not importable from the scripts dir)'); process.exit(0); }

const cwd = mkdtempSync(join(tmpdir(), 'check-once-read-')); let failed = 0; const G = 'stardust/replica/gates/check';
const put = (f, t) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), t); };
const get = (f) => readFileSync(join(cwd, f), 'utf8');
const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box;background:#e8eef7}\n';
const text = { plain: 'A page without anything special', stuck: 'A page that waits for a picture for ever', loop: 'A page with a script that never ends' }; const slugs = Object.keys(text);
const doc = (slug, h, more) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><link rel="canonical" href="http://${h}/${slug}"><link rel="stylesheet" href="/styles/styles.css"></head><body><main><section><p>${text[slug]}</p></section><section><p>Second part</p></section></main>${more}</body></html>`;
const serve = (css, more = () => '') => new Promise((ok) => {
  const srv = createServer((q, r) => { const p = q.url.split('?')[0].slice(1); if (p === 'never.png') return; if (p === 'styles/styles.css') { r.setHeader('content-type', 'text/css'); r.end(css()); return; } r.setHeader('content-type', 'text/html'); if (!text[p]) { r.statusCode = 404; r.end('none'); return; } r.end(doc(p, q.headers.host, more(p))); });
  srv.listen(0, '127.0.0.1', () => ok({ srv, host: `http://127.0.0.1:${srv.address().port}` }));
});
// the picture is not visible and the endless script starts only for a visitor who asked for reduced motion and scrolls: only reading hangs
const bad = { stuck: '<img src="/never.png" alt="" style="position:absolute;width:0;height:0">', loop: '<script>let n=0;addEventListener("scroll",()=>{n+=1;if(!window.__sdStill)for(;;);});</script>' };
const live = await serve(() => CSS); const page = await serve(() => get('styles/styles.css'), (p) => bad[p] || '');
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 1800)}`); } };
const run = (h, ...args) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/check-once.mjs', ...(h ? ['--eds-host', h.host, '--no-detail'] : ['freeze']), '--widths', '360', ...args], { cwd, env: { ...process.env, STARDUST_SERVED_WAIT_MS: '0', STARDUST_READ_LIMIT_MS: '6000' } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
const record = (slug) => JSON.parse(get(`${G}/pages/${slug}.json`)).widths[360]; const steps = () => get(`${G}/log.jsonl`).trim().split('\n').map((x) => JSON.parse(x));
try {
  mkdirSync(join(cwd, 'stardust/scripts'), { recursive: true }); symlinkSync(modules, join(cwd, 'node_modules'));
  for (const k of ['replica', 'stardust', 'diff', 'dynamics', 'rollout', 'deploy', 'extract']) cpSync(join(SKILLS, k, 'scripts'), join(cwd, 'stardust/scripts', k), { recursive: true, filter: (f) => !/\/test$/.test(f) });
  put('styles/styles.css', CSS); for (const p of slugs) put(`content/${p}.html`, `<main><div>${p}</div></main>`);
  put('stardust/state.json', JSON.stringify({ site: { originUrl: live.host }, pages: slugs.map((slug) => ({ slug, url: `${live.host}/${slug}`, title: slug, type: slug, status: 'extracted' })) }));
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: slugs.map((slug) => ({ slug, path: `/${slug}`, title: slug, templateId: slug, source: { sourceUrl: `${live.host}/${slug}` }, delivery: { status: 'deployed', deployedUrl: `${page.host}/${slug}` } })) }));
  let r = await run(null); assert.equal(r.code, 0, r.out);
  await check('a page that never finishes loading and one whose script never ends: each stopped, tried once more and reported; the other page is judged', async () => {
    r = await run(page); assert.equal(r.code, 2, r.out); assert.equal(record('plain').pass, true, r.out); assert.match(r.out, /check: 1 of 3 page/, r.out);
    for (const p of ['stuck', 'loop']) { const x = record(p); assert.equal(x.pass, false); assert.match(x.reasons.join(), /not read: the page was not done after 6 s, twice/); assert.equal(x.fails, undefined, 'no round is used up'); assert.deepEqual(steps().filter((s) => s.step === 'read stopped' && s.url.endsWith(p)).map((s) => s.try), [1, 2]); }
    const reads = steps().filter((s) => s.step === 'reads').at(-1); assert.equal(reads.n, 1); assert.equal(reads.stopped, 2);
  });
  await check('when the cause is gone the same command judges them', async () => {
    bad.stuck = ''; bad.loop = ''; r = await run(page); assert.equal(r.code, 0, r.out); assert.match(r.out, /3 of 3 page/, r.out);
  });
} catch (e) { failed += 1; console.log(`✗ setup\n  ${e.message.slice(0, 1800)}`); } finally { for (const h of [live, page]) { h.srv.closeAllConnections(); h.srv.close(); } rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\ncheck-once-read: ${failed} check(s) failed` : '\ncheck-once-read: all checks passed'); process.exit(failed ? 1 : 0);
