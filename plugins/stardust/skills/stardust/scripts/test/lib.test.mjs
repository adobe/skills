#!/usr/bin/env node
// skills/stardust/scripts/test/lib.test.mjs — the shared library's own contract (skills/stardust/scripts/lib/README.md):
// every file is pure ESM with a header that says what it owns; paths.mjs keeps the canonical rules and each named variant
// reproduces its consumer (values from the characterization table); names.mjs applies the widget contract (a stem only
// for /widgets/…, any extension case, .htm included; reserved stems; pageWidgets drops a page link; widgetLinks' three
// mount rules, origin filter and dedupe keys); kinds.mjs classifies documents and chrome; taxonomy.mjs labels every class;
// resolve.mjs names the copy that fixes a missing sibling; da-token.mjs picks one token source and names it in every error;
// contracts.mjs re-exports every lib export (no name lost to a clash).
// same-page.mjs folds what is the same page, and accepts a server-added query on a landing only.
// The cross-implementation pins live in contracts-characterize.test.mjs; the project-copy layout in layout.test.mjs. Run: node <this file>.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as paths from '../lib/paths.mjs';
import * as names from '../lib/names.mjs';
import * as kinds from '../lib/kinds.mjs';
import * as taxonomy from '../lib/taxonomy.mjs';
import * as resolve from '../lib/resolve.mjs';
import * as daToken from '../lib/da-token.mjs';
import * as publish from '../lib/publish.mjs';
import * as sizing from '../lib/sizing.mjs';
import * as tokens from '../lib/tokens.mjs';
import * as designFiles from '../lib/design-files.mjs';
import * as samePage from '../lib/same-page.mjs';
import * as edsFetch from '../lib/eds-fetch.mjs';
import * as contracts from '../contracts.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const LIB = join(HERE, '..', 'lib');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

check('every lib file opens with a header that names what it owns and has no Node I/O import besides resolve.mjs, da-token.mjs, sizing.mjs, tokens.mjs and design-files.mjs (read when called)', () => {
  const files = readdirSync(LIB).filter((f) => f.endsWith('.mjs')).sort();
  assert.deepEqual(files, ['blocks.mjs', 'da-token.mjs', 'design-files.mjs', 'eds-fetch.mjs', 'foundation.mjs', 'kinds.mjs', 'names.mjs', 'paths.mjs', 'publish.mjs', 'resolve.mjs', 'same-page.mjs', 'sizing.mjs', 'taxonomy.mjs', 'tokens.mjs']);
  for (const f of files) {
    const src = readFileSync(join(LIB, f), 'utf8');
    assert.ok(src.startsWith('/**\n * skills/stardust/scripts/lib/'), `${f}: header`);
    assert.match(src.slice(0, 2500), /\bOwns?\b|\bowns\b|one copy/, `${f}: says what it owns`);
    if (!['resolve.mjs', 'da-token.mjs', 'sizing.mjs', 'tokens.mjs', 'design-files.mjs'].includes(f)) assert.ok(!/from 'node:(fs|child_process)'/.test(src), `${f}: no I/O modules`);
  }
});

