// skills/reskin/scripts/test/figma-gate-eds.test.mjs — the preview join reads each module's EDS block by deploy
// Step 2 (io.mjs edsModules: curation-rules eds, else figma/eds-map.mjs on the name) and fails each slot whose
// authored section does not hold that block (plainJoin naming, each also a "block naming:" problem). Run: node --test <this file>.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { edsModules } from '../figma-gate/io.mjs';
import { plainJoin, plainSections } from '../figma-gate/plain-join.mjs';

const rules = { modules: [
  { id: 'M1', name: 'Q&A', status: 'include' },
  { id: 'M2', name: 'Teaser', status: 'include' },
  { id: 'M3', name: 'Button', status: 'include' },
  { id: 'M4', name: 'Promo', status: 'include', eds: { block: 'columns', variant: 'promo' } },
  { name: 'Related', status: 'excluded' },
] };

test('edsModules: deploy Step 2 on the module name, an eds override wins, excluded modules are absent', () => {
  const eds = edsModules(rules);
  assert.deepEqual([...eds.keys()], ['M1', 'M2', 'M3', 'M4']);
  assert.equal(eds.get('M1').block, 'accordion');
  assert.deepEqual([eds.get('M2').block, eds.get('M2').variant], ['cards', 'teaser']);
  assert.equal(eds.get('M3').block, null);
  assert.deepEqual(eds.get('M4'), { block: 'columns', variant: 'promo' });
});

const doc = (...divs) => `<body><main>${divs.join('')}</main></body>`;
const html = doc(
  '<div><div class="accordion"><div><div><h2>Questions</h2></div></div></div></div>',
  '<div><div class="columns"><div><div><h2>Read more</h2></div></div></div></div>',
  '<div><h2>Go</h2><div class="section-metadata"><div><div>style</div><div>dark</div></div></div></div>',
  '<div><div class="cards"><div><div><h2>Promo time</h2></div></div></div></div>',
);
const plain = plainSections(html);
const local = [
  { slot: 's01', module: 'M1', text: 'Questions', nested: false },
  { slot: 's02', module: 'M2', text: 'Read more', nested: false },
  { slot: 's03', module: 'M3', text: 'Go', nested: false },
  { slot: 's04', module: 'M4', text: 'Promo time', nested: false },
];
const mapping = local.map(({ slot, module }) => ({ slot, module, status: 'mapped' }));
const anchors = new Map([['s01', 'questions'], ['s02', 'read more'], ['s03', 'go'], ['s04', 'promo time']]);
const modules = new Map([['M1', '1:1'], ['M2', '1:2'], ['M3', '1:3'], ['M4', '1:4']]);

test('plainSections: each section lists the blocks authored in it, metadata blocks aside', () => {
  assert.deepEqual(plain.map((s) => s.blocks), [['accordion'], ['columns'], [], ['cards']]);
});

test('plainJoin naming: a slot not authored as its module\'s EDS block is a failure, one "block naming:" problem each', () => {
  const r = plainJoin({ local, plain, decorated: plain.map((s) => s.text), mapping, anchors, modules, eds: edsModules(rules) });
  assert.equal(r.pass, false);
  assert.deepEqual(r.notes, []);
  const want = [
    's02: M2 is the EDS block "cards" (deploy Step 2 D11) but plain section 1 authors columns',
    's04: M4 is the EDS block "columns" (deploy Step 2 D11) but plain section 3 authors cards',
  ];
  assert.deepEqual(r.naming, want);
  assert.deepEqual(r.problems, want.map((n) => `block naming: ${n}`));
});

test('plainJoin naming: every slot authored as its module\'s EDS block passes', () => {
  const right = plainSections(html.replace('class="columns"', 'class="cards teaser"').replace('<div class="cards"><div><div><h2>Promo', '<div class="columns promo"><div><div><h2>Promo'));
  const r = plainJoin({ local, plain: right, decorated: right.map((s) => s.text), mapping, anchors, modules, eds: edsModules(rules) });
  assert.deepEqual([r.pass, r.naming, r.problems], [true, [], []]);
});

test('plainJoin naming: default content (D1) authored as a block is listed; no eds map lists nothing', () => {
  const bad = plainSections(html.replace('<h2>Go</h2>', '<div class="button"><div><div><h2>Go</h2></div></div></div>'));
  const r = plainJoin({ local, plain: bad, decorated: bad.map((s) => s.text), mapping, anchors, modules, eds: edsModules(rules) });
  assert.ok(r.naming.includes('s03: M3 is default content (deploy Step 2 D1) but plain section 2 authors button'), r.naming.join('\n'));
  const none = plainJoin({ local, plain, decorated: plain.map((s) => s.text), mapping, anchors, modules });
  assert.deepEqual([none.pass, none.naming], [true, []]);
});

test('plainJoin naming: a hero authored as default content with an image in the first section is the stock auto-built hero; anywhere else it fails', () => {
  const heroRules = { modules: [{ id: 'H', name: 'Hero', status: 'include' }, { id: 'T', name: 'Text band', status: 'include', eds: { block: null } }] };
  const slots = [{ slot: 's01', module: 'H', text: 'Welcome', nested: false }, { slot: 's02', module: 'T', text: 'More', nested: false }];
  const maps = slots.map(({ slot, module }) => ({ slot, module, status: 'mapped' }));
  const anchorsHT = new Map([['s01', 'welcome'], ['s02', 'more']]);
  const mods = new Map([['H', '2:1'], ['T', '2:2']]);
  const run = (...divs) => {
    const p = plainSections(doc(...divs));
    return plainJoin({ local: slots, plain: p, decorated: p.map((s) => s.text), mapping: maps, anchors: anchorsHT, modules: mods, eds: edsModules(heroRules) });
  };
  const img = '<p><picture><img src="./media_1.png" alt="A board"></picture></p>';
  assert.deepEqual(run('<div></div>', `<div><h1>Welcome</h1>${img}</div>`, '<div><h2>More</h2></div>').problems, []);
  assert.deepEqual(run('<div><h1>Welcome</h1></div>', '<div><h2>More</h2></div>').naming, ['s01: H is the EDS block "hero" (deploy Step 2 D11) but plain section 0 authors no block']);
  assert.deepEqual(run('<div><h2>More</h2></div>', `<div><h1>Welcome</h1>${img}</div>`).naming.filter((n) => n.startsWith('s01')), ['s01: H is the EDS block "hero" (deploy Step 2 D11) but plain section 1 authors no block']);
});
