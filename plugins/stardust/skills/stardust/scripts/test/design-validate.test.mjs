#!/usr/bin/env node
// skills/stardust/scripts/test/design-validate.test.mjs — the design/ validator: the built-in schema checker covers
// every keyword the shipped schemas use (and fails on any other), each schema's rules, requirement-line parsing,
// every cross-file check, the D5 block-without-contract warning vs --new-blocks error, --legacy, the Stitch lint
// skipped with one warning when the pinned linter is absent, and the built-in YAML reader. The Stitch linter is a stub module written
// into a temp project's node_modules; YAML comes from the repo root's js-yaml. No browser. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  ANNOTATION_KEYWORDS, ASSERTION_KEYWORDS, REQUIREMENT_LINE, SCHEMA_DIR, checkSchema, loadSchema, parseRequirements, parseYamlSubset,
  schemaKeywords, splitFrontMatter,
} from '../design-validate.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'design-validate.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'design-validate-test-'));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

// ---- fixtures -------------------------------------------------------------------------------------------------
let n = 0;
const write = (root, rel, body) => { const p = join(root, rel); mkdirSync(dirname(p), { recursive: true }); writeFileSync(p, typeof body === 'string' ? body : JSON.stringify(body, null, 2)); };
// The linter stub reports an error for a `%` radius, as 0.4.0 does, and a warning for a missing primary colour.
const LINTER_STUB = `export function lint(text) {
  const findings = [{ severity: 'info', message: 'summary', rule: 'token-summary' }];
  if (/:\\s*"?\\d+%/.test(text)) findings.push({ severity: 'error', path: 'rounded.pill', message: "'50%' has an invalid unit '%'." });
  if (!/primary:/.test(text)) findings.push({ severity: 'warning', path: 'colors', message: 'no primary', rule: 'missing-primary' });
  return { findings };
}`;
function project({ linter = '0.4.0' } = {}) {
  n += 1;
  const root = join(tmp, `p${n}`);
  mkdirSync(root, { recursive: true });
  write(root, 'package.json', { name: 'site', private: true });
  if (linter) {
    write(root, 'node_modules/@google/design.md/package.json', { name: '@google/design.md', version: linter, type: 'module', exports: { '.': { import: './index.js' }, './linter': { import: './linter.js' } } });
    write(root, 'node_modules/@google/design.md/linter.js', LINTER_STUB);
  }
  return root;
}
const DESIGN_MD = '---\nname: Site\ncolors:\n  primary: "#112233"\n  paper: "#ffffff"\n  text: "#112233"\n  background: "#ffffff"\n  link: "#112233"\ntypography:\n  body:\n    fontFamily: "\\"Body Serif\\", serif"\n    fontSize: 16px\n    lineHeight: 1.5\nrounded:\n  sm: 4px\nspacing:\n  m: 16px\n---\n# Site\n\n## Overview\nCalm.\n';
const TOKENS = {
  color: {
    $type: 'color',
    primary: { $value: { colorSpace: 'srgb', components: [0.0667, 0.1333, 0.2], hex: '#112233' } },
    paper: { $value: { colorSpace: 'srgb', components: [1, 1, 1], hex: '#ffffff' } },
    text: { $value: '{color.primary}' }, background: { $value: '{color.paper}' }, link: { $value: '{color.primary}' },
  },
  font: { body: { $type: 'fontFamily', $value: ['Body Serif', 'serif'] } },
  typography: { body: { $type: 'typography', $value: { fontFamily: '{font.body}', fontSize: { value: 16, unit: 'px' }, lineHeight: 1.5 } } },
  radius: { $type: 'dimension', sm: { $value: { value: 4, unit: 'px' } } },
  spacing: { $type: 'dimension', m: { $value: { value: 16, unit: 'px' } } },
};
const CARDS = {
  $schema: 'https://stardust/schema/component/1', name: 'cards', title: 'Cards',
  anatomy: [{ part: 'list', selector: '.cards > ul' }, { part: 'card', selector: '.cards > ul > li', repeats: true }, { part: 'heading', selector: '.cards h3' }],
  properties: [{ name: 'cards', type: 'list', of: [{ name: 'image', type: 'image', required: true }, { name: 'heading', type: 'text', required: true, maxLength: 60, part: 'heading' }, { name: 'tone', type: 'select', options: ['light', 'dark'] }] }],
  looks: [{ name: 'default' }, { name: 'featured', class: 'featured', description: 'First card twice as wide' }],
  slots: [], related: { uses: ['teaser'] },
};
const TEASER = { name: 'teaser', title: 'Teaser' };
const CARDS_MD = `---
id: cards
name: Cards
version: 0.3.0
format: 2
lifecycle: active
status:
  requirements: in_progress
figma:
storybook:
related_crds:
  dependency: [teaser]
  precedent: []
last_updated: 2026-11-30
---
# CRD: Cards

# 1 · Requirements

## Purpose

Shows a set of linked cards. F9: in prose is not a bullet and is ignored? No: it is not at a line start.

* F1: Shows one card per row of the block,
  wrapped onto a continuation line.
- F2: Each card has an image.
- [open] B1: Remember the scroll position.
- [review] C1: Headings read as a promise.
- [open] [review] C2: Two markers are allowed.

\`\`\`
- this: is code, not a requirement F7 :
\`\`\`

# 2 · Design specifications

- X1: outside section 1 is not checked.
`;
function design(root, { md = DESIGN_MD, product = true, context = { schemaVersion: 1, pageTypes: [{ name: 'article', components: ['cards'] }] }, tokens = TOKENS, components = { 'cards.json': CARDS, 'teaser.json': TEASER, 'cards.md': CARDS_MD }, extra = {} } = {}) {
  const d = join(root, 'design');
  mkdirSync(d, { recursive: true });
  if (md !== null) write(d, 'DESIGN.md', md);
  if (product) write(d, 'PRODUCT.md', '# Product\n');
  if (context !== null) write(d, 'context.json', context);
  if (tokens !== null) write(d, 'tokens/tokens.json', tokens);
  for (const [f, body] of Object.entries(components)) write(d, `components/${f}`, body);
  for (const [f, body] of Object.entries(extra)) write(d, f, body);
  return d;
}
const run = (cwd, ...args) => {
  const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' });
  return { code: r.status, out: r.stdout, err: r.stderr, json: () => JSON.parse(r.stdout) };
};
const rules = (res) => res.json().findings.map((f) => `${f.severity}:${f.rule}:${f.file}`);

