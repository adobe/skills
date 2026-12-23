#!/usr/bin/env node
// skills/rollout/scripts/test/crawl-to-seeder.test.mjs — the redirects of a real crawl, through migrate, into the seeder:
// crawl.mjs in a browser on a local site, migrate.mjs on what it captured, seed-redirects.mjs on both. Each row of
// redirects.tsv must lead to the page the source site sends that visitor to, at the URL of the file migrate wrote;
// a temporary or a client redirect is on the decisions list and in no row. No agent, no network.
// Needs playwright and a browser, resolved from the working directory; without playwright it says so and skips.
// Run: node plugins/stardust/skills/rollout/scripts/test/crawl-to-seeder.test.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadPlaywright } from '../../../stardust/scripts/browser.mjs';

try { await loadPlaywright(); } catch (e) {
  if (e.code !== 'PLAYWRIGHT_MISSING') throw e;
  console.log('- crawl-to-seeder: playwright not importable here — skipped (run it from a project with playwright installed)');
  process.exit(0);
}
const script = (path) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

// ---- the source site: each page's h1 is its own path, so a page says where a visitor landed ----
const page = (path, tail = '') => `<!doctype html><html lang="en"><head><title>${path}</title></head><body><main><section><h1>${path}</h1><p>${'Our products and services. '.repeat(40)}</p></section></main>${tail}</body></html>`;
const PAGES = ['/en/', '/about.html', '/team.html', '/team/', '/contact'];
const MOVES = {
  '/': [301, '/en/'], // a home page that moved
  '/old-about': [301, '/about.html'],
  '/old-contact': [308, '/contact'],
  '/old-team-page': [301, '/team.html'], // a leaf and a folder index at one path: two pages on EDS too
  '/old-team': [301, '/team/'],
  '/promo': [302, '/about.html'],
  '/old-campaign': [301, '/campaign'], // a permanent hop, then a script
};
const SCRIPTS = { '/js-move': '/contact', '/campaign': '/about.html' };
const server = createServer((req, res) => {
  const move = MOVES[req.url];
  if (move) { res.writeHead(move[0], { location: move[1] }); res.end(); return; }
  const to = SCRIPTS[req.url];
  const body = PAGES.includes(req.url) ? page(req.url) : to ? page(req.url, `<script>setTimeout(() => location.replace('${to}'), 300)</script>`) : null;
  res.writeHead(body ? 200 : 404, { 'content-type': 'text/html' }); res.end(body ?? 'not found');
});
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); });
const origin = `http://127.0.0.1:${server.address().port}`;
const root = mkdtempSync(join(tmpdir(), 'crawl-to-seeder-'));
const at = (...p) => join(root, 'stardust', ...p);
const run = (path, ...args) => { const r = spawnSync(process.execPath, [script(path), ...args], { cwd: root, encoding: 'utf8' }); assert.equal(r.status, 0, `${path}: ${r.stderr}${r.stdout}`); return r.stdout; };
// a seeder run on a fresh sheet → { rows: { source: destination }, decisions: { source: [target path, why] } }
const seed = () => {
  rmSync(at('redirects.tsv'), { force: true });
  const out = run('rollout/scripts/seed-redirects.mjs');
  const rows = readFileSync(at('redirects.tsv'), 'utf8').split('\n').filter((l) => l && !l.startsWith('#')).map((l) => l.split('\t'));
  const decisions = out.split('\n').filter((l) => /^ {2}\//.test(l)).map((l) => l.trim().split('\t'));
  return { rows: Object.fromEntries(rows), decisions: Object.fromEntries(decisions.map(([from, to, why]) => [from, [new URL(to).pathname, why]])) };
};

try {
  // ---- extract: the crawl, from a list that names every url (the home is added); async, the site is this process ----
  const listed = [...Object.keys(MOVES), ...Object.keys(SCRIPTS)].filter((p) => p !== '/' && p !== '/campaign');
  let log = '';
  const crawl = spawn(process.execPath, [script('extract/scripts/crawl.mjs'), '--url', `${origin}/`, '--pages', listed.join(','), '--out', at('current'), '--no-consent-dismiss', '--wait', 'fast'], { timeout: 180000 });
  crawl.stderr.on('data', (d) => { log += d; });
  const code = await new Promise((ok) => { crawl.on('close', ok); });
  assert.equal(code, 0, log);
  // ---- the state row of each captured page, then migrate on the HTML the crawl rendered ----
  const captured = readdirSync(at('current', 'pages')).filter((f) => f.endsWith('.json')).map((f) => JSON.parse(readFileSync(at('current', 'pages', f), 'utf8')));
  writeFileSync(at('state.json'), JSON.stringify({ flow: 'replica', site: { originUrl: origin }, pages: captured.map(({ slug, url, title }) => ({ slug, url, title, type: 'static', status: 'approved' })) }));
  writeFileSync(at('canon.css'), ':root { --ink: #111; }\n');
  run('migrate/scripts/migrate.mjs', 'render', '--all', '--canon-css', at('canon.css'), ...captured.flatMap(({ slug }) => ['--source', `${slug}=${at('current', 'pages', `${slug}.html`)}`]));
  // the URL EDS serves each migrated file at → the page it holds (its h1)
  const { pageMap } = JSON.parse(readFileSync(at('state.json'), 'utf8')).migrate;
  const served = Object.fromEntries(pageMap.map(({ outputPath }) => [
    `/${outputPath}`.replace(/(^|\/)index\.html$/, '$1').replace(/\.html$/, ''),
    readFileSync(at('migrated', outputPath), 'utf8').match(/<h1>(.*?)<\/h1>/)[1],
  ]));

  check('the crawl captures each redirect target once, and migrate writes one file for each', () => {
    assert.deepEqual(Object.values(served).sort(), [...PAGES].sort(), JSON.stringify(served));
  });
  const permanent = Object.entries(MOVES).filter(([from, [status]]) => status !== 302 && from !== '/old-campaign');
  const checkSeed = (when, waiting = null) => {
    const { rows, decisions } = seed();
    check(`${when}: every permanent redirect${waiting ? ` but the one to ${waiting}` : ''} has a row, and it leads to the migrated file of the page the source redirects to`, () => {
      const landed = Object.fromEntries(Object.entries(rows).map(([from, to]) => [from, served[to] ?? `no migrated page is served at ${to}`]));
      assert.deepEqual(landed, Object.fromEntries(permanent.map(([from, [, to]]) => [from, to]).filter(([, to]) => to !== waiting)));
    });
    check(`${when}: a 302, a script move and a 301 that a script moves on are listed for a decision, with the page they reach`, () => {
      assert.deepEqual(decisions, {
        '/promo': ['/about.html', '302: a 302 hop'],
        '/js-move': ['/contact', 'js redirect'],
        '/old-campaign': ['/about.html', '301 to /campaign, then a client redirect'],
      });
    });
  };
  checkSeed('before rollout');
  // ---- rollout: the coverage inventory.mjs builds from the migrated files, delivered in two waves ----
  run('rollout/scripts/inventory.mjs', '--site-url', origin);
  const coverage = at('rollout', 'coverage', 'pages.json');
  const deliver = (wanted) => {
    const cov = JSON.parse(readFileSync(coverage, 'utf8'));
    for (const row of cov.pages.filter(wanted)) row.delivery = { ...row.delivery, status: 'deployed', deployedAt: '2026-01-01T00:00:00Z' };
    writeFileSync(coverage, JSON.stringify(cov));
  };
  deliver((row) => new URL(row.source.sourceUrl).pathname !== '/team/');
  checkSeed('with /team.html delivered and /team/ not yet', '/team/');
  deliver(() => true);
  checkSeed('with every page delivered');
} finally { server.close(); rmSync(root, { recursive: true, force: true }); }

console.log(failed ? `\n${failed} failing` : '\ncrawl-to-seeder: all checks passed');
process.exit(failed ? 1 : 0);
