#!/usr/bin/env node
// skills/reskin/scripts/test/figma-templates.test.mjs — page templates in a Figma file (figma/templates.mjs)
// and `figma-donor.mjs templates`, on a synthetic file, no network: a template nested in a top-level
// SECTION pairs its desktop and mobile frames and knows where it sits in its root screenshot; a frame
// without a header and a footer, and a lone mobile frame, are not templates; an instance section names its
// component set; kindOf / slotKind; each page type binds by name + kinds + order, or to none below the
// threshold; the same inputs give the same bytes; the CLI writes reskin/template-binding.json.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { baseModule, bindTemplates, buildBinding, findTemplates, kindOf, lcsRatio, MODULE_WEIGHTS, moduleIndex, nameScore, nameStem, resolveModule, slotKind, sourceModules, templateModules, THRESHOLD, WEIGHTS } from '../figma/templates.mjs';
import { pageScore, sectionRect } from '../figma-gate/page-match.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', 'figma-donor.mjs');
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

// ---- a synthetic file -----------------------------------------------------------------------------
const node = (id, name, type, [x, y, width, height], children = [], extra = {}) => ({ id, name, type, absoluteBoundingBox: { x, y, width, height }, children, ...extra });
const inst = (id, name, componentId, b, children = []) => node(id, name, 'INSTANCE', b, children, { componentId });
const logo = (id, x, y) => node(id, 'Logo', 'VECTOR', [x, y, 120, 40]);
// Top-level SECTION "TEMPLATES" at (0,0) > SECTION "Landing" > a 1440 desktop and a 390 mobile frame;
// SECTION "Error" > one desktop frame named for its page. Desktop "Landing" at (200,300).
const landingDesktop = node('12:0', 'Desktop', 'FRAME', [200, 300, 1440, 3000], [
  inst('12:1', 'Header', 'C:hdr', [200, 300, 1440, 80], [logo('12:11', 220, 320)]),
  inst('12:2', 'Instance', 'C:heroL', [200, 380, 1440, 600]),
  inst('12:3', 'Row', 'C:teaser', [200, 980, 1440, 1600]),
  inst('12:4', 'Footer', 'C:ftr', [200, 2900, 1440, 400]),
]);
const landingMobile = node('13:0', 'Mobile', 'FRAME', [1800, 300, 390, 5000], [
  // a single wrapper child holds the bands
  node('13:9', 'Content', 'FRAME', [1800, 300, 390, 5000], [
    inst('13:1', 'Header', 'C:hdr', [1800, 300, 390, 60]),
    inst('13:2', 'Instance', 'C:heroS', [1800, 360, 390, 500]),
    inst('13:3', 'Row', 'C:teaser', [1800, 860, 390, 3700]),
    inst('13:4', 'Footer', 'C:ftr', [1800, 4560, 390, 740]),
  ]),
]);
const errorDesktop = node('15:0', 'Error 1440', 'FRAME', [200, 3600, 1440, 1200], [
  // a top band with a logo and no header name, and a full-width band ending at the bottom
  node('15:1', 'Top', 'FRAME', [200, 3600, 1440, 80], [node('15:11', 'Brand mark', 'VECTOR', [220, 3620, 100, 40])]),
  node('15:2', 'Body copy', 'FRAME', [200, 3680, 1440, 800]),
  node('15:3', 'Legal', 'FRAME', [200, 4480, 1440, 320]),
]);
const templatesSection = node('10:0', 'TEMPLATES', 'SECTION', [0, 0, 4000, 6000], [
  node('11:0', 'Landing', 'SECTION', [100, 200, 2200, 5200], [landingDesktop, landingMobile]),
  node('14:0', 'Error', 'SECTION', [100, 3500, 1700, 1400], [errorDesktop]),
]);
// No header or footer: swatches side by side.
const moodboard = node('20:0', 'Moodboard', 'FRAME', [5000, 0, 1440, 900], [
  node('20:1', 'Swatch A', 'FRAME', [5000, 0, 400, 300]),
  node('20:2', 'Swatch B', 'FRAME', [5500, 300, 400, 300]),
  node('20:3', 'Swatch C', 'FRAME', [6000, 600, 400, 300]),
]);
// A page-shaped mobile frame with no desktop beside it.
const loneMobile = node('21:0', 'Mobile only', 'FRAME', [7000, 0, 375, 2000], [
  node('21:1', 'Header', 'FRAME', [7000, 0, 375, 60]),
  node('21:2', 'Text', 'FRAME', [7000, 60, 375, 1500]),
  node('21:3', 'Footer', 'FRAME', [7000, 1560, 375, 440]),
]);
const shallow = (n) => ({ ...n, children: undefined });
const FILE = { document: { children: [{ id: '0:1', name: 'Templates', type: 'CANVAS', children: [shallow(templatesSection), shallow(moodboard), shallow(loneMobile)] }] } };
// The component maps come with the nodes response, the way the cache holds them.
const NODES = { nodes: {
  '10:0': {
    document: templatesSection,
    components: { 'C:hdr': { name: 'Site Header' }, 'C:heroL': { name: 'Size=Large', componentSetId: 'S:hero' }, 'C:heroS': { name: 'Size=Small', componentSetId: 'S:hero' }, 'C:teaser': { name: 'Teaser Grid' }, 'C:ftr': { name: 'Site Footer' } },
    componentSets: { 'S:hero': { name: 'Hero Banner' } },
  },
  '20:0': { document: moodboard },
  '21:0': { document: loneMobile },
} };
const SHOTS = { '10:0': 'templates', '20:0': 'moodboard' };
const TEMPLATES = findTemplates({ file: FILE, nodes: NODES, shots: SHOTS });

