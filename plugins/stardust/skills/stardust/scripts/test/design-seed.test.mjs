#!/usr/bin/env node
// skills/stardust/scripts/test/design-seed.test.mjs — seeding design/ from a capture: colours typed or raw with their
// role, unparseable values left out and listed, typography per level aliasing the font stacks, component styles as
// aliases of the palette and radii, contracts from the module catalog (slots → fields, no instances), page types from
// state.json, overwrite of what it generates only, the type scale / spacing / radii / roles from the census when the
// brand surface lacks them. No browser. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { colorToken, contextFromState, contractFromModule, lengthToken, tokensFromBrand } from '../design-seed.mjs';
import { flatten, frontMatterTokens, tokensCss } from '../lib/tokens.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'design-seed.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'design-seed-test-'));
let failed = 0;
const check = (name, fn) => { try { fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const BRAND = {
  site: { name: 'Example' },
  palette: [
    { role: 'background', value: '#ffffff' }, { role: 'text-primary', value: '#1f2733' }, { role: 'primary', value: '#147aff' },
    { role: 'accent', value: 'oklch(70% 0.1 200)' }, { role: 'accent', value: '#00563f' }, { role: 'weird', value: 'see notes' },
  ],
  type: {
    headingFamily: { stack: '"Söhne", system-ui, sans-serif', sizesByLevel: { h1: { fontSize: '62px', fontWeight: 700, lineHeight: '68.2px', letterSpacing: 'normal' }, h2: { fontSize: 'clamp(2rem, 5vw, 3rem)', fontWeight: 600, lineHeight: 1.1 } } },
    bodyFamily: { stack: 'Inter, sans-serif', sizes: ['1rem'], weights: [400], lineHeights: [1.5], letterSpacing: ['normal'] },
    monoFamily: null,
  },
  spacing: { scale: [4, 8, 16], sectionPadding: '96px', gridGap: '30px gutters (a framework)' },
  motifs: { borderRadius: { primary: '8px', secondary: null, pill: '50%' }, shadows: [{ value: '0 4px 16px rgba(0,0,0,.08)', uses: 'cards' }] },
  componentStyle: { buttons: { primary: { background: '#147aff', color: '#ffffff', borderRadius: '8px', padding: '12px 24px' } }, cards: { background: '#f7f8fa', borderRadius: '12px' } },
};

check('values: colours (hex and rgb() typed, other functions raw), lengths (px/rem typed, em raw), anything else null', () => {
  assert.equal(colorToken('#FFF').$type, 'color');
  assert.deepEqual(colorToken('rgb(1, 2, 3)').$value.hex, '#010203');
  assert.deepEqual(colorToken('hsl(1 2% 3%)'), { $type: 'color', $value: 'hsl(1 2% 3%)', $extensions: { 'com.stardust': { raw: true } } });
  assert.equal(colorToken('see notes'), null);
  assert.deepEqual(lengthToken('1.5rem').$value, { value: 1.5, unit: 'rem' });
  assert.equal(lengthToken('2em').$extensions['com.stardust'].raw, true);
  assert.equal(lengthToken('40px 0'), null); assert.equal(lengthToken('12px 24px'), null); assert.equal(lengthToken(null), null);
  assert.deepEqual(lengthToken('1600px / 100rem (a token)').$value, { value: 1600, unit: 'px' }); assert.deepEqual(lengthToken(25).$value, { value: 25, unit: 'px' });
  // field captures spell palette entries and type differently: { hex, roles[] }, families[], levels
  const alt = tokensFromBrand({ palette: [{ hex: '#27463a', roles: ['background'] }], type: { families: [{ family: 'Sofia', role: 'heading+body' }], levels: { h1: { size: '56px', weight: '700' } } }, motifs: { radius: { mode: '4px' } } }).tree;
  assert.equal(alt.color.background.$value.hex, '#27463a'); assert.deepEqual(alt.font.heading.$value, ['Sofia']);
  assert.deepEqual(alt.typography.display.$value, { fontFamily: '{font.heading}', fontSize: { value: 56, unit: 'px' }, fontWeight: 700 }); assert.equal(alt.radius.primary.$value.value, 4);
});
check('tokens from the brand surface: roles kept, duplicates numbered, left-out values listed, generator and front matter accept them', () => {
  const { tree, skipped } = tokensFromBrand(BRAND);
  assert.deepEqual(Object.keys(tree.color), ['background', 'text-primary', 'primary', 'accent', 'accent-2', 'text', 'on-primary', 'link']);
  assert.deepEqual(['text', 'on-primary', 'link'].map((r) => tree.color[r].$value), ['{color.text-primary}', '{color.background}', '{color.primary}'], 'the roles alias the palette');
  assert.deepEqual(tree.font.heading.$value, ['Söhne', 'system-ui', 'sans-serif'], 'a font stack is a typed fontFamily');
  assert.equal(tree.shadow.cards.$type, 'shadow'); assert.equal(tree.shadow.cards.$value.color.alpha, 0.08);
  assert.equal(tree.color.primary.$extensions['com.stardust'].role, 'primary');
  assert.deepEqual(skipped, ['color.weird: "see notes" is not a colour']);
  assert.deepEqual(tree.spacing.gap.$value, { value: 30, unit: 'px' }, 'a note after the first length is dropped');
  assert.deepEqual(Object.keys(tree.typography), ['display', 'headline', 'body'], 'levels named by role, largest first');
  assert.deepEqual(tree.typography.display.$value, { fontFamily: '{font.heading}', fontSize: { value: 62, unit: 'px' }, fontWeight: 700, lineHeight: 1.1 });
  assert.equal(tree.typography.headline.$value.fontSize, '{font-size.headline}', 'clamp() becomes its own raw token');
  assert.equal(tree['font-size'].headline.$value, 'clamp(2rem, 5vw, 3rem)');
  assert.deepEqual(Object.keys(tree.spacing), ['section', 'gap', 's', 'm', 'l']);
  assert.equal(tree.radius.pill.$extensions['com.stardust'].raw, true);
  assert.deepEqual(tree.components['button-primary'], { backgroundColor: { $value: '{color.primary}' }, textColor: { $value: '{color.background}' }, rounded: { $value: '{radius.primary}' }, padding: { $type: 'dimension', $value: '12px 24px', $extensions: { 'com.stardust': { raw: true } } } });
  assert.equal(tree.components.card.backgroundColor.$type, 'color', 'a colour not in the palette stays a value');
  const t = flatten(tree);
  assert.doesNotThrow(() => tokensCss(t, null));
  const { data, skipped: left } = frontMatterTokens(t, null);
  assert.equal(data.colors.accent, 'oklch(70% 0.1 200)');
  assert.deepEqual(data.typography.display, { fontFamily: '"Söhne", system-ui, sans-serif', fontSize: '62px', fontWeight: 700, lineHeight: 1.1 });
  assert.equal(data.typography.headline.fontSize, '3rem', 'a fluid size shows its largest bound');
  assert.deepEqual(data.components['button-primary'], { backgroundColor: '{colors.primary}', textColor: '{colors.background}', rounded: '{rounded.primary}', padding: '12px 24px' });
  assert.deepEqual(left.map((s) => s.path), ['radius.pill']);
});
check('contracts from modules: slots become fields (unknown types → text, form → richtext), duplicate names suffixed, no instances', () => {
  const c = contractFromModule({ id: 'Hero Banner', slots: [{ name: 'heading', type: 'text', required: true }, { name: 'image', type: 'image' }, { name: 'form', type: 'form' }, { name: 'heading', type: 'widget' }], instances: [{ slug: 'home' }], status: 'confirmed' });
  assert.deepEqual(c, { $schema: 'https://stardust/schema/component/1', name: 'hero-banner', title: 'Hero banner', properties: [{ name: 'heading', type: 'text', required: true }, { name: 'image', type: 'image' }, { name: 'form', type: 'richtext' }, { name: 'heading-2', type: 'text' }] });
  assert.deepEqual(contractFromModule({ id: 'x' }), { $schema: 'https://stardust/schema/component/1', name: 'x', title: 'X' });
  assert.deepEqual(contextFromState({ pages: [{ type: 'Article' }, { type: 'home' }, { type: 'article' }, {}] }).pageTypes, [{ name: 'article' }, { name: 'home' }]);
});
check('CLI: writes tokens, context and contracts; keeps DESIGN.md; replaces only its own contracts; no extraction → exit 1', () => {
  const p = join(tmp, 'p'); mkdirSync(join(p, 'stardust/current/design/components'), { recursive: true });
  writeFileSync(join(p, 'stardust/current/_brand-extraction.json'), JSON.stringify(BRAND));
  writeFileSync(join(p, 'stardust/state.json'), JSON.stringify({ pages: [{ slug: 'home', type: 'home' }] }));
  writeFileSync(join(p, 'stardust/migration.json'), JSON.stringify({ modules: [{ id: 'cta-band', slots: [{ name: 'label', type: 'text' }] }] }));
  writeFileSync(join(p, 'stardust/current/design/DESIGN.md'), '---\nname: X\n---\nProse.\n');
  writeFileSync(join(p, 'stardust/current/design/components/stale.json'), '{}');
  writeFileSync(join(p, 'stardust/current/design/components/stale.md'), '---\nid: stale\n---\n');
  const r = spawnSync(process.execPath, [SCRIPT, 'current'], { cwd: p, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /tokens color 8, font 2, spacing 5, radius 2, shadow 1, components 2, typography 3, font-size 1; 1 page type\(s\); 1 contract\(s\)/);
  assert.equal(readFileSync(join(p, 'stardust/current/design/DESIGN.md'), 'utf8'), '---\nname: X\n---\nProse.\n');
  assert.ok(existsSync(join(p, 'stardust/current/design/components/cta-band.json')));
  assert.ok(!existsSync(join(p, 'stardust/current/design/components/stale.json')));
  assert.ok(existsSync(join(p, 'stardust/current/design/components/stale.md'), 'reference documents are never touched'));
  assert.equal(JSON.parse(readFileSync(join(p, 'stardust/current/design/context.json'), 'utf8')).pageTypes[0].name, 'home');
  // a brand surface without type levels or a spacing scale: the census beside it fills them
  const c = join(tmp, 'census'); mkdirSync(join(c, 'stardust/current'), { recursive: true });
  writeFileSync(join(c, 'stardust/current/_brand-extraction.json'), JSON.stringify({ palette: BRAND.palette.slice(0, 3), type: { headingFamily: { stack: 'Georgia, serif' } } }));
  writeFileSync(join(c, 'stardust/current/_computed-styles.json'), JSON.stringify({ pages: { 'https://site.test/': { 1440: {
    headings: [{ tag: 'h1', fontFamily: 'Georgia, serif', fontSize: '48px', lineHeight: '57.6px', fontWeight: '700' }],
    text: [{ fontFamily: 'Inter, sans-serif', fontSize: '16px', lineHeight: '24px', fontWeight: '400' }],
    links: [{ color: 'rgb(20, 122, 255)', count: 4 }], radii: [{ value: '6px', count: 9 }],
    spacing: [{ value: '8px', count: 9 }, { value: '16px', count: 7 }, { value: '32px', count: 3 }],
  } } } }));
  const rc = spawnSync(process.execPath, [SCRIPT, 'current', '--json'], { cwd: c, encoding: 'utf8' });
  assert.equal(rc.status, 0, rc.stderr);
  const seeded = JSON.parse(readFileSync(join(c, 'stardust/current/design/tokens/tokens.json'), 'utf8'));
  assert.deepEqual(Object.keys(seeded.typography), ['display', 'body']);
  assert.equal(seeded.typography.display.$value.fontFamily, '{font.heading}', 'the census stack aliases the brand font');
  assert.deepEqual(Object.keys(seeded.spacing), ['s', 'm', 'l']); assert.equal(seeded.radius.m.$value.value, 6);
  assert.equal(seeded.color.link.$value, '{color.primary}', 'the link colour the census measured is the palette primary');
  const none = join(tmp, 'none'); mkdirSync(none);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'current'], { cwd: none }).status, 1);
  assert.equal(spawnSync(process.execPath, [SCRIPT, 'nope'], { cwd: none }).status, 2);
  assert.equal(spawnSync(process.execPath, [SCRIPT, '--help'], { cwd: none }).status, 0);
});

check('CLI through a symlink (a symlinked checkout, macOS /tmp): it runs, not a silent exit 0', () => {
  const p = join(tmp, 'linked'); mkdirSync(join(p, 'bin'), { recursive: true });
  symlinkSync(SCRIPT, join(p, 'bin', 'design-seed.mjs'));
  const r = spawnSync(process.execPath, [join(p, 'bin', 'design-seed.mjs'), 'current'], { cwd: p, encoding: 'utf8' });
  assert.equal(r.status, 1); assert.match(r.stderr, /no stardust\/current\/_brand-extraction\.json/);
});

rmSync(tmp, { recursive: true, force: true });
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
