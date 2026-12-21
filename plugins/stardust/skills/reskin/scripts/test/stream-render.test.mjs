#!/usr/bin/env node
// skills/reskin/scripts/test/stream-render.test.mjs — stream-render (pure part, no browser, no network):
// token sheet → path-named custom properties, every content-model string and href interpolated, the
// renderer contract (site-header/main/footer, data-slot, data-slot-body, data-module, .btn / .btn-secondary),
// heading alignment from type.display.textAlign (default left), resolveImg → data-source-src, localSubpath,
// and an unknown stream node kind throws instead of dropping content. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { donorModulesEds } from '../figma/eds-map.mjs';
import { unclaimedControls } from '../stream-render.mjs';
import { blockName, captureSmells, checkMapping, chromeTextMissing, contrast, deployMap, findRepeat, localSubpath, MAPPING_SCHEMA, mappingWarnings, modelHasButton, registerRendered, render, rendersButton, slotParts, tileSpans, tokenVars } from '../stream-render.mjs';
import { advance } from '../../../stardust/scripts/state.mjs';
import { normText } from '../parity/hints.mjs';
import { assetKey } from '../parity/layout.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'stream-render.mjs');
const LEDGER = join(dirname(fileURLToPath(import.meta.url)), '..', 'reskin-ledger.mjs');
const MIGRATE = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..', 'migrate', 'scripts', 'migrate.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const tokens = {
  _provenance: { writtenBy: 'test' }, donor: 'x', nodeRefs: { a: 'b' },
  palette: { pageBg: 'rgb(255, 255, 255)', accent: 'rgb(0, 80, 160)' },
  type: { family: 'Inter', familyNote: 'skip me', display: { fontWeight: '700' } },
  buttons: { primary: { background: 'rgb(0, 80, 160)' } },
};
const model = {
  metadata: { title: 'Sign in', lang: 'en', description: 'Sign in & go', canonical: 'https://example.test/login' },
  sections: [{
    slot: 's01',
    ordered: [
      { kind: 'heading', level: 'h1', text: 'Welcome <back>' },
      { kind: 'paragraph', text: 'Use your account.' },
      { kind: 'text', parentTag: 'label', text: 'Email *' },
      { kind: 'formControl', control: 'input', inputType: 'email', name: 'email' },
      { kind: 'cta', text: 'Sign in', absHref: 'https://example.test/go', classes: 'btn' },
      { kind: 'cta', text: 'Register', absHref: 'https://example.test/reg', classes: 'button' },
      { kind: 'image', currentSrc: 'https://cdn.example.test/a/b.png?v=1', alt: 'A' },
    ],
  }],
};
const mapping = { pages: { login: { template: 'login', slots: { s01: { module: 'M2', layout: 'stack', width: 'narrow' } } } } };
const base = { slug: 'login', model, tokens, mapping, now: '2026-01-01T00:00:00Z' };