// ---- detection --------------------------------------------------------------------------------------
check('a template nested in a top-level SECTION: desktop + mobile paired, label from its section, offset in the root screenshot', () => {
  const t = TEMPLATES.find((x) => x.id === '12:0');
  assert.ok(t, 'landing template not found');
  assert.equal(t.label, 'Landing');
  assert.deepEqual(t.page, { node: '0:1', name: 'Templates' });
  assert.deepEqual(t.container, { node: '11:0', name: 'Landing' });
  assert.deepEqual(t.desktop, { node: '12:0', width: 1440, height: 3000, root: '10:0', rootShot: 'templates', offset: { x: 200, y: 300 } });
  assert.deepEqual(t.mobile, { node: '13:0', width: 390, height: 5000, root: '10:0', rootShot: 'templates', offset: { x: 1800, y: 300 } });
  assert.deepEqual(t.header, { node: '12:1', name: 'Header' });
  assert.deepEqual(t.footer, { node: '12:4', name: 'Footer' });
  assert.deepEqual(t.sections.map((s) => [s.node, s.kind, s.y, s.height]), [['12:2', 'hero', 80, 600], ['12:3', 'cards', 680, 1600]]);
  assert.deepEqual(t.mobileSections.map((s) => [s.node, s.kind]), [['13:2', 'hero'], ['13:3', 'cards']]);
});
check('an instance section names its component set (the variant\'s set), with both ids', () => {
  const s = TEMPLATES.find((x) => x.id === '12:0').sections[0];
  assert.equal(s.component, 'Hero Banner');
  assert.equal(s.componentId, 'C:heroL');
  assert.equal(s.componentSetId, 'S:hero');
});
check('header and footer by shape: a top band with a logo, a full-width band ending at the bottom; a page-named frame keeps its name', () => {
  const t = TEMPLATES.find((x) => x.id === '15:0');
  assert.ok(t, 'error template not found');
  assert.equal(t.label, 'Error 1440');
  assert.equal(t.mobile, null);
  assert.equal(t.mobileSections, null);
  assert.deepEqual([t.header.node, t.footer.node], ['15:1', '15:3']);
  assert.deepEqual(t.sections.map((s) => [s.node, s.kind, s.component]), [['15:2', 'text', null]]);
});
check('a frame without a header and a footer, and a lone mobile frame, are not templates; document order', () => {
  assert.deepEqual(TEMPLATES.map((t) => t.id), ['12:0', '15:0']);
});
check('a template\'s named ancestor lends it its name', () => {
  const page = node('31:0', 'Page: Login', 'FRAME', [0, 0, 1440, 2000], [
    node('31:1', 'Header', 'FRAME', [0, 0, 1440, 80]),
    node('31:2', 'Body copy', 'FRAME', [0, 80, 1440, 1600]),
    node('31:3', 'Footer', 'FRAME', [0, 1680, 1440, 320]),
  ]);
  const wrapper = node('30:1', 'Frame 17', 'FRAME', [0, 0, 2000, 2200], [page, node('30:2', 'Sticky', 'FRAME', [1500, 0, 300, 300])]);
  const root = node('30:0', 'Product Overview', 'SECTION', [0, 0, 2400, 2400], [wrapper]);
  const [tpl] = findTemplates({ file: { document: { children: [{ id: '0:2', name: 'P', type: 'CANVAS', children: [root] }] } } });
  assert.equal(tpl.id, '31:0');
  assert.equal(tpl.ancestor.name, 'Product Overview');
  const bare = { ...tpl };
  delete bare.ancestor;
  assert.ok(nameScore({ type: 'product' }, tpl) > nameScore({ type: 'product' }, bare), `${nameScore({ type: 'product' }, tpl)}`);
});
check('a wrapper frame lists its instances top to bottom', () => {
  const page = node('41:0', 'Product', 'FRAME', [0, 0, 1440, 2000], [
    node('41:1', 'Header', 'FRAME', [0, 0, 1440, 80]),
    node('41:2', 'Frame 2', 'FRAME', [0, 80, 1440, 600], [
      node('41:20', 'Frame 9', 'FRAME', [0, 80, 1440, 600], [
        inst('41:21', 'Social', 'C:social', [0, 90, 1440, 100]),
        inst('41:22', 'Tabs', 'C:tabs', [0, 80, 1440, 500], [inst('41:23', 'Tab', 'C:tab', [0, 80, 200, 40])]),
        node('41:24', 'Hidden', 'INSTANCE', [0, 70, 1440, 10], [], { componentId: 'C:x', visible: false }),
      ]),
    ]),
    inst('41:3', 'Text', 'C:text', [0, 680, 1440, 1000]),
    node('41:4', 'Footer', 'FRAME', [0, 1680, 1440, 320]),
  ]);
  const file = { document: { children: [{ id: '0:3', name: 'P', type: 'CANVAS', children: [page] }] }, components: { 'C:tabs': { name: 'Tabs' } } };
  const [tpl] = findTemplates({ file });
  const [wrap, text] = tpl.sections;
  assert.deepEqual(wrap.inner.map((i) => i.name), ['Tabs', 'Social']);
  assert.deepEqual(wrap.inner[0], { node: '41:22', name: 'Tabs', component: 'Tabs', componentId: 'C:tabs', componentSetId: null });
  assert.equal('inner' in text, false);
});
check('nameStem drops viewport words', () => {
  assert.equal(nameStem('Product – Desktop 1440'), 'product');
  assert.equal(nameStem('product/mobile-390'), 'product');
});

