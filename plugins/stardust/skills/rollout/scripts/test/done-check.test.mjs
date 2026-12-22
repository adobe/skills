#!/usr/bin/env node
// skills/rollout/scripts/test/done-check.test.mjs — the completion verdict of done-check.mjs: each gap fires
// on its own condition and only then (unfinished rows, failed rows and failed gate rows, delivered rows the
// live host does not serve (a path the host keeps answering 429 is rate-limited, never not live), open P1 findings the optimize gate would count, a rollout whose last I-dashboard
// line is not an `end`, delivered pages without a published DA library, source URL forms the live host 404s); a clean run is complete; the live probe keeps input order and treats non-200 and
// network errors as not live; a migration project's header must be proven (header_parity: contract, comparison,
// profile by flow, widths, live host, undecided errors); a row redirects.tsv sends to a delivered row is handled; a hands-off reskin
// run lists what waits for the owner and ends incomplete; the CLI exits 0 / 1 / 2 / 3 and --offline says the probe was skipped. Offline: the
// probe runs against a stub fetch. --help writes nothing.
// Run: node plugins/stardust/skills/rollout/scripts/test/done-check.test.mjs
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareChrome, deliveredPaths, doneGaps, headerGap, openP1, parseRedirects, previewTwinOf, probeLive, probeSourceForms, readGateTables, readWideTables, redirectedRows, redirectOf, reskinLeft, rolloutEnded, siteIndexGap, sourceUrlForms, unitsAdvisories, wideAdvisories } from '../done-check.mjs';
import { SOURCE_PARITY_PREFIX, edsFetcher, libraryGap, publicUrl } from '../lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'done-check.mjs');
let failed = 0;
const tests = [];
const check = (name, fn) => tests.push([name, fn]);

// --- fixtures -------------------------------------------------------------------------------------
const row = (slug, path, status, gate) => ({ slug, path, delivery: { status, ...(gate === undefined ? {} : { gate: { pass: gate } }) } });
const CLEAN_PAGES = [row('home', '/', 'verified', true), row('about', '/about', 'verified', true)];
const ENDED = [
  { skill: 'stardust:rollout', phase: 'I-dashboard', event: 'start' },
  { skill: 'stardust:rollout', phase: 'I-dashboard', event: 'end' },
];
const finding = (severity, status, evidence = 'x') => ({ id: `${severity}-${status}-${evidence}`, severity, status, fixability: evidence.startsWith(SOURCE_PARITY_PREFIX) ? 'out-of-scope' : 'platform-migration', evidence });

// --- pure verdict ---------------------------------------------------------------------------------
check('publicUrl: a folder index is served at /a/ (its migrated file is …/index.html); leaves, the root and --new rows keep their path', () => {
  assert.equal(publicUrl({ path: '/en/news', source: { migratedHtml: 'stardust/migrated/en/news/index.html' } }), '/en/news/');
  assert.equal(publicUrl({ path: '/en/news/story', source: { migratedHtml: 'stardust/migrated/en/news/story.html' } }), '/en/news/story');
  assert.equal(publicUrl({ path: '/', source: { migratedHtml: 'stardust/migrated/index.html' } }), '/');
  assert.equal(publicUrl({ path: '/search', source: { migratedHtml: 'https://example.com:search' } }), '/search');
});
check('deliveredPaths probes a folder index at /a/, which a 200-only HEAD accepts (/a 404s)', async () => {
  const pages = [{ path: '/en/news', source: { migratedHtml: 'm/en/news/index.html' }, delivery: { status: 'verified' } }];
  assert.deepEqual(deliveredPaths(pages), ['/en/news/']);
  const served = { '/en/news/': 200, '/en/news': 404 };
  assert.deepEqual(await probeLive('https://example.com', deliveredPaths(pages), { fetchImpl: async (u) => ({ status: served[new URL(u).pathname] }) }), { missing: [], rateLimited: [] });
});
check('a clean run is complete, with the live probe recorded as run', () => {
  const v = doneGaps({ pages: CLEAN_PAGES, findings: [], ledgerLines: ENDED, notLive: [] });
  assert.deepEqual(v, { complete: true, gaps: [], liveChecked: true });
});

check('unfinished counts every not-yet-verified status, and only those', () => {
  const pages = ['pending', 'content-pending', 'converting', 'deployed', 'stale', 'verified', 'failed'].map((s, i) => row(`p${i}`, `/p${i}`, s));
  const v = doneGaps({ pages, ledgerLines: ENDED, notLive: [] });
  assert.ok(v.gaps.includes('pages_unfinished:5'), v.gaps.join(' | '));
});

check('failed lists failed rows and rows whose gate failed, by path', () => {
  const pages = [row('a', '/a', 'failed'), row('b', '/b', 'verified', false), row('c', '/c', 'verified', true)];
  const v = doneGaps({ pages, ledgerLines: ENDED, notLive: [] });
  assert.ok(v.gaps.includes('pages_failed:2: /a, /b'), v.gaps.join(' | '));
});

check('not-live lists the probe misses; an offline run neither reports it nor claims it checked', () => {
  const live = doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: ['/about'] });
  assert.ok(live.gaps.includes('pages_not_live:1: /about'));
  const offline = doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: null });
  assert.equal(offline.complete, true);
  assert.equal(offline.liveChecked, false);
});

check('open P1 counts open and in-progress P1s, never source parity, accepted, fixed or P2', () => {
  const findings = [finding('P1', 'open'), finding('P1', 'in-progress'), finding('P1', 'open', `${SOURCE_PARITY_PREFIX}same on source`),
    finding('P1', 'accepted'), finding('P1', 'fixed'), finding('P2', 'open')];
  assert.equal(openP1(findings).length, 2);
  assert.ok(doneGaps({ pages: CLEAN_PAGES, findings, ledgerLines: ENDED, notLive: [] }).gaps.includes('open_p1:2'));
});