check('tokenVars: every string leaf, path-named in kebab case; metadata keys skipped', () => {
  const v = Object.fromEntries(tokenVars(tokens));
  assert.equal(v['--palette-page-bg'], 'rgb(255, 255, 255)');
  assert.equal(v['--type-display-font-weight'], '700');
  assert.equal(v['--buttons-primary-background'], 'rgb(0, 80, 160)');
  for (const k of Object.keys(v)) assert.ok(!/provenance|donor|node-refs|family-note/.test(k), k);
});
check('header nav keeps link-less menu triggers in source order (never drops chrome text)', () => {
  const chromeModel = { sections: [{
    slot: 'h1', images: [], ctas: [{ text: 'Contact us', absHref: 'https://example.test/contact' }],
    ordered: [
      { kind: 'cta', text: '', absHref: 'https://example.test/', children: [{ kind: 'image', currentSrc: 'https://example.test/logo.svg' }] },
      { kind: 'listItem', text: 'Our medicines' },
      { kind: 'listItem', text: 'Contact us', children: [{ kind: 'cta', text: 'Contact us', absHref: 'https://example.test/contact' }] },
    ],
  }] };
  const { html } = render({ ...base, chromeModel, mapping: { ...mapping, chrome: { header: ['h1'] } } });
  assert.match(html, /<nav><button class="nav-menu" type="button" aria-expanded="false">Our medicines<\/button><a href="https:\/\/example\.test\/contact">Contact us<\/a><\/nav>/);
});
check('chrome guard: chromeTextMissing lists dropped text leaves; punctuation fragments and images aside', () => {
  const s = { ordered: [
    { kind: 'listItem', text: 'Menu', children: [{ kind: 'cta', text: 'Menu' }] },
    { kind: 'text', text: 'Stray span' }, { kind: 'text', text: ',' }, { kind: 'image', text: 'alt only' },
  ] };
  assert.deepEqual(chromeTextMissing(s, '<nav><a>Menu</a></nav>'), ['Stray span']);
  assert.deepEqual(chromeTextMissing(s, '<a>Menu</a><p>Stray span</p>'), []);
});
check('footer keeps headings and text runs in order; header keeps a Figma-only capture (text nodes + ctas)', () => {
  const footer = { slot: 'f1', images: [], paragraphs: [], ctas: [{ text: 'Licence', absHref: 'https://example.test/l' }],
    ordered: [{ kind: 'heading', level: 'h3', text: 'Contact us' }, { kind: 'text', text: 'Email: a@b.test' }, { kind: 'text', text: ')' }, { kind: 'cta', text: 'Licence', absHref: 'https://example.test/l' }] };
  const header = { slot: 'h1', images: [], ctas: [{ text: 'Contact Us', absHref: 'https://example.test/c' }],
    ordered: [{ kind: 'paragraph', text: 'Contact Us' }, { kind: 'paragraph', text: 'DE' }] };
  const { html } = render({ ...base, chromeModel: { sections: [footer, header] }, mapping: { ...mapping, chrome: { header: ['h1'], footer: ['f1'] } } });
  assert.match(html, /<p>Contact us<\/p><p>Email: a@b\.test<\/p><\/div>/);
  assert.match(html, /<nav><a href="https:\/\/example\.test\/c">Contact Us<\/a><span class="nav-text">DE<\/span><\/nav>/);
});
check('branded header row: brand | menu | actions zones; navAlign centres the menu, default end', () => {
  const chromeModel = { sections: [{
    slot: 'h1', images: [{ currentSrc: 'https://example.test/logo.svg', alt: 'Logo' }], ctas: [{ text: 'Login', absHref: 'https://example.test/login' }],
    ordered: [
      { kind: 'cta', text: '', absHref: 'https://example.test/', children: [{ kind: 'image', currentSrc: 'https://example.test/logo.svg' }] },
      { kind: 'listItem', text: 'Our medicines' },
      { kind: 'listItem', text: 'Contact us', children: [{ kind: 'cta', text: 'Contact us', absHref: 'https://example.test/contact' }] },
      { kind: 'cta', text: 'Login', absHref: 'https://example.test/login', buttonLike: true },
    ],
  }] };
  const run = (chrome) => render({ ...base, chromeModel, mapping: { ...mapping, chrome: { header: ['h1'], ...chrome } } }).html;
  const centred = run({ navAlign: 'center' });
  assert.match(centred, /<div class="chrome-row nav-align-center">[\s\S]*<div class="brand"><img class="logo"[^>]*><\/div>\s*<nav id="site-nav"><button class="nav-menu"[^>]*>Our medicines<\/button><a href="https:\/\/example\.test\/contact">Contact us<\/a><\/nav>\s*<div class="nav-actions"><a class="btn" href="https:\/\/example\.test\/login">Login<\/a><button class="icon-btn nav-toggle" type="button" aria-label="Menu" aria-expanded="false" aria-controls="site-nav">/);
  assert.match(centred, /\.nav-align-center \.container \{ display: grid; grid-template-columns: 1fr auto 1fr; \}/);
  assert.match(run({}), /<div class="chrome-row nav-align-end">/);
  assert.match(run({ navAlign: 'bogus' }), /<div class="chrome-row nav-align-end">/);
  const fromDonor = render({ ...base, tokens: { ...tokens, layout: { navAlign: 'center' } }, chromeModel, mapping: { ...mapping, chrome: { header: ['h1'] } } }).html;
  assert.match(fromDonor, /<div class="chrome-row nav-align-center">/);
  const overridden = render({ ...base, tokens: { ...tokens, layout: { navAlign: 'center' } }, chromeModel, mapping: { ...mapping, chrome: { header: ['h1'], navAlign: 'start' } } }).html;
  assert.match(overridden, /<div class="chrome-row nav-align-start">/);
  // plain texts (name, tagline) join the logo in the brand zone; below 900px the menu folds behind the toggle
  chromeModel.sections[0].ordered.splice(1, 0, { kind: 'text', text: 'Hill School' }, { kind: 'text', text: 'Learn well' });
  const branded = run({});
  assert.match(branded, /<div class="brand"><img class="logo"[^>]*><div class="brand-text"><span class="nav-text">Hill School<\/span><span class="nav-text">Learn well<\/span><\/div><\/div>/);
  assert.doesNotMatch(branded.match(/<div class="nav-actions">.*?<\/div>/)[0], /Hill School/);
  assert.match(branded, /@media \(max-width: 900px\) \{[\s\S]*\.site-header nav \{ display: none; \}[\s\S]*\.site-header \.nav-toggle \{ display: inline-flex; \}/);
});
check('header search and nav name come from the source: button texts around a search field are a toggle and a visually-hidden tray, the root aria-label names the nav', () => {
  const chromeModel = { sections: [{
    slot: 'h1', rootTag: 'nav', rootLabel: 'main navigation', images: [{ currentSrc: 'https://example.test/logo.svg', alt: 'Logo' }], ctas: [],
    formControls: [{ control: 'input', name: 'q', inputType: 'text', placeholder: 'Enter your search' }],
    ordered: [
      { kind: 'cta', text: '', absHref: 'https://example.test/', children: [{ kind: 'image', currentSrc: 'https://example.test/logo.svg' }] },
      { kind: 'listItem', text: 'Home', children: [{ kind: 'cta', text: 'Home', absHref: 'https://example.test/' }] },
      { kind: 'text', text: 'Find', inButton: true },
      { kind: 'text', text: 'Search the site', parentTag: 'label' },
      { kind: 'formControl', text: '', control: 'input', name: 'q', inputType: 'text', placeholder: 'Enter your search' },
      { kind: 'text', text: 'Go', inButton: true },
      { kind: 'text', text: 'Shut', inButton: true },
    ],
  }] };
  const { html } = render({ ...base, chromeModel, mapping: { ...mapping, chrome: { header: ['h1'] } } });
  // the source root is a labelled <nav> around the whole row: the row is that landmark (the folded menu is not)
  assert.match(html, /<div class="chrome-row nav-align-end" role="navigation" aria-label="main navigation"><div class="container">/);
  assert.match(html, /<nav id="site-nav">/);
  assert.doesNotMatch(html, /<div class="brand-text">/);
  assert.match(html, /<button class="icon-btn nav-search-toggle" type="button" aria-expanded="false" aria-controls="site-search"><span class="sr-only">Find<\/span><span class="glyph glyph-search" aria-hidden="true"><\/span><\/button>/);
  assert.match(html, /<form id="site-search" class="nav-search" role="search"><label class="sr-only" for="site-search-q">Search the site<\/label><input id="site-search-q" name="q" type="text" placeholder="Enter your search"><button class="icon-btn" type="submit"><span class="sr-only">Go<\/span><span class="glyph glyph-search" aria-hidden="true"><\/span><\/button><button class="icon-btn nav-search-close" type="button"><span class="sr-only">Shut<\/span><span class="glyph glyph-close" aria-hidden="true"><\/span><\/button><\/form>/);
  // closed, the tray is visually hidden (still in the accessibility tree, as the source's off-canvas tray is); the toggle opens it
  assert.match(html, /\.site-header \.nav-search \{[^}]*clip-path: inset\(50%\)/);
  assert.match(html, /\.site-header\.search-open \.nav-search \{[^}]*clip-path: none/);
  assert.match(html, /\.nav-search-toggle, \.nav-search-close/);
  // an unlabelled root keeps a bare nav; a header without a search field keeps its button texts as before
  delete chromeModel.sections[0].rootLabel;
  chromeModel.sections[0].ordered.splice(3, 3);
  const plain = render({ ...base, chromeModel, mapping: { ...mapping, chrome: { header: ['h1'] } } }).html;
  assert.match(plain, /<nav id="site-nav">/);
  assert.match(plain, /<div class="chrome-row nav-align-end"><div class="container">/);
  assert.doesNotMatch(plain, /<form id="site-search"|nav-search-toggle"/);
});
check('header tiers: a list wholly above another list is the utility bar (the logo may span both); a button-styled menu item is an action', () => {
  const li = (text, href, list, top, extra = {}) => ({ kind: 'listItem', text, list, listTop: top, listBottom: top + 30, children: [{ kind: 'cta', text, absHref: href, ...extra }] });
  const chromeModel = { sections: [{
    slot: 'h1', images: [{ currentSrc: 'https://example.test/logo.svg', alt: 'Logo' }], ctas: [],
    ordered: [
      li('Patients', 'https://example.test/p', 1, 0), li('HCPs', 'https://example.test/h', 1, 0),
      { kind: 'cta', text: '', absHref: 'https://example.test/', children: [{ kind: 'image', currentSrc: 'https://example.test/logo.svg' }] },
      li('Home', 'https://example.test/', 2, 70), li('Stay Connected', 'https://example.test/s', 2, 70, { classes: 'menu-item__link button' }),
    ],
  }] };
  const run = () => render({ ...base, chromeModel, mapping: { ...mapping, chrome: { header: ['h1'] } } }).html;
  const html = run();
  assert.match(html, /<div class="utility-bar tier"><div class="container"><a href="https:\/\/example\.test\/p">Patients<\/a><a href="https:\/\/example\.test\/h">HCPs<\/a><\/div><\/div><div class="chrome-row/);
  assert.match(html, /<nav id="site-nav"><a href="https:\/\/example\.test\/">Home<\/a><\/nav>\s*<div class="nav-actions"><a class="btn" href="https:\/\/example\.test\/s">Stay Connected<\/a>/);
  assert.match(html, /\.site-header \.utility-bar\.tier \{ display: block; \}/);
  // lists side by side (no list wholly above another): both stay the menu
  chromeModel.sections[0].ordered.forEach((n) => { if (n.list === 1) Object.assign(n, { listTop: 70, listBottom: 100 }); });
  assert.doesNotMatch(run(), /<div class="utility-bar/);
  assert.match(run(), /<nav id="site-nav"><a href="https:\/\/example\.test\/p">Patients<\/a><a href="https:\/\/example\.test\/h">HCPs<\/a><a href="https:\/\/example\.test\/">Home<\/a><\/nav>/);
});
check('renderer contract: chrome/main classes, data-slot, data-module, data-slot-body, template', () => {
  const { html, slots } = render(base);
  assert.equal(slots, 1);
  assert.match(html, /<header class="site-header" data-canon="header">/);
  assert.match(html, /<main class="site-main" data-template="login">/);
  assert.match(html, /<footer class="site-footer" data-canon="footer">/);
  assert.match(html, /<section class="band layout-stack width-narrow" data-slot="s01" data-module="M2">/);
  assert.match(html, /data-slot-body/);
});
check('content interpolated and escaped; labels keep the required marker; hrefs absolute', () => {
  const { html } = render(base);
  assert.match(html, /<h1 class="heading">Welcome &lt;back&gt;<\/h1>/);
  assert.match(html, /<label for="f1">Email <span class="req">\*<\/span><\/label><input id="f1" type="email" name="email">/);
  assert.match(html, /<meta name="description" content="Sign in &amp; go">/);
  assert.match(html, /href="https:\/\/example\.test\/go"/);
});
check('first button of a slot is .btn, later ones .btn btn-secondary', () => {
  const { html } = render(base);
  assert.match(html, /<a class="btn" href="https:\/\/example\.test\/go">Sign in<\/a>/);
  assert.match(html, /<a class="btn btn-secondary" href="https:\/\/example\.test\/reg">Register<\/a>/);
});
check('optional contract tokens: card, button height and mobile padding/gutter use the :root names; absent, the literals stay', () => {
  const plain = render({ ...base }).html;
  assert.match(plain, /min-height: 40px;/);
  assert.match(plain, /\.site-main \.card \{ background: [^;]+; border-radius: [^;]+; box-shadow: [^;]+; padding: 40px; \}/);
  assert.match(plain, /\.site-main section \{ padding-top: 24px; padding-bottom: 24px; \}/);
  assert.doesNotMatch(plain, /--card-|--button-height|--gutter-mobile|--section-padding-mobile/);
  const t2 = { ...tokens, cards: { primary: { background: '#fafafa', borderRadius: '12px', padding: '32px', titleColor: '#123456' } }, buttons: { ...(tokens.buttons || {}), primary: { ...(tokens.buttons?.primary || {}), height: '48px' } }, layout: { ...(tokens.layout || {}), mobile: { sectionPaddingY: '40px', gutter: '16px' } } };
  const { html } = render({ ...base, tokens: t2 });
  for (const [name, value] of [['--card-bg', '#fafafa'], ['--card-radius', '12px'], ['--card-padding', '32px'], ['--card-title-color', '#123456'], ['--button-height', '48px'], ['--section-padding-mobile', '40px'], ['--gutter-mobile', '16px']]) assert.ok(html.includes(`${name}: ${value};`), `${name} in :root`);
  assert.match(html, /min-height: var\(--button-height\);/);
  assert.match(html, /\.site-main \.card \{ background: var\(--card-bg\); border-radius: var\(--card-radius\);[^}]*padding: var\(--card-padding\); \}/);
  assert.match(html, /\.site-main \.card :is\(h2, h3, h4, \.heading\) \{ color: var\(--card-title-color\); \}/);
  assert.match(html, /\.site-main section \{ padding-top: var\(--section-padding-mobile\); padding-bottom: var\(--section-padding-mobile\); \}/);
  assert.match(html, /\.container \{ padding-left: var\(--gutter-mobile\); padding-right: var\(--gutter-mobile\); \}/);
});
check('heading alignment: type.display.textAlign token when present, else left', () => {
  assert.match(render(base).html, /\.site-main \.heading \{[^}]*text-align: left;/);
  const t2 = structuredClone(tokens); t2.type.display.textAlign = 'center';
  const { html } = render({ ...base, tokens: t2 });
  assert.match(html, /--type-display-text-align: center;/);
  assert.match(html, /\.site-main \.heading \{[^}]*text-align: var\(--type-display-text-align\);/);
});
check('images: hot-linked by default; resolveImg localizes and keeps data-source-src; images listed once', () => {
  const a = render(base);
  assert.deepEqual(a.images, ['https://cdn.example.test/a/b.png?v=1']);
  assert.match(a.html, /<img src="https:\/\/cdn\.example\.test\/a\/b\.png\?v=1" alt="A">/);
  const b = render({ ...base, resolveImg: (u) => ({ src: 'assets/img/x.png', source: u }) });
  assert.match(b.html, /<img src="assets\/img\/x\.png" data-source-src="https:\/\/cdn\.example\.test\/a\/b\.png\?v=1" alt="A">/);
});
check('deterministic: two renders are byte-identical; uid restarts per render', () => {
  assert.equal(render(base).html, render(base).html);
});
check('unknown stream node kind throws; a page missing from mapping throws', () => {
  const m2 = structuredClone(model); m2.sections[0].ordered.push({ kind: 'video' });
  assert.throws(() => render({ ...base, model: m2 }), /unhandled stream node kind "video"/);
  assert.throws(() => render({ ...base, slug: 'nope' }), /mapping\.json has no pages\.nope/);
});
check('the style opens with the token-contract :root block (M2b D10); heading and inset slot options', () => {
  const r = render({ slug: 'login', model, tokens, mapping, now: 'T' });
  const css = r.html.slice(r.html.indexOf('<style>') + 8);
  assert.ok(css.startsWith(':root {\n'), 'root-tokens block first');
  assert.ok(css.indexOf('/* absent in donor-tokens.json') < css.indexOf(':root {', 5), 'contract block before the flattened variables');
  const t2 = { ...tokens, type: { ...tokens.type, h3: { fontSize: '36px', lineHeight: '40px' } } };
  const m2 = { pages: { login: { template: 'login', slots: { s01: { module: 'M2', heading: 'h3', inset: '80px' } } } } };
  const h = render({ slug: 'login', model, tokens: t2, mapping: m2, now: 'T' });
  assert.match(h.html, /<section class="[^"]*heading-h3[^"]*\binset\b[^"]*" style="--band-inset: 80px"/);
  assert.match(h.html, /\.site-main \.heading-h3 \.heading \{ font-size: var\(--type-h3-font-size\)/);
  const bad = render({ slug: 'login', model, tokens, mapping: { pages: { login: { slots: { s01: { heading: 'h9', inset: '80;}' } } } } }, now: 'T' });
  assert.doesNotMatch(bad.html.match(/<section[^>]*>/)[0], /--band-inset|heading-h9|\binset\b/);
  assert.equal(bad.warnings.filter((w) => /unknown heading|not a length/.test(w)).length, 2);
});
check('split columns, content-box container, shared column gap, card titles and the label follow the h2 role', () => {
  const t2 = structuredClone(tokens); t2.type.h3 = { fontSize: '30px' }; t2.radii = { label: '7px' };
  const m2 = { pages: { login: { template: 'login', slots: { s01: { module: 'M1', layout: 'split', split: '531px 1fr', heading: 'display' } } } } };
  const h = render({ slug: 'login', model, tokens: t2, mapping: m2, now: 'T' });
  assert.match(h.html, /<section class="[^"]*heading-display[^"]*" style="--split-columns: 531px 1fr"/);
  assert.match(h.html, /\.layout-split \.panel \{ display: grid; grid-template-columns: var\(--split-columns, 1fr 1fr\);/);
  assert.match(h.html, /\.container \{ box-sizing: content-box;/);
  assert.match(h.html, /\.layout-grid-2 \.flow \{[^}]*column-gap: 40px; \}/);
  assert.match(h.html, /\.site-main \.card \.heading \{ font-size: var\(--type-h3-font-size\)/);
  assert.match(h.html, /\.band:not\(\[class\*="heading-"\]\) \.flow > h2\.heading:first-child, \.site-main \.heading-h2 \.flow > \.heading:first-child \{/);
  const bad = render({ slug: 'login', model, tokens, mapping: { pages: { login: { slots: { s01: { split: '1fr; color:red' } } } } }, now: 'T' });
  assert.doesNotMatch(bad.html.match(/<section[^>]*>/)[0], /--split-columns/);
  assert.equal(bad.warnings.filter((w) => /not two column tracks/.test(w)).length, 1);
});
check('findRepeat: intro, repeating items and tail; a shifted run loses the coverage tie; null when nothing repeats', () => {
  const h = (level, text = 'x') => ({ kind: 'heading', level, text });
  const p = { kind: 'paragraph', text: 'p' }; const im = { kind: 'image', src: 'i' }; const a = { kind: 'cta', text: 'c', href: '#' };
  assert.deepEqual(findRepeat([h('h2'), p, im, h('h3'), p, im, h('h3'), p, im, h('h3'), p, a]), { start: 2, period: 3, count: 3, bounds: [2, 5, 8, 11] });
  const t = (cls) => ({ kind: 'text', text: 't', parentClass: cls });
  // intro (h2, p) then [num, title, p] x3: the run starting at the subtitle covers as many nodes but is shifted.
  assert.deepEqual(findRepeat([h('h2'), p, t('n'), t('t'), p, t('n'), t('t'), p, t('n'), t('t'), p]), { start: 2, period: 3, count: 3, bounds: [2, 5, 8, 11] });
  assert.equal(findRepeat([h('h2'), p, a, im]), null);
  // items of uneven length that share an opening (image + heading) are one listing; the tail stays outside
  const ev = findRepeat([h('h2'), p, im, h('h3'), p, im, h('h3'), p, p, im, h('h3'), p, p, p, a]);
  assert.deepEqual({ start: ev.start, count: ev.count, bounds: ev.bounds }, { start: 2, count: 3, bounds: [2, 5, 9, 13] });
  // two openings stay with the exact repeat (an anchored listing needs three)
  assert.deepEqual(findRepeat([h('h2'), p, im, h('h3'), p, im, h('h3'), p, p, a]), { start: 2, period: 3, count: 2, bounds: [2, 5, 8] });
  // an intro heading of the cards' level, then [icon, title, text] x5: each icon opens its card, the intro stays above
  const pil = findRepeat([h('h2'), h('h3', 'intro'), ...Array.from({ length: 5 }, () => [im, h('h3'), p]).flat()]);
  assert.deepEqual({ start: pil.start, count: pil.count, bounds: pil.bounds }, { start: 2, count: 5, bounds: [2, 5, 8, 11, 14, 17] });
  // an image that closes every card, the last included, stays with its own card
  const low = findRepeat([h('h2'), h('h3'), p, im, h('h3'), p, p, im, h('h3'), p, im, a]);
  assert.deepEqual({ start: low.start, count: low.count, bounds: low.bounds }, { start: 1, count: 3, bounds: [1, 4, 8, 11] });
  // an intro of the tiles' heading level, then [background image, title, text] x5: each image opens its tile
  const bg = { ...im, background: true };
  const tl = findRepeat([h('h2'), p, ...Array.from({ length: 5 }, () => [bg, h('h2'), p]).flat()]);
  assert.deepEqual({ start: tl.start, count: tl.count, bounds: tl.bounds }, { start: 2, count: 5, bounds: [2, 5, 8, 11, 14, 17] });
  // [image, title, text, sub-heading, panel text…] cards of uneven length: each image + title opens its card, its
  // lower sub-heading stays inside it
  const sub = (k) => [bg, h('h2'), p, h('h3'), ...Array(k).fill(p)];
  const ac = findRepeat([...sub(3), ...sub(3), ...sub(2)]);
  assert.deepEqual({ start: ac.start, count: ac.count, bounds: ac.bounds }, { start: 0, count: 3, bounds: [0, 7, 14, 20] });
});
check('cards layout: a source that lines its cards\' buttons up (hints ctaFloor) sets them at the foot of each card; without it they follow the text', () => {
  const ordered = [];
  for (const n of ['Ann', 'Bo', 'Cy']) ordered.push({ kind: 'heading', level: 'h3', text: n }, { kind: 'paragraph', text: `${n} bio` }, { kind: 'cta', text: `More ${n}`, absHref: `https://example.test/${n}`, buttonLike: true });
  const m2 = { metadata: {}, sections: [{ slot: 's01', ordered }] };
  const map = { pages: { t: { slots: { s01: { layout: 'cards' } } } } };
  const html = render({ ...base, slug: 't', model: m2, mapping: map, hints: { s01: { ctaFloor: true } } }).html;
  assert.match(html, /<div class="cards cta-floor" style="--cards-columns: 3">/);
  assert.match(html, /\.site-main \.cta-floor > :is\(\.card, \.tile\) \{ display: flex; flex-direction: column; \}\s*\.site-main \.cta-floor > :is\(\.card, \.tile\) > \.actions:last-child \{ margin-top: auto; padding-top: 24px; \}/);
  const loose = render({ ...base, slug: 't', model: m2, mapping: map }).html;
  assert.doesNotMatch(loose, /cta-floor/);
});
check('cards layout: items wrapped in .card inside .cards with columns; intro and tail outside; no repeat warns', () => {
  const p = { kind: 'paragraph', text: 'Bio' };
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Team' }];
  for (const n of ['Ann', 'Bo', 'Cy']) ordered.push({ kind: 'image', currentSrc: `https://cdn.example.test/${n}.png`, alt: n }, { kind: 'heading', level: 'h3', text: n }, p);
  ordered.push({ kind: 'cta', text: 'All', absHref: 'https://example.test/all', classes: 'btn' });
  const m2 = { metadata: {}, sections: [{ slot: 's01', ordered }] };
  const map = { pages: { t: { slots: { s01: { layout: 'cards', tone: 'dark' } } } } };
  const { html, warnings } = render({ ...base, slug: 't', model: m2, mapping: map });
  assert.match(html, /class="band layout-cards width-narrow tone-dark"/);
  assert.match(html, /<div class="cards" style="--cards-columns: 3">(<div class="card">[\s\S]*?<\/div>){3}<\/div>/);
  assert.equal((html.match(/<div class="card">/g) || []).length, 3);
  assert.ok(html.indexOf('>Team</h2>') < html.indexOf('class="cards"') && html.indexOf('>All</a>') > html.lastIndexOf('class="card"'));
  assert.deepEqual(warnings, []);
  // an icon (≤160px on the source) keeps its width and doesn't bleed; a photo still does
  const icons = structuredClone(m2); icons.sections[0].ordered[1].rw = 100; icons.sections[0].ordered[4].rw = 400;
  const ih = render({ ...base, slug: 't', model: icons, mapping: map }).html;
  assert.match(ih, /<div class="card"><figure class="media media-icon" style="--icon-size: 100px"><img [^>]*alt="Ann">/);
  assert.match(ih, /<div class="card"><figure class="media"><img [^>]*alt="Bo">/);
  // the icon width outranks a donor's later `.card > .media img { width: 100% }` (0,3,1): two classes on the figure
  assert.match(ih, /\.card > \.media-icon:first-child \{ margin: 0 0 16px; \}[\s\S]*\.card \.media\.media-icon img \{ width: var\(--icon-size\); \}/);
  const flat = render({ ...base, mapping: { pages: { login: { slots: { s01: { layout: 'cards', tone: 'neon' } } } } } });
  assert.equal(flat.warnings.length, 2);
  assert.doesNotMatch(flat.html, /class="cards"/);
});
check('content-driven: 3+ consecutive images are one logo row; split puts the first image beside the text', () => {
  const ordered = ['a', 'b', 'c'].map((n) => ({ kind: 'image', currentSrc: `https://cdn.example.test/${n}.svg`, alt: n }));
  const m2 = { metadata: {}, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h1', text: 'Hi' }, ...ordered] }] };
  const logos = render({ ...base, slug: 't', model: m2, mapping: { pages: { t: { slots: {} } } } }).html;
  assert.match(logos, /<div class="logos">(<img [^>]+>){3}<\/div>/);
  const split = render({ ...base, mapping: { pages: { login: { slots: { s01: { layout: 'split' } } } } } }).html;
  assert.match(split, /<\/div><img class="split-img" src="https:\/\/cdn\.example\.test\/a\/b\.png\?v=1" alt="A"><\/div><\/div>/);
});
check('mobile heading sizes (type.mobile.*) apply at the mobile breakpoint', () => {
  const t2 = { ...tokens, type: { ...tokens.type, h2: { fontSize: '48px' }, mobile: { h2: { fontSize: '36px', lineHeight: '43px' } } } };
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Hi' }] }] }, tokens: t2, mapping: { pages: { t: { slots: {} } } }, now: 'x' });
  const mobile = html.slice(html.indexOf('@media (max-width: 640px)'));
  assert.match(mobile, /\.site-main h2\.heading[^{]*\{ font-size: var\(--type-mobile-h2-font-size\); line-height: var\(--type-mobile-h2-line-height\); \}/);
  assert.doesNotMatch(mobile, /--type-mobile-h3/);
});
const one = (ordered, slot = {}) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: slot } } } }, now: 'x' });
check('inline marks, line breaks and nested lists render as the source has them', () => {
  const { html } = one([
    { kind: 'paragraph', text: 'Fig. 2.10 6 and bold', children: [{ kind: 'text', text: 'Fig. 2.10', sep: '' }, { kind: 'text', text: '6', marks: ['sup'], sep: '' }, { kind: 'text', text: 'and', sep: ' ' }, { kind: 'text', text: 'bold', marks: ['strong', 'em'], sep: ' ' }] },
    { kind: 'paragraph', text: 'History', children: [{ kind: 'text', text: 'History', marks: ['strong'], sep: '' }] },
    { kind: 'paragraph', text: 'One Two', children: [{ kind: 'text', text: 'One', sep: '' }, { kind: 'text', text: 'Two', br: true, sep: ' ' }] },
    { kind: 'listItem', text: 'Burden: CAT mMRC', children: [{ kind: 'text', text: 'Burden:', marks: ['strong'], sep: '' }, { kind: 'listItem', text: 'CAT', sep: ' ', br: true }, { kind: 'listItem', text: 'mMRC', sep: ' ' }] },
  ]);
  assert.match(html, /Fig\. 2\.10<sup>6<\/sup> and <strong><em>bold<\/em><\/strong>/);
  assert.match(html, /<p class="lead"><strong>History<\/strong><\/p>/);
  assert.match(html, /One<br>Two/);
  assert.match(html, /<li><strong>Burden:<\/strong> <ul class="list"><li>CAT<\/li><li>mMRC<\/li><\/ul><\/li>/);
});
check('a data table: nodes that name one table render as its rows and cells, header cells as <th>', () => {
  const cell = (row, col, header) => ({ table: 0, row, col, ...(header ? { header } : {}) });
  const { html } = one([
    { kind: 'heading', level: 'h3', text: 'Grades' },
    { kind: 'text', text: 'Grade', cell: cell(0, 0, true) }, { kind: 'paragraph', text: 'FEV1', cell: cell(0, 1, true) },
    { kind: 'paragraph', text: '1', cell: cell(1, 0) }, { kind: 'paragraph', text: 'Mild', cell: cell(1, 1) }, { kind: 'paragraph', text: 'note', cell: cell(1, 1) },
    { kind: 'paragraph', text: 'After' },
  ]);
  assert.match(html, /<table class="table"><tr><th><p class="text">Grade<\/p><\/th><th><p class="lead">FEV1<\/p><\/th><\/tr><tr><td><p class="lead">1<\/p><\/td><td><p class="lead">Mild<\/p>\s*<p class="lead">note<\/p><\/td><\/tr><\/table>\s*<p class="lead">After<\/p>/);
});
check('a data table with no header cells takes its first row as the header; a one-row table stays plain', () => {
  const cell = (row, col) => ({ table: 0, row, col });
  const { html } = one([
    { kind: 'paragraph', text: 'GOLD stage', cell: cell(0, 0) }, { kind: 'paragraph', text: 'FEV1', cell: cell(0, 1) },
    { kind: 'paragraph', text: 'GOLD 1', cell: cell(1, 0) }, { kind: 'paragraph', text: '≥ 80 %', cell: cell(1, 1) },
  ]);
  assert.match(html, /<table class="table"><tr><th><p class="lead">GOLD stage<\/p><\/th><th><p class="lead">FEV1<\/p><\/th><\/tr><tr><td><p class="lead">GOLD 1<\/p><\/td><td>/);
  assert.match(one([{ kind: 'paragraph', text: 'Only', cell: cell(0, 0) }]).html, /<table class="table"><tr><td><p class="lead">Only<\/p><\/td><\/tr><\/table>/);
});
check('a data table keeps the source column widths (cell.w) on its first row', () => {
  const cell = (row, col, w) => ({ table: 0, row, col, w });
  const { html } = one([
    { kind: 'paragraph', text: 'GOLD stage', cell: cell(0, 0, 50) }, { kind: 'paragraph', text: 'FEV1', cell: cell(0, 1, 50) },
    { kind: 'paragraph', text: 'GOLD 1', cell: cell(1, 0, 50) }, { kind: 'paragraph', text: '≥ 80 %', cell: cell(1, 1, 50) },
  ]);
  assert.match(html, /<table class="table"><tr><th style="width: 50%"><p class="lead">GOLD stage<\/p><\/th><th style="width: 50%">/);
  assert.match(html, /<tr><td><p class="lead">GOLD 1<\/p><\/td><td>/);
  assert.match(html, /\.site-main \.table \{[^}]*table-layout: fixed;/, 'columns keep their widths, not their content length');
  assert.match(html, /\.site-main \.table :is\(th, td\) \{[^}]*overflow-wrap: anywhere;/, 'a long word wraps inside its column');
});
check('table shading: palette.tableHeaderBg fills header cells, palette.tableStripeBg every second body row', () => {
  const cell = (row, col, header) => ({ table: 0, row, col, ...(header ? { header: true } : {}) });
  const ordered = [{ kind: 'text', text: 'Grade', cell: cell(0, 0, true) }, { kind: 'paragraph', text: '1', cell: cell(1, 0) }];
  const shaded = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens: { ...tokens, palette: { ...tokens.palette, tableHeaderBg: '#ebefee', tableStripeBg: '#f9fbfa' } }, mapping: { pages: { t: { slots: {} } } }, now: 'x' }).html;
  assert.match(shaded, /\.site-main \.table th \{ background: var\(--palette-table-header-bg\); \}/);
  assert.match(shaded, /\.site-main \.table tr:nth-child\(even of :has\(> td\)\) td \{ background: var\(--palette-table-stripe-bg\); \}/);
  assert.doesNotMatch(one(ordered).html, /nth-child\(even of/);
});
check('media-band overlay: a scrim over the whole image, the text on it with no panel box', () => {
  const t2 = { ...tokens, palette: { ...tokens.palette, overlay: 'rgb(63 68 68 / 75%)', darkBandFg: 'rgb(255, 255, 255)' } };
  const ordered = [{ kind: 'image', src: 'https://x.test/h.jpg', alt: 'H' }, { kind: 'heading', level: 'h1', text: 'COPD' }];
  const r = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens: t2, mapping: { pages: { t: { slots: { s01: { layout: 'media-band overlay', tone: 'dark' } } } } }, now: 'x' });
  assert.match(r.html, /<section class="band layout-media-band layout-overlay /);
  assert.match(r.html, /\.site-main \.layout-media-band\.layout-overlay::after \{ content: ''; position: absolute; inset: 0; background: var\(--palette-overlay\); \}/);
  assert.match(r.html, /\.site-main section\.layout-media-band\.layout-overlay \.panel \{ background: transparent; border-radius: 0; padding: 0; color: var\(--palette-dark-band-fg\); \}/);
  assert.match(r.html, /\.site-main \.layout-media-band\.layout-overlay > \.container \{ position: relative; z-index: 1; \}/);
  const bare = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: { layout: 'media-band overlay' } } } } }, now: 'x' });
  assert.ok(bare.warnings.some((w) => /overlay but the donor has no palette\.overlay/.test(w)), bare.warnings.join('; '));
  assert.deepEqual(checkMapping({ pages: { t: { slots: { s01: { layout: 'media-band overlay' } } } } }), []);
  assert.match(checkMapping({ pages: { t: { slots: { s01: { layout: 'stack overlay' } } } } }).join('; '), /overlay needs media-band/);
});
check('a slot the source centers (capture align center) centers its text and its narrow panel; a slot without align keeps the type token', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Centered' }, { kind: 'paragraph', text: 'Copy' }];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, align: 'center' }, { slot: 's02', ordered }] }, tokens, mapping: { pages: { t: { slots: {} } } }, now: 'x' });
  assert.match(html, /<section class="band layout-stack width-narrow align-center" data-slot="s01">/);
  assert.match(html, /<section class="band layout-stack width-narrow" data-slot="s02">/);
  assert.match(html, /\.site-main \.align-center :is\(\.flow, \.heading\) \{ text-align: center; \}/);
  assert.match(html, /\.site-main \.align-center\.width-narrow \.panel \{ margin-inline: auto; \}/);
});
check('checkMapping refuses media-band without overlay when the source text sits bare on the image (capture backdrop)', () => {
  const h = { kind: 'heading', level: 'h2', text: 'H' };
  const im = (backdrop) => ({ kind: 'image', currentSrc: 'https://x.test/b.jpg', alt: '', ...(backdrop ? { backdrop } : {}) });
  const models = { t: { sections: [{ slot: 's01', ordered: [im('bare'), h] }, { slot: 's02', ordered: [im('panel'), h] }, { slot: 's03', ordered: [im('bare'), h] }, { slot: 's04', ordered: [im(), h] }] } };
  const errs = checkMapping({ pages: { t: { slots: { s01: { layout: 'media-band', tone: 'light' }, s02: { layout: 'media-band' }, s03: { layout: 'media-band overlay' }, s04: { layout: 'media-band' } } } } }, { models });
  assert.deepEqual(errs, ['pages.t.slots.s01: layout media-band, but the source\'s text sits bare on its image (capture backdrop) — add overlay: media-band overlay']);
});
check('media-band whose source image does not bleed (capture bleed false): the image sits in the panel at its source height, the band around it', () => {
  const ordered = (bleed) => [{ kind: 'image', currentSrc: 'https://x.test/b.jpg', alt: 'B', backdrop: 'bare', bleed, height: 389 }, { kind: 'paragraph', text: 'Want more?' }];
  const { html } = one(ordered(false), { layout: 'media-band overlay', width: 'wide' });
  assert.match(html, /<section class="band layout-media-band layout-overlay width-wide" style="--media-height: 389px" data-slot="s01">\s*<div class="container"><div class="panel media-contained"><img class="band-img"[^>]*><div class="flow"/);
  assert.match(html, /\.site-main section\.layout-media-band \.panel\.media-contained \{ max-width: none; overflow: hidden; border-radius: [^;]+; background: transparent; padding: 40px; display: flex; flex-direction: column; justify-content: center; \}/);
  assert.match(html, /@media \(min-width: 900px\) \{ \.site-main section\.layout-media-band \.panel\.media-contained \{ min-height: var\(--media-height\); \} \}/);
  assert.match(html, /\.site-main \.media-contained > \.flow \{ position: relative; z-index: 1; \}/);
  assert.match(html, /\.site-main \.layout-media-band\.layout-overlay:has\(\.media-contained\)::after \{ content: none; \}/);
  assert.match(html, /\.site-main \.layout-media-band\.layout-overlay \.media-contained::after \{ content: ''; position: absolute; inset: 0; background: [^;]+; \}/);
  assert.match(html, /\.site-main section\.layout-media-band:not\(\.layout-overlay\) \.media-contained > \.flow \{ background: [^;]+; border-radius: [^;]+; padding: 40px; \}/);
  assert.match(one(ordered(true), { layout: 'media-band overlay', width: 'wide' }).html, /<section class="band layout-media-band layout-overlay width-wide" data-slot="s01">\s*<img class="band-img"/);
});
check('media-band places its text where the source does (capture place); a boxed panel keeps its width share', () => {
  const ordered = (im) => [{ kind: 'image', currentSrc: 'https://x.test/b.jpg', alt: 'B', height: 500, ...im }, { kind: 'heading', level: 'h2', text: 'H' }];
  const end = one(ordered({ backdrop: 'bare', place: { x: 'end', y: 'bottom' } }), { layout: 'media-band overlay' }).html;
  assert.match(end, /<section class="band layout-media-band layout-overlay [^"]*place-x-end place-y-bottom"[^>]*style="--media-height: 500px"/);
  assert.match(end, /\.site-main \.layout-media-band\.place-x-end > \.container > \.panel:not\(\.media-contained\) \{ margin-left: auto; \}/);
  const boxed = one(ordered({ backdrop: 'panel', place: { x: 'start', y: 'middle', width: 0.42 } }), { layout: 'media-band' }).html;
  assert.match(boxed, /place-x-start place-y-middle place-boxed"[^>]*style="--media-height: 500px; --place-width: 42%"/);
  assert.match(boxed, /@media \(max-width: 640px\) \{[^]*?\.site-main \.place-boxed > \.container > \.panel:not\(\.media-contained\), \.site-main \.place-boxed \.media-contained > \.flow, \.site-main \.card-overlay\.place-boxed > \.card-body \{ width: auto; \}/, 'a phone has no room for the width share');
  assert.doesNotMatch(one(ordered({ backdrop: 'bare', place: { x: 'left', y: 'top' } }), { layout: 'media-band overlay' }).html, /class="band[^"]*place-/);
  assert.doesNotMatch(one(ordered({ backdrop: 'bare' }), { layout: 'media-band overlay' }).html, /class="band[^"]*place-/);
});
check('scrim: without palette.overlay, darkBandBg only where the source darkens the image (capture scrim); palette.overlay always', () => {
  const ordered = (scrim) => [{ kind: 'image', currentSrc: 'https://x.test/b.jpg', alt: 'B', backdrop: 'bare', ...(scrim === undefined ? {} : { scrim }) }, { kind: 'heading', level: 'h2', text: 'H' }];
  const band = (html) => html.match(/<section class="band layout-media-band[^"]*"/)[0];
  assert.match(band(one(ordered(false), { layout: 'media-band overlay' }).html), /no-scrim/);
  assert.doesNotMatch(band(one(ordered(true), { layout: 'media-band overlay' }).html), /no-scrim/);
  assert.doesNotMatch(band(one(ordered(), { layout: 'media-band overlay' }).html), /no-scrim/, 'an older capture keeps the scrim');
  const t2 = { ...tokens, palette: { ...tokens.palette, overlay: 'rgb(0 0 0 / 40%)' } };
  const withOverlay = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: ordered(false) }] }, tokens: t2, mapping: { pages: { t: { slots: { s01: { layout: 'media-band overlay' } } } } }, now: 'x' }).html;
  assert.doesNotMatch(band(withOverlay), /no-scrim/);
  assert.match(one(ordered(false), { layout: 'media-band overlay' }).html, /\.site-main \.layout-media-band\.no-scrim::after, \.site-main \.layout-media-band\.no-scrim \.media-contained::after \{ content: none; \}/);
});
check('cards overlay: a card whose image the source sets its text on takes it as its cover, text over it per place; others stay plain', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Focus' }];
  for (const [n, im] of [['Ann', { backdrop: 'bare', place: { x: 'start', y: 'bottom' }, height: 320, scrim: false }], ['Bo', { backdrop: 'bare', height: 320 }], ['Cy', {}]]) {
    ordered.push({ kind: 'image', currentSrc: `https://cdn.example.test/${n}.png`, alt: n, ...im }, { kind: 'heading', level: 'h3', text: n }, { kind: 'paragraph', text: 'Bio' });
  }
  const { html } = one(ordered, { layout: 'cards overlay' });
  assert.match(html, /<div class="card card-overlay place-x-start place-y-bottom no-scrim" style="--media-height: 320px"><img class="card-img" [^>]*alt="Ann"><div class="card-body">/);
  assert.match(html, /<div class="card card-overlay" style="--media-height: 320px"><img class="card-img" [^>]*alt="Bo">/);
  assert.equal((html.match(/<div class="card">/g) || []).length, 1, 'a card without a backdrop image stays a plain card');
  assert.match(html, /\.site-main \.card-overlay > \.card-img \{ position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover; \}/);
  // Text over the scrim takes the band's light colour, above any card link colour a site layer sets (.site-main .card.tile a.link is 0,4,1).
  assert.match(html, /\.site-main \.card\.card-overlay > \.card-body :is\(h1, h2, h3, h4, \.heading, \.link\) \{ color: inherit; \}/);
  assert.doesNotMatch(one(ordered, { layout: 'cards' }).html, /class="card card-overlay/);
  assert.deepEqual(checkMapping({ pages: { t: { slots: { s01: { layout: 'cards overlay' } } } } }), []);
});
check('cards overlay: a card whose source boxes its text in a panel (capture backdrop panel) sets it on a page-coloured panel with no scrim', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Focus' }];
  for (const [n, im] of [['Ann', { backdrop: 'panel', place: { x: 'start', y: 'bottom', width: 0.5 }, height: 320 }], ['Bo', { backdrop: 'bare', height: 320 }]]) {
    ordered.push({ kind: 'image', currentSrc: `https://cdn.example.test/${n}.png`, alt: n, ...im }, { kind: 'heading', level: 'h3', text: n }, { kind: 'paragraph', text: 'Bio' });
  }
  const { html } = one(ordered, { layout: 'cards overlay' });
  assert.match(html, /<div class="card card-overlay place-x-start place-y-bottom place-boxed card-panel" [^>]*><img class="card-img" [^>]*alt="Ann">/);
  assert.match(html, /<div class="card card-overlay" style="--media-height: 320px"><img class="card-img" [^>]*alt="Bo">/, 'text bare on its image keeps the scrim');
  assert.match(html, /\.site-main \.card-overlay\.card-panel::after \{ content: none; \}/);
  assert.match(html, /\.site-main \.card\.card-overlay\.card-panel > \.card-body \{ background: [^;]+; color: [^;]+; padding: [^;]+; \}/);
});
check('a link whose only content is an image renders as the image, linked, at full size; a small one stays an icon', () => {
  const linked = (rw) => ({ kind: 'cta', text: '', href: '/story', children: [{ kind: 'image', currentSrc: 'https://cdn.example.test/s.jpg', alt: 'S', ...(rw ? { rw } : {}) }] });
  const { html } = one([linked(), { kind: 'paragraph', text: 'Story' }]);
  assert.match(html, /<figure class="media"><a href="[^"]*story"><img [^>]*alt="S"><\/a><\/figure>/);
  assert.doesNotMatch(html, /class="icon"/);
  assert.match(one([linked(24)]).html, /<figure class="media media-icon" style="--icon-size: 24px"><a /);
});
check('tileSpans: each row of tiles fills 12 columns by width share', () => {
  assert.deepEqual(tileSpans([{ row: 0, width: 0.64 }, { row: 0, width: 0.31 }, { row: 1, width: 0.23 }, { row: 1, width: 0.47 }, { row: 1, width: 0.23 }]), [8, 4, 3, 6, 3]);
  assert.deepEqual(tileSpans([{ row: 0, width: 0.46 }, { row: 0, width: 0.5 }]), [6, 6]);
});
check('tiles: each capture tile renders at its span in source order, a backdrop image as its cover; checkMapping wants tiles over a stack', () => {
  const ordered = [
    { kind: 'image', currentSrc: 'https://cdn.example.test/q.jpg', alt: 'Q', backdrop: 'panel', place: { x: 'end', y: 'middle', width: 0.43 }, height: 566 },
    { kind: 'paragraph', text: 'Quote' },
    { kind: 'heading', level: 'h3', text: 'Results' }, { kind: 'paragraph', text: 'Q3' },
    { kind: 'paragraph', text: 'We have 180' },
  ];
  const tiles = [{ range: [0, 2], row: 0, width: 0.64 }, { range: [2, 4], row: 0, width: 0.31 }, { range: [4, 5], row: 1, width: 1 }];
  const model = { metadata: {}, sections: [{ slot: 's01', ordered, tiles }] };
  const { html } = render({ slug: 't', model, tokens, mapping: { pages: { t: { slots: { s01: { layout: 'tiles', width: 'wide' } } } } }, now: 'x' });
  assert.match(html, /<div class="tiles"><div class="tile card card-overlay place-x-end place-y-middle place-boxed card-panel" style="--tile-span: 8; --media-height: 566px; --place-width: 43%"><img class="card-img" [^>]*alt="Q"><div class="card-body">[\s\S]*Quote/);
  assert.match(html, /<div class="tile" style="--tile-span: 4">[\s\S]*Results[\s\S]*<div class="tile" style="--tile-span: 12; grid-column: 1 \/ -1">[\s\S]*We have 180/);
  const models = { t: model };
  assert.match(checkMapping({ pages: { t: { slots: { s01: { layout: 'stack', width: 'wide' } } } } }, { models }).join('\n'), /s01: the source sets 3 parts side by side in 2 row\(s\) \(capture tiles\), but layout "stack" stacks them — use tiles/);
  assert.deepEqual(checkMapping({ pages: { t: { slots: { s01: { layout: 'tiles', width: 'wide' } } } } }, { models }), []);
  assert.match(checkMapping({ pages: { t: { slots: { s01: { layout: 'tiles cards' } } } } }).join('\n'), /tiles stands alone/);
});
check('defaults from the capture: tiles, then a side-by-side image as split, then stack; tone from the capture; mapping wins', () => {
  const ordered = [
    { kind: 'heading', level: 'h3', text: 'Results' }, { kind: 'paragraph', text: 'Q3' },
    { kind: 'heading', level: 'h3', text: 'Pipeline' }, { kind: 'paragraph', text: '180' },
  ];
  const tiles = [{ range: [0, 2], row: 0, width: 0.5 }, { range: [2, 4], row: 0, width: 0.5 }];
  const at = (sec, slot = {}) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, ...sec }] }, tokens, mapping: { pages: { t: { slots: { s01: slot } } } }, now: 'x' });
  assert.match(at({ tiles }).html, /<div class="tiles">/, 'capture tiles and no mapping layout → tiles');
  assert.doesNotMatch(at({ tiles }, { layout: 'stack' }).html, /<div class="tiles">/, 'an explicit layout wins');
  const img = { kind: 'image', currentSrc: 'https://cdn.example.test/i.png', alt: 'I', side: 'left' };
  const split = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: [img, { kind: 'paragraph', text: 'Copy' }], parts: [{ kind: 'media', range: [0, 2] }] }] }, tokens, mapping: { pages: { t: { slots: { s01: {} } } } }, now: 'x' }).html;
  assert.match(split, /class="band layout-split/, 'an image beside its text → split');
  // A kept accordion leaves no room for the pair beside its text: the slot stacks, and the stacked image stays in the flow.
  const pic = { kind: 'image', currentSrc: 'https://cdn.example.test/p.png', alt: 'P' };
  const accAt = (hints) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: [
    { kind: 'heading', level: 'h2', text: 'FAQ' }, { kind: 'heading', level: 'h3', text: 'Q' }, { kind: 'paragraph', text: 'A' },
    { kind: 'heading', level: 'h3', text: 'R' }, { kind: 'paragraph', text: 'B' }, pic, { kind: 'paragraph', text: 'Quote' }, img],
  parts: [{ kind: 'flow', range: [0, 6] }, { kind: 'media', range: [6, 8] }],
  behaviour: { accordion: { items: [{ head: [1, 2], panel: [2, 3] }, { head: [3, 4], panel: [4, 5] }] } } }] }, tokens, mapping: { pages: { t: { slots: { s01: { behaviour: 'accordion' } } } } }, hints, now: 'x' }).html;
  const acc = accAt({});
  assert.match(acc, /class="band layout-stack/, 'an auto split with a kept accordion → stack');
  // ...and its repeated accordion items are not guessed into tiles from the source's two columns.
  const accCols = accAt({ s01: { cols: { 1440: 2, 360: 2 } } });
  assert.match(accCols, /class="band layout-stack/, 'no tile guess over the kept accordion');
  assert.match(accCols, /<details class="accordion-item">/);
  assert.doesNotMatch(acc, /<img[^>]*class="split-img"/);
  assert.match(acc, /<details class="accordion-item">/);
  assert.match(at({}).html, /class="band layout-stack/, 'otherwise stack');
  assert.match(at({ tone: 'dark' }).html, /class="band [^"]*tone-dark/, 'captured tone with no mapping tone');
  const light = at({ tone: 'dark' }, { tone: 'light' }).html;
  assert.match(light, /class="band [^"]*tone-light/); assert.doesNotMatch(light, /class="band [^"]*tone-dark/);
  const models = { t: { sections: [{ slot: 's01', ordered, tiles, tone: 'dark' }] } };
  assert.ok(!checkMapping({ pages: { t: { slots: { s01: {} } } } }, { models }).some((e) => /use tiles/.test(e)), 'no layout is no contradiction: tiles is the default');
  assert.match(checkMapping({ pages: { t: { slots: { s01: { layout: 'stack' } } } } }, { models }).join('\n'), /use tiles/);
  assert.match(mappingWarnings({ pages: { t: { slots: { s01: { tone: 'light' } } } } }, { models }).join('\n'), /s01: tone "light", but the source's band is dark \(capture tone\)/);
  assert.equal(mappingWarnings({ pages: { t: { slots: { s01: { tone: 'dark' } } } } }, { models }).length, 0);
});
check('a large stat (capture emphasis large) renders at display size', () => {
  const { html } = one([{ kind: 'paragraph', text: '72%', emphasis: 'large' }, { kind: 'text', parentTag: 'span', text: '$45bn', emphasis: 'large' }, { kind: 'paragraph', text: 'body' }]);
  assert.match(html, /<p class="lead emphasis-large">72%<\/p>/);
  assert.match(html, /<p class="text emphasis-large">\$45bn<\/p>/);
  assert.match(html, /<p class="lead">body<\/p>/);
  assert.match(html, /\.site-main \.emphasis-large \{ font-size: 2\.5em; line-height: 1\.1; \}/);
  assert.doesNotMatch(one([{ kind: 'paragraph', text: 'body' }]).html, /emphasis-large/, 'the rule only when used');
});
check('checkMapping: text set on an image must stay on it; the source measure and card row must fit', () => {
  const h = { kind: 'heading', level: 'h2', text: 'H' };
  const im = (backdrop) => ({ kind: 'image', currentSrc: 'https://x.test/b.jpg', alt: '', backdrop });
  const card = (n) => [{ kind: 'image', currentSrc: `https://x.test/${n}.jpg`, alt: n }, { kind: 'heading', level: 'h3', text: n }, { kind: 'paragraph', text: 'p' }];
  const models = { t: { sections: [
    { slot: 's01', ordered: [im('panel'), h] },
    { slot: 's02', ordered: [h, ...card('a'), { ...im('bare') }, h, ...card('c')] },
    { slot: 's03', ordered: [h, { kind: 'paragraph', text: 'p' }], measure: 1200 },
    { slot: 's04', ordered: [h, ...card('a'), ...card('b'), ...card('c'), ...card('d')], row: 4 },
  ] } };
  const slots = { s01: { layout: 'stack' }, s02: { layout: 'cards' }, s03: { layout: 'stack' }, s04: { layout: 'cards', width: 'wide', columns: 2 } };
  const errs = checkMapping({ pages: { t: { slots } } }, { models }).join('\n');
  assert.match(errs, /s01: the source sets its text on its image \(capture backdrop\), but layout "stack" stacks the image above the text — use media-band/);
  assert.match(errs, /s03: the source's content spans 1200px \(capture measure\), but width \(default narrow\) holds it to 550px — use width: wide/);
  assert.match(errs, /s04: the source sets 4 cards in a row \(capture row\), but the grid is 2 wide — use columns: 4/);
  const fixed = { s01: { layout: 'media-band' }, s02: { layout: 'cards overlay' }, s03: { layout: 'stack', width: 'wide' }, s04: { layout: 'cards', width: 'wide', columns: 4 } };
  assert.deepEqual(checkMapping({ pages: { t: { slots: fixed } } }, { models }), []);
});
check('split: the image takes the side the source gives it; checkMapping refuses split when the source image is not beside its text', () => {
  const img = (side) => ({ kind: 'image', currentSrc: 'https://cdn.example.test/i.png', alt: 'I', ...(side !== undefined ? { side } : {}) });
  const left = one([img('left'), { kind: 'paragraph', text: 'Copy' }], { layout: 'split' }).html;
  assert.match(left, /<div class="panel media-left"><img class="split-img"[^>]*><div class="flow"/);
  const right = one([img('right'), { kind: 'paragraph', text: 'Copy' }], { layout: 'split' }).html;
  assert.match(right, /<div class="panel"><div class="flow"[\s\S]*<\/div><img class="split-img"/);
  const models = { t: { sections: [{ slot: 's01', ordered: [{ kind: 'paragraph', text: 'Copy' }, img(null)] }, { slot: 's02', ordered: [img('left'), { kind: 'paragraph', text: 'B' }] }, { slot: 's03', ordered: [img(), { kind: 'paragraph', text: 'C' }] }] } };
  const errs = checkMapping({ pages: { t: { slots: { s01: { layout: 'split' }, s02: { layout: 'split' }, s03: { layout: 'split' } } } } }, { models });
  assert.deepEqual(errs.filter((e) => /beside/.test(e)), ['pages.t.slots.s01: layout split, but the source\'s image is not beside its text (capture side) — keep its place: stack, or cards for a card']);
});
check('mappingWarnings: a card (last image above a sub-heading and its text, under the section heading) outside cards warns; advisory only', () => {
  const img = (side) => ({ kind: 'image', currentSrc: 'https://cdn.example.test/c.png', alt: 'C', ...(side !== undefined ? { side } : {}) });
  const card = (side, sub = 'h4') => [{ kind: 'heading', level: 'h3', text: 'Follow-up' }, { kind: 'paragraph', text: 'Reassess.' }, img(side), { kind: 'heading', level: sub, text: 'Sheet' }, { kind: 'paragraph', text: 'Two pages.' }];
  const models = { t: { sections: [
    { slot: 's01', ordered: card(null) }, { slot: 's02', ordered: card(null) }, { slot: 's03', ordered: card('right') }, { slot: 's04', ordered: card() },
    { slot: 's05', ordered: card(null, 'h3') }, { slot: 's06', ordered: [img(null), { kind: 'heading', level: 'h2', text: 'Hero' }, { kind: 'paragraph', text: 'P' }] }, { slot: 's07', ordered: card(null) },
  ] } };
  const m = { pages: { t: { slots: { s01: { module: 'M8', layout: 'stack' }, s02: { module: 'M9', layout: 'cards' }, s03: { layout: 'split' }, s04: { layout: 'stack' }, s05: { layout: 'stack' }, s06: { layout: 'stack' }, s07: { module: 'M8' } } } } };
  const w = mappingWarnings(m, { models });
  assert.deepEqual(w.map((x) => x.split(':')[0]), ['pages.t.slots.s01', 'pages.t.slots.s07']);
  assert.match(w[0], /a card\? the source sets its last image above/); assert.match(w[0], /layout cards/);
  assert.equal(checkMapping(m, { models }).some((p) => /a card\?/.test(p)), false, 'a warning, never a --check problem');
});
check('checkMapping: a slot holding a source table must take the kit\'s table module', () => {
  const eds = donorModulesEds('| # | Module | EDS block |\n|---|---|---|\n| M4 | Text | default content |\n| M6 | Cards | cards |\n| M15 | Table | table |\n');
  const cell = (row, col) => ({ kind: 'paragraph', text: `r${row}c${col}`, cell: { table: 0, row, col } });
  const models = { t: { sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Doses' }, cell(0, 0), cell(0, 1)] }, { slot: 's02', ordered: [{ kind: 'paragraph', text: 'Plain' }] }] } };
  const m = (s01) => ({ pages: { t: { slots: { s01: { module: s01 }, s02: { module: 'M4' } } } } });
  const table = (errs) => errs.filter((e) => /authors a table/.test(e));
  assert.deepEqual(table(checkMapping(m('M4'), { models, eds })), ['pages.t.slots.s01.module: M4 is default content, but the source authors a table here — map it to the kit\'s table module (M15; mapping-brief.md § Content fit)']);
  assert.match(table(checkMapping(m('M6'), { models, eds }))[0], /M6 is the cards block/);
  assert.deepEqual(table(checkMapping(m('M15'), { models, eds })), []);
  assert.deepEqual(table(checkMapping({ ...m('M9'), blocks: { M9: 'table' } }, { models, eds })), [], 'mapping.json blocks can name a table module');
  assert.deepEqual(table(checkMapping(m('M4'), { models })), [], 'no donor-modules.md, no kit table to require');
  const teaser = { t: { sections: [{ slot: 's01', ordered: [{ kind: 'image', currentSrc: 'https://cdn.example.test/i.png', alt: 'I', side: 'right' }, { kind: 'heading', level: 'h2', text: 'Doses' }, cell(0, 0), cell(0, 1)] }, { slot: 's02', ordered: [{ kind: 'paragraph', text: 'Plain' }] }] } };
  const split = (mod, layout) => ({ pages: { t: { slots: { s01: { module: mod, layout }, s02: { module: 'M4' } } } } });
  assert.deepEqual(table(checkMapping(split('M6', 'split'), { models: teaser, eds })), [], 'a split teaser keeps its table below (split-below)');
  assert.equal(table(checkMapping(split('M6', 'cards'), { models: teaser, eds })).length, 1, 'no split, no split-below: the table needs the kit table');
});
check('split: the text starts level with the image, a closing button sits level with its bottom, the image goes first on mobile', () => {
  const { html } = one([{ kind: 'image', currentSrc: 'https://cdn.example.test/i.png', alt: 'I', side: 'right' }, { kind: 'paragraph', text: 'Copy' }], { layout: 'split' });
  assert.match(html, /\.layout-split \.panel \{ display: grid; grid-template-columns: var\(--split-columns, 1fr 1fr\); gap: [^;]+; align-items: start; \}/);
  assert.match(html, /\.layout-split \.flow:has\(> \.actions:last-child\) \{ align-self: stretch; display: flex; flex-direction: column; \}/);
  assert.match(html, /\.layout-split \.flow > \.actions:last-child \{ margin-top: auto; padding-top: 24px; \}/);
  assert.match(html, /@media \(max-width: 900px\) \{[^@]*\.site-main \.split-img \{ justify-self: stretch; width: 100%; order: -1; \}/);
});
check('split: a data table and what follows it go full width below the image and its text', () => {
  const cell = (row, col) => ({ table: 0, row, col });
  const img = { kind: 'image', currentSrc: 'https://cdn.example.test/i.png', alt: 'I', side: 'left' };
  const rest = [{ kind: 'heading', level: 'h3', text: 'AECOPD' }, { kind: 'paragraph', text: 'Copy' },
    { kind: 'paragraph', text: 'Initial', cell: cell(0, 0) }, { kind: 'paragraph', text: 'Mild', cell: cell(1, 0) }, { kind: 'paragraph', text: 'Source: GOLD' }];
  const left = one([img, ...rest], { layout: 'split' }).html;
  assert.match(left, /<div class="panel media-left"><img class="split-img"[^>]*><div class="flow" data-slot-body>\s*<h3 class="heading">AECOPD<\/h3>\s*<p class="lead">Copy<\/p>\s*<\/div><div class="split-below">\s*<table class="table">[\s\S]*<\/table>\s*<p class="lead">Source: GOLD<\/p>\s*<\/div><\/div><\/div>/);
  const right = one([{ ...img, side: 'right' }, ...rest], { layout: 'split' }).html;
  assert.match(right, /<p class="lead">Copy<\/p>\s*<\/div><div class="split-below">[\s\S]*<\/table>[\s\S]*<\/div><img class="split-img"[^>]*><\/div><\/div>/);
  assert.match(left, /\.layout-split \.split-below \{ grid-column: 1 \/ -1; grid-row: 2; \}/);
  assert.match(left, /@media \(max-width: 900px\) \{[^@]*\.site-main \.layout-split \.split-below \{ grid-row: auto; order: 1; \}/);
});
check('slotParts: the components from an image to its level text are a media part, the rest flow; null without both', () => {
  assert.deepEqual(slotParts([0, 1, 2, 3, 3, 4, 5], [[3, 3]]), [{ kind: 'flow', range: [0, 3] }, { kind: 'media', range: [3, 5] }, { kind: 'flow', range: [5, 7] }]);
  assert.deepEqual(slotParts([0, 1, -1, 2], [[1, 1]]), [{ kind: 'flow', range: [0, 1] }, { kind: 'media', range: [1, 3] }, { kind: 'flow', range: [3, 4] }], '-1 joins the node before it');
  assert.deepEqual(slotParts([0, 1, 2], [[0, 1], [1, 2]]), null, 'overlapping spans merge into one media part covering all');
  assert.deepEqual(slotParts([0, 1, 2, 3], [[0, 0], [2, 2]]).map((p) => p.kind), ['media', 'flow', 'media', 'flow'], 'separate spans are separate pairs');
  assert.deepEqual(slotParts([0, 1], [[1, 1]]), [{ kind: 'flow', range: [0, 1] }, { kind: 'media', range: [1, 2] }]);
});
check('split with parts: only the media part is beside the image; flow before heads the split, flow after goes below, full width', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Breast cancer' }, { kind: 'paragraph', text: 'Intro' },
    { kind: 'image', currentSrc: 'https://cdn.example.test/s.png', alt: 'S', side: 'right' }, { kind: 'heading', level: 'h4', text: 'Symptoms' }, { kind: 'paragraph', text: 'Lumps' },
    { kind: 'heading', level: 'h3', text: 'Risk Factors' }, { kind: 'image', currentSrc: 'https://cdn.example.test/r.png', alt: 'R' }, { kind: 'paragraph', text: 'Age' }];
  const render1 = (parts) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, parts }] }, tokens, mapping: { pages: { t: { slots: { s01: { layout: 'split' } } } } }, now: 'x' });
  const { html, warnings } = render1([{ kind: 'flow', range: [0, 2] }, { kind: 'media', range: [2, 5] }, { kind: 'flow', range: [5, 8] }]);
  assert.match(html, /<div class="split-head">\s*<h2 class="heading">Breast cancer<\/h2>\s*<p class="lead">Intro<\/p>\s*<\/div>/);
  assert.match(html, /<div class="flow" data-slot-body>\s*<h4 class="heading">Symptoms<\/h4>\s*<p class="lead">Lumps<\/p>\s*<\/div><div class="split-below">\s*<h3 class="heading">Risk Factors<\/h3>\s*<figure class="media"><img src="https:\/\/cdn\.example\.test\/r\.png"[^>]*><\/figure>\s*<p class="lead">Age<\/p>\s*<\/div><img class="split-img"[^>]*s\.png/);
  assert.deepEqual(warnings.filter((w) => /pairs/.test(w)), []);
  const two = render1([{ kind: 'media', range: [0, 5] }, { kind: 'flow', range: [5, 6] }, { kind: 'media', range: [6, 8] }]);
  assert.deepEqual(two.warnings.filter((w) => /pairs/.test(w)), ['s01: split, but the source has 2 image-and-text pairs in this slot — only the first is beside its text; split the slot in the mapping']);
});
check('split: a linked image (a link whose only content is the image) is the split\'s picture, beside the text, and keeps its link', () => {
  const { html } = one([{ kind: 'heading', level: 'h2', text: 'Our pipeline' }, { kind: 'paragraph', text: 'We aim.' },
    { kind: 'cta', text: '', absHref: 'https://example.test/pipe', anchor: 'pipe', children: [{ kind: 'image', currentSrc: 'https://cdn.example.test/p.png', alt: 'Pipeline', side: 'right' }] }], { layout: 'split' });
  assert.match(html, /<p class="lead">We aim\.<\/p>\s*<\/div><a id="pipe" class="split-img" href="https:\/\/example\.test\/pipe"><img src="https:\/\/cdn\.example\.test\/p\.png"[^>]* alt="Pipeline"><\/a><\/div>/);
  assert.doesNotMatch(html, /<figure class="media"/);
  assert.match(html, /\.site-main a\.split-img > img \{ display: block; max-width: 100%; max-height: 520px; \}/);
});
check('cards with no repeating run: the last image above its text and what follows it is one card, the text before it stays the intro', () => {
  const { html, warnings } = one([
    { kind: 'heading', level: 'h3', text: 'Follow-up' }, { kind: 'paragraph', text: 'Reassess.' },
    { kind: 'image', currentSrc: 'https://cdn.example.test/c.png', alt: 'Sheet' }, { kind: 'heading', level: 'h4', text: 'Sheet' }, { kind: 'cta', text: 'DE', absHref: 'https://example.test/de' },
  ], { layout: 'cards' });
  assert.match(html, /<h3 class="heading">Follow-up<\/h3>\s*<p class="lead">Reassess\.<\/p>\s*<div class="cards" style="--cards-columns: 3"><div class="card"><figure class="media"><img[^>]*><\/figure>/);
  assert.ok(!warnings.some((w) => /no repeating run/.test(w)), warnings.join('\n'));
});
check('an inline image figure keeps the column width: no browser-default side margin', () => {
  assert.match(render(base).html, /\.site-main \.media \{ margin: 0 0 16px; \}/);
});
check('cards: a leading card image fills the card width and bleeds to its edges, by the card padding per side', () => {
  const plain = render(base).html;
  assert.match(plain, /\.site-main \.card \.media \{ margin: 0 0 16px; \}/);
  assert.match(plain, /\.site-main \.card \.media img \{ display: block; width: 100%; max-height: none; \}/);
  assert.match(plain, /\.site-main \.card:has\(> \.media:first-child\) \{ overflow: hidden; \}/);
  assert.match(plain, /\.site-main \.card > \.media:first-child \{ margin: -40px -40px 24px; \}/);
  assert.match(plain, /@media \(max-width: 640px\) \{[^@]*\.site-main \.card \{ padding: 24px; \}\s*\.site-main \.card > \.media:first-child \{ margin: -24px -24px 24px; \}/);
  const pad = (padding) => render({ ...base, tokens: { ...tokens, cards: { primary: { padding } } } }).html;
  const one = pad('32px');
  assert.match(one, /\.site-main \.card > \.media:first-child \{ margin: calc\(-1 \* var\(--card-padding\)\) calc\(-1 \* var\(--card-padding\)\) 24px; \}/);
  assert.doesNotMatch(one, /\.site-main \.card \{ padding: 24px; \}/);
  assert.match(pad('16px 24px'), /\.site-main \.card > \.media:first-child \{ margin: -16px -24px 24px -24px; \}/);
  assert.doesNotMatch(pad('calc(1rem + 4px)'), /\.card > \.media:first-child \{ margin/);
});
check('cards: a list before the card stays one list, not card items', () => {
  const li = (text) => ({ kind: 'listItem', text });
  const { html } = one([
    { kind: 'heading', level: 'h3', text: 'Follow-up' }, { kind: 'paragraph', text: 'Reassess.' }, { kind: 'paragraph', text: 'This includes:' },
    li('a'), li('b'), li('c'), li('d'), { kind: 'paragraph', text: 'Link to the sheet' },
    { kind: 'image', currentSrc: 'https://cdn.example.test/c.png', alt: 'Sheet' }, { kind: 'heading', level: 'h4', text: 'Sheet' }, { kind: 'paragraph', text: 'Two pages.' },
  ], { layout: 'cards' });
  assert.match(html, /<ul class="list"><li>a<\/li><li>b<\/li><li>c<\/li><li>d<\/li><\/ul>/);
  assert.match(html, /<div class="cards" style="--cards-columns: \d+"><div class="card"><figure class="media"><img[^>]*><\/figure>\s*<h4 class="heading">Sheet<\/h4>/);
});
check('donor-conditional CSS: h2-h4 sizes and the label pill only when the tokens carry them; footerTone', () => {
  assert.doesNotMatch(render(base).html, /h3\.heading|var\(--radii-label\)/);
  const t2 = structuredClone(tokens); t2.type.h3 = { fontSize: '30px' }; t2.radii = { label: '7px' };
  const { html } = render({ ...base, tokens: t2, mapping: { ...mapping, chrome: { footerTone: 'dark' } } });
  assert.match(html, /\.site-main h3\.heading \{ font-size: var\(--type-h3-font-size\);/);
  assert.match(html, /border-radius: var\(--radii-label\)/);
  assert.match(html, /<footer class="site-footer tone-dark" data-canon="footer">/);
});
check('required marker: inherits the label weight unless the donor has a type.required role', () => {
  assert.match(render(base).html, /\.site-main \.req \{[^}]*font-weight: inherit;/);
  const t2 = structuredClone(tokens); t2.type.required = { fontWeight: '400' };
  assert.match(render({ ...base, tokens: t2 }).html, /\.site-main \.req \{[^}]*font-weight: var\(--type-required-font-weight\);/);
});
check('an image inside a link is kept inline (icon), alongside the link text', () => {
  const ordered = [{ kind: 'cta', text: 'More', absHref: 'https://example.test/m', children: [
    { kind: 'image', currentSrc: 'https://cdn.example.test/arrow.svg', alt: 'arrow' }, { kind: 'text', text: 'More', sep: '' }] }];
  const { html, images } = render({ ...base, model: { metadata: {}, sections: [{ slot: 's01', ordered }] } });
  assert.match(html, /<a class="link" href="https:\/\/example\.test\/m"><img class="icon" src="https:\/\/cdn\.example\.test\/arrow\.svg" alt="arrow">More<\/a>/);
  assert.deepEqual(images, ['https://cdn.example.test/arrow.svg']);
});
check('text inside a button (inButton, e.g. an sr-only label of an icon button) renders as the slot button', () => {
  const ordered = [{ kind: 'text', text: 'Search', parentTag: 'span', parentClass: 'sr-only', inButton: true }];
  assert.match(render({ ...base, model: { metadata: {}, sections: [{ slot: 's01', ordered }] } }).html, /<button class="btn" type="submit">Search<\/button>/);
});
check('localSubpath: host + path under img/, query hashed into the name, unsafe characters folded, extension from content type', () => {
  assert.match(localSubpath('https://cdn.example.test/a/b.png?v=1'), /^img\/cdn\.example\.test\/a\/b-[0-9a-f]{8}\.png$/);
  assert.equal(localSubpath('https://cdn.example.test/a/b.png'), 'img/cdn.example.test/a/b.png');
  const p1 = localSubpath('https://site.test/_image?href=%2Fa.svg&w=34', 'image/svg+xml');
  const p2 = localSubpath('https://site.test/_image?href=%2Fb.svg&w=34', 'image/svg+xml');
  assert.notEqual(p1, p2); assert.match(p1, /^img\/site\.test\/_image-[0-9a-f]{8}\.svg$/);
  assert.equal(localSubpath('https://site.test/_image?href=%2Fa.svg&w=34', 'image/svg+xml'), p1);
  assert.equal(localSubpath('https://cdn.example.test/x%20y/img', 'image/webp'), 'img/cdn.example.test/x-y/img.webp');
  assert.equal(localSubpath('https://cdn.example.test/'), 'img/cdn.example.test/index');
});
check('--help in an empty cwd: exit 0, usage on stdout; no slug: exit 2', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'sr-'));
  const h = spawnSync(process.execPath, [SCRIPT, '--help'], { cwd, encoding: 'utf8' });
  assert.equal(h.status, 0); assert.match(h.stdout, /^usage: node stream-render\.mjs/);
  assert.equal(spawnSync(process.execPath, [SCRIPT], { cwd, encoding: 'utf8' }).status, 2);
  const m = spawnSync(process.execPath, [SCRIPT, 'login'], { cwd, encoding: 'utf8' });
  assert.equal(m.status, 2); assert.match(m.stderr, /missing mapping\.json/);
});
check('rendersButton / modelHasButton: button ctas, submit controls, text in a <button>; links are not', () => {
  assert.ok(rendersButton({ kind: 'cta', classes: 'btn btn-lg', text: 'Go' }));
  assert.ok(rendersButton({ kind: 'cta', classes: 'bg-green px-5 py-2.5 rounded-lg', buttonLike: true, text: 'Get Started' }));
  assert.ok(!rendersButton({ kind: 'cta', classes: 'link', text: 'Read more' }));
  assert.ok(rendersButton({ kind: 'formControl', inputType: 'submit' }));
  assert.ok(!rendersButton({ kind: 'formControl', inputType: 'email' }));
  assert.ok(rendersButton({ kind: 'text', parentTag: 'span', inButton: true, text: 'Search' }));
  assert.ok(!rendersButton({ kind: 'text', parentTag: 'span', text: 'x' }));
  assert.equal(modelHasButton({ sections: [{ ordered: [{ kind: 'heading' }, { kind: 'cta', classes: '' }] }] }), false);
  assert.equal(modelHasButton({ sections: [{ ordered: [{ kind: 'heading' }] }, { ordered: [{ kind: 'formControl', inputType: 'button' }] }] }), true);
  assert.equal(modelHasButton(null), false);
});
check('captureSmells: all-whole scopes and card-grid mega-slots are notes; a wrapper mega-slot and an h1 outside a normal scope warn', () => {
  const card = [{ kind: 'heading', level: 'h3', text: 'a' }, { kind: 'paragraph', text: 'b' }];
  const grid = { slot: 's02', visibleText: 'x'.repeat(80), ordered: [{ kind: 'heading', level: 'h2', text: 'T' }, ...card, ...card, ...card, ...card] };
  const small = (slot) => ({ slot, visibleText: 'y'.repeat(10), ordered: [{ kind: 'paragraph', text: 'p' }] });
  const base = { visibleTextNormalized: 'z'.repeat(100), coverage: { h1InScope: true }, scope: [{ sel: 'main', whole: false }] };
  let r = captureSmells({ ...base, sections: [small('s01'), grid, small('s03')] });
  assert.deepEqual(r.warnings, []); assert.match(r.notes[0], /s02 .*repeating run \(4 items\)/);
  const wrapper = { ...grid, ordered: [{ kind: 'heading', level: 'h2' }, { kind: 'paragraph' }, { kind: 'image' }, { kind: 'listItem' }, { kind: 'cta' }] };
  r = captureSmells({ ...base, sections: [small('s01'), wrapper, small('s03')] });
  assert.match(r.warnings[0], /wrapper-scope smell/);
  r = captureSmells({ ...base, sections: [small('s01')], coverage: { h1InScope: false } });
  assert.equal(r.warnings.length, 2);
  r = captureSmells({ ...base, scope: [{ sel: '.nav', whole: true }, { sel: '.footer', whole: true }], sections: [small('s01')], coverage: { h1InScope: false } });
  assert.deepEqual(r.warnings, []); assert.equal(r.notes.length, 2);
});