// ---- kinds --------------------------------------------------------------------------------------------
check('kindOf: keyword kinds, an EDS block name, other', () => {
  const cases = { 'Hero Banner': 'hero', 'Teaser Grid': 'cards', 'FAQ list': 'accordion', 'Video player': 'media', 'Rich Text': 'text', 'Contact form': 'form', 'Tab Bar': 'tabs', Testimonial: 'quote', Carousel: 'carousel', 'Frame 12': 'other', '': 'other' };
  for (const [name, kind] of Object.entries(cases)) assert.equal(kindOf(name), kind, name);
});
const h = (level, text = 'x') => ({ kind: 'heading', level, text });
const img = { kind: 'image' };
const p = { kind: 'paragraph', text: 'x' };
const cta = { kind: 'cta', text: 'x' };
check('slotKind: form, tabs, hero, cards, media, text, other', () => {
  assert.equal(slotKind({ slot: 's3', ordered: [h('h2'), { kind: 'formControl' }] }), 'form');
  assert.equal(slotKind({ slot: 's2', ordered: [h('h2'), p], behaviour: { tabs: true } }), 'tabs');
  assert.equal(slotKind({ slot: 's2', ordered: [h('h2'), p], behaviour: { accordion: { items: [] } } }), 'accordion');
  assert.equal(slotKind({ slot: 's1', ordered: [h('h1'), p, img] }, { index: 0 }), 'hero');
  assert.equal(slotKind({ slot: 's2', ordered: [h('h1'), p, img] }, { index: 1 }), 'text');
  assert.equal(slotKind({ slot: 's2', ordered: [h('h2'), h('h3'), img, h('h3'), cta, h('h3'), img] }), 'cards');
  assert.equal(slotKind({ slot: 's2', ordered: [h('h3'), img, h('h3'), img] }), 'text');
  assert.equal(slotKind({ slot: 's4', ordered: [img, img] }), 'media');
  assert.equal(slotKind({ slot: 's5', ordered: [] }), 'other');
  assert.equal(slotKind({ slot: 's5', ordered: [h('h2'), p] }), 'text');
});