check('the rollout is ended only when its LAST I-dashboard line is an end', () => {
  assert.equal(rolloutEnded([]), false);
  assert.equal(rolloutEnded(ENDED), true);
  assert.equal(rolloutEnded([...ENDED, { skill: 'stardust:rollout', phase: 'I-dashboard', event: 'start' }]), false);
  assert.equal(rolloutEnded([{ skill: 'stardust:replica', phase: 'I-dashboard', event: 'end' }]), false);
  assert.ok(doneGaps({ pages: CLEAN_PAGES, ledgerLines: [], notLive: [] }).gaps.includes('rollout_incomplete'));
});
check('--track: an earlier pass\'s I-dashboard end never completes this pass; only its own track\'s last line counts', () => {
  const dash = (event, track) => ({ skill: 'stardust:rollout', phase: 'I-dashboard', event, ...(track ? { track } : {}) });
  const opened = [dash('start'), dash('end'), { skill: 'stardust:replica', phase: 'extend', event: 'start', track: 'x1' }];
  assert.equal(rolloutEnded(opened), true, 'untracked: the first pass\'s end');
  assert.equal(rolloutEnded(opened, 'x1'), false, 'x1 has no I-dashboard line yet');
  assert.ok(doneGaps({ pages: CLEAN_PAGES, ledgerLines: opened, notLive: [], track: 'x1' }).gaps.includes('rollout_incomplete'));
  const done = [...opened, dash('start', 'x1'), dash('end', 'x1')];
  assert.equal(rolloutEnded(done, 'x1'), true);
  assert.equal(rolloutEnded([...done, dash('start', 'x2')], 'x1'), true, 'another track re-opening does not touch x1');
  assert.equal(rolloutEnded([...done, dash('start', 'x2')], 'x2'), false);
});

check('library_missing fires only when a page was delivered and the library is not published', () => {
  assert.deepEqual(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: [], library: 'library_missing' }).gaps, ['library_missing']);
  assert.deepEqual(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: [], library: null }).gaps, []);
  assert.deepEqual(doneGaps({ pages: [row('a', '/a', 'pending')], ledgerLines: ENDED, notLive: [], library: 'library_missing' }).gaps, ['pages_unfinished:1']);
});

check('libraryGap: absent marker, another DA site, and delivered pages the library never read', () => {
  const da = { org: 'o', site: 's' };
  assert.equal(libraryGap(null, { da, delivered: ['/'] }), 'library_missing');
  assert.equal(libraryGap({ org: 'o', site: 's', pages: ['/', '/about'] }, { da, delivered: ['/', '/about'] }), null);
  assert.match(libraryGap({ org: 'o', site: 'old', pages: ['/'] }, { da, delivered: ['/'] }), /^library_missing:published to o\/old, site\.da is o\/s/);
  assert.match(libraryGap({ org: 'o', site: 's', pages: ['/'] }, { da, delivered: ['/', '/about'] }), /^library_missing:stale: 1 delivered page\(s\) not in the library: \/about — re-run da-library\.mjs$/);
  assert.equal(libraryGap({ pages: ['/'] }, { delivered: ['/'] }), null, 'no site.da: only staleness is checked');
  const many = Array.from({ length: 23 }, (_, i) => `/p${i}`);
  assert.match(libraryGap({ org: 'o', site: 's', pages: [] }, { da, delivered: many }), /stale: 23 .*, … \(\+3\) — re-run/);
});

check('libraryGap: a page re-delivered after the library ran is stale even though the library read it', () => {
  const marker = { org: 'o', site: 's', pages: ['/', '/about'], at: '2026-05-01T10:00:00.000Z' };
  const da = { org: 'o', site: 's' };
  const at = (path, deployedAt) => ({ path, deployedAt });
  assert.equal(libraryGap(marker, { da, delivered: [at('/', '2026-05-01T09:00:00.000Z'), at('/about', null)] }), null, 'delivered before the run, or no deployedAt');
  assert.match(libraryGap(marker, { da, delivered: [at('/', '2026-05-01T09:00:00.000Z'), at('/about', '2026-05-01T11:00:00.000Z')] }), /^library_missing:stale: 1 page\(s\) re-delivered after it ran: \/about — re-run da-library\.mjs$/);
  assert.match(libraryGap(marker, { da, delivered: [at('/about', '2026-05-01T11:00:00.000Z'), at('/new', null)] }), /^library_missing:stale: 1 delivered page\(s\) not in the library: \/new; 1 page\(s\) re-delivered after it ran: \/about — re-run/);
  assert.equal(libraryGap({ pages: ['/'] }, { delivered: [at('/', '2026-05-01T11:00:00.000Z')] }), null, 'a marker without `at` cannot be dated');
});

check('gaps come in a fixed order and long path lists are capped', () => {
  const many = Array.from({ length: 25 }, (_, i) => row(`f${i}`, `/f${i}`, 'failed'));
  const v = doneGaps({ pages: [row('u', '/u', 'pending'), row('d', '/d', 'deployed'), ...many], findings: [finding('P1', 'open')], ledgerLines: [], notLive: ['/x'], library: 'library_missing' });
  assert.deepEqual(v.gaps.map((g) => g.split(':')[0]), ['pages_unfinished', 'pages_failed', 'pages_not_live', 'open_p1', 'library_missing', 'rollout_incomplete']);
  assert.match(v.gaps[1], /, … \(\+5\)$/);
});

check('only deployed and verified rows are probed', () => {
  assert.deepEqual(deliveredPaths([row('a', '/a', 'deployed'), row('b', '/b', 'verified'), row('c', '/c', 'pending'), row('d', '/d', 'failed')]), ['/a', '/b']);
});

// --- live probe (stub fetch) ----------------------------------------------------------------------
check('the probe HEADs each path on the host, keeps input order, and counts non-200 and errors as missing', async () => {
  const seen = [];
  const fetchImpl = async (url, opts) => {
    seen.push([url, opts.method]);
    if (url.endsWith('/gone')) return { status: 404 };
    if (url.endsWith('/moved')) return { status: 301 };
    if (url.endsWith('/boom')) throw new Error('network');
    return { status: 200 };
  };
  const missing = await probeLive('main--site--org.aem.live', ['/', '/boom', '/ok', '/gone', '/moved'], { fetchImpl, concurrency: 2 });
  assert.deepEqual(missing, { missing: ['/boom', '/gone', '/moved'], rateLimited: [] });
  assert.ok(seen.every(([u, m]) => u.startsWith('https://main--site--org.aem.live/') && m === 'HEAD'));
});

// --- source URL forms (stub fetch) ----------------------------------------------------------------
const sourced = (slug, path, sourceUrl, status = 'verified') => ({ ...row(slug, path, status), source: { sourceUrl } });
check('the source URL forms: the source path as written, plus its .html-dropped form when the source used .html; no slash variant the source did not write', () => {
  assert.deepEqual(sourceUrlForms(sourced('a', '/a', 'https://src.test/a')), ['/a']);
  assert.deepEqual(sourceUrlForms(sourced('a', '/a', 'https://src.test/a/?x=1')), ['/a/']);
  assert.deepEqual(sourceUrlForms(sourced('a', '/a', 'https://src.test/a.html')), ['/a.html', '/a']);
  assert.deepEqual(sourceUrlForms(sourced('a', '/a', 'https://src.test/a/index.html')), ['/a/index.html', '/a/']);
  assert.deepEqual(sourceUrlForms(sourced('home', '/', 'https://src.test/')), ['/']);
  assert.deepEqual(sourceUrlForms(row('b', '/b', 'verified')), ['/b'], 'no sourceUrl: the row path');
});

