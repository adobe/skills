#!/usr/bin/env node
// skills/reskin/scripts/test/figma-gate-page.test.mjs — the page-match gate (figma-gate/page-match.mjs and
// figma-gate.mjs page): section matching (explicit, module, kind; extras, missing, order), the grid similarity on
// synthetic RGBA images, the score with and without a template image, and the CLI: --help, the SKIP paths, usage
// errors, and (with playwright) a structure-only PASS and FAIL on a local page; with pngjs too, the visual part
// against a template image drawn from the same page. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import {
  gridOf, gridSimilarity, matchSections, moduleKinds, PASS, pageFragment, pageLines, pageScore, resolveBinding, sectionRect, structureScore, templateSectionsOf, WEIGHTS,
} from '../figma-gate/page-match.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'figma-gate.mjs');
const scratch = mkdtempSync(join(tmpdir(), 'figma-gate-page-'));
let failed = 0;
const report = (name, e) => {
  if (!e) { console.log(`✓ ${name}`); return; }
  failed += 1;
  console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`);
};
const check = (name, fn) => { try { fn(); report(name); } catch (e) { report(name, e); } };
const acheck = async (name, fn) => { try { await fn(); report(name); } catch (e) { report(name, e); } };
const run = (args, cwd) => spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });

const T = [
  { node: '1:5', name: 'Hero', kind: 'hero', module: 'M1', y: 0, height: 40 },
  { node: '1:6', name: 'Features', kind: 'cards', module: 'M2', y: 40, height: 40 },
  { node: '1:7', name: 'FAQ', kind: 'accordion', module: null, y: 80, height: 40 },
];

check('matchSections: explicit templateSection first, then module, then kind; each template section once; extras', () => {
  const { matched, missing, extras } = matchSections(T, [
    { slot: 's01', module: 'M9', templateSection: '1:6' },
    { slot: 's02', module: 'M1' },
    { slot: 's03', module: 'M2' },
    { slot: 's04', module: 'M7', kind: 'accordion' },
    { slot: 's05', module: 'M8', kind: 'other' },
  ]);
  assert.deepEqual(matched.map((m) => [m.slot, m.node, m.by]), [['s01', '1:6', 'templateSection'], ['s02', '1:5', 'module'], ['s04', '1:7', 'kind']]);
  assert.deepEqual(extras.map((e) => e.slot), ['s03', 's05'], 'M2 lost its template section to the explicit pin; other never matches');
  assert.deepEqual(missing, []);
});

check('matchSections: an explicit pin wins over an earlier module match; null modules never match', () => {
  const { matched, missing } = matchSections(T, [{ slot: 's01', module: 'M1' }, { slot: 's02', module: null, templateSection: '1:5' }, { slot: 's03', module: null }]);
  assert.deepEqual(matched.map((m) => [m.slot, m.node]), [['s02', '1:5']]);
  assert.deepEqual(missing.map((t) => t.node), ['1:6', '1:7']);
});

check('matchSections: a wrapper template section pairs by any of its modules', () => {
  const wrap = [{ node: '1:8', name: 'Frame 9', kind: 'other', module: null, modules: ['M7', 'M4'] }];
  const { matched, extras } = matchSections(wrap, [{ slot: 's01', module: 'M4' }, { slot: 's02', module: 'M7' }]);
  assert.deepEqual(matched.map((m) => [m.slot, m.node, m.by]), [['s01', '1:8', 'module']]);
  assert.deepEqual(extras.map((e) => e.slot), ['s02'], 'each template section once');
});

check('structureScore: presence, order (longest run in template order), structure; missing and extras', () => {
  const all = structureScore(T, [{ slot: 'a', module: 'M1' }, { slot: 'b', module: 'M2' }, { slot: 'c', kind: 'accordion' }]);
  assert.deepEqual([all.presence, all.order, all.structure], [1, 1, 1]);
  const swapped = structureScore(T, [{ slot: 'a', kind: 'accordion' }, { slot: 'b', module: 'M1' }, { slot: 'c', module: 'M2' }, { slot: 'x', module: 'M5' }]);
  assert.equal(swapped.presence, 1);
  assert.equal(swapped.order, 2 / 3);
  assert.equal(swapped.structure, (1 + 2 / 3) / 2);
  assert.deepEqual(swapped.extras.map((e) => e.slot), ['x']);
  const half = structureScore(T, [{ slot: 'a', module: 'M2' }]);
  assert.deepEqual([half.presence, half.order], [1 / 3, 1], 'one matched section is in order');
  assert.deepEqual(half.missing.map((t) => t.name), ['Hero', 'FAQ']);
  const none = structureScore(T, [{ slot: 'a', module: 'M5' }]);
  assert.deepEqual([none.presence, none.order, none.structure], [0, 1, 0.5]);
  assert.equal(structureScore([], [{ slot: 'a' }]).presence, 1, 'a template with no sections');
});

// An RGBA image, { width, height, data }, as pngjs decodes one.
const image = (width, height, paint) => {
  const data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) data.set(paint(x, y), (y * width + x) * 4);
  return { width, height, data };
};
const white = [255, 255, 255, 255];
const black = [0, 0, 0, 255];

check('gridOf: mean RGB per cell of a rect, alpha over white; every cell at least one pixel', () => {
  const img = image(4, 2, (x) => (x < 2 ? black : white));
  assert.deepEqual(gridOf(img, undefined, 2, 1).cells, [[0, 0, 0], [255, 255, 255]]);
  assert.deepEqual(gridOf(img, { x: 2, y: 0, w: 2, h: 2 }, 1, 1).cells, [[255, 255, 255]]);
  const clear = image(2, 2, () => [0, 0, 0, 0]);
  assert.deepEqual(gridOf(clear, undefined, 1, 1).cells, [[255, 255, 255]], 'transparent is white');
  assert.equal(gridOf(image(3, 2, () => white)).cells.length, 12 * 8, 'more cells than pixels');
  assert.throws(() => gridOf(img, { x: 0, y: 0, w: 0, h: 2 }), /empty rect/);
});

check('gridSimilarity: 1 for equal grids, 0 for black against white, scale-free (a taller crop of the same layout)', () => {
  const half = (w, h) => image(w, h, (x) => (x < w / 2 ? black : white));
  assert.equal(gridSimilarity(gridOf(half(24, 16)), gridOf(half(24, 16))), 1);
  assert.equal(gridSimilarity(gridOf(image(4, 4, () => black)), gridOf(image(4, 4, () => white))), 0);
  assert.equal(gridSimilarity(gridOf(half(24, 16)), gridOf(half(48, 80))), 1);
  assert.ok(Math.abs(gridSimilarity(gridOf(half(24, 16)), gridOf(image(24, 16, () => black))) - 0.5) < 1e-9);
  assert.throws(() => gridSimilarity(gridOf(half(4, 4), undefined, 2, 2), gridOf(half(4, 4))), /different sizes/);
});

check('pageScore: 0.6 structure + 0.4 visual, PASS at 0.8; no template image scores the structure alone', () => {
  assert.deepEqual([WEIGHTS.structure, WEIGHTS.visual, PASS], [0.6, 0.4, 0.8]);
  assert.ok(Math.abs(pageScore({ structure: 1, visual: 0.5 }).score - 0.8) < 1e-9);
  assert.equal(pageScore({ structure: 0.5, visual: 1 }).pass, false);
  assert.deepEqual(pageScore({ structure: 0.85, visual: null }), { score: 0.85, pass: true, structure: 0.85, visual: null });
});

check('sectionRect: the frame at its offset, the section at its y and height, clamped to the image', () => {
  const png = { width: 100, height: 200 };
  assert.deepEqual(sectionRect({ width: 80, offset: { x: 10, y: 20 } }, { y: 30, height: 50 }, png), { x: 10, y: 50, w: 80, h: 50 });
  assert.deepEqual(sectionRect({ width: 200, offset: { x: 0, y: 0 } }, { y: 180, height: 50 }, png), { x: 0, y: 180, w: 100, h: 20 });
  assert.equal(sectionRect({ width: 80 }, { y: 300, height: 50 }, png), null);
});

check('resolveBinding, templateSectionsOf, moduleKinds', () => {
  const binding = { types: { product: { template: '1:2' }, article: { template: null } }, templates: { '1:2': { label: 'Product', desktop: { width: 1440 }, sections: T } } };
  assert.equal(resolveBinding(binding, 'product', 'p').id, '1:2');
  assert.match(resolveBinding(binding, 'article', 'p').skip, /^article has no bound template \(section approach\)$/);
  assert.equal(resolveBinding(binding, 'article', 'p').review, 'no template fit article');
  const fit = { ...binding, types: { products: { template: null, candidates: [{ template: '1:2', label: 'Product', score: 0.43 }] } } };
  assert.equal(resolveBinding(fit, 'products', 'p').review, 'no template fit products (best Product 0.43)');
  assert.equal(resolveBinding({ ...fit, templates: {} }, 'products', 'p').review, undefined, 'no templates in the file: nothing to review');
  assert.match(resolveBinding(binding, 'news', 'p').skip, /^news has no bound template/);
  assert.equal(resolveBinding(binding, 'news', 'p').review, undefined, 'a type the binding does not list');
  assert.match(resolveBinding(binding, null, 'p').skip, /^p has no page type/);
  assert.throws(() => resolveBinding({ types: { x: { template: '9:9' } }, templates: {} }, 'x', 'p'), /binds x to 9:9/);
  assert.equal(resolveBinding({ types: { y: { template: null, candidates: [{ label: 'Hand edited' }] } }, templates: { '1:2': {} } }, 'y', 'p').review, 'no template fit y (best Hand edited 0.00)');
  const pins = templateSectionsOf({ pages: { p: { slots: { s01: { templateSection: '1:6' }, s02: { module: 'M1' } } } } }, 'p');
  assert.deepEqual([...pins], [['s01', '1:6']]);
  assert.deepEqual([...templateSectionsOf(null, 'p')], []);
  const kinds = moduleKinds(binding, new Map([['M1', { block: 'cards' }], ['M4', { block: 'accordion' }], ['M5', { block: null }], ['M6', { block: 'promo' }]]));
  assert.deepEqual(Object.fromEntries(kinds), { M1: 'hero', M2: 'cards', M4: 'accordion', M5: 'text' }, 'the binding wins over the block; an unknown block has no kind');
});

check('pageLines and pageFragment: the verdict line, missing, extra and order lines; the skip', () => {
  const r = {
    label: 'Product', score: 0.71, pass: false,
    structure: { structure: 0.75, order: 0.5, inOrder: 1, matched: [{ slot: 's01', name: 'FAQ' }, { slot: 's02', name: 'Hero' }] },
    visual: { score: null, reason: 'no template image' },
    missing: [{ node: '1:6', name: 'Features', kind: 'cards' }],
    extras: [{ slot: 's03', module: 'M5' }],
  };
  assert.deepEqual(pageLines(r), [
    'page FAIL 71% vs Product (structure 75%, visual: null (no template image))',
    '  missing: Features (cards)',
    '  extra: s03 M5',
    '  order: 1/2 matched sections in template order (page: s01→FAQ, s02→Hero)',
  ]);
  assert.equal(pageFragment(r), 'FAIL 71% vs Product');
  assert.equal(pageLines({ ...r, pass: true, score: 0.86, visual: { score: 0.8 }, missing: [], extras: [], structure: { ...r.structure, order: 1, structure: 0.9 } })[0], 'page PASS 86% vs Product (structure 90%, visual 80%)');
  assert.deepEqual(pageLines({ skipped: true, reason: 'article has no bound template (section approach)' }), ['page SKIP: article has no bound template (section approach)']);
  assert.equal(pageFragment({ skipped: true, reason: 'why' }), 'n/a: why');
  const review = { skipped: true, reason: 'products has no bound template (section approach)', review: 'no template fit products (best Product 0.43)' };
  assert.deepEqual(pageLines(review), ['page REVIEW: no template fit products (best Product 0.43)']);
  assert.equal(pageFragment(review), 'needs-review: no template fit products (best Product 0.43)');
});

// ---- the CLI ----
let n = 0;
const project = ({ binding, state, mapping } = {}) => {
  n += 1;
  const root = join(scratch, `p${n}`);
  const dir = join(root, 'stardust');
  mkdirSync(join(dir, 'reskin'), { recursive: true });
  if (binding) writeFileSync(join(dir, 'reskin', 'template-binding.json'), typeof binding === 'string' ? binding : JSON.stringify(binding));
  if (state) writeFileSync(join(dir, 'state.json'), typeof state === 'string' ? state : JSON.stringify(state));
  if (mapping) writeFileSync(join(dir, 'reskin', 'mapping.json'), JSON.stringify(mapping));
  return { root, dir, out: join(dir, '.work', 'reskin', 'gates', 'home', 'figma') };
};
const pageJson = (p) => JSON.parse(readFileSync(join(p.out, 'page.json'), 'utf8'));
const binding = (sections = T, extra = {}) => ({
  threshold: 0.5,
  types: { product: { template: '1:2', label: 'Product' }, article: { template: null } },
  templates: { '1:2': { label: 'Product', desktop: { node: '1:2', width: 1440, height: 120, root: '1:1', offset: { x: 0, y: 0 }, ...extra }, mobile: null, sections, mobileSections: null } },
});

check('page --help: usage before any I/O', () => {
  const cwd = join(scratch, 'empty');
  mkdirSync(cwd);
  const r = run(['page', '--help'], cwd);
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /figma-gate\.mjs page --page <slug> --url <url\|file> \[--type <page type>\]/);
  assert.match(r.stdout, /page SKIP: <type> has no bound template \(section approach\)/);
  assert.ok(!existsSync(join(cwd, 'stardust')));
});

check('page: usage errors exit 2 (no --page, no --url, a broken binding file, a type bound to an undescribed template)', () => {
  const p = project();
  assert.match(run(['page', '--url', 'x.html', '--dir', p.dir], p.root).stderr, /page needs --page/);
  assert.equal(run(['page', '--page', 'home', '--dir', p.dir], p.root).status, 2);
  const broken = project({ binding: '{', state: { pages: [{ slug: 'home', type: 'product' }] } });
  const r = run(['page', '--page', 'home', '--url', 'x.html', '--dir', broken.dir], broken.root);
  assert.equal(r.status, 2);
  assert.match(r.stderr, /template-binding\.json is not valid JSON/);
  const undescribed = project({ binding: { types: { product: { template: '9:9' } }, templates: {} } });
  const u = run(['page', '--page', 'home', '--url', 'x.html', '--type', 'product', '--dir', undescribed.dir], undescribed.root);
  assert.equal(u.status, 2);
  assert.match(u.stderr, /binds product to 9:9/);
});

check('page SKIP: no binding file, an unbound type (state.json), a type the binding does not list (--type); page.json skipped', () => {
  const none = project({ state: '{ not json' });
  const r = run(['page', '--page', 'home', '--url', 'x.html', '--type', 'product', '--dir', none.dir], none.root);
  assert.equal(r.status, 0, r.stderr);
  assert.equal(r.stdout.trim(), 'page SKIP: product has no bound template (section approach)');
  assert.deepEqual(pageJson(none), { page: 'home', type: 'product', skipped: true, reason: 'product has no bound template (section approach)' });
  const unbound = project({ binding: { ...binding(), templates: {} }, state: { pages: [{ slug: 'home', type: 'article' }] } });
  const u = run(['page', '--page', 'home', '--url', 'x.html', '--dir', unbound.dir], unbound.root);
  assert.equal(u.status, 0, u.stderr);
  assert.equal(u.stdout.trim(), 'page SKIP: article has no bound template (section approach)');
  assert.equal(pageJson(unbound).skipped, true);
  assert.match(pageFragment(pageJson(unbound)), /^n\/a: /, 'an unbound type with no templates in the file stays n/a');
  const typed = run(['page', '--page', 'home', '--url', 'x.html', '--type', 'news', '--dir', unbound.dir], unbound.root);
  assert.match(typed.stdout, /^page SKIP: news has no bound template/);
});

check('page: an unbound type in a file with templates needs review; exit 1, page.json keeps the review', () => {
  const b = binding();
  b.types.products = { template: null, candidates: [{ template: '1:2', label: 'Product', score: 0.43 }] };
  const p = project({ binding: b, state: { pages: [{ slug: 'home', type: 'products' }] } });
  const r = run(['page', '--page', 'home', '--url', 'x.html', '--dir', p.dir], p.root);
  assert.equal(r.status, 1, r.stderr);
  assert.equal(r.stdout.trim(), 'page REVIEW: no template fit products (best Product 0.43)');
  assert.equal(pageJson(p).review, 'no template fit products (best Product 0.43)');
  assert.equal(pageFragment(pageJson(p)), 'needs-review: no template fit products (best Product 0.43)');
});

let playwrightOk = false;
let pngOk = false;
try { await import('playwright'); playwrightOk = true; } catch { console.log('skip  page against a local page (playwright not importable here)'); }
try { await import('pngjs'); pngOk = true; } catch { console.log('skip  page visual against a template image (pngjs not importable here)'); }

// Three 40px bands: M1 red, M2 green, M3 blue.
const PAGE = (sections) => `<!doctype html><html><head><style>body{margin:0} section{height:40px}</style></head><body><main>${sections}</main></body></html>`;
const band = (slot, module, color, extra = '') => `<section data-slot="${slot}" data-module="${module}" style="background:${color}"${extra}></section>`;
const writePage = (p, html) => { const f = join(p.root, 'page.html'); writeFileSync(f, html); return f; };

if (playwrightOk) {
  await acheck('page on a local page, no template image: structure alone; PASS with every section in order, extras listed', async () => {
    const p = project({ binding: binding(), state: { pages: [{ slug: 'home', type: 'product' }] }, mapping: { pages: { home: { slots: { s03: { templateSection: '1:7' } } } } } });
    const url = writePage(p, PAGE(band('s01', 'M1', 'red') + band('s02', 'M2', 'green') + band('s03', 'M3', 'blue') + band('s04', 'M4', 'gray')));
    const r = run(['page', '--page', 'home', '--url', url, '--dir', p.dir], p.root);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.stdout.trim().split('\n'), ['page PASS 100% vs Product (structure 100%, visual: null (no template image))', '  extra: s04 M4']);
    const j = pageJson(p);
    assert.equal(j.template, '1:2');
    assert.deepEqual(j.structure.matched.map((m) => [m.slot, m.node, m.by]), [['s01', '1:5', 'module'], ['s02', '1:6', 'module'], ['s03', '1:7', 'templateSection']]);
    assert.deepEqual(j.extras, [{ slot: 's04', module: 'M4' }]);
    assert.equal(j.visual.score, null);
  });

  await acheck('page FAIL below 80%: a missing section and the order broken (data-template-section read from the DOM); exit 1', async () => {
    const p = project({ binding: binding() });
    const url = writePage(p, PAGE(band('s01', 'M2', 'green') + band('s02', 'M9', 'blue', ' data-template-section="1:5"')));
    const r = run(['page', '--page', 'home', '--url', url, '--type', 'product', '--dir', p.dir], p.root);
    assert.equal(r.status, 1, r.stdout + r.stderr);
    const lines = r.stdout.trim().split('\n');
    assert.equal(lines[0], 'page FAIL 58% vs Product (structure 58%, visual: null (no template image))');
    assert.ok(lines.includes('  missing: FAQ (accordion)'));
    assert.match(lines.at(-1), /^ {2}order: 1\/2 matched sections in template order \(page: s01→Features, s02→Hero\)$/);
  });

  await acheck('all: page after join; with no binding file it stays out of steps and the fragment; bound, it gates; unbound, needs-review or n/a', async () => {
    const { main } = await import('../figma-gate.mjs');
    const { makeProject } = await import('./fixtures/figma-gate/setup.mjs');
    const stub = { geometry: async () => 0, ramp: async () => 0, pixel: async () => 0, register: async () => 0 };
    const allOf = async (p, args = []) => {
      const out = [];
      const code = await main(['all', '--page', p.slug, '--url', p.page, ...args, '--dir', p.dir], { log: (m) => out.push(m), warn: () => {}, steps: stub });
      const s = JSON.parse(readFileSync(join(p.dir, '.work', 'reskin', 'gates', p.slug, 'figma', 'summary.json'), 'utf8'));
      return { code, out, s };
    };
    n += 1;
    const p = makeProject(join(scratch, `all${n}`));
    const plain = await allOf(p);
    assert.equal(plain.code, 0, plain.out.join('\n'));
    assert.ok(plain.out.includes(`page SKIP: ${p.slug} has no bound template (section approach)`), plain.out.join('\n'));
    assert.deepEqual(Object.keys(plain.s.steps), ['join', 'geometry', 'ramp', 'pixel', 'register']);
    assert.ok(!('page' in plain.s.ledgerFragment));

    const sections = [{ node: '1:5', name: 'Hero', kind: 'hero', module: 'M1', y: 0, height: 640 }, { node: '1:6', name: 'Features', kind: 'cards', module: 'M2', y: 640, height: 600 }];
    writeFileSync(join(p.dir, 'reskin', 'template-binding.json'), JSON.stringify({ ...binding(sections), types: { product: { template: '1:2' }, article: { template: null } } }));
    const bound = await allOf(p, ['--type', 'product']);
    assert.equal(bound.code, 0, bound.out.join('\n'));
    assert.deepEqual(Object.keys(bound.s.steps), ['join', 'page', 'geometry', 'ramp', 'pixel', 'register']);
    assert.equal(bound.s.steps.page.verdict, 'PASS 100% vs Product');
    assert.deepEqual(Object.keys(bound.s.ledgerFragment).slice(0, 4), ['regime', 'figmaVersion', 'join', 'page']);
    assert.match(bound.s.invocation, / --type product /);

    writeFileSync(join(p.dir, 'reskin', 'template-binding.json'), JSON.stringify(binding(sections.slice(0, 1).concat({ ...sections[1], module: 'M7', kind: 'form' }, { node: '1:8', name: 'Contact', kind: 'form', module: null, y: 1240, height: 200 }))));
    const failing = await allOf(p, ['--type', 'product']);
    assert.equal(failing.code, 1, failing.out.join('\n'));
    assert.match(failing.s.ledgerFragment.page, /^FAIL \d+% vs Product$/);
    assert.ok(failing.out.some((l) => l === '  missing: Contact (form)'));

    const unbound = await allOf(p, ['--type', 'article']);
    assert.equal(unbound.code, 1, unbound.out.join('\n'));
    assert.equal(unbound.s.ledgerFragment.page, 'needs-review: no template fit article');

    writeFileSync(join(p.dir, 'reskin', 'template-binding.json'), JSON.stringify({ ...binding(sections), templates: {} }));
    const none = await allOf(p, ['--type', 'article']);
    assert.equal(none.code, 0, none.out.join('\n'));
    assert.equal(none.s.ledgerFragment.page, 'n/a: article has no bound template (section approach)');
  });

  if (pngOk) {
    await acheck('page visual: each section against its slice of the template image; a wrong colour lowers it', async () => {
      const { chromium } = await import('playwright');
      const p = project({ binding: binding(T, { rootShot: 'home-root' }), state: { pages: [{ slug: 'home', type: 'product' }] } });
      const shots = join(p.dir, 'canon-source', 'assets', 'screenshots');
      mkdirSync(shots, { recursive: true });
      const browser = await chromium.launch();
      try {
        const page = await browser.newPage({ viewport: { width: 1440, height: 120 } });
        await page.goto(pathToFileURL(writePage(p, PAGE(band('s01', 'M1', 'red') + band('s02', 'M2', 'green') + band('s03', 'M3', 'blue')))).href);
        writeFileSync(join(shots, 'home-root.png'), await page.screenshot());
      } finally { await browser.close(); }
      writeFileSync(join(shots, 'index.json'), JSON.stringify({ 'home-root': { node: '1:1', width: 1440, height: 120, renderable: true } }));
      const same = writePage(p, PAGE(band('s01', 'M1', 'red') + band('s02', 'M2', 'green') + band('s03', 'M3', 'blue', ' data-template-section="1:7"')));
      const r = run(['page', '--page', 'home', '--url', same, '--dir', p.dir], p.root);
      assert.equal(r.status, 0, r.stdout + r.stderr);
      assert.match(r.stdout, /^page PASS 100% vs Product \(structure 100%, visual 100%\)$/m);
      assert.ok(existsSync(join(p.out, 'page', 's01.desktop.template.png')));
      const off = writePage(p, PAGE(band('s01', 'M1', 'black') + band('s02', 'M2', 'black') + band('s03', 'M3', 'black', ' data-template-section="1:7"')));
      const o = run(['page', '--page', 'home', '--url', off, '--dir', p.dir], p.root);
      const j = pageJson(p);
      assert.ok(j.visual.desktop < 0.8, `visual ${j.visual.desktop}`);
      assert.equal(j.score, 0.6 + 0.4 * j.visual.score);
      assert.equal(o.status, j.pass ? 0 : 1);
      writeFileSync(join(shots, 'index.json'), JSON.stringify({ 'home-root': { renderable: false } }));
      run(['page', '--page', 'home', '--url', same, '--dir', p.dir], p.root);
      assert.equal(pageJson(p).visual.reason, 'no template image');
    });
  }
}

console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exitCode = failed ? 1 : 0;
