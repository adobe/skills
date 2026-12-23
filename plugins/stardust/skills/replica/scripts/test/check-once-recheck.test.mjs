#!/usr/bin/env node
// skills/replica/scripts/test/check-once-recheck.test.mjs — one live capture per page and the second look, with a real browser on local
// pages: a good page passes at once; a wrong build (one section in a slightly wrong colour) stays failed after its second look; a page that changed on the live side gets the new
// reference; a strip that varies by itself is masked. The menu's links touch each other: a short word is still found. Skips where playwright is not importable. Run: node <this file>.
/* eslint-disable no-console, max-len, no-restricted-syntax */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); let modules = null;
try { modules = dirname(dirname(createRequire(import.meta.url).resolve('playwright/package.json'))); createRequire(import.meta.url).resolve('pixelmatch'); } catch { modules = null; }
if (!modules) { console.log('skip  check-once recheck (playwright or pixelmatch not importable from the scripts dir)'); process.exit(0); }

const doc = (parts) => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><style>html,body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box}</style></head><body><header><ul>${['Shop', 'News', 'FAQs'].map((t) => `<li style="display:inline-block"><a href="/${t}">${t}</a></li>`).join('')}</ul></header><main>${parts.join('')}</main><footer></footer></body></html>`;
const s = (color, text, h = 500) => `<section style="background:${color};height:${h}px"><p>${text}</p></section>`;
const base = [s('#e8eef7', 'The first part of the page'), s('#f7ede8', 'The second part of the page'), s('#e8f7ec', 'The third part of the page')];
const visits = {}; const COLOURS = ['#c00', '#0a0', '#00c', '#cc0'];
const low = [base[0], s('#f7ede8', 'The second part of the page', 400), base[2]];
const live = { two: (n) => doc(n < 3 ? base : low), short: () => doc(base), good: () => doc(base), wrong: () => doc(base), changed: (n) => doc(n === 1 ? [s('#222', 'An old campaign', 300), ...base] : base), varies: (n) => doc([...base, s(COLOURS[n % 4], 'A strip', 100), ...base]) };
const build = { two: () => doc(low), short: () => doc(low), good: () => doc(base), wrong: () => doc([base[0], s('#ffffff', 'The second part of the page'), base[2]]), changed: () => doc(base), varies: () => doc([...base, s('#777', 'A strip', 100), ...base]) };
const serve = (pages, count) => new Promise((ok) => {
  const srv = createServer((q, r) => { const p = q.url.split('?')[0].slice(1); r.setHeader('content-type', 'text/html'); if (!pages[p]) { r.statusCode = 404; r.end('none'); return; } if (count) visits[p] = (visits[p] || 0) + 1; r.end(pages[p](visits[p])); });
  srv.listen(0, '127.0.0.1', () => ok({ srv, host: `http://127.0.0.1:${srv.address().port}` }));
});