check('source_url_404: a leaf /a that answers 200 while /a/ answers 404 is complete (EDS leaves 404 on a trailing slash)', async () => {
  const seen = [];
  const fetchImpl = async (url) => { const p = new URL(url).pathname; seen.push(p); return { status: p === '/developer/tutorial' ? 200 : 404 }; };
  const pages = [sourced('t', '/developer/tutorial', 'https://src.test/developer/tutorial')];
  const { failing } = await probeSourceForms('main--site--org.aem.live', pages, { flow: 'reskin', fetchImpl });
  assert.deepEqual(failing, []);
  assert.deepEqual(seen, ['/developer/tutorial'], 'the slash form is never probed');
  assert.equal(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: [], sourceUrl404: failing, library: null }).complete, true);
});

check('source_url_404 is reskin-only: replica, redesign and a project without a flow are not probed', async () => {
  let calls = 0;
  const fetchImpl = async () => { calls += 1; return { status: 404 }; };
  const pages = [sourced('a', '/a', 'https://src.test/a/')];
  for (const flow of ['replica', 'redesign', null]) assert.equal(await probeSourceForms('main--site--org.aem.live', pages, { flow, fetchImpl }), null, String(flow));
  assert.equal(calls, 0);
  assert.equal(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: [], sourceUrl404: null, library: null }).complete, true);
});

check('source_url_404: /a 404 while /a/ answers 200 is a gap; a 301 is ok; only delivered rows are probed, HEAD without following', async () => {
  const seen = [];
  const served = { '/what-is-evh': 404, '/what-is-evh/': 200, '/moved': 301, '/moved/': 200, '/b': 308, '/b/': 200, '/c.html': 500, '/c': 200, '/c/': 200 };
  const fetchImpl = async (url, opts) => { seen.push([new URL(url).pathname, opts.method, opts.redirect]); return { status: served[new URL(url).pathname] ?? 404 }; };
  const pages = [sourced('evh', '/what-is-evh', 'https://src.test/what-is-evh'), sourced('m', '/moved', 'https://src.test/moved'), sourced('b', '/b', 'https://src.test/b/'), sourced('c', '/c', 'https://src.test/c.html'), sourced('p', '/p', 'https://src.test/p', 'pending')];
  const { failing } = await probeSourceForms('https://main--site--org.aem.live/', pages, { flow: 'reskin', fetchImpl, concurrency: 3 });
  assert.deepEqual(failing, ['/what-is-evh', '/c.html']);
  assert.ok(seen.every(([, m, r]) => m === 'HEAD' && r === 'manual'));
  assert.ok(!seen.some(([p]) => p.startsWith('/p')), 'a pending row is not probed');
  const v = doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: [], sourceUrl404: failing, library: null });
  assert.deepEqual(v.gaps, ['source_url_404:2: /what-is-evh, /c.html']);
  assert.equal(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: [], sourceUrl404: [], library: null }).complete, true);
  const ordered = doneGaps({ pages: CLEAN_PAGES, ledgerLines: [], notLive: ['/x/'], sourceUrl404: ['/x'], library: null }).gaps;
  assert.deepEqual(ordered, ['pages_not_live:1: /x/', 'source_url_404:1: /x', 'rollout_incomplete'], 'right after pages_not_live');
});

// --- a host that answers 429 (a fake clock: nothing waits for real) --------------------------------
const fakeTime = () => { let t = 0; return { now: () => t, sleep: async (ms) => { t += ms; } }; };
check('live_probe_rate_limited: a path the host keeps answering 429 is rate-limited, never not live; the host gets no more requests, and the source forms are not sent', async () => {
  let sent = 0;
  const fetchImpl = async (url) => { sent += 1; return new URL(url).pathname === '/ok' ? { status: 200 } : { status: 429, headers: new Headers() }; };
  const request = edsFetcher({ fetchImpl, ...fakeTime() });
  const live = await probeLive('main--site--org.aem.live', ['/ok', '/a', '/b', '/gone'], { request, concurrency: 1 });
  assert.deepEqual(live, { missing: [], rateLimited: ['/a', '/b', '/gone'] });
  assert.equal(sent, 6, 'the /ok answer, then one request per hold for /a (5); /b and /gone are never sent');
  const forms = await probeSourceForms('main--site--org.aem.live', [sourced('a', '/a', 'https://src.test/a.html')], { flow: 'reskin', request });
  assert.deepEqual(forms, { failing: [], rateLimited: ['/a.html', '/a'] });
  assert.equal(sent, 6, 'a blocked host is not asked again in the same run');
  const v = doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: live.missing, sourceUrl404: forms.failing, rateLimited: [...live.rateLimited, ...forms.rateLimited], library: null });
  assert.deepEqual(v.gaps, ['live_probe_rate_limited:5: /a, /b, /gone, /a.html, /a — the live host answered 429: wait 10 minutes, then run done-check again (never republish for it)']);
  assert.equal(v.complete, false);
});
check('a 429 once, then 200: the page is live after the retry, no gap', async () => {
  let n = 0;
  const request = edsFetcher({ fetchImpl: async () => { n += 1; return n === 1 ? { status: 429, headers: new Headers() } : { status: 200 }; }, ...fakeTime() });
  const live = await probeLive('main--site--org.aem.live', ['/a'], { request });
  assert.deepEqual(live, { missing: [], rateLimited: [] });
  assert.equal(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, notLive: live.missing, rateLimited: live.rateLimited, library: null }).complete, true);
});
check('live_probe_rate_limited comes right after source_url_404', () => {
  const gaps = doneGaps({ pages: CLEAN_PAGES, ledgerLines: [], notLive: ['/x/'], sourceUrl404: ['/x'], rateLimited: ['/y'], library: null }).gaps;
  assert.deepEqual(gaps.map((g) => g.split(':')[0]), ['pages_not_live', 'source_url_404', 'live_probe_rate_limited', 'rollout_incomplete']);
});

