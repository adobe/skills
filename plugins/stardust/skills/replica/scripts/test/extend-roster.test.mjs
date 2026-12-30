#!/usr/bin/env node
// skills/replica/scripts/test/extend-roster.test.mjs — the extend-roster.mjs contract: `select` keeps the candidates
// whose EDS destination is new (not captured, not a coverage path, not a document a deploy ledger records live, not
// an existing content document — nav and fragments included), one slot per destination with a query-less url
// preferred so the roster replays exactly, --max, --named refusals (query, delivered, document) that write nothing,
// --slugs-out and --reserved-out written before the roster; `output` (a unit's exact files, per-unit records that
// only grow); `publish` (the guard <content>/.deploy-allow: outputs and also.paths only — never a document that
// existed at the opening; drafts held); and the composition with the real deploy-batch.mjs and localize-links.mjs:
// an older document is neither sent nor rewritten while the guard exists. Usage errors exit 2.
// Run: node plugins/stardust/skills/replica/scripts/test/extend-roster.test.mjs
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, linkSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { destinationOf, selectRoster } from '../extend-roster.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'extend-roster.mjs');
const root = realpathSync(mkdtempSync(join(tmpdir(), 'extend-roster-test-')));
let failed = 0; let checks = 0;
const check = async (name, fn) => { checks += 1; try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const run = (...args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const write = (rel, text) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), text); };
const read = (rel) => readFileSync(join(root, rel), 'utf8');