// ---- binding --------------------------------------------------------------------------------------------
const MODELS = {
  index: { sections: [{ slot: 's1', ordered: [h('h1'), p, img] }, { slot: 's2', ordered: [h('h2'), h('h3'), img, h('h3'), img, h('h3'), img] }] },
  'not-found': { sections: [{ slot: 's1', ordered: [h('h2'), p] }] },
  'news-1': { sections: [{ slot: 's1', ordered: [h('h1'), p] }, { slot: 's2', ordered: [img] }, { slot: 's3', ordered: [p] }] },
};
const PAGES = [
  { slug: 'index', url: 'https://example.com/', type: 'home' },
  { slug: 'not-found', url: 'https://example.com/404', type: 'error' },
  { slug: 'news-0', url: 'https://example.com/news/0', type: 'article' },
  { slug: 'news-1', url: 'https://example.com/news/1', type: 'article' },
  { slug: 'contact', url: 'https://example.com/contact', type: 'contact' },
  { slug: 'orphan', url: 'https://example.com/orphan' },
];
const BINDING = buildBinding({ templates: TEMPLATES, pages: PAGES, models: MODELS });
check('each type binds by name + kinds + order; the archetype is the first page with a content model', () => {
  assert.deepEqual(WEIGHTS, { name: 0.4, kinds: 0.3, order: 0.3 });
  assert.equal(THRESHOLD, 0.5);
  assert.deepEqual(Object.keys(BINDING.types), ['home', 'error', 'article', 'contact']);
  const home = BINDING.types.home;
  assert.deepEqual([home.template, home.label, home.score, home.archetype, home.basis], ['12:0', 'Landing', 1, 'index', 'name+kinds+order']);
  assert.deepEqual(home.parts, { name: 1, kinds: 1, order: 1 });
  assert.deepEqual([BINDING.types.error.template, BINDING.types.error.label], ['15:0', 'Error 1440']);
  assert.equal(BINDING.types.article.archetype, 'news-1');
  assert.equal(BINDING.untyped, 1);
});
check('below the threshold a type has no template; its best candidate is still shown; a type without a model is scored on the name alone', () => {
  const a = BINDING.types.article;
  assert.equal(a.template, null);
  assert.equal(a.label, null);
  assert.ok(a.score < THRESHOLD, String(a.score));
  assert.equal(a.candidates[0].template, '15:0');
  assert.equal(a.candidates.length, 2);
  const c = BINDING.types.contact;
  assert.deepEqual([c.template, c.basis, c.score, c.archetype], [null, 'name-only', 0, null]);
  const low = buildBinding({ templates: TEMPLATES, pages: PAGES, models: MODELS, threshold: 0.2 });
  assert.equal(low.types.article.template, '15:0');
});
check('a template that fits by kinds and order wins over one that only shares the name', () => {
  const tpl = (id, label, kinds) => ({ id, label, name: label, container: null, sections: kinds.map((kind) => ({ kind })) });
  const out = bindTemplates({ templates: [tpl('1', 'Overview', ['text']), tpl('2', 'Page', ['hero', 'cards', 'text'])], types: [{ type: 'landing-alt', archetype: 'x', sections: ['hero', 'cards', 'text'] }] });
  assert.equal(out['landing-alt'].template, '2');
  assert.equal(lcsRatio(['hero', 'cards', 'text'], ['hero', 'text']), 2 / 3);
});
check('ties go to document order; several types may share one template', () => {
  const tpl = (id) => ({ id, label: 'Landing', name: 'Landing', container: null, sections: [{ kind: 'hero' }] });
  const out = bindTemplates({ templates: [tpl('a'), tpl('b')], types: [{ type: 'home', sections: ['hero'] }, { type: 'start', sections: ['hero'] }] });
  assert.deepEqual([out.home.template, out.start.template], ['a', 'a']);
});
check('deterministic: the same inputs give the same bytes', () => {
  assert.equal(JSON.stringify(findTemplates({ file: FILE, nodes: NODES, shots: SHOTS })), JSON.stringify(TEMPLATES));
  assert.equal(JSON.stringify(buildBinding({ templates: TEMPLATES, pages: PAGES, models: MODELS })), JSON.stringify(BINDING));
});

