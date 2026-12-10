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
import { blockName, captureSmells, checkMapping, chromeTextMissing, contrast, deployMap, findRepeat, localSubpath, MAPPING_SCHEMA, mappingWarnings, modelHasButton, registerRendered, render, rendersButton, slotParts, tileSpans, tokenVars } from '../stream-render.mjs';
import { advance } from '../../../stardust/scripts/state.mjs';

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
  assert.match(ih, /\.card > \.media-icon:first-child \{ margin: 0 0 16px; \}[\s\S]*\.card \.media-icon img \{ width: var\(--icon-size\); \}/);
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
  assert.doesNotMatch(one(ordered, { layout: 'cards' }).html, /class="card card-overlay/);
  assert.deepEqual(checkMapping({ pages: { t: { slots: { s01: { layout: 'cards overlay' } } } } }), []);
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
  assert.match(html, /<div class="tiles"><div class="tile card card-overlay place-x-end place-y-middle place-boxed" style="--tile-span: 8; --media-height: 566px; --place-width: 43%"><img class="card-img" [^>]*alt="Q"><div class="card-body">[\s\S]*Quote/);
  assert.match(html, /<div class="tile" style="--tile-span: 4">[\s\S]*Results[\s\S]*<div class="tile" style="--tile-span: 12">[\s\S]*We have 180/);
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
check('cards with no repeating run: the last image above its text and what follows it is one card, the text before it stays the intro', () => {
  const { html, warnings } = one([
    { kind: 'heading', level: 'h3', text: 'Follow-up' }, { kind: 'paragraph', text: 'Reassess.' },
    { kind: 'image', currentSrc: 'https://cdn.example.test/c.png', alt: 'Sheet' }, { kind: 'heading', level: 'h4', text: 'Sheet' }, { kind: 'cta', text: 'DE', absHref: 'https://example.test/de' },
  ], { layout: 'cards' });
  assert.match(html, /<h3 class="heading">Follow-up<\/h3>\s*<p class="lead">Reassess\.<\/p>\s*<div class="cards" style="--cards-columns: 3"><div class="card"><figure class="media"><img[^>]*><\/figure>/);
  assert.ok(!warnings.some((w) => /no repeating run/.test(w)), warnings.join('\n'));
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
check('findRepeat: list items holding only a link stay one list; the lone card after them is still a card', () => {
  const link = (t) => ({ kind: 'listItem', text: t, children: [{ kind: 'cta', text: t, href: `/${t}` }] });
  const card = { kind: 'listItem', text: 'Card', children: [{ kind: 'image', src: 'c.png' }, { kind: 'heading', level: 'h3', text: 'Card' }, { kind: 'paragraph', text: 'p' }] };
  const stream = [{ kind: 'heading', level: 'h2', text: 'Resources' }, link('a'), link('b'), link('c'), card];
  assert.equal(findRepeat(stream), null, 'linked list items are not a repeating card run');
  const { html } = one(stream, { layout: 'cards' });
  assert.equal((html.match(/class="card"/g) || []).length, 1, 'one card, and the links are not cards');
  assert.ok(['a', 'b', 'c'].every((t) => html.includes(`href="/${t}"`)), html);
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
    'pages.isi.slots.s03.behaviour: "tray sticky" is not space-separated tray | tabs | accordion | scroll',
    'pages.isi.slots.s03.dropped.tabs: needs the why, a non-empty string',
    'pages.isi.slots.s03.dropped.modal: not a behaviour (tray | tabs | accordion | scroll)',
  ]);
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

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
