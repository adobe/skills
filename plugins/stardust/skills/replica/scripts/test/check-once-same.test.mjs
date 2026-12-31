#!/usr/bin/env node
/**
 * check-once.mjs after a change: a page that draws exactly what passed keeps its picture, any other is photographed; a page that
 * failed three rounds is set aside. Real Chrome, local servers. Run: node check-once-same.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, utimesSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { familyOf } from '../run-capped.mjs';

process.env.STARDUST_DIRECT = '1'; // own-job.mjs

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'); let modules = null; let modified = null;
try { modules = dirname(dirname(createRequire(import.meta.url).resolve('playwright/package.json'))); createRequire(import.meta.url).resolve('pixelmatch'); } catch { modules = null; }
if (!modules) { console.log('skip  check-once same (playwright or pixelmatch not importable from the scripts dir)'); process.exit(0); }

const cwd = mkdtempSync(join(tmpdir(), 'check-once-same-')); let failed = 0; const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:500px;padding:20px;box-sizing:border-box;background:#e8eef7}\n';
const put = (f, t) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), t); };
const text = { plain: 'A page without anything special', quote: 'A page with a quote', worse: 'A page that is built wrong' }; const slugs = Object.keys(text); let wrong = 0; let marks = null; // the host whose menu says where the visitor is
const doc = (slug, h, more = '') => `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Fixture</title><link rel="canonical" href="http://${h}/${slug}"><link rel="stylesheet" href="/styles/styles.css"><script nonce="${Math.random()}"></script></head><body><header><a href="/${slug}"${h === marks && slug === 'quote' ? ' aria-current="page"' : ''}>Menu</a></header><main><section><p>${text[slug]}</p></section><section><p${slug === 'quote' ? ' class="quote"' : ''}>Second part</p></section>${more}</main></body></html>`;
// what a host serves: the live site its own styles, a build the project's file unless told otherwise
const serve = (css, more = () => '') => new Promise((ok) => {
  const srv = createServer((q, r) => { const p = q.url.split('?')[0].slice(1); if (p === 'styles/styles.css') { r.setHeader('content-type', 'text/css'); r.end(css()); return; } r.setHeader('content-type', 'text/html'); if (!text[p]) { r.statusCode = 404; r.end('none'); return; } if (modified) r.setHeader('last-modified', modified.toUTCString()); r.end(doc(p, q.headers.host, more(p))); });
  srv.listen(0, '127.0.0.1', () => ok({ srv, host: `http://127.0.0.1:${srv.address().port}` }));
});
const mine = () => readFileSync(join(cwd, 'styles/styles.css')); const bad = (p) => (p === 'worse' ? `<section style="height:${300 + wrong}px"><p>Too much</p></section>` : '');
const live = await serve(() => CSS); const page = await serve(mine, bad); const other = await serve(mine, bad); let behind = CSS; const old = await serve(() => behind, bad); marks = live.host.slice(7);
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.slice(0, 1500)}`); } };
const run = (h, ...args) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/check-once.mjs', ...(h ? ['--eds-host', h.host, '--no-detail'] : ['freeze']), '--widths', '768', ...args], { cwd, env: { ...process.env, STARDUST_SERVED_WAIT_MS: '0' } }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
const record = (slug) => JSON.parse(readFileSync(join(cwd, `stardust/replica/gates/check/pages/${slug}.json`), 'utf8')).widths[768]; const at = (...s) => s.map((x) => record(x).measuredAt); const two = ['--only', 'plain,quote'];
try {
  mkdirSync(join(cwd, 'stardust/scripts'), { recursive: true }); symlinkSync(modules, join(cwd, 'node_modules'));
  for (const k of ['replica', 'stardust', 'diff', 'dynamics', 'rollout', 'deploy', 'extract']) cpSync(join(SKILLS, k, 'scripts'), join(cwd, 'stardust/scripts', k), { recursive: true, filter: (f) => !/\/test$/.test(f) });
  put('styles/styles.css', CSS); put('blocks/none/none.css', ''); rmSync(join(cwd, 'blocks/none/none.css')); for (const p of slugs) put(`content/${p}.html`, `<main><div>${p}</div></main>`);
  put('stardust/state.json', JSON.stringify({ site: { originUrl: live.host }, pages: slugs.map((slug) => ({ slug, url: `${live.host}/${slug}`, title: slug, type: 'page', status: 'extracted' })) }));
  put('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: slugs.map((slug) => ({ slug, path: `/${slug}`, title: slug, templateId: slug, source: { sourceUrl: `${live.host}/${slug}` }, delivery: { status: 'deployed', deployedUrl: `${page.host}/${slug}` } })) }));
  let r = await run(null); assert.equal(r.code, 0, r.out); r = await run(page, ...two); assert.equal(r.code, 0, r.out); let was = at('plain', 'quote'); assert.ok(was.every(Boolean), 'both passes are recorded'); const MENU = /REPAIR quote — menu: .*\("Menu"\), ours does not/; assert.match(r.out, MENU);
  await check('a new rule that touches no page: both pictures stand, both pages are read', async () => {
    put('styles/styles.css', `${CSS}.table td{padding:4px}\n`); r = await run(page, ...two); assert.equal(r.code, 0, r.out); assert.match(r.out, /2 of 2 page × width draw exactly what passed/, r.out); assert.match(r.out, /\(2 page loads, 0 reused\)/); assert.deepEqual(at('plain', 'quote'), was);
    r = await run(page, ...two); assert.match(r.out, /\(0 page loads, 2 reused\)/, r.out); assert.match(r.out, MENU, 'still named when nothing is read again');
  });
  await check('a record from a check that read the pages another way is no pass: that page is judged again, the other is not', async () => {
    const f = join(cwd, 'stardust/replica/gates/check/pages/plain.json'); const x = JSON.parse(readFileSync(f, 'utf8')); assert.match(x.widths[768].look, /-held-2000-seen-drawn-answers$/); x.widths[768].look = x.widths[768].look.replace(/-held-2000-seen-drawn-answers$/, ''); writeFileSync(f, JSON.stringify(x));
    r = await run(page, ...two); assert.equal(r.code, 0, r.out); assert.match(r.out, /\(1 page loads, 1 reused\)/, r.out); assert.match(record('plain').look, /-held-2000-seen-drawn-answers$/); was = at('plain', 'quote');
  });
  await check('a rule that touches one page, by one shade: that one is photographed again, the other is not', async () => {
    put('styles/styles.css', `${CSS}.quote{color:#010101}\n`); r = await run(page, ...two); assert.equal(r.code, 0, r.out); assert.match(r.out, /1 of 2 page × width draw/, r.out); const now = at('plain', 'quote'); assert.equal(now[0], was[0]); assert.notEqual(now[1], was[1]); was = now;
  });
  await check('another host that serves the same: both pictures stand', async () => {
    r = await run(other, ...two); assert.equal(r.code, 0, r.out); assert.match(r.out, /2 of 2 page × width draw/, r.out); assert.deepEqual(at('plain', 'quote'), was);
  });
  await check('the delivery records copy every page and a new session gives every file a new date: that is no change of a page; a rewritten document the host does not have yet is', async () => {
    const led = join(cwd, 'stardust/rollout/coverage/pages.json'); const before = readFileSync(led, 'utf8'); const rows = JSON.parse(before); modified = new Date(Date.now() - 3600000);
    for (const x of rows.pages) { put(`stardust/migrated/${x.slug}.html`, x.slug); x.source.migratedHtml = `stardust/migrated/${x.slug}.html`; const now = new Date(); utimesSync(join(cwd, `content/${x.slug}.html`), now, now); }
    writeFileSync(led, JSON.stringify(rows)); r = await run(other, ...two); assert.equal(r.code, 0, r.out); assert.match(r.out, /2 of 2 page × width draw/, r.out); assert.deepEqual(at('plain', 'quote'), was);
    put('content/quote.html', '<main><div>quote, rewritten</div></main>'); r = await run(other, ...two); assert.equal(r.code, 0, r.out); const now = at('plain', 'quote'); assert.equal(now[0], was[0]); assert.notEqual(now[1], was[1], 'photographed again'); was = now; modified = null;
  });
  await check('a host that does not serve the code that is here: nothing is judged, nothing passes, and what passed is not lost', async () => {
    const sum = () => JSON.parse(readFileSync(join(cwd, 'stardust/replica/gates/check/summary.json'), 'utf8')).totals;
    r = await run(old, ...two); assert.equal(r.code, 2, r.out); assert.match(r.out, /does not serve 1 code file\(s\) as they are here: styles\/styles\.css \(older than the one here: pushed\?\)/, r.out); assert.match(r.out, /0 of 2 page.*pass.*\(0 page loads/, r.out); assert.equal(sum().pass, 0);
    r = await run(page, ...two); assert.equal(r.code, 0, r.out); assert.match(r.out, /2 of 2 page × width draw/, r.out); assert.deepEqual(at('plain', 'quote'), was); assert.equal(sum().pass, 2);
  });
  await check('a file that is not pushed yet and differs in a comment only: named, and judged as any other', async () => {
    const now = readFileSync(join(cwd, 'styles/styles.css'), 'utf8'); behind = now; put('styles/styles.css', `/* stylelint-disable no-descending-specificity */\n${now}`); r = await run(old, ...two); assert.equal(r.code, 0, r.out); assert.match(r.out, /: 1 code file\(s\) differ from those here in comments only: styles\/styles\.css\. Judged all the same; push them/); assert.doesNotMatch(r.out, /does not serve/); assert.match(r.out, /2 of 2 page × width draw/, r.out);
    put('styles/styles.css', `/* one */\n${now}.quote{color:#020202}\n`); r = await run(old, ...two); assert.equal(r.code, 2, 'a rule more is no comment'); assert.match(r.out, /older than the one here: pushed\?/); put('styles/styles.css', now); behind = CSS; r = await run(page, ...two); assert.equal(r.code, 0, r.out); was = at('plain', 'quote');
  });
  await check('a file the host only has older in its cache: loaded with the one that is here, the page draws what it draws where the host is right', async () => {
    const { readPage } = await import(pathToFileURL(join(cwd, 'stardust/scripts/replica/check-once.mjs')).href); const front = await import(pathToFileURL(join(cwd, 'stardust/scripts/stardust/browser.mjs')).href);
    const b = await front.openBrowser({ mode: 'chrome' }); const home = process.cwd(); process.chdir(cwd);
    try {
      put('styles/styles.css', `${CSS}.quote{color:#c00}\n`); const [good, stale, newer] = [await readPage(front, b, `${page.host}/quote`, 360, null), await readPage(front, b, `${old.host}/quote`, 360, null), await readPage(front, b, `${old.host}/quote`, 360, null, ['styles/styles.css'])];
      assert.ok(good.look, JSON.stringify(good)); assert.deepEqual(good.code, ['styles/styles.css']); assert.notEqual(stale.look, good.look, 'the old file draws something else'); assert.equal(newer.look, good.look);
      assert.equal((await readPage(front, b, `${page.host}/quote`, 360, null, [], undefined, (p) => p.evaluate(() => window.__sdTimerHold.min))).used, 2000, 'what repeats slowly stands still in every read');
    } finally { await b.close(); process.chdir(home); put('styles/styles.css', `${CSS}.quote{color:#010101}\n`); }
  });
  await check('a check that is stopped keeps every page it judged; the others pass nowhere until the same command did the rest', async () => {
    put('styles/styles.css', `${CSS}section{border-top:0 solid red}.plain,.quote,.worse{letter-spacing:0.001px}\n`); let out = '';
    const c = spawn(process.execPath, ['stardust/scripts/replica/check-once.mjs', '--eds-host', page.host, '--no-detail', '--widths', '768', '--max-browsers', '1', ...two], { cwd, env: { ...process.env, STARDUST_SERVED_WAIT_MS: '0' } });
    const over = new Promise((ok) => { c.on('close', ok); }); let family = []; c.stdout.on('data', (d) => { out += d; if (!family.length && /\[1\/2\]/.test(out)) { family = familyOf(c.pid); c.kill('SIGTERM'); } }); assert.equal(await over, 143, out); assert.ok(family.length > 1, 'a browser was at work'); const lives = () => family.filter((p) => { try { process.kill(p, 0); return true; } catch { return false; } }); for (let i = 0; i < 20 && lives().length; i += 1) await new Promise((ok) => { setTimeout(ok, 50); }); assert.deepEqual(lives(), [], 'nothing it started goes on'); assert.match(out, /stopped with 1 of 2 page\(s\) judged/);
    const s = JSON.parse(readFileSync(join(cwd, 'stardust/replica/gates/check/summary.json'), 'utf8')); const [first] = out.match(/(?<=\[1\/2\] )\w+/); assert.equal(s.rows.find((x) => x.slug === first).pass, true); assert.match(s.rows.find((x) => x.slug !== first && x.slug !== 'worse').reasons.join(), /not judged yet/);
    const done = at(first); r = await run(page, ...two); assert.equal(r.code, 0, r.out); assert.deepEqual(at(first), done, 'the judged one is not photographed again'); assert.match(r.out, /\(1 page loads, 1 reused\)/, r.out); assert.deepEqual(readdirSync(join(cwd, 'stardust/.work/browsers')).filter((f) => /^(place|wait)/.test(f)), []);
  });
  await check('a changed page that fails three rounds is set aside; --again measures it once more; without a change no round counts', async () => {
    const only = ['--only', 'worse']; r = await run(page, ...only); assert.equal(r.code, 2, r.out); assert.equal(record('worse').fails, 1); r = await run(page, ...only); assert.equal(record('worse').fails, 1, 'nothing changed: the same round');
    for (const n of [2, 3]) { wrong += 10; r = await run(page, ...only); assert.equal(record('worse').fails, n, r.out); }
    r = await run(page); assert.equal(r.code, 2, r.out); assert.match(r.out, /set aside after 3 failed rounds, not measured .*: worse/, r.out); assert.match(r.out, /check: 2 of 2 page/, r.out); assert.match(readFileSync(join(cwd, 'stardust/replica/gates/check/summary.md'), 'utf8'), /2 of 3/);
    wrong += 10; r = await run(page, '--again', ...only); assert.match(r.out, /0 of 1 page/, r.out); r = await run(page, '--again', ...only); assert.equal(r.code, 2); assert.match(r.out, /failed after its last round, not measured: list it first in the report: worse/, r.out);
  });
  await check('every step leaves its time in log.jsonl', async () => {
    const l = readFileSync(join(cwd, 'stardust/replica/gates/check/log.jsonl'), 'utf8').trim().split('\n').map((x) => JSON.parse(x)); assert.ok(l.some((x) => x.step === 'pictures')); assert.equal(l.at(-1).step, 'end'); assert.ok(!existsSync(join(cwd, 'stardust/replica/gates/check/recheck.lock')));
  });
} catch (e) { failed += 1; console.log(`✗ setup\n  ${e.message.slice(0, 1500)}`); } finally { for (const h of [live, page, other, old]) h.srv.close(); rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\ncheck-once-same: ${failed} check(s) failed` : '\ncheck-once-same: all checks passed'); process.exit(failed ? 1 : 0);