// ---- paths.mjs -----------------------------------------------------------------------------------------------------
check('paths: canonical rules unchanged from deploy eds-path.mjs', () => {
  assert.equal(paths.pathKey('/A/index.html?x#f'), '/a'); assert.equal(paths.pathKey('/a/b/'), '/a/b'); assert.equal(paths.pathKey('/widgets/search/site-search.htm'), '/widgets/search/site-search'); assert.equal(paths.pathKey(''), '/');
  assert.equal(paths.deliveredUrl('/a/index.html'), '/a/'); assert.equal(paths.deliveredUrl('/A B/c.html'), '/a-b/c'); assert.equal(paths.deliveredUrl('https://HOST.example/a/b.html?q'), '/https/host-example/a/b');
  assert.equal(paths.daPath('/a/'), '/a/index'); assert.equal(paths.daPath('/'), '/index'); assert.equal(paths.daPath('/a/b'), '/a/b');
});
check('paths: treePath / rosterPath / pathSlug / sidecarName reproduce rollout inventory (and migrate for loose sidecars)', () => {
  assert.equal(paths.treePath('index.html'), '/'); assert.equal(paths.treePath('a/index.html'), '/a'); assert.equal(paths.treePath('a/b.html'), '/a/b'); assert.equal(paths.treePath('A/B/index.html'), '/A/B');
  assert.equal(paths.treePath('a?x=1/index.html'), '/a?x=1', 'keeps query-like characters'); assert.equal(paths.treePath('widgets/search/site-search.htm'), '/widgets/search/site-search.htm', 'only .html is an extension');
  assert.equal(paths.rosterPath('https://h.example/a/b.html'), '/a/b'); assert.equal(paths.rosterPath('/a/'), '/a/'); assert.equal(paths.rosterPath('/a?x=1'), '/a?x=1'); assert.equal(paths.rosterPath('/index'), '/'); assert.equal(paths.rosterPath(''), '/');
  assert.equal(paths.pathSlug('/'), 'home'); assert.equal(paths.pathSlug('/de/x/y/'), 'de-x-y'); assert.equal(paths.pathSlug('/A/B'), 'A-B');
  assert.equal(paths.sidecarName('index.html'), '_meta.json'); assert.equal(paths.sidecarName('a/index.html'), 'a/_meta.json'); assert.equal(paths.sidecarName('a/b.html'), 'a/b._meta.json');
  assert.equal(paths.sidecarName('widgets/search/site-search.htm'), 'widgets/search/site-search.htm._meta.json', 'strict: rollout inventory');
  assert.equal(paths.sidecarName('widgets/search/site-search.htm', { loose: true }), 'widgets/search/site-search._meta.json', 'loose: migrate');
  assert.equal(paths.sidecarName('x.HTML', { loose: true }), 'x._meta.json');
});
check('paths: sitemapKey / servedPath / safePath / documentPath / listing / chromeHrefKey / redirectKey / urlForm reproduce their consumers', () => {
  assert.equal(paths.sitemapKey('/a/index.html'), '/a/index.html'); assert.equal(paths.sitemapKey('/a/b/'), '/a/b'); assert.equal(paths.sitemapKey('/index'), '/'); assert.equal(paths.sitemapKey('/a/index'), '/a'); assert.equal(paths.sitemapKey('/a?x=1'), '/a'); assert.equal(paths.sitemapKey('/A/B'), '/A/B');
  assert.equal(paths.servedPath('/a', { folderIndex: true }), '/a/'); assert.equal(paths.servedPath('/a', { folderIndex: false }), '/a'); assert.equal(paths.servedPath('/', { folderIndex: true }), '/'); assert.equal(paths.servedPath('/a/', { folderIndex: true }), '/a/');
  assert.equal(paths.isFolderIndexFile('a/index.html'), true); assert.equal(paths.isFolderIndexFile('a\\index.html'), true); assert.equal(paths.isFolderIndexFile('a/b.html'), false); assert.equal(paths.isFolderIndexFile(''), false);
  assert.equal(paths.safePath('/A/B'), '/a/b'); assert.equal(paths.safePath('/a/'), '/a'); assert.equal(paths.safePath('/About_Us//x--y-/'), '/about-us/x-y'); assert.equal(paths.safePath('/a/b'), '/a/b'); assert.equal(paths.safePath('https://HOST.example/a/b.html?q'), 'https:/host.example/a/b.html?q');
  assert.equal(paths.documentPath('a/index.html'), '/a/index'); assert.equal(paths.documentPath('a/b.html'), '/a/b'); assert.equal(paths.documentPath('A/B/index.html'), '/A/B/index');
  assert.equal(paths.listingKey('/a/'), '/a'); assert.equal(paths.listingKey('/'), '/'); assert.equal(paths.listingUrl('/a/'), '/a/'); assert.equal(paths.listingUrl('/a'), '/a'); assert.equal(paths.listingUrl('/a/index.html'), '/a/index.html');
  assert.equal(paths.chromeHrefKey('https://HOST.example/a/b.html?q'), '/a/b?q'); assert.equal(paths.chromeHrefKey('/a/index.html'), '/a'); assert.equal(paths.chromeHrefKey('/'), '/'); assert.equal(paths.chromeHrefKey('/A/B/'), '/a/b');
  assert.equal(paths.redirectKey('/a/index.html'), '/a'); assert.equal(paths.redirectKey('/'), ''); assert.equal(paths.redirectKey('/a?x=1'), '/a?x=1'); assert.equal(paths.redirectKey('/A/B'), '/A/B');
  assert.equal(paths.urlForm('index.html'), ''); assert.equal(paths.urlForm('a/index.html'), 'a/'); assert.equal(paths.urlForm('a/b.html'), 'a/b.html');
});