// --- CLI ------------------------------------------------------------------------------------------
function project({ pages = CLEAN_PAGES, ledger = ENDED, liveHost, library = true, libraryAt, siteIndex = true } = {}) {
  const proj = mkdtempSync(join(tmpdir(), 'done-check-'));
  const out = join(proj, 'stardust', 'rollout');
  mkdirSync(join(out, 'coverage'), { recursive: true });
  if (library) { mkdirSync(join(out, 'library'), { recursive: true }); writeFileSync(join(out, 'library', 'published.json'), JSON.stringify({ pages: (pages || []).map((p) => p.path), at: libraryAt })); }
  if (pages) writeFileSync(join(out, 'coverage', 'pages.json'), JSON.stringify({ pages }));
  if (siteIndex) writeFileSync(join(proj, 'stardust', 'site-index.json'), JSON.stringify({ _provenance: { writtenAt: new Date().toISOString() } }));
  writeFileSync(join(out, 'rollout.json'), JSON.stringify(liveHost ? { site: { liveHost } } : {}));
  writeFileSync(join(proj, 'stardust', 'status.jsonl'), ledger.map((l) => JSON.stringify(l)).join('\n'));
  return proj;
}
const run = (proj, args) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd: proj, encoding: 'utf8' });

check('CLI: --help prints the usage header and writes nothing', () => {
  const proj = project();
  const before = readdirSync(join(proj, 'stardust')).join();
  const r = run(proj, ['--help']);
  assert.equal(r.status, 0);
  assert.match(r.stdout, /pages_not_live/);
  assert.equal(readdirSync(join(proj, 'stardust')).join(), before);
  rmSync(proj, { recursive: true, force: true });
});

check('CLI: a clean offline run exits 0 and the JSON says the probe was skipped', () => {
  const proj = project();
  const r = run(proj, ['--offline', '--json']);
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), { complete: true, gaps: [], liveChecked: false });
  rmSync(proj, { recursive: true, force: true });
});

check('CLI --track: an earlier untracked I-dashboard end and none for the open pass — x1 is incomplete (exit 1); a missing, blank or flag-shaped name exits 2, never the untracked verdict', () => {
  const proj = project({ ledger: [...ENDED, { skill: 'stardust:replica', phase: 'extend', event: 'start', track: 'x1' }] });
  assert.equal(run(proj, ['--offline']).status, 0, 'untracked: the first pass is complete');
  const r = run(proj, ['--offline', '--track', 'x1']);
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stdout, /^rollout_incomplete$/m);
  const done = project({ ledger: [...ENDED, { skill: 'stardust:rollout', phase: 'I-dashboard', event: 'start', track: 'x1' }, { skill: 'stardust:rollout', phase: 'I-dashboard', event: 'end', track: 'x1' }] });
  assert.equal(run(done, ['--offline', '--track', 'X1']).status, 0, 'X1 is the ledger\'s x1 (lower-cased like the writer)');
  rmSync(done, { recursive: true, force: true });
  for (const tail of [['--track'], ['--track', ''], ['--track', '--offline'], ['--track', ' '], ['--track', 'x_1']]) {
    const bad = run(proj, ['--offline', ...tail]);
    assert.equal(bad.status, 2, `${JSON.stringify(tail)}: ${bad.stdout}${bad.stderr}`);
    assert.match(bad.stderr, /--track needs a track name/);
  }
});

check('siteIndexGap: none before a delivery; missing without site-index.json; stale when written before the last (re-)delivery', () => {
  const d = (at) => ({ slug: 'a', path: '/a', delivery: { status: 'verified', deployedAt: at, verifiedAt: at } });
  assert.equal(siteIndexGap(null, [row('a', '/a', 'pending')]), null);
  assert.equal(siteIndexGap(null, [d('2026-01-02T00:00:00Z')]), 'site_index_missing');
  assert.equal(siteIndexGap({ _provenance: { writtenAt: '2026-01-03T00:00:00Z' } }, [d('2026-01-02T00:00:00Z')]), null);
  assert.match(siteIndexGap({ _provenance: { writtenAt: '2026-01-01T00:00:00Z' } }, [d('2026-01-02T00:00:00Z')]), /^site_index_missing:stale/);
  assert.match(siteIndexGap({}, [d('2026-01-02T00:00:00Z')]), /^site_index_missing:stale/);
  assert.deepEqual(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, siteIndex: 'site_index_missing' }).gaps, ['site_index_missing']);
});

check('CLI: delivered pages without stardust/site-index.json are not complete', () => {
  const proj = project({ siteIndex: false });
  const r = run(proj, ['--offline']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.trim().split('\n'), ['site_index_missing', '✗ 1 gap(s) (live probe skipped: --offline)']);
  rmSync(proj, { recursive: true, force: true });
});

check('CLI: delivered pages without library/published.json are not complete (library-rows.json alone is a dry run)', () => {
  const proj = project({ library: false });
  mkdirSync(join(proj, 'stardust', 'rollout', 'library'), { recursive: true });
  writeFileSync(join(proj, 'stardust', 'rollout', 'library', 'library-rows.json'), '[]');
  const r = run(proj, ['--offline']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.trim().split('\n'), ['library_missing', '✗ 1 gap(s) (live probe skipped: --offline)']);
  rmSync(proj, { recursive: true, force: true });
});

check('CLI: a page re-delivered (coverage deployedAt) after the library ran is a library gap', () => {
  const pages = [{ ...row('a', '/a', 'deployed'), delivery: { status: 'deployed', deployedAt: '2026-05-01T11:00:00.000Z' } }];
  const proj = project({ pages, libraryAt: '2026-05-01T10:00:00.000Z' });
  const r = run(proj, ['--offline']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^library_missing:stale: 1 page\(s\) re-delivered after it ran: \/a — re-run da-library\.mjs$/m);
  rmSync(proj, { recursive: true, force: true });
});

check('CLI: gaps exit 1, one line each, then the summary line', () => {
  const proj = project({ pages: [row('a', '/a', 'pending')], ledger: [] });
  const r = run(proj, ['--offline']);
  assert.equal(r.status, 1);
  assert.deepEqual(r.stdout.trim().split('\n'), ['pages_unfinished:1', 'rollout_incomplete', '✗ 2 gap(s) (live probe skipped: --offline)']);
  rmSync(proj, { recursive: true, force: true });
});