// a delivered project: home captured and delivered; a search page built outside the capture (coverage only); the
// site's nav, footer and a fragment as content documents no coverage row names
write('stardust/state.json', JSON.stringify({ site: { originUrl: 'https://ex.test' }, pages: [{ slug: 'index', url: '/' }, { slug: 'p', url: '/p?id=1' }] }));
write('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: [{ slug: 'index', path: '/' }, { slug: 'search-results', path: '/Search-Results/' }] }));
for (const f of ['index.html', 'nav.html', 'footer.html', 'fragments/promo.html', 'search-results.html']) write(`content/${f}`, '<main></main>');
const candidates = [
  'https://ex.test/?utm_source=mail', 'https://ex.test/nav.html', 'https://ex.test/visit/?campaign=mail', 'https://ex.test/visit/',
  'https://ex.test/visit/index.html', 'https://ex.test/search-results', 'https://ex.test/p?id=2', 'https://ex.test/fragments/promo',
  'https://ex.test/Shop_Now', 'https://ex.test/about',
].join('\n');
write('cand.txt', `${candidates}\n`);

await check('destinationOf: the contracts.mjs destination — case, `.html`, `/index`, slash, query and `_` folded', () => {
  for (const [a, b] of [['https://ex.test/Visit/index.html?x=1', 'https://ex.test/visit/'], ['https://ex.test/Shop_Now', 'https://ex.test/shop-now'], ['https://ex.test/index.html', 'https://ex.test/']]) assert.equal(destinationOf(a), destinationOf(b), `${a} ${b}`);
});

await check('select: captured, delivered and existing-document destinations dropped (nav, fragments, a coverage-only page), one slot per destination with the query-less url kept, --max, --slugs-out', () => {
  const r = run('select', '--candidates', 'cand.txt', '--out', 'roster.txt', '--max', '2', '--slugs-out', 'slugs.txt');
  assert.equal(r.code, 0, r.err);
  assert.equal(read('roster.txt'), 'https://ex.test/visit/\nhttps://ex.test/Shop_Now\n', 'the query url gave way to /visit/ at its place; /p is captured; then the cap');
  assert.equal(read('slugs.txt'), 'index\nsearch-results\n');
  for (const re of [/dropped https:\/\/ex\.test\/\?utm_source=mail — already captured \(\/\)/, /dropped https:\/\/ex\.test\/nav\.html — an existing content document holds \/nav/, /dropped https:\/\/ex\.test\/search-results — delivered at \/search-results \(coverage\)/, /dropped https:\/\/ex\.test\/fragments\/promo — an existing content document/, /dropped https:\/\/ex\.test\/visit\/\?campaign=mail — one destination with https:\/\/ex\.test\/visit\//, /dropped https:\/\/ex\.test\/visit\/index\.html — one destination with/, /dropped https:\/\/ex\.test\/p\?id=2 — already captured \(\/p\)/]) assert.match(r.err, re);
  assert.match(r.err, /^roster: 2 page\(s\) → roster\.txt/m);
  assert.equal(run('select', '--candidates', 'cand.txt', '--out', 'all.txt').code, 0);
  assert.equal(read('all.txt'), 'https://ex.test/visit/\nhttps://ex.test/Shop_Now\nhttps://ex.test/about\n', 'no --max: all');
});

await check('select: a destination under /library (the DA authoring library da-library writes) is dropped, and refused when named', () => {
  const r = selectRoster({ candidates: ['https://ex.test/library/blocks/hero', 'https://ex.test/Library', 'https://ex.test/libraries'], captured: new Set(), delivered: new Set(), documents: new Set() });
  assert.deepEqual(r.urls, ['https://ex.test/libraries']);
  assert.match(r.dropped[0].why, /\/library\/blocks\/hero is the DA authoring library's folder/);
  assert.equal(selectRoster({ candidates: ['https://ex.test/library/blocks/hero'], captured: new Set(), delivered: new Set(), documents: new Set(), named: true }).refused.length, 1);
});
await check('select: a query url alone for its destination is kept as the crawler gave it (the roster replays exactly)', () => {
  const r = selectRoster({ candidates: ['https://ex.test/q?id=42'], captured: new Set(), delivered: new Set(), documents: new Set() });
  assert.deepEqual(r.urls, ['https://ex.test/q?id=42']);
});

await check('select --named: a query url, a delivered, document or captured destination exits 2 and writes nothing — a named page is never dropped into a shorter roster', () => {
  for (const [url, why] of [['https://ex.test/visit/?x=1', /has a query string/], ['https://ex.test/Search-Results', /delivered at \/search-results/], ['https://ex.test/nav', /existing content document holds \/nav/]]) {
    write('named.txt', `https://ex.test/about\n${url}\n`);
    const r = run('select', '--named', '--candidates', 'named.txt', '--out', 'named-roster.txt');
    assert.equal(r.code, 2, r.err); assert.match(r.err, why); assert.match(r.err, /nothing written/);
    assert.equal(existsSync(join(root, 'named-roster.txt')), false);
  }
  write('named.txt', 'https://ex.test/\n');
  const home = run('select', '--named', '--candidates', 'named.txt', '--out', 'named-roster.txt');
  assert.equal(home.code, 2, home.err); assert.match(home.err, /refused https:\/\/ex\.test\/ — delivered at \/ \(coverage\)/, 'captured AND delivered: refused, not dropped');
  write('named.txt', 'https://ex.test/p?id=1\nhttps://ex.test/about\n');
  const ok = run('select', '--named', '--candidates', 'named.txt', '--out', 'deep/new/named-roster.txt');
  assert.equal(ok.code, 2, 'a query url is refused first');
  write('named.txt', 'https://ex.test/p\nhttps://ex.test/about\n');
  const cap = run('select', '--named', '--candidates', 'named.txt', '--out', 'deep/new/named-roster.txt');
  assert.equal(cap.code, 2, cap.err); assert.match(cap.err, /refused https:\/\/ex\.test\/p — captured by an earlier run \(\/p\) and not delivered/, 'captured, not delivered: refused with its reason');
  assert.equal(existsSync(join(root, 'deep/new/named-roster.txt')), false);
  write('named.txt', 'https://ex.test/about\n');
  const ok2 = run('select', '--named', '--candidates', 'named.txt', '--out', 'deep/new/named-roster.txt');
  assert.equal(ok2.code, 0, ok2.err); assert.equal(read('deep/new/named-roster.txt'), 'https://ex.test/about\n', 'the output\'s folder is created');
});

await check('select --named: a url that is no http(s) url — a relative path, another scheme — is refused (exit 2, nothing written), never dropped into an empty roster', () => {
  for (const [bad, why] of [['/visit', /refused \/visit — not an http\(s\) url/], ['ftp://ex.test/a', /refused ftp:\/\/ex\.test\/a — not an http\(s\) url/], ['visit', /not an http\(s\) url/]]) {
    write('named-bad.txt', `${bad}\n`);
    const r = run('select', '--named', '--candidates', 'named-bad.txt', '--out', 'named-bad-roster.txt');
    assert.equal(r.code, 2, `${bad}: ${r.err}`); assert.match(r.err, why);
    assert.equal(existsSync(join(root, 'named-bad-roster.txt')), false);
  }
  // discovered candidates keep the old rule: one that is no url is dropped, the rest are kept
  write('cand-bad.txt', '/relative\nhttps://ex.test/about\n');
  const d = run('select', '--candidates', 'cand-bad.txt', '--out', 'cand-bad-roster.txt');
  assert.equal(d.code, 0, d.err); assert.equal(read('cand-bad-roster.txt'), 'https://ex.test/about\n');
});

await check('select: the slug reservations are written before the roster — a failure writing them leaves no roster (resume selects again)', () => {
  mkdirSync(join(root, 'slugs-dir'), { recursive: true }); write('slugs-dir/x', '');   // a directory where the file goes: its rename fails
  const r = run('select', '--candidates', 'cand.txt', '--out', 'late-roster.txt', '--slugs-out', 'slugs-dir');
  assert.equal(r.code, 2, r.err);
  assert.equal(existsSync(join(root, 'late-roster.txt')), false, 'no roster without its reservations');
});
await check('select: an empty roster is written and exits 0 (discovery found nothing new)', () => {
  write('none.txt', 'https://ex.test/nav.html\n');
  const r = run('select', '--candidates', 'none.txt', '--out', 'empty.txt');
  assert.equal(r.code, 0, r.err); assert.equal(read('empty.txt'), '');
});

await check('usage: unknown command, missing or flag-shaped value, bad --max, unreadable input, a missing pass record exit 2 with one line; --help exits 0', () => {
  for (const args of [['nope'], ['relink-status', '--pass', 'p'], ['select', '--out', 'x'], ['select', '--candidates', '--out'], ['select', '--candidates', 'cand.txt', '--out', 'x', '--max', 'two'], ['select', '--candidates', 'missing.txt', '--out', 'x'], ['publish', '--pass', 'nowhere'], ['output', '--pass', 'p'], ['output', '--pass', 'nowhere', '--unit', 'u', '--files', 'a.html'], ['select', '--candidates', 'cand.txt', '--out', 'x', '--state', 'missing.json']]) {
    const r = run(...args); assert.equal(r.code, 2, `${args.join(' ')}: ${r.err}`); assert.equal(r.err.trim().split('\n').length, 1, r.err);
  }
  const h = run('--help'); assert.equal(h.code, 0); assert.match(h.out, /^skills\/replica\/scripts\/extend-roster\.mjs/);
});

// ---- a pass: the roster's reservations, a unit's outputs, the publish guard ---------------------------------------
const proj = realpathSync(mkdtempSync(join(tmpdir(), 'extend-roster-pass-')));
const pw = (rel, text) => { mkdirSync(dirname(join(proj, rel)), { recursive: true }); writeFileSync(join(proj, rel), text); };
const pr = (rel) => readFileSync(join(proj, rel), 'utf8');
const prun = (...args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: proj, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };
const X = 'stardust/replica/extend/x1';
const INDEX = '<main><a href="https://src.test/visit/">Visit</a></main>\n';
const NAV = '<nav><a href="https://src.test/visit/">Visit</a></nav>\n';
// a delivered site: home and about (coverage), a nav no coverage row names, a ledger-only footer whose file is
// git-ignored and so not in this checkout, an owner's draft
pw('stardust/state.json', JSON.stringify({ site: { originUrl: 'https://src.test/' }, pages: [{ slug: 'index', url: '/' }, { slug: 'seen', url: '/seen' }] }));
pw('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: [{ slug: 'index', path: '/' }, { slug: 'about', path: '/about' }] }));
pw('content/index.html', INDEX); pw('content/about.html', '<main>About</main>\n'); pw('content/nav.html', NAV);
pw('content/old-draft.html', '<main>an owner draft from before the pass</main>\n');
pw('stardust/deploy/ledger-c1.json', JSON.stringify({ '/index': { status: 'live' }, '/footer': { status: 'live' }, '/gone': { status: 'put-fail', put: 500 }, '/staged': { status: 'preview-fail', put: 201 } }));
pw('stardust/deploy/media-ledger.json', 'not a deploy ledger, never read');
const line = (o) => `${JSON.stringify({ skill: 'stardust:replica', ...o })}\n`;
pw('stardust/status.jsonl', `${line({ phase: 'handoff', event: 'end' })}${line({ phase: 'extend', event: 'start', track: 'x1' })}`);
// the opening snapshot: every content file when the pass opened — /local-draft.html was git-ignored and has left the tree since
pw(`${X}/opening.paths`, '/about.html\n/index.html\n/local-draft.html\n/nav.html\n/old-draft.html\n');
// the home's capture record: the source redirected / to /en/
pw('stardust/current/pages/index.json', JSON.stringify({ slug: 'index', url: 'https://src.test/', finalUrl: 'https://src.test/en/' }));
pw('stardust/current/pages/broken.json', '{ not json');
pw('cand.txt', ['https://src.test/', 'https://src.test/en/', 'https://src.test/local-draft', 'https://src.test/footer', 'https://src.test/staged', 'https://src.test/gone', 'https://src.test/visit/', 'https://src.test/team'].join('\n'));

await check('select --reserved-out: every destination taken at the opening — a captured page not delivered yet, a redirect\'s final url from the capture record, coverage, a ledger row whose PUT landed though its file is not in the checkout, every content document, and an opening document that has left the tree since (--opening) — written before the roster; a failed PUT reserves nothing', () => {
  const noOpening = prun('select', '--candidates', 'cand.txt', '--out', `${X}/urls.txt`, '--reserved-out', `${X}/reserved.paths`);
  assert.equal(noOpening.code, 2); assert.match(noOpening.err, /--reserved-out needs --opening/); assert.equal(existsSync(join(proj, X, 'urls.txt')), false);
  const r = prun('select', '--candidates', 'cand.txt', '--out', `${X}/urls.txt`, '--reserved-out', `${X}/reserved.paths`, '--opening', `${X}/opening.paths`, '--slugs-out', `${X}/reserved-slugs.txt`);
  assert.equal(r.code, 0, r.err);
  assert.equal(pr(`${X}/urls.txt`), 'https://src.test/gone\nhttps://src.test/visit/\nhttps://src.test/team\n', '/gone was never delivered (put-fail): a page may take it');
  assert.equal(pr(`${X}/reserved.paths`), '/\n/about\n/en\n/footer\n/local-draft\n/nav\n/old-draft\n/seen\n/staged\n');
  assert.match(r.err, /dropped https:\/\/src\.test\/footer — delivered at \/footer/);
  assert.match(r.err, /dropped https:\/\/src\.test\/en\/ — already captured \(\/en\)/, 'the crawler would print 0 new pages for it');
  assert.match(r.err, /dropped https:\/\/src\.test\/local-draft — an existing content document holds \/local-draft/);
  pw('named.txt', 'https://src.test/footer\n');
  const named = prun('select', '--named', '--candidates', 'named.txt', '--out', 'named-roster.txt');
  assert.equal(named.code, 2); assert.match(named.err, /refused https:\/\/src\.test\/footer — delivered at \/footer/);
});

await check('select: a redirect target an earlier crawl captured outside its roster is selectable until it is delivered — named, or first in the roster, under the url it was captured at; another captured page, a url only another page\'s capture ended on, the target of a redirect the seeder never writes and a delivered one stay taken; one past the cap stays reserved; the variant the redirect landed on wins its destination; a passthrough target, a redirect that gives no row and an off-site page take no slot', () => {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'extend-roster-redirect-')));
  const w = (rel, text) => { mkdirSync(dirname(join(dir, rel)), { recursive: true }); writeFileSync(join(dir, rel), text); };
  const reserved = () => readFileSync(join(dir, 'reserved.paths'), 'utf8').split('\n').filter((l) => ['/new', '/in-state', '/events-php'].includes(l));
  const RESERVE = ['--reserved-out', 'reserved.paths', '--opening', 'c.txt'];
  const sel = (cand, ...args) => { w('c.txt', cand); const r = spawnSync(process.execPath, [SCRIPT, 'select', '--candidates', 'c.txt', '--out', 'r.txt', ...args], { cwd: dir, encoding: 'utf8' }); return { code: r.status, err: r.stderr, roster: r.status === 0 ? readFileSync(join(dir, 'r.txt'), 'utf8') : null }; };
  const cover = (...paths) => w('stardust/rollout/coverage/pages.json', JSON.stringify({ pages: paths.map((path) => ({ slug: path.slice(1) || 'index', path })) }));
  const row = (from, to, extra) => ({ url: `https://src.test${from}`, kind: 'http', status: 301, target: to, ...extra });
  const LEFT = 'https://src.test/left-out';
  w('stardust/state.json', JSON.stringify({ site: { originUrl: 'https://src.test/', redirects: [row('/older', 'https://src.test/in-state')] }, pages: [{ slug: 'index', url: '/', finalUrl: 'https://src.test/en/' }, { slug: 'left-out', url: '/left-out' }, { slug: 'in-state', url: '/in-state' }, { slug: 'bad', url: 'http://' }] }));
  // /new has its capture record only: the pass that captured it had no roster row for it
  w('stardust/current/pages/new.json', JSON.stringify({ slug: 'new', url: 'https://src.test/new', finalUrl: 'https://src.test/new' }));
  w('stardust/current/_crawl-log.json', JSON.stringify({
    runs: [{ crawl: { redirects: [row('/old', 'https://src.test/new?utm_source=x'), row('/home', 'https://src.test/en/')] } }],
    // none of these is a row the seeder writes: a temporary hop, a script, a meta refresh, a script after a 301, another host, no url
    crawl: { redirects: [row('/away', 'https://other.test/left-out', { external: true }), row('/unflagged', 'https://other.test/left-out'), row('/campaign', LEFT, { status: 302 }), row('/js', LEFT, { kind: 'js', status: null }), row('/meta', LEFT, { kind: 'meta', status: null }), row('/then-js', LEFT, { chain: [{ url: 'https://src.test/then-js', status: 301 }, { url: 'https://src.test/middle', status: 200 }] }), row('/bad', 'http://'), row('/none', null)] },
  }));
  cover('/');
  const auto = sel('https://src.test/other\nhttps://src.test/left-out\n', ...RESERVE);
  assert.equal(auto.roster, 'https://src.test/in-state\nhttps://src.test/new\nhttps://src.test/other\n', auto.err);
  assert.deepEqual(reserved(), [], 'the pass may write the pages it selected');
  assert.equal(sel('https://src.test/other\n', '--max', '1', ...RESERVE).roster, 'https://src.test/in-state\n', 'the cap counts it');
  assert.deepEqual(reserved(), ['/new'], 'past the cap: still reserved, no fragment of this pass may take it');
  const named = sel('https://src.test/new\n', '--named');
  assert.equal(named.roster, 'https://src.test/new\n', named.err);
  assert.match(sel('https://src.test/left-out\n', '--named').err, /refused .*\/left-out — captured by an earlier run/);
  // the variant the redirect landed on keeps its slot against a discovered query-less url, and another captured variant
  const rec = (name, url) => w(`stardust/current/pages/${name}.json`, JSON.stringify({ slug: name, url, finalUrl: url }));
  const log = (value) => w('stardust/current/_crawl-log.json', JSON.stringify(value));
  rec('new', 'https://src.test/new?edition=2'); rec('new-1', 'https://src.test/new?edition=1'); rec('events', 'https://src.test/events.php');
  log({ crawl: { redirects: [row('/old', 'https://src.test/new?edition=2'), row('/dates', 'https://src.test/events.php')] } });
  const variant = sel('https://src.test/new\n', ...RESERVE);
  assert.equal(variant.roster, 'https://src.test/in-state\nhttps://src.test/new?edition=2\n', variant.err);
  assert.match(variant.err, /dropped https:\/\/src\.test\/events\.php/, 'migrate renders no page for it: it never takes a slot');
  assert.deepEqual(reserved(), ['/events-php']);
  assert.match(sel('https://src.test/new\n', '--named').err, /refused .*\/new — captured by an earlier run/, 'another variant than the captured one');
  // a redirect that gives no row takes no slot: one whose target is served at its own source, one whose source the sheet
  // already sends elsewhere; a sheet row to this very page still waits for it
  rec('docs', 'https://src.test/docs/index.html'); rec('new', 'https://src.test/new');
  log({ crawl: { redirects: [row('/docs/', 'https://src.test/docs/index.html')] } });
  assert.equal(sel('https://src.test/other\n').roster, 'https://src.test/in-state\nhttps://src.test/other\n', 'a self-map');
  log({ crawl: { redirects: [row('/old', 'https://src.test/new')] } });
  w('stardust/redirects.tsv', '# the owner\n/old/\t/other\n');
  assert.equal(sel('https://src.test/other\n').roster, 'https://src.test/in-state\nhttps://src.test/other\n', 'a claimed source');
  w('stardust/redirects.tsv', '/old\t/new\n');
  assert.equal(sel('https://src.test/other\n').roster, 'https://src.test/in-state\nhttps://src.test/new\nhttps://src.test/other\n', 'the row is there, its page is not');
  // the sheet's comment and blank lines are no row for the root
  rec('en', 'https://src.test/en/');
  log({ crawl: { redirects: [row('/', 'https://src.test/en/')] } }); w('stardust/redirects.tsv', '# seeded from the crawl\n/a\t/b\n\n');
  assert.equal(sel('https://src.test/other\n').roster, 'https://src.test/in-state\nhttps://src.test/en/\nhttps://src.test/other\n', 'a root that moved');
  // off the origin's site: never, though that very page was captured
  rec('away', 'https://other.test/p');
  for (const extra of [{ external: true }, {}]) { log({ crawl: { redirects: [row('/away', 'https://other.test/p', extra)] } }); assert.equal(sel('https://src.test/other\n').roster, 'https://src.test/in-state\nhttps://src.test/other\n', `off-site ${JSON.stringify(extra)}`); }
  // a log of another shape holds no redirects; one that is no JSON is named
  for (const odd of [null, { runs: {} }, { runs: [null], crawl: { redirects: {} } }]) { log(odd); assert.equal(sel('https://src.test/other\n').roster, 'https://src.test/in-state\nhttps://src.test/other\n', JSON.stringify(odd)); }
  w('stardust/current/_crawl-log.json', '{ not json');
  assert.match(sel('https://src.test/other\n').err, /crawl log .*_crawl-log\.json/);
  log({ crawl: { redirects: [row('/old', 'https://src.test/new?edition=2')] } }); cover('/', '/new', '/in-state');
  assert.equal(sel('https://src.test/other\n').roster, 'https://src.test/other\n', 'delivered: never again');
  rmSync(dir, { recursive: true, force: true });
});

await check('select reads the deploy ledgers of the project the --state names, whatever the working directory: a ledger-only footer stays reserved when the script runs from elsewhere', () => {
  const elsewhere = realpathSync(mkdtempSync(join(tmpdir(), 'extend-roster-cwd-')));
  const r = spawnSync(process.execPath, [SCRIPT, 'select', '--candidates', join(proj, 'cand.txt'), '--out', join(elsewhere, 'roster.txt'), '--state', join(proj, 'stardust/state.json'), '--coverage', join(proj, 'stardust/rollout/coverage/pages.json'), '--content', join(proj, 'content')], { cwd: elsewhere, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stderr, /dropped https:\/\/src\.test\/footer — delivered at \/footer/, 'the footer is live only in stardust/deploy/ledger-c1.json');
  assert.doesNotMatch(readFileSync(join(elsewhere, 'roster.txt'), 'utf8'), /\/footer/);
  rmSync(elsewhere, { recursive: true, force: true });
});

await check('a deploy ledger that cannot be read stops select (exit 2, named, no roster): a reservation is never dropped silently', () => {
  pw('stardust/deploy/ledger-broken.json', '{ "/nav": { "status": "li');
  const r = prun('select', '--candidates', 'cand.txt', '--out', 'broken-roster.txt');
  assert.equal(r.code, 2, r.err); assert.match(r.err, /deploy ledger stardust\/deploy\/ledger-broken\.json/);
  assert.equal(existsSync(join(proj, 'broken-roster.txt')), false);
  rmSync(join(proj, 'stardust/deploy/ledger-broken.json'));
});

await check('output: a unit records the exact file of a roster page; a file at an opening destination, a non-roster file, a second file for one page, a non-document are refused (exit 2, nothing written)', () => {
  pw('content/visit/index.html', '<main>new visit page <a href="https://src.test/index.html">home</a></main>\n');
  pw('content/visit.html', '<main>a competing leaf</main>\n');
  pw('content/fragments/hours.html', '<div>hours</div>\n');
  pw('content/footer.html', '<footer>a pass render over the live footer</footer>\n');
  assert.equal(prun('output', '--pass', X, '--unit', 'c-visit', '--files', 'visit/index.html').code, 0);
  assert.equal(pr(`${X}/outputs/c-visit.paths`), '/visit/index.html\n');
  for (const [f, why] of [['visit.html', /roster page \/visit already has its output \/visit\/index\.html \(unit c-visit\)/], ['about.html', /\/about was taken when the pass opened/], ['footer.html', /\/footer was taken when the pass opened/], ['fragments/hours.html', /not a roster page \(a fragment the pages need goes in also\.paths\)/], ['visit/Index.HTML', /not a document/], ['content/visit/index.html', /not a document under content .*name it relative to content, as in visit\/index\.html/]]) {
    const r = prun('output', '--pass', X, '--unit', 'c-other', '--files', f);
    assert.equal(r.code, 2, f); assert.match(r.err, why);
  }
  assert.equal(existsSync(join(proj, X, 'outputs', 'c-other.paths')), false);
  assert.equal(prun('output', '--pass', X, '--unit', '../escape', '--files', 'visit/index.html').code, 2, 'a unit name is a file name, never a path');
  rmSync(join(proj, 'content', 'visit.html'));
});

await check('output: a record only grows — a resumed unit that reports a subset keeps its earlier claims', () => {
  pw('content/team.html', '<main>Team</main>\n');
  assert.equal(prun('output', '--pass', X, '--unit', 'c-visit', '--files', 'team.html').code, 0);
  assert.equal(pr(`${X}/outputs/c-visit.paths`), '/team.html\n/visit/index.html\n');
});

await check('output: concurrent units never lose each other\'s records — 12 writers at once, every page on the guard', async () => {
  const urls = Array.from({ length: 12 }, (_, i) => `https://src.test/many-${i}/`);
  const roster = pr(`${X}/urls.txt`);
  pw(`${X}/urls.txt`, `${roster}${urls.join('\n')}\n`);
  for (let i = 0; i < 12; i += 1) pw(`content/many-${i}/index.html`, `<main>${i}</main>\n`);
  const runs = Array.from({ length: 12 }, (_, i) => new Promise((done) => {
    spawn(process.execPath, [SCRIPT, 'output', '--pass', X, '--unit', `c-many-${i}`, '--files', `many-${i}/index.html`], { cwd: proj }).on('close', done);
  }));
  assert.deepEqual(await Promise.all(runs), Array(12).fill(0));
  assert.equal(prun('publish', '--pass', X).code, 0);
  assert.equal(pr('content/.deploy-allow').split('\n').filter((l) => l.startsWith('/many-')).length, 12);
  for (let i = 0; i < 12; i += 1) { rmSync(join(proj, 'content', `many-${i}`), { recursive: true }); rmSync(join(proj, X, 'outputs', `c-many-${i}.paths`)); }
  pw(`${X}/urls.txt`, roster);
});

await check('a document that is another file under a second name — a symbolic link (the file, or a folder above it) or a hard link — is refused by output and by publish: it can be an older document', () => {
  const roster = pr(`${X}/urls.txt`);
  pw(`${X}/urls.txt`, `${roster}https://src.test/linked\nhttps://src.test/dir/page\nhttps://src.test/hard\n`);
  symlinkSync('index.html', join(proj, 'content', 'linked.html'));
  linkSync(join(proj, 'content', 'about.html'), join(proj, 'content', 'hard.html'));
  mkdirSync(join(proj, 'real-dir')); pw('real-dir/page.html', '<main>outside content</main>\n');
  symlinkSync(join(proj, 'real-dir'), join(proj, 'content', 'dir'));
  for (const f of ['linked.html', 'dir/page.html', 'hard.html']) {
    const r = prun('output', '--pass', X, '--unit', 'c-link', '--files', f);
    assert.equal(r.code, 2, f); assert.match(r.err, /another file under a second name \(a symbolic or hard link\): never a pass output/);
    pw(`${X}/also.paths`, `/${f}\n`);
    const p = prun('publish', '--pass', X);
    assert.equal(p.code, 2, f); assert.match(p.err, /another file under a second name/);
  }
  rmSync(join(proj, X, 'also.paths')); rmSync(join(proj, 'content', 'linked.html')); rmSync(join(proj, 'content', 'hard.html')); unlinkSync(join(proj, 'content', 'dir')); rmSync(join(proj, 'real-dir'), { recursive: true });   // unlink: rmSync refuses a link to a folder on Node 25
  pw(`${X}/urls.txt`, roster);
});

await check('publish: units that record and publish at the same time never lose each other — 12 units each run output then publish, three rounds, and the guard lists every unit with no final publish', async () => {
  const roster = pr(`${X}/urls.txt`); const N = 12; const ROUNDS = 3;
  const names = Array.from({ length: N * ROUNDS }, (_, i) => `par-${i}`);
  pw(`${X}/urls.txt`, `${roster}${names.map((n) => `https://src.test/${n}/`).join('\n')}\n`);
  for (const n of names) pw(`content/${n}/index.html`, `<main>${n}</main>\n`);
  const step = (args) => new Promise((done) => { spawn(process.execPath, [SCRIPT, ...args], { cwd: proj }).on('close', done); });
  for (let r = 0; r < ROUNDS; r += 1) {
    const codes = await Promise.all(names.slice(r * N, (r + 1) * N).map(async (n) => {
      const a = await step(['output', '--pass', X, '--unit', `c-${n}`, '--files', `${n}/index.html`]);
      return a || step(['publish', '--pass', X]);
    }));
    assert.deepEqual(codes, Array(N).fill(0));
    assert.equal(pr('content/.deploy-allow').split('\n').filter((l) => l.startsWith('/par-')).length, N * (r + 1), `round ${r + 1}`);
  }
  assert.equal(existsSync(join(proj, X, 'guard.lock')), false, 'the lock is released, and it never lived in content/');
  for (const n of names) { rmSync(join(proj, 'content', n), { recursive: true }); rmSync(join(proj, X, 'outputs', `c-${n}.paths`)); }
  pw(`${X}/urls.txt`, roster);
});

await check('publish takes the pass lock: while another publish holds <pass>/guard.lock it writes nothing and waits; it finishes once the lock is released', async () => {
  rmSync(join(proj, 'content', '.deploy-allow'));
  mkdirSync(join(proj, X, 'guard.lock'));
  let code = null;
  const child = spawn(process.execPath, [SCRIPT, 'publish', '--pass', X], { cwd: proj });
  const closed = new Promise((done) => { child.on('close', (c) => { code = c; done(); }); });
  await new Promise((r) => { setTimeout(r, 500); });
  assert.equal(code, null, 'still waiting for the lock');
  assert.equal(existsSync(join(proj, 'content', '.deploy-allow')), false, 'nothing written while the lock is held');
  rmSync(join(proj, X, 'guard.lock'), { recursive: true });
  await closed;
  assert.equal(code, 0); assert.equal(existsSync(join(proj, 'content', '.deploy-allow')), true);
});

await check('publish stops on a second file at a pass output\'s destination (visit.html beside the recorded visit/index.html): rollout\'s autofix and library would read the draft — exit 2, the guard unchanged', () => {
  assert.equal(prun('publish', '--pass', X).code, 0);
  const before = pr('content/.deploy-allow');
  pw('content/visit.html', '<main>DRAFT-MARKER a competing leaf, never delivered</main>\n');
  const r = prun('publish', '--pass', X);
  assert.equal(r.code, 2, r.err);
  assert.match(r.err, /refused \/visit\.html — shares the destination \/visit with the pass document \/visit\/index\.html: remove or rename it/);
  assert.equal(pr('content/.deploy-allow'), before);
  rmSync(join(proj, 'content', 'visit.html'));
});

await check('publish stops when also.paths names a file at a destination another kept file holds — the leaf beside a recorded page, or two fragments at one destination: exit 2, the guard unchanged', () => {
  assert.equal(prun('publish', '--pass', X).code, 0);
  const before = pr('content/.deploy-allow');
  try {
    pw('content/visit.html', '<main>a leaf at the destination of the recorded visit/index.html</main>\n');
    pw(`${X}/also.paths`, '/visit.html\n');
    let r = prun('publish', '--pass', X);
    assert.equal(r.code, 2, r.err); assert.match(r.err, /refused \/visit\.html — shares the destination \/visit with \/visit\/index\.html/);
    assert.equal(pr('content/.deploy-allow'), before);
    rmSync(join(proj, 'content', 'visit.html'));
    pw('content/fragments/promo.html', '<div>a</div>\n'); pw('content/fragments/promo/index.html', '<div>b</div>\n');
    pw(`${X}/also.paths`, '/fragments/promo.html\n/fragments/promo/index.html\n');
    r = prun('publish', '--pass', X);
    assert.equal(r.code, 2, r.err); assert.match(r.err, /refused \/fragments\/promo\/index\.html — shares the destination \/fragments\/promo with \/fragments\/promo\.html/);
    assert.equal(pr('content/.deploy-allow'), before);
  } finally {
    for (const f of ['content/visit.html', 'content/fragments/promo.html', 'content/fragments/promo', `${X}/also.paths`]) rmSync(join(proj, f), { recursive: true, force: true });
    pw('content/.deploy-allow', before);
  }
});

await check('publish stops when also.paths names a file at a roster page no unit recorded: a page is published through `output`, never as a fragment — exit 2, the guard unchanged; the same file recorded by a unit is published', () => {
  assert.equal(prun('publish', '--pass', X).code, 0);
  const before = pr('content/.deploy-allow');
  try {
    pw('content/gone.html', '<main>a roster page, written but not recorded by a unit</main>\n');
    pw(`${X}/also.paths`, '/gone.html\n');
    const r = prun('publish', '--pass', X);
    assert.equal(r.code, 2, r.err); assert.match(r.err, /refused \/gone\.html — \/gone is a roster page: a unit records it with `output`, not in also\.paths/);
    assert.equal(pr('content/.deploy-allow'), before);
    rmSync(join(proj, X, 'also.paths'));
    assert.equal(prun('output', '--pass', X, '--unit', 'c-gone', '--files', 'gone.html').code, 0);
    assert.equal(prun('publish', '--pass', X).code, 0);
    assert.match(pr('content/.deploy-allow'), /^\/gone$/m);
  } finally {
    for (const f of ['content/gone.html', `${X}/also.paths`, `${X}/outputs/c-gone.paths`]) rmSync(join(proj, f), { force: true });
    pw('content/.deploy-allow', before);
  }
});

await check('publish: the guard names its pass, then lists the recorded outputs and also.paths as DA paths — never an opening document; a draft and a file at a roster page no unit recorded are held and named; a refused entry writes nothing', () => {
  pw('content/gone.html', '<main>a file at a roster page no unit recorded</main>\n');
  pw('content/draft.html', '<main>an owner draft, made during the pass</main>\n');
  let r = prun('publish', '--pass', X);
  assert.equal(r.code, 0, r.err);
  assert.equal(pr('content/.deploy-allow'), '# pass x1\n/team\n/visit/index\n');
  for (const re of [/held \/gone\.html — no unit recorded it as the output of roster page \/gone/, /held \/draft\.html — new, neither a unit's output nor in also\.paths/]) assert.match(r.err, re);
  // a file at a destination a document held at the opening (the footer render, the nav) is never listed, new or not
  assert.doesNotMatch(r.err, /held \/(index|about|nav|old-draft|footer)\.html/);
  pw(`${X}/also.paths`, '/fragments/hours.html\n');
  assert.equal(prun('publish', '--pass', X).code, 0);
  assert.equal(pr('content/.deploy-allow'), '# pass x1\n/fragments/hours\n/team\n/visit/index\n');
  pw('content/seen.html', '<main>a fragment at a captured page\'s destination</main>\n');
  for (const [entry, why] of [['/nav.html', /\/nav was taken when the pass opened/], ['/footer.html', /\/footer was taken when the pass opened/], ['/seen.html', /\/seen was taken when the pass opened/], ['/library/blocks/hero.html', /no such document/], ['/nope.html', /no such document/]]) {
    pw(`${X}/also.paths`, `/fragments/hours.html\n${entry}\n`);
    r = prun('publish', '--pass', X);
    assert.equal(r.code, 2, entry); assert.match(r.err, why);
    assert.equal(pr('content/.deploy-allow'), '# pass x1\n/fragments/hours\n/team\n/visit/index\n', 'nothing written');
  }
  pw(`${X}/also.paths`, '/fragments/hours.html\n');
});

// ---- composition: the guard, read by the real localizer and the real deployer ------------------------------------
const DEPLOY = join(HERE, '..', '..', '..', 'deploy', 'scripts');
const puts = [];
const da = createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    if (req.method === 'PUT') puts.push(decodeURIComponent(req.url));
    res.writeHead(req.method === 'PUT' ? 201 : 200, { 'content-type': 'text/html' }); res.end('<div><p>ok</p></div>');
  });
});
await new Promise((r) => { da.listen(0, '127.0.0.1', r); });
const BASE = `http://127.0.0.1:${da.address().port}`;
const deploy = (...args) => new Promise((done) => {
  const env = { ...process.env, DA_TOKEN: 'test-token', DA_SOURCE_BASE: `${BASE}/source`, AEM_ADMIN_BASE: BASE, DEPLOY_VERIFY_ORIGIN: BASE };
  delete env.ADOBE_IMS_TOKEN_FILE;
  const c = spawn(process.execPath, [join(DEPLOY, 'deploy-batch.mjs'), '--org', 'o', '--repo', 'r', '--branch', 'main', '--content', 'content', '--backoff-ms', '1', ...args], { cwd: proj, env });
  let err = ''; c.stderr.on('data', (d) => { err += d; }); c.on('close', (code) => done({ code, err }));
});

await check('composition: with the guard `publish` wrote, the real localizer rewrites the pass\'s documents only — home and nav keep their bytes and their links to the source — and its --check passes', () => {
  const loc = (...a) => spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content', ...a], { cwd: proj, encoding: 'utf8' });
  const r = loc('--json');
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout).held, ['/index.html', '/nav.html'], 'the older documents whose links would change: named for the report');
  assert.equal(pr('content/index.html'), INDEX); assert.equal(pr('content/nav.html'), NAV);
  assert.match(pr('content/visit/index.html'), /<a href="\/">home<\/a>/, 'the pass page links to the delivered home');
  assert.equal(loc('--check').status, 0);
});