// ---- names.mjs -----------------------------------------------------------------------------------------------------
check('names: RESERVED, edsName, reservedStem as rollout had them', () => {
  assert.deepEqual([...names.RESERVED], ['section', 'block', 'wrap', 'button', 'widget']);
  assert.equal(names.edsName('Hero Banner'), 'hero-banner'); assert.equal(names.edsName('widget'), 'blk-widget'); assert.equal(names.edsName('results-wrapper'), 'results-wrapper-block'); assert.equal(names.edsName('--'), 'blk-block', 'an empty id falls to block, which is reserved');
  assert.equal(names.reservedStem('widget'), true); assert.equal(names.reservedStem('x-container'), true); assert.equal(names.reservedStem('site-search'), false);
});
check('names: widgetStem — only /widgets/<path>/<name>[.ext], extension case-insensitive, .htm included, any origin; else null', () => {
  assert.equal(names.widgetStem('/widgets/search/site-search.html?q=docs'), 'site-search');
  assert.equal(names.widgetStem('/widgets/search/site-search.htm'), 'site-search');
  assert.equal(names.widgetStem('/widgets/x.HTML'), 'x');
  assert.equal(names.widgetStem('/WIDGETS/a/b.html#f'), 'b');
  assert.equal(names.widgetStem('https://partner.example/widgets/map/finder.html'), 'finder');
  assert.equal(names.widgetStem('/widgets/a/results-wrapper.html'), 'results-wrapper');
  // block-roundtrip's rule, which every consumer now shares: no extension and any other extension give a stem too
  assert.equal(names.widgetStem('/widgets/search/site-search'), 'site-search');
  assert.equal(names.widgetStem('/widgets/x.js'), 'x');
  assert.equal(names.widgetStem('/widgets/img/logo.png'), 'logo');
  for (const notWidget of ['/a/b.html', '/nav', '/widgets/', '/x/widgets/a.html', 'widgets/a.html', '', null, undefined, 42]) assert.equal(names.widgetStem(notWidget), null, `${notWidget}`);
});
check('names: widgetHref (migrate) and widgetCodePath (rollout) unchanged', () => {
  assert.equal(names.widgetHref('search/site-search'), '/widgets/search/site-search.html'); assert.equal(names.widgetHref('/widgets/search/site-search.html'), '/widgets/search/site-search.html');
  assert.equal(names.widgetHref(' map/finder.htm '), '/widgets/map/finder.html'); assert.equal(names.widgetHref('x.HTML'), '/widgets/x.html');
  assert.equal(names.widgetCodePath('/widgets/search/site-search.html?q=docs'), 'widgets/search/site-search.html'); assert.equal(names.widgetCodePath('https://partner.example/widgets/map/finder.html'), 'widgets/map/finder.html'); assert.equal(names.widgetCodePath('/a/b.html'), 'a/b.html');
});
check('names: pageWidgets — stem id, explicit id wins, no href or a page-link href drops the row', () => {
  assert.deepEqual(names.pageWidgets({ widgets: [{ href: '/widgets/search/site-search.html?q=docs' }, { href: '/widgets/x.HTML' }, { href: '/widgets/s/x.htm' }] }).map((w) => w.id), ['site-search', 'x', 'x']);
  assert.deepEqual(names.pageWidgets({ widgets: [{ id: 'given', href: '/widgets/a/b.html' }, { id: 'site-search' }, { href: '/a/b.html' }, { href: '/nav' }, null, 'x'] }), [{ id: 'given', href: '/widgets/a/b.html' }]);
  assert.deepEqual(names.pageWidgets({}), []); assert.deepEqual(names.pageWidgets(null), []);
});
check('names: widgetLinks — lone-paragraph (deploy), any (qa, with origin filter and path dedupe), data-widget (migrate)', () => {
  const p = (h) => `<p><a href="${h}">x</a></p>`;
  assert.deepEqual(names.widgetLinks(p('/widgets/search/site-search.html?q=docs')), [{ name: 'site-search', href: '/widgets/search/site-search.html?q=docs', path: '/widgets/search/site-search.html' }]);
  assert.deepEqual(names.widgetLinks(p('/a/b.html')), []); assert.deepEqual(names.widgetLinks(p('/nav')), []);
  assert.deepEqual(names.widgetLinks('<main><p><a href="/widgets/search/site-search.html">a</a> <a href="/about">b</a></p></main>'), [], 'two links in the paragraph: not a mount');
  assert.deepEqual(names.widgetLinks('<main><p><a data-widget="search/site-search">x</a></p></main>'), [{ name: 'site-search', href: '', path: '' }], 'a data-widget mount without href keeps its name');
  const twoLinks = '<main><p><a href="/widgets/search/site-search.html">a</a> <a href="/about">b</a></p></main>';
  assert.deepEqual(names.widgetLinks(twoLinks, { mount: 'any', dedupeBy: 'path' }), [{ name: 'site-search', href: '/widgets/search/site-search.html', path: '/widgets/search/site-search.html' }], 'served HTML: any anchor');
  const partner = '<a href="https://partner.example/widgets/map/finder.html">x</a>';
  assert.equal(names.widgetLinks(partner, { mount: 'any' })[0].name, 'finder'); assert.deepEqual(names.widgetLinks(partner, { mount: 'any', base: 'https://site.example' }), [], 'another origin is not this site\'s widget');
  assert.equal(names.widgetLinks('<a href="https://site.example/widgets/map/finder.html?a=1&amp;b=2">x</a>', { mount: 'any', base: 'https://site.example/' })[0].href, 'https://site.example/widgets/map/finder.html?a=1&b=2', 'same origin kept, &amp; decoded');
  const twice = '<a href="/widgets/s/x.html?a">1</a><a href="/widgets/s/x.html?b">2</a>';
  assert.equal(names.widgetLinks(twice, { mount: 'any', dedupeBy: 'path' }).length, 1); assert.equal(names.widgetLinks(twice, { mount: 'any', dedupeBy: 'href' }).length, 2);
  assert.deepEqual(names.widgetLinks('<main><p><a data-widget="search/site-search">x</a></p></main>', { mount: 'data-widget' }), [{ name: 'site-search', href: '/widgets/search/site-search.html', path: '/widgets/search/site-search.html' }], 'migrate: the href a data-widget implies');
  assert.deepEqual(names.widgetLinks(twoLinks, { mount: 'data-widget' }), [], 'migrate: only data-widget mounts');
  assert.equal(names.widgetLinks('<a data-widget="w" href="/widgets/x.HTML">x</a>', { mount: 'data-widget' })[0].name, 'x');
});

