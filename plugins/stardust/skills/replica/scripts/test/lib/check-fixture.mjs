/**
 * A small site for the tests of check-once.mjs that need a real Chrome: a live host, a build host that serves the project's own style
 * file, and a project between them. siteFixture({ slugs, body(slug, side), css, files: { name: Buffer }, code: { path: text }, width }) → { run, record, steps, get, put, page, loads, check, end }, or null.
 * code = scripts and fragments (nav.plain.html) both hosts serve, ours from the project's own file; loads[side] = how often a page was asked for, asked = each time: { side, page, at }
 * (buildHost, liveHost = another address for ours, for the live side; head(slug, side, host) = more for its head; canonical(slug, side, host) = the host its canonical names; status(slug, side) = what a page answers with; waits = { path: ms } our host takes for a file of `code`, slow = the live one for one of `files`: asked has the moment it is given, side: 'file'). null where playwright is not installed.
 */
import { spawn } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..'); const G = 'stardust/replica/gates/check';
export async function siteFixture(name, { slugs, body, css, env = {}, files = {}, code = {}, width = 360, buildHost = '127.0.0.1', liveHost = '127.0.0.1', status = () => 200, waits = {}, head = () => '', headers = () => ({}), canonical = (p, side, host) => host, slow = {} }) {
  let modules; try { modules = dirname(dirname(createRequire(import.meta.url).resolve('playwright/package.json'))); createRequire(import.meta.url).resolve('pixelmatch'); } catch { console.log(`skip  ${name} (playwright or pixelmatch not importable from the scripts dir)`); return null; }
  const cwd = mkdtempSync(join(tmpdir(), `${name}-`)); let failed = 0; const hosts = []; const loads = { live: 0, build: 0 }; const asked = []; const local = (p) => (p.endsWith('.plain.html') ? `content/${p.replace('.plain.html', '.html')}` : p);
  const put = (f, t) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), t); }; const get = (f) => readFileSync(join(cwd, f), 'utf8');
  const serve = (side, styles, at = '127.0.0.1') => new Promise((ok) => {
    const srv = createServer((q, r) => {
      const p = q.url.split('?')[0].slice(1); for (const [k, v] of Object.entries(headers(p, side))) r.setHeader(k, v); if (p === 'never.png') return; // never answered
      if (p === 'styles/styles.css') { r.setHeader('content-type', 'text/css'); r.end(styles()); return; }
      if (files[p]) { r.setHeader('content-type', 'video/webm'); r.setHeader('content-length', files[p].length); if (side === 'live' && slow[p]) setTimeout(() => { asked.push({ side: 'file', page: p, at: Date.now() }); r.end(files[p]); }, slow[p]); else r.end(files[p]); return; }
      if (code[p] !== undefined) { r.setHeader('content-type', p.endsWith('.js') ? 'text/javascript' : 'text/html'); const say = () => r.end(side === 'live' ? code[p] : get(local(p))); if (side === 'build' && waits[p]) setTimeout(say, waits[p]); else say(); return; }
      r.setHeader('content-type', 'text/html'); if (!slugs.includes(p)) { r.statusCode = 404; r.end('none'); return; } loads[side] += 1; asked.push({ side, page: p, at: Date.now() }); r.statusCode = status(p, side);
      r.end(`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><link rel="canonical" href="http://${canonical(p, side, q.headers.host)}/${p}"><link rel="stylesheet" href="/styles/styles.css">${head(p, side, q.headers.host)}</head><body class="${side} ${p}">${body(p, side)}</body></html>`);
    });
    hosts.push(srv); srv.listen(0, at, () => ok(`http://${at}:${srv.address().port}`));
  });
  put('styles/styles.css', css); for (const [p, t] of Object.entries(code)) put(local(p), t); const live = await serve('live', () => css, liveHost); const page = await serve('build', () => get('styles/styles.css'), buildHost);
  mkdirSync(join(cwd, 'stardust/scripts'), { recursive: true }); symlinkSync(modules, join(cwd, 'node_modules'));
  for (const k of ['replica', 'stardust', 'diff', 'dynamics', 'rollout', 'deploy', 'extract']) cpSync(join(SKILLS, k, 'scripts'), join(cwd, 'stardust/scripts', k), { recursive: true, filter: (f) => !/\/test$/.test(f) });
  for (const p of slugs) put(`content/${p}.html`, `<main><div>${p}</div></main>`);
  put('stardust/state.json', JSON.stringify({ site: { originUrl: live }, pages: slugs.map((slug) => ({ slug, url: `${live}/${slug}`, title: slug, type: slug, status: 'extracted' })) }));
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: slugs.map((slug) => ({ slug, path: `/${slug}`, title: slug, templateId: slug, source: { sourceUrl: `${live}/${slug}` }, delivery: { status: 'deployed', deployedUrl: `${page}/${slug}` } })) }));
  put('stardust/dynamics/parity.json', '{ "features": [] }'); // a site without dynamic features: said, not left open
  const running = new Set(); const go = (args) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/check-once.mjs', ...args], { cwd, env: { ...process.env, STARDUST_SERVED_WAIT_MS: '0', STARDUST_DIRECT: '1', ...env } }); running.add(c); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => { running.delete(c); ok({ code, out }); }); });
  return {
    put, get, page, loads, asked, cwd, freeze: (...args) => go(['freeze', '--widths', String(width), ...args]), cmd: (...args) => go(args), run: (...args) => go(['--eds-host', page, '--no-detail', '--widths', String(width), ...args]),
    file: (slug) => JSON.parse(get(`${G}/pages/${slug}.json`)), record: (slug) => JSON.parse(get(`${G}/pages/${slug}.json`)).widths[width], steps: (step) => get(`${G}/log.jsonl`).trim().split('\n').map((x) => JSON.parse(x)).filter((x) => x.step === step),
    check: async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1800)}`); } },
    // a check that is still running is ended first: in a folder that is gone, node's own mkdir never returns
    end: async () => { await Promise.all([...running].map((c) => new Promise((ok) => { const t = setTimeout(() => c.kill('SIGKILL'), 8000); c.once('close', () => { clearTimeout(t); ok(); }); c.kill('SIGTERM'); }))); for (const h of hosts) { h.closeAllConnections(); h.close(); } rmSync(cwd, { recursive: true, force: true }); console.log(failed ? `\n${name}: ${failed} check(s) failed` : `\n${name}: all checks passed`); process.exit(failed ? 1 : 0); },
  };
}