await check('composition: a held draft never takes the URL of a pass page — a third document\'s link to /visit/ resolves to the recorded output (the folder index), not the competing leaf', () => {
  pw('content/team.html', '<main>Team <a href="https://src.test/visit/">Visit</a></main>\n');
  pw('content/visit.html', '<main>a competing leaf, saved after the last publish</main>\n');
  const r = spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content'], { cwd: proj, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(pr('content/team.html'), '<main>Team <a href="/visit/">Visit</a></main>\n', 'content/visit.html (held) and content/visit/index.html (listed) share one lookup key');
  rmSync(join(proj, 'content', 'visit.html'));
});

await check('composition: a new document the guard holds is no link target — a pass page keeps its absolute link to an owner\'s draft made during the pass, and still links to an older document locally', () => {
  const TEAM = pr('content/team.html');
  pw('content/team.html', '<main><a href="https://src.test/new-offer.html">offer</a> <a href="https://src.test/about">about</a></main>\n');
  pw('content/new-offer.html', '<main>an owner draft, made during the pass: never sent</main>\n');
  try {
    const r = spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content'], { cwd: proj, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.equal(pr('content/team.html'), '<main><a href="https://src.test/new-offer.html">offer</a> <a href="/about">about</a></main>\n');
    // without the opening snapshot the localizer cannot tell an older document from a new one: it writes nothing
    const OPENING = pr(`${X}/opening.paths`); const before = pr('content/team.html');
    rmSync(join(proj, X, 'opening.paths'));
    const m = spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content'], { cwd: proj, encoding: 'utf8' });
    pw(`${X}/opening.paths`, OPENING);
    assert.equal(m.status, 1, m.stderr); assert.match(m.stderr, /opening\.paths is missing — nothing was sent or written/);
    assert.equal(pr('content/team.html'), before);
  } finally { rmSync(join(proj, 'content', 'new-offer.html')); pw('content/team.html', TEAM); }
});