// ---- kinds.mjs -----------------------------------------------------------------------------------------------------
check('kinds: chrome ids, documentKind, meta blocks, enums, defaults', () => {
  assert.deepEqual([...kinds.CHROME_IDS], ['header', 'nav', 'footer']); assert.equal(kinds.kindOf('Header'), 'chrome'); assert.equal(kinds.kindOf('hero'), 'module');
  assert.equal(kinds.isChromeName('Header'), true); assert.equal(kinds.isChromeName('menu'), false); assert.equal(kinds.isChromeName('/menu'), false);
  assert.equal(kinds.isChromeName('/menu', { menu: true }), true); assert.equal(kinds.isChromeName('/de/nav-de/', { menu: true }), true); assert.equal(kinds.isChromeName('/fragments/x', { menu: true }), false); assert.equal(kinds.isChromeName('/mega-menu', { menu: true }), false);
  assert.deepEqual(kinds.QA_CHROME_PATHS, ['/nav', '/footer']);
  assert.equal(kinds.documentKind('/nav'), 'fragment'); assert.equal(kinds.documentKind('/Footer'), 'fragment'); assert.equal(kinds.documentKind('/header'), 'page', 'delivery-lint: header is not a fragment path');
  assert.equal(kinds.documentKind('/fragments/x'), 'fragment'); assert.equal(kinds.documentKind('/about/nav'), 'page'); assert.equal(kinds.documentKind('/query-index.json'), 'index'); assert.equal(kinds.documentKind('/x.json'), 'index'); assert.equal(kinds.documentKind(''), 'page'); assert.equal(kinds.documentKind(null), 'page');
  assert.deepEqual([...kinds.META_BLOCKS], ['metadata', 'section-metadata']); assert.deepEqual([...kinds.KEY_VALUE_BLOCKS], ['metadata', 'section-metadata', 'library-metadata']); assert.equal(kinds.isMetaBlock('section-metadata'), true); assert.equal(kinds.isMetaBlock('hero'), false);
  assert.equal(kinds.DEFAULT_CONTENT, 'default-content'); assert.deepEqual([...kinds.CODED], ['block', 'dynamic', 'widget']);
  assert.deepEqual(kinds.SPEC_MAP_KINDS, ['block', 'dynamic', 'widget', 'default', 'metadata', 'drop']); assert.deepEqual(kinds.SPEC_CATALOG_KINDS, ['block', 'dynamic', 'global', 'widget']);
  assert.deepEqual(kinds.ROLLOUT_KINDS, ['chrome', 'module', 'section', 'widget']); assert.deepEqual(kinds.DYNAMICS_TARGETS, ['block', 'widget', 'runtime', 'content', 'embed']); assert.deepEqual(kinds.AI_EXCLUDE_DEFAULT, ['client-app', 'widget']);
  assert.deepEqual(JSON.parse(readFileSync(join(HERE, '..', '..', '..', 'rollout', 'schemas', 'rollout-blocks.schema.json'), 'utf8')).$defs.block.properties.kind.enum, kinds.ROLLOUT_KINDS, 'the rollout schema enum is the exported one');
});

// ---- taxonomy.mjs ---------------------------------------------------------------------------------------------------
check('taxonomy: every class has a label and every label a class; dynamics labels are the reference', () => {
  assert.deepEqual(Object.keys(taxonomy.CLASS_NAMES), taxonomy.TAXONOMY.class);
  assert.equal(taxonomy.CLASS_NAMES.A, 'API / personalisation / settings'); assert.equal(taxonomy.CLASS_NAMES.D, 'sheet / data file');
  assert.deepEqual(Object.keys(taxonomy.TAXONOMY), ['class', 'disposition', 'reproducibility', 'status']);
});

