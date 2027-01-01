#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * close-run.mjs with the three real commands behind it, on a site of two pages on a local server: done; the report of the features used again only when
 * something changed; files behind links; a page whose picture is gone on the source is the owner's; a menu that no longer opens = open.   node test/close-run-real.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as gateAll from '../gate-all.mjs';

process.env.STARDUST_DIRECT = '1'; // own-job.mjs

const need = createRequire(import.meta.url); try { for (const n of ['playwright', 'pngjs', 'pixelmatch']) need.resolve(n); } catch { console.log('skip  close-run-real (playwright, pngjs or pixelmatch not importable from the scripts dir)'); process.exit(0); }
const { PNG } = need('pngjs'); let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1800)}`); } };
const cwd = mkdtempSync(join(tmpdir(), 'close-real-')); const put = (f, x) => { mkdirSync(dirname(join(cwd, f)), { recursive: true }); writeFileSync(join(cwd, f), typeof x === 'string' || Buffer.isBuffer(x) ? x : JSON.stringify(x)); };
const serve = (answer) => new Promise((ok) => { const s = createServer(answer); s.listen(0, '127.0.0.1', () => ok({ s, at: `http://127.0.0.1:${s.address().port}` })); });
const page = (n) => `<!doctype html><html lang="en"><head><title>${n} of the example site</title><meta name="description" content="A page about ${n} with a description that is long enough to be useful to a reader."><link rel="canonical" href="/${n}"><script type="application/ld+json">{"@context":"https://schema.org","@type":"WebPage"}</script><meta property="og:title" content="${n}"></head><body><header></header><main><div><h1>About ${n}</h1><p>Enough words to read here, about ${n} and nothing else.</p><div class="menu"><div><div><button>Open</button><p hidden>The list</p></div></div></div></div></main><footer></footer><script src="/blocks/menu/menu.js"></script></body></html>`;
const host = await serve((q, r) => { const p = q.url.split('?')[0]; if (['/a/', '/b'].includes(p) && existsSync(join(cwd, 'redirects.json')) && readFileSync(join(cwd, 'redirects.json'), 'utf8').includes(`"${p}"`)) { r.statusCode = 301; r.setHeader('location', '/a'); r.end(); return; } const f = [join(cwd, 'content', `${p}.html`), join(cwd, p)].find((x) => existsSync(x) && statSync(x).isFile()); r.statusCode = f && !p.startsWith('/stardust') ? 200 : 404; r.setHeader('content-type', /\.js$/.test(p) ? 'text/javascript' : /\.css$/.test(p) ? 'text/css' : 'text/html'); r.end(r.statusCode === 200 ? readFileSync(f) : 'none'); });
const source = await serve((q, r) => { r.statusCode = q.url.includes('gone') ? 404 : 200; r.end('x'); });
const MENU = "document.querySelector('.menu button').onclick = () => { const l = document.querySelector('.menu p'); l.hidden = !l.hidden; };";
for (const n of ['a', 'b']) put(`content/${n}.html`, page(n)); put('blocks/menu/menu.js', MENU); put('blocks/menu/menu.css', '.menu{}'); put('styles/styles.css', 'body{}'); put('stardust/blocks.md', '| Block | Variants | For |\n|---|---|---|\n| menu | - | the list |\n');
put('stardust/current/pages/a.html', '<main><p>a</p></main>'); put('stardust/state.json', { site: { originUrl: source.at }, pages: ['a', 'b'].map((slug) => ({ slug, type: 't', url: `${source.at}/${slug}` })) });
put('stardust/dynamics/parity.json', { features: [{ id: 'menu', feature: 'menu', class: 'navigation', status: 'done', updates: { source: 'nobody', here: 'nobody' }, checks: [{ type: 'click-changes', path: '/a', trigger: '.menu button', watch: '.menu' }] }] });
const draw = (box) => { const p = new PNG({ width: 360, height: 600 }); p.data.fill(255); if (box) for (let y = box[1]; y < box[1] + box[3]; y += 1) for (let x = box[0]; x < box[0] + box[2]; x += 1) { const k = (y * 360 + x) * 4; p.data[k] = (x * 7 + y * 3) % 200; p.data[k + 1] = 40; } return PNG.sync.write(p); };
/** What check-once leaves: both pages judged as they are now, /b failed or not. */
const judged = (bad) => {
  const at = new Date().toISOString(); const inputs = gateAll.localInputs({ root: cwd }); const d = 'stardust/replica/gates/all-360/b'; const rows = ['a', 'b'].map((slug) => {
    const fails = bad && slug === 'b'; const reasons = fails ? ['something the live page does not show at x 24, y 104 (300×180 px)'] : []; const liveUrl = `${host.at}/${slug}`;
    put(`stardust/replica/gates/all-360/${slug}/pixel.json`, { masks: [], capturesDropped: { at, key: gateAll.inputEntries(inputs({ slug, liveUrl })) } });
    return { slug, path: `/${slug}`, url: `${source.at}/${slug}`, liveUrl, pass: !fails, pct: 0, reasons, failing: fails ? ['quick-check'] : [], unchecked: [], widths: { 360: { pass: !fails, reasons, content: [], measuredAt: at, doc: gateAll.digest(readFileSync(join(cwd, `content/${slug}.html`), 'utf8')) } } };
  });
  put('stardust/replica/gates/check/summary.json', { _provenance: { threshold: 1 }, rows }); if (!bad) return;
  put('stardust/current/pages/b.html', `<img src="${source.at}/gone.png">`); put(`${d}/origin.png`, draw()); put(`${d}/eds.png`, draw([20, 100, 320, 200]));
  put(`${d}/live-snapshot.json`, { dom: ['body', {}, 0, ['img', { src: `${source.at}/gone.png` }, 1]], elements: { cols: ['x', 'y', 'w', 'h'], rows: [[0, 0, 360, 600], [20, 100, 320, 200]] }, nodes: { 0: {}, 1: { nat: '0x0' } } });
};
const run = () => new Promise((ok) => { const c = spawn(process.execPath, [fileURLToPath(new URL('../close-run.mjs', import.meta.url)), '--source', source.at, '--live', host.at, '--preview', host.at], { cwd }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out, last: out.trim().split('\n').pop() })); });
try {
  await check('done: two pages pass and the menu opens; asked again, the features are not used a second time', async () => {
    judged(false); let r = await run(); assert.equal(r.code, 0, r.out); assert.match(r.last, /^close-run: done · 2 of 2 pages pass, 1 of 1 features, owner 0/); assert.match(r.out, /features are used again/); r = await run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /features are used again/);
  });
  await check('the files behind links: a document that links to one nobody took, and an old path without a redirect, are open; with both done the calendar\'s day is on the owner\'s list', async () => {
    judged(false); put('content/more.html', `<p><a href="${source.at}/docs/plan.pdf">plan</a></p>`); let r = await run(); assert.equal(r.code, 2, r.out); assert.match(r.out, /open — .*more\.html: 1 link to a file on the old site.*nobody has asked for it yet/);
    put('content/more.html', '<p><a href="/files/dates.ics">dates</a></p>'); put('stardust/replica/site-files.json', { source: source.at, hosts: { site: new URL(source.at).host, extra: [] }, files: [{ address: `${source.at}/cal/dates.ics`, on: ['a'], state: 'taken', ours: '/files/dates.ics', at: '2026-12-31T10:00:00.000Z' }, { address: `${source.at}/cal/a%20b.pdf`, on: ['a'], state: 'taken', ours: '/media/files/a-b.pdf' }] });
    r = await run(); assert.equal(r.code, 2, r.out); assert.match(r.out, /open — 1 old path\(s\) of files have no redirect.*\/cal\/dates\.ics → \/files\/dates\.ics/); put('stardust/redirects.tsv', '/cal/dates.ics\t/files/dates.ics\n');
    r = await run(); assert.equal(r.code, 0, r.out); assert.match(r.out, /for the owner's list — the file \/files\/dates\.ics \(a\) is a copy of 31 December 2026/); assert.match(r.out, /for the owner's list — the old path of a file needs a rule at the CDN.*: \/cal\/a%20b\.pdf → \/media\/files\/a-b\.pdf/); for (const f of ['content/more.html', 'stardust/replica/site-files.json', 'stardust/redirects.tsv']) rmSync(join(cwd, f));
  });
  await check('owner_needed: the picture is gone on the source and the page differs only there', async () => { judged(true); const r = await run(); assert.equal(r.code, 3, r.out); assert.match(r.last, /owner_needed · 1 of 2 pages pass, 1 of 1 features, owner 1/); assert.match(r.out, /"detail":"owner_needed: \/b at 360/); });
  await check('open: the menu stopped working; the features are used again because its code changed', async () => { put('blocks/menu/menu.js', '//'); judged(false); const r = await run(); assert.equal(r.code, 2, r.out); assert.match(r.out, /features are used again/); assert.match(r.out, /open — menu \(click-changes\)/); });
  await check('a page that left the live site: its failed verdict keeps nothing open, its redirect does until the sheet has it; it has a count of its own and is not among those that pass', async () => {
    put('blocks/menu/menu.js', MENU); judged(true); const st = JSON.parse(readFileSync(join(cwd, 'stardust/state.json'), 'utf8')); const gone = st.pages.pop(); put('stardust/state.json', st); const doc = readFileSync(join(cwd, 'content/b.html')); for (const f of ['content/b.html', 'stardust/migrated/b.html', 'stardust/migrated/b._meta.json']) rmSync(join(cwd, f));
    put('stardust/gone.json', [{ slug: 'b', url: gone.url, gone: true, published: true, redirect: { from: '/b', to: '/a' }, asked: [{ at: 0, said: 'sends to /a' }, { at: 700000, said: 'sends to /a' }] }]);
    let r = await run(); assert.equal(r.code, 2, r.out); assert.equal(r.out.match(/^open — /gm).length, 1, r.out); assert.match(r.out, /open — 1 page\(s\) that left the live site have a redirect there and none here.*\/b → \/a/); put('redirects.json', { data: [{ Source: '/b', Destination: '/a' }] });
    r = await run(); assert.match(r.out, /for the report — 1 page\(s\) left the live site while it was brought over, asked twice.*\/b \(sends to \/a/); assert.match(r.out, /for the owner's list — 1 page\(s\) that left the live site had been published here/); assert.match(r.last, /1 of 1 pages pass, 1 gone from the live site, 1 of 1 features/); assert.equal(r.code, 0, r.out);
    st.pages.push(gone); put('stardust/state.json', st); writeFileSync(join(cwd, 'content/b.html'), doc); for (const f of ['stardust/gone.json', 'redirects.json']) rmSync(join(cwd, f));
  });
  await check('a page that the live site refuses by itself: nothing of it is open, it is the owner\'s, with a count of its own, and it is not among those that pass', async () => {
    judged(true); rmSync(join(cwd, 'stardust/current/pages/b.html')); const own = { url: `${source.at}/b`, marker: 'HTTP 403', at: '2027-01-01T03:00:00.000Z', own: true }; const stop = (refusals) => put('stardust/replica/live-stopped/127.0.0.1.json', { phase: 'slow', final: false, refusals });
    stop([{ ...own, sure: true }]); const r = await run(); assert.equal(r.code, 3, r.out); assert.match(r.last, /owner_needed · 1 of 2 pages pass, 1 refused by it, 1 of 1 features, owner 1/); assert.doesNotMatch(r.out, /^open — /m); assert.match(r.out, /for the report — 1 page\(s\) are refused by the live site.*\/b \(HTTP 403, 2027-01-01 03:00 UTC\)/); assert.match(r.out, /owner — the live site refuses 1 page\(s\).*: \/b\. To do: say whether/);
    stop([own]); const before = await run(); assert.doesNotMatch(before.out, /refused by it|the live site refuses/, 'no other page answered since: nobody knows that it is its own'); assert.match(before.out, /owner — \/b at 360/); rmSync(join(cwd, 'stardust/replica/live-stopped'), { recursive: true });
  });
  await check('a feedback service on the live page: named in the report with the button that did nothing without it, and on the owner\'s list; it keeps nothing open', async () => {
    judged(false); const at = (w) => `stardust/replica/gates/all-${w}/a`; const was = ['baseline.json', 'actions/record.json'].map((f) => [f, existsSync(join(cwd, at(360), f)) ? readFileSync(join(cwd, at(360), f)) : null]); put(`${at(360)}/baseline.json`, { feedback: ['hotjar.com'] });
    put(`${at(360)}/actions/record.json`, { controls: [{ text: 'Give feedback', did: { none: true } }, { text: 'Feedback form', did: { appeared: [{ k: 'text', t: 'x' }] } }, { text: 'Menu', did: { none: true } }] }); const r = await run(); assert.equal(r.code, 0, r.out);
    assert.match(r.out, /for the report — 1 live page\(s\) ask the feedback service hotjar\.com\..*1 control\(s\) that name feedback did nothing on the live page without it[^\n]*: "Give feedback" on \/a$/m); assert.match(r.out, /for the owner's list — the surveys and feedback boxes of hotjar\.com.*own tag/); assert.match(r.last, /^close-run: done/);
    put(`${at(360)}/baseline.json`, { popups: [{ service: 'Unbounce', says: 'Our calming playlist Listen now' }] }); const p = await run(); assert.equal(p.code, 0, p.out); assert.match(p.out, /for the owner's list — the pop-up of Unbounce "Our calming playlist Listen now" on \/a was closed .* not rebuilt/); assert.doesNotMatch(p.out, /feedback/);
    for (const [f, b] of was) if (b) writeFileSync(join(cwd, at(360), f), b); else rmSync(join(cwd, at(360), f), { force: true }); assert.doesNotMatch((await run()).out, /feedback|pop-up of/);
  });
  await check('a page whose address changed: open until the published sheet has its old one; an address with a "%" is for the owner\'s list', async () => {
    put('blocks/menu/menu.js', MENU); const st = JSON.parse(readFileSync(join(cwd, 'stardust/state.json'), 'utf8')); st.pages[0].url = `${source.at}/a/`; put('stardust/state.json', st); judged(false); put('stardust/redirects.tsv', '/a/\t/a\n'); let r = await run(); assert.equal(r.code, 2, r.out); assert.match(r.out, /open — 1 page\(s\) have another address here.*: \/a\/ → \/a$/m);
    put('redirects.json', { data: [{ Source: '/a/', Destination: '/a' }] }); r = await run(); assert.equal(r.code, 0, r.out); assert.doesNotMatch(r.out, /another address/);
    put('content/cafe.html', page('cafe')); st.pages.push({ slug: 'c', type: 't', url: `${source.at}/caf%C3%A9` }); put('stardust/state.json', st); r = await run(); assert.match(r.out, /for the owner's list — the old address of a page needs a rule at the CDN.*: \/caf%C3%A9 → \/cafe/); assert.doesNotMatch(r.out, /another address/);
  });
} finally { for (const x of [host, source]) { x.s.closeAllConnections(); x.s.close(); } rmSync(cwd, { recursive: true, force: true }); }
console.log(failed ? `\nclose-run-real: ${failed} check(s) failed` : '\nclose-run-real: all checks passed'); process.exit(failed ? 1 : 0);