await check('composition: the real deployer sends the guard\'s documents only, with --force and without --paths; naming an older page in --paths exits 2 with no request', async () => {
  const all = await deploy('--force');
  assert.equal(all.code, 0, all.err);
  assert.deepEqual([...puts].sort(), ['/source/o/r/fragments/hours.html', '/source/o/r/team.html', '/source/o/r/visit/index.html'], 'the actual PUT paths');
  puts.length = 0;
  pw('older.paths', '/index\n/visit/index\n');
  const named = await deploy('--force', '--paths', 'older.paths');
  assert.equal(named.code, 2, named.err); assert.match(named.err, /does not list \/index \(named in --paths\) — nothing was sent/);
  assert.deepEqual(puts, []);
});

await check('composition: recovery with the guard gone — while the ledger shows the pass open, the real deployer and the real localizer refuse (no PUT, no byte changed); once `extend end` is written they run as on main', async () => {
  rmSync(join(proj, 'content', '.deploy-allow'));
  puts.length = 0;
  const forced = await deploy('--force');
  assert.equal(forced.code, 2, forced.err); assert.match(forced.err, /extend pass x1 is open .* and content\/\.deploy-allow is missing — nothing was sent or written/);
  assert.deepEqual(puts, [], 'a forced recovery batch sends nothing: not the home, not the nav, not the owner draft');
  const loc = spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content'], { cwd: proj, encoding: 'utf8' });
  assert.equal(loc.status, 1, loc.stderr); assert.match(loc.stderr, /extend pass x1 is open/);
  assert.equal(pr('content/index.html'), INDEX); assert.equal(pr('content/nav.html'), NAV);
  assert.equal(prun('publish', '--pass', X).code, 0, 'publish puts the guard back');
  assert.equal((await deploy('--force')).code, 0);
  assert.deepEqual([...puts].sort(), ['/source/o/r/fragments/hours.html', '/source/o/r/team.html', '/source/o/r/visit/index.html'], 'after recovery: the pass\'s documents only');
  assert.equal(pr('content/index.html'), INDEX, 'the older files\' bytes after recovery');
  pw('stardust/status.jsonl', `${pr('stardust/status.jsonl')}${line({ phase: 'extend', event: 'end', track: 'x1' })}`);
  puts.length = 0;
  const stale = await deploy('--force');
  assert.equal(stale.code, 2, stale.err); assert.match(stale.err, /belongs to extend pass x1, but no extend pass is open/);
  assert.deepEqual(puts, [], 'a guard left after extend end authorizes nothing');
  rmSync(join(proj, 'content', '.deploy-allow'));
  assert.equal((await deploy('--force')).code, 0);
  assert.ok(puts.includes('/source/o/r/index.html'), 'no open pass and no guard: main\'s behaviour');
});