check('redirects: a row whose path redirects to a delivered row is handled, not unfinished; to an undelivered target it stays unfinished', () => {
  const pages = [...CLEAN_PAGES, row('old', '/old', 'pending'), row('moved', '/moved', 'redirected'), row('lost', '/lost', 'pending'), row('next', '/next', 'pending')];
  const redirects = parseRedirects('# old\tnew\n/old\t/about\n/moved.html\t/\n/lost\t/next\n');
  assert.deepEqual(redirectOf(pages[2], pages, redirects), { to: '/about', handled: true, why: 'redirected to /about' });
  assert.deepEqual(redirectOf(pages[4], pages, redirects), { to: '/next', handled: false, why: 'target /next is pending, not delivered' });
  assert.equal(redirectOf(pages[5], pages, redirects), null);
  assert.deepEqual(redirectedRows(pages, redirects).map((p) => p.slug), ['old', 'moved']);
  assert.deepEqual(doneGaps({ pages, ledgerLines: ENDED, redirects }).gaps, ['pages_unfinished:2']);
  assert.deepEqual(doneGaps({ pages: pages.slice(0, 4), ledgerLines: ENDED, redirects }), { complete: true, gaps: [], liveChecked: false });
  assert.deepEqual(doneGaps({ pages: pages.slice(0, 4), ledgerLines: ENDED }).gaps, ['pages_unfinished:2'], 'no redirects.tsv: a redirected row is unfinished');
});

check('CLI: with --redirects a redirected row is listed as redirected, not counted unfinished', () => {
  const proj = project({ pages: [...CLEAN_PAGES, row('old', '/old', 'redirected')] });
  writeFileSync(join(proj, 'stardust', 'redirects.tsv'), '/old\t/about\n');
  const r = run(proj, ['--offline', '--redirects', 'stardust/redirects.tsv']);
  assert.equal(r.status, 0, r.stdout);
  assert.deepEqual(r.stdout.trim().split('\n'), ['✓ complete (live probe skipped: --offline)', 'redirected: /old → /about']);
  rmSync(proj, { recursive: true, force: true });
});

check('CLI: only a reskin run reads stardust/redirects.tsv without --redirects; any other flow is unchanged', () => {
  const proj = project({ pages: [...CLEAN_PAGES, row('old', '/old', 'redirected')] });
  writeFileSync(join(proj, 'stardust', 'redirects.tsv'), '/old\t/about\n');
  const other = run(proj, ['--offline']);
  assert.match(other.stdout, /pages_unfinished:1/, 'no flow: the file is not read');
  assert.doesNotMatch(other.stdout, /redirected:/);
  writeFileSync(join(proj, 'stardust', 'state.json'), JSON.stringify({ flow: 'reskin', pages: [] }));
  const reskin = run(proj, ['--offline']);
  assert.match(reskin.stdout, /redirected: \/old → \/about/, 'reskin: read by default');
  assert.doesNotMatch(reskin.stdout, /pages_unfinished/);
  rmSync(proj, { recursive: true, force: true });
});

check('hands-off: a row waiting for the owner is left, not a gap; incomplete only when nothing else is open; no handsOff, no new keys', () => {
  const pages = [...CLEAN_PAGES, row('b', '/b', 'pending'), row('c', '/c', 'failed')];
  const handsOff = { waiting: { b: 'archetype a of type article waits for the owner: figma.geometry FAIL' }, items: [{ slug: 'a', item: 'figma.geometry', reason: 'needs-owner: off by 3px' }, { slug: 'b', item: 'held', reason: 'out of fix rounds' }] };
  const v = doneGaps({ pages, ledgerLines: ENDED, handsOff });
  assert.deepEqual(v.gaps, ['pages_failed:1: /c'], 'a row nobody waits on stays a gap');
  assert.equal(v.status, 'gaps'); assert.equal(v.complete, false);
  assert.deepEqual(v.left, ['/b unpublished — archetype a of type article waits for the owner: figma.geometry FAIL', 'a figma.geometry — needs-owner: off by 3px'], 'a held item whose row is listed is not repeated');
  const inc = doneGaps({ pages: pages.slice(0, 3), ledgerLines: ENDED, handsOff });
  assert.deepEqual([inc.complete, inc.status, inc.gaps], [false, 'incomplete', []]);
  assert.deepEqual(doneGaps({ pages: CLEAN_PAGES, ledgerLines: ENDED, handsOff: { waiting: {}, items: [] } }), { complete: true, status: 'complete', gaps: [], left: [], liveChecked: false });
  assert.deepEqual(doneGaps({ pages, ledgerLines: ENDED, handsOff: { waiting: {}, items: [], unreadable: 'no ledger' } }).gaps.at(-1), 'reskin_ledger_unreadable: no ledger — the hands-off run cannot list what is left for the owner');
  assert.deepEqual(Object.keys(doneGaps({ pages, ledgerLines: ENDED })), ['complete', 'gaps', 'liveChecked'], 'an interactive run: today\'s verdict');
});

check('CLI hands-off reskin: pages waiting for the owner end the run incomplete (exit 3) with one left: line each; interactive is unchanged', () => {
  const pages = [...CLEAN_PAGES, row('a', '/a', 'pending'), row('b', '/b', 'pending')];
  const proj = project({ pages });
  const sd = join(proj, 'stardust');
  const state = (handsOff) => writeFileSync(join(sd, 'state.json'), JSON.stringify({ flow: 'reskin', handsOff, pages: [{ slug: 'a', type: 'article' }, { slug: 'b', type: 'article' }] }));
  mkdirSync(join(sd, 'chrome'), { recursive: true }); mkdirSync(join(sd, 'reskin'), { recursive: true });
  writeFileSync(join(sd, 'chrome', 'header-contract.json'), JSON.stringify({ url: 'https://example.com/', at: '2026-01-01T00:00:00Z', widths: { 1440: {} } }));
  writeFileSync(join(sd, 'chrome', 'header-parity.json'), JSON.stringify({ source: 'https://example.com/', at: '2026-01-02T00:00:00Z', profile: 'functional', widths: [1440], findings: [] }));
  writeFileSync(join(sd, 'reskin', 'ledger.json'), JSON.stringify({ pages: { a: { status: 'failing', gates: { figma: { join: 'PASS', geometry: 'FAIL 2/9', ramp: 'PASS' } }, residuals: [{ gate: 'figma.geometry', verdict: 'needs-owner', by: 'hands-off', cause: 'off by 3px' }] } } }));
  state(true);
  const r = run(proj, ['--offline']);
  assert.equal(r.status, 3, r.stdout + r.stderr);
  assert.deepEqual(r.stdout.trim().split('\n'), [
    'left: /a unpublished — waits for the owner: figma.geometry FAIL',
    'left: /b unpublished — archetype a of type article waits for the owner: figma.geometry FAIL',
    'left: a figma.geometry — needs-owner: off by 3px',
    'incomplete (hands-off): 3 item(s) wait for the owner (live probe skipped: --offline)',
  ]);
  const j = JSON.parse(run(proj, ['--offline', '--json']).stdout);
  assert.deepEqual([j.complete, j.status, j.left.length], [false, 'incomplete', 3]);
  rmSync(join(sd, 'reskin', 'ledger.json'));
  const gone = run(proj, ['--offline']); assert.equal(gone.status, 1, 'no ledger: fail closed');
  assert.match(gone.stdout, /^reskin_ledger_unreadable: /m); assert.match(gone.stdout, /^pages_unfinished:2$/m);
  state(false);
  const inter = run(proj, ['--offline']);
  assert.equal(inter.status, 1);
  assert.deepEqual(inter.stdout.trim().split('\n'), ['pages_unfinished:2', '✗ 1 gap(s) (live probe skipped: --offline)']);
  rmSync(proj, { recursive: true, force: true });
});