// ---- the schema checker ---------------------------------------------------------------------------------------
check('every shipped schema uses only the keywords the built-in checker implements', () => {
  const allowed = new Set([...ASSERTION_KEYWORDS, ...ANNOTATION_KEYWORDS]);
  const files = readdirSync(SCHEMA_DIR).filter((f) => f.endsWith('.schema.json'));
  assert.deepEqual(files.sort(), ['component.schema.json', 'context.schema.json', 'reference-frontmatter.schema.json']);
  for (const f of files) {
    const used = schemaKeywords(loadSchema(f.replace('.schema.json', '')));
    const keywords = [...used].filter((k) => !allowed.has(k));
    assert.deepEqual(keywords, [], `${f} uses ${keywords.join(', ')}`);
  }
});
check('a schema keyword outside the implemented set is detected', () => {
  const used = schemaKeywords({ type: 'object', properties: { a: { oneOf: [{ type: 'string' }] } } });
  assert.ok(used.has('oneOf'));
  assert.ok(!ASSERTION_KEYWORDS.includes('oneOf'));
});
check('checkSchema: type, nullable type, const, enum, pattern, minLength, minimum, minItems', () => {
  assert.deepEqual(checkSchema('x', { type: 'string' }), []);
  assert.match(checkSchema(1, { type: 'string' })[0].message, /expected string, got integer/);
  assert.deepEqual(checkSchema(null, { type: ['string', 'null'] }), []);
  assert.deepEqual(checkSchema(1.5, { type: 'number' }), []);
  assert.match(checkSchema(1.5, { type: 'integer' })[0].message, /got number/);
  assert.match(checkSchema(2, { const: 1 })[0].message, /must be 1/);
  assert.match(checkSchema('b', { enum: ['a'] })[0].message, /one of "a"/);
  assert.match(checkSchema('Ab', { type: 'string', pattern: '^[a-z]+$' })[0].message, /does not match/);
  assert.match(checkSchema('', { type: 'string', minLength: 1 })[0].message, /shorter than 1/);
  assert.match(checkSchema(0, { type: 'integer', minimum: 1 })[0].message, /below 1/);
  assert.match(checkSchema([], { type: 'array', minItems: 1 })[0].message, /fewer than 1/);
});
check('checkSchema: required, additionalProperties false / schema, items with paths, $ref into $defs', () => {
  const schema = { type: 'object', required: ['a'], additionalProperties: false, properties: { a: { type: 'array', items: { $ref: '#/$defs/n' } }, m: { type: 'object', additionalProperties: { enum: ['x'] } } }, $defs: { n: { type: 'string', pattern: '^n' } } };
  assert.deepEqual(checkSchema({ a: ['n1'], m: { k: 'x' } }, schema), []);
  const out = checkSchema({ a: ['n1', 'z'], m: { k: 'y' }, b: 1 }, schema);
  assert.deepEqual(out.map((f) => f.path).sort(), ['/a/1', '/b', '/m/k']);
  assert.match(checkSchema({}, schema)[0].message, /missing required "a"/);
  assert.throws(() => checkSchema('x', { $ref: '#/definitions/x' }), /unsupported \$ref/);
});
check('component schema: the spec example minus status, states and usedBy is valid; those three are rejected', () => {
  const schema = loadSchema('component');
  assert.deepEqual(checkSchema(CARDS, schema), []);
  const bad = checkSchema({ ...CARDS, status: 'stable', states: ['hover'], related: { uses: [], usedBy: ['x'] } }, schema).map((f) => f.path).sort();
  assert.deepEqual(bad, ['/related/usedBy', '/states', '/status']);
  assert.ok(checkSchema({ ...CARDS, _provenance: {} }, schema).some((f) => f.path === '/_provenance'));
  assert.ok(checkSchema({ name: 'x', title: 'X', properties: [{ name: 'a', type: 'video' }] }, schema).some((f) => f.path === '/properties/0/type'));
});
check('context schema: schemaVersion 1 and pageTypes only', () => {
  const schema = loadSchema('context');
  assert.deepEqual(checkSchema({ schemaVersion: 1, pageTypes: [] }, schema), []);
  const bad = checkSchema({ schemaVersion: 2, pageTypes: [], components: [] }, schema).map((f) => f.path).sort();
  assert.deepEqual(bad, ['/components', '/schemaVersion']);
});
check('reference front matter schema: upstream CRD keys verbatim; spec-draft "related" and "lifecycle: draft" rejected', () => {
  const schema = loadSchema('reference-frontmatter');
  assert.deepEqual(checkSchema({ id: 'divider', name: 'Divider', version: '0.4.0', format: 2, lifecycle: 'active', status: { review: 'not_started' }, figma: null, storybook: null, related_crds: { dependency: [], precedent: ['x'] }, last_updated: '2026-09-22' }, schema), []);
  const bad = checkSchema({ id: 'd', version: '1', lifecycle: 'draft', related: {} }, schema).map((f) => f.path).sort();
  assert.deepEqual(bad, ['/lifecycle', '/related', '/version']);
});

