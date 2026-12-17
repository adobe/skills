#!/usr/bin/env node
// skills/stardust/scripts/test/foundation.test.mjs — lib/foundation.mjs and the design/ it lets the writers produce:
// the evidence readers (plain CSS at 1440px with media and the font shorthand, the computed-style census, the brand
// surface), the writer (type scale named by role and largest first, raw sub-tokens for fluid sizes, radii with
// radius.primary, a spacing scale, shadows, the colour roles as aliases of the site's colours, the primary button,
// CSS names the site uses avoided, nothing added twice), and the proof on a fixture site whose fonts, shadows, type
// scale and radii live only in plain CSS: from-css → front-matter → design-validate exits 0 with typed tokens for all
// of them, and a broken alias (in the tokens or the DESIGN.md front matter) fails the validator with its path and
// name. The browser part (skipped where playwright does not resolve) proves the generated tokens.css leaves every
// computed style of the site unchanged. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  COLOR_ROLES, completeFoundation, conditionHolds, cssNamesIn, evidenceFromBrand, evidenceFromCensus, evidenceFromCss, fontShorthand, mergeEvidence, pxOf, stepNames,
} from '../lib/foundation.mjs';
import { EXT, cssNameOf, flatten, frontMatterTokens, tokensCss, tokensFromCss, typeOf, unresolvedAliases } from '../lib/tokens.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const TOKENS_CLI = join(HERE, '..', 'design-tokens.mjs');
const VALIDATE_CLI = join(HERE, '..', 'design-validate.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'foundation-test-'));
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const run = (cli, cwd, ...args) => { const r = spawnSync(process.execPath, [cli, ...args], { cwd, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };

// A site whose custom properties are only colours and layout sizes: its fonts, shadows, type scale and radii live in
// plain rules (mobile-first, a fluid display size at desktop), as a lifted replica stylesheet often does.
const SITE_CSS = `:root {
  --brand: #0a5cff;
  --ink: #1d1d1f;
  --paper: #ffffff;
  --line: #d2d2d7;
  --container: 1200px;
  --nav-height: 64px;
}
body { margin: 0; font-family: "Source Sans", helvetica, arial, sans-serif; font-size: 17px; line-height: 1.5; color: var(--ink); background-color: var(--paper); }
h1, h2, h3 { font-family: "Display Serif", georgia, serif; margin: 0 0 16px; }
h1 { font-size: 36px; line-height: 1.1; font-weight: 700; letter-spacing: -0.02em; }
h2 { font-size: 28px; line-height: 1.2; font-weight: 700; }
h3 { font-size: 22px; line-height: 1.3; font-weight: 600; }
@media (min-width: 900px) { h1 { font-size: clamp(48px, 5vw, 64px); } h2 { font-size: 40px; } }
@media (prefers-color-scheme: dark) { body { color: #eeeeee; } }
small { font-size: 13px; line-height: 1.4; }
a { color: var(--brand); }
.button { background-color: var(--brand); color: #fff; border-radius: 8px; padding: 12px 24px; font: 600 16px/1 "Source Sans", helvetica, arial, sans-serif; }
.button:hover { background-color: #0040b8; }
.card { border-radius: 12px; box-shadow: 0 2px 8px rgba(0, 0, 0, 0.12); padding: 24px; border: 1px solid var(--line); }
.tile { border-radius: 8px; padding: 16px; gap: 16px; }
.pill { border-radius: 999px; padding: 4px 12px; }
.section { padding: 64px 0; }
.grid { display: grid; gap: 24px; margin-bottom: 32px; }
.modal { box-shadow: 0 24px 48px rgba(0, 0, 0, 0.25); border-radius: 12px; padding: 32px; }
.uses-a-name { width: var(--spacing-m, 10px); }
`;

await check('helpers: step names centred on m, px of a length or a fluid bound, media at 1440 light, the font shorthand', () => {
  assert.deepEqual(stepNames(1), ['m']); assert.deepEqual(stepNames(3), ['s', 'm', 'l']); assert.deepEqual(stepNames(4), ['s', 'm', 'l', 'xl']);
  assert.deepEqual(stepNames(10), ['3xs', '2xs', 'xs', 's', 'm', 'l', 'xl', '2xl', '3xl', '4xl']);
  assert.equal(pxOf('1.5rem'), 24); assert.equal(pxOf('clamp(2rem, 5vw, 64px)'), 64); assert.ok(Number.isNaN(pxOf('5vw')));
  assert.equal(conditionHolds('@media (min-width: 900px)'), true); assert.equal(conditionHolds('@media (max-width: 899px)'), false);
  assert.equal(conditionHolds('@media screen and (width >= 62rem)'), true); assert.equal(conditionHolds('@media (1600px <= width)'), false);
  assert.equal(conditionHolds('@media (prefers-color-scheme: dark)'), false); assert.equal(conditionHolds('@media print'), false); assert.equal(conditionHolds('@supports (display: grid)'), true);
  assert.deepEqual(fontShorthand('italic 600 16px/1 "Source Sans", sans-serif'), { 'font-size': '16px', 'line-height': '1', 'font-weight': '600', 'font-family': '"Source Sans", sans-serif' });
  assert.equal(fontShorthand('inherit'), null);
});

await check('CSS evidence: the levels in force at 1440 (desktop media wins, dark mode does not), the button rule, colours by use, every radius / shadow / spacing value counted', () => {
  const ev = evidenceFromCss([SITE_CSS]);
  assert.deepEqual(Object.keys(ev.type), ['body', 'h1', 'h2', 'h3', 'small', 'button']);
  assert.equal(ev.type.h1.fontSize, 'clamp(48px, 5vw, 64px)'); assert.equal(ev.type.h2.fontSize, '40px'); assert.equal(ev.type.h3.fontWeight, '600');
  assert.equal(ev.type.h1.fontFamily, '"Display Serif", georgia, serif', 'h1 takes the h1, h2, h3 rule');
  assert.equal(ev.type.body.fontFamily, '"Source Sans", helvetica, arial, sans-serif');
  assert.deepEqual(ev.type.button, { fontFamily: '"Source Sans", helvetica, arial, sans-serif', fontSize: '16px', lineHeight: '1', fontWeight: '600', tags: ['button'] });
  assert.deepEqual(ev.colors, { text: 'var(--ink)', background: 'var(--paper)', link: 'var(--brand)', primary: 'var(--brand)', 'on-primary': '#fff' });
  assert.deepEqual(ev.button, { background: 'var(--brand)', color: '#fff', radius: '8px', padding: '12px 24px' });
  assert.deepEqual(ev.radii, [{ value: '8px', count: 2 }, { value: '12px', count: 2 }, { value: '999px', count: 1 }]);
  assert.deepEqual(ev.shadows.map((s) => s.value), ['0 2px 8px rgba(0, 0, 0, 0.12)', '0 24px 48px rgba(0, 0, 0, 0.25)']);
  assert.equal(ev.spacing.find((s) => s.value === '16px').count, 3); assert.equal(ev.vars.get('--brand'), '#0a5cff');
});

let derived;
await check('writer on CSS evidence: typed fonts, a type scale by role (largest first), raw sub-tokens for a fluid size and an em spacing, radii with primary, spacing, shadows, roles as aliases, the button', () => {
  const { tree } = tokensFromCss([SITE_CSS]);
  derived = completeFoundation(tree, evidenceFromCss([SITE_CSS]), { reserved: cssNamesIn([SITE_CSS]) });
  const t = flatten(derived.tree);
  const type = (p) => typeOf(t, t.get(p));
  assert.deepEqual(Object.keys(derived.tree.typography), ['display', 'headline', 'title', 'body', 'caption', 'label']);
  assert.deepEqual(derived.tree.typography.display.$value, { fontFamily: '{font.heading}', fontSize: '{font-size.display}', fontWeight: 700, lineHeight: 1.1, letterSpacing: '{letter-spacing.display}' });
  assert.equal(derived.tree.typography.display.$description, 'h1');
  assert.deepEqual(derived.tree.font, { body: { $type: 'fontFamily', $value: ['Source Sans', 'helvetica', 'arial', 'sans-serif'] }, heading: { $type: 'fontFamily', $value: ['Display Serif', 'georgia', 'serif'] } });
  assert.equal(derived.tree.typography.label.$value.fontFamily, '{font.body}', 'the button shares the body stack');
  assert.equal(t.get('font-size.display').raw, true); assert.equal(type('font-size.display'), 'dimension');
  assert.deepEqual(['radius.m', 'radius.l', 'radius.full'].map((p) => t.get(p).value), [{ value: 8, unit: 'px' }, { value: 12, unit: 'px' }, { value: 999, unit: 'px' }]);
  assert.equal(t.get('radius.primary').value, '{radius.m}', 'radius.primary aliases the most used radius');
  assert.deepEqual(['s', 'm', 'l', 'xl'].map((k) => t.get(`spacing.${k}`).value.value), [12, 16, 24, 32]);
  assert.deepEqual(['shadow.m', 'shadow.l'].map(type), ['shadow', 'shadow']);
  assert.deepEqual(COLOR_ROLES.map((r) => t.get(`color.${r}`).value), ['{brand}', '{paper}', '{ink}', '{paper}', '{brand}'], 'primary, on-primary, text, background, link alias the site colours');
  assert.deepEqual(derived.tree.components['button-primary'], { backgroundColor: { $value: '{color.primary}' }, textColor: { $value: '{color.on-primary}' }, rounded: { $value: '{radius.m}' }, padding: { $type: 'dimension', $value: '12px 24px', $extensions: { [EXT]: { raw: true } } } });
  assert.equal(cssNameOf(t.get('spacing.m')), '--spacing-m-2', 'a name the site already references is never declared');
  assert.deepEqual(unresolvedAliases(t, null), []);
  assert.equal(completeFoundation(derived.tree, evidenceFromCss([SITE_CSS]), { reserved: cssNamesIn([SITE_CSS]) }).added.length, 0, 'nothing is added twice');
});
await check('writer keeps every source custom property exactly; front matter carries the type scale, radii and spacing', () => {
  const before = tokensCss(flatten(tokensFromCss([SITE_CSS]).tree), null).split('\n').filter((l) => /^ {2}--/.test(l));
  const after = tokensCss(flatten(derived.tree), null);
  for (const l of before) assert.ok(after.includes(`${l}\n`), l);
  const { data } = frontMatterTokens(flatten(derived.tree), null);
  assert.deepEqual(Object.keys(data.typography), ['display', 'headline', 'title', 'body', 'caption', 'label']);
  assert.equal(data.typography.display.fontSize, '64px'); assert.equal(data.typography.display.letterSpacing, '-0.02em');
  assert.deepEqual(data.rounded, { m: '8px', l: '12px', full: '999px', primary: '8px' });
  assert.deepEqual(data.spacing, { s: '12px', m: '16px', l: '24px', xl: '32px' });
  assert.deepEqual(data.components['button-primary'], { backgroundColor: '{colors.primary}', textColor: '{colors.on-primary}', rounded: '{rounded.m}', padding: '12px 24px' });
  assert.equal(data.colors.primary, '#0a5cff'); assert.equal(data.colors.link, '#0a5cff');
});

const CENSUS = {
  pages: {
    'https://site.test/': {
      360: { headings: [{ tag: 'h1', fontFamily: 'Georgia, serif', fontSize: '32px', lineHeight: '38.4px', fontWeight: '700', letterSpacing: 'normal' }] },
      1440: {
        headings: [
          { tag: 'h1', fontFamily: 'Georgia, serif', fontSize: '48px', lineHeight: '57.6px', fontWeight: '700', letterSpacing: '-0.96px' },
          { tag: 'h2', fontFamily: 'Georgia, serif', fontSize: '32px', lineHeight: '40px', fontWeight: '700', letterSpacing: 'normal' },
          { tag: 'h3', fontFamily: 'Georgia, serif', fontSize: '32px', lineHeight: '40px', fontWeight: '700', letterSpacing: 'normal' },
        ],
        text: [{ fontFamily: 'Inter, sans-serif', fontSize: '16px', lineHeight: '24px', fontWeight: '400', letterSpacing: 'normal' }],
        buttons: [{ backgroundColor: 'rgb(20, 122, 255)', color: 'rgb(255, 255, 255)', borderRadius: '4px', padding: '8px 16px', fontFamily: 'Inter, sans-serif', fontSize: '14px', fontWeight: '600', letterSpacing: '0.5px', count: 6 }],
        links: [{ color: 'rgb(0, 100, 200)', count: 9 }],
        radii: [{ value: '4px', count: 12 }, { value: '16px', count: 3 }, { value: '9999px', count: 2 }, { value: '8px 8px 0px 0px', count: 5 }],
        shadows: [{ value: 'rgba(0, 0, 0, 0.06) 0px 1px 2px 0px', count: 27 }, { value: 'rgba(0, 0, 0, 0.2) 0px 12px 32px 0px', count: 2 }],
        spacing: [{ value: '16px', count: 40 }, { value: '24px', count: 22 }, { value: '8px', count: 18 }, { value: '48px', count: 6 }, { value: '3px', count: 1 }],
      },
    },
  },
  aggregate: { colors: [{ hex: '#ffffff', roles: ['background'] }, { hex: '#111111', roles: ['text'] }, { hex: '#147aff', roles: ['primary'] }] },
};
await check('census evidence: the widest width per page; h2 and h3 sharing a style are one level; px line heights become ratios; multi-value radii ignored', () => {
  const ev = evidenceFromCensus(CENSUS);
  assert.equal(ev.type.h1.fontSize, '48px');
  assert.deepEqual(ev.colors, { text: '#111111', background: '#ffffff', link: 'rgb(0, 100, 200)', primary: 'rgb(20, 122, 255)', 'on-primary': 'rgb(255, 255, 255)' });
  const { tree, added } = completeFoundation({}, ev);
  assert.deepEqual(Object.keys(tree.typography), ['display', 'headline', 'body', 'label']);
  assert.equal(tree.typography.headline.$description, 'h2, h3 (2 seen)');
  assert.deepEqual(tree.typography.display.$value, { fontFamily: '{font.heading}', fontSize: { value: 48, unit: 'px' }, fontWeight: 700, lineHeight: 1.2, letterSpacing: { value: -0.96, unit: 'px' } });
  assert.equal(tree.typography.headline.$value.lineHeight, 1.25); assert.equal(tree.typography.body.$value.lineHeight, 1.5);
  assert.deepEqual(Object.keys(tree.radius), ['m', 'l', 'full', 'primary']); assert.equal(tree.radius.primary.$value, '{radius.m}');
  assert.deepEqual(Object.entries(tree.spacing).map(([k, v]) => `${k}:${v.$value.value}`), ['s:8', 'm:16', 'l:24', 'xl:48']);
  assert.deepEqual(Object.keys(tree.shadow), ['m', 'l']); assert.equal(tree.shadow.m.$value.color.alpha, 0.06);
  assert.equal(tree.color.primary.$value.hex, '#147aff'); assert.equal(tree.color['on-primary'].$value, '{color.background}', 'an equal colour is aliased, not repeated');
  assert.equal(tree.components['button-primary'].backgroundColor.$value, '{color.primary}');
  assert.ok(added.includes('components.button-primary'));
  assert.deepEqual(unresolvedAliases(flatten(tree), null), []);
});
await check('evidence precedence: per category the first source with any; brand palette roles (text-primary is text) and type levels', () => {
  const brand = evidenceFromBrand({ palette: [{ role: 'text-primary', value: '#222222' }, { hex: '#fafafa', roles: ['background'] }], type: { headingFamily: { sizesByLevel: { h1: { fontSize: 40, fontWeight: 700 } } } }, spacing: { scale: [8, 16] } }, (r) => (r === 'heading' ? 'Georgia, serif' : null));
  assert.deepEqual(brand.colors, { text: '#222222', background: '#fafafa', primary: null, link: null, 'on-primary': null });
  assert.equal(brand.type.h1.fontSize, '40px');
  const m = mergeEvidence(brand, evidenceFromCensus(CENSUS));
  assert.equal(m.type.h1.fontSize, '40px', 'the brand levels win'); assert.equal(m.type.body, undefined);
  assert.deepEqual(m.spacing.map((s) => s.value), ['8px', '16px']); assert.equal(m.radii[0].value, '4px', 'radii from the census, which the brand lacks');
  assert.equal(m.colors.text, '#222222'); assert.equal(m.colors.link, 'rgb(0, 100, 200)');
});
await check('census button: the most used one filled with something other than the page background; a font stack aliases the token with the same first face', () => {
  const c = structuredClone(CENSUS);
  c.pages['https://site.test/'][1440].buttons.push({ backgroundColor: 'rgb(255, 255, 255)', color: 'rgb(17, 17, 17)', count: 40 });
  assert.equal(evidenceFromCensus(c).button.background, 'rgb(20, 122, 255)', 'a white button on a white page is not the primary');
  const tree = { font: { display: { $type: 'fontFamily', $value: ['Georgia', 'georgia-fallback', 'serif'] } } };
  assert.equal(completeFoundation(tree, evidenceFromCensus(CENSUS)).tree.typography.display.$value.fontFamily, '{font.display}', 'Georgia, serif matches Georgia, georgia-fallback, serif');
});
await check('existing tokens win: a site typography, radius or spacing set is never replaced; roles alias existing tokens by value; a role already defined is kept', () => {
  const tree = {
    color: { $type: 'color', primary: { $value: { colorSpace: 'srgb', components: [1, 0, 0], hex: '#ff0000' } }, ink: { $value: { colorSpace: 'srgb', components: [0.0667, 0.0667, 0.0667], hex: '#111111' } } },
    typography: { body: { $type: 'typography', $value: { fontFamily: ['Inter'], fontSize: { value: 16, unit: 'px' } } } },
    radius: { $type: 'dimension', card: { $value: { value: 4, unit: 'px' } } },
    spacing: { $type: 'dimension', a: { $value: { value: 1, unit: 'px' } }, b: { $value: { value: 2, unit: 'px' } }, c: { $value: { value: 3, unit: 'px' } } },
  };
  const { tree: out, added } = completeFoundation(tree, evidenceFromCensus(CENSUS));
  assert.deepEqual(out.typography, tree.typography); assert.deepEqual(out.spacing, tree.spacing);
  assert.equal(out.color.primary.$value.hex, '#ff0000'); assert.equal(out.color.text.$value, '{color.ink}');
  assert.equal(out.radius.primary.$value, '{radius.card}', 'radius.primary aliases the site radius that matches the most used one');
  assert.ok(!added.some((p) => p.startsWith('typography.') || p.startsWith('spacing.')));
});

await check('a colour a mode overrides is not aliased by equal value (dark mode would change the role); a var() reference still is', () => {
  const css = ':root { --color-bg: #fff; --color-ink: #111; } @media (prefers-color-scheme: dark) { :root { --color-bg: #111; } } body { color: var(--color-ink); } .button { background: #06c; color: #fff; }';
  const { tree, resolver } = tokensFromCss([css]);
  const out = completeFoundation(tree, evidenceFromCss([css]), { resolver }).tree;
  assert.equal(out.color.background.$value.hex, '#ffffff', 'the literal, not {color.bg} (#111 in dark mode)');
  assert.equal(out.color['on-primary'].$value, '{color.background}', 'an equal colour no mode overrides is still aliased');
  assert.equal(out.color.text.$value, '{color.ink}');
  assert.equal(out.components['button-primary'].textColor.$value, '{color.on-primary}');
});
await check('a lone % radius token is no radius scale: the px radii of the rules are derived with a primary (and never loop on a taken group name)', () => {
  const css = ':root { --radius: 50%; } .button { border-radius: 4px; background: #06c; } .card { border-radius: 8px; } .tag { border-radius: 4px; }';
  const out = completeFoundation(tokensFromCss([css]).tree, evidenceFromCss([css])).tree;
  assert.equal(out.radius.$value, '50%', 'the site token stays');
  assert.deepEqual(Object.keys(out.rounded), ['m', 'l', 'primary'], 'the scale goes under rounded, beside the radius token');
  assert.equal(out.rounded.primary.$value, '{rounded.m}'); assert.deepEqual(out.rounded.m.$value, { value: 4, unit: 'px' });
});

// ---- the proof: CLI chain on the fixture site ---------------------------------------------------------------------
await check('fixture site: from-css → front-matter → design-validate exits 0, every font, shadow, type level and radius typed', () => {
  const p = join(tmp, 'site'); mkdirSync(join(p, 'design'), { recursive: true });
  writeFileSync(join(p, 'site.css'), SITE_CSS);
  writeFileSync(join(p, 'design/context.json'), JSON.stringify({ schemaVersion: 1, pageTypes: [] }));
  writeFileSync(join(p, 'design/PRODUCT.md'), '# Product\n');
  const f = run(TOKENS_CLI, p, 'from-css', 'site.css', '--out', 'design/tokens');
  assert.equal(f.code, 0, f.err); assert.match(f.out, /6 tokens \+ \d+ derived/); assert.match(f.out, /typography\.display/);
  assert.equal(run(TOKENS_CLI, p, 'front-matter', '--name', 'Site').code, 0);
  const v = run(VALIDATE_CLI, p, 'design', '--json');
  assert.equal(v.code, 0, v.out + v.err);
  // stardust's own findings only: with the Stitch linter installed its advisory warnings (orphaned colours) also show
  const findings = JSON.parse(v.out).findings.filter((x) => !x.rule.startsWith('stitch'));
  assert.deepEqual(findings, [], 'no foundation gap, no dangling reference');
  const t = flatten(JSON.parse(readFileSync(join(p, 'design/tokens/tokens.json'), 'utf8')));
  const byType = (type) => [...t.values()].filter((x) => typeOf(t, x) === type).map((x) => x.path);
  assert.deepEqual(byType('fontFamily'), ['font.heading', 'font.body']);
  assert.deepEqual(byType('shadow'), ['shadow.m', 'shadow.l']);
  assert.deepEqual(byType('typography'), ['typography.display', 'typography.headline', 'typography.title', 'typography.body', 'typography.caption', 'typography.label']);
  assert.deepEqual(byType('dimension').filter((x) => x.startsWith('radius.')), ['radius.m', 'radius.l', 'radius.full', 'radius.primary']);
  assert.deepEqual([...t.values()].filter((x) => x.raw).map((x) => `${x.path}=${x.value}`), ['font-size.display=clamp(48px, 5vw, 64px)', 'letter-spacing.display=-0.02em', 'components.button-primary.padding=12px 24px'], 'raw only where DTCG has no type');
  const md = readFileSync(join(p, 'design/DESIGN.md'), 'utf8');
  assert.match(md, /typography:\n {2}display:/); assert.match(md, /rounded:\n {2}m: "8px"/); assert.match(md, /spacing:\n {2}s: "12px"/);

  // a broken alias in the tokens fails with its path and the missing name
  const tokens = JSON.parse(readFileSync(join(p, 'design/tokens/tokens.json'), 'utf8'));
  tokens.typography.display.$value.fontFamily = '{font.display}';
  tokens.color.link.$value = '{color.accent}';
  writeFileSync(join(p, 'design/tokens/tokens.json'), JSON.stringify(tokens));
  const bad = run(VALIDATE_CLI, p, 'design', '--json');
  assert.equal(bad.code, 1);
  const alias = JSON.parse(bad.out).findings.filter((x) => x.rule === 'alias').map((x) => `${x.file} ${x.path} ${x.message}`);
  assert.deepEqual(alias, [
    'tokens/tokens.json /color/link/$value color.link: {color.accent} names no token',
    'tokens/tokens.json /typography/display/$value/fontFamily typography.display.fontFamily: {font.display} names no token',
  ]);

  // and a DESIGN.md front matter reference to nothing fails too
  writeFileSync(join(p, 'design/DESIGN.md'), md.replace('rounded: "{rounded.m}"', 'rounded: "{rounded.primary-2}"'));
  const fm = JSON.parse(run(VALIDATE_CLI, p, 'design', '--json').out).findings.find((x) => x.rule === 'front-matter-ref');
  assert.equal(fm.path, '/components/button-primary/rounded'); assert.match(fm.message, /\{rounded\.primary-2\} names nothing in the front matter/);
});

// ---- browser: the generated tokens.css changes no computed style of the site --------------------------------------
const pw = spawnSync(process.execPath, ['--input-type=module', '-e', "import('playwright').then(() => process.exit(0), () => process.exit(1))"], { cwd: HERE });
if (pw.status !== 0) console.log('- browser: playwright not importable from the scripts dir — skipped (run the copy inside a project with playwright installed)');
else {
  await check('browser: the site with its :root moved into the generated tokens.css computes the same on every probe (360, 1440, dark)', async () => {
    const { chromium } = await import('playwright');
    const generated = tokensCss(flatten(derived.tree), null);
    const withoutRoot = SITE_CSS.replace(/:root \{[\s\S]*?\n\}\n/, '');
    const body = '<h1>Display</h1><h2>Headline</h2><h3>Title</h3><p>Body <a href="#">link</a> <small>small</small></p><a class="button">Go</a><div class="card grid">c</div><div class="tile">t</div><div class="pill">p</div><div class="modal">m</div><div class="uses-a-name">u</div>';
    const props = ['font-family', 'font-size', 'line-height', 'font-weight', 'letter-spacing', 'color', 'background-color', 'border-radius', 'box-shadow', 'padding', 'gap', 'width', 'margin-bottom'];
    const browser = await chromium.launch();
    try {
      const read = async (css, opts) => {
        const ctx = await browser.newContext(opts); const pg = await ctx.newPage();
        await pg.setContent(`<!doctype html><style>${css}</style>${body}`);
        const out = await pg.evaluate((ps) => [...document.body.querySelectorAll('*')].map((el) => ps.map((p) => getComputedStyle(el).getPropertyValue(p))), props);
        await ctx.close(); return out;
      };
      for (const opts of [{ viewport: { width: 360, height: 800 } }, { viewport: { width: 1440, height: 900 } }, { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }]) {
        assert.deepEqual(await read(`${generated}\n${withoutRoot}`, opts), await read(SITE_CSS, opts), JSON.stringify(opts));
      }
    } finally { await browser.close(); }
  });
}

rmSync(tmp, { recursive: true, force: true });
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