check('contrast: WCAG ratio; a low-contrast accent stays an underline, never link or required-marker text', () => {
  assert.equal(Math.round(contrast('#000', '#fff')), 21);
  assert.equal(contrast('rgb(255, 0, 0)', 'nope'), null);
  assert.ok(contrast('rgb(185, 255, 102)', 'rgb(255, 255, 255)') < 1.5);
  const sheet = (accent) => ({ palette: { pageBg: '#ffffff', bodyFg: '#000000', accent } });
  const mk = (accent) => render({ slug: 'p', tokens: sheet(accent), mapping: { pages: { p: { sections: {} } } }, model: { sections: [{ slot: 's01', ordered: [{ kind: 'paragraph', text: 'x' }] }] } }).html;
  assert.match(mk('#b9ff66'), /\.link \{ color: inherit;[^}]*text-decoration-color: var\(--palette-accent\)/);
  assert.match(mk('#b9ff66'), /\.req \{ color: inherit; font-weight: inherit; \}/);
  assert.match(mk('#1a4d8f'), /\.link \{ color: var\(--palette-accent\)/);
});
const withTokens = (extra, ordered, slot = {}) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens: { ...tokens, ...extra(tokens) }, mapping: { pages: { t: { slots: { s01: slot } } } }, now: 'x' });
check('link tokens: palette.linkFg colours links, linkHoverFg on hover, focusRing a visible focus ring; dark grounds keep their text colour', () => {
  const { html } = withTokens((t) => ({ palette: { ...t.palette, linkFg: '#4f5555', linkHoverFg: '#d0006f', focusRing: '#830051' } }), [{ kind: 'paragraph', text: 'x' }]);
  assert.match(html, /\.link \{ color: var\(--palette-link-fg\); text-decoration: underline; \}/);
  assert.match(html, /\.link:hover \{ color: var\(--palette-link-hover-fg\); \}/);
  assert.match(html, /\.link:focus-visible \{ outline: 2px solid var\(--palette-focus-ring\); outline-offset: 2px; border-radius: 4px; \}/);
  assert.match(html, /\.site-main :is\(\.tone-dark, \.layout-overlay\) \.link \{ color: inherit; \}/);
  assert.doesNotMatch(one([{ kind: 'paragraph', text: 'x' }]).html, /link-fg|\.link:hover|\.link:focus-visible/, 'no link tokens: the accent rule stands alone');
});
check('a run of in-page anchor links (#id) is a page nav: one row of bold links, a column on mobile', () => {
  const nav = ['Definition', 'Symptoms', 'FAQ'].map((t) => ({ kind: 'listItem', text: t, children: [{ kind: 'cta', text: t, href: `#${t.toLowerCase()}`, absHref: `https://x.test/p#${t.toLowerCase()}` }] }));
  const { html } = one(nav);
  assert.match(html, /<ul class="list page-nav"><li><a class="link" href="#definition">Definition<\/a><\/li><li>/, 'an in-page link stays on the page');
  assert.match(html, /\.site-main \.page-nav \{ display: flex; flex-wrap: wrap; gap: 8px 32px; padding: 0; list-style: none; \}/);
  assert.match(html, /\.site-main \.page-nav \.link \{ font-weight: 700; \}/);
  assert.match(html.slice(html.lastIndexOf('@media (max-width: 640px)')), /\.site-main \.page-nav \{ flex-direction: column; \}/);
  assert.doesNotMatch(one([nav[0], { kind: 'listItem', text: 'Plain' }]).html, /page-nav/, 'a list with a plain item stays a list');
  assert.doesNotMatch(one([nav[0]]).html, /page-nav/, 'one anchor is a link, not a nav');
});
check('a "#top" link is back to top: right-aligned, bold, an up chevron after its text', () => {
  const top = { kind: 'cta', text: 'Back to top', href: '#top', absHref: 'https://x.test/p#top' };
  const want = /<p class="back-to-top"><a class="link" href="#top">Back to top<span class="glyph glyph-up" aria-hidden="true"><\/span><\/a><\/p>/;
  const { html } = one([{ kind: 'paragraph', text: 'Back to top', children: [top] }]);
  assert.match(html, want);
  assert.match(one([top]).html, want, 'a bare #top link too');
  assert.match(html, /\.site-main \.back-to-top \{ text-align: right; \}/);
  assert.match(html, /\.site-main \.back-to-top \.link \{ display: inline-flex; align-items: center; gap: 4px; font-weight: 700; color: var\(--palette-accent\); \}/);
  assert.doesNotMatch(one([{ kind: 'paragraph', text: 'x', children: [{ kind: 'cta', text: 'x', href: '#faq' }] }]).html, /back-to-top/);
});
check('an in-page link target: the node carrying its anchor takes the id, escaped', () => {
  const { html } = one([{ kind: 'cta', text: 'FAQ', href: '#faq', absHref: 'https://x.test/p#faq' }, { kind: 'heading', level: 'h2', text: 'FAQ', anchor: 'faq' }, { kind: 'paragraph', text: 'Q', anchor: 'q"1' }]);
  assert.match(html, /href="#faq"/); assert.match(html, /<h2 id="faq"[ >]/); assert.match(html, /<p id="q&quot;1"[ >]/);
});
check('an in-page link target inside a run: each consumed node\'s anchor on its own element (li, cell, logo, label), else the run\'s wrapper; a band image keeps its own', () => {
  const ids = (html) => [...html.matchAll(/\sid="([^"]+)"/g)].map((x) => x[1]).filter((x) => !/^f\d+$/.test(x));
  const li = one([{ kind: 'listItem', text: 'A', anchor: 'a' }, { kind: 'listItem', text: 'B', anchor: 'b' }, { kind: 'paragraph', text: 'P' }]).html;
  assert.match(li, /<ul class="list"><li id="a">A<\/li><li id="b">B<\/li><\/ul>/); assert.match(li, /<p class="lead">P<\/p>/);
  const c = (row, col, text, anchor) => ({ kind: 'paragraph', text, anchor, cell: { table: 0, row, col } });
  const tb = one([c(0, 0, 'H', 't1'), c(0, 1, 'I'), c(1, 0, 'x'), c(1, 1, 'y', 't4')]).html;
  assert.match(tb, /<table class="table">/); assert.match(tb, /<p id="t1" class="lead">H<\/p>/); assert.match(tb, /<p id="t4" class="lead">y<\/p>/);
  assert.deepEqual(ids(tb), ['t1', 't4']);
  const logos = one(['a', 'b', 'c'].map((n) => ({ kind: 'image', currentSrc: `https://cdn.example.test/${n}.svg`, alt: n, anchor: `l${n}` }))).html;
  assert.match(logos, /<div class="logos"><img id="la" /); assert.match(logos, /<img id="lc" /); assert.deepEqual(ids(logos), ['la', 'lb', 'lc']);
  const check = one([{ kind: 'formControl', control: 'input', inputType: 'checkbox', anchor: 'cb' }, { kind: 'text', text: 'Agree', anchor: 'ag' }]).html;
  assert.match(check, /<div id="cb" class="check">/); assert.match(check, /<label id="ag" for="f\d+">Agree<\/label>/);
  const field = one([{ kind: 'text', text: 'Email', parentTag: 'label', anchor: 'el' }, { kind: 'formControl', control: 'input', inputType: 'email', anchor: 'ec' }]).html;
  assert.match(field, /<div id="ec" class="field"><label id="el" for="f\d+">/);
  const band = one([{ kind: 'image', src: 'https://x.test/h.jpg', alt: 'H', anchor: 'hero' }, { kind: 'heading', level: 'h1', text: 'COPD' }], { layout: 'media-band' }).html;
  assert.match(band, /<img id="hero" class="band-img"/); assert.match(band, /<h1 class="heading">COPD<\/h1>/); assert.deepEqual(ids(band).filter((x) => x === 'hero'), ['hero']);
});
check('an in-page link points at the heading id EDS generates (DA drops authored ids): the anchored heading, else the one before it', () => {
  const cta = (t, h) => ({ kind: 'cta', text: t, href: h, absHref: `https://x.test/p${h}` });
  const { html } = one([cta('A', '#faq'), cta('B', '#q1'), cta('C', '#lead'), cta('Top', '#top'), cta('D', '#gone'),
    { kind: 'paragraph', text: 'Intro', anchor: 'lead' },
    { kind: 'heading', level: 'h2', text: 'COPD® Therapie – 2024', anchor: 'faq' }, { kind: 'paragraph', text: 'Q', anchor: 'q1' },
    { kind: 'heading', level: 'h2', text: 'Über uns & mehr!' }, { kind: 'heading', level: 'h3', text: 'COPD® Therapie – 2024' }]);
  const main = html.slice(html.indexOf('<main'));
  assert.match(main, /href="#copd-therapie--2024">A</); assert.match(main, /href="#copd-therapie--2024">B</, 'a paragraph target: the heading before it');
  assert.match(main, /href="#copd-therapie--2024">C</, 'no heading before it: the next one');
  assert.match(main, /href="#top"/); assert.match(main, /href="#gone"/, 'no target on the page: left for the deployed gate');
  assert.match(main, /<h2 id="copd-therapie--2024"[ >]/); assert.doesNotMatch(main, /id="faq"/);
  assert.match(main, /<h2[^>]*>Über uns &amp; mehr!<\/h2>/); assert.doesNotMatch(main, /<h3 id=/, 'only a target heading takes an id');
  const dup = one([cta('X', '#second'), { kind: 'heading', level: 'h2', text: 'Info' }, { kind: 'heading', level: 'h2', text: 'Info', anchor: 'second' }]).html;
  assert.match(dup, /href="#info-1"/); assert.match(dup, /<h2 id="info-1"[ >]/);
});
check('table spans: colspan and rowspan carried over; the positions they cover are not padded', () => {
  const c = (row, col, text, x = {}) => ({ kind: 'paragraph', text, cell: { table: 0, row, col, ...x } });
  const { html } = one([c(0, 0, 'Stage', { header: true, colspan: 2 }), c(0, 2, 'FEV1', { header: true }), c(1, 0, 'GOLD', { rowspan: 2 }), c(1, 1, '1'), c(1, 2, '≥80'), c(2, 1, '2'), c(2, 2, '50–79')]);
  assert.match(html, /<tr><th colspan="2"><p class="lead">Stage<\/p><\/th><th><p class="lead">FEV1<\/p><\/th><\/tr>/);
  assert.match(html, /<tr><td rowspan="2"><p class="lead">GOLD<\/p><\/td><td><p class="lead">1<\/p><\/td><td><p class="lead">≥80<\/p><\/td><\/tr>/);
  assert.match(html, /<tr><td><p class="lead">2<\/p><\/td><td><p class="lead">50–79<\/p><\/td><\/tr><\/table>/, 'the row under a rowspan has no pad cell');
});
check('a table row short of cells is filled to the widest row; cell padding and size take the donor tokens', () => {
  const c = (row, col, text, header) => ({ kind: 'paragraph', text, cell: { table: 0, row, col, ...(header ? { header: true } : {}) } });
  const ordered = [c(0, 0, 'Group', true), c(0, 1, 'Initial', true), c(1, 0, 'A'), c(1, 1, 'LAMA'), c(1, 2, 'More'), c(2, 0, 'B')];
  const { html } = withTokens((t) => ({ layout: { tableCellPadding: '16px' }, type: { ...t.type, table: { fontSize: '14px', lineHeight: '21px' } } }), ordered);
  assert.match(html, /<tr><th><p class="lead">Group<\/p><\/th><th><p class="lead">Initial<\/p><\/th><th><\/th><\/tr>/);
  assert.match(html, /<tr><td><p class="lead">B<\/p><\/td><td><\/td><td><\/td><\/tr>/);
  assert.match(html, /\.site-main \.table :is\(th, td\) \{[^}]*padding: var\(--layout-table-cell-padding\);/);
  assert.match(html, /\.site-main \.table :is\(th, td\) \{ font-size: var\(--type-table-font-size\); line-height: var\(--type-table-line-height\); \}/);
  assert.match(one(ordered).html, /\.site-main \.table :is\(th, td\) \{[^}]*padding: 8px 12px;/);
});
check('split: headings before its image span both columns above the image and its text', () => {
  const img = { kind: 'image', currentSrc: 'https://cdn.example.test/i.png', alt: 'I', side: 'right' };
  const { html } = one([{ kind: 'heading', level: 'h2', text: 'Exacerbations' }, img, { kind: 'paragraph', text: 'Copy' }], { layout: 'split' });
  assert.match(html, /<div class="panel"><div class="split-head"><h2 class="heading">Exacerbations<\/h2><\/div><div class="flow" data-slot-body>\s*<p class="lead">Copy<\/p>\s*<\/div><img class="split-img"/);
  assert.match(html, /\.site-main \.layout-split \.split-head \{ grid-column: 1 \/ -1; \}/);
  assert.match(html, /\.site-main \.layout-split \.split-head ~ \.split-below \{ grid-row: 3; \}/);
  assert.match(html, /@media \(max-width: 900px\) \{[^@]*\.site-main \.layout-split \.split-head \{ order: -2; \}/);
  assert.doesNotMatch(one([{ kind: 'heading', level: 'h2', text: 'T' }, { kind: 'paragraph', text: 'P' }, img], { layout: 'split' }).html, /split-head/, 'copy before the image: no head');
  assert.doesNotMatch(one([{ kind: 'heading', level: 'h2', text: 'T' }, img], { layout: 'stack' }).html, /split-head/);
});
check('small print (capture small): a smaller paragraph, and a list whose items are all small', () => {
  const ordered = [{ kind: 'paragraph', text: 'References:', small: true }, { kind: 'listItem', text: 'A', small: true }, { kind: 'listItem', text: 'B', small: true }, { kind: 'paragraph', text: 'Body' }];
  const { html } = withTokens((t) => ({ type: { ...t.type, small: { fontSize: '12px', lineHeight: '20px' } } }), ordered);
  assert.match(html, /<p class="lead small">References:<\/p>/);
  assert.match(html, /<ul class="list small"><li>A<\/li><li>B<\/li><\/ul>/);
  assert.match(html, /<p class="lead">Body<\/p>/);
  assert.match(html, /\.site-main \.small \{ font-size: var\(--type-small-font-size\); line-height: var\(--type-small-line-height\); \}/);
  assert.match(one(ordered).html, /\.site-main \.small \{ font-size: 0\.75em; line-height: 1\.5; \}/);
  assert.doesNotMatch(one([{ kind: 'paragraph', text: 'x' }]).html, /\.small/);
});

check('0.36.1 chrome: a link with only sr-only text is the utility bar; a footer with headings is laid out in zones', () => {
  const header = { slot: 'h1', images: [{ currentSrc: 'https://example.test/crest.svg', alt: 'Crest' }], ctas: [],
    ordered: [
      { kind: 'image', currentSrc: 'https://example.test/crest.svg' },
      { kind: 'cta', text: 'NSW Government', absHref: 'https://example.test/gov', children: [{ kind: 'text', text: 'NSW Government', parentClass: 'sr-only' }] },
      { kind: 'listItem', text: 'About', children: [{ kind: 'cta', text: 'About', absHref: 'https://example.test/about' }] },
    ] };
  const footer = { slot: 'f1', images: [], paragraphs: [], ctas: [], iconLinks: [{ label: 'Facebook', absHref: 'https://example.test/fb' }],
    ordered: [
      { kind: 'heading', level: 'h2', text: 'Hill School' },
      { kind: 'paragraph', text: 'We acknowledge the land.' },
      { kind: 'heading', level: 'h3', text: 'Contact' },
      { kind: 'listItem', text: '1 Hill St' }, { kind: 'listItem', text: '02 1234' },
      { kind: 'heading', level: 'h3', text: 'Follow us' },
    ] };
  const { html } = render({ ...base, chromeModel: { sections: [header, footer] }, mapping: { ...mapping, chrome: { header: ['h1'], footer: ['f1'] } } });
  assert.match(html, /<div class="utility-bar"><div class="container"><a href="https:\/\/example\.test\/gov">NSW Government<\/a><\/div><\/div><div class="chrome-row/);
  assert.doesNotMatch(html.match(/<div class="nav-actions">[\s\S]*?<\/div>/)[0], /NSW Government/);
  assert.match(html, /<div class="footer-brand"><p class="footer-name">Hill School<\/p><p class="footer-prose">We acknowledge the land\.<\/p><\/div>/);
  assert.match(html, /<div class="footer-col"><p class="footer-col-title">Contact<\/p><ul><li>1 Hill St<\/li><li>02 1234<\/li><\/ul><\/div>/);
  assert.match(html, /<div class="footer-social"><p class="footer-social-label">Follow us<\/p><ul class="icon-links"><li><a href="https:\/\/example\.test\/fb" aria-label="Facebook">Facebook<\/a><\/li><\/ul><\/div>/);
});
const BRANDED = { sections: [{
  slot: 'h1', images: [{ currentSrc: 'https://example.test/logo.svg', alt: 'Logo' }], ctas: [],
  ordered: [
    { kind: 'image', currentSrc: 'https://example.test/logo.svg' },
    { kind: 'listItem', text: 'About', children: [{ kind: 'cta', text: 'About', absHref: 'https://example.test/about' }] },
    { kind: 'listItem', text: 'Contact', children: [{ kind: 'cta', text: 'Contact', absHref: 'https://example.test/contact' }] },
  ],
}, {
  slot: 'f1', images: [], paragraphs: [], ctas: [],
  ordered: [
    { kind: 'heading', level: 'h2', text: 'Hill School' },
    { kind: 'heading', level: 'h3', text: 'Contact' },
    { kind: 'listItem', text: '1 Hill St' },
    { kind: 'cta', text: 'Privacy', absHref: 'https://example.test/privacy' },
    { kind: 'cta', text: 'Terms', absHref: 'https://example.test/terms', children: [{ kind: 'text', text: 'Terms' }] },
  ],
}] };
const brandedHtml = () => render({ ...base, chromeModel: BRANDED, mapping: { ...mapping, chrome: { header: ['h1'], footer: ['f1'] } } }).html;
check('mobile menu toggle: aria-expanded/aria-controls on the toggle, the nav it controls, the page script and the open-state CSS', () => {
  const html = brandedHtml();
  assert.match(html, /<button class="icon-btn nav-toggle" type="button" aria-label="Menu" aria-expanded="false" aria-controls="site-nav">/);
  assert.match(html, /<nav id="site-nav">/);
  assert.match(html, /<script>document\.addEventListener\('click', \(e\) => \{ const b = e\.target\.closest\('\.nav-toggle'\)/);
  assert.match(html, /\.site-header\.nav-open nav \{ display: flex;/);
  const plain = render(base).html;
  assert.doesNotMatch(plain, /nav-toggle"|closest\('\.nav-toggle'\)/);
});
check('zoned footer: a top-level link keeps its destination (text-only and text-children CTAs)', () => {
  const html = brandedHtml();
  assert.match(html, /<li><a href="https:\/\/example\.test\/privacy">Privacy<\/a><\/li>/);
  assert.match(html, /<li><a href="https:\/\/example\.test\/terms">Terms<\/a><\/li>/);
});
check('0.36.1 main: an icon-font word is a glyph without the flag; a ledgered embed keeps its space after its section', () => {
  const ordered = [
    { kind: 'heading', level: 'h2', text: 'Find us' },
    { kind: 'paragraph', text: 'Visit', children: [{ kind: 'text', text: 'Visit' }, { kind: 'text', text: 'east', parentClass: 'material-icons', sep: ' ' }] },
  ];
  const ledger = [{ what: 'map embed under "Find us"', why: 'dynamics disposition: embed' }];
  const { html } = render({ ...base, slug: 'login', model: { _provenance: { normalize: { ledger } }, sections: [{ slot: 's01', ordered }] } });
  assert.match(html, /<span class="glyph glyph-[a-z-]+" aria-hidden="true">east<\/span>/);
  assert.match(html, /<div class="embed-placeholder" aria-hidden="true"><\/div>/);
  const plain = render({ ...base, slug: 'login', model: { sections: [{ slot: 's01', ordered }] } }).html;
  assert.doesNotMatch(plain, /<div class="embed-placeholder"/);
});


// ---- mapping.json --check (reference/mapping-json.md) ----
const chromeM = { sections: [{ slot: 'h1', ordered: [] }, { slot: 'f1', ordered: [] }] };
const goodMapping = {
  $schema: 'stardust:reskin-mapping', _note: 'annotations are allowed',
  chrome: { model: 'stardust/reskin/content-model/_chrome', header: ['h1'], footer: ['f1'], footerTone: 'dark', navAlign: 'center' },
  pages: { login: { template: 'login', slots: { s01: { module: 'M2', layout: 'split cards', width: 'wide', tone: 'accent', columns: 3, heading: 'h3', inset: '80px', split: '531px 1fr' } } } },
};
check('checkMapping: a valid mapping (every key, annotations) has no problems', () => {
  assert.deepEqual(checkMapping(goodMapping, { models: { login: model }, chromeModel: chromeM, slugs: ['login'] }), []);
  assert.deepEqual(checkMapping(mapping, { models: { login: model } }), []);
});
check('checkMapping: --check allows every mapping key the renderer and --deploy-map read (no documented key rejected)', () => {
  const reads = { top: new Set(), chrome: new Set(), page: new Set(), slot: new Set() };
  const track = (o, set) => new Proxy(o, { get(t, k, r) { if (typeof k === 'string') set.add(k); return Reflect.get(t, k, r); } });
  const m = structuredClone(goodMapping); m.blocks = { M2: 'hero' };
  const slots = Object.fromEntries(Object.entries(m.pages.login.slots).map(([id, s]) => [id, track(s, reads.slot)]));
  const mapped = track({ ...m, chrome: track(m.chrome, reads.chrome), pages: { login: track({ ...m.pages.login, slots }, reads.page) } }, reads.top);
  render({ ...base, mapping: mapped, chromeModel: { sections: chromeM.sections.map((x) => ({ ...x, ctas: [], images: [], ordered: [{ kind: 'text', text: 'Chrome' }] })) } });
  deployMap(mapped, 'login', model);
  const S = MAPPING_SCHEMA; const ok = (k, allowed) => allowed.includes(k) || /^[_$]/.test(k) || k === 'toJSON';
  for (const [level, allowed] of [['top', S.top], ['chrome', S.chrome], ['page', S.page], ['slot', S.slot]]) {
    const extra = [...reads[level]].filter((k) => !ok(k, allowed));
    assert.deepEqual(extra, [], `${level} keys the renderer reads but --check rejects: ${extra.join(', ')}`);
  }
  assert.ok(reads.slot.has('inset') && reads.chrome.has('model') && reads.top.has('blocks'), 'the audit saw the reads');
});
check('templateSection (an older mapping key) is accepted and ignored with a warning, never a --check problem', () => {
  const m = structuredClone(goodMapping); m.pages.login.slots.s01.templateSection = '12:34';
  assert.deepEqual(checkMapping(m, { models: { login: model }, chromeModel: chromeM }), []);
  assert.deepEqual(mappingWarnings(m), ['pages.login.slots.s01.templateSection: deprecated, ignored — remove it']);
  assert.doesNotMatch(render({ ...base, mapping: m }).html, /12:34|template-section/);
});
check('findRepeat: li cards holding an image, a heading and text repeat; a run of bare text li stays one list', () => {
  const card = (t) => ({ kind: 'listItem', text: t, children: [{ kind: 'image', src: `${t}.png` }, { kind: 'heading', level: 'h3', text: t }, { kind: 'paragraph', text: 'p' }] });
  const intro = [{ kind: 'heading', level: 'h2', text: 'H' }, { kind: 'paragraph', text: 'p' }];
  assert.deepEqual(findRepeat([...intro, card('a'), card('b'), card('c'), card('d')]), { start: 2, period: 1, count: 4, bounds: [2, 3, 4, 5, 6] });
  const li = { kind: 'listItem', text: 'x' };
  assert.equal(findRepeat([...intro, li, li, li, li]), null);
  const { html } = one([...intro, card('a'), card('b'), card('c')], { layout: 'cards' });
  assert.equal((html.match(/class="card"/g) || []).length, 3, 'three cards, not one list');
});
check('cards: an li card (title, text, an icon, a link) renders its parts as the card body, not one bullet with the icon inline in its text', () => {
  const card = (t) => ({ kind: 'listItem', text: t, children: [{ kind: 'heading', level: 'h3', text: t }, { kind: 'paragraph', text: `${t} text` }, { kind: 'image', src: `${t}.svg`, alt: '', rw: 100 }, { kind: 'cta', text: `Go ${t}`, href: `/${t}` }] });
  const { html } = one([{ kind: 'heading', level: 'h2', text: 'H' }, card('a'), card('b'), card('c')], { layout: 'cards' });
  assert.equal((html.match(/class="card"/g) || []).length, 3, html);
  assert.doesNotMatch(html, /<ul class="list">/, 'no list inside the cards');
  assert.match(html, /<div class="card"><h3[^>]*>a<\/h3>/, 'the title is the card heading');
});
check('cards: cards the source sets one across (slides of a de-carouselled slider) stay one across, unless the mapping sets columns', () => {
  const slide = (t) => [{ kind: 'image', src: `${t}.jpg`, alt: t, rw: 818 }, { kind: 'paragraph', text: `${t} text` }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'H' }, ...['a', 'b', 'c'].flatMap(slide)];
  const at = (slot) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: slot } } } }, hints: { s01: { cols: { 1440: 1, 360: 1 } } }, now: 'x' }).html;
  assert.match(at({ layout: 'cards' }), /--cards-columns: 1\b/);
  assert.match(at({ layout: 'cards', columns: 3 }), /--cards-columns: 3/, 'the mapping columns still win');
  const narrow = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: { layout: 'cards', width: 'wide' } } } } }, hints: { s01: { cols: { 1440: 1, 360: 1 }, measure: '62%' } }, now: 'x' }).html;
  assert.match(narrow, /<section class="band[^"]* measure"[^>]*style="[^"]*--src-measure: 62%/, 'one-across cards keep the source measure');
});
check('findRepeat: link cards (a link holding a photo and its title) repeat one per item; each renders as one link with its photo as media', () => {
  const tile = (t) => ({ kind: 'cta', text: t, display: 'table', href: `/${t}`, children: [{ kind: 'image', src: `${t}.jpg`, alt: '', rw: 396 }, { kind: 'text', text: t, parentTag: 'div' }] });
  const intro = [{ kind: 'heading', level: 'h3', text: 'H' }, { kind: 'paragraph', text: 'p' }, { kind: 'paragraph', text: 'q' }];
  assert.deepEqual(findRepeat([...intro, tile('a'), tile('b')]), { start: 3, period: 1, count: 2, bounds: [3, 4, 5] });
  const icon = (t) => ({ kind: 'cta', text: t, href: `/${t}`, children: [{ kind: 'image', src: 'arrow.svg', rw: 12 }, { kind: 'text', text: t }] });
  assert.equal(findRepeat([...intro, icon('a'), icon('b')]), null, 'a link with an arrow icon is a link, not a card');
  const { html } = one([...intro, tile('a'), tile('b')], { layout: 'cards' });
  assert.equal((html.match(/class="card"/g) || []).length, 2, html);
  assert.match(html, /<a class="link-card" href="\/a"><figure class="media"><img src="a\.jpg" alt=""><\/figure><span class="link-card-title">a<\/span><\/a>/);
  assert.doesNotMatch(html, /class="icon"/);
  const five = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: [intro[0], ...['a', 'b', 'c', 'd', 'e'].map(tile)] }] }, tokens, mapping: { pages: { t: { slots: { s01: { layout: 'cards' } } } } }, hints: { s01: { cols: { 1440: 3, 360: 1 } } }, now: 'x' });
  assert.match(five.html, /--cards-columns: 3/, 'the source lays five cards out three across');
  assert.match(one([intro[0], ...['a', 'b', 'c', 'd', 'e'].map(tile)], { layout: 'cards', columns: 5 }).html, /--cards-columns: 5/, 'the mapping columns still win');
});
check('source columns: cards keep the source\'s gutter between columns when it is known', () => {
  const tile = (t) => [{ kind: 'image', src: `https://x.test/${t}.jpg`, alt: t, rw: 400 }, { kind: 'heading', level: 'h3', text: t }];
  const at = (hint) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: ['a', 'b', 'c'].flatMap(tile) }] }, tokens, mapping: { pages: { t: { slots: { s01: { layout: 'cards' } } } } }, hints: { s01: hint }, now: 'x' }).html;
  const html = at({ cols: { 1440: 3, 360: 1 }, gap: 26 });
  assert.match(html, /<div class="cards" style="--cards-columns: 3; --src-gap: 26px">/, html);
  assert.match(html, /\.site-main \.cards \{[^}]*column-gap: var\(--src-gap, /);
  assert.match(at({ cols: { 1440: 3, 360: 1 } }), /<div class="cards" style="--cards-columns: 3">/);
});
check('source columns: a cards slot whose source sets its intro in the first column beside the cards keeps it there, even when the intro links to the cards by name', () => {
  const k = (t) => normText(t);
  const card = (t, n) => ({ kind: 'cta', text: t, href: `/${n}`, children: [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: '', rw: 400 }, { kind: 'text', text: t }] });
  const stream = [{ kind: 'heading', level: 'h3', text: 'Supplier care' }, { kind: 'paragraph', text: 'All partners' },
    { kind: 'paragraph', text: 'Visit Procurement and Hub.', children: [{ kind: 'text', text: 'Visit ' }, { kind: 'cta', text: 'Procurement', href: '/a' }, { kind: 'text', text: ' and ' }, { kind: 'cta', text: 'Hub', href: '/b' }, { kind: 'text', text: '.' }] },
    card('Procurement', 'a'), card('Hub', 'b')];
  const place = [{ k: k('Supplier care'), col: 0, y: 10, b: 30, h: true }, { k: k('All partners'), col: 0, y: 40, b: 80 }, { k: k('Visit Procurement and Hub.'), col: 0, y: 90, b: 170 },
    { k: k('Procurement'), col: 0, y: 110, b: 127 }, { k: k('Hub'), col: 0, y: 150, b: 167 },
    { k: assetKey('https://x.test/a.jpg'), col: 1, y: 0, b: 220 }, { k: k('Procurement'), col: 1, y: 240, b: 260 },
    { k: assetKey('https://x.test/b.jpg'), col: 2, y: 0, b: 220 }, { k: k('Hub'), col: 2, y: 240, b: 260 }];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards' } } } } }, hints: { s01: { cols: { 1440: 3, 360: 1 }, spans: [4, 4, 4], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="cards" style="--cards-columns: 3; --src-gap: 26px"><div class="cards-lead">[\s\S]*Supplier care[\s\S]*Visit[\s\S]*<\/div><div class="card[^"]*">[\s\S]*a\.jpg[\s\S]*<div class="card[^"]*">[\s\S]*b\.jpg/, html);
  assert.doesNotMatch(html, /Supplier care[\s\S]*<div class="cards" style/, 'the intro is not set above the cards');
});
check('source columns: an intro the source sets in the first cell of a grid whose cards wrap to more rows keeps that cell', () => {
  const k = (t) => normText(t);
  const ns = ['a', 'b', 'c', 'd', 'e'];
  const stream = [{ kind: 'heading', level: 'h2', text: 'Intro' }, { kind: 'paragraph', text: 'Intro text' },
    ...ns.flatMap((n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: '', rw: 400, background: true }, { kind: 'heading', level: 'h2', text: `Title ${n}` }, { kind: 'paragraph', text: `Body ${n}` }])];
  const place = [{ k: k('Intro'), col: 0, y: 10, b: 30, h: true }, { k: k('Intro text'), col: 0, y: 80, b: 200 },
    ...ns.flatMap((n, i) => { const c = (i + 1) % 3; const y = i < 2 ? 0 : 300; return [{ k: assetKey(`https://x.test/${n}.jpg`), col: c, y, b: y + 260 }, { k: k(`Title ${n}`), col: c, y: y + 200, b: y + 220, h: true }, { k: k(`Body ${n}`), col: c, y: y + 225, b: y + 250 }]; })];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards overlay', columns: 3 } } } } }, hints: { s01: { cols: { 1440: 3, 360: 1 }, spans: [4, 4, 4], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="cards" style="--cards-columns: 3; --src-gap: 26px"><div class="cards-lead">[\s\S]*Intro text[\s\S]*<\/div><div class="card[^"]*">(?:(?!<div class="card)[^])*a\.jpg(?:(?!<div class="card)[^])*Title a/, html);
  assert.doesNotMatch(html, /Intro text[\s\S]*<div class="cards" style/, 'the intro is not set above the cards');
});
check('source columns: a heading beside another at the same height is not taken for text inside it, so each heads its own half', () => {
  const k = (t) => normText(t);
  const stream = [{ kind: 'heading', level: 'h3', text: 'Survival is low' }, { kind: 'heading', level: 'h4', text: '5 percent' },
    { kind: 'heading', level: 'h3', text: 'The global burden' }, { kind: 'heading', level: 'h4', text: '50,000' }];
  const place = [{ k: k('Survival is low'), col: -1, y: 0, b: 22, h: true }, { k: k('5 percent'), col: 0, y: 40, b: 80, h: true },
    { k: k('The global burden'), col: -1, y: 0, b: 22, h: true }, { k: k('50,000'), col: 1, y: 40, b: 80, h: true }];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M11' } } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [6, 6], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="src-col at" style="--src-at: 1"><h3[^>]*>Survival is low<\/h3><div class="src-cols"[^>]*><div class="src-col"><h4[^>]*>5 percent</, html);
  assert.match(html, /<div class="src-col at" style="--src-at: 2"><h3[^>]*>The global burden<\/h3><div class="src-cols"[^>]*><div class="src-col"><h4[^>]*>50,000</, html);
});
check('source columns: a slot the source lays out in contiguous columns renders in them; full-width rows stay above; a mixed order stays a stack', () => {
  const k = (t) => normText(t);
  const stream = [{ kind: 'heading', level: 'h2', text: 'Overview across' }, { kind: 'heading', level: 'h3', text: 'Jump to section:' },
    { kind: 'listItem', text: 'Overview' }, { kind: 'heading', level: 'h2', text: 'What is it' }, { kind: 'paragraph', text: 'Unmatched body' },
    { kind: 'image', src: 'https://x.test/b.jpg', alt: 'B', rw: 600 }];
  const place = [{ k: k('Overview across'), col: -1 }, { k: k('Jump to section:'), col: 0 }, { k: k('Overview'), col: 0 }, { k: k('What is it'), col: 1 }, { k: assetKey('https://x.test/b.jpg'), col: 1 }];
  const at = (slot, pl = place) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: slot } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [3, 9], gap: 132, place: pl } }, now: 'x' });
  for (const slot of [{ module: 'M11' }, { layout: 'split' }]) {
    const { html } = at(slot);
    assert.match(html, /class="band layout-columns width-narrow"/, JSON.stringify(slot));
    assert.match(html, /Overview across<\/h2>[\s\S]*<div class="src-cols" style="--src-cols: 3fr 9fr; --src-gap: 132px"><div class="src-col">[\s\S]*Jump to section:[\s\S]*Overview<[\s\S]*<\/div><div class="src-col">[\s\S]*What is it[\s\S]*Unmatched body[\s\S]*b\.jpg[\s\S]*<\/div><\/div>/, html);
    assert.doesNotMatch(html, /class="split-img"/);
    assert.match(html, /\.src-cols \{[^}]*column-gap: var\(--src-gap, /, 'the source gutter keeps the columns apart');
  }
  const mixed = at({ module: 'M11' }, [{ k: k('Jump to section:'), col: 0 }, { k: k('What is it'), col: 1 }, { k: assetKey('https://x.test/b.jpg'), col: 0 }]);
  assert.doesNotMatch(mixed.html, /src-cols/);
  assert.doesNotMatch(at({ layout: 'cards' }).html, /src-cols/, 'cards keep their own grid');
});
check('source columns: rows that swap sides each render as their own column row; full-width runs between them stay full width', () => {
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 600 });
  const stream = [{ kind: 'heading', level: 'h2', text: 'Intro wide' }, img('a'), { kind: 'heading', level: 'h2', text: 'Right one' }, { kind: 'paragraph', text: 'Right body' },
    { kind: 'heading', level: 'h2', text: 'Left two' }, { kind: 'paragraph', text: 'Left body' }, { kind: 'paragraph', text: 'Left more' }, img('b'),
    { kind: 'paragraph', text: 'Wide middle' }, img('c'), { kind: 'heading', level: 'h3', text: 'Right three' }];
  const place = [{ k: k('Intro wide'), col: -1 }, { k: assetKey('https://x.test/a.jpg'), col: 0 }, { k: k('Right one'), col: 1 },
    { k: k('Left two'), col: 0 }, { k: assetKey('https://x.test/b.jpg'), col: 1 }, { k: k('Wide middle'), col: -1 },
    { k: assetKey('https://x.test/c.jpg'), col: 0 }, { k: k('Right three'), col: 1 }];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M11' } } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [6, 6], gap: 26, place } }, now: 'x' });
  assert.match(html, /class="band layout-columns/);
  const row = (l, r) => `<div class="src-cols" style="--src-cols: 6fr 6fr; --src-gap: 26px"><div class="src-col">[^]*?${l}[^]*?</div><div class="src-col">[^]*?${r}[^]*?</div></div>`;
  assert.match(html, new RegExp(`Intro wide</h2>\\s*${row('a\\.jpg', 'Right one')}\\s*${row('Left two', 'b\\.jpg')}\\s*<p[^>]*>Wide middle</p>\\s*${row('c\\.jpg', 'Right three')}`), html);
});
check('source columns: rows of different shapes each keep their own columns — a nav beside an intro, then rows that swap sides', () => {
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 600 });
  const stream = [{ kind: 'heading', level: 'h3', text: 'Jump' }, { kind: 'cta', text: 'Biomarkers', absHref: 'https://x.test/#bio' },
    { kind: 'heading', level: 'h2', text: 'Our approach' }, { kind: 'paragraph', text: 'At AstraZeneca' },
    { kind: 'heading', level: 'h2', text: 'Biomarkers' }, img('a'), { kind: 'heading', level: 'h3', text: 'Matching' }, { kind: 'paragraph', text: 'Match body' },
    img('b'), { kind: 'heading', level: 'h3', text: 'Harnessing' }, { kind: 'paragraph', text: 'Harness body' }];
  const rows = { shapes: [{ spans: [4, 8], gap: 26 }, { spans: [6, 6], gap: 30 }], place: [
    { k: k('Jump'), r: 0, col: 0, y: 10, b: 32, h: true }, { k: k('Our approach'), r: 0, col: 1, y: 20, b: 50, h: true },
    { k: k('Biomarkers'), r: 0, col: 0, y: 52, b: 100, c: true }, { k: k('At AstraZeneca'), r: 0, col: 1, y: 60, b: 200 },
    { k: k('Biomarkers'), r: -1, col: -1, y: 300, b: 337, h: true }, { k: assetKey('https://x.test/a.jpg'), r: 1, col: 0, y: 350, b: 686 },
    { k: k('Matching'), r: 1, col: 1, y: 360, b: 382, h: true }, { k: assetKey('https://x.test/b.jpg'), r: 1, col: 1, y: 800, b: 1136 },
    { k: k('Harnessing'), r: 1, col: 0, y: 810, b: 832, h: true }] };
  // The widest row alone (the intro's 4 + 8) cannot hold the swapped rows below it.
  const place = [{ k: k('Jump'), col: 0, h: true }, { k: k('Our approach'), col: 1, h: true }, { k: k('Biomarkers'), col: -1, h: true }, { k: assetKey('https://x.test/a.jpg'), col: -1 }];
  const at = (hint) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M11' } } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [4, 8], gap: 26, place, ...hint } }, now: 'x' }).html;
  const html = at({ rows });
  const row = (cols, gap, l, r) => `<div class="src-cols" style="--src-cols: ${cols}; --src-gap: ${gap}px"><div class="src-col">[^]*?${l}[^]*?</div><div class="src-col">[^]*?${r}[^]*?</div></div>`;
  assert.match(html, new RegExp(`${row('4fr 8fr', 26, 'Jump[^]*?Biomarkers</a>', 'Our approach[^]*?At AstraZeneca')}\\s*<h2[^>]*>Biomarkers</h2>\\s*${row('6fr 6fr', 30, 'a\\.jpg', 'Matching[^]*?Match body')}\\s*${row('6fr 6fr', 30, 'Harnessing[^]*?Harness body', 'b\\.jpg')}`), html);
  assert.doesNotMatch(at({}), /src-cols/, 'without rows the one-shape rule alone decides');
});
check('source columns: a row whose images come first in the source DOM renders in its measured columns, each image above its own text', () => {
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 400 });
  const txt = (n) => [{ kind: 'heading', level: 'h3', text: `Title ${n}` }, { kind: 'paragraph', text: `Body ${n}` }, { kind: 'cta', text: `More ${n}`, href: `/${n}`, button: true }];
  const stream = [{ kind: 'heading', level: 'h2', text: 'Collaboration' }, img('a'), img('b'), ...txt('a'), ...txt('b')];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const rows = { shapes: [{ spans: [6, 6], gap: 26 }], place: [p(k('Collaboration'), -1, -1, 0, { h: true }),
    ...['a', 'b'].flatMap((n, j) => [p(assetKey(`https://x.test/${n}.jpg`), 0, j, 100), p(k(`Title ${n}`), 0, j, 500, { h: true }), p(k(`Body ${n}`), 0, j, 540), p(k(`More ${n}`), 0, j, 600, { c: true })])] };
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards' } } } } }, hints: { s01: { cols: { 1440: 2, 360: 1 }, spans: [6, 6], gap: 26, rows }, }, now: 'x' }).html;
  for (const n of ['a', 'b']) assert.match(html, new RegExp(`class="card"[^>]*>[^]*?${n}\\.jpg[^]*?Title ${n}[^]*?Body ${n}[^]*?More ${n}`), html);
  assert.ok(html.indexOf('Title a') < html.indexOf('b.jpg'), 'the first card closes before the second image');
  // A grid of two lines (an intro in the first cell, tiles after it) keeps its DOM order: each image opens its own tile.
  const tiles = ['a', 'b', 'c', 'd', 'e'];
  const grid = [{ kind: 'heading', level: 'h2', text: 'How we evaluate' }, { kind: 'paragraph', text: 'Intro body' },
    ...tiles.flatMap((n) => [{ ...img(n), background: true }, { kind: 'heading', level: 'h2', text: `Title ${n}` }, { kind: 'paragraph', text: `Body ${n}` }])];
  const at2 = (n, j) => { const c = (j + 1) % 3; const y = j < 2 ? 0 : 300; return [p(assetKey(`https://x.test/${n}.jpg`), 0, c, y), p(k(`Title ${n}`), 0, c, y + 200, { h: true }), p(k(`Body ${n}`), 0, c, y + 240)]; };
  const rows2 = { shapes: [{ spans: [4, 4, 4], gap: 26 }], place: [p(k('How we evaluate'), 0, 0, 10, { h: true }), p(k('Intro body'), 0, 0, 80), ...tiles.flatMap(at2)] };
  const g = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: grid }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards overlay' } } } } }, hints: { s01: { cols: { 1440: 3, 360: 1 }, spans: [4, 4, 4], gap: 26, rows: rows2 } }, now: 'x' }).html;
  for (const n of tiles) assert.match(g, new RegExp(`<div class="card[^"]*">(?:<figure[^>]*>)?<img[^>]*${n}\\.jpg[^>]*>(?:(?!<img)[^])*?Title ${n}`), g);
  assert.deepEqual(tiles.map((n) => g.indexOf(`${n}.jpg`)), tiles.map((n) => g.indexOf(`${n}.jpg`)).sort((x, y) => x - y), 'tiles stay in source order');
});
check('source columns: a byline the source sets below a quote and its photo, listed between them, follows the row', () => {
  const k = (t) => normText(t);
  const stream = [{ kind: 'heading', level: 'h2', text: 'Introducing' }, { kind: 'paragraph', text: 'Quote body' }, { kind: 'text', text: 'Name' }, { kind: 'text', text: 'Role' },
    { kind: 'image', src: 'https://x.test/a.jpg', alt: 'a', rw: 400 }, { kind: 'heading', level: 'h2', text: 'After' }, { kind: 'paragraph', text: 'After body' }];
  const p = (key, r, col, y, b, extra = {}) => ({ k: key, r, col, y, b, ...extra });
  const rows = { shapes: [{ spans: [8, 4], gap: 26 }], place: [p(k('Introducing'), -1, -1, 0, 30, { h: true }), p(k('Quote body'), 0, 0, 100, 250),
    p(k('Name'), -1, -1, 300, 320), p(k('Role'), -1, -1, 320, 340), p(assetKey('https://x.test/a.jpg'), 0, 1, 60, 280), p(k('After'), -1, -1, 400, 430, { h: true })] };
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', layout: 'stack' } } } } }, hints: { s01: { cols: { 1440: 2, 360: 1 }, spans: [8, 4], gap: 26, rows } }, now: 'x' }).html;
  assert.match(html, /<div class="src-cols" style="--src-cols: 8fr 4fr; --src-gap: 26px"><div class="src-col">[^]*?Quote body[^]*?<\/div><div class="src-col">[^]*?a\.jpg[^]*?<\/div><\/div>\s*<p class="text">Name<\/p>\s*<p class="text">Role<\/p>/, html);
  // A note the source sets below the row but lists after the row's last node stays where it is.
  const after = [stream[0], stream[1], stream[4], stream[2], stream[3], stream[5], stream[6]];
  const h2 = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: after }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', layout: 'stack' } } } } }, hints: { s01: { cols: { 1440: 2, 360: 1 }, spans: [8, 4], gap: 26, rows } }, now: 'x' }).html;
  assert.match(h2, /a\.jpg[^]*?<\/div><\/div>\s*<p class="text">Name<\/p>/, h2);
});
check('source columns: a tab panel whose image sits left of its text stays in its panel when the source lists the panel title first; the title, which its tab carries, is not repeated', () => {
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: '', rw: 600, side: 'left' });
  const panel = (n) => [{ kind: 'heading', level: 'h3', text: `Tab ${n}` }, img(n), { kind: 'heading', level: 'h2', text: `Tab ${n}` }, { kind: 'paragraph', text: `Body ${n}` }];
  const stream = [{ kind: 'listItem', text: 'Tab a' }, { kind: 'listItem', text: 'Tab b' }, ...panel('a'), ...panel('b')];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const place = [p(k('Tab a'), -1, -1, 0, { c: true }), p(k('Tab b'), -1, -1, 0, { c: true }), p(assetKey('https://x.test/a.jpg'), 0, 0, 100), p(k('Tab a'), 0, 1, 110, { h: true }), p(k('Body a'), 0, 1, 150)];
  const rows = { shapes: [{ spans: [6, 6], gap: 26 }], place };
  const tabs = { labels: ['Tab a', 'Tab b'], visible: true, list: [0, 2], panels: [[3, 6], [7, 10]], columns: 1 };
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream, behaviour: { tabs } }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', width: 'wide', behaviour: 'tabs' } } } } }, hints: { s01: { cols: { 1440: 2, 360: 1 }, spans: [6, 6], gap: 26, place: place.map(({ r, ...x }) => x), rows } }, now: 'x' }).html;
  assert.match(html, /id="s01-panel-1"[^>]*><div class="tab-split media-left"><img[^>]*a\.jpg[^>]*><div class="tab-split-text"><h2[^>]*>Tab a<\/h2>\s*<p[^>]*>Body a<\/p><\/div><\/div><\/div>/, html);
  assert.doesNotMatch(html, /<figure[^>]*><img[^>]*a\.jpg/, 'no panel image is hoisted above the tabs');
});
check('source columns: a cards slot whose source rows differ in column count renders each row in its own columns; an overlay tile keeps its text on its image', () => {
  const k = (t) => normText(t);
  const img = (n, extra = {}) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 600, ...extra });
  const tile = (n) => [img(n, { backdrop: 'image' }), { kind: 'heading', level: 'h3', text: `Tile ${n}` }];
  const card = (n) => [img(n), { kind: 'heading', level: 'h3', text: `Card ${n}` }, { kind: 'paragraph', text: `Body ${n}` }];
  const stream = [...tile('a'), ...tile('b'), ...tile('c'), { kind: 'heading', level: 'h2', text: 'More' }, ...card('d'), ...card('e')];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const rows = { shapes: [{ spans: [4, 4, 4], gap: 26 }, { spans: [6, 6], gap: 26 }], place: [
    ...['a', 'b', 'c'].flatMap((n, j) => [p(assetKey(`https://x.test/${n}.jpg`), 0, j, 0), p(k(`Tile ${n}`), 0, j, 200, { h: true })]),
    p(k('More'), -1, -1, 400, { h: true }),
    ...['d', 'e'].flatMap((n, j) => [p(assetKey(`https://x.test/${n}.jpg`), 1, j, 500), p(k(`Card ${n}`), 1, j, 850, { h: true })])] };
  const at = (layout, hint) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', layout, columns: 3 } } } } }, hints: { s01: { cols: { 1440: 3 }, ...hint } }, now: 'x' }).html;
  const html = at('cards overlay', { rows });
  assert.match(html, /<div class="src-cols" style="--src-cols: 4fr 4fr 4fr; --src-gap: 26px">(<div class="src-col card card-overlay[^"]*"[^>]*><img[^>]*a\.jpg[^]*?Tile a)/, html);
  assert.match(html, /More<\/h2>\s*<div class="src-cols" style="--src-cols: 6fr 6fr; --src-gap: 26px"><div class="src-col">[^]*?d\.jpg[^]*?Card d[^]*?Body d[^]*?<\/div><div class="src-col">[^]*?e\.jpg[^]*?Card e/, html);
  assert.doesNotMatch(at('cards', { rows }), /class="[^"]*card-overlay/, 'without overlay a tile is its image above its text');
  assert.doesNotMatch(at('cards overlay', { rows: { ...rows, shapes: [rows.shapes[0], { spans: [4, 4, 4], gap: 26 }] } }), /src-cols/, 'rows of one column count stay one card grid');
});
check('source columns: a grid of image tiles the source sets in two columns, beside a third column (a share price widget), keeps that column beside it', () => {
  const k = (t) => normText(t);
  const ns = ['a', 'b', 'c', 'd'];
  const heads = ['Key facts', 'Contacts', 'Epidemiology', 'Aide memoire'];
  const stream = [...heads.flatMap((h) => [{ kind: 'heading', level: 'h3', text: h }, { kind: 'cta', text: `Open ${h}`, absHref: 'https://x.test/' }]),
    ...ns.flatMap((n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 400, backdrop: 'panel', place: { x: 'start', y: 'bottom', width: 0.9 } }, { kind: 'cta', text: `Tile ${n}`, absHref: `https://x.test/${n}` }]),
    { kind: 'text', text: 'London' }, { kind: 'text', text: '144.16' }, { kind: 'heading', level: 'h2', text: 'Upcoming events' }, { kind: 'cta', text: 'View all events', absHref: 'https://x.test/events' }];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const rows = { shapes: [{ spans: [3, 3, 3, 3], gap: 26 }, { spans: [4, 4, 4], gap: 18 }], place: [
    ...heads.flatMap((h, j) => [p(k(h), 0, j, 0, { h: true }), p(k(`Open ${h}`), 0, j, 40, { c: true })]),
    ...ns.map((n, j) => p(assetKey(`https://x.test/${n}.jpg`), 1, j % 2, 200 + 280 * Math.floor(j / 2))),
    p(k('London'), 1, 2, 180, { c: true }), p(k('144.16'), 1, 2, 240), p(k('Upcoming events'), 1, 2, 500), p(k('View all events'), 1, 2, 700, { c: true })] };
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M11', layout: 'cards overlay', columns: 4 } } } } }, hints: { s01: { cols: { 1440: 4, 360: 1 }, rows } }, now: 'x' }).html;
  const line = (l, r) => `<div class="src-cols" style="--src-cols: 4fr 4fr; --src-gap: 18px"><div class="src-col card card-overlay[^"]*"[^>]*><img[^>]*${l}\\.jpg[^]*?Tile ${l}[^]*?<div class="src-col card card-overlay[^"]*"[^>]*><img[^>]*${r}\\.jpg[^]*?Tile ${r}[^]*?</div></div>`;
  assert.match(html, new RegExp(`<div class="src-cols" style="--src-cols: 8fr 4fr; --src-gap: 18px"><div class="src-col">${line('a', 'b')}\\s*${line('c', 'd')}</div><div class="src-col">(?:(?!src-col)[^])*?London(?:(?!src-col)[^])*?Upcoming events(?:(?!src-col)[^])*?View all events(?:(?!src-col)[^])*?</div></div>`), html);
});
check('source columns: an overlay column that holds a stack of image tiles renders each tile as its own card, its image under its own link', () => {
  const k = (t) => normText(t);
  const ns = ['a', 'b', 'c'];
  const stream = [{ kind: 'heading', level: 'h2', text: 'Latest news' }, { kind: 'listItem', text: 'Story one' }, { kind: 'cta', text: 'All news', absHref: 'https://x.test/news' },
    ...ns.flatMap((n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: '', rw: 400, backdrop: 'panel', height: 263, place: { x: 'start', y: 'bottom', width: 0.5 } }, { kind: 'cta', text: `Tile ${n}`, absHref: `https://x.test/${n}` }]),
    { kind: 'heading', level: 'h3', text: 'Medical' }, { kind: 'paragraph', text: 'For specialists.' }, { kind: 'cta', text: 'Medical news', absHref: 'https://x.test/med' }];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const rows = { shapes: [{ spans: [8, 4], gap: 26 }, { spans: [4, 4, 4], gap: 26 }], place: [
    p(k('Latest news'), 0, 0, 0, { h: true }), p(k('Story one'), 0, 0, 40), p(k('All news'), 0, 0, 300, { c: true }),
    ...ns.map((n, j) => p(assetKey(`https://x.test/${n}.jpg`), 0, 1, 280 * j)),
    p(k('Medical'), -1, -1, 900, { h: true }), p(k('For specialists.'), -1, -1, 940), p(k('Medical news'), -1, -1, 980, { c: true })] };
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards overlay', width: 'wide' } } } } }, hints: { s01: { cols: { 1440: 2, 360: 1 }, rows } }, now: 'x' }).html;
  const tile = (n) => `<div class="card card-overlay[^"]*"[^>]*><img[^>]*${n}\\.jpg[^>]*><div class="card-body">(?:(?!<img)[^])*?Tile ${n}(?:(?!<img)[^])*?</div></div>`;
  assert.match(html, new RegExp(`<div class="src-col src-stack">${ns.map(tile).join('')}</div>`), html);
});
check('source rows: an li card the source places by its heading, not its whole text, renders in its row\'s column', () => {
  const k = (t) => normText(t);
  const ns = ['a', 'b', 'c', 'd'];
  const li = (n) => ({ kind: 'listItem', text: `Card ${n} About ${n}`, children: [{ kind: 'cta', text: `Card ${n} About ${n}`, absHref: `https://x.test/${n}`, children: [
    { kind: 'image', currentSrc: `https://x.test/i${n}.png`, alt: '', rw: 100 }, { kind: 'heading', level: 'h3', text: `Card ${n}` }, { kind: 'paragraph', text: `About ${n}` }] }] });
  const stream = [{ kind: 'heading', level: 'h2', text: 'Latest news' }, { kind: 'paragraph', text: 'Story one' },
    { kind: 'image', src: 'https://x.test/side.jpg', alt: '', rw: 400 }, ...ns.map(li)];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const rows = { shapes: [{ spans: [8, 4], gap: 26 }, { spans: [3, 3, 3, 3], gap: 77 }], place: [
    p(k('Latest news'), 0, 0, 0, { h: true }), p(k('Story one'), 0, 0, 40), p(assetKey('https://x.test/side.jpg'), 0, 1, 0),
    ...ns.flatMap((n, j) => [p(assetKey(`https://x.test/i${n}.png`), -1, -1, 400), p(k(`Card ${n}`), 1, j, 520, { h: true }), p(k(`About ${n}`), 1, j, 560)])] };
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream, behaviour: { dialog: { items: [{ trigger: 3, id: 'dlg', title: 'Sign up', parts: [{ kind: 'paragraph', text: 'Your email.' }] }] } } }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards overlay', behaviour: 'dialog', width: 'wide' } } } } }, hints: { s01: { cols: { 1440: 4, 360: 1 }, rows } }, now: 'x' }).html;
  const row = html.split('--src-cols: 3fr 3fr 3fr 3fr')[1] || '';
  assert.deepEqual(row.split('class="src-col').slice(1, 5).map((c) => (c.match(/Card ([a-d])/) || [])[1]), ns, html);
  assert.equal((row.match(/class="src-col card[ "]/g) || []).length, 4, html);
  assert.doesNotMatch(row, /<li>/, html);
  // Its title and text stay blocks inside the link; a dialog trigger covers the card.
  for (const n of ns) assert.match(row, new RegExp(`<h3 class="heading[^"]*">Card ${n}</h3>`), html);
  assert.match(row, /<div class="src-col card link-block">(?:(?!src-col)[^])*?<button type="button" class="link-block-hit dialog-open" data-dialog="dlg"/, html);
  for (const n of ['b', 'c', 'd']) assert.match(row, new RegExp(`<a class="src-col card link-block" href="https://x.test/${n}">`), html);
});
check('source rows: no node moves across a capture tile boundary (a jump-link grid beside a stats tile keeps each tile\'s own order)', () => {
  const k = (t) => normText(t);
  const li = (text) => ({ kind: 'listItem', text, children: [{ kind: 'cta', text, href: `#${text}` }] });
  const ordered = [{ kind: 'heading', level: 'h3', text: 'Jump to' }, li('A'), li('B'), li('C'), li('D'), { kind: 'heading', level: 'h2', text: 'Latest' }, { kind: 'paragraph', text: 'Copy' }];
  const at = (text, col, y) => ({ k: k(text), col, y, b: y + 30, r: 0 });
  const place = [at('Jump to', 0, 0), at('A', 0, 40), at('B', 1, 40), at('C', 0, 80), at('D', 1, 80), at('Latest', 2, 0), at('Copy', 2, 40)];
  const text = (tiles) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, ...(tiles ? { tiles } : {}) }] }, tokens,
    mapping: { pages: { t: { slots: { s01: { module: 'M4', ...(tiles ? { layout: 'tiles' } : {}) } } } } }, hints: { s01: { rows: { place } } }, now: 'x' }).html
    .split('data-slot="s01"')[1].replace(/^[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  assert.match(text([{ range: [0, 5], row: 0, width: 0.3 }, { range: [5, 7], row: 0, width: 0.6 }]), /^Jump to A B C D Latest Copy/);
  assert.doesNotMatch(text(null), /^Jump to A B C D Latest Copy/, 'without capture tiles the row is read in column order');
});
check('source columns: two headed halves side by side, each over its own columns, render as one row in the source\'s column order', () => {
  const k = (t) => normText(t);
  const h3 = (text) => ({ kind: 'heading', level: 'h3', text });
  const tx = (text) => ({ kind: 'text', text });
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Cancers today' }, h3('Survival rates remain low'), h3('5–15%'), tx('survive 5 years'), h3('Under 5%'), tx('for metastatic cases'),
    h3('The global burden'), h3('~50,000'), tx('diagnosed in the US'), h3('~210,000'), tx('diagnosed worldwide'), { kind: 'paragraph', text: 'Early-stage disease' }];
  const at = (text, col, y, h) => ({ k: k(text), col, y, b: y + 30, ...(h ? { h: true } : {}) });
  const place = [at('Cancers today', -1, 0, 1), at('Survival rates remain low', -1, 100, 1), at('5–15%', 2, 140, 1), at('survive 5 years', 2, 170), at('Under 5%', 3, 140, 1), at('for metastatic cases', 3, 170),
    at('The global burden', -1, 100, 1), at('~50,000', 0, 150, 1), at('diagnosed in the US', 0, 180), at('~210,000', 1, 150, 1), at('diagnosed worldwide', 1, 180), at('Early-stage disease', -1, 260)];
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', width: 'wide' } } } } },
    hints: { s01: { cols: { 1440: 4, 360: 1 }, spans: [3, 3, 3, 3], gap: 90, place } }, now: 'x' }).html;
  const row = html.split('--src-cols: 6fr 6fr')[1] || '';
  assert.ok(row, html);
  const halves = row.split('class="src-col at"').slice(1);
  assert.equal(halves.length, 2, html);
  // DOM order kept (phones stack it so); on wide screens each half sits in the source's column.
  assert.match(halves[0], /^ style="--src-at: 2">\s*<h3[^>]*>Survival rates remain low<\/h3>[\s\S]*--src-cols: 3fr 3fr/, html);
  assert.match(halves[1], /^ style="--src-at: 1">\s*<h3[^>]*>The global burden<\/h3>[\s\S]*--src-cols: 3fr 3fr/, html);
  assert.equal(halves[0].split('class="src-col"').length - 1, 2, html);
  assert.ok(html.indexOf('>Cancers today<') < html.indexOf('class="src-cols"') && html.indexOf('>Early-stage disease<') > html.indexOf('>diagnosed worldwide<'), html);
  assert.match(html, /\.src-col\.at \{ grid-column: var\(--src-at\); grid-row: 1; \}/, html);
});
check('source columns: a list the source lays out in a grid, placed by each item\'s first text, renders in its columns', () => {
  const k = (t) => normText(t);
  const ids = ['AZD1', 'AZD2', 'AZD3', 'AZD4', 'AZD5', 'AZD6'];
  const li = (id) => ({ kind: 'listItem', text: `${id} solid tumours`, children: [{ kind: 'cta', text: `${id} solid tumours`, href: '#', children: [
    { kind: 'text', text: id, parentTag: 'strong', marks: ['strong'] }, { kind: 'text', text: 'solid tumours', parentTag: 'em', marks: ['em'], sep: ' ' }] }] });
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Removed since last quarter' }, ...ids.map(li)];
  const place = [{ k: k('Removed since last quarter'), col: -1, y: 0, b: 100, h: true },
    ...ids.flatMap((id, j) => [{ k: k(id), col: j % 4, y: 130 + 60 * Math.floor(j / 4), b: 150 + 60 * Math.floor(j / 4) }, { k: k('solid tumours'), col: j % 4, y: 150 + 60 * Math.floor(j / 4), b: 164 + 60 * Math.floor(j / 4) }])];
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', width: 'wide' } } } } },
    hints: { s01: { cols: { 1440: 4, 360: 1 }, spans: [3, 3, 3, 3], gap: 72, place } }, now: 'x' }).html;
  const grid = html.split('--src-cols: 3fr 3fr 3fr 3fr').slice(1).join('');
  assert.ok(grid, html);
  assert.deepEqual(grid.split('class="src-col').slice(1, 5).map((c) => (c.match(/AZD\d/) || [])[0]), ['AZD1', 'AZD2', 'AZD3', 'AZD4'], html);
  assert.ok(html.indexOf('>Removed since last quarter<') < html.indexOf('class="src-cols"'), html);
  for (const id of ids) assert.match(grid, new RegExp(`<strong>${id}</strong>`), html);
  // The source sets each item's name and note on their own lines, so the build does too.
  assert.equal(grid.split('class="src-col lines"').length - 1, 6, html);
  assert.match(html, /\.src-col\.lines a > \* \{ display: block; \}/, html);
});
check('source columns: an image whose source address the capture cut short (ending "…") still takes its place', () => {
  const k = (t) => normText(t);
  const long = (n) => `https://x.test/${'d'.repeat(190)}/${n}_icon.png`;
  const cut = (n) => `${assetKey(long(n)).slice(0, 199)}…`;
  const ico = (n) => ({ kind: 'image', src: long(n), alt: n, rw: 100 });
  const stream = [{ kind: 'heading', level: 'h2', text: 'Areas' }, { kind: 'paragraph', text: 'Intro' }, ico('a'), { kind: 'cta', text: 'One', href: '#' }, ico('b'), { kind: 'cta', text: 'Two', href: '#' }, ico('c'), { kind: 'cta', text: 'Three', href: '#' }, ico('d'), { kind: 'cta', text: 'Four', href: '#' }, ico('e'), { kind: 'cta', text: 'Five', href: '#' }];
  const place = [{ k: k('Areas'), col: -1, y: 0, b: 30, h: true }, { k: k('Intro'), col: -1, y: 40, b: 60 }, ...['a', 'b', 'c', 'd', 'e'].flatMap((n, j) => [{ k: cut(n), col: -1, y: j < 3 ? 100 : 400, b: j < 3 ? 200 : 500 }, { k: k(['One', 'Two', 'Three', 'Four', 'Five'][j]), col: -1, y: j < 3 ? 270 : 570, b: j < 3 ? 322 : 622, c: true }])];
  const rows = { shapes: [{ spans: [4, 4, 4], gap: 140 }, { spans: [6, 6], gap: 26 }], place: place.map((p, q) => (q < 2 ? { ...p, r: -1 } : { ...p, r: q < 8 ? 0 : 1, col: ((q - 2) >> 1) % 3 })) };
  const html = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards' } } } } }, hints: { s01: { cols: { 1440: 1 }, place, rows }, }, now: 'x' }).html;
  assert.match(html, /<div class="src-col">[^<]*<figure[^>]*><img src="[^"]*a_icon\.png[^]*?One[^]*?<\/div><div class="src-col">[^<]*<figure[^>]*><img src="[^"]*b_icon\.png[^]*?Two[^]*?<\/div><div class="src-col">[^<]*<figure[^>]*><img src="[^"]*c_icon\.png[^]*?Three[^]*?<\/div><\/div>/, html);
});
check('source columns: a source row of cards that wraps to a shorter last line keeps its columns', () => {
  const k = (t) => normText(t);
  const card = (n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 400 }, { kind: 'heading', level: 'h2', text: `Card ${n}` }, { kind: 'paragraph', text: `Body ${n}` }];
  const tile = (n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 600, backdrop: 'image' }, { kind: 'heading', level: 'h3', text: `Tile ${n}` }];
  const ns = ['a', 'b', 'c', 'd', 'e'];
  const stream = [{ kind: 'heading', level: 'h2', text: 'Intro' }, ...ns.flatMap(card), ...tile('f'), ...tile('g')];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const rows = { shapes: [{ spans: [4, 4, 4], gap: 26 }, { spans: [6, 6], gap: 28 }], place: [p(k('Intro'), -1, -1, 0, { h: true }),
    ...ns.flatMap((n, j) => { const y = j < 3 ? 100 : 700; return [p(assetKey(`https://x.test/${n}.jpg`), 0, j % 3, y), p(k(`Card ${n}`), 0, j % 3, y + 220, { h: true }), p(k(`Body ${n}`), 0, j % 3, y + 350)]; }),
    ...['f', 'g'].flatMap((n, j) => [p(assetKey(`https://x.test/${n}.jpg`), 1, j, 1300), p(k(`Tile ${n}`), 1, j, 1500, { h: true })])] };
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards' } } } } }, hints: { s01: { cols: { 1440: 3, 360: 1 }, rows } }, now: 'x' });
  assert.match(html, /<div class="src-cols" style="--src-cols: 4fr 4fr 4fr; --src-gap: 26px">(?:<div class="src-col">(?:(?!src-col)[^])*?Body [abc](?:(?!src-col)[^])*?<\/div>){3}<\/div>\s*<div class="src-cols" style="--src-cols: 4fr 4fr 4fr; --src-gap: 26px">(?:<div class="src-col">(?:(?!src-col)[^])*?Body [de](?:(?!src-col)[^])*?<\/div>){2}<\/div>/, html);
});
check('media: a small image keeps the width the source draws it at, even when its file is smaller', () => {
  const stream = [{ kind: 'heading', level: 'h2', text: 'Machine learning' }, { kind: 'image', src: 'https://x.test/icon.png', alt: 'Global icon', rw: 245 }, { kind: 'paragraph', text: 'Body' }];
  const at = (rw) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream.map((n) => (n.kind === 'image' ? { ...n, rw } : n)) }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', layout: 'stack' } } } } }, now: 'x' }).html;
  assert.match(at(245), /<figure class="media"><img style="width: min\(100%, 245px\); height: auto; max-height: none" src="https:\/\/x\.test\/icon\.png"/, at(245));
  assert.match(at(1200), /<figure class="media"><img src="https:\/\/x\.test\/icon\.png"/, 'a wide photo keeps the capped height');
  const card = (n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 290 }, { kind: 'heading', level: 'h3', text: `Card ${n}` }];
  const cards = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: [...card('a'), ...card('b')] }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards' } } } } }, now: 'x' }).html;
  assert.match(cards, /class="card"[^>]*><figure class="media"><img src="https:\/\/x\.test\/a\.jpg"/, 'a card image fills its card');
});
check('media: a background image the source sets full width on its own fills the width at the source\'s height', () => {
  const k = (t) => normText(t);
  const at = (extra) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Path' }, { kind: 'image', src: 'https://x.test/path.png', alt: '', rw: 1200, ...extra }] }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', width: 'wide' } } } } },
    hints: { s01: { place: [{ k: k('Path'), col: -1, y: 0, b: 40, h: true }, { k: assetKey('https://x.test/path.png'), col: -1, y: 100, b: 510 }] } }, now: 'x' }).html;
  const html = at({ background: true });
  assert.match(html, /<figure class="media media-fill" style="--media-h: 410px"><img[^>]*path\.png/, html);
  assert.match(html, /\.site-main \.media-fill img \{[^}]*width: 100%;[^}]*height: var\(--media-h\);[^}]*object-fit: cover;/);
  assert.doesNotMatch(at({}), /media-fill/, 'a photo in the stream keeps its own size');
});
{
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 600 });
  const stream = [img('a'), { kind: 'heading', level: 'h3', text: 'One' }, { kind: 'paragraph', text: 'One body' },
    img('b'), { kind: 'heading', level: 'h3', text: 'Two' }, { kind: 'paragraph', text: 'Two body' }];
  const place = [{ k: assetKey('https://x.test/a.jpg'), col: 0, y: 0, b: 300 }, { k: k('One'), col: 1, y: 20, b: 60, h: true },
    { k: assetKey('https://x.test/b.jpg'), col: 1, y: 400, b: 700 }, { k: k('Two'), col: 0, y: 420, b: 460, h: true }];
  const at = (slot, pl = place) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: slot } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [6, 6], gap: 40, place: pl } }, now: 'x' }).html;
  const row = (l, r) => `<div class="src-cols" style="--src-cols: 6fr 6fr; --src-gap: 40px"><div class="src-col">[^]*?${l}[^]*?</div><div class="src-col">[^]*?${r}[^]*?</div></div>`;
  check('source columns: a row the source starts below the last, its image first in the stream but on the right, renders image right', () => {
    const html = at({ module: 'M11' });
    assert.match(html, new RegExp(`${row('a\\.jpg', 'One body')}\\s*${row('Two body', 'b\\.jpg')}`), html);
    assert.doesNotMatch(at({ module: 'M11' }, place.map(({ y, b, ...p }) => p)), /src-cols/, 'with no source tops the order rule alone decides');
  });
  check('source columns: a cards slot the source lays out as images beside their text renders in those rows, not a card grid', () => {
    const html = at({ module: 'M6', layout: 'cards' });
    assert.match(html, /class="band layout-columns/, html);
    assert.match(html, new RegExp(`${row('a\\.jpg', 'One body')}\\s*${row('Two body', 'b\\.jpg')}`), html);
    assert.doesNotMatch(html, /class="card"/);
  });
}
check('source columns: a cards slot\'s image column between two text columns holds when a note under the row sits in the first column\'s x (rows place it full width)', () => {
  const k = (t) => normText(t);
  const stream = [{ kind: 'heading', level: 'h3', text: 'Stats head' }, { kind: 'paragraph', text: '~50%' }, { kind: 'paragraph', text: 'achieve control' },
    { kind: 'image', src: 'https://x.test/fig.jpg', alt: '', rw: 396 }, { kind: 'paragraph', text: '>10%' }, { kind: 'paragraph', text: 'remain uncontrolled' },
    { kind: 'paragraph', text: '= 10 million patients' }];
  const fig = assetKey('https://x.test/fig.jpg');
  const place = [{ k: k('Stats head'), col: -1, y: 0, b: 20, h: true }, { k: k('~50%'), col: 0, y: 100, b: 150 }, { k: k('achieve control'), col: 0, y: 160, b: 210 },
    { k: fig, col: 1, y: 50, b: 260 }, { k: k('>10%'), col: 2, y: 100, b: 150 }, { k: k('remain uncontrolled'), col: 2, y: 160, b: 230 }, { k: k('= 10 million patients'), col: 0, y: 320, b: 332 }];
  const rows = { shapes: [{ spans: [4, 4, 4], gap: 26 }], place: place.map((p) => ({ ...p, r: p.y === 0 || p.y === 320 ? -1 : 0, col: p.y === 320 ? -1 : p.col })) };
  const at = (hint) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards' } } } } }, hints: { s01: { cols: { 1440: 3 }, spans: [4, 4, 4], gap: 26, place, ...hint } }, now: 'x' }).html;
  const html = at({ rows });
  assert.match(html, /<div class="src-cols" style="--src-cols: 4fr 4fr 4fr; --src-gap: 26px"><div class="src-col">[^]*?~50%[^]*?achieve control[^]*?<\/div><div class="src-col">[^]*?fig\.jpg[^]*?<\/div><div class="src-col">[^]*?&gt;10%[^]*?remain uncontrolled[^]*?<\/div><\/div>\s*<p[^>]*>= 10 million patients/, html);
  assert.doesNotMatch(html, /class="card"/);
});
check('cards: an intro the source sets full width above the cards stays out of card 1, even when each card\'s heading follows its image', () => {
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 900 });
  const card = (n) => [img(n), { kind: 'heading', level: 'h2', text: `Card ${n}` }, { kind: 'paragraph', text: `Body ${n}` }];
  const stream = [{ kind: 'heading', level: 'h2', text: 'Intro head' }, { kind: 'paragraph', text: 'Intro body' }, ...card('a'), ...card('b'), ...card('c')];
  const place = [{ k: k('Intro head'), col: -1, h: true }, { k: k('Intro body'), col: -1 },
    ...['a', 'b', 'c'].flatMap((n, j) => [{ k: assetKey(`https://x.test/${n}.jpg`), col: j }, { k: k(`Card ${n}`), col: j, h: true }])];
  const at = (pl) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards', columns: 3 } } } } }, hints: { s01: { cols: { 1440: 3 }, spans: [4, 4, 4], gap: 26, place: pl } }, now: 'x' }).html;
  const html = at(place);
  assert.match(html, /Intro head<\/h2>\s*<p[^>]*>Intro body<\/p>\s*<div class="cards"/, html);
  assert.match(html, /<div class="card"[^>]*>(?:(?!<div class="card").)*?a\.jpg(?:(?!<div class="card").)*?Card a(?:(?!<div class="card").)*?Body a/s, html);
});
check('cards: a full-width intro never pushes card 1 out of the cards when the cards after it don\'t repeat from their first node', () => {
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 900 });
  const p = (t) => ({ kind: 'paragraph', text: t });
  const card = (n, extra) => [img(n), { kind: 'heading', level: 'h2', text: `Card ${n}` }, p(`Body ${n}`), { kind: 'heading', level: 'h3', text: 'Explore more' }, ...extra.map((t) => p(`${t} ${n}`))];
  const stream = [{ kind: 'heading', level: 'h2', text: 'Intro head' }, p('Intro body'), ...card('a', ['One', 'Two', 'Three']), ...card('b', ['One', 'Two', 'Three']), ...card('c', ['One', 'Two'])];
  const place = [{ k: k('Intro head'), col: -1, h: true }, { k: k('Intro body'), col: -1 },
    ...['a', 'b', 'c'].flatMap((n, j) => [{ k: assetKey(`https://x.test/${n}.jpg`), col: j }, { k: k(`Card ${n}`), col: j, h: true }])];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M7', layout: 'cards overlay', columns: 3 } } } } }, hints: { s01: { cols: { 1440: 3 }, spans: [4, 4, 4], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="cards"[^>]*>(?:(?!<\/main>).)*?a\.jpg/s, html);
});
check('cards: the source\'s measured gap outranks a site stylesheet\'s plain .cards gap', () => {
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: [] }] }, tokens, mapping: { pages: { t: { slots: {} } } }, hints: {}, now: 'x' });
  assert.match(html, /\.site-main \.cards\[style\*="--src-gap"\] \{ column-gap: var\(--src-gap\); \}/);
});
check('measure: a single text column the source centres narrow keeps its share of the width at desktop and runs full width on a phone', () => {
  const ordered = [{ kind: 'paragraph', text: 'The key quote' }, { kind: 'text', text: 'Davide Gianni' }];
  const at = (h) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', width: 'wide' } } } } }, hints: { s01: h }, now: 'x' }).html;
  const html = at({ cols: { 1440: 1 }, measure: '66%' });
  assert.match(html, /<section class="band[^"]* measure"[^>]*style="[^"]*--src-measure: 66%/, html);
  assert.match(html, /\.site-main \.band\.measure \[data-slot-body\] \{ max-width: var\(--src-measure\); margin-inline: auto; \}/);
  assert.match(html, /@media \(max-width: [^)]*\) \{[^@]*\.site-main \.band\.measure \[data-slot-body\] \{ max-width: none; \}/);
  assert.doesNotMatch(at({ cols: { 1440: 1 } }), /class="band[^"]* measure"/);
});
check('source columns: the rows around kept tabs render in the source\'s columns', () => {
  const k = (t) => normText(t);
  const img = (n) => ({ kind: 'image', src: `https://x.test/${n}.jpg`, alt: n, rw: 600 });
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Left lead' }, { kind: 'paragraph', text: 'Left body' }, img('a'),
    { kind: 'paragraph', text: 'Panel one' }, { kind: 'paragraph', text: 'Panel two' }];
  const place = [{ k: k('Left lead'), col: 0 }, { k: k('Left body'), col: 0 }, { k: assetKey('https://x.test/a.jpg'), col: 1 }];
  const tabs = { labels: ['One', 'Two'], visible: true, list: null, panels: [[3, 4], [4, 5]] };
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, behaviour: { tabs } }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M16', behaviour: 'tabs' } } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [6, 6], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="src-cols" style="--src-cols: 6fr 6fr; --src-gap: 26px"><div class="src-col">[^]*?Left body[^]*?<\/div><div class="src-col">[^]*?a\.jpg[^]*?<\/div><\/div>\s*<div class="tabs/, html);
  assert.match(html, /\.site-main \.src-cols \{/);
});
check('source columns: a link sharing a heading\'s text takes the link\'s column, even when the source lists the heading first', () => {
  const k = (t) => normText(t);
  const li = (t) => ({ kind: 'listItem', text: t, children: [{ kind: 'cta', text: t, href: '#x' }] });
  const stream = [{ kind: 'heading', level: 'h3', text: 'Jump to section:' }, li('Gastric cancer today'), li('Our approach'),
    { kind: 'heading', level: 'h3', text: 'Gastric cancer today' }, { kind: 'heading', level: 'h3', text: 'We are committed' }];
  const place = [{ k: k('Jump to section:'), col: 0, h: true }, { k: k('Gastric cancer today'), col: 1, h: true }, { k: k('Gastric cancer today'), col: 0 },
    { k: k('Our approach'), col: 0 }, { k: k('We are committed'), col: 1, h: true }];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M11' } } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [4, 8], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="src-col">[^]*?Jump to section:[^]*?Gastric cancer today[^]*?Our approach[^]*?<\/div><div class="src-col">[^]*?Gastric cancer today<\/h3>[^]*?We are committed[^]*?<\/div><\/div>/, html);
});
check('source columns: a heading whose text the source has only on a link (a tab label) never takes that link\'s column', () => {
  const k = (t) => normText(t);
  const stream = [{ kind: 'heading', level: 'h2', text: 'Left' }, { kind: 'paragraph', text: 'Left body' },
    { kind: 'heading', level: 'h2', text: 'Right' }, { kind: 'paragraph', text: 'Right body' },
    { kind: 'paragraph', text: 'Wide note' }, { kind: 'heading', level: 'h3', text: 'Tab one' }];
  const place = [{ k: k('Left'), col: 0, h: true }, { k: k('Left body'), col: 0 }, { k: k('Right'), col: 1, h: true },
    { k: k('Right body'), col: 1 }, { k: k('Wide note'), col: -1 }, { k: k('Tab one'), col: 0, c: true }];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4' } } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [6, 6], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="src-col">[^]*?Left body[^]*?<\/div><div class="src-col">[^]*?Right body[^]*?<\/div><\/div>[^]*?Wide note[^]*?Tab one/, html);
});
check('source columns: a link left alone in the first column after the row runs full width, and the row keeps its columns', () => {
  const k = (t) => normText(t);
  const stream = [{ kind: 'heading', level: 'h2', text: 'Join us' }, { kind: 'paragraph', text: 'Left body' },
    { kind: 'heading', level: 'h2', text: 'Collaborate' }, { kind: 'paragraph', text: 'Right body' }, { kind: 'cta', text: 'Next generation', href: '#n' }];
  const place = [{ k: k('Join us'), col: 0, h: true }, { k: k('Left body'), col: 0 }, { k: k('Collaborate'), col: 1, h: true },
    { k: k('Right body'), col: 1 }, { k: k('Next generation'), col: 0 }];
  const { html } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4' } } } } }, hints: { s01: { cols: { 1440: 2 }, spans: [6, 6], gap: 26, place } }, now: 'x' });
  assert.match(html, /<div class="src-col">[^]*?Join us[^]*?Left body[^]*?<\/div><div class="src-col">[^]*?Collaborate[^]*?Right body[^]*?<\/div><\/div>[^]*?Next generation/, html);
  assert.equal((html.match(/class="src-cols"/g) || []).length, 1, html);
});
check('source columns: a repeat the source keeps in columns on phones stays tiles', () => {
  const k = (t) => normText(t);
  const tile = (t) => [{ kind: 'heading', level: 'h3', text: t }, { kind: 'paragraph', text: `${t} body` }];
  const stream = ['A', 'B', 'C', 'D'].flatMap(tile);
  const place = ['A', 'B', 'C', 'D'].flatMap((t, q) => [{ k: k(t), col: q % 2 }, { k: k(`${t} body`), col: q % 2 }]);
  const at = (cols) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered: stream }] }, tokens, mapping: { pages: { t: { slots: {} } } }, hints: { s01: { cols, spans: [6, 6], gap: 26, place } }, now: 'x' }).html;
  assert.match(at({ 1440: 2, 360: 2 }), /class="band layout-tiles/);
  assert.match(at({ 1440: 2, 360: 1 }), /class="band layout-columns/);
});
check('findRepeat: list items holding only a link stay one list; the lone card after them is still a card', () => {
  const link = (t) => ({ kind: 'listItem', text: t, children: [{ kind: 'cta', text: t, href: `/${t}` }] });
  const card = { kind: 'listItem', text: 'Card', children: [{ kind: 'image', src: 'c.png' }, { kind: 'heading', level: 'h3', text: 'Card' }, { kind: 'paragraph', text: 'p' }] };
  const stream = [{ kind: 'heading', level: 'h2', text: 'Resources' }, link('a'), link('b'), link('c'), card];
  assert.equal(findRepeat(stream), null, 'linked list items are not a repeating card run');
  const { html } = one(stream, { layout: 'cards' });
  assert.equal((html.match(/class="card"/g) || []).length, 1, 'one card, and the links are not cards');
  assert.ok(['a', 'b', 'c'].every((t) => html.includes(`href="/${t}"`)), html);
});
check('findRepeat: tiles each opening on a background image repeat one per image though their captions differ (heading and text, or one link)', () => {
  const tile = (t) => ({ kind: 'image', currentSrc: `${t}.svg`, alt: '', background: true, height: 263 });
  const stream = [{ kind: 'heading', level: 'h2', text: 'Our focus areas' }, { kind: 'heading', level: 'h3', text: 'Learn more' },
    tile('a'), { kind: 'heading', level: 'h2', text: 'A' }, { kind: 'paragraph', text: 'a' },
    tile('b'), { kind: 'cta', text: 'B b', href: '/b', children: [{ kind: 'heading', text: 'B' }, { kind: 'paragraph', text: 'b' }] },
    tile('c'), { kind: 'heading', level: 'h2', text: 'C' }, { kind: 'paragraph', text: 'c' },
    tile('d'), { kind: 'cta', text: 'D d', href: '/d', children: [{ kind: 'heading', text: 'D' }, { kind: 'paragraph', text: 'd' }] }];
  const r = findRepeat(stream);
  assert.deepEqual([r.start, r.count, r.bounds], [2, 4, [2, 5, 7, 10, 12]]);
  const { html } = one(stream, { layout: 'cards' });
  assert.equal((html.match(/class="card[ "]/g) || []).length, 4, html);
});
check('checkMapping: unknown keys at every level', () => {
  const m = structuredClone(goodMapping); m.extra = 1; m.chrome.logo = 'x'; m.pages.login.status = 'mapped'; m.pages.login.slots.s01.rationale = 'why';
  const p = checkMapping(m, { models: { login: model }, chromeModel: chromeM });
  assert.deepEqual(p.map((x) => x.split(':')[0]), ['extra', 'chrome.logo', 'pages.login.status', 'pages.login.slots.s01.rationale']);
  assert.ok(p.every((x) => /unknown key \(allowed: /.test(x)), p.join('\n'));
});
check('checkMapping: bad enums and malformed values, one problem each', () => {
  const m = structuredClone(goodMapping);
  Object.assign(m.chrome, { footerTone: 'neon', navAlign: 'left' });
  Object.assign(m.pages.login.slots.s01, { layout: 'stack carousel', width: 'full', tone: 'blue', heading: 'h9', columns: 0, inset: '80;}', split: '1fr; color:red', module: '' });
  const p = checkMapping(m, { models: { login: model }, chromeModel: chromeM });
  for (const k of ['chrome.footerTone', 'chrome.navAlign', '.layout', '.width', '.tone', '.heading', '.columns', '.inset', '.split', '.module']) assert.ok(p.some((x) => x.includes(`${k}:`)), `${k} reported\n${p.join('\n')}`);
  assert.equal(p.length, 10);
});
check('checkMapping: slots the content model lacks, chrome slots the chrome model lacks, chrome without a model, requested pages missing', () => {
  const m = structuredClone(goodMapping); m.pages.login.slots.s09 = { module: 'M1' }; m.chrome.header = ['h1', 'h7'];
  const p = checkMapping(m, { models: { login: model }, chromeModel: chromeM, slugs: ['login', 'about'] });
  assert.ok(p.includes('pages.login.slots.s09: no slot s09 in the content model (slots: s01)'), p.join('\n'));
  assert.ok(p.some((x) => /^chrome\.header: no slot h7 in the chrome model/.test(x)));
  assert.ok(p.includes('pages.about: missing — the page was requested but mapping.json has no entry'));
  assert.equal(p.length, 3);
  assert.deepEqual(checkMapping({ chrome: { header: ['h1'] }, pages: {} }), ['chrome.header: set but chrome.model is missing — the header renders empty']);
  assert.deepEqual(checkMapping(m, { models: {}, chromeModel: null }).filter((x) => /no slot/.test(x)), [], 'no model → slot ids not checked');
  assert.deepEqual(checkMapping([]), ['(root): mapping.json must be a JSON object']);
  assert.match(checkMapping({ pages: { login: { slots: [] } } })[0], /^pages\.login\.slots: must be an object/);
});
// A minimal reskin project: content model, tokens, mapping (and optional state) under <root>/stardust.
function project({ map = mapping, state = null } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'sr-proj-'));
  const d = join(root, 'stardust', 'reskin');
  mkdirSync(join(d, 'content-model', 'login'), { recursive: true });
  writeFileSync(join(d, 'content-model', 'login', 'content-model.json'), JSON.stringify(model));
  writeFileSync(join(d, 'donor-tokens.json'), JSON.stringify(tokens));
  writeFileSync(join(d, 'mapping.json'), JSON.stringify(map));
  writeFileSync(join(d, 'mapping.md'), '# mapping\n');
  if (state) writeFileSync(join(root, 'stardust', 'state.json'), JSON.stringify(state, null, 2));
  return root;
}
check('--check CLI: valid exit 0 and writes nothing; problems exit 1 one per line; missing mapping exit 2', () => {
  const root = project();
  const ok = spawnSync(process.execPath, [SCRIPT, '--check', 'login'], { cwd: root, encoding: 'utf8' });
  assert.equal(ok.status, 0, ok.stderr); assert.equal(ok.stdout, ''); assert.match(ok.stderr, /ok — 1 page\(s\), 1 slot\(s\)/);
  assert.equal(existsSync(join(root, 'stardust', 'reskin', 'pages')), false, 'nothing rendered');
  const badRoot = project({ map: { pages: { login: { slots: { s01: { tone: 'neon' }, s02: {} } } } } });
  const bad = spawnSync(process.execPath, [SCRIPT, '--check', 'login', 'about'], { cwd: badRoot, encoding: 'utf8' });
  assert.equal(bad.status, 1);
  assert.deepEqual(bad.stdout.trim().split('\n').sort(), [
    'pages.about: missing — the page was requested but mapping.json has no entry',
    'pages.login.slots.s01.tone: "neon" is not dark | light | accent',
    'pages.login.slots.s02: no slot s02 in the content model (slots: s01)',
  ]);
  assert.deepEqual(readdirSync(join(badRoot, 'stardust', 'reskin')).sort(), ['content-model', 'donor-tokens.json', 'mapping.json', 'mapping.md']);
  const none = spawnSync(process.execPath, [SCRIPT, '--check', '--mapping', 'nope.json'], { cwd: root, encoding: 'utf8' });
  assert.equal(none.status, 2); assert.match(none.stderr, /missing mapping\.json: nope\.json/);
  const unk = spawnSync(process.execPath, [SCRIPT, 'login', '--bogus'], { cwd: root, encoding: 'utf8' });
  assert.equal(unk.status, 2); assert.match(unk.stderr, /unknown option --bogus/);
});
check('render and --deploy-map refuse a page --check fails (exit 1, nothing written); another page\'s problem does not block; a card below the copy warns on stderr', () => {
  const root = project({ map: { pages: { login: { slots: { s01: { module: 'M2', tone: 'neon' } } }, about: { slots: { s01: {} } } } } });
  const r = spawnSync(process.execPath, [SCRIPT, 'login'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 1, r.stdout + r.stderr);
  assert.match(r.stderr, /pages\.login\.slots\.s01\.tone: "neon" is not/);
  assert.equal(existsSync(join(root, 'stardust', 'reskin', 'pages')), false, 'nothing rendered');
  const d = spawnSync(process.execPath, [SCRIPT, 'login', '--deploy-map'], { cwd: root, encoding: 'utf8' });
  assert.equal(d.status, 1); assert.equal(d.stdout, ''); assert.match(d.stderr, /tone: "neon"/);
  const other = project({ map: { pages: { login: { slots: { s01: { module: 'M2' } } }, about: { slots: { s01: { tone: 'neon' } } } } } });
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'login'], { cwd: other, encoding: 'utf8' }).status, 0);
  const lone = project({ map: { pages: { login: { slots: { s01: { module: 'M8', layout: 'stack' } } } } } });
  const card = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h3', text: 'F' }, { kind: 'paragraph', text: 'R' }, { kind: 'image', currentSrc: 'https://cdn.example.test/c.png', alt: '', side: null }, { kind: 'heading', level: 'h4', text: 'S' }, { kind: 'paragraph', text: 'T' }] }] };
  writeFileSync(join(lone, 'stardust', 'reskin', 'content-model', 'login', 'content-model.json'), JSON.stringify(card));
  for (const args of [['--check', 'login'], ['login'], ['login', '--deploy-map']]) {
    const x = spawnSync(process.execPath, [SCRIPT, ...args], { cwd: lone, encoding: 'utf8' });
    assert.equal(x.status, 0, `${args.join(' ')}: ${x.stderr}`);
    assert.match(x.stderr, /warning: pages\.login\.slots\.s01: a card\?/, args.join(' '));
    assert.doesNotMatch(x.stdout, /a card\?/, args.join(' '));
  }
});
check('CLI render is unchanged: the default out, the same bytes as render() bar the timestamp', () => {
  const root = project();
  const r = spawnSync(process.execPath, [SCRIPT, 'login'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const html = readFileSync(join(root, 'stardust', 'reskin', 'pages', 'login.html'), 'utf8');
  const strip = (h) => h.replace(/writtenAt: +\S+/, 'writtenAt: T');
  assert.equal(strip(html), strip(render({ ...base, now: 'T' }).html));
});
check('clamped stream nodes: one .clamp box per clamp group with the source line count; the CSS rule only when used', () => {
  const ordered = [
    { kind: 'heading', level: 'h3', text: 'Post' },
    { kind: 'text', parentTag: 'div', text: 'Long body', lineClamp: 3, clampGroup: 1 },
    { kind: 'cta', text: 'https://feed.test/p', absHref: 'https://feed.test/p', lineClamp: 3, clampGroup: 1, sep: ' ' },
    { kind: 'paragraph', text: 'Teaser', lineClamp: 2, clampGroup: 2 },
    { kind: 'paragraph', text: 'Plain' },
  ];
  const html = render({ ...base, model: { sections: [{ slot: 's01', ordered }] } }).html;
  assert.match(html, /<h3 class="heading">Post<\/h3>\n {8}<div class="clamp" style="-webkit-line-clamp: 3"><p class="text">Long body<\/p><p class="aux"><a class="link" href="https:\/\/feed\.test\/p">https:\/\/feed\.test\/p<\/a><\/p><\/div>\n {8}<div class="clamp" style="-webkit-line-clamp: 2"><p class="lead">Teaser<\/p><\/div>\n {8}<p class="lead">Plain<\/p>/);
  assert.match(html, /\n {2}\.site-main \.clamp \{ display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; \}\n/);
  assert.doesNotMatch(render(base).html, /clamp/, 'no clamped node: no box, no rule');
});


// ---- --register (state.json through state.mjs, flow reskin only) ----
const page = (slug, status, type = 'form', extra = {}) => ({ slug, url: `https://example.test/${slug}`, type, status, history: [{ status, at: 'T0' }], ...extra });
const reskinState = (pages) => ({ _provenance: { writtenBy: 'stardust:extract', writtenAt: 'T0' }, site: { originUrl: 'https://example.test/' }, flow: 'reskin', pages });
check('registerRendered: behind → prototyped; a sibling of an approved type → directed; prototyped and later keep their status', () => {
  const P = 'stardust/reskin/pages/x.html'; const opt = { advance, at: 'T1' };
  let st = reskinState([page('login', 'extracted', 'form', { stale: true, staleReason: 'x' })]);
  assert.deepEqual(registerRendered(st, 'login', P, opt), { slug: 'login', from: 'extracted', to: 'prototyped', role: 'page', changed: true });
  assert.equal(st.pages[0].status, 'prototyped'); assert.equal(st.pages[0].prototypePath, P); assert.equal(st.pages[0].stale, false);
  assert.deepEqual(st.pages[0].history.at(-1), { status: 'prototyped', at: 'T1' });
  st = reskinState([page('a', 'approved'), page('b', 'extracted'), page('c', 'directed'), page('d', 'extracted', 'listing')]);
  assert.equal(registerRendered(st, 'b', P, opt).to, 'directed');
  assert.deepEqual(registerRendered(st, 'c', P, opt), { slug: 'c', from: 'directed', to: 'directed', role: 'sibling', changed: true });
  assert.equal(st.pages[2].history.length, 1, 'path only: no history entry');
  assert.equal(registerRendered(st, 'd', P, opt).to, 'prototyped', 'another type is not a sibling');
  for (const s of ['prototyped', 'approved', 'migrated']) {
    const one = reskinState([page('p', s)]); const r = registerRendered(one, 'p', P, opt);
    assert.equal(r.to, s); assert.equal(one.pages[0].history.length, 1); assert.equal(one.pages[0].prototypePath, P);
    assert.equal(registerRendered(one, 'p', P, opt).changed, false, 'idempotent');
  }
  assert.equal(registerRendered(st, 'nope', P, opt), null);
});
check('--register CLI: state gets prototypePath + prototyped (written by stardust:reskin); reskin-ledger record finds the prototype', () => {
  const root = project({ state: reskinState([page('login', 'extracted')]) });
  const r = spawnSync(process.execPath, [SCRIPT, 'login', '--register'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /registered login: prototypePath stardust\/reskin\/pages\/login\.html, extracted → prototyped/);
  const st = JSON.parse(readFileSync(join(root, 'stardust', 'state.json'), 'utf8'));
  assert.equal(st.pages[0].prototypePath, 'stardust/reskin/pages/login.html');
  assert.equal(st.pages[0].status, 'prototyped');
  assert.equal(st._provenance.writtenBy, 'stardust:reskin');
  const rep = join(root, 'stardust', 'reskin', 'reports'); mkdirSync(rep, { recursive: true });
  for (const f of ['content-gate', 'slot-coverage', 'donor-probe', 'parity-gate']) writeFileSync(join(rep, `login-${f}.md`), '**Overall: PASS**\n');
  const led = spawnSync(process.execPath, [LEDGER, 'record', 'login'], { cwd: root, encoding: 'utf8' });
  assert.equal(led.status, 0, led.stderr);
  const L = JSON.parse(readFileSync(join(root, 'stardust', 'reskin', 'ledger.json'), 'utf8'));
  assert.equal(L.pages.login.prototypePath, 'stardust/reskin/pages/login.html');
  assert.match(L.pages.login.prototypeSha, /^[0-9a-f]{12}$/);
  const again = spawnSync(process.execPath, [SCRIPT, 'login', '--register'], { cwd: root, encoding: 'utf8' });
  assert.match(again.stdout, /stays prototyped \(unchanged\)/);
});
check('registerRendered --type: the type is written before the role is decided; re-typing is a change, the same type is not', () => {
  const P = 'stardust/reskin/pages/x.html'; const opt = { advance, at: 'T1' };
  const st = reskinState([page('a', 'approved', 'form'), page('b', 'extracted', null), page('c', 'extracted', null)]);
  assert.deepEqual(registerRendered(st, 'b', P, { ...opt, type: 'form' }), { slug: 'b', from: 'extracted', to: 'directed', role: 'sibling', changed: true, typed: { from: null, to: 'form' } });
  assert.equal(st.pages[1].type, 'form'); assert.equal(st.pages[1].prototypePath, P);
  assert.equal(registerRendered(st, 'c', P, { ...opt, type: 'landing' }).to, 'prototyped', 'a new type is no sibling');
  assert.equal(registerRendered(st, 'c', P, { ...opt, type: 'landing' }).changed, false, 'same type, same path: unchanged');
  const r = registerRendered(st, 'c', P, { ...opt, type: 'article' });
  assert.deepEqual([r.changed, r.typed, st.pages[2].type], [true, { from: 'landing', to: 'article' }, 'article']);
});
check('--register --type CLI: type and prototypePath land in state.json; preflight sees a typed page; --type alone and a conflicting re-type are exit 2', () => {
  const root = project({ state: reskinState([page('login', 'extracted', null)]) });
  const r = spawnSync(process.execPath, [SCRIPT, 'login', '--register', '--type', 'form'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /registered login: prototypePath stardust\/reskin\/pages\/login\.html, type form, extracted → prototyped/);
  const st = JSON.parse(readFileSync(join(root, 'stardust', 'state.json'), 'utf8'));
  assert.deepEqual([st.pages[0].type, st.pages[0].prototypePath, st.pages[0].status, st._provenance.writtenBy], ['form', 'stardust/reskin/pages/login.html', 'prototyped', 'stardust:reskin']);
  const pf = spawnSync(process.execPath, [join(dirname(SCRIPT), 'reskin-preflight.mjs'), '--json'], { cwd: root, encoding: 'utf8' });
  const arche = JSON.parse(pf.stdout).checks.find((c) => c.check === 'archetypes');
  assert.doesNotMatch(arche.detail, /no page has a type/); assert.match(arche.detail, /no approved archetype for form \(login\)/);
  const alone = spawnSync(process.execPath, [SCRIPT, 'login', '--type', 'form'], { cwd: root, encoding: 'utf8' });
  assert.equal(alone.status, 2); assert.match(alone.stderr, /--type needs --register/);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'login', '--register', '--type', 'a b'], { cwd: root, encoding: 'utf8' }).status, 2);
  const approved = project({ state: reskinState([page('login', 'approved', 'form')]) });
  const before = readFileSync(join(approved, 'stardust', 'state.json'), 'utf8');
  const re = spawnSync(process.execPath, [SCRIPT, 'login', '--register', '--type', 'landing'], { cwd: approved, encoding: 'utf8' });
  assert.equal(re.status, 2); assert.match(re.stderr, /login is approved as type "form"/);
  assert.equal(readFileSync(join(approved, 'stardust', 'state.json'), 'utf8'), before);
  assert.equal(existsSync(join(approved, 'stardust', 'reskin', 'pages')), false, 'refused before rendering');
});
check('--register refuses outside flow reskin (exit 2, nothing rendered or written); a slug not in state is noted', () => {
  const st = { ...reskinState([page('login', 'extracted')]), flow: 'redesign' };
  const root = project({ state: st });
  const before = readFileSync(join(root, 'stardust', 'state.json'), 'utf8');
  const r = spawnSync(process.execPath, [SCRIPT, 'login', '--register'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 2); assert.match(r.stderr, /flow is "redesign" — only a flow "reskin" project registers/);
  assert.equal(existsSync(join(root, 'stardust', 'reskin', 'pages')), false);
  assert.equal(readFileSync(join(root, 'stardust', 'state.json'), 'utf8'), before);
  const noState = project();
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'login', '--register'], { cwd: noState, encoding: 'utf8' }).status, 2);
  const other = project({ state: reskinState([page('about', 'extracted')]) });
  const n = spawnSync(process.execPath, [SCRIPT, 'login', '--register'], { cwd: other, encoding: 'utf8' });
  assert.equal(n.status, 0); assert.match(n.stdout, /note: login is not a page in .*state\.json — not registered/);
});