const a = await serve(live, true); const b = await serve(build, false); const cwd = mkdtempSync(join(tmpdir(), 'check-once-recheck-')); let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 1500)}`); } };
const run = (...args) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/check-once.mjs', ...args], { cwd }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
const args = ['--eds-host', b.host, '--widths', '360', '--no-detail'];
const row = (slug) => JSON.parse(readFileSync(join(cwd, 'stardust/replica/gates/check/summary.json'), 'utf8')).rows.find((r) => r.slug === slug);
const looks = (slug) => { const f = join(cwd, `stardust/replica/gates/all-360/${slug}/rechecks.json`); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).map((x) => x.action) : []; };
try {
  mkdirSync(join(cwd, 'stardust/rollout/coverage'), { recursive: true }); mkdirSync(join(cwd, 'stardust/scripts')); symlinkSync(modules, join(cwd, 'node_modules'));
  for (const k of ['replica', 'stardust', 'diff', 'dynamics', 'rollout', 'deploy', 'extract']) cpSync(join(SKILLS, k, 'scripts'), join(cwd, 'stardust/scripts', k), { recursive: true, filter: (f) => !/\/test$/.test(f) });
  const slugs = Object.keys(live);
  writeFileSync(join(cwd, 'stardust/state.json'), JSON.stringify({ site: { originUrl: a.host }, pages: slugs.map((slug) => ({ slug, url: `${a.host}/${slug}`, title: slug, type: slug, status: 'extracted' })) }));
  writeFileSync(join(cwd, 'stardust/rollout/coverage/pages.json'), JSON.stringify({ pages: slugs.map((slug) => ({ slug, path: `/${slug}`, title: slug, templateId: slug, source: { sourceUrl: `${a.host}/${slug}` }, delivery: { status: 'deployed', deployedUrl: `${b.host}/${slug}` } })) }));
  await check('freeze loads every live page once', async () => {
    const r = await run('freeze', '--widths', '360'); assert.equal(r.code, 0, r.out); assert.deepEqual(visits, { two: 1, short: 1, good: 1, wrong: 1, changed: 1, varies: 1 }, r.out);
  });
  await check('first check: only the good page passes, and the live site is not visited', async () => {
    const r = await run(...args); assert.equal(r.code, 2, r.out); assert.deepEqual(slugs.filter((x) => row(x).pass), ['good'], r.out); assert.equal(visits.good + visits.wrong + visits.changed + visits.varies, 4);
  });
  await check('recheck looks once at the failed pages only; a third capture where the two disagree', async () => {
    const r = await run('recheck', '--widths', '360'); assert.equal(r.code, 0, r.out);
    assert.deepEqual([looks('good'), looks('wrong'), looks('changed'), looks('varies')], [[], ['same'], ['replace'], ['mask']], r.out); assert.deepEqual(visits, { two: 3, short: 5, good: 1, wrong: 2, changed: 3, varies: 2 }, r.out);
    assert.deepEqual([looks('two'), looks('short')], [['state'], ['same']], 'a live page with two layouts: the one the build has counts; without one, the build is wrong');
    assert.deepEqual(readdirSync(join(cwd, 'stardust/replica/gates/all-360/changed')).filter((f) => /^recheck(-3)?$/.test(f)), [], 'nothing temporary stays');
  });
  await check('second check: what the live page changed is excused, the wrong build is not', async () => {
    const r = await run(...args); assert.equal(r.code, 2, r.out); assert.deepEqual(slugs.filter((x) => !row(x).pass), ['short', 'wrong'], `${r.out}\n${JSON.stringify(slugs.map((x) => row(x).reasons))}`); assert.equal(visits.wrong, 2, 'no third look');
  });
  await check('a pass carries over to another host only when it serves the same page and code; the page is still read there', async () => {
    mkdirSync(join(cwd, 'styles'), { recursive: true }); for (const d of ['content', 'blocks']) mkdirSync(join(cwd, d)); for (const p of ['good', 'changed']) writeFileSync(join(cwd, `content/${p}.html`), `<main><div>${p}</div></main>`); // a pass is recorded only for a page whose own file is here
    writeFileSync(join(cwd, 'styles/styles.css'), 'a{}'); const css = { css: 'a{}' };
    const host = (pages) => new Promise((ok) => { const srv = createServer((q, r) => { const f = q.url.slice(1); if (f === 'styles/styles.css') { r.end(css.css); return; } r.setHeader('content-type', 'text/html'); if (!pages[f]) { r.statusCode = 404; r.end('none'); return; } r.end(pages[f]().replace('</head>', `<link rel="canonical" href="http://${q.headers.host}/${f}"><script nonce="${Math.random()}"></script></head>`)); }); srv.listen(0, '127.0.0.1', () => ok({ srv, host: `http://127.0.0.1:${srv.address().port}` })); });
    const x = await host(build); const y = await host({ ...build, changed: () => doc([...base, s('#fff', 'One more line')]) }); const on = (h) => ['--eds-host', h.host, '--widths', '360', '--no-detail', '--only', 'good,changed'];
    const at = (slug) => JSON.parse(readFileSync(join(cwd, `stardust/replica/gates/all-360/${slug}/pixel.json`), 'utf8')).capturesDropped;
    let r = await run(...on(x)); assert.equal(r.code, 0, r.out); const before = at('good').at; assert.ok(before, 'the pass is recorded');
    r = await run(...on(y)); assert.match(r.out, /1 of 2 page\(s\) that passed on another host/, r.out); assert.equal(at('good').at, before, 'the picture stands'); assert.equal(row('good').pass, true); assert.equal(row('changed').pass, false, r.out); assert.match(r.out, /\(2 page loads, 0 reused\)/);
    r = await run(...on(y)); assert.match(r.out, /1 reused/, r.out);
    let turn = 0; const z = await new Promise((ok) => { const srv = createServer((q, r) => { if (q.url === '/styles/styles.css') { turn += 1; r.end('b{}'); return; } r.setHeader('content-type', 'text/html'); r.end((build[q.url.slice(1)] || (() => 'none'))()); }); srv.listen(0, '127.0.0.1', () => ok({ srv, host: `http://127.0.0.1:${srv.address().port}` })); });
    r = await run(...on(z)); assert.ok(turn > 0); assert.match(r.out, /0 of 1 page/, `another stylesheet: nothing carries over\n${r.out}`); assert.notEqual(at('good').at, before); z.srv.close();
    x.srv.close(); y.srv.close(); for (const d of ['styles', 'content', 'blocks']) rmSync(join(cwd, d), { recursive: true });
  });
  await check('a style rule for one checked width stops the check', async () => {
    mkdirSync(join(cwd, 'blocks/list'), { recursive: true }); const f = join(cwd, 'blocks/list/list.css'); writeFileSync(f, 'a{}\n@media (width >= 1020px) and (width <= 1030px) { li { margin-bottom: -30px } }\n');
    const r = await run(...args, '--only', 'good'); assert.equal(r.code, 1, r.out); assert.match(r.out, /list\.css:2 @media \(width >= 1020px\) and \(width <= 1030px\)/); rmSync(f);
  });
  await check('a reference frozen by force, or masked too much, judges nothing', async () => {
    const f = join(cwd, 'stardust/replica/gates/all-360/good/baseline.json'); const j = JSON.parse(readFileSync(f, 'utf8'));
    writeFileSync(f, JSON.stringify({ ...j, stable: false })); let r = await run(...args, '--only', 'good'); assert.equal(row('good').pass, false, r.out); assert.match(row('good').reasons.join(), /unstable/);
    writeFileSync(f, JSON.stringify({ ...j, variableShare: 40 })); r = await run(...args, '--only', 'good'); assert.match(row('good').reasons.join(), /40 % of the live page is masked/, r.out);
  });
} finally { a.srv.close(); b.srv.close(); rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\ncheck-once-recheck: ${failed} check(s) failed` : '\ncheck-once-recheck: all checks passed'); process.exit(failed ? 1 : 0);
