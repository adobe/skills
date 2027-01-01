#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * gone.mjs: a page the live site takes away while it is brought over leaves the list after two askings; a server in trouble, a waiting page, the home page
 * and a site that answers so for everything never do. The second half freezes with a real Chrome and local servers.   Run: node gone.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { join } from 'node:path';
import { goneAnswer, goneLines, mostGone, redirectOf } from '../gone.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1500)}`); } };
const at = 'https://example.com/a'; const says = (now, code = 8) => goneAnswer(code, `reference: not frozen — SOURCE CHANGED: ${at} now ${now}\n`);
await check('404, 410 and another address say that a page is gone; anything else is no answer about it', () => {
  assert.deepEqual(says('HTTP 404'), { said: 'HTTP 404', to: null }); assert.deepEqual(says('HTTP 410'), { said: 'HTTP 410', to: null }); assert.equal(says('https://example.com/b?x=1').to, 'https://example.com/b?x=1'); assert.deepEqual(says('https://example.com/page-not-found'), { said: 'sends to /page-not-found', to: null });
  for (const u of ['https://queue.example.net/?c=1', 'https://example.com/login', 'https://example.com/maintenance.html', 'https://login.example.com/', 'https://example.com/error/503', 'https://example.com/captcha/x']) assert.equal(says(u), null, u); assert.ok(says('https://example.com/terrorism').to && says('https://example.com/authors').to);
  assert.equal(says('HTTP 404', 1), null); assert.equal(says('HTTP 404', 3), null); assert.equal(goneAnswer(8, 'nothing'), null);
});
await check('the redirect leads to the new site\'s own address, or outside; none where nobody is sent anywhere', () => {
  assert.deepEqual(redirectOf('https://example.com/Old/', 'https://www.example.com/New_Page.html'), { from: '/Old/', to: '/new-page' }); assert.deepEqual(redirectOf(at, 'https://other.test/x'), { from: '/a', to: 'https://other.test/x' }); assert.equal(redirectOf(at, null), null); assert.equal(redirectOf(at, 'https://example.com/a?ref=1#x')?.to, '/a?ref=1'); assert.equal(redirectOf(at, 'https://www.example.com/a'), null); assert.ok(redirectOf('https://example.com/caf%C3%A9', 'https://example.com/').cdn);
});
await check('the report has their own count, and a redirect the published sheet lacks is open', () => {
  const row = (p, more) => ({ slug: p, url: `https://example.com/${p}`, gone: true, asked: [{ at: 0, said: 'HTTP 404' }, { at: 700000, said: 'HTTP 404' }], ...more }); const rows = [row('a'), row('b', { redirect: { from: '/b', to: '/c' }, published: true }), { ...row('open'), gone: undefined }];
  let l = goneLines(rows); assert.equal(l.count, 2); assert.match(l.report[0], /^2 page\(s\) left the live site.*not counted as passed: \/a \(HTTP 404, 1970-01-01 00:00 and 1970-01-01 00:11 UTC\); \/b/); assert.match(l.open[0], /\/b → \/c/); assert.match(l.owner[0], /1 page\(s\).*still are: \/b/); l = goneLines(rows, new Set(['/b'])); assert.deepEqual(l.open, []); assert.deepEqual(goneLines([]), { count: 0, report: [], owner: [], open: [] });
});
await check('up to a fifth of a list can be gone, three of a small one', () => { assert.deepEqual([5, 20, 500].map(mostGone), [3, 4, 100]); });

// 127.0.0.1 is never a live site for the capture: what is gone is asked of this machine's own address
const lan = Object.values(networkInterfaces()).flat().find((i) => i && i.family === 'IPv4' && !i.internal)?.address; if (!lan) { console.log('skip  the freeze (this machine has no address of its own)'); process.exit(failed ? 1 : 0); }
const CSS = 'body{margin:0;font:16px/24px sans-serif}main{height:900px;background:#eef}\n'; const W = [360, 768]; const AGAIN = 2500;
const site = async (name, slugs, of) => { const n = {}; const first = {}; const t = await siteFixture(name, { slugs, css: CSS, width: W.join(','), liveHost: lan, env: { STARDUST_LIVE_PACE_MS: '0', STARDUST_LARGE: '2', STARDUST_GONE_MS: String(AGAIN) }, body: (p) => `<main><h1>Page ${p}</h1></main>`, headers: (p, side) => (side === 'live' && of[p] && of[p].to ? { location: of[p].to } : {}),
  status: (p, side) => { if (side !== 'live') return 200; n[p] = (n[p] || 0) + 1; first[p] = first[p] || Date.now(); const x = of[p]; return x ? (x.status && (!x.for || n[p] <= x.for) ? x.status : 200) : 200; } }); return t && { ...t, n, first, list: () => JSON.parse(t.get('stardust/state.json')).pages.map((p) => p.slug), gone: () => (existsSync(join(t.cwd, 'stardust/gone.json')) ? JSON.parse(t.get('stardust/gone.json')) : []), has: (p, w) => existsSync(join(t.cwd, `stardust/replica/gates/all-${w}/${p}/baseline.json`)) }; };
