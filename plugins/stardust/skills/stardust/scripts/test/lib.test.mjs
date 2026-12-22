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
import {
  existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as paths from '../lib/paths.mjs';
import * as names from '../lib/names.mjs';
import * as kinds from '../lib/kinds.mjs';
import * as gates from '../lib/gates.mjs';
import * as taxonomy from '../lib/taxonomy.mjs';
import * as resolve from '../lib/resolve.mjs';
import * as daToken from '../lib/da-token.mjs';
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
  assert.deepEqual(files, [
    'blocks.mjs', 'da-token.mjs', 'design-files.mjs', 'eds-fetch.mjs', 'foundation.mjs', 'gates.mjs',
    'kinds.mjs', 'names.mjs', 'paths.mjs', 'resolve.mjs', 'same-page.mjs',
    'sizing.mjs', 'taxonomy.mjs', 'tokens.mjs',
  ]);
  for (const f of files) {
    const src = readFileSync(join(LIB, f), 'utf8');
    assert.ok(src.startsWith('/**\n * skills/stardust/scripts/lib/'), `${f}: header`);
    assert.match(src.slice(0, 2500), /\bOwns?\b|\bowns\b|one copy/, `${f}: says what it owns`);
    if (!['resolve.mjs', 'da-token.mjs', 'sizing.mjs', 'tokens.mjs', 'design-files.mjs'].includes(f)) assert.ok(!/from 'node:(fs|child_process)'/.test(src), `${f}: no I/O modules`);
  }
});

// ---- paths.mjs -----------------------------------------------------------------------------------------------------
check('content filenames use the original spelling only for the same coverage path', () => {
  const source = 'stardust/migrated/News/Story.html';
  const files = ['news/story.html', 'news/story/index.html'];
  assert.deepEqual(paths.contentCandidates('/news/story', source), [
    ...files, 'News/Story.html', 'News/Story/index.html',
  ]);
  assert.deepEqual(paths.contentCandidates('/news/story/', 'migrated/Other/Story.html'), files);
  assert.deepEqual(paths.contentCandidates('/news/story', 'dynamics:Story'), files);
  assert.deepEqual(paths.contentCandidates('/', source), ['index.html']);
});
check('findFile takes a case-insensitive match only when it is the only one', () => {
  const root = mkdtempSync(join(tmpdir(), 'find-file-'));
  const put = (file) => {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), file);
  };
  const find = (path) => resolve.findFile(root, paths.contentCandidates(path));
  const read = (path) => readFileSync(join(root, find(path)), 'utf8');
  try {
    put('News/Story.html');
    put('Team/index.html');
    mkdirSync(join(root, 'Empty.html'));
    assert.equal(read('/news/story'), 'News/Story.html');
    assert.equal(read('/team'), 'Team/index.html');
    assert.equal(find('/empty'), null);
    assert.equal(find('/missing/page'), null);
    put('Team.html');
    assert.equal(read('/team'), 'Team.html');
    if (existsSync(join(root, 'TEAM.html'))) return; // this disk ignores case
    put('TEAM.html');
    assert.equal(find('/team'), null);
    put('team/index.html');
    assert.equal(read('/team'), 'team/index.html');
  } finally { rmSync(root, { recursive: true, force: true }); }
});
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
check('link blocks: use the runtime loader and only standalone media links', () => {
  const movie = '<p><a href="https://youtu.be/clip">Clip</a></p>';
  const doc = movie + '<p><a href="/widgets/books/find.html?q=fiction">Search</a></p>';
  const known = new Set(['video', 'widget']);
  assert.deepEqual(names.linkedBlocks(doc, (name) => known.has(name)), ['video', 'widget']);
  assert.deepEqual(names.linkedBlocks('<p>See <a href="/movie.mp4">more</a></p>', () => true), []);
  assert.deepEqual(names.linkedBlocks('<p><a href="/fragments/help">Help</a></p>', () => true),
    ['fragment']);
});