await check('a second pass: with x2 open, a retried `publish --pass x1` writes nothing (exit 2), and a guard that names x1 — or no pass — is refused by the real deployer and the real localizer: x1\'s documents existed when x2 opened', async () => {
  pw('stardust/status.jsonl', `${pr('stardust/status.jsonl')}${line({ phase: 'extend', event: 'start', track: 'x2' })}`);
  const retry = prun('publish', '--pass', X);
  assert.equal(retry.code, 2, retry.err); assert.match(retry.err, /is not the open extend pass \(pass x2 is open\) — nothing written/);
  assert.equal(existsSync(join(proj, 'content', '.deploy-allow')), false);
  for (const [guard, why] of [['# pass x1\n/team\n/visit/index\n', /belongs to extend pass x1, but pass x2 is open/], ['/team\n', /names no pass, but pass x2 is open/]]) {
    pw('content/.deploy-allow', guard); puts.length = 0;
    const d = await deploy('--force');
    assert.equal(d.code, 2, d.err); assert.match(d.err, why); assert.deepEqual(puts, []);
    const l = spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content'], { cwd: proj, encoding: 'utf8' });
    assert.equal(l.status, 1, l.stderr); assert.match(l.stderr, why);
  }
  assert.equal(pr('content/index.html'), INDEX);
});