// ---- --deploy-map (deployed-leg.md § Recipe) ----
check('deployMap: one block per module, instances in page (model) order; blocks override; no-module slots apart', () => {
  const m = { blocks: { M1: 'hero' }, pages: { home: { slots: { s04: { module: 'M4' }, s01: { module: 'M1' }, s02: { module: 'M4' }, s03: {}, s05: { module: 'M9' } } } } };
  const mdl = { sections: ['s01', 's02', 's03', 's04', 's05'].map((slot) => ({ slot, ordered: [] })) };
  const r = deployMap(m, 'home', mdl);
  assert.deepEqual(r.blocks.map((b) => [b.block, b.slots]), [['hero', ['s01']], ['m4', ['s02', 's04']], ['m9', ['s05']]]);
  assert.deepEqual(r.unmapped, ['s03']);
  assert.equal(r.args, `--map 'hero=section[data-slot="s01"]' --map 'm4=section[data-slot="s02"],section[data-slot="s04"]' --map 'm9=section[data-slot="s05"]'`);
  assert.deepEqual(deployMap(m, 'home').blocks.map((b) => b.slots), [['s04', 's02'], ['s01'], ['s05']], 'no model: mapping order');
  assert.equal(blockName({ blocks: { M2: 'cards' } }, 'M2'), 'cards'); assert.equal(blockName({}, 'M12'), 'm12');
  assert.throws(() => deployMap(m, 'nope'), /mapping\.json has no pages\.nope/);
  assert.deepEqual(checkMapping({ blocks: { M1: 'Hero Block', M2: 'cards' }, pages: {} }), ['blocks.M1: "Hero Block" is not an EDS block name (lower-case letters, digits, hyphens)']);
});
check('deployMap: donor-modules.md EDS blocks (deploy Step 2) name the blocks; two modules on one block are its variants; default content gets none', () => {
  const eds = donorModulesEds([
    '| # | Module | EDS block | Where seen | Description |', '|---|---|---|---|---|',
    '| M1 | Q&A | accordion | a | d |', '| M2 | Teaser | cards (teaser) | a | d |', '| M3 | Card | cards | a | d |', '| M4 | Button | default content | a | d |',
  ].join('\n'));
  const m = { blocks: { M3: 'columns' }, pages: { home: { slots: { s01: { module: 'M1' }, s02: { module: 'M2' }, s03: { module: 'M4' }, s04: { module: 'M3' }, s05: { module: 'M9' } } } } };
  const r = deployMap(m, 'home', null, eds);
  assert.deepEqual(r.blocks.map((b) => [b.block, b.slots, b.variants]), [['accordion', ['s01'], {}], ['cards', ['s02'], { M2: 'teaser' }], ['columns', ['s04'], {}], ['m9', ['s05'], {}]]);
  assert.deepEqual(r.defaultContent, ['s03']);
  delete m.blocks;
  assert.deepEqual(deployMap(m, 'home', null, eds).blocks.find((b) => b.block === 'cards').modules, ['M2', 'M3']);
  assert.equal(blockName({}, 'M4', eds), null); assert.equal(blockName({}, 'M1', eds), 'accordion');
});
check('--deploy-map CLI: prints the block-roundtrip arguments, writes nothing', () => {
  const root = project({ map: { blocks: { M2: 'form-feature' }, pages: { login: { slots: { s01: { module: 'M2' } } } } } });
  const r = spawnSync(process.execPath, [SCRIPT, 'login', '--deploy-map'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), `--map 'form-feature=section[data-slot="s01"]'`);
  assert.match(r.stderr, /form-feature \(M2\): s01/);
  writeFileSync(join(root, 'stardust', 'reskin', 'donor-modules.md'), '| # | Module | EDS block | Where seen | Description |\n|---|---|---|---|---|\n| M2 | Login | form (login) | a | d |\n');
  writeFileSync(join(root, 'stardust', 'reskin', 'mapping.json'), JSON.stringify({ pages: { login: { slots: { s01: { module: 'M2' } } } } }));
  const e = spawnSync(process.execPath, [SCRIPT, 'login', '--deploy-map'], { cwd: root, encoding: 'utf8' });
  assert.equal(e.stdout.trim(), `--map 'form=section[data-slot="s01"]'`, e.stderr);
  assert.match(e.stderr, /form \(M2: login\): s01/);
  assert.equal(existsSync(join(root, 'stardust', 'reskin', 'pages')), false);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'about', '--deploy-map'], { cwd: root, encoding: 'utf8' }).status, 2);
});