// ---- modules ----------------------------------------------------------------------------------------
const RULES = { modules: [
  { id: 'M1', name: 'Hero', frame: 'S:hero', status: 'include' },
  { id: 'M2', name: 'Teaser Grid', frame: '99:1', status: 'include' },
  { id: 'M3', name: 'Body copy', frame: '99:2', status: 'exclude' },
] };
check('a template section resolves to the included module it is: by component set, by component name; excluded modules never', () => {
  const index = moduleIndex(RULES, null);
  const t = TEMPLATES.find((x) => x.id === '12:0');
  assert.deepEqual(t.sections.map((s) => resolveModule(s, index)), ['M1', 'M2']);
  assert.equal(resolveModule(TEMPLATES.find((x) => x.id === '15:0').sections[0], index), null);
  const withRules = buildBinding({ templates: TEMPLATES, pages: PAGES, models: MODELS, rules: RULES });
  assert.deepEqual(withRules.templates['12:0'].sections, [{ node: '12:2', name: 'Instance', kind: 'hero', module: 'M1', y: 80, height: 600 }, { node: '12:3', name: 'Row', kind: 'cards', module: 'M2', y: 680, height: 1600 }]);
  assert.deepEqual(withRules.templates['12:0'].mobileSections.map((s) => s.module), ['M1', 'M2']);
});
check('capture → binding → page gate: a bound section keeps its slice of the template image, so the visual part is scored', () => {
  const t = BINDING.templates['12:0'];
  const png = { width: 4000, height: 6000 };
  assert.deepEqual(sectionRect(t.desktop, t.sections[0], png), { x: 200, y: 380, w: 1440, h: 600 });
  assert.ok(t.mobileSections.every((s) => sectionRect(t.mobile, s, png)), JSON.stringify(t.mobileSections));
  assert.equal(pageScore({ structure: 1, visual: 0.4 }).pass, false);
});

