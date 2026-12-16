#!/usr/bin/env node
// skills/diff/scripts/test/live-snapshot.test.mjs — the live snapshot (live-snapshot.mjs, live-snapshot-capture.mjs).
// No browser: the spec (specFor / mergeSpec / specMissing, chrome-parity's region order), capture settings
// (flagsChanged, overlayChanged), STALENESS (missing, schema, URL, width, not the baseline's load, age, settings,
// coverage → a reason; fresh → null), hashes and URLs, the per-probe readers refusing what they do not cover,
// unitSide and presenceSide over a synthetic table, treeHtml, the CLI (check exit 0 / 2, info, html, usage 125) and
// --help in an empty cwd. PROBE PARITY, where playwright is importable (from the cwd or the plugin tree): on ONE load
// of a local fixture page (cards, a clipped card, sr-only text, a shadow root, a script-built <div> inside a <p>,
// header / footer landmarks, a promo region), every probe's own in-page measurement taken directly equals what the
// probe reads back from the snapshot taken on that page — unit-geometry for three selectors (one only resolvable on
// the DOM as built, one invalid), content-presence at its defaults and re-scoped to --main / --variable, content-diff,
// visual-diff and chrome-parity. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  F, chromeRegionKeys, contentDiffSide, flagsChanged, htmlText, mergeSpec, overlayChanged, presenceSide, sameUrl, sourceHashOf, specFor, specMissing,
  staleness, treeHtml, unitSide, visualDiffSide, chromeParitySide,
} from '../live-snapshot.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'live-snapshot.mjs');
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${String(e.stack || e.message).split('\n').slice(0, 6).join('\n  ')}`); } };

// a minimal snapshot: body (0) > main (1) > [card (2) > [h3 (3), a (4)], promo (5) > p (6)]; header landmark absent
const R = (end, parent, sel, x, y, w, h, flags = F.RENDERED, scope = -1) => [end, parent, scope, sel, x, y, w, h, flags];
const synthetic = (over = {}) => ({
  schema: 1, url: 'https://www.example.com/a', width: 1440, capturedAt: '2026-12-01T10:00:00.000Z', contentHash: 'sha256:abc', sourceHash: 'sha256:def', status: 200,
  flags: { consent: null, dismiss: '.cookie', noDismiss: false, locale: null, holdTimers: 2000, main: ['main'] },
  spec: specFor({ main: 'main' }), page: { pageW: 1440, docH: 2000 },
  landmarks: [],
  elements: { cols: [], rows: [R(6, -1, 'body', 0, 0, 1440, 2000), R(6, 0, 'main', 0, 0, 1440, 1500), R(4, 1, 'div.card', 100, 200, 300, 400, F.RENDERED | F.BOXED), R(3, 2, 'h3', 120, 220, 200, 30), R(4, 2, 'a.more', 120, 560, 80, 20), R(6, 1, 'aside.promo', 0, 900, 1440, 100), R(6, 5, 'p', 10, 910, 400, 20)] },
  nodes: { 2: { role: null, own: '', fs: 16, lh: 22, fw: '400', color: 'rgb(0, 0, 0)', position: 'static', bg: 'rgb(255, 255, 255)' }, 3: { role: 'heading', own: 'title', vt: 'title', fs: 24, lh: 30, fw: '700', color: 'rgb(0, 0, 0)', position: 'static' }, 4: { role: 'link', own: 'more', vt: 'more', fs: 14, lh: 20, fw: '400', color: 'rgb(0, 0, 255)', position: 'static' }, 6: { role: null, own: 'promo text', fs: 14, lh: 20, fw: '400', color: 'rgb(0, 0, 0)', position: 'static' } },
  probes: {
    contentDiff: [{ key: { profile: 'generic', main: 'main', chrome: true }, roots: { 'P:main': { items: [{ role: 'heading', text: 'title' }] } } }],
    visualDiff: [{ key: { main: 'main' }, metrics: { viewport: 1440, headings: [] } }],
    chromeParity: [{ key: { probe: 3, regions: ['header=@landmark', 'footer=@landmark'] }, data: { header: { found: false } } }],
    contentPresence: { key: { minCut: 2, countWords: null, moreWords: null }, mainN: 1, inv: { docH: 2000, pageW: 1440, root: 'main', items: [{ kind: 'heading', state: 'visible', text: 'title', n: 3, variable: false, inRoot: true, inChrome: false, x: 120, y: 220, w: 200, h: 30 }, { kind: 'text', state: 'visible', text: 'promo text', n: 6, variable: false, inRoot: true, inChrome: false, x: 10, y: 910, w: 400, h: 20 }] }, clip: { counts: { total: 0 }, groups: [], findings: [] }, textBoxes: [] },
  },
  dom: ['html', null, -1, ['body', null, 0, ['main', null, 1, ['div', { class: 'card' }, 2, ['h3', null, 3, 'Title'], ['a', { class: 'more', href: '/x' }, 4, 'More']], ['aside', { class: 'promo' }, 5, ['p', null, 6, 'Promo & <text>']]]]],
  ...over,
});
const baselineOf = (s) => ({ snapshot: { file: 'live-snapshot.json', capturedAt: s.capturedAt, contentHash: s.contentHash } });

await check('spec: specFor covers content-diff and visual-diff at --main and chrome-parity\'s regions; mergeSpec keeps the union; specMissing names what is not covered', () => {
  const a = specFor({ main: 'main' }); const b = specFor({ main: '#content', chromeRegions: ['strip=.quick|.ql'] });
  assert.deepEqual(specMissing(a, a), []);
  assert.deepEqual(specMissing(a, b), ['content-diff --main #content (generic)', 'visual-diff --main #content', 'chrome-parity regions header=@landmark strip=.quick footer=@landmark']);
  const u = mergeSpec(a, b);
  assert.deepEqual([specMissing(u, a), specMissing(u, b)], [[], []]);
  assert.equal(u.contentDiff.length, 2); assert.deepEqual(mergeSpec(u, a), u, 'merging again changes nothing');
});
await check('chromeRegionKeys: chrome-parity\'s own order and spelling — header by landmark, the given regions, footer by landmark; a given header replaces the landmark one', async () => {
  const { parseArgs } = await import('../../../replica/scripts/chrome-parity.mjs');
  for (const regions of [[], ['strip=.quick-links|.ql'], ['header=#top|.hdr', 'promo=.p']]) {
    const argv = ['node', 'chrome-parity.mjs', 'https://a/', 'https://b/', ...regions.flatMap((r) => ['--region', r])];
    assert.deepEqual(chromeRegionKeys(regions), parseArgs(argv).opts.regions.map((r) => `${r.name}=${r.live}`));
  }
  assert.throws(() => chromeRegionKeys(['no-equals']), /bad chrome region/);
});
await check('settings: only the settings a call gives are compared (no locale = en-US); overlayChanged compares a probe\'s own dismissal, selectors and locale', () => {
  const rec = { consent: '#ok', dismiss: '.a,.b', noDismiss: false, locale: null, holdTimers: 2000 };
  assert.deepEqual(flagsChanged(rec, {}), []);
  assert.deepEqual(flagsChanged(rec, { consent: '#ok', locale: 'en-US', holdTimers: 2000 }), []);
  assert.deepEqual(flagsChanged(rec, { consent: '#other', locale: 'de-DE', holdTimers: 3000 }), ['consent', 'locale', 'holdTimers']);
  assert.deepEqual(overlayChanged(rec, { dismissed: true, extras: ['.b', '#ok', '.a'] }), []);
  assert.deepEqual(overlayChanged(rec, { dismissed: true, extras: ['#ok,.a,.b'], locale: 'en-US' }), [], 'consent and dismiss joined, as the diff probes take them');
  assert.match(overlayChanged(rec, { dismissed: true, extras: ['.c'] })[0], /overlay selectors/);
  assert.match(overlayChanged(rec, { dismissed: false })[0], /no-dismiss/);
  assert.match(overlayChanged({ noDismiss: true }, { dismissed: true })[0], /dismiss/);
  assert.match(overlayChanged(rec, { dismissed: true, extras: null, locale: 'fr-FR' })[0], /locale/);
});
await check('staleness: missing, another schema, URL or width, not the baseline\'s load, too old, other settings, not covering → a reason; fresh → null', () => {
  const s = synthetic(); const now = Date.parse('2026-12-02T10:00:00.000Z');
  assert.equal(staleness(null), 'missing');
  assert.match(staleness({ ...s, schema: 0 }), /schema 0/);
  assert.equal(staleness(s, { url: 'https://www.example.com/a/#top', width: 1440, baseline: baselineOf(s), now }), null, 'a trailing slash and a fragment are the same page');
  assert.match(staleness(s, { url: 'https://www.example.com/b' }), /frozen from/);
  assert.match(staleness(s, { width: 360 }), /1440px, not 360px/);
  assert.match(staleness(s, { baseline: {} }), /records no snapshot/);
  assert.match(staleness(s, { baseline: { snapshot: { capturedAt: 'x', contentHash: s.contentHash } } }), /not the frozen reference's load/);
  assert.match(staleness(s, { maxAgeHours: 12, now }), /24\.0 h old \(limit 12 h\)/);
  assert.equal(staleness(s, { maxAgeHours: 0, now }), null, '0 = no age limit');
  assert.equal(staleness(s, { maxAgeHours: 48, now }), null);
  assert.match(staleness(s, { given: { locale: 'de-DE' } }), /capture settings changed \(locale\)/);
  assert.match(staleness(s, { need: specFor({ main: '#content' }) }), /does not cover content-diff --main #content/);
  assert.equal(staleness(s, { need: specFor({ main: 'main' }), given: { dismiss: '.cookie', holdTimers: 2000 } }), null);
});
await check('hashes and URLs: htmlText drops comments, scripts, styles and tags; sourceHashOf is stable across attribute-only changes and moves with text; sameUrl ignores the fragment and a trailing slash', () => {
  assert.equal(htmlText('<!-- c --><p class="a">Hello <b>world</b></p><script>var x=1</script><style>p{}</style>'), 'Hello world');
  assert.equal(sourceHashOf('<p nonce="1">Hi</p>'), sourceHashOf('<p nonce="2">Hi</p>'));
  assert.notEqual(sourceHashOf('<p>Hi</p>'), sourceHashOf('<p>Bye</p>'));
  assert.equal(sourceHashOf(null), null);
  assert.equal(sameUrl('https://A.example.com/x/', 'https://a.example.com/x#y'), true);
  assert.equal(sameUrl('https://a.example.com/x?q=1', 'https://a.example.com/x'), false);
});
await check('readers: each probe\'s side for what was frozen; another --main / profile / region list / content-presence setting is refused, naming the fix', () => {
  const s = synthetic();
  assert.deepEqual(contentDiffSide(s, { profile: 'generic', main: 'main', chrome: true })['P:main'].items[0].text, 'title');
  assert.throws(() => contentDiffSide(s, { main: '#content' }), /does not cover content-diff --main #content/);
  assert.throws(() => contentDiffSide(s, { main: 'main', chrome: false }), /--no-chrome/);
  assert.deepEqual(visualDiffSide(s, { main: null }).viewport, 1440);
  assert.throws(() => visualDiffSide(s, { main: '.x' }), /visual-diff --main \.x/);
  assert.deepEqual(chromeParitySide(s, { regions: ['header=@landmark', 'footer=@landmark'], probe: 3 }), { header: { found: false } });
  assert.throws(() => chromeParitySide(s, { regions: ['header=@landmark', 'footer=@landmark'], probe: 4 }), /probe version 4/);
  assert.throws(() => presenceSide(s, { minCut: 5 }), /--min-cut 5/);
  const copy = contentDiffSide(s, {}); copy['P:main'].items[0].text = 'changed';
  assert.equal(contentDiffSide(s, {})['P:main'].items[0].text, 'title', 'a reader returns a copy');
});
await check('unitSide over the table: units in document order, elements relative to the unit, boxes and texts as unitInventoryInPage keeps them; a bad selector is the probe\'s error shape', () => {
  const s = synthetic();
  const u = unitSide(s, '.card', 1, [2]);
  assert.deepEqual([u.matches, u.visibleMatches, u.units.length, u.units[0].path, u.units[0].rect], [1, 1, 1, 'main > div.card', { x: 100, y: 200, w: 300, h: 400 }]);
  assert.deepEqual(u.units[0].elements.map((e) => [e.role, e.text, e.x, e.y, e.w, e.h, e.absY, e.hidden]), [['heading', 'title', 20, 20, 200, 30, 220, false], ['link', 'more', 20, 360, 80, 20, 560, false]]);
  assert.deepEqual(unitSide(s, '.nope', 1, []), { sel: '.nope', matches: 0, visibleMatches: 0, units: [] });
  assert.deepEqual(unitSide(s, ':bad(', 1, null), { sel: ':bad(', error: 'bad selector', matches: 0, units: [] });
  const hidden = synthetic(); hidden.elements.rows[4][8] |= F.CLIP_HIDDEN; hidden.elements.rows[3][8] = 0;
  assert.deepEqual(unitSide(hidden, '.card', 1, [2]).units[0].elements.map((e) => [e.role, e.hidden]), [['link', true]], 'not rendered → skipped; clipped → hidden');
});
await check('presenceSide: the frozen inventory as is at the defaults; re-scoped to --main and --variable on the table (inRoot, variable, root)', () => {
  const s = synthetic();
  const d = presenceSide(s);
  assert.deepEqual([d.url, d.status, d.root, d.items.length], ['https://www.example.com/a', 200, 'main', 2]);
  const r = presenceSide(s, { rootSel: '.card', variableSels: ['.promo'] }, new Map([['.card', [2]], ['.promo', [5]]]));
  assert.deepEqual(r.items.map((i) => [i.text, i.inRoot, i.variable]), [['title', true, false], ['promo text', false, true]]);
  assert.equal(r.root, 'div.card');
  const none = presenceSide(s, { rootSel: '#absent' }, new Map([['#absent', []]]));
  assert.deepEqual([none.root, none.items.map((i) => i.inRoot)], [null, [null, null]]);
});
await check('treeHtml: the frozen DOM as HTML, text escaped, data-sd-n on rowed elements', () => {
  assert.equal(treeHtml(synthetic().dom), '<html><body data-sd-n="0"><main data-sd-n="1"><div class="card" data-sd-n="2"><h3 data-sd-n="3">Title</h3><a class="more" href="/x" data-sd-n="4">More</a></div><aside class="promo" data-sd-n="5"><p data-sd-n="6">Promo &amp; &lt;text&gt;</p></aside></main></body></html>');
});
await check('CLI: check fresh → exit 0, stale / missing → exit 2 with the reason; info and html print; usage → 125; --help in an empty cwd writes nothing', () => {
  const dir = mkdtempSync(join(tmpdir(), 'live-snapshot-'));
  try {
    const s = synthetic(); const f = join(dir, 'live-snapshot.json'); const b = join(dir, 'baseline.json');
    writeFileSync(f, JSON.stringify(s)); writeFileSync(b, JSON.stringify(baselineOf(s)));
    const run = (...a) => spawnSync(process.execPath, [SCRIPT, ...a], { cwd: dir, encoding: 'utf8' });
    let r = run('check', f, '--baseline', b, '--url', s.url, '--width', '1440', '--main', 'main', '--dismiss', '.cookie', '--hold-timers', '--hold-min', '2000');
    assert.deepEqual([r.status, /^fresh — /.test(r.stdout)], [0, true], r.stdout + r.stderr);
    r = run('check', f, '--main', '#content'); assert.deepEqual([r.status, r.stdout.trim()], [2, 'stale: does not cover content-diff --main #content (generic); visual-diff --main #content']);
    r = run('check', f, '--chrome-region', 'strip=.q'); assert.equal(r.status, 2); assert.match(r.stdout, /chrome-parity regions header=@landmark strip=\.q footer=@landmark/);
    r = run('check', join(dir, 'none.json')); assert.deepEqual([r.status, /^missing: /.test(r.stdout)], [2, true]);
    writeFileSync(b, JSON.stringify({})); r = run('check', f, '--baseline', b); assert.match(r.stdout, /^stale: the frozen reference records no snapshot/);
    r = run('info', f); assert.equal(r.status, 0); assert.match(r.stdout, /7 elements, 4 content nodes/);
    r = run('html', f); assert.match(r.stdout, /^<!doctype html>\n<html><body data-sd-n="0">/);
    assert.equal(run('nope', f).status, 125); assert.equal(run('check').status, 125); assert.equal(run('check', f, '--max-age', 'x').status, 125);
    const empty = mkdtempSync(join(tmpdir(), 'live-snapshot-help-'));
    r = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd: empty, encoding: 'utf8' });
    assert.deepEqual([r.status, /^live-snapshot —/.test(r.stdout), /Writes: nothing/.test(r.stdout), readdirSync(empty).length], [0, true, true, 0]);
    rmSync(empty, { recursive: true, force: true });
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// ---- probe parity on one load (needs playwright) -------------------------------------------------------------------
const FIXTURE = `<!doctype html><html><head><meta charset="utf-8"><title>fixture</title><style>
  body{margin:0;font:16px/1.4 sans-serif} header,footer{display:flex;gap:12px;padding:16px;background:#123;color:#fff} header a,footer a{color:#fff}
  main{display:block;padding:24px} .cards{display:flex;gap:16px} .card{width:260px;border:1px solid #ccc;padding:12px;background:#fafafa}
  .card .badge{background:#c00;color:#fff;padding:2px 6px;font-size:12px} .clip{height:60px;overflow:hidden} .sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
  .gone{display:none} .promo{padding:16px;background:#ffe} h1{font-size:32px;text-transform:uppercase}
</style></head><body>
<header><a href="/">Home</a><nav><a href="/a">Alpha</a><a href="/b">Beta</a></nav><button aria-label="Search">⌕</button></header>
<main id="content"><h1>Fixture page</h1><p class="intro">An introduction that is long enough to count as text.</p>
<div class="cards">
  <div class="card"><span class="badge">New</span><h3>First card</h3><p>Body of the first card with some words.</p><a href="/one">Read one</a></div>
  <div class="card"><h3>Second card</h3><div class="clip"><p>Line one of a clipped card.</p><p>Line two.</p><p>Line three, hidden by the clip.</p><a href="/two">Read two</a></div></div>
  <div class="card"><h3>Third card</h3><p>Third body.</p><a href="/three">Read three</a><span class="sr">Screen reader only</span></div>
</div>
<x-shadow></x-shadow><p id="host-p"></p><p class="gone">Not rendered</p>
<aside class="promo"><h2>Promo heading</h2><p>Promotional copy that changes per session.</p><a href="/offer">See the offer</a></aside>
</main>
<footer><a href="/legal">Legal</a><a href="/privacy">Privacy</a><p>© Fixture</p></footer>
<script>
  customElements.define('x-shadow', class extends HTMLElement { connectedCallback() { const r = this.attachShadow({ mode: 'open' }); r.innerHTML = '<section class="inner"><h3>Shadow heading</h3><a href="/shadow">Shadow link</a><p>Shadow text here.</p></section>'; } });
  const d = document.createElement('div'); d.className = 'inner-card'; d.innerHTML = '<h4>Built in a p</h4><a href="/built">Built link</a>'; document.getElementById('host-p').appendChild(d);
</script></body></html>`;

const pwProbe = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('playwright');"], { cwd: process.cwd(), encoding: 'utf8' });
const pwHere = spawnSync(process.execPath, ['--input-type=module', '-e', "await import('playwright');"], { cwd: HERE, encoding: 'utf8' });
if (pwProbe.status !== 0 && pwHere.status !== 0) {
  console.log('skip  probe parity on one load (playwright not importable from the cwd or the plugin tree; run this test from a project that has it)');
} else {
  const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' }); res.end(FIXTURE); });
  await new Promise((r) => { server.listen(0, '127.0.0.1', r); });
  const url = `http://127.0.0.1:${server.address().port}/page`;
  const front = await import('../../../stardust/scripts/browser.mjs');
  const { inPage } = await import('../clip-probe.mjs');
  const { unitInventoryInPage } = await import('../unit-geometry.mjs');
  const { presenceInventoryInPage } = await import('../content-presence.mjs');
  const { inventoryRoots, parseRoots } = await import('../content-diff.mjs');
  const { analyse } = await import('../visual-diff.mjs');
  const { resolveProfile } = await import('../diff-profiles.mjs');
  const { captureSnapshot } = await import('../live-snapshot-capture.mjs');
  const { resolveSelectors } = await import('../live-snapshot.mjs');
  const { measureChrome, PROBE_VERSION } = await import('../../../replica/scripts/chrome-parity.mjs');
  const browser = await front.openBrowser({ mode: 'plain' });
  try {
    const ctx = await front.newContext(browser, { viewport: { width: 1200, height: 900 } });
    const page = await ctx.newPage();
    const resp = await front.goto(page, url, { waitUntil: 'load' });
    await page.waitForTimeout(300);
    const stripN = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'n' ? undefined : v)));
    // the probes' own measurements of this load, taken directly (900 px tall, as their pages open)
    const SELS = ['.card', '.cards > .card:nth-child(2)', 'p > div.inner-card', 'x-shadow'];
    const direct = {};
    for (const sel of SELS) direct[sel] = await page.evaluate(inPage(unitInventoryInPage, { sel, n: 3 }));
    const presDefault = await page.evaluate(inPage(presenceInventoryInPage, { rootSel: null, variableSels: [] }));
    const presScoped = await page.evaluate(inPage(presenceInventoryInPage, { rootSel: '.cards', variableSels: ['.promo', 'header nav'] }));
    // the snapshot of the same load
    const snap = await captureSnapshot(page, { url, width: 1200, vh: 900, html: await resp.text(), status: resp.status(), tier: 'test', spec: specFor({ main: '#content' }), measureChrome: (p, regions) => measureChrome(p, regions, true), chromeProbe: PROBE_VERSION });
    const resolved = await resolveSelectors(browser, snap, [...SELS, ':not(', '.cards', '.promo', 'header nav']);
    await check('parity: unit-geometry — the snapshot\'s units equal unitInventoryInPage on the same load, for a class, a structural selector, a <div> a script put inside a <p>, a shadow host', () => {
      for (const sel of SELS) assert.deepEqual(unitSide(snap, sel, 3, resolved.get(sel)), direct[sel], sel);
      assert.ok(direct['p > div.inner-card'].units.length === 1 && direct['x-shadow'].units[0].elements.some((e) => e.text === 'shadow link'), 'the fixture exercises both');
      assert.equal(resolved.get(':not('), null, 'an invalid selector resolves to null (the probe\'s "bad selector")');
    });
    await check('parity: content-presence — the frozen inventory equals presenceInventoryInPage at the defaults, and re-scoped to --main .cards --variable .promo,header nav', () => {
      assert.deepEqual(stripN(presenceSide(snap, {}, resolved)).items, stripN(presDefault).items);
      const s = presenceSide(snap, { rootSel: '.cards', variableSels: ['.promo', 'header nav'] }, resolved);
      assert.deepEqual(stripN(s.items), stripN(presScoped.items)); assert.equal(s.root, presScoped.root);
      assert.ok(presScoped.items.some((i) => i.variable) && presScoped.items.some((i) => i.inRoot === false), 'the re-scope moves items');
    });
    await check('parity: content-diff, visual-diff and chrome-parity read back what their own functions measure on this page', async () => {
      const prof = resolveProfile('generic'); const roots = parseRoots('#content', null, prof);
      const again = await inventoryRoots(page, prof, roots);
      const cd = contentDiffSide(snap, { profile: 'generic', main: '#content', chrome: true });
      const items = (inv) => inv.items.map((i) => `${i.role}:${i.text}`);
      for (const r of roots) assert.deepEqual(items(cd[`${r.primary ? 'P' : 'R'}:${r.sel}`]), items(again[r.name]), r.name);
      assert.ok(cd['P:main'] && cd['P:body'], 'the primary root re-read at <main> and <body> for content-diff\'s alignment');
      assert.deepEqual(visualDiffSide(snap, { main: '#content' }), await page.evaluate(analyse, '#content'));
      const cp = chromeParitySide(snap, { regions: chromeRegionKeys([]), probe: PROBE_VERSION });
      assert.ok(cp.header && cp.header.found && cp.footer && cp.footer.found, 'header and footer resolved by landmark');
    });
    await check('the snapshot record: schema, stamps, hashes, the spec it covers, a DOM with every body element\'s row', () => {
      assert.deepEqual([snap.schema, snap.url, snap.width, snap.status, snap.compat], [1, url, 1200, 200, 'CSS1Compat']);
      assert.match(snap.contentHash, /^sha256:[0-9a-f]{64}$/); assert.equal(snap.sourceHash, sourceHashOf(FIXTURE));
      assert.deepEqual(specMissing(snap.spec, specFor({ main: '#content' })), []);
      assert.ok(snap.elements.rows.length > 30 && snap.landmarks.length === 2);
      assert.ok(snap.elements.rows.some((r) => r[2] >= 0), 'shadow-tree rows carry their host');
      assert.ok(!JSON.stringify(snap.dom).includes('data-sd-'), 'no instrument marks in the frozen DOM');
    });
    await ctx.close();
  } finally { await browser.close(); server.close(); }
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