// --localize-images → --register → migrate render with its DEFAULT --proto-dir: the image is bundled, and the
// reskin page still shows it from stardust/reskin/pages/ (src="assets/img/…", mirrored beside the page).
await (async () => {
  const name = 'localized images: src="assets/img/…" displays from reskin/pages and migrate bundles it with default flags';
  const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8cfc0f01f0005000201a1f3a2a40000000049454e44ae426082', 'hex');
  const srv = createServer((q, r) => { r.writeHead(200, { 'content-type': 'image/png' }); r.end(PNG); }).listen(0, '127.0.0.1');
  const run = (cwd, args) => new Promise((ok) => { const c = spawn(process.execPath, args, { cwd }); let out = ''; c.stdout.on('data', (d) => { out += d; }); c.stderr.on('data', (d) => { out += d; }); c.on('close', (status) => ok({ status, out })); });
  let browser;
  try {
    await new Promise((ok) => srv.on('listening', ok));
    const src = `http://127.0.0.1:${srv.address().port}/media/a.png`;
    const m = { metadata: { title: 'Sign in' }, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h1', text: 'Hi' }, { kind: 'image', currentSrc: src, alt: 'A' }] }] };
    const root = project({ state: { ...reskinState([page('login', 'extracted')]), site: { originUrl: 'https://example.test/' } } });
    writeFileSync(join(root, 'stardust', 'reskin', 'content-model', 'login', 'content-model.json'), JSON.stringify(m));
    mkdirSync(join(root, 'stardust', 'canon'), { recursive: true }); writeFileSync(join(root, 'stardust', 'canon', 'canon.css'), ':root { --x: 1; }\n');
    const r = await run(root, [SCRIPT, 'login', '--localize-images', '--register']);
    assert.equal(r.status, 0, r.out);
    const html = readFileSync(join(root, 'stardust', 'reskin', 'pages', 'login.html'), 'utf8');
    assert.match(html, /<img src="assets\/img\/127\.0\.0\.1\/media\/a\.png" data-source-src="http:\/\/127\.0\.0\.1:\d+\/media\/a\.png" alt="A">/);
    for (const d of ['reskin/pages/assets', 'prototypes/assets']) assert.ok(existsSync(join(root, 'stardust', d, 'img', '127.0.0.1', 'media', 'a.png')), d);
    const mg = await run(root, [MIGRATE, 'render', 'login']);
    assert.equal(mg.status, 0, mg.out);
    assert.match(readFileSync(join(root, 'stardust', 'migrated', 'login', 'index.html'), 'utf8'), /<img src="\.\.\/assets\/img\/127\.0\.0\.1\/media\/a\.png"/);
    assert.ok(existsSync(join(root, 'stardust', 'migrated', 'assets', 'img', '127.0.0.1', 'media', 'a.png')), 'bundled into migrated/assets');
    const st = JSON.parse(readFileSync(join(root, 'stardust', 'state.json'), 'utf8'));
    assert.ok(st.migrate.bundledAssets.includes('img/127.0.0.1/media/a.png')); assert.deepEqual(st.migrate.missingAssets, []);
    try {
      const { chromium } = await import('playwright');
      browser = await chromium.launch();
      const pg = await browser.newPage();
      await pg.goto(pathToFileURL(join(root, 'stardust', 'reskin', 'pages', 'login.html')).href);
      assert.equal(await pg.evaluate(() => document.querySelector('main img').naturalWidth), 1, 'image loads from the reskin page');
    } catch (e) { if (!/Cannot find (package|module) 'playwright'/.test(e.message)) throw e; }
    console.log(`✓ ${name}`);
  } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } finally { srv.close(); await browser?.close(); }
})();