check('names: keep valid CSS paths on retries until a new capture replaces them', () => {
  const path = '/blocks/banner/banner.css';
  const paths = [path, '../wrong.css', null, [path], '/widgets/tools/form.css'];
  assert.deepEqual(names.observedCss({ cssPaths: paths }), [path, '/widgets/tools/form.css']);
  assert.deepEqual(names.observedCss({ css: { [path]: null } }), [path]);
  assert.deepEqual(names.observedCss({ css: {}, cssPaths: paths }), []);
  assert.deepEqual(names.observedCss({ cssPaths: path }), []);
  assert.deepEqual(names.observedCss(null), []);
});

check('names: recognize project stylesheet paths, never arbitrary files', () => {
  for (const path of ['/blocks/news/news.css', '/widgets/tools/calc.css']) {
    assert.equal(names.isProjectCss(path), true, path);
  }
  for (const path of ['/blocks/../x.css', '/widgets/%2E%2E/x.css', '/styles/styles.css',
    'https://elsewhere.example/blocks/news/news.css', '/blocks/news/news.js']) {
    assert.equal(names.isProjectCss(path), false, path);
  }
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

check('gate proof applies to preview and live, not custom hosts or a hostname suffix', () => {
  const pass = { pass: true, pct: 0 };
  const required = (edsOrigin) => gates.needsGateProof({ ...pass, edsOrigin });
  for (const tld of ['aem.live', 'aem.page', 'hlx.live', 'hlx.page']) {
    assert.equal(required('https://main--site--org.' + tld), true);
  }
  for (const url of [null, 'https://site.aem.live.example', 'https://web.example']) {
    assert.equal(required(url), false);
  }
});

check('gates: hold initial published errors until the same host and width finish', () => {
  const live = 'https://main--site--org.aem.live';
  for (const row of [{ pct: 1, probeErrors: ['clip'] }, { pct: null, error: 'missing capture' }]) {
    const targets = new Map();
    const record = (width, edsOrigin, at, data) => {
      gates.recordGate(targets, width, { at, row: { ...data, edsOrigin } });
      return gates.gateHolds(targets);
    };
    const pass = { pass: true, pct: 0 };
    const first = record(360, live, 2, row);
    assert.ok(first.stale);
    assert.equal(first.failure, undefined);
    assert.ok(record(360, live, 1, pass).stale);
    assert.ok(record(360, live.replace('.live', '.page'), 3, pass).stale);
    assert.ok(record(1440, live, 4, pass).stale);
    assert.equal(record(360, live, 5, pass).stale, undefined);
  }
});

check('gates: another table with the same capture cannot clear a stale result', () => {
  const targets = new Map();
  const row = { pass: true, pct: 1, measurementId: 'one', edsOrigin: 'https://example.test' };
  contracts.recordGate(targets, 360, { row, at: 1 });
  contracts.recordGate(targets, 360, { row: { ...row, staleEds: true, pct: null }, at: 2 });
  contracts.recordGate(targets, 360, { row, at: 3 });
  assert.ok(contracts.gateHolds(targets).stale);
  const retry = { staleEds: true, edsOrigin: row.edsOrigin, error: 'offline retry' };
  contracts.recordGate(targets, 360, { row: retry, at: 4 });
  contracts.recordGate(targets, 360, { row, at: 5 });
  assert.equal(contracts.gateHolds(targets).stale?.row.error, 'offline retry');
  contracts.recordGate(targets, 360, { row: { ...row, measurementId: 'two' }, at: 6 });
  assert.equal(contracts.gateHolds(targets).stale, undefined);
});

check('gates: an offline hold rejects the last pass even without proof on the error row', () => {
  const targets = new Map();
  const edsOrigin = 'https://main--site--org.aem.live';
  const row = { pass: true, pct: 2, measurementId: 'old', edsOrigin };
  const retry = { pct: null, staleEds: true, edsOrigin };
  contracts.recordGate(targets, 360, { row, at: 1 });
  contracts.recordGate(targets, 360, { row: retry, at: 2 });
  contracts.recordGate(targets, 360, { row, at: 3 });
  assert.ok(contracts.gateHolds(targets).stale);
  contracts.recordGate(targets, 360, { row: { ...row, measurementId: 'new' }, at: 4 });
  assert.equal(contracts.gateHolds(targets).stale, undefined);
});

check('gates: a partial failure is decisive but a probe timeout alone is not', () => {
  const targets = new Map();
  const record = (at, row) => {
    contracts.recordGate(targets, 360, { at, row });
    return contracts.gateHolds(targets).failure?.row;
  };
  const error = { pass: false, pct: null, failing: ['capture', 'probe'], probeErrors: ['clip'] };
  assert.equal(record(1, error), undefined);
  assert.equal(record(2, { ...error, pct: 1 }), undefined);
  const failure = { ...error, failing: ['capture', 'content', 'probe'] };
  assert.deepEqual(record(3, failure), failure);
  assert.deepEqual(record(4, { pct: null, passWithOverride: true }), failure);
  assert.deepEqual(record(5, error), failure);
  assert.equal(record(6, { pct: 1, pass: true }), undefined);
  for (const key of ['contentPass', 'clipPass', 'unitPass']) {
    const row = { pass: false, pct: null, [key]: false };
    assert.deepEqual(record(7, row), row);
  }
});

check('gates: only a newer verdict from the same host and width can clear a hold', () => {
  const targets = new Map();
  const record = (width, edsOrigin, at, row) => {
    const hit = { at, row: { edsOrigin, ...row } };
    contracts.recordGate(targets, width, hit);
    const { stale, failure } = contracts.gateHolds(targets);
    return (stale || failure)?.row;
  };
  const fail = { pass: false, pct: 15 };
  const pass = { pass: true, pct: 1 };
  const live = 'https://main--site--org.aem.live';
  const preview = live.replace('.live', '.page');
  assert.equal(record(360, live, 2, fail).pct, 15);
  assert.equal(record(360, live, 1, pass).pct, 15);
  assert.equal(record(360, preview, 3, pass).pct, 15);
  assert.equal(record(1440, live, 4, pass).pct, 15);
  assert.equal(record(360, live, 5, { ...pass, probeErrors: ['clip'] }).pct, 15);
  record(360, live, 5, { staleEds: true });
  assert.equal(contracts.gateHolds(targets).failure?.row.pct, 15);
  assert.equal(record(360, live, 6, { ...fail, passWithOverride: true }), undefined);
  assert.equal(record(360, live, 7, { staleEds: true }).staleEds, true);
  assert.equal(record(360, live, 8, { passWithOverride: true }).staleEds, true);
  assert.equal(record(360, live, 9, pass), undefined);
  const error = { error: 'pixel comparison failed', pct: null };
  assert.equal(record(360, live, 10, error).staleEds, true);
  assert.equal(record(360, preview, 11, pass).staleEds, true);
  assert.equal(record(360, live, 12, pass), undefined);
});

// ---- contracts.mjs ---------------------------------------------------------------------------------------------------
check('contracts.mjs re-exports every export of every lib file, the same binding (an `export *` name clash would drop one silently)', () => {
  const libs = [paths, names, kinds, gates, taxonomy, resolve, daToken, sizing, tokens,
    designFiles, samePage, edsFetch];
  const all = libs.flatMap((m) => Object.keys(m));
  assert.equal(new Set(all).size, all.length, 'two lib files export the same name');
  assert.deepEqual(Object.keys(contracts).sort(), [...all].sort());
  const bindings = new Map(Object.entries(contracts));
  for (const m of libs) {
    for (const [key, value] of Object.entries(m)) assert.equal(bindings.get(key), value, key);
  }
});

console.log(`\n${failed ? `${failed} check(s) failed` : 'all checks passed'}`);
process.exit(failed ? 1 : 0);
