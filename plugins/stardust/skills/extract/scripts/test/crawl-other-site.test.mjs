#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** crawl.mjs: a server that holds several sites answers with a sister site's page. Loaded again after all others, never kept silently. Real browser, a made-up local site.   node test/crawl-other-site.test.mjs */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

try { createRequire(import.meta.url).resolve('playwright/package.json'); } catch { console.log('skip  crawl-other-site (playwright not importable from the scripts dir)'); process.exit(0); }
let failed = 0; const check = async (n, f) => { try { await f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${String(e.message).slice(0, 2500)}`); } };
const SISTER = 'sister.example.net'; const NAMES = ['index', 'about', 'team', 'jobs', 'once', 'stays', 'moved']; const root = mkdtempSync(join(tmpdir(), 'crawl-other-')); const n = {}; let log = []; let all = false; let near = false; let early = null;
const wrong = { once: (k) => k === 1, stays: () => true, moved: (k) => k === 1 };
const server = createServer((q, r) => {
  const p = q.url === '/' ? 'index' : q.url.slice(1); if (!NAMES.includes(p)) { r.writeHead(404, { 'content-type': 'text/html' }); r.end('no'); return; }
  n[p] = (n[p] || 0) + 1; log.push(p); if (p === 'moved' && n[p] > 1) { r.writeHead(301, { location: '/about' }); r.end(); return; }
  const other = all || (wrong[p] || (() => false))(n[p]); r.writeHead(200, { 'content-type': 'text/html' }); r.end(`<!doctype html><title>${p}</title><link rel="canonical" href="http://${other && !near ? SISTER : q.headers.host}${q.url}"><meta property="og:url" content="http://${other ? SISTER : q.headers.host}${q.url}"><h1>${p}</h1><p>${other ? 'From the sister site. ' : ''}${`All about ${p}. `.repeat(30)}</p>`);
});
await new Promise((ok) => { server.listen(0, '127.0.0.1', ok); }); const base = `http://127.0.0.1:${server.address().port}`; const out = join(root, 'current');
const crawl = (list, to = out) => new Promise((ok) => {
  const c = spawn(process.execPath, [fileURLToPath(new URL('../crawl.mjs', import.meta.url)), '--url', `${base}/`, '--pages', list.map((p) => (p === 'index' ? '/' : `/${p}`)).join(','), '--out', to, '--no-consent-dismiss', '--wait', 'fast', '--concurrency', '1'], { env: { ...process.env, STARDUST_OTHER_SITE_MS: '300', STARDUST_DIRECT: '1' } });
  let said = ''; early = null; for (const s of [c.stderr, c.stdout]) s.on('data', (d) => { said += d; if (!early && /so far\./.test(said)) early = { files: ['once', 'stays', 'about'].map((p) => existsSync(join(to, `pages/${p}.html`))), log: existsSync(join(to, '_crawl-log.json')) }; }); c.on('close', (code) => ok({ code, said }));
});
const json = (f, dir = out) => JSON.parse(readFileSync(join(dir, f), 'utf8')); const has = (p) => ['json', 'html'].map((x) => existsSync(join(out, `pages/${p}.${x}`))).concat(existsSync(join(out, `assets/screenshots/${p}.png`)));
let r = await crawl(NAMES);
await check('a page that came from the sister site once is taken again after all others', () => {
  assert.equal(r.code, 0, r.said); assert.equal(n.once, 2, r.said); assert.ok(log.lastIndexOf('once') > log.indexOf('moved')); assert.doesNotMatch(readFileSync(join(out, 'pages/once.html'), 'utf8'), /sister/i); assert.match(r.said, /NOW: once: the site's own page after 1 more load\(s\): captured/); assert.equal(n.team, 1);
});
await check('before they are asked for again the others are written down, and nothing of the wrong ones is there', () => { assert.match(r.said, /NOW: all other pages are captured, go on with them\. From another site came once \(sister\.example\.net\), stays/); assert.deepEqual(early, { files: [false, false, true], log: true }); assert.equal(json('_crawl-log.json').runs.length, 1, 'one run'); });
await check('one that stays is loaded three times more and is no capture: its files go, the log and the record name it', () => {
  assert.equal(n.stays, 4); assert.deepEqual(has('stays'), [false, false, false]); assert.deepEqual(has('once'), [true, true, true]); const { crawl: c } = json('_crawl-log.json'); assert.deepEqual(c.failures.map((f) => [f.slug, f.errorClass]), [['stays', 'OtherSite']]);
  assert.deepEqual(json('other-site.json'), [{ slug: 'stays', at: 'saved', url: `${base}/stays`, host: SISTER, tries: [SISTER, SISTER, SISTER], open: true }]); assert.match(r.said, /done\. 5\/7 captured, 1 redirect\(s\) .*1 failed/);
});
await check('a page that redirects by then is a redirect, and no page is left of it', () => { assert.deepEqual(json('_crawl-log.json').crawl.redirects.map((x) => x.url), [`${base}/moved`]); assert.deepEqual(has('moved'), [false, false, false]); });
await check('with a reason in state.json it is kept and named, without another load', async () => {
  writeFileSync(join(root, 'state.json'), JSON.stringify({ pages: [{ slug: 'stays', url: `${base}/stays`, otherHost: { host: SISTER, reason: 'the sister site owns this page' } }] })); r = await crawl(['index', 'stays']); assert.equal(r.code, 0, r.said); assert.equal(n.stays, 5); assert.deepEqual(has('stays'), [true, true, true]); assert.equal(json('other-site.json')[0].kept, 'the sister site owns this page');
});
await check('its canonical names the asked host: the reason is refused, the page is asked for again and is no capture; kept from before, it goes with the next crawl', async () => {
  near = true; r = await crawl(['index', 'stays']); assert.equal(r.code, 0, r.said); assert.equal(n.stays, 9); assert.match(r.said, /stays: "otherHost" is refused: the page itself names 127\.0\.0\.1/); assert.deepEqual(has('stays'), [false, false, false]); assert.deepEqual([json('other-site.json')[0].open, json('other-site.json')[0].kept], [true, undefined]);
  for (const x of ['html', 'json']) writeFileSync(join(out, `pages/stays.${x}`), `<link rel="canonical" href="${base}/stays"><meta property="og:url" content="http://${SISTER}/stays">`); r = await crawl(['team']); assert.equal(n.stays, 9); assert.deepEqual(has('stays'), [false, false, false]); assert.match(r.said, /NOW: the saved page stays was a page of sister\.example\.net and is removed.* Crawl it again: --pages .*\/stays/); near = false;
});
await check('a site whose pages all name another host is crawled as ever', async () => { all = true; log = []; const to = join(root, 'all'); r = await crawl(['index', 'about', 'once'], to); assert.equal(r.code, 0, r.said); assert.deepEqual(log.filter((p) => p !== 'index'), ['about', 'once']); assert.ok(!existsSync(join(to, 'other-site.json'))); });
server.close(); rmSync(root, { recursive: true, force: true }); console.log(failed ? `\n${failed} failing` : '\ncrawl-other-site: all checks passed'); process.exit(failed ? 1 : 0);