// reskin-ledger.mjs's surface reskinLeft reads (a stub: its rules have their own tests)
const LIB = { MIGRATED_FIX_ROUNDS: 5, waitingReason: (l, s, slug) => (l.pages[slug]?.migratedStatus === 'held' ? 'held: out of fix rounds' : l.pages[slug]?.waits || null), leftForOwner: () => [] };
const HANDS_OFF = { flow: 'reskin', handsOff: true, pages: [{ slug: 'a', type: 't' }, { slug: 'b', type: 't' }] };
check('hands-off archetypes-only: a content-pending row the reskin ledger never recorded awaits the content track, not a gap; a full-site delivery and an interactive run are unchanged', () => {
  const pages = [...CLEAN_PAGES, row('x', '/x', 'content-pending'), row('a', '/a', 'content-pending')];
  const ledger = (scope) => ({ delivery: { scope }, pages: { a: { migratedStatus: 'gated' } } });
  const v = doneGaps({ pages, ledgerLines: ENDED, handsOff: reskinLeft(HANDS_OFF, pages, ledger('archetypes-only'), LIB) });
  assert.deepEqual(v.gaps, ['pages_unfinished:1'], 'a content-pending row the run recorded is still its own');
  assert.deepEqual(v.awaitingContent, ['/x']);
  assert.deepEqual(doneGaps({ pages: pages.slice(0, 3), ledgerLines: ENDED, handsOff: reskinLeft(HANDS_OFF, pages, ledger('archetypes-only'), LIB) }), { complete: true, status: 'complete', gaps: [], left: [], awaitingContent: ['/x'], liveChecked: false });
  assert.deepEqual(doneGaps({ pages: pages.slice(0, 3), ledgerLines: ENDED, handsOff: reskinLeft(HANDS_OFF, pages, ledger('full-site'), LIB) }).gaps, ['pages_unfinished:1'], 'full-site: every row is the run\'s');
  assert.equal(reskinLeft({ ...HANDS_OFF, handsOff: false }, pages, ledger('archetypes-only'), LIB), null, 'interactive: not read');
  assert.deepEqual(doneGaps({ pages: pages.slice(0, 3), ledgerLines: ENDED }).gaps, ['pages_unfinished:1'], 'no handsOff: today\'s verdict');
});
check('hands-off: a sibling gate failing with fix rounds left is the agent\'s pages_fixable gap naming the rounds left — even behind a waiting archetype; held and out-of-rounds pages are not', () => {
  const pages = [...CLEAN_PAGES, row('a', '/a', 'pending'), row('b', '/b', 'pending'), row('c', '/c', 'failed')];
  const fix = (n) => Array.from({ length: n }, () => ({ kind: 'fix', verdict: 'FAIL', failing: ['reskin-parity'] }));
  const L = { pages: {
    a: { migratedStatus: 'failing', migratedRounds: [{ kind: 'first', verdict: 'FAIL', failing: ['reskin-parity'] }] },
    b: { migratedStatus: 'failing', waits: 'archetype z of type t waits for the owner: step10 needs-owner', migratedRounds: [{ kind: 'first', verdict: 'FAIL', failing: ['reskin-slot-coverage'] }, ...fix(4)] },
    c: { migratedStatus: 'held', migratedRounds: [{ kind: 'first', verdict: 'FAIL' }, ...fix(1)] },
  } };
  const ho = reskinLeft({ ...HANDS_OFF, pages: [...HANDS_OFF.pages, { slug: 'c', type: 't' }] }, pages, L, LIB);
  assert.deepEqual(Object.keys(ho.fixable), ['a', 'b']);
  const v = doneGaps({ pages, ledgerLines: ENDED, handsOff: ho });
  assert.deepEqual(v.gaps, ['pages_fixable:2: /a (5 fix rounds left; failing reskin-parity), /b (1 fix round left; failing reskin-parity)']);
  assert.equal(v.status, 'gaps', 'the run may not end');
  assert.deepEqual(v.left, ['/c unpublished — held: out of fix rounds']);
  const spent = { pages: { a: { migratedStatus: 'failing', migratedRounds: [{ kind: 'first' }, ...fix(5)] } } };
  assert.deepEqual(reskinLeft(HANDS_OFF, pages, spent, LIB).fixable, {}, 'no rounds left: not fixable');
  const regated = { pages: { a: { migratedStatus: 'failing', migratedRounds: [{ kind: 'first' }, ...fix(5), { kind: 'regate', verdict: 'FAIL', failing: ['reskin-parity'] }, ...fix(1)] } } };
  assert.equal(reskinLeft(HANDS_OFF, pages, regated, LIB).fixable.a.roundsLeft, 4, 'a re-gate (changed gate code) restarts the budget, as reskin-ledger does');
  assert.deepEqual(reskinLeft(HANDS_OFF, pages, L, { ...LIB, MIGRATED_FIX_ROUNDS: undefined }).fixable.a, { roundsLeft: null, failing: ['reskin-parity'] }, 'an unknown cap stays the agent\'s (fail closed)');
});
check('headerGap + compareChrome: a hands-off comparison on the live host\'s own .aem.page twin counts only when the twin serves the same /nav and /footer', async () => {
  const contract = { url: 'https://example.com/', at: '2026-10-09T10:00:00Z', widths: { 1440: {} } };
  const parity = { source: 'https://example.com/', build: 'https://main--site--org.aem.page/', at: '2026-10-09T12:00:00Z', profile: 'functional', widths: [1440], findings: [] };
  const live = 'main--site--org.aem.live';
  assert.equal(previewTwinOf(live), 'main--site--org.aem.page'); assert.equal(previewTwinOf('https://www.example.com/'), null);
  const serve = (docs) => async (url) => (url in docs ? { status: 200, text: async () => docs[url] } : { status: 404, text: async () => '' });
  const same = { 'https://main--site--org.aem.page/nav.plain.html': '<nav/>', 'https://main--site--org.aem.live/nav.plain.html': '<nav/>', 'https://main--site--org.aem.page/footer.plain.html': '<f/>', 'https://main--site--org.aem.live/footer.plain.html': '<f/>' };
  const ok = await compareChrome(live, { fetchImpl: serve(same) });
  assert.equal(ok.same, true);
  assert.equal(headerGap({ flow: 'reskin', contract, parity, liveHost: live, chrome: ok }), null);
  assert.match(headerGap({ flow: 'reskin', contract, parity, liveHost: live }), /not the live host/, 'without the comparison: unchanged');
  const diff = await compareChrome(live, { fetchImpl: serve({ ...same, 'https://main--site--org.aem.live/nav.plain.html': '<nav>old</nav>' }) });
  assert.match(headerGap({ flow: 'reskin', contract, parity, liveHost: live, chrome: diff }), /^header_parity:compared on the preview main--site--org\.aem\.page, not proven the live header: \/nav\.plain\.html differs/);
  const noFooter = { ...same }; delete noFooter['https://main--site--org.aem.live/footer.plain.html'];
  const gone = await compareChrome(live, { fetchImpl: serve(noFooter) });
  assert.match(gone.why, /footer\.plain\.html answered 200 on main--site--org\.aem\.page and 404 on main--site--org\.aem\.live/);
  assert.match(headerGap({ flow: 'reskin', contract, parity: { ...parity, build: 'https://other--site--org.aem.page/' }, liveHost: live, chrome: ok }), /not the live host/, 'another branch\'s preview is no twin');
  assert.equal(await compareChrome('www.example.com'), null);
});