const slugs = ['stays', 'lost', 'moved', 'short', 'busy']; const t = await site('gone', slugs, { lost: { status: 404 }, moved: { status: 302, to: '/stays' }, short: { status: 404, for: 1 }, busy: { status: 503 } });
if (!t) process.exit(failed ? 1 : 0);
t.put('content/.deploy-ledger.json', JSON.stringify({ '/lost': { status: 'live' } })); t.put('stardust/redirects.tsv', '/x\t/y');
let r = await t.freeze('--max-browsers', '1');
await t.check('404 twice: out of the list, its document kept aside, no redirect; it was asked twice only, some time apart', () => {
  assert.deepEqual(t.list(), ['stays', 'short', 'busy'], r.out); assert.equal(t.n.lost, 2, r.out); const g = t.gone().find((x) => x.slug === 'lost'); assert.ok(g.gone && g.published && !g.redirect); assert.ok(g.asked[1].at - g.asked[0].at >= AGAIN); assert.ok(!existsSync(join(t.cwd, 'content/lost.html')) && existsSync(join(t.cwd, 'stardust/gone/lost.html'))); assert.ok(!t.get('stardust/rollout/coverage/pages.json').includes('"lost"'));
  assert.match(r.out, /NOW: freeze lost 360: NOT captured: the live page is gone \(HTTP 404\)/); assert.match(r.out, /NOW: 2 page\(s\) are gone from the live site, asked twice, and out of the list/);
});
await t.check('sent elsewhere twice: a row to where the live site leads, and the rows that were there stay', () => { assert.equal(t.get('stardust/redirects.tsv'), '/x\t/y\n/moved\t/stays\n'); assert.deepEqual(t.gone().find((x) => x.slug === 'moved').redirect, { from: '/moved', to: '/stays' }); });
await t.check('gone once and there again: captured at every width, in the list, no trace left', () => { assert.ok(W.every((w) => t.has('short', w)), r.out); assert.ok(!t.gone().some((x) => x.slug === 'short')); });
await t.check('a server in trouble is never gone: the page stays in the list and is not ready', () => { assert.ok(!t.gone().some((x) => x.slug === 'busy')); assert.ok(!t.has('busy', 360)); assert.equal(r.code, 2); assert.match(r.out, /freeze: 4 of 6 references ready \(3 pages × 2 widths.*2 page\(s\) gone from the live site, out of the list/); });
const counts = () => JSON.parse(t.get('stardust/rollout/progress.json')).counts;
await t.check('a large site: freeze and check write how many pages were taken and judged (true-counts.mjs), no page that is gone among those that pass', async () => {
  assert.equal(counts().captured.pages, 2); assert.equal(counts().captured.pictures, 4); const c = await t.run('--only', 'stays,short'); assert.deepEqual(counts().judged, { pages: 2, passed: 2, of: 3 }, c.out); assert.ok(counts().captured);
});
await t.check('a page asked once by an earlier freeze is asked once more, not twice, and the next freeze knows nothing of those that left', async () => {
  const before = t.n.lost; const s = JSON.parse(t.get('stardust/state.json')); s.pages.push({ slug: 'lost', url: s.pages[0].url.replace('stays', 'lost'), type: 'lost' }); t.put('stardust/state.json', JSON.stringify(s)); t.put('stardust/gone.json', JSON.stringify([{ slug: 'lost', url: s.pages.at(-1).url, to: null, asked: [{ at: Date.now() - 60000, said: 'HTTP 404' }] }]));
  r = await t.freeze('--only', 'stays,lost'); assert.equal(r.code, 0, r.out); assert.ok(t.n.lost - before <= W.length, 'its widths may be under way together'); assert.ok(!t.list().includes('lost')); const all = t.n.lost; r = await t.freeze('--only', 'stays'); assert.equal(t.n.lost, all); assert.doesNotMatch(r.out, /gone/);
});
await t.check('a whole site that answers so is the site: nothing leaves the list', async () => {
  const l = ['a', 'b', 'c', 'd', 'e']; const u = await site('gone-all', l, Object.fromEntries(l.map((p) => [p, { status: 404 }]))); try { r = await u.freeze('--max-browsers', '2'); assert.equal(r.code, 2, r.out); assert.deepEqual(u.list(), l); assert.match(r.out, /5 of 5 pages answer that they are gone, more than a fifth/); assert.match(r.out, /freeze: 0 of 10 references ready \(5 pages/); } finally { rmSync(u.cwd, { recursive: true, force: true }); } // t.end() ends its servers with the process
});
if (failed) process.exitCode = 1; await t.end();
