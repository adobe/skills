/**
 * A small site for the tests of check-once.mjs that need a real Chrome: a live host, a build host that serves the project's own style
 * file, and a project between them. siteFixture({ slugs, body(slug, side), css, files: { name: Buffer } }) → { run, record, steps, get, put, page, check, end }, or null
 * where playwright is not installed.
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..'); const G = 'stardust/replica/gates/check';
export async function siteFixture(name, { slugs, body, css, env = {}, files = {} }) {
  let modules; try { modules = dirname(dirname(createRequire(import.meta.url).resolve('playwright/package.json'))); createRequire(import.meta.url).resolve('pixelmatch'); } catch { console.log(`skip  ${name} (playwright or pixelmatch not importable from the scripts dir)`); return null; }
  const cwd = mkdtempSync(join(tmpdir(), `${name}-`)); let failed = 0; const hosts = [];
  const put = (f, t) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), t); }; const get = (f) => readFileSync(join(cwd, f), 'utf8');
  const serve = (side, styles) => new Promise((ok) => {
    const srv = createServer((q, r) => {
      const p = q.url.split('?')[0].slice(1); if (p === 'never.png') return; // never answered
      if (p === 'styles/styles.css') { r.setHeader('content-type', 'text/css'); r.end(styles()); return; }
      if (files[p]) { r.setHeader('content-type', 'video/webm'); r.setHeader('content-length', files[p].length); r.end(files[p]); return; }
      r.setHeader('content-type', 'text/html'); if (!slugs.includes(p)) { r.statusCode = 404; r.end('none'); return; }
      r.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><link rel="canonical" href="http://${q.headers.host}/${p}"><link rel="stylesheet" href="/styles/styles.css"></head><body class="${side} ${p}">${body(p, side)}</body></html>`);
    });
    hosts.push(srv); srv.listen(0, '127.0.0.1', () => ok(`http://127.0.0.1:${srv.address().port}`));
  });
  put('styles/styles.css', css); const live = await serve('live', () => css); const page = await serve('build', () => get('styles/styles.css'));
  mkdirSync(join(cwd, 'stardust/scripts'), { recursive: true }); symlinkSync(modules, join(cwd, 'node_modules'));
  for (const k of ['replica', 'stardust', 'diff', 'dynamics', 'rollout', 'deploy', 'extract']) cpSync(join(SKILLS, k, 'scripts'), join(cwd, 'stardust/scripts', k), { recursive: true, filter: (f) => !/\/test$/.test(f) });
  for (const p of slugs) put(`content/${p}.html`, `<main><div>${p}</div></main>`);
  put('stardust/state.json', JSON.stringify({ site: { originUrl: live }, pages: slugs.map((slug) => ({ slug, url: `${live}/${slug}`, title: slug, type: slug, status: 'extracted' })) }));
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: slugs.map((slug) => ({ slug, path: `/${slug}`, title: slug, templateId: slug, source: { sourceUrl: `${live}/${slug}` }, delivery: { status: 'deployed', deployedUrl: `${page}/${slug}` } })) }));
  const go = (args) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/check-once.mjs', ...args], { cwd, env: { ...process.env, STARDUST_SERVED_WAIT_MS: '0', ...env } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
  return {
    put, get, page, freeze: () => go(['freeze', '--widths', '360']), run: (...args) => go(['--eds-host', page, '--no-detail', '--widths', '360', ...args]),
    file: (slug) => JSON.parse(get(`${G}/pages/${slug}.json`)), record: (slug) => JSON.parse(get(`${G}/pages/${slug}.json`)).widths[360], steps: (step) => get(`${G}/log.jsonl`).trim().split('\n').map((x) => JSON.parse(x)).filter((x) => x.step === step),
    check: async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1800)}`); } },
    end: () => { for (const h of hosts) { h.closeAllConnections(); h.close(); } rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\n${name}: ${failed} check(s) failed` : `\n${name}: all checks passed`); process.exit(failed ? 1 : 0); },
  };
}