check('headerGap: none without a flow; otherwise the contract, a fresh comparison of the right profile at every width on the live host, no undecided error', () => {
  const contract = { url: 'https://example.com/', at: '2026-10-09T10:00:00Z', widths: { 1440: {}, 390: {} } };
  const parity = { source: 'https://example.com/', build: 'https://main--site--org.aem.live/', at: '2026-10-09T12:00:00Z', profile: 'replica', widths: [1440, 390], findings: [] };
  const live = 'main--site--org.aem.live';
  assert.equal(headerGap({ flow: null, contract: null }), null);
  assert.match(headerGap({ flow: 'replica' }), /^header_parity:no contract/);
  assert.match(headerGap({ flow: 'replica', contract }), /^header_parity:unchecked: .*--profile replica/);
  assert.equal(headerGap({ flow: 'replica', contract, parity, liveHost: live }), null);
  assert.match(headerGap({ flow: 'reskin', contract, parity, liveHost: live }), /profile replica; the reskin flow needs functional/);
  assert.match(headerGap({ flow: 'replica', contract, parity: { ...parity, at: '2026-10-08T00:00:00Z' } }), /stale/);
  assert.match(headerGap({ flow: 'replica', contract, parity: { ...parity, widths: [1440] } }), /not compared at 390/);
  assert.match(headerGap({ flow: 'replica', contract, parity: { ...parity, build: 'https://main--site--org.aem.page/' }, liveHost: live }), /not the live host/);
  const findings = [{ key: 'state-missing@1440 Shop [hover]', severity: 'error' }, { key: 'motion@390 Open menu [click]', severity: 'error', decided: { by: 'Site owner' } }, { key: 'link-href@1440 Shop', severity: 'warn' }];
  assert.equal(headerGap({ flow: 'replica', contract, parity: { ...parity, findings }, liveHost: live }), 'header_parity:1: state-missing@1440 Shop [hover]');
  // classes written at the comparison's round cap: printed with the gap, which stays a gap
  const classed = [{ ...findings[0], classed: { class: 'owner', reason: 'the menu service' } }, { key: 'panel-visual@390 Menu [click]', severity: 'error', classed: { class: 'instrument' } }, { key: 'keyboard@1440 Shop', severity: 'error', classed: { class: 'owner' } }, { key: 'motion@1440 Shop [hover]', severity: 'error' }, findings[1]];
  const held = classed.filter((f) => f.classed).map((f) => ({ finding: f.key, class: f.classed.class, reason: 'why' }));
  assert.equal(headerGap({ flow: 'replica', contract, parity: { ...parity, findings: classed }, liveHost: live }), 'header_parity:4: state-missing@1440 Shop [hover], panel-visual@390 Menu [click], keyboard@1440 Shop, motion@1440 Shop [hover]', 'a class the decisions file does not hold is not printed');
  assert.equal(headerGap({ flow: 'replica', contract, parity: { ...parity, findings: classed }, liveHost: live, decisions: [held[0], { ...held[1], reason: '' }, { ...held[2], class: 'instrument' }] }), 'header_parity:4 — 1 owner, 3 no class: state-missing@1440 Shop [hover] (owner), panel-visual@390 Menu [click], keyboard@1440 Shop, motion@1440 Shop [hover]');
  assert.equal(headerGap({ flow: 'replica', contract, parity: { ...parity, findings: classed }, liveHost: live, decisions: held }), 'header_parity:4 — 2 owner, 1 instrument, 1 no class: state-missing@1440 Shop [hover] (owner), panel-visual@390 Menu [click] (instrument), keyboard@1440 Shop (owner), motion@1440 Shop [hover]');
  assert.equal(headerGap({ flow: 'replica', contract, parity: { ...parity, findings: classed.slice(0, 1) }, liveHost: live, decisions: held }), 'header_parity:1 — 1 owner: state-missing@1440 Shop [hover] (owner)');
});