// ---- binding by modules ------------------------------------------------------------------------------
// A made-up kit: a template named for another page, whose wrappers hold the real instances.
const KIT_RULES = { modules: [
  { id: 'M1', name: 'Hero', frame: 'K:hero', status: 'include' },
  { id: 'M2', name: 'Text', frame: 'K:text', status: 'include' },
  { id: 'M4', name: 'Cards', frame: 'K:cards', status: 'include' },
  { id: 'M4b', variantOf: 'M4', name: 'Cards wide', frame: 'K:cardsw', status: 'include' },
  { id: 'M7', name: 'Tabs', frame: 'K:tabs', status: 'include' },
] };
const kitPage = node('51:0', 'Page: Login', 'FRAME', [0, 0, 1440, 3000], [
  node('51:1', 'Header', 'FRAME', [0, 0, 1440, 80]),
  inst('51:2', 'Hero', 'K:hero', [0, 80, 1440, 600]),
  node('51:3', 'Frame 2', 'FRAME', [0, 680, 1440, 600], [inst('51:31', 'Social', 'K:social', [0, 680, 1440, 80]), inst('51:32', 'Tabs', 'K:tabs', [0, 760, 1440, 520])]),
  node('51:4', 'Frame 1', 'FRAME', [0, 1280, 1440, 800], [inst('51:41', 'Cards', 'K:cards', [0, 1280, 1440, 800])]),
  inst('51:5', 'Text', 'K:text', [0, 2080, 1440, 600]),
  node('51:6', 'Footer', 'FRAME', [0, 2680, 1440, 320]),
]);
const KIT = findTemplates({ file: { document: { children: [{ id: '0:5', name: 'Kit', type: 'CANVAS', children: [kitPage] }] } } });
const PRODUCT_MODEL = { sections: [
  { slot: 's1', ordered: [h('h1'), p, img] },
  { slot: 's2', ordered: [h('h2'), p], behaviour: { tabs: true } },
  { slot: 's3', ordered: [h('h2'), h('h3'), img, h('h3'), img, h('h3'), img] },
  { slot: 's4', ordered: [h('h2'), p] },
  { slot: 's5', ordered: [] },
] };
const productMapping = (slots) => ({ pages: { 'prod-1': { slots } } });
const PRODUCT_MAPPING = productMapping({ s1: { module: 'M1' }, s2: { module: 'M7' }, s3: { module: 'M4b' }, s4: { module: 'M2' }, s5: { module: 'M2' } });
const kitBinding = (mapping, extra = {}) => buildBinding({ templates: KIT, pages: [{ slug: 'prod-1', url: 'https://example.com/products', type: 'products' }], models: { 'prod-1': PRODUCT_MODEL }, rules: KIT_RULES, mapping, ...extra });
check('a misnamed template binds by its modules; a wrapper yields its instances\' modules and drops one with none', () => {
  assert.deepEqual(MODULE_WEIGHTS, { name: 0.2, modules: 0.4, order: 0.4 });
  assert.deepEqual(templateModules(KIT[0], moduleIndex(KIT_RULES, null), KIT_RULES), ['M1', 'M7', 'M4', 'M2']);
  assert.deepEqual(sourceModules(PRODUCT_MODEL, PRODUCT_MAPPING.pages['prod-1'], KIT_RULES), ['M1', 'M7', 'M4', 'M2']);
  const b = kitBinding(PRODUCT_MAPPING);
  const t = b.types.products;
  assert.deepEqual([t.template, t.basis, t.parts], ['51:0', 'name+modules+order', { name: 0, modules: 1, order: 1 }]);
  assert.equal(t.score, 0.8);
  assert.deepEqual(b.weights, { modules: MODULE_WEIGHTS, kinds: WEIGHTS });
});
check('M4b matches M4: a variantOf row, else a trailing letter after the number', () => {
  assert.equal(baseModule('M4b', KIT_RULES), 'M4');
  assert.equal(baseModule('M9c', { modules: [] }), 'M9');
  assert.equal(baseModule('M10', KIT_RULES), 'M10');
  assert.equal(baseModule(null, KIT_RULES), null);
});
check('no mapping keeps the kinds basis: the same types as before', () => {
  assert.deepEqual(JSON.parse(JSON.stringify(BINDING.types)), { home: { template: '12:0', label: 'Landing', score: 1, parts: { name: 1, kinds: 1, order: 1 }, archetype: 'index', basis: 'name+kinds+order', candidates: [{ template: '12:0', label: 'Landing', score: 1 }, { template: '15:0', label: 'Error 1440', score: 0 }] }, error: { template: '15:0', label: 'Error 1440', score: 1, parts: { name: 1, kinds: 1, order: 1 }, archetype: 'not-found', basis: 'name+kinds+order', candidates: [{ template: '15:0', label: 'Error 1440', score: 1 }, { template: '12:0', label: 'Landing', score: 0 }] }, article: { template: null, label: null, score: 0.25, parts: { name: 0, kinds: 0.5, order: 0.33 }, archetype: 'news-1', basis: 'name+kinds+order', candidates: [{ template: '15:0', label: 'Error 1440', score: 0.25 }, { template: '12:0', label: 'Landing', score: 0 }] }, contact: { template: null, label: null, score: 0, parts: { name: 0, kinds: 0, order: 0 }, archetype: null, basis: 'name-only', candidates: [{ template: '12:0', label: 'Landing', score: 0 }, { template: '15:0', label: 'Error 1440', score: 0 }] } });
  assert.equal(kitBinding(PRODUCT_MAPPING, { rules: null }).types.products.basis, 'name+kinds+order', 'no curation rules: no modules to compare');
});
check('a type with no mapping.json entry keeps the kinds basis beside one that has it', () => {
  const b = buildBinding({ templates: TEMPLATES, pages: PAGES, models: MODELS, rules: RULES, mapping: { pages: { index: { slots: { s1: { module: 'M1' }, s2: { module: 'M2' } } } } } });
  assert.deepEqual([b.types.home.basis, b.types.home.template], ['name+modules+order', '12:0']);
  assert.deepEqual([b.types.error.basis, b.types.article.basis], ['name+kinds+order', 'name+kinds+order']);
});
check('a slot with no module uses its kind; no mapping page gives no modules', () => {
  const model = { sections: [{ slot: 's1', ordered: [h('h2'), p] }] };
  assert.deepEqual(sourceModules(model, { slots: { s1: { layout: 'stack' } } }, KIT_RULES), ['kind:text']);
  assert.deepEqual(sourceModules(model, undefined, KIT_RULES), []);
});
check('the binding writes a wrapper section\'s modules: one as module, several as modules', () => {
  const by = Object.fromEntries(kitBinding(PRODUCT_MAPPING).templates['51:0'].sections.map((s) => [s.name, s]));
  assert.deepEqual([by['Frame 2'].module, by['Frame 1'].module, by.Hero.module], ['M7', 'M4', 'M1']);
  assert.equal('modules' in by['Frame 2'], false);
  const shop = node('61:0', 'Page: Shop', 'FRAME', [0, 0, 1440, 2000], [
    node('61:1', 'Header', 'FRAME', [0, 0, 1440, 80]),
    node('61:2', 'Frame 9', 'FRAME', [0, 80, 1440, 1200], [inst('61:21', 'Tabs', 'K:tabs', [0, 80, 1440, 600]), inst('61:22', 'Cards', 'K:cards', [0, 680, 1440, 600])]),
    inst('61:3', 'Text', 'K:text', [0, 1280, 1440, 400]),
    node('61:4', 'Footer', 'FRAME', [0, 1680, 1440, 320]),
  ]);
  const two = findTemplates({ file: { document: { children: [{ id: '0:6', name: 'Kit', type: 'CANVAS', children: [shop] }] } } });
  const w = buildBinding({ templates: two, rules: KIT_RULES }).templates['61:0'].sections.find((s) => s.name === 'Frame 9');
  assert.equal(w.module, null);
  assert.deepEqual(w.modules, ['M7', 'M4']);
});
check('a mapping with no slot module keeps the kinds basis', () => {
  const t = kitBinding(productMapping({ s1: { layout: 'stack' }, s2: { layout: 'stack' } })).types.products;
  assert.equal(t.basis, 'name+kinds+order');
});
check('an old templates.json without inner: a wrapper gives its kind and does not throw', () => {
  const old = { sections: [{ node: '1:1', name: 'Tab area', kind: 'tabs' }, { node: '1:2', name: 'Frame 3', kind: 'other' }, { node: '1:3', name: 'Hero', componentId: 'K:hero', kind: 'hero' }] };
  assert.deepEqual(templateModules(old, moduleIndex(KIT_RULES, null), KIT_RULES), ['kind:tabs', 'M1']);
});
check('a poor fit binds null and still shows its best candidate', () => {
  const t = kitBinding(productMapping({ s1: { module: 'M9' }, s2: { module: 'M10' }, s3: { module: 'M9' }, s4: { module: 'M10' } })).types.products;
  assert.equal(t.template, null);
  assert.equal(t.basis, 'name+modules+order');
  assert.equal(t.candidates[0].template, '51:0');
});