// In a browser at 390px: the menu is folded, the toggle opens and closes it.
await (async () => {
  const name = 'mobile menu toggle in a browser at 390px: folded, opens on click, closes again';
  let browser;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 390, height: 800 } });
    await page.route(/^https?:\/\//, (route) => route.abort());
    await page.setContent(brandedHtml(), { waitUntil: 'domcontentloaded' });
    const nav = page.locator('#site-nav');
    const toggle = page.locator('.nav-toggle');
    assert.equal(await nav.isVisible(), false, 'nav folded at 390px');
    await toggle.click();
    assert.equal(await nav.isVisible(), true, 'nav open after a click');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.equal(await page.locator('#site-nav a[href="https://example.test/about"]').isVisible(), true, 'menu links visible');
    await toggle.click();
    assert.equal(await nav.isVisible(), false, 'nav folded after a second click');
    assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
    await page.setViewportSize({ width: 1440, height: 800 });
    assert.equal(await toggle.isVisible(), false, 'no toggle at 1440px');
    assert.equal(await nav.isVisible(), true, 'nav shown at 1440px');
    console.log(`✓ ${name}`);
  } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } finally { await browser?.close(); }
})();

// Source behaviour (content-model.md § Behaviour): a tray and tabs the mapping keeps or drops with a why.
const isiOrdered = [
  { kind: 'heading', level: 'h3', text: 'Safety information' },
  { kind: 'heading', level: 'h4', text: 'Alpha safety' }, { kind: 'paragraph', text: 'Alpha text' },
  { kind: 'heading', level: 'h4', text: 'Beta safety' }, { kind: 'paragraph', text: 'Beta text' },
];
const isiBehaviour = {
  tray: { position: 'fixed', height: 120, toggle: true },
  tabs: { labels: ['Alpha', 'Beta'], visible: false, list: null, panels: [[1, 3], [3, 5]], columns: 2 },
};
const behModel = { metadata: { title: 'ISI', lang: 'en' }, sections: [
  { slot: 's01', ordered: [{ kind: 'heading', level: 'h1', text: 'Top' }, ...Array.from({ length: 30 }, (_, k) => ({ kind: 'paragraph', text: `Filler ${k}` }))] },
  { slot: 's02', ordered: [{ kind: 'paragraph', text: 'Scroll one' }, { kind: 'paragraph', text: 'Scroll two' }], behaviour: { scroll: { maxHeight: 30 } } },
  { slot: 's03', ordered: isiOrdered, behaviour: isiBehaviour },
] };
const behMapping = (s03, s02 = { behaviour: 'scroll' }) => ({ pages: { isi: { slots: { s01: {}, s02, s03 } } } });
const behRender = (s03) => render({ slug: 'isi', model: behModel, tokens, mapping: behMapping(s03), now: '2026-01-01T00:00:00Z' });

check('checkMapping: a source behaviour is kept or dropped with a why, never silently; kept behaviour must exist in the model', () => {
  const at = (s03, s02) => checkMapping(behMapping(s03, s02), { models: { isi: behModel } });
  assert.deepEqual(at({ module: 'M19', behaviour: 'tray tabs' }), []);
  assert.deepEqual(at({ module: 'M19', behaviour: 'tray', dropped: { tabs: 'M19 stacks the panels' } }), ['pages.isi.slots.s03.dropped.tabs: tabs render over any module — keep them (behaviour: "tabs")']);
  assert.deepEqual(at({ module: 'M4', layout: 'cards', behaviour: 'tray', dropped: { tabs: 'the panels are cards' } }), []);
  assert.deepEqual(at({ module: 'M19', behaviour: 'tray' }), ['pages.isi.slots.s03: the source\'s tabs behaviour is neither kept (behaviour: "tabs") nor dropped with a why (dropped.tabs)']);
  assert.deepEqual(at({ behaviour: 'tray tabs' }, {}), ['pages.isi.slots.s02: the source\'s scroll behaviour is neither kept (behaviour: "scroll") nor dropped with a why (dropped.scroll)']);
  assert.deepEqual(at({ behaviour: 'tray tabs scroll' }), ['pages.isi.slots.s03.behaviour: "scroll" — the content model records no scroll for this slot']);
  assert.deepEqual(at({ layout: 'cards', behaviour: 'tray sticky', dropped: { tabs: ' ', modal: 'x' } }), [
    'pages.isi.slots.s03.behaviour: "tray sticky" is not space-separated tray | tabs | accordion | carousel | dialog | scroll',
    'pages.isi.slots.s03.dropped.tabs: needs the why, a non-empty string',
    'pages.isi.slots.s03.dropped.modal: not a behaviour (tray | tabs | accordion | carousel | dialog | scroll)',
  ]);
});

check('a tray heading that is also an in-page link target keeps its toggle named: aria-labelledby follows the id EDS gives it', () => {
  const linked = { ...behModel, sections: behModel.sections.map((sec) => (sec.slot === 's01' ? { ...sec, ordered: [...sec.ordered, { kind: 'cta', text: 'Safety', href: '#isi', absHref: 'https://x.test/p#isi' }] }
    : sec.slot === 's03' ? { ...sec, ordered: [{ ...isiOrdered[0], anchor: 'isi' }, ...isiOrdered.slice(1)] } : sec)) };
  const { html } = render({ slug: 'isi', model: linked, tokens, mapping: behMapping({ module: 'M19', behaviour: 'tray tabs' }), now: '2026-01-01T00:00:00Z' });
  const label = html.match(/class="tray-toggle"[^>]*aria-labelledby="([^"]+)"/)?.[1];
  assert.ok(label, 'the toggle is named by its heading');
  assert.match(html, new RegExp(`<h3 id="${label}"[ >]`), 'aria-labelledby points at the id the heading carries');
  assert.match(html, new RegExp(`href="#${label}"`), 'the in-page link points at the same id');
});

check('render: a kept tray gets a sentinel, an icon toggle named by its heading, the captured height; kept tabs split the stream at the panel ranges; dropped ones render as a stack', () => {
  const { html, warnings } = behRender({ behaviour: 'tray tabs' });
  assert.deepEqual(warnings, []);
  assert.match(html, /<div class="tray-sentinel" aria-hidden="true"><\/div>\s*<section class="band layout-stack width-narrow tray" style="--tray-height: 120px" data-slot="s03" data-behaviour="tray tabs">/);
  assert.match(html, /<button type="button" class="tray-toggle" aria-expanded="false" aria-controls="s03-body" aria-labelledby="s03-title"><svg[^>]*aria-hidden="true"/);
  assert.match(html, /<div class="flow" data-slot-body id="s03-body">\s*<h3 class="heading" id="s03-title">Safety information<\/h3>\s*<div class="tabs tabs-desktop-open" style="--tab-columns: 2">/);
  assert.match(html, /<div class="tab-panel" role="tabpanel" id="s03-panel-1" aria-labelledby="s03-tab-1"><h4 class="heading">Alpha safety<\/h4>\s*<p class="lead">Alpha text<\/p><\/div><div class="tab-panel" role="tabpanel" id="s03-panel-2" aria-labelledby="s03-tab-2" hidden><h4/);
  assert.match(html, /<button type="button" role="tab" id="s03-tab-2" aria-controls="s03-panel-2" aria-selected="false" tabindex="-1">Beta<\/button>/);
  assert.match(html, /class="band layout-stack width-narrow scroll" style="--scroll-max: 30px" data-slot="s02" data-behaviour="scroll"/);
  const dropped = behRender({ behaviour: 'tray', dropped: { tabs: 'M19 stacks' } }).html;
  assert.ok(!dropped.includes('role="tab"') && !dropped.includes('.tab-list {'), 'tabs dropped: no tablist, no tab CSS');
  assert.ok(dropped.includes('.tray.is-pinned {'));
  const none = render({ slug: 'isi', model: behModel, tokens, mapping: { pages: { isi: { slots: {} } } }, now: 'x' }).html;
  assert.ok(!/tray|tab-list|--scroll-max/.test(none), 'nothing kept: no behaviour markup, CSS or script');
  assert.deepEqual(render({ slug: 'isi', model: { ...behModel, sections: [{ slot: 's01', ordered: isiOrdered }] }, tokens, mapping: { pages: { isi: { slots: { s01: { behaviour: 'tray' } } } } }, now: 'x' }).warnings,
    ['s01: behaviour "tray" but the content model records none — ignored']);
});

check('render: a kept accordion puts each header run in a <summary> and runs its panel to the next header; it is dropped only for cards', () => {
  const faq = { slot: 's01', ordered: [
    { kind: 'heading', level: 'h2', text: 'FAQ' },
    { kind: 'heading', level: 'h3', text: 'Q one' }, { kind: 'paragraph', text: 'A one' }, { kind: 'paragraph', text: 'Between' },
    { kind: 'heading', level: 'h3', text: 'Q two' }, { kind: 'paragraph', text: 'A two' }, { kind: 'paragraph', text: 'After' },
  ], behaviour: { accordion: { items: [{ head: [1, 2], panel: [2, 3] }, { head: [4, 5], panel: [5, 6] }] } } };
  const model = { metadata: { title: 'FAQ', lang: 'en' }, sections: [faq] };
  const map = (s01) => ({ pages: { faq: { slots: { s01 } } } });
  const { html, warnings } = render({ slug: 'faq', model, tokens, mapping: map({ module: 'M6', behaviour: 'accordion' }), now: 'x' });
  assert.deepEqual(warnings, []);
  assert.match(html, /FAQ<\/h2>\s*<div class="accordion"><details class="accordion-item"><summary>\s*<h3 class="heading">Q one<\/h3>\s*<\/summary><div class="accordion-panel">\s*<p[^>]*>A one<\/p>\s*<p[^>]*>Between<\/p>\s*<\/div><\/details><details class="accordion-item"><summary>\s*<h3 class="heading">Q two/);
  assert.match(html, /<\/details><\/div>\s*<p[^>]*>After<\/p>/);
  assert.ok(html.includes('data-behaviour="accordion"') && html.includes('.accordion-item > summary {'));
  assert.match(html, /\.site-main \.accordion-item:not\(\[open\]\) > \.accordion-panel \{ display: none; \}/, 'a closed panel has no box, as in the source');
  const at = (s01) => checkMapping(map(s01), { models: { faq: model } });
  assert.deepEqual(at({ module: 'M2', dropped: { accordion: 'M2 is text' } }), ['pages.faq.slots.s01.dropped.accordion: an accordion renders over any module but cards — keep it (behaviour: "accordion")']);
  assert.deepEqual(at({ module: 'M4', layout: 'cards', dropped: { accordion: 'the items are cards' } }), []);
  const one = { ...faq, behaviour: { accordion: { items: [{ head: [1, 2], panel: [2, 3] }] } } };
  const flat = render({ slug: 'faq', model: { ...model, sections: [one] }, tokens, mapping: map({ behaviour: 'accordion' }), now: 'x' });
  assert.deepEqual(flat.warnings, ['s01: accordion kept but the capture has no header and panel range for every item — rendered as a stack']);
  assert.ok(!flat.html.includes('<details'));
  const single = render({ slug: 'faq', model: { ...model, sections: [{ ...one, behaviour: { accordion: { ...one.behaviour.accordion, one: true } } }] }, tokens, mapping: map({ behaviour: 'accordion' }), now: 'x' });
  assert.deepEqual(single.warnings, []);
  assert.match(single.html, /<div class="accordion"><details class="accordion-item"><summary>\s*<h3 class="heading">Q one<\/h3>\s*<\/summary><div class="accordion-panel">\s*<p[^>]*>A one<\/p>\s*<\/div><\/details><\/div>\s*<p[^>]*>Between<\/p>/);
});

check('render: a kept accordion whose items each sit inside one card stays collapsed in that card', () => {
  const card = (k) => [{ kind: 'image', src: `https://example.com/${k}.png`, alt: '' }, { kind: 'heading', level: 'h3', text: `Area ${k}` },
    { kind: 'paragraph', text: `Teaser ${k}` }, { kind: 'heading', level: 'h4', text: 'Explore more' }, { kind: 'paragraph', text: `Panel ${k}` }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Focus areas' }, ...[1, 2, 3].flatMap(card)];
  const items = [1, 2, 3].map((_, k) => ({ head: [4 + 5 * k, 5 + 5 * k], panel: [5 + 5 * k, 6 + 5 * k] }));
  const { html, warnings } = render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, behaviour: { accordion: { items } } }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M7', layout: 'cards', behaviour: 'accordion' } } } } }, now: 'x' });
  assert.deepEqual(warnings, []);
  for (const k of [1, 2, 3]) assert.match(html, new RegExp(`<div class="card">[^]*?Teaser ${k}[^]*?<details class="accordion-item"><summary>[^]*?Explore more[^]*?</summary><div class="accordion-panel">[^]*?Panel ${k}[^]*?</div></details>\\s*</div>`), html);
  assert.match(html, /data-behaviour="accordion"/);
});
check('render: a cards slot whose items differ in length, with no repeat, renders in the source\'s columns', () => {
  const k = (t) => normText(t);
  const card = (n, links) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: '' }, { kind: 'heading', level: 'h3', text: `Card ${n}` }, { kind: 'paragraph', text: `Body ${n}` },
    ...Array.from({ length: links }, (_, j) => ({ kind: 'cta', text: `Link ${n}${j}`, href: `/${n}${j}` }))];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Angles' }, { kind: 'paragraph', text: 'Intro body' }, ...card('a', 3), ...card('b', 2)];
  const place = [{ k: k('Angles'), col: -1, h: true }, { k: k('Intro body'), col: -1 },
    ...['a', 'b'].flatMap((n, j) => [{ k: assetKey(`https://x.test/${n}.jpg`), col: j }, { k: k(`Card ${n}`), col: j, h: true }])];
  const at = (h) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M6', layout: 'cards', width: 'wide' } } } } }, hints: { s01: h }, now: 'x' });
  const { html } = at({ cols: { 1440: 2 }, spans: [6, 6], gap: 26, place });
  assert.match(html, /Intro body<\/p>\s*<div class="src-cols"[^>]*><div class="src-col">[^]*?a\.jpg[^]*?Link a2[^]*?<\/div><div class="src-col">[^]*?b\.jpg[^]*?Link b1/, html);
  assert.doesNotMatch(at({}).html, /class="src-cols"/);
});
check('render: a stack whose kept accordion items each sit in their own source column renders as cards, each item collapsed in its card', () => {
  const k = (t) => normText(t);
  const card = (n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: '' }, { kind: 'heading', level: 'h3', text: `Disease ${n}` }, { kind: 'paragraph', text: `Panel ${n}` }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Diseases' }, { kind: 'paragraph', text: 'Intro body' }, ...['a', 'b', 'c'].flatMap(card), { kind: 'paragraph', text: 'References' }];
  const items = [0, 1, 2].map((j) => ({ head: [3 + 3 * j, 4 + 3 * j], panel: [4 + 3 * j, 5 + 3 * j] }));
  const place = [{ k: k('Diseases'), col: -1, h: true }, { k: k('Intro body'), col: -1 },
    ...['a', 'b', 'c'].flatMap((n, j) => [{ k: assetKey(`https://x.test/${n}.jpg`), col: j }, { k: k(`Disease ${n}`), col: j, h: true }]), { k: k('References'), col: -1 }];
  const at = (h) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, behaviour: { accordion: { items } } }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M4', layout: 'stack', behaviour: 'accordion' } } } } }, hints: { s01: h }, now: 'x' });
  const { html, warnings } = at({ cols: { 1440: 3 }, spans: [4, 4, 4], gap: 26, place });
  assert.deepEqual(warnings, []);
  assert.match(html, /Intro body<\/p>\s*<div class="cards"/, html);
  for (const n of ['a', 'b', 'c']) assert.match(html, new RegExp(`<div class="card">[^]*?${n}\\.jpg[^]*?<details class="accordion-item"><summary>[^]*?Disease ${n}[^]*?</summary><div class="accordion-panel">[^]*?Panel ${n}[^]*?</div></details>\\s*</div>`), html);
  assert.match(html, /<\/div><\/div>\s*<p[^>]*>References<\/p>/, html);
  assert.doesNotMatch(at({ cols: { 1440: 1 } }).html, /class="cards"/);
});
check('render: tabs keep their panels and each panel\'s repeat renders as cards', () => {
  const card = (k) => [{ kind: 'heading', level: 'h3', text: `Card ${k}` }, { kind: 'image', src: `https://example.com/${k}.png`, alt: '' }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Products' }, ...[1, 2, 3, 4, 5, 6].flatMap(card)];
  const model = { metadata: { title: 'Products', lang: 'en' }, sections: [{ slot: 's01', ordered, behaviour: { tabs: { labels: ['One', 'Two'], visible: true, list: null, panels: [[1, 7], [7, 13]] } } }] };
  const { html, warnings } = render({ slug: 'prod', model, tokens, mapping: { pages: { prod: { slots: { s01: { module: 'M7', layout: 'cards', behaviour: 'tabs' } } } } }, now: 'x' });
  assert.deepEqual(warnings, []);
  const panels = html.split('role="tabpanel"').slice(1);
  assert.equal(panels.length, 2);
  for (const panel of panels) {
    assert.match(panel, /^[^>]*>\s*<div class="cards" style="--cards-columns: 3">/);
    assert.equal(panel.split('<div class="card">').length - 1, 3, panel);
  }
  const plain = [{ kind: 'heading', level: 'h2', text: 'Products' }, { kind: 'heading', level: 'h3', text: 'A' }, { kind: 'paragraph', text: 'a' }, { kind: 'heading', level: 'h3', text: 'B' }, { kind: 'paragraph', text: 'b' }];
  const flat = render({ slug: 'prod', model: { ...model, sections: [{ slot: 's01', ordered: plain, behaviour: { tabs: { labels: ['A', 'B'], visible: true, list: null, panels: [[1, 3], [3, 5]] } } }] }, tokens, mapping: { pages: { prod: { slots: { s01: { module: 'M7', layout: 'cards', behaviour: 'tabs' } } } } }, now: 'x' });
  assert.deepEqual(flat.warnings, ['s01: layout "cards" but no tab panel holds a repeating run — panels rendered as a stack']);
  assert.ok(flat.html.includes('role="tabpanel"') && !flat.html.includes('<div class="cards"'));
});
check('render: the shown tab panel lays its cards out in the source\'s rows when the rows change shape', () => {
  const k = (t) => normText(t);
  const card = (n) => [{ kind: 'image', src: `https://x.test/${n}.jpg`, alt: '', rw: 600 }, { kind: 'heading', level: 'h3', text: `Card ${n}` }];
  const shown = ['a', 'b', 'c', 'd', 'e', 'f', 'g']; const hidden = ['p', 'q', 'r'];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Modalities' }, ...shown.flatMap(card), ...hidden.flatMap(card)];
  const p = (key, r, col, y, extra = {}) => ({ k: key, r, col, y, b: y + 30, ...extra });
  const rows = { shapes: [{ spans: [4, 4, 4], gap: 26 }, { spans: [3, 3, 3, 3], gap: 26 }], place: [p(k('Modalities'), -1, -1, 0, { h: true }),
    ...shown.flatMap((n, j) => { const r = j < 3 ? 0 : 1; const col = r ? j - 3 : j; const y = r ? 400 : 100; return [p(assetKey(`https://x.test/${n}.jpg`), r, col, y), p(k(`Card ${n}`), r, col, y + 200, { h: true })]; })] };
  const model = { metadata: {}, sections: [{ slot: 's01', ordered, behaviour: { tabs: { labels: ['One', 'Two'], visible: true, list: null, panels: [[1, 15], [15, 21]] } } }] };
  const at = (hint) => render({ slug: 't', model, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M7', layout: 'cards', behaviour: 'tabs', columns: 4 } } } } }, hints: { s01: { cols: { 1440: 4 }, ...hint } }, now: 'x' }).html;
  const [one, two] = at({ rows }).split('role="tabpanel"').slice(1);
  assert.match(one, /<div class="src-cols" style="--src-cols: 4fr 4fr 4fr; --src-gap: 26px">[^]*?a\.jpg[^]*?c\.jpg[^]*?<\/div>\s*<div class="src-cols" style="--src-cols: 3fr 3fr 3fr 3fr; --src-gap: 26px">[^]*?d\.jpg[^]*?g\.jpg/, one);
  assert.match(two, /^[^>]*>\s*<div class="cards"/, 'a hidden panel the source rows do not place stays a card grid');
  assert.doesNotMatch(at({}), /src-cols/, 'without source rows the panel stays a card grid');
});

check('render: a tab panel keeps the image the source sets beside its text beside it, not as the band image', () => {
  const pane = (k, side) => [{ kind: 'heading', level: 'h3', text: `Year ${k}` }, { kind: 'image', src: `https://example.com/${k}.png`, alt: `Cover ${k}`, side }, { kind: 'paragraph', text: `Report ${k}` }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Reports' }, ...pane(1, 'left'), ...pane(2, 'right'), ...pane(3, null)];
  const model = { metadata: { title: 'Reports', lang: 'en' }, sections: [{ slot: 's01', ordered, behaviour: { tabs: { labels: ['1', '2', '3'], visible: true, list: null, panels: [[1, 4], [4, 7], [7, 10]] } } }] };
  const { html, warnings } = render({ slug: 'rep', model, tokens, mapping: { pages: { rep: { slots: { s01: { module: 'M16', layout: 'media-band', behaviour: 'tabs' } } } } }, now: 'x' });
  assert.deepEqual(warnings, []);
  assert.ok(!html.includes('class="band-img"'), 'no panel image becomes the band image');
  const [, p1, p2, p3] = html.split('role="tabpanel"');
  assert.match(p1, /<div class="tab-split media-left"><img[^>]*class="split-img"[^>]*1\.png[^>]*><div class="tab-split-text">\s*<h3[^>]*>Year 1<\/h3>\s*<p[^>]*>Report 1<\/p>\s*<\/div><\/div>/);
  assert.match(p2, /<div class="tab-split"><div class="tab-split-text">\s*<h3[^>]*>Year 2<\/h3>\s*<p[^>]*>Report 2<\/p>\s*<\/div><img[^>]*class="split-img"[^>]*2\.png[^>]*><\/div>/);
  assert.ok(!p3.includes('tab-split') && p3.includes('3.png'), 'an image with no side stays in the panel flow');
  assert.ok(html.includes('.site-main .tab-split {'));
});

// In a browser: the tray pins to the bottom edge at load, docks in-flow at the end, and under the measure attribute it
// is in-flow and expanded; tabs show side by side at desktop width and switch at 390px.
await (async () => {
  const name = 'kept tray and tabs in a browser: pinned at load, toggle opens, docked at the end, in-flow under data-stardust-measure; tabs grid at 1400, switch at 390';
  let browser;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch();
    const page = await browser.newPage({ viewport: { width: 1400, height: 700 } });
    await page.route(/^https?:\/\//, (route) => route.abort());
    await page.setContent(behRender({ behaviour: 'tray tabs' }).html, { waitUntil: 'domcontentloaded' });
    const tray = page.locator('section[data-slot="s03"]');
    const box = () => tray.evaluate((e) => { const r = e.getBoundingClientRect(); return { pos: getComputedStyle(e).position, bottom: Math.round(r.bottom), h: Math.round(r.height) }; });
    await page.waitForFunction(() => document.querySelector('.tray').classList.contains('is-pinned'));
    assert.deepEqual(await box(), { pos: 'fixed', bottom: 700, h: 120 }, 'pinned to the bottom edge at the captured height');
    const toggle = page.locator('.tray-toggle');
    await toggle.click();
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
    assert.ok((await box()).h > 120, 'open: taller than the captured height');
    assert.equal(await page.locator('#s03-panel-2').isVisible(), true, 'desktop: both panels shown, side by side');
    assert.equal(await page.locator('.tab-list').isVisible(), false, 'desktop: tablist hidden as in the source');
    const { measurePrep, measureRestore } = await import('../source-normalize.mjs');
    await page.evaluate(measurePrep, { scopes: 'main' });
    assert.equal((await box()).pos, 'relative', 'measurePrep: in-flow');
    assert.equal(await toggle.isVisible(), false, 'measurePrep: no toggle');
    await page.evaluate(measureRestore);
    assert.equal(await page.evaluate(() => document.documentElement.hasAttribute('data-stardust-measure')), false, 'measureRestore clears the attribute');
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForFunction(() => !document.querySelector('.tray').classList.contains('is-pinned'));
    assert.equal((await box()).pos, 'relative', 'docked in-flow at the end');
    await page.setViewportSize({ width: 390, height: 700 });
    assert.equal(await page.locator('#s03-panel-2').isVisible(), false, 'mobile: second panel hidden');
    await page.locator('#s03-tab-2').click();
    assert.equal(await page.locator('#s03-panel-2').isVisible(), true, 'mobile: tab switches');
    assert.equal(await page.locator('#s03-panel-1').isVisible(), false);
    console.log(`✓ ${name}`);
  } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } finally { await browser?.close(); }
})();

{
  const photoModel = (rw, src = 'https://cdn.example.test/p/photo.jpg') => ({ ...model, sections: [{ slot: 's01', ordered: [
    { kind: 'paragraph', children: [{ kind: 'text', text: 'Before' }, { kind: 'image', currentSrc: src, alt: 'P', rw }, { kind: 'text', text: 'After' }] }] }] });
  check('inline photo: a paragraph image ≥ 120 wide renders as media between closed paragraphs, not an icon', () => {
    const html = render({ ...base, model: photoModel(400) }).html;
    assert.match(html, /Before<\/p><figure class="media"><img [^>]*alt="P"><\/figure><p class="lead">After/);
    assert.doesNotMatch(html, /class="icon"/);
  });
  check('inline photo: a small inline image stays an icon', () => {
    assert.match(render({ ...base, model: photoModel(24) }).html, /<img class="icon" [^>]*alt="P">/);
  });
  check('inline icon: a measured icon keeps its source width, an unmeasured one the text size', () => {
    const html = render({ ...base, model: photoModel(100) }).html;
    assert.match(html, /<img class="icon" style="--icon-size: 100px" [^>]*alt="P">/);
    assert.match(html, /\.site-main img\.icon\[style\] \{ width: var\(--icon-size\); height: auto; \}/);
    assert.doesNotMatch(render({ ...base, model: photoModel(0) }).html, /<img class="icon" style=/);
  });
  check('inline photo: an unmeasured image the source hints list as media renders as media', () => {
    const html = render({ ...base, model: photoModel(0, 'https://cdn.example.test/p/big.jpg?w=200'), hints: { s01: { media: ['https://cdn.example.test/p/big.jpg'] } } }).html;
    assert.match(html, /<figure class="media"><img [^>]*alt="P"><\/figure>/);
  });
  check('inline photo: an image alone in a paragraph leaves no empty paragraph', () => {
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'paragraph', children: [{ kind: 'image', currentSrc: 'https://cdn.example.test/p/x.jpg', alt: 'X', rw: 500 }] }] }] };
    assert.doesNotMatch(render({ ...base, model: m }).html, /<p[^>]*><\/p>/);
  });
}