check('CLI: a replica project with no header contract → the never-recorded gap keeps it incomplete; a project with no flow in state.json → no header gap', () => {
  const proj = project();
  let r = run(proj, ['--offline']);
  assert.equal(r.status, 0, r.stdout); assert.doesNotMatch(r.stdout, /header_parity/);
  writeFileSync(join(proj, 'stardust', 'state.json'), JSON.stringify({ flow: 'replica' }));
  r = run(proj, ['--offline']);
  assert.equal(r.status, 1);
  assert.match(r.stdout, /^header_parity:no contract — the header contract was never recorded, so the header's behaviour was never compared: node stardust\/scripts\/diff\/chrome-explore\.mjs <source home> stardust\/chrome\/header-contract\.json/m);
  assert.match(r.stdout, /^✗ 1 gap\(s\)/m);
  writeFileSync(join(proj, 'stardust', 'state.json'), JSON.stringify({ flow: 'redesign' }));
  assert.match(run(proj, ['--offline']).stdout, /^header_parity:no contract/m, 'a redesign migration has a header contract too (as before)');
  rmSync(proj, { recursive: true, force: true });
});
check('CLI: a replica project without a header contract is not complete', () => {
  const proj = project();
  writeFileSync(join(proj, 'stardust', 'state.json'), JSON.stringify({ flow: 'replica' }));
  const r = run(proj, ['--offline']);
  assert.equal(r.status, 1); assert.match(r.stdout, /^header_parity:no contract/m);
  rmSync(proj, { recursive: true, force: true });
});

check('wide_report: an advisory line per wide table that flags a page — printed after the verdict, never a gap; complete and the exit code unchanged', () => {
  const wide = (w, pages, extra = {}) => ({ _provenance: { wide: true, breakpoint: w }, totals: { overThreshold: pages.length }, wide: { line: 'x', pages: pages.map((slug) => ({ slug })) }, ...extra });
  assert.deepEqual(wideAdvisories([wide(2560, ['home', 'about']), wide(1920, [])]), ['wide_report:2: 2560px — home, about']);
  assert.deepEqual(wideAdvisories([{ _provenance: { wide: true, breakpoint: 2560 }, totals: { overThreshold: 3 } }]), ['wide_report:3: 2560px'], 'a table from before the flagged list: its count');
  assert.deepEqual(wideAdvisories([{ _provenance: { breakpoint: 1440 }, totals: { overThreshold: 3 } }, null]), [], 'not a wide table');
  assert.deepEqual(wideAdvisories(), []);
  const proj = project();
  let r = run(proj, ['--offline']);
  assert.equal(r.status, 0); assert.doesNotMatch(r.stdout, /wide_report/, 'no wide report: no line');
  assert.deepEqual(readWideTables(join(proj, 'stardust/replica/gates')), []);
  mkdirSync(join(proj, 'stardust/replica/gates/wide-2560'), { recursive: true });
  writeFileSync(join(proj, 'stardust/replica/gates/wide-2560/summary.json'), JSON.stringify(wide(2560, ['home', 'about'])));
  r = run(proj, ['--offline']);
  assert.equal(r.status, 0, 'the advisory does not change the verdict');
  assert.match(r.stdout, /^✓ complete \(live probe skipped: --offline\)\nwide_report:2: 2560px — home, about$/m);
  const j = JSON.parse(run(proj, ['--offline', '--json']).stdout);
  assert.deepEqual([j.complete, j.gaps, j.advisories], [true, [], ['wide_report:2: 2560px — home, about']]);
  writeFileSync(join(proj, 'stardust/replica/gates/wide-2560/summary.json'), JSON.stringify(wide(2560, [])));
  r = run(proj, ['--offline', '--json']);
  assert.equal('advisories' in JSON.parse(r.stdout), false, 'nothing flagged: the JSON is as it was');
  assert.match(run(proj, ['--help']).stdout, /wide_report:N/);
  rmSync(proj, { recursive: true, force: true });
});

check('CLI: usage errors exit 2 — no pages.json; no live host without --offline', () => {
  const noPages = project({ pages: null });
  assert.equal(run(noPages, ['--offline']).status, 2);
  const noHost = project();
  const r = run(noHost, []);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /--live-host/);
  [noPages, noHost].forEach((p) => rmSync(p, { recursive: true, force: true }));
});

check('units_not_declared: an advisory line per published table with pages that took no repeated-unit check — after the verdict, never a gap; complete and the exit code unchanged', () => {
  const table = (w, rows, extra = {}) => ({ _provenance: { breakpoint: w, ...extra }, totals: {}, rows });
  const none = (slug, unitsRecorded = null) => ({ slug, unitsDeclared: 0, unitsRecorded });
  assert.deepEqual(unitsAdvisories([table(1440, [none('home', 2), none('about'), { slug: 'faq', unitsDeclared: 2 }]), table(360, [{ slug: 'faq', unitsDeclared: 1 }])]), ['units_not_declared:2: 1440px — home, about (1 with repeated modules recorded)']);
  assert.deepEqual(unitsAdvisories([table(1440, [none('home')])]), ['units_not_declared:1: 1440px — home']);
  assert.deepEqual(unitsAdvisories([table(1440, [{ slug: 'old', unitPass: null }]), table(2560, [none('home')], { wide: true }), { _provenance: { breakpoint: 1440 } }, null]), [], 'a table from before the count, a wide report, a table without rows: no line');
  assert.deepEqual(unitsAdvisories(), []);
  const proj = project();
  assert.deepEqual(readGateTables(join(proj, 'stardust/replica/gates')), []);
  mkdirSync(join(proj, 'stardust/replica/gates/all-1440'), { recursive: true });
  writeFileSync(join(proj, 'stardust/replica/gates/all-1440/summary.json'), JSON.stringify(table(1440, [none('home', 2), none('about')])));
  let r = run(proj, ['--offline']);
  assert.equal(r.status, 0, 'a page without a unit family does not block the handoff');
  assert.match(r.stdout, /^✓ complete \(live probe skipped: --offline\)\nunits_not_declared:2: 1440px — home, about \(1 with repeated modules recorded\)$/m);
  const j = JSON.parse(run(proj, ['--offline', '--json']).stdout);
  assert.deepEqual([j.complete, j.gaps, j.advisories], [true, [], ['units_not_declared:2: 1440px — home, about (1 with repeated modules recorded)']]);
  writeFileSync(join(proj, 'stardust/replica/gates/all-1440/summary.json'), JSON.stringify(table(1440, [{ slug: 'home', unitsDeclared: 3 }])));
  r = run(proj, ['--offline', '--json']);
  assert.equal(r.status, 0); assert.equal('advisories' in JSON.parse(r.stdout), false, 'every page declared: the JSON is as it was');
  assert.match(run(proj, ['--help']).stdout, /units_not_declared:N/);
  rmSync(proj, { recursive: true, force: true });
});

check('CLI: a STARDUST_EDS_RPS that is not a number above 0 is a usage error (exit 2) that names it, before any request', () => {
  const proj = project({ liveHost: 'main--site--org.aem.live' });
  const r = spawnSync(process.execPath, [SCRIPT], { cwd: proj, encoding: 'utf8', env: { ...process.env, STARDUST_EDS_RPS: 'fast' } });
  assert.equal(r.status, 2, r.stderr);
  assert.match(r.stderr, /STARDUST_EDS_RPS/);
  rmSync(proj, { recursive: true, force: true });
});

for (const [name, fn] of tests) {
  try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); }
}

console.log(failed ? `\n${failed} failed` : '\nall passed');
process.exit(failed ? 1 : 0);