// ---- the CLI ------------------------------------------------------------------------------------------
const scratch = mkdtempSync(join(tmpdir(), 'figma-templates-test-'));
let n = 0;
const project = () => { n += 1; const d = join(scratch, `p${n}`, 'stardust'); mkdirSync(d, { recursive: true }); return d; };
const put = (root, rel, value) => { mkdirSync(dirname(join(root, rel)), { recursive: true }); writeFileSync(join(root, rel), `${JSON.stringify(value, null, 2)}\n`); };
const cli = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [CLI, 'templates', ...args], { cwd: dirname(cwd), encoding: 'utf8', env: { ...process.env, FIGMA_TOKEN: '' } });
  return { code: r.status, stdout: r.stdout, stderr: r.stderr };
};
const seeded = (templates = TEMPLATES) => {
  const d = project();
  put(d, 'canon-source/templates.json', { _provenance: { writtenAt: '2020-01-01T00:00:00.000Z' }, templates });
  put(d, 'state.json', { pages: PAGES });
  for (const [slug, m] of Object.entries(MODELS)) put(d, `reskin/content-model/${slug}/content-model.json`, m);
  put(d, 'reskin/curation-rules.json', RULES);
  return d;
};
check('templates: writes reskin/template-binding.json and prints one line per type', () => {
  const d = seeded();
  const r = cli(d);
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.ok(lines.includes('home: Landing (12:0) 1.00'), r.stdout);
  assert.ok(lines.includes('error: Error 1440 (15:0) 1.00'), r.stdout);
  assert.ok(lines.some((l) => /^article: none \(best Error 1440 0\.\d\d\)$/.test(l)), r.stdout);
  assert.ok(lines.some((l) => /^contact: none .*name only/.test(l)), r.stdout);
  assert.match(r.stdout, /1 page\(s\) in state\.json have no type/);
  assert.equal(lines.at(-1), '4 types, 2 bound, 2 templates');
  const b = JSON.parse(readFileSync(join(d, 'reskin', 'template-binding.json'), 'utf8'));
  assert.deepEqual(Object.keys(b), ['_provenance', 'threshold', 'weights', 'types', 'templates']);
  assert.equal(b.threshold, 0.5);
  assert.equal(b.types.home.template, '12:0');
  assert.equal(b.templates['12:0'].sections[0].module, 'M1');
  assert.ok(b._provenance.readArtifacts.includes('stardust/reskin/content-model/index/content-model.json'), JSON.stringify(b._provenance));
  const before = readFileSync(join(d, 'reskin', 'template-binding.json'), 'utf8');
  assert.equal(cli(d).code, 0);
  assert.equal(readFileSync(join(d, 'reskin', 'template-binding.json'), 'utf8'), before, 'a re-run changed the bytes');
});
check('templates reads mapping.json: a mapped type binds by modules, the rest say why they use kinds', () => {
  const d = seeded();
  put(d, 'reskin/mapping.json', { pages: { index: { slots: { s1: { module: 'M1' }, s2: { module: 'M2' } } } } });
  const r = cli(d);
  assert.equal(r.code, 0, r.stderr);
  const lines = r.stdout.trim().split('\n');
  assert.ok(lines.includes('home: Landing (12:0) 1.00'), r.stdout);
  assert.ok(lines.includes('error: Error 1440 (15:0) 1.00 (kinds: no mapping.json entry for not-found)'), r.stdout);
  const b = JSON.parse(readFileSync(join(d, 'reskin', 'template-binding.json'), 'utf8'));
  assert.equal(b.types.home.basis, 'name+modules+order');
  assert.equal(b.types.error.basis, 'name+kinds+order');
  assert.ok(b._provenance.readArtifacts.includes('stardust/reskin/mapping.json'), JSON.stringify(b._provenance));
  assert.match(b._provenance.note, /\{ name, modules, order \} from mapping\.json, else \{ name, kinds, order \}/);
  put(d, 'reskin/curation-rules.json', { modules: [] });
  assert.ok(cli(d).stdout.split('\n').includes('home: Landing (12:0) 1.00 (kinds: no included module in curation-rules.json)'));
  put(d, 'reskin/curation-rules.json', RULES);
  put(d, 'reskin/mapping.json', { pages: { index: { slots: { s1: { layout: 'stack' } } } } });
  const unnamed = cli(d).stdout;
  assert.ok(unnamed.split('\n').includes('home: Landing (12:0) 1.00 (kinds: no mapped section names a module)'), unnamed);
  rmSync(join(d, 'reskin', 'curation-rules.json'));
  const norules = cli(d).stdout;
  assert.ok(norules.split('\n').includes('home: Landing (12:0) 1.00 (kinds: no curation-rules.json)'), norules);
});
check('templates --threshold: a lower threshold binds more; a bad value is exit 2', () => {
  const d = seeded();
  assert.match(cli(d, '--threshold', '0.2').stdout, /^article: Error 1440 \(15:0\)/m);
  const bad = cli(d, '--threshold', '2');
  assert.equal(bad.code, 2);
  assert.match(bad.stderr, /--threshold/);
});
check('templates: no page templates in the file → every type null and one line saying so', () => {
  const d = seeded([]);
  const r = cli(d);
  assert.equal(r.code, 0, r.stderr);
  assert.match(r.stdout, /no page templates in the file: every type uses the section approach/);
  const b = JSON.parse(readFileSync(join(d, 'reskin', 'template-binding.json'), 'utf8'));
  assert.ok(Object.values(b.types).every((t) => t.template === null));
  assert.deepEqual(b.templates, {});
});
check('templates: a missing templates.json or state.json → exit 2 naming the command that writes it, nothing written', () => {
  const d = project();
  let r = cli(d);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /templates\.json.*run capture/);
  put(d, 'canon-source/templates.json', { templates: [] });
  r = cli(d);
  assert.equal(r.code, 2);
  assert.match(r.stderr, /state\.json.*extract/);
  assert.ok(!existsSync(join(d, 'reskin', 'template-binding.json')));
});

check('templates --confidential: refused until reskin/template-binding.json is ignored, then written', () => {
  const d = seeded();
  const env = { GIT_CONFIG_GLOBAL: '/dev/null', GIT_CONFIG_NOSYSTEM: '1', GIT_CEILING_DIRECTORIES: scratch };
  Object.assign(process.env, env);
  assert.equal(spawnSync('git', ['init', '-q'], { cwd: dirname(d) }).status, 0);
  let r = cli(d, '--confidential');
  assert.equal(r.code, 2, r.stdout);
  assert.match(r.stderr, /reskin\/template-binding\.json/);
  assert.ok(!existsSync(join(d, 'reskin', 'template-binding.json')));
  writeFileSync(join(d, '.gitignore'), 'reskin/template-binding.json\n');
  r = cli(d, '--confidential');
  assert.equal(r.code, 0, r.stderr);
  assert.ok(existsSync(join(d, 'reskin', 'template-binding.json')));
});

rmSync(scratch, { recursive: true, force: true });
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed');
process.exit(failed ? 1 : 0);