{
  // Three repeating heading + paragraph items: the stream a 3-across source band captures.
  const threeUp = { ...model, sections: [{ slot: 's01', ordered: [1, 2, 3].flatMap((k) => [{ kind: 'heading', level: 'h3', text: `Item ${k}` }, { kind: 'paragraph', text: `Copy ${k}` }]) }] };
  const mapNone = { pages: { login: { slots: { s01: {} } } } };
  const cols3 = { s01: { cols: { 1440: 3, 360: 1 }, spans: [4, 4, 4], tone: null, bgMedia: false, minH: null, display: [], media: [] } };
  check('hints: an unmapped slot the source lays 3 across renders as tiles spanning 4 each, one column on a phone', () => {
    const html = render({ ...base, model: threeUp, mapping: mapNone, hints: cols3 }).html;
    assert.match(html, /class="band layout-tiles /);
    assert.equal((html.match(/class="tile" style="--tile-span: 4"/g) || []).length, 3);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main \.tiles > \* \{ grid-column: 1 \/ -1; \}/);
    assert.doesNotMatch(html, /tiles-keep/);
  });
  check('hints: a mapped layout wins over the source columns', () => {
    const html = render({ ...base, model: threeUp, mapping: { pages: { login: { slots: { s01: { layout: 'stack' } } } } }, hints: cols3 }).html;
    assert.match(html, /class="band layout-stack /);
    assert.doesNotMatch(html, /class="tile"/);
  });
  check('hints: mapped tiles the capture has none for are laid out from the source columns; without them the slot stacks with a warning', () => {
    const tiles = { pages: { login: { slots: { s01: { layout: 'tiles' } } } } };
    const { html, warnings } = render({ ...base, model: threeUp, mapping: tiles, hints: cols3 });
    assert.match(html, /class="band layout-tiles /);
    assert.equal((html.match(/class="tile" style="--tile-span: 4"/g) || []).length, 3, html);
    assert.deepEqual(warnings.filter((w) => /tiles/.test(w)), []);
    const bare = render({ ...base, model: threeUp, mapping: tiles });
    assert.doesNotMatch(bare.html, /class="tile"/);
    assert.match(bare.warnings.join('\n'), /layout "tiles" but the capture records no tiles — rendered as a stack/);
  });
  check('phones: a tile grid collapses to one track and cards to minmax(0, 1fr), so 11 gutters never set a page wider than a phone', () => {
    const html = render({ ...base, model: threeUp, mapping: mapNone, hints: cols3 }).html;
    const phone = html.slice(html.indexOf('@media (max-width: 900px)'));
    assert.match(phone, /\.site-main \.tiles \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    assert.match(phone, /\.site-main \.cards \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    assert.match(phone, /\.site-main \.layout-split \.panel \{ grid-template-columns: minmax\(0, 1fr\); \}/);
    assert.match(phone, /\.site-main :is\(p, li, td\) \{ overflow-wrap: anywhere; \}/);
    const keep = render({ ...base, model: threeUp, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: { 1440: 3, 360: 2 } } } }).html;
    assert.match(keep.slice(keep.indexOf('@media (max-width: 900px)')), /\.site-main \.tiles:not\(\.tiles-keep\) \{ grid-template-columns: minmax\(0, 1fr\); \}[\s\S]*\.site-main \.tiles-keep \{ column-gap: min\(40px, calc\(100% \/ 22\)\); \}/);
  });
  check('hints: 2 columns at 360 keep 2 columns on a phone', () => {
    const html = render({ ...base, model: threeUp, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: { 1440: 3, 360: 2 } } } }).html;
    assert.match(html, /<div class="tiles tiles-keep" style="--tile-span-sm: 6">/);
    assert.match(html, /\.site-main \.tiles-keep > \* \{ grid-column: span var\(--tile-span-sm\); \}/);
  });
  check('phones: capture tiles keep the columns the source keeps at 360 and stack where the source stacks', () => {
    const fourUp = { ...model, sections: [{ slot: 's01', ordered: [1, 2, 3, 4].flatMap((k) => [{ kind: 'heading', level: 'h3', text: `Phase ${k}` }, { kind: 'paragraph', text: `Copy ${k}` }]), tiles: [0, 2, 4, 6].map((a) => ({ range: [a, a + 2], row: 0, width: 280 })) }] };
    const tiled = { pages: { login: { slots: { s01: { layout: 'tiles' } } } } };
    const at = (c360) => render({ ...base, model: fourUp, mapping: tiled, hints: { s01: { ...cols3.s01, cols: { 1440: 4, 360: c360 }, spans: null } } }).html;
    assert.match(at(4), /<div class="tiles tiles-keep" style="--tile-span-sm: 3">/);
    assert.doesNotMatch(at(1), /tiles-keep/);
    assert.doesNotMatch(render({ ...base, model: fourUp, mapping: tiled }).html, /tiles-keep/, 'no source measurement: phones stack');
    // The source turns the tiles into tabs on a phone (hints tabsSm): columns at desktop, tabs below 900px.
    const tabbed = render({ ...base, model: fourUp, mapping: tiled, hints: { s01: { ...cols3.s01, cols: { 1440: 4, 360: 1 }, spans: null, tabsSm: ['Phase 1', 'Phase 2', 'Phase 3', 'Phase 4'] } } }).html;
    assert.match(tabbed, /<div class="tabs tabs-desktop-open tabs-row" style="--tab-columns: 4"><div class="tab-list" role="tablist"><button type="button" role="tab" id="s01-tab-1"[^>]*>Phase 1<\/button>/);
    assert.equal((tabbed.match(/class="tab-panel"/g) || []).length, 4);
    assert.match(tabbed, /\.site-main \.tabs-row \.tab-list \{ display: grid; grid-auto-flow: column; grid-auto-columns: minmax\(0, 1fr\); \}/, 'the source\'s one tab row stays one row on a phone');
    assert.match(tabbed, /closest\('\.site-main \.tab-list \[role="tab"\]'\)/, 'the tab script ships');
    const wrong = render({ ...base, model: fourUp, mapping: tiled, hints: { s01: { ...cols3.s01, cols: { 1440: 4, 360: 1 }, spans: null, tabsSm: ['Phase 1', 'Phase 2'] } } }).html;
    assert.doesNotMatch(wrong, /class="tabs/, 'labels that do not cover every tile: tiles');
  });
  check('hints: the source band tone applies when neither the mapping nor the capture sets one; the mapping wins', () => {
    const dark = { s01: { ...cols3.s01, cols: {}, tone: 'dark' } };
    assert.match(render({ ...base, mapping: mapNone, hints: dark }).html, /class="band [^"]*tone-dark/);
    const light = render({ ...base, mapping: { pages: { login: { slots: { s01: { tone: 'light' } } } } }, hints: dark }).html;
    assert.match(light, /class="band [^"]*tone-light/);
    assert.doesNotMatch(light, /class="band [^"]*tone-dark/);
  });
  check('hints: a paragraph the source sets large renders emphasis-large', () => {
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'paragraph', text: '180' }, { kind: 'paragraph', text: 'countries' }] }] };
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, display: ['180'] } } }).html;
    assert.match(html, /<p class="lead emphasis-large">180<\/p>/);
    assert.match(html, /<p class="lead">countries<\/p>/);
    assert.match(html, /\.site-main \.emphasis-large \{/);
  });
  check('hints: a paragraph the capture marks small that the source sets at body size (notSmall) renders at body size', () => {
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'paragraph', text: 'An intro', small: true }, { kind: 'paragraph', text: 'Fine print', small: true }] }] };
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, notSmall: ['an intro'] } } }).html;
    assert.match(html, /<p class="lead">An intro<\/p>/);
    assert.match(html, /<p class="lead small">Fine print<\/p>/);
  });
  check('hints: a heading takes the source\'s size over body text at each width, on the kit\'s body size', () => {
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Intro line' }, { kind: 'heading', level: 'h3', text: 'Other' }] }] };
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, size: { 1440: { 'intro line': 1.44 }, 360: { 'intro line': 1.25 } } } } }).html;
    assert.match(html, /<h2 class="heading src-size" style="--src-fs: 1\.44; --src-fs-sm: 1\.25">Intro line<\/h2>/);
    assert.match(html, /<h3 class="heading">Other<\/h3>/);
    assert.match(html, /\.site-main :is\(h1, h2, h3, h4, h5, h6\)\.heading\.src-size \{ font-size: calc\([^;]*\* var\(--src-fs\)\); \}/);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main :is\(h1, h2, h3, h4, h5, h6\)\.heading\.src-size \{ font-size: calc\([^;]*\* var\(--src-fs-sm, var\(--src-fs\)\)\); \}/);
  });
  check('hints: two headings that share their text take the size of their own level', () => {
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Topic' }, { kind: 'heading', level: 'h3', text: 'Topic' }] }] };
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, size: { 1440: { topic: 1.25, '<h2>topic': 2, '<h3>topic': 1.25 } } } } }).html;
    assert.match(html, /<h2 class="heading src-size" style="--src-fs: 2">Topic<\/h2>/);
    assert.match(html, /<h3 class="heading src-size" style="--src-fs: 1\.25">Topic<\/h3>/);
  });
  check('hints: display text takes the source\'s size over body text at each width, not the kit\'s display size', () => {
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'paragraph', text: 'A long quote' }, { kind: 'paragraph', text: '180', emphasis: 'large' }] }] };
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, display: ['a long quote', '180'], size: { 1440: { 'a long quote': 2 }, 360: { 'a long quote': 1.25 } } } } }).html;
    assert.match(html, /<p class="lead emphasis-large src-size" style="--src-fs: 2; --src-fs-sm: 1\.25">A long quote<\/p>/);
    assert.match(html, /<p class="lead emphasis-large">180<\/p>/);
    assert.match(html, /\.site-main \.emphasis-large\.src-size \{ font-size: calc\([^;]*\* var\(--src-fs\)\); \}/);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main \.emphasis-large\.src-size \{ font-size: calc\([^;]*\* var\(--src-fs-sm, var\(--src-fs\)\)\); \}/);
  });
  check('hints: buttons the source sets side by side render in one wrapping row; without the hint each stands alone', () => {
    const b = (text) => ({ kind: 'cta', text, absHref: `https://example.test/${text.replace(/\W/g, '')}`, buttonLike: true });
    const m = { ...model, sections: [{ slot: 's01', ordered: [b('One'), b('Two'), b('Three'), { kind: 'paragraph', text: 'After' }, b('Four')] }] };
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, ctaRow: true } } }).html;
    assert.match(html, /<div class="actions actions-row"><a class="[^"]*" href="[^"]*One">One<\/a><a class="[^"]*" href="[^"]*Two">Two<\/a><a class="[^"]*" href="[^"]*Three">Three<\/a><\/div>/);
    assert.match(html, /<div class="actions"><a class="[^"]*" href="[^"]*Four">Four<\/a><\/div>/);
    assert.match(html, /\.site-main \.actions-row \{ display: flex; flex-wrap: wrap; gap: 16px; \}/);
    const solo = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {} } } }).html;
    assert.doesNotMatch(solo, /actions-row/);
  });
  check('hints: icon links the source sets side by side render as one grid, a column each; phones stack them; without the hint each stands alone', () => {
    const il = (text) => ({ kind: 'cta', text, absHref: `https://example.test/${text}`, children: [{ kind: 'image', currentSrc: `https://example.test/${text}.svg`, alt: text, rw: 100 }, { kind: 'paragraph', text }] });
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Areas' }, il('Lungs'), il('Heart'), il('Gut'), { kind: 'paragraph', text: 'After' }] }] };
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, ctaRow: true } } }).html;
    const grid = html.match(/<div class="icon-links" style="--icon-links: 3">([\s\S]*?)<\/div>/);
    assert.ok(grid, 'one icon-links grid of 3');
    assert.equal((grid[1].match(/<a class="link icon-link" href="[^"]*"><img class="icon"[^>]*>/g) || []).length, 3);
    assert.doesNotMatch(grid[1], /After/);
    assert.match(html, /\.site-main \.icon-links \{ display: grid; grid-template-columns: repeat\(var\(--icon-links\), minmax\(0, 1fr\)\);/);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main \.icon-links \{ grid-template-columns: 1fr; \}/);
    assert.doesNotMatch(render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {} } } }).html, /icon-links/);
  });
  check('hints: a row of icon links the source sets well below its text keeps that gap', () => {
    const il = (text) => ({ kind: 'cta', text, absHref: `https://example.test/${text}`, children: [{ kind: 'image', currentSrc: `https://example.test/${text}.svg`, alt: text, rw: 22 }, { kind: 'paragraph', text }] });
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'paragraph', text: 'Choose your entity' }, il('Spain'), il('Mexico')] }] };
    const rows = (y) => ({ shapes: [{ spans: [6, 6], gap: 51 }], place: [{ k: normText('Choose your entity'), r: -1, col: -1, y: 124, b: 144 }, { k: normText('Spain'), r: 0, col: 0, y, b: y + 27, c: true }, { k: normText('Mexico'), r: 0, col: 1, y, b: y + 27, c: true }] });
    const cards = { pages: { login: { slots: { s01: { module: 'M6', layout: 'cards' } } } } };
    const at = (y) => render({ ...base, model: m, mapping: cards, hints: { s01: { ...cols3.s01, cols: {}, ctaRow: true, rows: rows(y) } } }).html;
    assert.match(at(301), /<div class="icon-links" style="--icon-links: 2; --gap-above: 157px">/);
    assert.match(at(301), /\.site-main \.icon-links \{[^}]*margin: var\(--gap-above, 24px\) 0 0;/);
    assert.match(at(170), /<div class="icon-links" style="--icon-links: 2">/, 'an ordinary gap keeps the default');
  });
  check('hints: images the source sets side by side (imgRow) render with their captions as one grid, that many across; phones take the source\'s count there', () => {
    const pic = (k) => ({ kind: 'image', currentSrc: `https://example.test/${k}.jpg`, alt: k, rw: 400 });
    const cap = (k) => ({ kind: 'paragraph', text: k, children: [{ kind: 'cta', text: `Story ${k}`, absHref: `https://example.test/${k}` }] });
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Events' }, pic('a'), cap('a'), pic('b'), cap('b'), pic('c'), cap('c'), { kind: 'paragraph', text: 'After' }] }] };
    const row = (n) => Object.fromEntries(['a', 'b', 'c'].map((k) => [assetKey(`https://example.test/${k}.jpg`), { 1440: n, 360: 1 }]));
    const html = render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, imgRow: row(2) } } }).html;
    const grid = html.match(/<div class="media-grid" style="--media-grid: 2; --media-grid-sm: 1">([\s\S]*?)<\/div>\s*<p class="lead">After/);
    assert.ok(grid, 'one media grid of 2, the closing text after it');
    assert.equal((grid[1].match(/<div class="media-grid-item"><figure[\s\S]*?Story [abc]/g) || []).length, 3);
    assert.match(html, /\.site-main \.media-grid \{ display: grid; grid-template-columns: repeat\(var\(--media-grid\), minmax\(0, 1fr\)\);/);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main \.media-grid \{ grid-template-columns: repeat\(var\(--media-grid-sm\), minmax\(0, 1fr\)\); \}/);
    assert.doesNotMatch(render({ ...base, model: m, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, imgRow: row(1) } } }).html, /media-grid/);
    // Link cards (a link holding its photo and title) set side by side form the same grid.
    const lc = (k) => ({ kind: 'cta', text: `Story ${k}`, absHref: `https://example.test/${k}`, children: [pic(k), { kind: 'text', text: `Story ${k}` }] });
    const cards = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'More' }, lc('a'), lc('b'), lc('c'), { kind: 'paragraph', text: 'After' }] }] };
    const lg = render({ ...base, model: cards, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, imgRow: row(3) } } }).html;
    assert.equal((lg.match(/<div class="media-grid-item"><a class="link-card"/g) || []).length, 3);
  });
  check('hints: a contained photo band whose columns the source sets below the photo renders them after the band, in those columns', () => {
    const photo = { kind: 'image', currentSrc: 'https://example.test/band.jpg', alt: '', background: true, backdrop: 'panel', bleed: false, height: 454, place: { x: 'start', y: 'middle', width: 0.27 } };
    const t = (kind, text, o = {}) => ({ kind, text, ...o });
    const m = { ...model, sections: [{ slot: 's01', ordered: [photo, t('heading', 'Band title', { level: 'h2' }), t('paragraph', 'Band copy'), t('heading', 'Col A', { level: 'h3' }), t('paragraph', 'Body A'), t('heading', 'Col B', { level: 'h3' }), t('paragraph', 'Body B')] }] };
    const map = { pages: { login: { slots: { s01: { module: 'M5', layout: 'media-band', width: 'wide' } } } } };
    const p = (k, r, col, y, b, o = {}) => ({ k, r, col, y, b, ...o });
    const place = (y) => [p(assetKey('https://example.test/band.jpg'), -1, -1, 0, 454), p(normText('Band title'), -1, -1, 50, 100, { h: true }), p(normText('Band copy'), -1, -1, 110, 200),
      p(normText('Col A'), 0, 0, y, y + 22, { h: true }), p(normText('Body A'), 0, 0, y + 32, y + 132), p(normText('Col B'), 0, 1, y, y + 22, { h: true }), p(normText('Body B'), 0, 1, y + 32, y + 72)];
    const at = (y) => render({ ...base, model: m, mapping: map, hints: { s01: { cols: { 1440: 2, 360: 1 }, place: place(y).map(({ r, ...x }) => x), rows: { shapes: [{ spans: [6, 6], gap: 68 }], place: place(y) } } } }).html;
    const html = at(524);
    const flow = html.slice(html.indexOf('data-slot-body'), html.indexOf('</section>'));
    assert.match(flow, /<\/div><\/div><div class="band-below">\s*<div class="src-cols" style="--src-cols: 6fr 6fr; --src-gap: 68px">[\s\S]*Col A[\s\S]*Body A[\s\S]*<\/div><div class="src-col">[\s\S]*Col B/);
    assert.doesNotMatch(flow.slice(0, flow.indexOf('band-below')), /Col A/);
    assert.doesNotMatch(at(300), /band-below/, 'columns over the photo stay in its panel');
  });
  check('hints: overlay cards whose photos touch side by side (one measured column) take their count across from imgRow', () => {
    const card = (k) => [{ kind: 'image', currentSrc: `https://example.test/${k}.jpg`, alt: '', rw: 640, backdrop: 'bare' }, { kind: 'heading', level: 'h3', text: `Card ${k}` }, { kind: 'paragraph', text: `Body ${k}` }];
    const m = { ...model, sections: [{ slot: 's01', ordered: [...card('a'), ...card('b')] }] };
    const map = { pages: { login: { slots: { s01: { module: 'M6', layout: 'cards overlay', width: 'wide' } } } } };
    const row = (n) => Object.fromEntries(['a', 'b'].map((k) => [assetKey(`https://example.test/${k}.jpg`), { 1440: n }]));
    assert.match(render({ ...base, model: m, mapping: map, hints: { s01: { ...cols3.s01, cols: { 1440: 1, 360: 1 }, imgRow: row(2) } } }).html, /<div class="cards" style="--cards-columns: 2/);
    assert.match(render({ ...base, model: m, mapping: map, hints: { s01: { ...cols3.s01, cols: { 1440: 1, 360: 1 }, imgRow: null } } }).html, /<div class="cards" style="--cards-columns: 1/);
  });
  check('hints: an overlay card whose photo the source sets as a strip above its text on phones (stripSm) drops the overlay there', () => {
    const card = (k) => [{ kind: 'image', currentSrc: `https://example.test/${k}.jpg`, alt: '', backdrop: 'panel', place: { x: 'start', y: 'bottom', width: 0.86 } }, { kind: 'heading', level: 'h3', text: `Card ${k}` }, { kind: 'paragraph', text: `Body ${k}` }];
    const m = { ...model, sections: [{ slot: 's01', ordered: [...card('a'), ...card('b')] }] };
    const map = { pages: { login: { slots: { s01: { module: 'M6', layout: 'cards overlay', width: 'wide' } } } } };
    const at = (stripSm) => render({ ...base, model: m, mapping: map, hints: { s01: { ...cols3.s01, cols: { 1440: 2, 360: 1 }, stripSm } } }).html;
    const html = at([assetKey('https://example.test/a.jpg')]);
    assert.match(html, /<div class="card card-overlay[^"]*strip-sm[^"]*"[^>]*><img[^>]*a\.jpg/);
    assert.doesNotMatch(html, /<div class="card card-overlay[^"]*strip-sm[^"]*"[^>]*><img[^>]*b\.jpg/);
    assert.match(html, /@media \(max-width: 899px\) \{[^}]*\.card-overlay\.strip-sm \{ min-height: 0; \}/);
    assert.doesNotMatch(at(null), /strip-sm/);
  });
  check('hints: the run of articles the source hides on phones before its "more" link (wide) is hidden there; a run with no link after it stays', () => {
    const art = (k) => [{ kind: 'text', text: 'Press release' }, { kind: 'paragraph', text: `Story ${k}`, children: [{ kind: 'cta', text: `Story ${k}`, absHref: `https://example.test/${k}` }] }, { kind: 'text', text: `${k} May` }];
    const more = { kind: 'cta', text: 'Read more', absHref: 'https://example.test/more' };
    const m = (tail) => ({ ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Articles' }, ...art('one'), ...art('two'), ...art('three'), ...tail] }] });
    const wide = { [normText('Press release')]: 2, [normText('Story two')]: 1, [normText('two May')]: 1, [normText('Story three')]: 1, [normText('three May')]: 1 };
    const html = render({ ...base, model: m([more]), mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, wide } } }).html;
    assert.equal((html.match(/class="[^"]*wide-only/g) || []).length, 6, html);
    assert.match(html, /<p class="text">Press release<\/p>\s*<p class="aux"><a class="link" href="https:\/\/example\.test\/one">/);
    assert.match(html, /<p class="text wide-only">Press release<\/p>\s*<p class="aux wide-only"><a class="link" href="https:\/\/example\.test\/two">/);
    assert.doesNotMatch(html, /class="actions wide-only"/);
    assert.match(html, /@media \(max-width: 640px\) \{ \.site-main \.wide-only \{ display: none; \} \}/);
    assert.doesNotMatch(render({ ...base, model: m([]), mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, wide } } }).html, /wide-only/);
  });
  check('hints: the detail lines the source shows under each linked title at desktop but folds on phones (wide) hide there, beside a kept accordion', () => {
    const item = (k) => [{ kind: 'heading', level: 'h3', text: `Paper ${k}`, children: [{ kind: 'cta', text: `Paper ${k}`, absHref: `https://example.test/${k}` }] }, { kind: 'paragraph', text: `Authors ${k}` }, { kind: 'paragraph', text: `Date ${k}` }];
    const ordered = [{ kind: 'heading', level: 'h2', text: 'Filters' }, { kind: 'paragraph', text: 'Category' }, ...item('one'), ...item('two'), ...item('three')];
    const m = { ...model, sections: [{ slot: 's01', ordered, behaviour: { accordion: { items: [{ head: [0, 1], panel: [1, 2] }], one: true } } }] };
    const wide = Object.fromEntries(['one', 'two', 'three'].flatMap((k) => [[normText(`Authors ${k}`), 1], [normText(`Date ${k}`), 1]]));
    const acc = { pages: { login: { slots: { s01: { module: 'M7', behaviour: 'accordion' } } } } };
    const html = render({ ...base, model: m, mapping: acc, hints: { s01: { ...cols3.s01, cols: {}, wide } } }).html;
    assert.equal((html.match(/class="[^"]*wide-only/g) || []).length, 6, html);
    assert.match(html, /<p class="[^"]*wide-only">Authors two<\/p>/);
    assert.doesNotMatch(html, /Paper two<\/a><\/h3>[^<]*wide-only|<h3 class="[^"]*wide-only/);
    assert.match(html, /@media \(max-width: 640px\) \{ \.site-main \.wide-only \{ display: none; \} \}/);
  });
  check('hints: overlay tiles holding text the source reveals on hover (reveal) keep the tile height at desktop and show it on hover or focus; phones show it', () => {
    const tile = (k) => ({ kind: 'image', currentSrc: `https://example.test/${k}.svg`, alt: '', background: true, backdrop: 'panel', height: 263, place: { x: 'start', y: 'bottom', width: 0.2 } });
    const da = 'We are working to eliminate COPD as a leading cause'; const db = 'We strive to eliminate asthma attacks across the world';
    const m = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Focus' },
      tile('a'), { kind: 'heading', level: 'h2', text: 'COPD' }, { kind: 'paragraph', text: da },
      tile('b'), { kind: 'cta', text: `Asthma ${db}`, absHref: 'https://example.test/b', children: [{ kind: 'heading', text: 'Asthma' }, { kind: 'paragraph', text: db }] },
      tile('c'), { kind: 'heading', level: 'h2', text: 'Other' }, { kind: 'paragraph', text: 'Short' }] }] };
    const map = { pages: { login: { slots: { s01: { layout: 'cards overlay' } } } } };
    const html = render({ ...base, model: m, mapping: map, hints: { s01: { ...cols3.s01, cols: {}, reveal: [normText(da), normText(db)] } } }).html;
    assert.equal((html.match(/class="card card-overlay[^"]* card-reveal/g) || []).length, 2, html);
    assert.match(html, /<div class="reveal"><p[^>]*>We are working/);
    assert.match(html, /<a class="link" href="https:\/\/example\.test\/b"><span class="link-title">Asthma<\/span> <span class="reveal">We strive/);
    // The title keeps its source size (hints size).
    const sized = render({ ...base, model: m, mapping: map, hints: { s01: { ...cols3.s01, cols: {}, reveal: [normText(db)], size: { 1440: { [normText('Asthma')]: 1.64 } } } } }).html;
    assert.match(sized, /<span class="link-title emphasis-large src-size" style="--src-fs: 1\.64">Asthma<\/span>/);
    assert.match(html, /@media \(min-width: 900px\) and \(hover: hover\) \{[^}]*\.site-main \.card-reveal \.reveal \{ max-height: 0; overflow: hidden; opacity: 0;/);
    assert.match(html, /\.site-main \.card-reveal:is\(:hover, :focus-within\) \.reveal \{ max-height: none; opacity: 1;/);
    assert.doesNotMatch(render({ ...base, model: m, mapping: map, hints: { s01: { ...cols3.s01, cols: {} } } }).html, /card-reveal/);
  });
  check('hints: a slot with no image of its own takes the source band\'s background photo (bgSrc) as a scrimmed backdrop', () => {
    const story = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h3', text: 'Ingrid' }, { kind: 'paragraph', text: 'Living with lupus' }] }] };
    const bg = { s01: { ...cols3.s01, cols: {}, bgMedia: true, bgSrc: 'https://cdn.example.test/p/portrait.jpg', minH: { 1440: 590 } } };
    const html = render({ ...base, model: story, mapping: mapNone, hints: bg }).html;
    assert.match(html, /<section class="band [^"]*layout-media-band layout-overlay[^"]*"[^>]*>\s*<img class="band-img" src="[^"]*portrait\.jpg"[^>]* alt="">/);
    const own = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'image', currentSrc: 'https://cdn.example.test/p/own.jpg', alt: 'Own', rw: 500 }, { kind: 'paragraph', text: 'Copy' }] }] };
    assert.doesNotMatch(render({ ...base, model: own, mapping: mapNone, hints: bg }).html, /portrait\.jpg/);
    const top = render({ ...base, model: story, mapping: mapNone, hints: { s01: { ...bg.s01, bgTop: { w: 320, h: 147 } } } }).html;
    assert.match(top, /<section class="band [^"]*backdrop-top[^"]*" style="[^"]*--backdrop-ratio: 320 \/ 147/);
    assert.match(top, /@media \(max-width: 900px\)[\s\S]*\.site-main \.band\.backdrop-top > \.band-img \{ position: static; height: auto; aspect-ratio: var\(--backdrop-ratio\); \}/);
    assert.doesNotMatch(html, /backdrop-top/);
    const hero = { ...model, sections: [{ slot: 's01', ordered: [{ kind: 'image', currentSrc: 'https://cdn.example.test/p/hero.jpg', alt: '', rw: 1440 }, { kind: 'heading', level: 'h1', text: 'Hero' }] }] };
    const overlay = { pages: { [base.slug]: { slots: { s01: { layout: 'media-band overlay' } } } } };
    const strip = render({ ...base, model: hero, mapping: overlay, hints: { s01: { ...cols3.s01, cols: {}, bgTop: { w: 360, h: 77 } } } }).html;
    assert.match(strip, /<section class="band [^"]*backdrop-top[^"]*" style="[^"]*--backdrop-ratio: 360 \/ 77[^>]*>\s*<img[^>]* class="band-img" src="[^"]*hero\.jpg"/, 'an overlay band\'s own image sits above the text on phones');
    assert.doesNotMatch(render({ ...base, model: hero, mapping: overlay, hints: { s01: { ...cols3.s01, cols: {} } } }).html, /backdrop-top/);
    assert.match(strip, /@media \(max-width: 900px\)[\s\S]*\.site-main \.band\.backdrop-top\[class\*="place-y-"\] > \.container \{ min-height: 0; \}/, 'a placed hero drops its desktop height on phones');
    // The overlay's text colour (the kit's, measured over the image) stays; below the phone strip it sits on the kit's
    // dark band ground, never on the light band (white on #ebefee in the AstraZeneca run).
    assert.match(strip, /@media \(max-width: 900px\)[\s\S]*\.site-main section\.band\.layout-overlay\.backdrop-top \.panel \{ color: #fff; background: #111; padding: 24px 20px; \}/, 'text below the phone strip keeps the overlay colour on a dark ground');
    assert.match(strip, /@media \(max-width: 900px\)[\s\S]*\.site-main \.band\.backdrop-top > \.container \{ padding-left: 20px; padding-right: 20px; \}/, 'text below the phone strip keeps the gutter a full-bleed module zeroes');
  });
  check('hints: a background-media band keeps the source height at each width', () => {
    const html = render({ ...base, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, bgMedia: true, minH: { 1440: 410, 360: 300 } } } }).html;
    assert.match(html, /<section class="band [^"]*min-h[^"]*" style="[^"]*--band-min-h: 410px; --band-min-h-sm: 300px/);
    assert.match(html, /\.site-main \.band\.min-h \{ min-height: var\(--band-min-h\); \}/);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main \.band\.min-h \{ min-height: var\(--band-min-h-sm, auto\); \}/);
  });
  check('hints: a plain band takes the source\'s space above and below its content on the 8px grid, within twice the kit\'s', () => {
    const html = render({ ...base, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, inset: { 1440: [93, 3], 360: [10, 30] } } } }).html;
    assert.match(html, /<section class="band [^"]*src-pad[^"]*" style="[^"]*--src-pt: 96px; --src-pb: 0px; --src-pt-sm: 8px; --src-pb-sm: 32px/);
    assert.match(html, /\.site-main section\.src-pad \{ padding-top: min\(var\(--src-pt\), 2 \* [^;]+\); padding-bottom: min\(var\(--src-pb\), 2 \* [^;]+\); \}/);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main section\.src-pad \{ padding-top: min\(var\(--src-pt-sm, [^;]+\), 2 \* [^;]+\);/);
    assert.match(html, /\.site-main section\.src-pad\[class\*="tone-"\] \{ padding-top: clamp\([^;]+, var\(--src-pt\), 2 \* [^;]+\);/, 'a coloured band keeps at least the kit\'s padding');
    // A band painted with an image keeps the kit's spacing: the source's height is kept there already (min-h).
    const media = render({ ...base, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {}, bgMedia: true, minH: { 1440: 410 }, inset: { 1440: [93, 3] } } } }).html;
    assert.doesNotMatch(media, /src-pad|--src-pt/);
    assert.doesNotMatch(render({ ...base, mapping: mapNone, hints: { s01: { ...cols3.s01, cols: {} } } }).html, /src-pad/);
  });
  check('hints: an image the source sets beside its text renders in a row with that text, at the source\'s share and gap; phones stack it unless the source keeps it', () => {
    const src = 'https://example.com/story.jpg';
    const ordered = [{ kind: 'heading', level: 'h2', text: 'Stories' }, { kind: 'cta', text: '', href: '/s', children: [{ kind: 'image', currentSrc: src, alt: '' }] },
      { kind: 'paragraph', text: 'A story', children: [{ kind: 'cta', text: 'A story', href: '/s' }] }, { kind: 'cta', text: 'Article', href: '/a' }, { kind: 'paragraph', text: 'After the row' }];
    const model1 = { metadata: {}, sections: [{ slot: 's01', ordered }] };
    const beside = (sm) => ({ s01: { cols: {}, beside: { [assetKey(src)]: { side: 'left', share: 47, gap: 20, texts: [normText('A story'), normText('Article')], sm } } } });
    const html = render({ ...base, model: model1, mapping: mapNone, hints: beside(false) }).html;
    assert.match(html, /<div class="media-row" style="--media-share: 47%; --media-gap: 20px"><figure class="media"><a href="[^"]*"><img [^>]*><\/a><\/figure>\s*<div class="media-row-text">[\s\S]*A story[\s\S]*Article[\s\S]*?<\/div><\/div>/);
    assert.doesNotMatch(html.match(/<div class="media-row-text">[\s\S]*?<\/div><\/div>/)[0], /After the row/);
    assert.match(html, /\.site-main \.media-row \{ display: grid; grid-template-columns: var\(--media-share\) 1fr; gap: var\(--media-gap\); align-items: start; \}/);
    assert.match(html, /@media \(max-width: 900px\)[\s\S]*\.site-main \.media-row:not\(\.media-row-keep\) \{ grid-template-columns: 1fr; \}/);
    assert.match(render({ ...base, model: model1, mapping: mapNone, hints: beside(true) }).html, /<div class="media-row media-row-keep"/);
    const right = { s01: { cols: {}, beside: { [assetKey(src)]: { ...beside(false).s01.beside[assetKey(src)], side: 'right' } } } };
    assert.match(render({ ...base, model: model1, mapping: mapNone, hints: right }).html, /<div class="media-row media-right"/);
    // A split already sets its image beside the text; no texts beside it in the stream, no row.
    assert.doesNotMatch(render({ ...base, model: model1, mapping: { pages: { login: { slots: { s01: { layout: 'split' } } } } }, hints: beside(false) }).html, /class="media-row/);
    assert.doesNotMatch(render({ ...base, model: model1, mapping: mapNone }).html, /class="media-row/);
    // Only part of the text beside it follows the image (the rest sits before it, in its own column): no row.
    const part = { s01: { cols: {}, beside: { [assetKey(src)]: { ...beside(false).s01.beside[assetKey(src)], texts: [normText('Elsewhere'), normText('A story')] } } } };
    assert.doesNotMatch(render({ ...base, model: model1, mapping: mapNone, hints: part }).html, /class="media-row/);
  });
  check('hints: an image the source sets to the right of the text before it opens the row at that text, its buttons in the text column', () => {
    const src = 'https://example.com/logo.png';
    const ordered = [{ kind: 'paragraph', text: 'Before the row' }, { kind: 'heading', level: 'h2', text: 'Biomarkers' }, { kind: 'paragraph', text: 'We funded a study' },
      { kind: 'cta', text: 'Learn more', href: '/m' }, { kind: 'image', currentSrc: src, alt: 'Logo' }, { kind: 'paragraph', text: 'After the row' }];
    const model1 = { metadata: {}, sections: [{ slot: 's01', ordered }] };
    const hints = (texts) => ({ s01: { cols: {}, beside: { [assetKey(src)]: { side: 'right', share: 32, gap: 26, texts, sm: false } } } });
    const html = render({ ...base, model: model1, mapping: mapNone, hints: hints([normText('Biomarkers'), normText('We funded a study')]) }).html;
    const row = html.match(/<div class="media-row media-right" style="--media-share: 32%; --media-gap: 26px"><div class="media-row-text">[\s\S]*?<\/div><figure class="media"><img [^>]*alt="Logo"><\/figure><\/div>/);
    assert.ok(row, html.slice(html.indexOf('Before the row') - 200, html.indexOf('After the row') + 50));
    assert.match(row[0], /Biomarkers[\s\S]*We funded a study[\s\S]*Learn more/);
    assert.doesNotMatch(row[0], /Before the row|After the row/);
    // Text the hint names that is not all before the image: no row.
    assert.doesNotMatch(render({ ...base, model: model1, mapping: mapNone, hints: hints([normText('Biomarkers'), normText('After the row')]) }).html, /class="media-row/);
  });
  check('CLI --spec-dir: no measurements warns and renders (exit 0); a corrupt one is exit 2', () => {
    const root = project();
    const r = spawnSync(process.execPath, [SCRIPT, 'login'], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    assert.match(r.stdout, /\[stream-render\] no source measurements for login — run parity-gate --capture-only first/);
    mkdirSync(join(root, 'stardust', 'reskin', 'spec'), { recursive: true });
    writeFileSync(join(root, 'stardust', 'reskin', 'spec', 'login-1440.json'), '{ not json');
    assert.equal(spawnSync(process.execPath, [SCRIPT, 'login'], { cwd: root, encoding: 'utf8' }).status, 2);
  });
  check('CLI --spec-dir: measurements lay the page out', () => {
    const root = project({ map: mapNone });
    writeFileSync(join(root, 'stardust', 'reskin', 'content-model', 'login', 'content-model.json'), JSON.stringify(threeUp));
    const sd = join(root, 'specs'); mkdirSync(sd);
    const n = (x) => ({ section: 0, region: 'main', kind: 'text', tag: 'p', text: 'Item', x, y: 10, w: 400, h: 24, fontSize: '16px' });
    writeFileSync(join(sd, 'login-1440.json'), JSON.stringify({ sections: [{ i: 0, region: 'main', y: 0, h: 400, background: 'rgba(0, 0, 0, 0)', firstText: 'Item 1' }], nodes: [n(0), n(480), n(960)] }));
    const r = spawnSync(process.execPath, [SCRIPT, 'login', '--spec-dir', sd], { cwd: root, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr + r.stdout);
    assert.match(readFileSync(join(root, 'stardust', 'reskin', 'pages', 'login.html'), 'utf8'), /layout-tiles/);
  });
}

check('render: carousel slides that carry their image and text keep the image in their own slide, in a media-band or split slot too', () => {
  const slide = (k) => [{ kind: 'image', src: `https://x.test/p${k}.jpg`, alt: `P${k}`, rw: 600, rh: 400 }, { kind: 'heading', level: 'h3', text: `Slide ${k}` }, { kind: 'paragraph', text: `Copy ${k}` }];
  const sec = { slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Stories' }, ...[1, 2, 3].flatMap(slide)], behaviour: { carousel: { slides: [[1, 4], [4, 7], [7, 10]] } } };
  for (const layout of ['media-band', 'split', 'stack']) {
    const { html } = render({ slug: 'c', model: { metadata: { title: 'C', lang: 'en' }, sections: [sec] }, tokens, mapping: { pages: { c: { slots: { s01: { module: 'M2', layout, behaviour: 'carousel' } } } } }, now: 'x' });
    const per = html.split('aria-roledescription="slide"').slice(1).map((x) => (x.match(/<img[^>]*p(\d)\.jpg/g) || []).map((t) => t.match(/p(\d)\.jpg/)[1]));
    assert.deepEqual(per, [['1'], ['2'], ['3']], layout);
  }
});
check('render: a kept carousel renders its slides in a scrolling track with prev, next and a dot per slide; one slide renders plainly', () => {
  const slide = (k) => [{ kind: 'heading', level: 'h3', text: `Slide ${k}` }, { kind: 'paragraph', text: `Copy ${k}` }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Stories' }, ...[1, 2, 3].flatMap(slide), { kind: 'paragraph', text: 'After' }];
  const sec = { slot: 's01', ordered, behaviour: { carousel: { slides: [[1, 3], [3, 5], [5, 7]] } } };
  const model = { metadata: { title: 'C', lang: 'en' }, sections: [sec] };
  const map = (s01) => ({ pages: { c: { slots: { s01 } } } });
  const { html, warnings } = render({ slug: 'c', model, tokens, mapping: map({ behaviour: 'carousel' }), now: 'x' });
  assert.deepEqual(warnings, []);
  assert.ok(html.includes('data-behaviour="carousel"'));
  assert.match(html, /<div class="carousel" role="region" aria-roledescription="carousel"[^>]*>/);
  assert.equal((html.match(/<div class="slide" role="group" aria-roledescription="slide" aria-label="\d of 3">/g) || []).length, 3);
  assert.equal((html.match(/<button type="button" class="carousel-dot"/g) || []).length, 3);
  assert.ok(html.includes('class="carousel-prev"') && html.includes('class="carousel-next"'));
  assert.match(html, /Stories<\/h2>\s*<div class="carousel"/);
  assert.match(html, /<\/div>\s*<p[^>]*>After<\/p>/);
  assert.equal((html.match(/<script>[^<]*carousel-track/g) || []).length, 1, 'one inline carousel script');
  assert.ok(!/autoplay/i.test(html));
  assert.match(html, /prefers-reduced-motion/);
  assert.match(html, /\.carousel-dot\[aria-current="true"\] \{[^}]*var\(--palette-accent/);
  const one = render({ slug: 'c', model: { ...model, sections: [{ ...sec, behaviour: { carousel: { slides: [[1, 3]] } } }] }, tokens, mapping: map({ behaviour: 'carousel' }), now: 'x' });
  assert.ok(!one.html.includes('class="carousel"'), 'one slide is not a carousel');
  assert.match(one.html, /Slide 1<\/h3>/);
  assert.deepEqual(one.warnings, ['s01: carousel kept but the capture has fewer than 2 slides — rendered as a stack']);
  const at = (s01) => checkMapping(map(s01), { models: { c: model } });
  assert.deepEqual(at({}), ['pages.c.slots.s01: the source\'s carousel behaviour is neither kept (behaviour: "carousel") nor dropped with a why (dropped.carousel)']);
  assert.deepEqual(at({ behaviour: 'carousel' }), []);
  assert.deepEqual(at({ layout: 'cards', dropped: { carousel: 'the slides are cards' } }), ['pages.c.slots.s01.dropped.carousel: a carousel renders over any module and layout — keep it (behaviour: "carousel")']);
});

check('render: a carousel whose shown slide sets its image beside its text keeps every slide in those columns', () => {
  const slide = (k, more) => [{ kind: 'image', currentSrc: `https://cdn.example.test/s${k}.jpg`, rw: 530 }, { kind: 'heading', level: 'h3', text: `Stage ${k}` }, { kind: 'paragraph', text: `Copy ${k}` }, ...(more ? [{ kind: 'paragraph', text: `More ${k}` }] : [])];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Stages' }, ...slide(1, true), ...slide(2), ...slide(3, true)];
  const sec = { slot: 's01', ordered, behaviour: { carousel: { slides: [[1, 5], [5, 8], [8, 12]] } } };
  const place = [{ k: 'stages', col: -1, h: true }, { k: assetKey('https://cdn.example.test/s1.jpg'), col: 0, y: 40, b: 330 }, { k: 'stage 1', col: 1, h: true, y: 40, b: 80 },
    { k: 'copy 1', col: 1, y: 80, b: 180 }, { k: 'more 1', col: 1, y: 180, b: 200 }];
  const at = (hint) => render({ slug: 'c', model: { metadata: {}, sections: [sec] }, tokens, mapping: { pages: { c: { slots: { s01: { layout: 'cards', behaviour: 'carousel' } } } } }, hints: hint && { s01: hint }, now: 'x' }).html;
  const html = at({ cols: { 1440: 2, 360: 1 }, spans: [6, 6], gap: 64, place });
  const slides = html.split('<div class="slide"').slice(1);
  assert.equal(slides.length, 3);
  for (const [k, s] of slides.entries()) assert.match(s, new RegExp(`^[^>]*><div class="src-cols" style="--src-cols: 6fr 6fr; --src-gap: 64px"><div class="src-col"><figure[^]*?s${k + 1}\\.jpg[^]*?</figure></div><div class="src-col"><h3[^>]*>Stage ${k + 1}</h3>`), `slide ${k + 1} in columns`);
  assert.ok(!at(null).includes('class="src-cols"'), 'no hint, slides stack');
});

check('render: a kept dialog turns its trigger into a button that opens a <dialog> of the captured content; not kept, the link stays', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Team' }, { kind: 'paragraph', text: 'Meet Ann More', children: [{ kind: 'text', text: 'Meet Ann' }, { kind: 'cta', text: 'More', href: '#m1', sep: ' ' }] }];
  const parts = [{ kind: 'heading', level: 'h3', text: 'Ann Lee' }, { kind: 'paragraph', text: 'Ann leads research.' }];
  const sec = { slot: 's01', ordered, behaviour: { dialog: { items: [{ trigger: 1, id: 'm1', title: 'Ann Lee', parts }] } } };
  const model = { metadata: { title: 'D', lang: 'en' }, sections: [sec] };
  const map = (s01) => ({ pages: { d: { slots: { s01 } } } });
  const { html, warnings } = render({ slug: 'd', model, tokens, mapping: map({ behaviour: 'dialog' }), now: 'x' });
  assert.deepEqual(warnings, []);
  assert.match(html, /<button type="button" class="link dialog-open" data-dialog="m1" aria-haspopup="dialog">More<\/button>/);
  assert.ok(!html.includes('href="#m1"'));
  assert.equal((html.match(/<dialog id="m1" aria-labelledby="m1-title">/g) || []).length, 1);
  assert.match(html, /<dialog id="m1"[^>]*><button type="button" class="dialog-close" aria-label="Close">/);
  assert.match(html, /<h3 class="heading" id="m1-title">Ann Lee<\/h3>[\s\S]*Ann leads research\.[\s\S]*<\/dialog>/);
  assert.match(html, /<script>[^<]*showModal\(\)/);
  assert.match(html, /e\.target\.tagName === 'DIALOG'/, 'a backdrop click closes it');
  const off = render({ slug: 'd', model: { ...model, sections: [{ ...sec, behaviour: undefined }] }, tokens, mapping: map({}), now: 'x' });
  assert.ok(off.html.includes('href="#m1"') && !off.html.includes('<dialog'));
  const at = (s01) => checkMapping(map(s01), { models: { d: model } });
  assert.deepEqual(at({ behaviour: 'dialog' }), []);
  assert.deepEqual(at({ dropped: { dialog: 'x' } }), ['pages.d.slots.s01.dropped.dialog: a dialog renders over any module and layout — keep it (behaviour: "dialog")']);
});
check('render: a captured dialog is kept without the mapping naming it, and --check does not ask for it', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Pipeline' }, { kind: 'cta', text: 'AZD0240', href: '#', control: true }];
  const parts = [{ kind: 'heading', level: 'h3', text: 'AZD0240' }, { kind: 'paragraph', text: 'Mechanism: KRAS inhibitor.' }];
  const sec = { slot: 's01', ordered, behaviour: { dialog: { items: [{ trigger: 1, id: 'AZD0240', title: 'AZD0240', parts }] } } };
  const model = { metadata: { title: 'P', lang: 'en' }, sections: [sec] };
  const map = { pages: { p: { slots: { s01: { module: 'M2' } } } } };
  const { html } = render({ slug: 'p', model, tokens, mapping: map, now: 'x' });
  assert.match(html, /<button type="button" class="[^"]*dialog-open" data-dialog="AZD0240" aria-haspopup="dialog">AZD0240<\/button>/);
  assert.match(html, /<dialog id="AZD0240"[\s\S]*Mechanism: KRAS inhibitor\.[\s\S]*<\/dialog>/);
  assert.match(html, /data-behaviour="[^"]*dialog/);
  assert.ok(!html.includes('href="#"'));
  assert.deepEqual(checkMapping(map, { models: { p: model } }).filter((x) => /dialog/.test(x)), []);
});
check('render: cells of one source table inside a list item (a dialog\'s filing table) render as that table, in the item', () => {
  const cell = (text, row, col, header = false) => ({ kind: 'text', text, parentTag: header ? 'th' : 'td', cell: { table: 0, row, col, ...(header ? { header: true } : {}) } });
  const li = { kind: 'listItem', text: 'Filing: Country Date EU 2026', children: [{ kind: 'text', text: 'Filing:', marks: ['strong'] }, cell('Country', 0, 0, true), cell('Date', 0, 1, true), cell('EU', 1, 0), cell('2026', 1, 1)] };
  const { html } = render({ slug: 't', model: { metadata: { title: 'T', lang: 'en' }, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h2', text: 'Drug' }, li] }] }, tokens, mapping: { pages: { t: { slots: { s01: { module: 'M2' } } } } }, now: 'x' });
  assert.match(html, /<li>[^]*?Filing:[^]*?<table class="table"><tr><th[^>]*>[^]*?Country[^]*?<\/th><th[^>]*>[^]*?Date[^]*?<\/th><\/tr><tr><td>[^]*?EU[^]*?<\/td><td>[^]*?2026[^]*?<\/td><\/tr><\/table><\/li>/);
});
check('render: a control (href="#" / role=button) no kept dialog opens renders as its text, never a link to "#"', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Filters' }, { kind: 'cta', text: 'Show all', href: '#', control: true },
    { kind: 'paragraph', text: 'Pick a phase or Reset', children: [{ kind: 'text', text: 'Pick a phase or' }, { kind: 'cta', text: 'Reset', href: '#', control: true, sep: ' ' }] },
    { kind: 'cta', text: 'Read more', href: 'https://x.test/more' }];
  const { html } = render({ slug: 'f', model: { metadata: { title: 'F', lang: 'en' }, sections: [{ slot: 's01', ordered }] }, tokens, mapping: { pages: { f: { slots: { s01: { module: 'M2' } } } } }, now: 'x' });
  assert.ok(!/href="#"/.test(html), html);
  assert.match(html, /Show all/); assert.match(html, /Pick a phase or Reset/);
  assert.match(html, /<a [^>]*href="https:\/\/x\.test\/more"/, 'a real link stays a link');
  const same = [{ kind: 'text', text: 'a' }];
  assert.equal(unclaimedControls(same), same, 'nothing to change: the same array');
  const claimed = { kind: 'cta', text: 'Open', href: '#', control: true };
  assert.equal(unclaimedControls([claimed], new Map([[claimed, 'd1']]))[0], claimed, 'a dialog\'s trigger keeps its identity');
});
check('render: the capture\'s sectionNav is a row of the header (current link aria-current), and --deploy-map names its nav document', () => {
  const sectionNav = { links: [{ text: 'Oncology', href: '/our-therapy-areas/oncology.html', absHref: 'https://az.test/our-therapy-areas/oncology.html' },
    { text: 'Lung cancer', href: '/our-therapy-areas/oncology/lung-cancer.html', absHref: 'https://az.test/our-therapy-areas/oncology/lung-cancer.html', current: true },
    { text: 'Breast cancer', href: '/our-therapy-areas/oncology/breast-cancer.html', absHref: 'https://az.test/our-therapy-areas/oncology/breast-cancer.html' }] };
  const model = { metadata: { title: 'L', lang: 'en' }, sectionNav, sections: [{ slot: 's01', ordered: [{ kind: 'heading', level: 'h1', text: 'Lung cancer' }] }] };
  const mapping = { pages: { l: { slots: { s01: { module: 'M2' } } } } };
  const { html } = render({ slug: 'l', model, tokens, mapping, now: 'x' });
  const header = html.match(/<header class="site-header"[\s\S]*?<\/header>/)[0];
  assert.match(header, /<div class="section-nav" role="navigation" aria-label="Section"><a href="https:\/\/az\.test\/our-therapy-areas\/oncology\.html">Oncology<\/a><a href="[^"]*lung-cancer\.html" aria-current="page">Lung cancer<\/a><a href="[^"]*breast-cancer\.html">Breast cancer<\/a><\/div>/);
  assert.ok(!/<main[\s\S]*section-nav/.test(html), 'not in main');
  assert.match(html, /\.site-header \.section-nav \{/);
  const dm = deployMap(mapping, 'l', model);
  assert.equal(dm.sectionNav.path, '/our-therapy-areas/oncology/nav');
  assert.deepEqual(dm.sectionNav.metadata, { nav: '/our-therapy-areas/oncology/nav' });
  assert.equal(dm.sectionNav.links.length, 3);
  const none = render({ slug: 'l', model: { ...model, sectionNav: undefined }, tokens, mapping, now: 'x' }).html;
  assert.ok(!none.includes('section-nav'));
  assert.equal(deployMap(mapping, 'l', { ...model, sectionNav: undefined }).sectionNav, undefined);
});
check('render: a kept dialog whose captured trigger is not a link opens from the link that points at it', () => {
  const ordered = [{ kind: 'image', src: 'https://x.test/a.jpg', alt: '' }, { kind: 'heading', level: 'h2', text: 'Did you know?' }, { kind: 'cta', text: 'Learn more', href: '#m1' }];
  const sec = { slot: 's01', ordered, behaviour: { dialog: { items: [{ trigger: 0, id: 'm1', title: 'Facts', parts: [{ kind: 'paragraph', text: 'Four facts.' }] }] } } };
  const { html, warnings } = render({ slug: 'd', model: { metadata: { title: 'D', lang: 'en' }, sections: [sec] }, tokens, mapping: { pages: { d: { slots: { s01: { behaviour: 'dialog' } } } } }, now: 'x' });
  assert.deepEqual(warnings, []);
  assert.match(html, /<button type="button" class="link dialog-open" data-dialog="m1" aria-haspopup="dialog">Learn more<\/button>/);
  assert.match(html, /<dialog id="m1"/);
});

check('render: an image the source draws well short of its content width keeps that width; one near full width, or with no measure, fills', () => {
  const at = (rw, measure) => render({ ...base, model: { ...model, sections: [{ slot: 's01', ...(measure ? { measure } : {}), ordered: [{ kind: 'heading', level: 'h2', text: 'Heart' }, { kind: 'image', currentSrc: 'https://cdn.example.test/h.jpg', alt: 'Heart', rw }] }] }, mapping: { pages: { login: { slots: { s01: { layout: 'stack', width: 'wide' } } } } } }).html;
  assert.match(at(607, 1240), /<img style="width: min\(100%, 607px\); height: auto; max-height: none" src="https:\/\/cdn\.example\.test\/h\.jpg"/, 'a 607px image in a 1240px column is not stretched to 1180');
  assert.doesNotMatch(at(1100, 1240), /<img style="width: min\(100%/);
  assert.doesNotMatch(at(607), /<img style="width: min\(100%/);
  assert.match(at(400), /<img style="width: min\(100%, 400px\)/, 'a small image keeps its width as before');
});
check('render: a carousel whose captured slides are bare images takes the run of text groups after them, one per slide; the rest stays after it', () => {
  const people = ['Ingrid', 'Jule', 'Jeanette'];
  const ordered = [...people.map((p) => ({ kind: 'image', currentSrc: `https://x.test/${p}.jpg`, alt: '' })),
    ...people.flatMap((p) => [{ kind: 'heading', level: 'h3', text: p }, { kind: 'paragraph', text: `${p} country` }, { kind: 'paragraph', text: `${p} story` }]),
    ...people.map((p) => ({ kind: 'listItem', text: `${p} dot` }))];
  const at = (slides) => render({ ...base, model: { ...model, sections: [{ slot: 's01', ordered, behaviour: { carousel: { slides } } }] }, mapping: { pages: { login: { slots: { s01: { layout: 'stack', behaviour: 'carousel' } } } } } }).html;
  const html = at([[0, 1], [1, 2], [2, 3]]);
  const slides = html.split('aria-roledescription="slide"').slice(1);
  assert.equal(slides.length, 3);
  people.forEach((p, k) => assert.match(slides[k], new RegExp(`${p}\\.jpg[\\s\\S]*>${p}</h3>[\\s\\S]*${p} story`), p));
  assert.match(html, /class="carousel-next"[\s\S]*Ingrid dot/, 'the pager labels stay after the carousel');
  // Under media-band, a paired slide keeps its own image: none is lifted out as the band's backdrop.
  const onBand = render({ ...base, model: { ...model, sections: [{ slot: 's01', ordered, behaviour: { carousel: { slides: [[0, 1], [1, 2], [2, 3]] } } }] }, mapping: { pages: { login: { slots: { s01: { layout: 'media-band', behaviour: 'carousel' } } } } } }).html;
  assert.doesNotMatch(onBand, /class="band-img"/);
  assert.match(onBand.split('aria-roledescription="slide"')[1], /Ingrid\.jpg[\s\S]*>Ingrid<\/h3>/);
  // Slides holding text of their own keep their own range.
  const own = render({ ...base, model: { ...model, sections: [{ slot: 's01', ordered: ordered.slice(3, 12), behaviour: { carousel: { slides: [[0, 3], [3, 6], [6, 9]] } } }] }, mapping: { pages: { login: { slots: { s01: { layout: 'stack', behaviour: 'carousel' } } } } } }).html;
  assert.equal(own.split('aria-roledescription="slide"').length - 1, 3);
});
check('render: a link right after a card run that the source sets in the last card\'s column is that card\'s; one set under the grid stays the slot\'s', () => {
  const k = (t) => normText(t);
  const card = (n) => [{ kind: 'image', currentSrc: `https://x.test/${n}.jpg`, alt: n, rw: 396 }, { kind: 'heading', level: 'h3', text: `Our ${n}` }, { kind: 'paragraph', text: `About ${n}` }, { kind: 'cta', text: `Learn more about ${n}`, absHref: `https://x.test/${n}`, classes: 'button' }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'How we do business' }, ...['values', 'people', 'governance'].flatMap(card), { kind: 'cta', text: 'Learn more about ethics', absHref: 'https://x.test/ethics', classes: 'button' }];
  const place = (ethicsCol) => [{ k: k('How we do business'), col: -1, h: true }, ...['values', 'people', 'governance'].flatMap((n, j) => [{ k: assetKey(`https://x.test/${n}.jpg`), col: j }, { k: k(`Our ${n}`), col: j, h: true }, { k: k(`About ${n}`), col: j }, { k: k(`Learn more about ${n}`), col: j, c: true }]), { k: k('Learn more about ethics'), col: ethicsCol, c: true }];
  const at = (ethicsCol) => render({ ...base, model: { ...model, sections: [{ slot: 's01', ordered }] }, mapping: { pages: { login: { slots: { s01: { layout: 'cards', columns: 3, width: 'wide' } } } } }, hints: { s01: { cols: { 1440: 3 }, spans: [4, 4, 4], place: place(ethicsCol), ctaFloor: true } } }).html;
  const own = at(2);
  assert.match(own, /About governance<\/p>\s*<div class="actions[^"]*">[\s\S]*?Learn more about governance[\s\S]*?Learn more about ethics[\s\S]*?<\/div><\/div><\/div>/, 'the second link joins the last card');
  assert.doesNotMatch(own, /<\/div><\/div>\s*<div class="actions"><a class="btn" href="https:\/\/x\.test\/ethics"/);
  const slotLink = at(-1);
  assert.match(slotLink, /<\/div><\/div>\s*<div class="actions"><a class="btn" href="https:\/\/x\.test\/ethics"/, 'a link set under the grid stays after it');
});
check('render: overlay cards whose source image spans the band show the slice under their own column (object-position); a card-sized image keeps the centre', () => {
  const col = (alt, rw) => [{ kind: 'heading', level: 'h3', text: `Title ${alt}` }, { kind: 'paragraph', text: `Copy ${alt}` }, { kind: 'image', currentSrc: `https://cdn.example.test/${alt}.jpg`, alt, rw, backdrop: 'bare' }];
  const at = (rw) => render({ ...base, model: { ...model, sections: [{ slot: 's01', measure: 1224, ordered: [{ kind: 'heading', level: 'h2', text: 'Three platforms' }, ...['pills', 'xray', 'muscle'].flatMap((a) => col(a, rw))] }] }, mapping: { pages: { login: { slots: { s01: { layout: 'cards overlay', columns: 3, width: 'wide' } } } } } }).html;
  const wide = at(1280);
  // r = 1224 / 3 / 1280: the cell-therapies hero, whose content gate asks for 3% / 50% / 97%.
  for (const [alt, p] of [['pills', 1], ['xray', 50], ['muscle', 99]]) assert.match(wide, new RegExp(`class="card-img" style="object-position: ${p}% 50%" src="https://cdn\\.example\\.test/${alt}\\.jpg"`), `${alt}\n${(wide.match(/<img[^>]*card-img[^>]*>/g) || []).join('\n')}`);
  assert.doesNotMatch(at(400), /object-position: \d+% 50%" src/);
});
check('render: a split panel holding only its text (its image inside tabs) is one column, not the text squeezed into half', () => {
  const html = render({ ...base, mapping: { pages: { login: { slots: { s01: { layout: 'split', width: 'wide' } } } } } }).html;
  assert.match(html, /\.site-main \.layout-split \.panel:has\(> \.flow:only-child\) \{ grid-template-columns: minmax\(0, 1fr\); \}/);
});
check('mappingWarnings: a source row (capture row) a mapped stack piles up names tiles or cards with its columns', () => {
  const models = { t: { sections: [{ slot: 's01', row: 4, ordered: [1, 2, 3, 4].flatMap((k) => [{ kind: 'heading', level: 'h3', text: `$${k}` }, { kind: 'text', text: 'x' }]) }] } };
  const w = mappingWarnings({ pages: { t: { slots: { s01: { layout: 'stack' } } } } }, { models });
  assert.deepEqual(w, ['pages.t.slots.s01: the source sets 4 items in a row (capture row), but layout "stack" stacks them — map tiles (laid out from the source measurements, --spec-dir) or cards with columns: 4']);
  assert.deepEqual(mappingWarnings({ pages: { t: { slots: { s01: { layout: 'tiles' } } } } }, { models }), []);
  assert.deepEqual(mappingWarnings({ pages: { t: { slots: { s01: { layout: 'stack' } } } } }, { models: { t: { sections: [{ ...models.t.sections[0], row: 1 }] } } }), []);
});

// ---- round 2: what the full AstraZeneca validation still found --------------------------------------------------
const r2 = (ordered, slot, hints = {}, extra = {}) => render({ slug: 't', model: { metadata: {}, sections: [{ slot: 's01', ordered, ...extra }] }, tokens, mapping: { pages: { t: { slots: { s01: slot } } } }, hints: { s01: hints }, now: 'x' }).html;
const photo = (n, o = {}) => ({ kind: 'image', currentSrc: `https://example.test/slide-${n}.jpg`, alt: '', background: true, ...o });
check('carousel: a track of photos the source sets its slide text on renders every slide as a cover card (the capture measures only the shown slide); the text measure does not narrow it', () => {
  const shown = { backdrop: 'panel', bleed: true, height: 590, place: { x: 'start', y: 'middle', width: 0.35 }, scrim: false };
  const ordered = [photo(1), photo(2, shown), { kind: 'heading', level: 'h3', text: 'Population Genomics' }, { kind: 'paragraph', text: 'One.' }, { kind: 'heading', level: 'h3', text: 'Multi-omics' }, { kind: 'paragraph', text: 'Two.' }];
  const html = r2(ordered, { layout: 'media-band', width: 'wide', behaviour: 'carousel' }, { measure: '49%' }, { behaviour: { carousel: { slides: [[0, 1], [1, 2]], synced: [[[2, 4], [4, 6]]] } } });
  assert.equal((html.match(/class="slide-cover card card-overlay[^"]*"/g) || []).length, 2, 'both slides are cover cards');
  assert.match(html, /--media-height: 590px/);
  assert.ok(!/<div class="slide"[^>]*><figure/.test(html), 'no slide opens on a figure');
  assert.ok(html.indexOf('slide-1.jpg') < html.indexOf('Population Genomics') && html.indexOf('slide-2.jpg') < html.indexOf('Multi-omics'), 'slide k takes text group k');
  assert.ok(!/class="band[^"]*\bmeasure\b/.test(html), 'a cover carousel spans the band');
});
check('media-band: an image the source sets mid-slot is no band backdrop — the slot is a stack and a backdrop image is a cover panel holding only the text after it', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Genitourinary cancers today' }, { kind: 'paragraph', text: 'Intro one.' }, { kind: 'paragraph', text: 'Intro two.' },
    photo('quote', { backdrop: 'bare', bleed: false, height: 260, place: { x: 'center', y: 'middle', width: 0.92 }, scrim: true }), { kind: 'paragraph', text: 'AstraZeneca aims to transform care.', emphasis: 'large' },
    { kind: 'heading', level: 'h3', text: 'About prostate cancer' }, { kind: 'paragraph', text: 'Body.' }];
  const html = r2(ordered, { layout: 'media-band overlay', width: 'wide' }, { minH: { 1440: 1908, 360: 3692 }, bgMedia: true });
  assert.ok(!/class="band[^"]*layout-media-band/.test(html), 'not a media-band');
  const cover = html.match(/<div class="inline-cover card card-overlay[^"]*"[^>]*>([\s\S]*?)<\/div><\/div>/);
  assert.ok(cover, 'an inline cover panel');
  assert.match(cover[1], /slide-quote\.jpg/); assert.match(cover[1], /AstraZeneca aims to transform care/);
  assert.ok(!/About prostate cancer/.test(cover[1]), 'the next heading is outside the panel');
  const lead = r2([photo('hero', { backdrop: 'bare', height: 410 }), { kind: 'heading', level: 'h1', text: 'Hero' }], { layout: 'media-band overlay' }, { minH: { 1440: 410 }, bgMedia: true });
  assert.match(lead, /class="band[^"]*layout-media-band/, 'a leading image is still the band\'s');
});
check('source columns the DOM lists in another order than the source shows them stay in DOM order, each placed with order; a link between two columns\' runs stays in its column', () => {
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Approaches' }, photo('tcr', { rw: 607, background: undefined }), { kind: 'heading', level: 'h3', text: 'TCR T' }, { kind: 'paragraph', text: 'TCR body.' },
    { kind: 'cta', text: 'Learn more about TCR', absHref: 'https://example.test/tcr' }, photo('car', { rw: 607, background: undefined }), { kind: 'heading', level: 'h3', text: 'CAR T' }, { kind: 'paragraph', text: 'CAR body.' }];
  const key = (n) => (n.kind === 'image' ? assetKey(n.currentSrc) : normText(n.text));
  const col = { 1: 1, 2: 1, 3: 1, 4: -1, 5: 0, 6: 0, 7: 0 };
  const place = ordered.slice(1).map((n, j) => ({ k: key(n), r: col[j + 1] < 0 ? -1 : 0, col: col[j + 1], y: n.kind === 'cta' ? 500 : n.kind === 'image' ? 100 : 400, b: n.kind === 'cta' ? 540 : n.kind === 'image' ? 380 : 480 }));
  const html = r2(ordered, { layout: 'stack', width: 'wide' }, { cols: { 1440: 2 }, spans: [6, 6], gap: 26, place, rows: { place, shapes: [{ spans: [6, 6], gap: 26 }] } });
  assert.ok(html.indexOf('TCR T') < html.indexOf('CAR T'), 'DOM order kept');
  assert.ok(html.indexOf('Learn more about TCR') < html.indexOf('CAR T'), 'the link stays with its column');
  if (/class="src-cols"/.test(html)) assert.match(html, /style="order: 2[;"]/, 'the first DOM column is placed second');
});
check('a zig-zag (text | image, then image | text: two lines of one region) keeps its DOM order, each image with its own pair', () => {
  const ordered = [{ kind: 'heading', level: 'h3', text: 'About prostate cancer' }, { kind: 'paragraph', text: 'Prostate body.' }, photo('stages-a', { rw: 607, background: undefined, side: 'right' }),
    photo('stages-b', { rw: 607, background: undefined, side: 'left' }), { kind: 'paragraph', text: 'Treatment body.' }];
  const key = (n) => (n.kind === 'image' ? assetKey(n.currentSrc) : normText(n.text));
  // line 0: text col 0, image a col 1; line 1: image b col 0, text col 1
  const at = [[0, 0, 10, 60], [0, 0, 80, 300], [1, 0, 10, 300], [0, 1, 400, 700], [1, 1, 400, 700]];
  const place = ordered.map((n, j) => ({ k: key(n), r: 0, col: at[j][0], ln: at[j][1], y: at[j][2], b: at[j][3] }));
  const html = r2(ordered, { layout: 'stack', width: 'wide' }, { cols: { 1440: 2 }, spans: [6, 6], gap: 26, place, rows: { place, shapes: [{ spans: [6, 6], gap: 26 }] } });
  assert.ok(html.indexOf('stages-a') < html.indexOf('stages-b'), 'the first pair\'s image before the second\'s (source DOM order)');
  assert.ok(html.indexOf('Prostate body.') < html.indexOf('stages-a') && html.indexOf('stages-b') < html.indexOf('Treatment body.'), 'each image beside its own text');
});
check('a source button whose label the source sets large keeps the source size as an unpadded text control, never a kit button at body size', () => {
  const html = r2([{ kind: 'text', parentTag: 'button', text: '01', emphasis: 'large' }, { kind: 'text', parentTag: 'button', text: 'Next' }], { layout: 'stack' }, { size: { 1440: { '01': 3.75 }, 360: { '01': 2.6 } } });
  assert.match(html, /<button class="btn-text emphasis-large src-size" style="--src-fs: 3\.75; --src-fs-sm: 2\.6" type="button">01<\/button>/);
  assert.match(html, /<button class="btn[^"]*" type="submit">Next<\/button>/, 'a body-size label stays a button');
  assert.match(html, /\.btn-text \{ padding: 0;/);
});
check('tiles: a kept accordion whose items each sit inside one tile stays collapsed in its tile', () => {
  const t = (n) => [{ kind: 'heading', level: 'h3', text: `Area ${n}` }, { kind: 'heading', level: 'h4', text: `Explore ${n}` }, { kind: 'paragraph', text: `Hidden ${n}.` }];
  const ordered = [...t(1), ...t(2)];
  const html = r2(ordered, { layout: 'tiles', behaviour: 'accordion' }, {}, { tiles: [{ range: [0, 3], row: 0, width: 0.45 }, { range: [3, 6], row: 0, width: 0.45 }], behaviour: { accordion: { items: [{ head: [1, 2], panel: [2, 3] }, { head: [4, 5], panel: [5, 6] }] } } });
  assert.equal((html.match(/<details class="accordion-item"><summary>/g) || []).length, 2);
  assert.match(html, /<div class="tile[^"]*"[^>]*>[\s\S]*?<details class="accordion-item"><summary>[\s\S]*?Explore 1[\s\S]*?Hidden 1/);
});
check('tiles: a band-wide image a cover tile shows is positioned at the tile\'s column of its row', () => {
  const t = (n) => [photo(`wide-${n}`, { rw: 1280, backdrop: 'bare', height: 711, background: undefined }), { kind: 'heading', level: 'h3', text: `Platform ${n}` }];
  const html = r2([...t(1), ...t(2), ...t(3)], { layout: 'tiles', width: 'wide' }, {}, { measure: 1224, tiles: [{ range: [0, 2], row: 0, width: 0.29 }, { range: [2, 4], row: 0, width: 0.29 }, { range: [4, 6], row: 0, width: 0.29 }] });
  const pos = [...html.matchAll(/class="card-img" style="object-position: (\d+)% 50%"/g)].map((m) => Number(m[1]));
  assert.equal(pos.length, 3); assert.ok(pos[0] < pos[1] && pos[1] < pos[2], String(pos));
});
check('tiles in stacked rows: the tiles of one row whose closing links the source lines up share a foot; full-width tiles span the line and each row starts a new one', () => {
  const card = (n) => [{ kind: 'heading', level: 'h3', text: `Area ${n}` }, { kind: 'paragraph', text: `Body ${n}.` }, { kind: 'cta', text: `Learn more ${n}`, absHref: `https://example.test/${n}` }];
  const ordered = [{ kind: 'heading', level: 'h2', text: 'Our work' }, ...card(1), ...card(2), ...card(3), { kind: 'heading', level: 'h2', text: 'Key achievements' }, { kind: 'paragraph', text: 'Stat one.' }, { kind: 'paragraph', text: 'Stat two.' }];
  const tiles = [{ range: [0, 1], row: 0, width: 1 }, { range: [1, 4], row: 1, width: 0.31 }, { range: [4, 7], row: 1, width: 0.31 }, { range: [7, 10], row: 1, width: 0.31 }, { range: [10, 11], row: 2, width: 1 }, { range: [11, 12], row: 3, width: 0.31 }, { range: [12, 13], row: 3, width: 0.31 }];
  const b = { 'learn more 1': 1907, 'learn more 2': 1907, 'learn more 3': 1927 };
  const place = ordered.map((n, j) => ({ k: normText(n.text), r: 0, col: j % 3, y: (b[normText(n.text)] || 1000) - 40, b: b[normText(n.text)] || 1000, ...(n.kind === 'cta' ? { c: true } : {}) }));
  const html = r2(ordered, { layout: 'tiles', width: 'wide' }, { place }, { tiles });
  const tileTags = [...html.matchAll(/<div class="(tile[^"]*)" style="([^"]*)"/g)].map((m) => [m[1], m[2]]);
  assert.deepEqual(tileTags.map(([c]) => c.includes('cta-foot')), [false, true, true, false, false, false, false], 'the two lined-up links foot their tiles; the third is out of line');
  assert.match(html, /\.tile\.cta-foot > \.actions:last-child \{ margin-top: auto;/);
  assert.deepEqual(tileTags.map(([, st]) => (st.match(/grid-column[^;]*/) || [''])[0]), ['grid-column: 1 / -1', 'grid-column-start: 1', '', '', 'grid-column: 1 / -1', 'grid-column-start: 1', '']);
  const one = r2(ordered.slice(1, 10), { layout: 'tiles', width: 'wide' }, { place }, { tiles: [{ range: [0, 3], row: 0, width: 0.31 }, { range: [3, 6], row: 0, width: 0.31 }, { range: [6, 9], row: 0, width: 0.31 }] });
  assert.ok(!/grid-column/.test(one.match(/<div class="tiles[\s\S]*?<\/section>/)[0].replace(/<style[\s\S]*?<\/style>/g, '')), 'one row: no line placement');
});

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