// ---- resolve.mjs ----------------------------------------------------------------------------------------------------
check('resolve: plugin layout here; siblings found; a missing one names the copy that fixes it', () => {
  assert.equal(resolve.layout(), 'plugin');
  assert.equal(resolve.siblingPath('deploy', 'eds-path.mjs'), join(HERE, '..', '..', '..', 'deploy', 'scripts', 'eds-path.mjs'));
  assert.equal(resolve.siblingPath('deploy', 'nope.mjs'), null);
  assert.throws(() => resolve.sibling('deploy', 'nope.mjs'), /deploy\/nope\.mjs not found \(looked in .* and .*\): copy the deploy skill's scripts dir to stardust\/scripts\/deploy\//);
  assert.ok(resolve.sibling('deploy', 'eds-path.mjs').startsWith('file://'));
});

// ---- da-token.mjs ----------------------------------------------------------------------------------------------------
check('da-token: --token-file, --token-env, DA_TOKEN, then ADOBE_IMS_TOKEN_FILE; an explicit --token-env never falls back', () => {
  const ims = { ADOBE_IMS_TOKEN_FILE: '/run/ims' };
  assert.deepEqual(daToken.daTokenSource({ tokenFile: '/t' }, ims), { tokenFile: '/t', via: '--token-file' });
  assert.deepEqual(daToken.daTokenSource({ tokenEnv: 'X' }, ims), { tokenEnv: 'X', via: 'X' });
  assert.deepEqual(daToken.daTokenSource({}, { ...ims, DA_TOKEN: 't' }), { tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' });
  assert.deepEqual(daToken.daTokenSource({}, ims), { tokenFile: '/run/ims', via: 'ADOBE_IMS_TOKEN_FILE' });
  assert.deepEqual(daToken.daTokenSource({}, {}), { tokenEnv: 'DA_TOKEN', via: 'DA_TOKEN' });
  assert.throws(() => daToken.daTokenSource({ tokenEnv: 'X', tokenFile: '/t' }, {}), /at most one of --token-env \/ --token-file/);
});
check('da-token: readDaToken trims, returns "" for an unset variable, and names the source (never --token-file for ADOBE_IMS_TOKEN_FILE) in a read error', () => {
  assert.equal(daToken.readDaToken({ tokenEnv: 'X' }, { X: ' tok\n' }), 'tok');
  assert.equal(daToken.readDaToken({ tokenEnv: 'X' }, {}), '');
  assert.throws(() => daToken.readDaToken({ tokenFile: '/nonexistent/ims', via: 'ADOBE_IMS_TOKEN_FILE' }, {}), /^Error: cannot read ADOBE_IMS_TOKEN_FILE \/nonexistent\/ims: /);
  assert.throws(() => daToken.readDaToken({ tokenFile: '/nonexistent/t', via: '--token-file' }, {}), /^Error: cannot read --token-file \/nonexistent\/t: /);
});
check('da-token: jwtExpiry reads a numeric exp claim and nothing else', () => {
  const jwt = (claims) => `h.${Buffer.from(JSON.stringify(claims)).toString('base64url')}.s`;
  assert.equal(daToken.jwtExpiry(jwt({ exp: 1700000000 })), 1700000000);
  assert.equal(daToken.jwtExpiry(jwt({ exp: 'soon' })), null); assert.equal(daToken.jwtExpiry('opaque'), null); assert.equal(daToken.jwtExpiry(undefined), null);
});

// ---- publish.mjs -----------------------------------------------------------------------------------------------------
check('publish: under flow reskin a page publishes only when its own sibling gate is gated and its type\'s archetype is gated', () => {
  const { reskinPublishable: ok } = publish;
  const state = { flow: 'reskin', pages: [{ slug: 'arch', type: 't' }, { slug: 'sib', type: 't' }, { slug: 'solo' }] };
  const L = (sib, arch = 'gated', archMigrated = 'gated') => ({ handoff: { t: { archetype: 'arch' } },
    pages: { arch: { status: arch, migratedStatus: archMigrated }, sib: sib ? { migratedStatus: sib } : {}, solo: { migratedStatus: 'gated' } } });
  assert.equal(ok(L('gated'), state, 'sib').ok, true);
  assert.equal(ok(L('gated'), state, 'arch').ok, true, 'the archetype is its own type\'s archetype');
  assert.equal(ok(L('gated'), state, 'solo').ok, true, 'an untyped page answers to its own gate only');
  for (const [sib, re] of [['failing', /failing/], ['held', /held/], [null, /no sibling gate/]]) {
    const r = ok(L(sib), state, 'sib'); assert.equal(r.ok, false, String(sib)); assert.match(r.reason, re);
  }
  const a = ok(L('gated', 'failing'), state, 'sib'); assert.equal(a.ok, false); assert.match(a.reason, /archetype arch.*failing/);
  assert.equal(ok(L('gated', 'gated', 'failing'), state, 'arch').ok, false, 'the archetype\'s own migrated output is gated too');
  assert.match(ok({ pages: { sib: { migratedStatus: 'gated' } } }, state, 'sib').reason, /no archetype for type t/);
  assert.equal(ok(null, state, 'sib').ok, false, 'no ledger under reskin fails closed');
  assert.equal(ok(L('failing'), { ...state, flow: 'replica' }, 'sib').ok, true, 'other flows: not this rule');
  assert.equal(ok(L('failing'), state, 'nav').ok, true, 'not a state page (chrome, a --new row): not this rule');
});

check('publish: Figma archetypes require matching local and preview evidence with no skipped checks or unserved fonts', () => {
  const { reskinPublishable: ok } = publish;
  const state = { flow: 'reskin', designSource: { url: 'figma:redacted' }, pages: [{ slug: 'arch', type: 't' }, { slug: 'sib', type: 't' }] };
  const figma = { regime: 'local', figmaVersion: 'pinned', coverageExcused: 0, join: 'PASS', geometry: 'PASS 2/2', ramp: 'PASS 12/12' };
  const deployed = { regime: 'preview', content: 'PASS', tokens: 'PASS', sanity: { verdict: 'PASS' }, parity: 'PASS', inherited: 'PASS (n/a: no contract)', figma: { ...figma, regime: 'preview' } };
  const l = { pages: { arch: { status: 'gated', gates: { figma, deployed } }, sib: { migratedStatus: 'gated', migratedPreview: { verdict: 'PASS', codeStamp: 'c1' } } }, handoff: { t: { archetype: 'arch' } } };
  assert.equal(ok(l, state, 'sib').ok, true);
  for (const [patch, why] of [[{ coverageExcused: 1 }, /coverage excused 1/], [{ coverageExcused: undefined }, /coverage excused unknown/], [{ geometry: 'NOT CHECKED 0/0' }, /geometry NOT CHECKED 0\/0/], [{ ramp: 'PASS 8/8 (4 unserved)' }, /ramp PASS 8\/8 \(4 unserved\)/], [{ join: 'ERROR (exit 3)' }, /join ERROR/], [{ figmaVersion: 'stale' }, /another design version/]]) {
    l.pages.arch.gates.deployed = { ...deployed, figma: { ...deployed.figma, ...patch } };
    const r = ok(l, state, 'sib');
    assert.equal(r.ok, false, JSON.stringify(patch));
    assert.match(r.reason, why, JSON.stringify(patch));
  }
  l.pages.arch.gates.deployed = { ...deployed, parity: 'FAIL 1/3' };
  assert.match(ok(l, state, 'sib').reason, /\(parity not PASS\)$/);
  l.pages.arch.gates.deployed = deployed;
  l.pages.arch.gates.figma = { ...figma, ramp: 'NOT CHECKED 0/0' };
  assert.match(ok(l, state, 'sib').reason, /local Figma evidence \(ramp NOT CHECKED 0\/0\)$/);
  l.pages.arch.gates.figma = figma;
  delete l.pages.arch.gates.deployed;
  assert.match(ok(l, state, 'sib').reason, /preview evidence .*\(no preview run\)$/);
});

check('publish: under Figma an untyped page answers to its own gate and its own preview evidence, no archetype', () => {
  const { reskinPublishable: ok } = publish;
  const state = { flow: 'reskin', designSource: { url: 'figma:redacted' }, pages: [{ slug: 'solo' }] };
  const l = { pages: { solo: { migratedStatus: 'gated', migratedPreview: { verdict: 'PASS', codeStamp: 'c1' } } }, handoff: {} };
  assert.equal(ok(l, state, 'solo', { codeStamp: 'c1' }).ok, true);
  assert.doesNotMatch(ok({ pages: { solo: { migratedStatus: 'gated' } } }, state, 'solo', { codeStamp: 'c1' }).reason, /type undefined/);
  assert.match(ok({ pages: { solo: { migratedStatus: 'gated' } } }, state, 'solo', { codeStamp: 'c1' }).reason, /no preview evidence of its own/);
  assert.equal(ok({ pages: { solo: { migratedStatus: 'gated' } } }, state, 'solo', { codeStamp: 'c1', previewPending: true }).ok, true);
  assert.match(ok({ pages: { solo: { migratedStatus: 'gated', migratedPreview: { verdict: 'PASS', codeStamp: 'c0' } } } }, state, 'solo', { codeStamp: 'c1' }).reason, /predates the current EDS code/);
  assert.equal(ok({ pages: { solo: { migratedStatus: 'failing' } } }, state, 'solo', { previewPending: true }).ok, false, 'its own gate still decides');
});

check('publish: under Figma a page also needs its own preview sanity PASS for the current code; previewPending skips only that', () => {
  const { reskinPublishable: ok } = publish;
  const state = { flow: 'reskin', designSource: { url: 'figma:redacted' }, pages: [{ slug: 'arch', type: 't' }, { slug: 'sib', type: 't' }] };
  const figma = { regime: 'local', figmaVersion: 'pinned', coverageExcused: 0, join: 'PASS', geometry: 'PASS 2/2', ramp: 'PASS 12/12' };
  const deployed = { regime: 'preview', codeStamp: 'c1', content: 'PASS', tokens: 'PASS', sanity: 'PASS', parity: 'PASS', inherited: 'PASS', figma: { ...figma, regime: 'preview' } };
  const l = { pages: { arch: { status: 'gated', gates: { figma, deployed } }, sib: { migratedStatus: 'gated' } }, handoff: { t: { archetype: 'arch' } } };
  assert.match(ok(l, state, 'sib', { codeStamp: 'c1' }).reason, /no preview evidence of its own/);
  assert.equal(ok(l, state, 'sib', { codeStamp: 'c1', previewPending: true }).ok, true);
  l.pages.sib.migratedPreview = { verdict: 'FAIL', codeStamp: 'c1' };
  assert.match(ok(l, state, 'sib', { codeStamp: 'c1' }).reason, /own preview sanity FAIL/);
  l.pages.sib.migratedPreview = { verdict: 'PASS', codeStamp: 'c0' };
  assert.match(ok(l, state, 'sib', { codeStamp: 'c1' }).reason, /predates the current EDS code/);
  l.pages.sib.migratedPreview.codeStamp = 'c1';
  assert.equal(ok(l, state, 'sib', { codeStamp: 'c1' }).ok, true);
  l.pages.sib.migratedStatus = 'failing';
  assert.equal(ok(l, state, 'sib', { codeStamp: 'c1', previewPending: true }).ok, false, 'previewPending never skips the local gate');
});

// ---- sizing.mjs ------------------------------------------------------------------------------------------------------
check('sizing: readSizing parses the model, a missing file / bad JSON / missing needed key is a SizingError naming the capture', () => {
  const dir = mkdtempSync(join(tmpdir(), 'sizing-'));
  const f = join(dir, 'sizing.json');
  assert.throws(() => sizing.readSizing(f), (e) => e instanceof sizing.SizingError && /no sizing model at .*--write-sizing --sizing /.test(e.message));
  assert.match(sizing.sizingFix(), /--write-sizing first \(it writes stardust\/replica\/sizing\.json\)$/);
  writeFileSync(f, '{bad'); assert.throws(() => sizing.readSizing(f), /not valid JSON/);
  writeFileSync(f, '[]'); assert.throws(() => sizing.readSizing(f), /not a JSON object/);
  writeFileSync(f, JSON.stringify({ target: [600, 900] }));
  assert.throws(() => sizing.readSizing(f), /has no probeWidth/);
  assert.deepEqual(sizing.readSizing(f, { need: [] }).target, [600, 900]);
  writeFileSync(f, JSON.stringify({ probeWidth: 2560 }));
  assert.throws(() => sizing.readSizing(f, { need: ['probeWidth', 'containerMaxWidth'] }), /has no containerMaxWidth/);
  writeFileSync(f, JSON.stringify({ probeWidth: 3000, containerMaxWidth: '1600px' }));
  const r = sizing.readSizing(f);
  assert.equal(r.probeWidth, 3000); assert.equal(r.containerMaxWidth, 1600); assert.equal(r.target, null);
  writeFileSync(f, JSON.stringify({ probeWidth: 2560, containerMaxWidth: null }));
  assert.equal(sizing.readSizing(f, { need: ['probeWidth', 'containerMaxWidth'] }).containerMaxWidth, null);
  rmSync(dir, { recursive: true, force: true });
});
check('sizing: mergeSizing replaces the measured keys, keeps target and unknown keys, writes a fresh object when there is no file', () => {
  const agg = { containerMaxWidth: '1600px', probeWidth: 2560, shellMaxWidth: 1920, caps: [{ kind: 'content', px: 1600, via: 'max-width', selector: 'main', pages: 2, extra: 1 }], modules: [], register: [] };
  const out = JSON.parse(sizing.mergeSizing(JSON.stringify({ target: [600], probeWidth: 1, note: 'x' }), agg, { writtenBy: 't' }));
  assert.deepEqual(out.target, [600]); assert.equal(out.note, 'x'); assert.equal(out.probeWidth, 2560); assert.equal(out.shellMaxWidth, '1920px');
  assert.deepEqual(out.caps, [{ kind: 'content', px: 1600, via: 'max-width', selector: 'main', pages: 2 }]);
  assert.deepEqual(out.capRegister, []); assert.deepEqual(out.capProvenance, { writtenBy: 't' });
  assert.deepEqual(Object.keys(JSON.parse(sizing.mergeSizing(null, { ...agg, shellMaxWidth: null }, {}))), sizing.SIZING_MODEL_KEYS);
  // An array (impeccable's breakpoints form) is never merged into: the model would be lost on stringify.
  assert.throws(() => sizing.mergeSizing('[]', agg, {}), /not a JSON object/);
});

// ---- same-page.mjs ---------------------------------------------------------------------------------------------------
check('same-page: www, scheme, host case, trailing slash, fragment, query order and tracking parameters are the same page', () => {
  const base = 'https://example.com/a/b?x=1&y=2';
  for (const u of ['http://www.example.com/a/b/?y=2&x=1', 'https://WWW.Example.COM/a/b?x=1&y=2#top', 'https://example.com/a/b?utm_source=n&x=1&gclid=g&y=2&fbclid=f']) {
    assert.deepEqual(samePage.renderingChanges(base, u), [], u);
    assert.equal(samePage.landedOn(base, u), true, u);
  }
  assert.equal(samePage.urlParts('ftp://example.com/'), null); assert.equal(samePage.urlParts('not a url'), null);
});
check('same-page: another path, host or query value is another page; an added query is one only outside a landing', () => {
  const base = 'https://example.com/old-about';
  assert.deepEqual(samePage.renderingChanges(base, 'https://example.com/about'), ['path /about instead of /old-about']);
  assert.deepEqual(samePage.renderingChanges(base, 'https://other.example/old-about'), ['host other.example instead of example.com']);
  assert.deepEqual(samePage.renderingChanges(base, `${base}?lang=en`), ['query lang=en added']);
  assert.equal(samePage.landedOn(base, `${base}?lang=en`), true, 'a query the server added on the same host and path');
  assert.equal(samePage.landedOn(base, 'https://example.com/about?lang=en'), false);
  assert.equal(samePage.landedOn(base, 'https://example.com/login?next=/old-about'), false);
  assert.equal(samePage.landedOn(`${base}?lang=de`, `${base}?lang=en`), false, 'a changed value is not an added query');
  assert.equal(samePage.landedOn(`${base}?lang=de`, base), false, 'a removed query is not the page');
  assert.equal(samePage.landedOn(base, 'mailto:x@example.com'), false);
});
check('same-page: sitePage keeps an absolute URL of the origin whose path is not a URL; pathIsUrl reads the decoded path (#969)', () => {
  const o = 'https://example.com';
  for (const u of ['https://example.com/a/b:c', 'https://example.com/news/what-doesn%E2%80%99t', 'https://example.com/news:x', 'https://example.com/bad%E0%A4%A']) assert.equal(samePage.sitePage(u, o).url, u, u);
  assert.equal(samePage.sitePage('https://example.com/https%3A//example.com/x', o).reason, 'its path is a URL');
  assert.equal(samePage.sitePage('https://example.com/http://other.example/', `${o}/`).reason, 'its path is a URL');
  assert.equal(samePage.sitePage('/about', o).reason, 'not an absolute URL');
  assert.equal(samePage.sitePage('https://example.com:bad/x', o).reason, 'unparsable');
  assert.equal(samePage.sitePage('https://example.com.other.example/z', o).reason, 'another origin');
  assert.equal(samePage.sitePage('HTTPS://Example.COM/About', o).url, 'https://example.com/About', 'host case is no other origin');
  assert.equal(samePage.pathIsUrl('https://example.com/mailto:x@example.com'), false);
  assert.equal(samePage.pathIsUrl('not a url'), false);
});

// ---- contracts.mjs ---------------------------------------------------------------------------------------------------
check('contracts.mjs re-exports every export of every lib file, the same binding (an `export *` name clash would drop one silently)', () => {
  const all = [paths, names, kinds, taxonomy, resolve, daToken, publish, sizing, tokens, designFiles, samePage, edsFetch].flatMap((m) => Object.keys(m));
  assert.equal(new Set(all).size, all.length, 'two lib files export the same name');
  assert.deepEqual(Object.keys(contracts).sort(), [...all].sort());
  for (const m of [paths, names, kinds, taxonomy, resolve, daToken, publish, sizing, tokens, designFiles, samePage, edsFetch]) for (const k of Object.keys(m)) assert.equal(contracts[k], m[k], k);
});

console.log(`\n${failed ? `${failed} check(s) failed` : 'all checks passed'}`);
process.exit(failed ? 1 : 0);