// ---- requirement lines ----------------------------------------------------------------------------------------
check('requirement pattern: the exact form the prompt pins', () => {
  for (const ok of ['- F1: a', '* B12: b', '- [open] B3: c', '- [review] C1: d', '- [open] [review] A2: e']) assert.ok(REQUIREMENT_LINE.test(ok), ok);
  for (const bad of ['-F1: a', '  - F1: a', '- F0: a', '- f1: a', '- X1: a', '- [Open] B1: a', '- F1 : a', '- F1:a', '- [open]B1: a']) assert.ok(!REQUIREMENT_LINE.test(bad), bad);
});
check('parseRequirements: section 1 by either heading form, continuation lines, counts, fences skipped, section 2 ignored', () => {
  const fm = splitFrontMatter(CARDS_MD);
  const r = parseRequirements(fm.body);
  assert.equal(r.found, true);
  assert.deepEqual(r.requirements.map((x) => x.id), ['F1', 'F2', 'B1', 'C1', 'C2']);
  assert.equal(r.requirements.filter((x) => x.open).length, 2);
  assert.equal(r.requirements.filter((x) => x.review).length, 2);
  assert.deepEqual(r.problems, []);
  const spec = parseRequirements('## 1. Requirements\n- F1: one.\n- [open] B3: later.\n## 2. Rules and reasons\n- bogus F2 x\n');
  assert.equal(spec.found, true);
  assert.deepEqual(spec.requirements.map((x) => x.id), ['F1', 'B3']);
});
check('parseRequirements: a line that looks like a requirement but breaks the form is a problem; IDs unique', () => {
  const r = parseRequirements('# 1 · Requirements\n## Behaviour\n-B1: tight\n  - B2: nested\n* [open]B3: glued\n- b4: lower\n- H1: unknown prefix\n- F1: ok\n- F1: again\n- [open] [open] F2: twice\n');
  const lines = r.problems.map((p) => p.line).sort((a, b) => a - b);
  assert.deepEqual(lines, [3, 4, 5, 6, 7, 9, 10]);
  assert.match(r.problems.find((p) => p.line === 9).message, /F1 repeated \(first at line 8\)/);
  assert.equal(parseRequirements('# Something\n- F1: x\n').found, false);
});