await check('two passes open in the ledger at once: the real deployer and the real localizer refuse (no PUT, no byte changed), with a guard of either pass, and publish refuses too', async () => {
  const closed = pr('stardust/status.jsonl');
  assert.match(closed, /"track":"x2"/, 'the check above left pass x2 open');
  pw('stardust/status.jsonl', `${closed}${line({ phase: 'extend', event: 'start', track: 'x3' })}`);   // x2 is still open
  for (const guard of ['# pass x2\n/team\n', '# pass x3\n/team\n']) {
    pw('content/.deploy-allow', guard); puts.length = 0;
    const d = await deploy('--force');
    assert.equal(d.code, 2, d.err); assert.match(d.err, /more than one extend pass is open \(x2, x3\)/); assert.deepEqual(puts, []);
    const l = spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content'], { cwd: proj, encoding: 'utf8' });
    assert.equal(l.status, 1, l.stderr); assert.match(l.stderr, /more than one extend pass is open/);
  }
  const p = prun('publish', '--pass', X.replace('x1', 'x3'));
  assert.equal(p.code, 2, p.err); assert.match(p.err, /more than one extend pass is open/);
  assert.equal(pr('content/index.html'), INDEX);
  // a track written in upper case by hand is the same pass
  pw('stardust/status.jsonl', `${closed}${line({ phase: 'extend', event: 'end', track: 'X2' })}`);
  rmSync(join(proj, 'content', '.deploy-allow')); puts.length = 0;
  assert.equal((await deploy('--force')).code, 0, 'X2 closes x2: no pass is open');
});