// ---- the CLI ----------------------------------------------------------------------------------------------------
check('--help: exit 0, usage on stdout, before any I/O', () => {
  const r = run(tmp, '--help');
  assert.equal(r.code, 0); assert.match(r.out, /Usage:/); assert.match(r.out, /--legacy/);
});
check('a complete design/ is clean: exit 0, requirement counts, a block folder without contract is a warning (D5)', () => {
  const root = project(); design(root);
  write(root, 'blocks/hero/hero.js', '');
  write(root, 'blocks/cards/cards.js', '');
  const r = run(root, '--json');
  assert.equal(r.code, 0, r.out + r.err);
  const j = r.json();
  assert.equal(j.ok, true); assert.equal(j.errors, 0);
  assert.deepEqual(j.components.cards, { requirements: 5, open: 2, review: 2 });
  assert.deepEqual(rules(r), ['warning:block-without-contract:components/hero.json']);
  const text = run(root);
  assert.match(text.out, /0 error\(s\), 1 warning\(s\)/); assert.match(text.out, /cards: 5 \(2 \[open\], 2 \[review\]\)/);
});
check('--new-blocks: a block created after the switch without a contract is an error', () => {
  const root = project(); design(root);
  write(root, 'blocks/hero/hero.js', '');
  const r = run(root, '--json', '--new-blocks', 'hero,promo');
  assert.equal(r.code, 1);
  assert.deepEqual(rules(r).sort(), ['error:block-without-contract:components/hero.json', 'error:block-without-contract:components/promo.json']);
});
check('DESIGN.md: front matter, name, Stitch keys only, linter errors and warnings mapped', () => {
  const root = project();
  design(root, { md: '---\n_provenance:\n  writtenBy: x\nrounded:\n  pill: 50%\n---\n# X\n' });
  const r = run(root, '--json');
  assert.equal(r.code, 1);
  const got = rules(r).filter((x) => x.endsWith(':DESIGN.md') && !x.includes('front-matter-generated')).sort();
  assert.deepEqual(got, ['error:front-matter:DESIGN.md', 'error:stitch-keys:DESIGN.md', 'error:stitch:schema:DESIGN.md', 'warning:stitch:missing-primary:DESIGN.md']);
  assert.equal(r.json().findings.find((f) => f.rule === 'stitch:schema').path, '/rounded/pill');
  const none = project(); design(none, { md: '# No front matter\n' });
  assert.ok(rules(run(none, '--json')).includes('error:front-matter:DESIGN.md'));
});
check('contracts: name = stem, unique parts / looks / classes / fields, field shapes, unknown part, uses resolves', () => {
  const root = project();
  const bad = {
    name: 'cards-x', title: 'Cards',
    anatomy: [{ part: 'card', selector: 'li' }, { part: 'card', selector: 'li li' }],
    properties: [{ name: 'a', type: 'text', part: 'nope' }, { name: 'a', type: 'list' }, { name: 'b', type: 'select' }, { name: 'c', type: 'image', maxLength: 3, options: ['x'], of: [{ name: 'd', type: 'text' }] }],
    looks: [{ name: 'wide', class: 'wide' }, { name: 'wide', class: 'wide' }],
    slots: [{ name: 's', accepts: ['ghost'] }, { name: 's' }],
    related: { uses: ['ghost', 'cards'] },
  };
  design(root, { components: { 'cards.json': bad, 'teaser.json': TEASER } });
  const r = run(root, '--json');
  assert.equal(r.code, 1);
  const got = r.json().findings.filter((f) => f.file === 'components/cards.json').map((f) => `${f.rule}${f.path}`).sort();
  assert.deepEqual(got, [
    'field-shape/properties/1', 'field-shape/properties/2', 'field-shape/properties/3/maxLength', 'field-shape/properties/3/of', 'field-shape/properties/3/options',
    'name-stem/name', 'unique-field/properties/1/name', 'unique-look-class/looks/1/class', 'unique-look/looks/1/name', 'unique-part/anatomy/1/part', 'unique-slot/slots/1/name',
    'unknown-part/properties/0/part', 'uses/related/uses/0', 'uses/related/uses/1', 'uses/slots/0/accepts/0',
  ]);
  const self = project();
  design(self, { components: { 'teaser.json': { ...TEASER, related: { uses: ['teaser'] } } }, context: { schemaVersion: 1, pageTypes: [] } });
  assert.match(run(self, '--json').json().findings[0].message, /cannot use itself/);
});
check('a contract that fails its schema stops there (no cross checks on a bad shape) and does not resolve as a use', () => {
  const root = project();
  design(root, { components: { 'cards.json': { ...CARDS, status: 'stable' }, 'teaser.json': TEASER } });
  const r = run(root, '--json');
  assert.deepEqual(rules(r).filter((x) => x.startsWith('error')), ['error:schema:components/cards.json']);
});
check('reference documents: need the contract, id = stem, front matter schema, requirement lines, related_crds warn', () => {
  const root = project();
  const md = CARDS_MD.replace('id: cards', 'id: card').replace('lifecycle: active', 'lifecycle: draft').replace('dependency: [teaser]', 'dependency: [ghost]').replace('- F2: Each', '-F2: Each');
  design(root, { components: { 'cards.json': CARDS, 'teaser.json': TEASER, 'cards.md': md, 'orphan.md': '---\nid: orphan\nversion: 0.1.0\nlifecycle: requested\n---\nNo section one.\n' } });
  const r = run(root, '--json');
  assert.equal(r.code, 1);
  assert.deepEqual(rules(r).sort(), [
    'error:name-stem:components/cards.md', 'error:reference-needs-contract:components/orphan.md', 'error:requirement-line:components/cards.md',
    'error:schema:components/cards.md', 'warning:related-crds:components/cards.md', 'warning:requirements:components/orphan.md',
  ]);
  const line = r.json().findings.find((f) => f.rule === 'requirement-line').path;
  assert.equal(line, `line ${CARDS_MD.split('\n').findIndex((l) => l.startsWith('- F2: Each')) + 1}`);
});
check('tokens: the set must generate (aliases resolve, every token typed or raw) and DESIGN.md front matter must equal what it generates', () => {
  const drift = project(); design(drift, { md: DESIGN_MD.replace('sm: 4px', 'sm: 6px') });
  const r = run(drift, '--json');
  assert.equal(r.code, 1);
  const f = r.json().findings.find((x) => x.rule === 'front-matter-generated');
  assert.equal(f.path, '/rounded'); assert.match(f.message, /run design-tokens\.mjs front-matter/);
  const cyc = project(); design(cyc, { tokens: { a: { $type: 'number', x: { $value: '{a.y}' }, y: { $value: '{a.x}' } } } });
  assert.match(run(cyc, '--json').json().findings.find((x) => x.rule === 'tokens').message, /alias cycle/);
  const untyped = project(); design(untyped, { tokens: { ...TOKENS, misc: { n: { $value: 3 } } } });
  assert.match(run(untyped, '--json').json().findings.find((x) => x.rule === 'tokens').message, /misc\.n has no \$type/);
  const viaRaw = project(); design(viaRaw, { tokens: { ...TOKENS, misc: { fluid: { $value: 'clamp(1rem, 2vw, 2rem)', $extensions: { 'com.stardust': { raw: true } } }, gap: { $value: '{misc.fluid}' } } } });
  assert.equal(run(viaRaw, '--json').json().findings.filter((x) => x.rule === 'tokens').length, 0, 'an alias of a raw token is raw too');
});
check('section style: a look class declared by 3+ contracts is a warning', () => {
  const root = project();
  const mk = (name) => ({ name, title: name, looks: [{ name: 'dark', class: 'dark' }] });
  design(root, { components: { 'a.json': mk('a'), 'b.json': mk('b'), 'c.json': mk('c') }, context: { schemaVersion: 1, pageTypes: [] } });
  const r = run(root, '--json');
  assert.equal(r.code, 0);
  assert.match(r.json().findings.find((f) => f.rule === 'section-style').message, /"dark" is declared by 3 contracts \(a, b, c\)/);
});
check('folder rules: required files, unknown files, tokens JSON, no _provenance, checks need a contract, context resolves', () => {
  const root = project();
  design(root, {
    md: null, product: false, tokens: { a: { _provenance: { writtenBy: 'x' } } },
    context: { schemaVersion: 1, pageTypes: [{ name: 'article', components: ['ghost'] }, { name: 'article' }] },
    extra: { 'DESIGN.json': {}, 'tokens/extra.json': {}, 'tokens/resolver.json': '{bad', 'checks/cards.spec.js': '', 'checks/ghost.spec.js': '', 'checks/notes.txt': '', 'components/readme.txt': '' },
  });
  const r = run(root, '--json');
  assert.equal(r.code, 1);
  assert.deepEqual(rules(r).sort(), [
    'error:check-needs-contract:checks/ghost.spec.js', 'error:json:tokens/resolver.json', 'error:missing:DESIGN.md', 'error:no-provenance:tokens/tokens.json',
    'error:unique-page-type:context.json', 'error:unknown-file:DESIGN.json', 'error:unknown-file:checks/notes.txt', 'error:unknown-file:components/readme.txt',
    'error:unknown-file:tokens/extra.json', 'error:uses:context.json', 'warning:missing:PRODUCT.md',
  ]);
  const empty = project(); mkdirSync(join(empty, 'design'));
  assert.deepEqual(rules(run(empty, '--json')).sort(), ['error:missing:DESIGN.md', 'error:missing:context.json', 'error:missing:tokens/tokens.json', 'warning:missing:PRODUCT.md']);
});
check('--legacy: a root pair is layer 1, unknown files ignored, the DESIGN.json shape printed (array breakpoints seen)', () => {
  const root = project();
  write(root, 'DESIGN.md', '---\nname: Old\ncolors:\n  primary: "#000"\nrounded:\n  pill: 50%\n---\n# Old\n');
  write(root, 'DESIGN.json', { schemaVersion: 2, extensions: { breakpoints: [{ name: 'md', value: '768px' }], modules: [{ id: 'a' }, { id: 'b' }], colorMeta: {} }, narrative: {} });
  write(root, 'stray.txt', '');
  const r = run(root, '--legacy', '--json');
  assert.equal(r.code, 1);
  const j = r.json();
  assert.equal(j.mode, 'legacy');
  assert.deepEqual(rules(r), ['error:stitch:schema:DESIGN.md']);
  assert.deepEqual(j.legacyShape, { topLevel: ['extensions', 'narrative', 'schemaVersion'], extensions: ['breakpoints', 'colorMeta', 'modules'], breakpoints: 'array', modules: 2 });
  const text = run(root, '--legacy');
  assert.match(text.out, /DESIGN\.json shape: top-level extensions, narrative, schemaVersion/);
  const cur = project();
  write(cur, 'stardust/current/DESIGN.md', '# no front matter\n');
  const c = run(cur, '--legacy', 'stardust/current', '--json');
  assert.equal(c.code, 1);
  assert.deepEqual(rules(c), ['error:front-matter:DESIGN.md', 'warning:stitch:missing-primary:DESIGN.md']);
  assert.equal(c.json().legacyShape, undefined);
});
check('without the pinned linter (absent or another version) the Stitch lint is skipped with one warning and every other check runs', () => {
  const none = project({ linter: null }); design(none);
  const a = run(none, '--json');
  assert.equal(a.code, 0, a.err);
  const skipped = a.json().findings.filter((f) => f.rule === 'stitch-lint-skipped');
  assert.equal(skipped.length, 1); assert.equal(skipped[0].severity, 'warning');
  assert.match(skipped[0].message, /@google\/design\.md 0\.4\.0 is not in the project, so the Stitch lint did not run/);
  const bad = project({ linter: null }); design(bad, { md: '---\n_provenance: x\n---\n# X\n' });
  assert.deepEqual(rules(run(bad, '--json')).filter((x) => x.startsWith('error') && !x.includes('front-matter-generated')).sort(), ['error:front-matter:DESIGN.md', 'error:stitch-keys:DESIGN.md'], 'the own front-matter checks still run');
  const other = project({ linter: '0.5.0' }); design(other);
  const b = run(other, '--json');
  assert.equal(b.code, 0);
  assert.match(b.json().findings.find((f) => f.rule === 'stitch-lint-skipped').message, /0\.5\.0 found .* runs only on the pinned 0\.4\.0/);
});
check('CLI through a symlink (a symlinked checkout, macOS /tmp): it validates, not a silent exit 0', () => {
  const root = project(); design(root);
  mkdirSync(join(root, 'bin')); symlinkSync(SCRIPT, join(root, 'bin', 'design-validate.mjs'));
  const r = spawnSync(process.execPath, [join(root, 'bin', 'design-validate.mjs'), '--json'], { cwd: root, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.equal(JSON.parse(r.stdout).ok, true);
});
check('usage errors, a missing folder and no legacy pair → exit 2', () => {
  const other = project();
  assert.equal(run(other, '--nope').code, 2);
  assert.equal(run(other, '--new-blocks').code, 2);
  assert.equal(run(other, '--legacy', '--new-blocks', 'a').code, 2);
  assert.equal(run(other, 'missing-dir').code, 2);
  assert.match(run(other, 'design').err, /is not a folder/);
  const r = run(other, '--legacy');
  assert.equal(r.code, 2); assert.match(r.err, /neither DESIGN\.md nor DESIGN\.json/);
});
check('built-in YAML reader: the front-matter subset parses like YAML (dates stay strings); block scalars and list mappings throw', () => {
  const y = 'id: divider\nname: "Divider #1"\nversion: 0.4.0\nformat: 2\nlifecycle: active   # note\nstatus:\n  requirements: complete\nfigma:\nrelated_crds:\n  dependency: [teaser, "a b"]\n  precedent: []\nlast_updated: 2026-09-22\nrelated: { dependency: [cards], precedent: [] }\nlist:\n  - one\n  - 2\ntypography:\n  h1:\n    fontSize: "56px"\n    fontWeight: 700\n    lineHeight: 1.1\nflag: true\nnone: ~';
  assert.deepEqual(parseYamlSubset(y), {
    id: 'divider', name: 'Divider #1', version: '0.4.0', format: 2, lifecycle: 'active', status: { requirements: 'complete' }, figma: null,
    related_crds: { dependency: ['teaser', 'a b'], precedent: [] }, last_updated: '2026-09-22', related: { dependency: ['cards'], precedent: [] },
    list: ['one', 2], typography: { h1: { fontSize: '56px', fontWeight: 700, lineHeight: 1.1 } }, flag: true, none: null,
  });
  assert.throws(() => parseYamlSubset('a: |\n  x'), /block scalars/);
  assert.throws(() => parseYamlSubset('a:\n  - b: 1'), /a mapping inside a list item/);
  assert.throws(() => parseYamlSubset('a: 1\n    b: 2'), /unexpected indentation/);
  assert.equal(parseYamlSubset(''), null);
});

rmSync(tmp, { recursive: true, force: true });
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