await check('an `extend start` line without a track — ledger.mjs writes one when --track is missing or blank — is an open pass that no guard can name: the real deployer and the real localizer refuse (no PUT, no byte changed), publish refuses, and its own `extend end` line clears it', async () => {
  const closed = pr('stardust/status.jsonl');
  for (const start of [{ phase: 'extend', event: 'start' }, { phase: 'extend', event: 'start', track: '   ' }]) {
    pw('stardust/status.jsonl', `${closed}${line(start)}`); puts.length = 0;
    const d = await deploy('--force');
    assert.equal(d.code, 2, d.err); assert.match(d.err, /an extend pass was opened without a track/); assert.deepEqual(puts, []);
    const l = spawnSync(process.execPath, [join(DEPLOY, 'localize-links.mjs'), '--source-host', 'src.test', '--content', 'content'], { cwd: proj, encoding: 'utf8' });
    assert.equal(l.status, 1, l.stderr); assert.match(l.stderr, /opened without a track/);
    const p = prun('publish', '--pass', X);
    assert.equal(p.code, 2, p.err); assert.match(p.err, /opened without a track/);
  }
  assert.equal(pr('content/index.html'), INDEX);
  pw('stardust/status.jsonl', `${closed}${line({ phase: 'extend', event: 'start' })}${line({ phase: 'extend', event: 'end' })}`); puts.length = 0;
  assert.equal((await deploy('--force')).code, 0, 'the line has its end: no pass is open');
});

da.close();
rmSync(proj, { recursive: true, force: true });
rmSync(root, { recursive: true, force: true });
console.log(failed ? `\nextend-roster: ${failed} of ${checks} checks failed` : `\nextend-roster: all ${checks} checks passed`);
process.exit(failed ? 1 : 0);
