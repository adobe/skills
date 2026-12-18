#!/usr/bin/env node
// skills/stardust/scripts/test/design-tokens.test.mjs — the tokens library and CLI: flattening (group types, aliases,
// cycles), CSS names and values per type, the reverse reader (typed values, raw values, name overrides, collisions,
// modes from prefers-color-scheme / width media / class rules), the generated stylesheet and its --check, the Stitch
// front matter (aliases resolved, % radii left out, components refs, name and prose kept), the impeccable sidecar,
// and the round trip CSS → tokens → CSS. The browser part (skipped where playwright does not resolve) proves the round
// trip on computed values at three widths and in dark mode. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  EXT, cssNameOf, cssValue, flatten, frontMatterTokens, impeccableSidecar, modesOf, pathOfName, resolveAlias, styleRules, syncRoot, tokenOf, tokensCss, tokensFromCss, unresolvedAliases,
} from '../lib/tokens.mjs';
import { regenerateFrontMatter } from '../design-tokens.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'design-tokens.mjs');
const tmp = mkdtempSync(join(tmpdir(), 'design-tokens-test-'));
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };
const run = (cwd, ...args) => { const r = spawnSync(process.execPath, [SCRIPT, ...args], { cwd, encoding: 'utf8' }); return { code: r.status, out: r.stdout, err: r.stderr }; };

const FIXTURE_CSS = `/* a site's tokens */
:root {
  --color-bg: #FFF;
  --color-fg: #1f2733;
  --color-accent: var(--color-fg);
  --heading-font-family: "Open Sans", arial, sans-serif;
  --spacing-l: 32px;
  --radius: 4px;
  --radius-pill: 50%;
  --section-padding: clamp(2rem, 4vw, 4rem);
  --enter-duration: 700ms;
  --ease-out: cubic-bezier(0.25, 0.46, 0.45, 0.94);
  --line-height-body: 1.5;
  --max-width: 1200px;
  --max-width-wide: 1600px;
}
@media (prefers-color-scheme: dark) { :root { --color-bg: #111111; --color-fg: #eeeeee; } }
@media (width >= 900px) { :root { --spacing-l: 48px; } }
.section.dark-band { --color-bg: #002e29; }
main .card { --not-a-token: 1px; }
`;

await check('flatten: group $type inherited, aliases typed by their target, cycles and missing targets refused', () => {
  const t = flatten({ color: { $type: 'color', bg: { $value: { colorSpace: 'srgb', components: [1, 1, 1], hex: '#ffffff' } }, fg: { $value: '{color.bg}' } }, size: { m: { $type: 'dimension', $value: { value: 16, unit: 'px' } } } });
  assert.deepEqual([...t.keys()], ['color.bg', 'color.fg', 'size.m']);
  assert.equal(t.get('color.bg').type, 'color'); assert.equal(resolveAlias(t, 'color.fg').path, 'color.bg');
  const cyc = flatten({ a: { $type: 'number', x: { $value: '{a.y}' }, y: { $value: '{a.x}' } } });
  assert.throws(() => resolveAlias(cyc, 'a.x'), /alias cycle/);
  assert.throws(() => resolveAlias(t, 'nope'), /does not exist/);
  assert.throws(() => flatten({ a: { $value: 1, b: { $value: 2 } } }), /both \$value and children/);
  assert.throws(() => flatten({ 'a.b': { $value: 1 } }), /may not contain/);
});
await check('css names and values: derived name or override; colour, dimension, duration, number, cubicBezier, fontFamily, shadow, alias', () => {
  assert.equal(cssNameOf({ path: 'spacing.l', cssName: null }), '--spacing-l');
  assert.equal(cssNameOf({ path: 'radius.default', cssName: '--radius' }), '--radius');
  const ref = (p) => `var(--${p.replace('.', '-')})`;
  assert.equal(cssValue({ colorSpace: 'srgb', components: [1, 0, 0], hex: '#ff0000' }, 'color', ref), '#ff0000');
  assert.equal(cssValue({ colorSpace: 'srgb', components: [1, 0, 0], alpha: 0.5 }, 'color', ref), 'rgb(255 0 0 / 0.5)', 'an alpha that is no whole byte is kept exactly');
  assert.equal(cssValue({ colorSpace: 'srgb', components: [1, 0, 0], alpha: 0.502 }, 'color', ref), '#ff000080', 'a byte alpha (from #rrggbbaa) stays hex');
  assert.equal(cssValue({ value: 1.5, unit: 'rem' }, 'dimension', ref), '1.5rem');
  assert.equal(cssValue({ value: 200, unit: 'ms' }, 'duration', ref), '200ms');
  assert.equal(cssValue(1.25, 'number', ref), '1.25');
  assert.equal(cssValue([0.4, 0, 0.2, 1], 'cubicBezier', ref), 'cubic-bezier(0.4, 0, 0.2, 1)');
  assert.equal(cssValue(['Open Sans', 'sans-serif'], 'fontFamily', ref), '"Open Sans", sans-serif');
  assert.equal(cssValue({ color: '{color.fg}', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 4, unit: 'px' }, blur: { value: 24, unit: 'px' }, spread: { value: 0, unit: 'px' } }, 'shadow', ref), '0px 4px 24px var(--color-fg)', 'a zero spread is left out (valid as a text-shadow too)');
  assert.equal(cssValue([{ color: '{color.fg}', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 1, unit: 'px' }, blur: { value: 2, unit: 'px' }, spread: { value: 1, unit: 'px' }, inset: true }, '{shadow.m}'], 'shadow', ref), 'inset 0px 1px 2px 1px var(--color-fg), var(--shadow-m)');
  assert.equal(cssValue(['Open Sans', 'Arial', 'sans-serif', 'inherit', 'Font 2'], 'fontFamily', ref), '"Open Sans", Arial, sans-serif, "inherit", "Font 2"');
  assert.equal(cssValue('{color.fg}', 'color', ref), 'var(--color-fg)');
  assert.throws(() => cssValue({ value: 1 }, 'gradient', ref), /no CSS form/);
});
await check('reverse reader: typed values, raw values kept verbatim, var() → alias, names at the first dash, collisions under .default', () => {
  assert.deepEqual(tokenOf('#FFF', () => null), { $type: 'color', $value: { colorSpace: 'srgb', components: [1, 1, 1], hex: '#ffffff' } });
  assert.deepEqual(tokenOf('2rem', () => null), { $type: 'dimension', $value: { value: 2, unit: 'rem' } });
  assert.deepEqual(tokenOf('var(--a-b)', () => 'a.b'), { $value: '{a.b}' });
  assert.deepEqual(tokenOf('var(--a-b, 1px)', () => 'a.b'), { $value: 'var(--a-b, 1px)', $extensions: { [EXT]: { raw: true } } });
  assert.deepEqual(tokenOf('50%', () => null).$extensions, { [EXT]: { raw: true } });
  assert.deepEqual(pathOfName('--color-bg-alt'), { path: 'color.bg-alt', override: false });
  assert.equal(pathOfName('--radius').override, true); assert.equal(pathOfName('--a--b').override, true);
  const { tree, resolver, skipped } = tokensFromCss([FIXTURE_CSS]);
  const t = flatten(tree);
  assert.equal(t.get('max.width').cssName, null);
  assert.ok(t.has('max.width-wide'));
  assert.equal(t.get('radius.default').cssName, '--radius');
  assert.equal(t.get('section.padding').raw, true);
  assert.equal(t.get('color.accent').value, '{color.fg}');
  assert.deepEqual(Object.keys(resolver.modifiers), ['theme', 'media', 'scope']);
  assert.deepEqual(skipped, ['main .card (1 custom properties)']);
  const modes = modesOf(resolver).filter((m) => !m.isDefault).map((m) => `${m.modifier}.${m.context}`);
  assert.deepEqual(modes, ['theme.dark', 'media.width-900px', 'scope.section-dark-band']);
});
await check('generated stylesheet: default mode on :root, each mode under its condition, round trip keeps every declaration', () => {
  const { tree, resolver } = tokensFromCss([FIXTURE_CSS]);
  const css = tokensCss(flatten(tree), resolver);
  assert.match(css, /^\/\* Generated from design\/tokens/);
  assert.match(css, /:root \{\n {2}--color-bg: #ffffff;\n/);
  assert.match(css, /--color-accent: var\(--color-fg\);/);
  assert.match(css, /--section-padding: clamp\(2rem, 4vw, 4rem\);/);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{\n {2}:root \{\n {4}--color-bg: #111111;/);
  assert.match(css, /@media \(width >= 900px\) \{\n {2}:root \{\n {4}--spacing-l: 48px;/);
  assert.match(css, /\.section\.dark-band \{\n {2}--color-bg: #002e29;/);
  // round trip: reading the generated CSS back gives the same tokens and the same CSS again
  const again = tokensFromCss([css]);
  assert.deepEqual(again.tree, tree);
  assert.equal(tokensCss(flatten(again.tree), again.resolver), css);
});
await check('reverse reader: a statement at-rule before :root, repeated media conditions keep the source order, a late :root override is named', () => {
  const css = `@import url("fonts.css"); @charset "utf-8"; :root { --space-md: 8px; }
@media (min-width: 600px) { :root { --space-md: 16px; } }
@media (min-width: 900px) { :root { --space-md: 24px; } }
@media (min-width: 600px) { :root { --space-md: 32px; } }
:root { --space-md: 4px; }`;
  const r = tokensFromCss([css]);
  assert.deepEqual(Object.keys(r.resolver.modifiers.media.contexts), ['base', 'min-width-600px', 'min-width-900px', 'min-width-600px-2']);
  const out = tokensCss(flatten(r.tree), r.resolver);
  assert.ok(out.indexOf('24px') < out.indexOf('32px'), 'the second 600px block stays after the 900px one');
  assert.deepEqual(r.skipped, ['order: --space-md is set on :root after a mode block that set it; the generated CSS lets the mode win']);
});
await check('colour spaces: oklch / oklab / lab / lch and hsl / hwb as their CSS functions, others through color()', () => {
  const ref = () => '';
  assert.equal(cssValue({ colorSpace: 'oklch', components: [0.6, 0.1, 250] }, 'color', ref), 'oklch(0.6 0.1 250)');
  assert.equal(cssValue({ colorSpace: 'lab', components: [50, 20, -10], alpha: 0.5 }, 'color', ref), 'lab(50 20 -10 / 0.5)');
  assert.equal(cssValue({ colorSpace: 'hsl', components: [210, 50, 40] }, 'color', ref), 'hsl(210 50% 40%)');
  assert.equal(cssValue({ colorSpace: 'display-p3', components: [1, 0, 0] }, 'color', ref), 'color(display-p3 1 0 0)');
  assert.equal(cssValue({ colorSpace: 'oklch', components: [0.6, 0.1, 250], hex: '#5a7bb0' }, 'color', ref), '#5a7bb0', 'hex wins when present');
});
await check('front matter: colours resolved, % radius left out and listed, typography composite, components refs; name and prose kept', () => {
  const tree = {
    color: { $type: 'color', primary: { $value: { colorSpace: 'srgb', components: [0, 0, 0], hex: '#000000' } }, link: { $value: '{color.primary}' } },
    radius: { $type: 'dimension', sm: { $value: { value: 4, unit: 'px' } }, pill: { $value: '50%', $extensions: { [EXT]: { raw: true } } } },
    spacing: { $type: 'dimension', l: { $value: { value: 32, unit: 'px' } } },
    typography: { display: { $type: 'typography', $value: { fontFamily: ['Open Sans', 'sans-serif'], fontSize: { value: 56, unit: 'px' }, fontWeight: 700, lineHeight: 1.1 } } },
    components: { 'button-primary': { backgroundColor: { $value: '{color.primary}' }, rounded: { $value: '{radius.sm}' } } },
  };
  const { data, skipped } = frontMatterTokens(flatten(tree), null);
  assert.deepEqual(data.colors, { primary: '#000000', link: '#000000' });
  assert.deepEqual(data.rounded, { sm: '4px' });
  assert.deepEqual(skipped.map((s) => s.path), ['radius.pill']);
  assert.deepEqual(data.typography.display, { fontFamily: '"Open Sans", sans-serif', fontSize: '56px', fontWeight: 700, lineHeight: 1.1 });
  assert.deepEqual(data.components['button-primary'], { backgroundColor: '{colors.primary}', rounded: '{rounded.sm}' });
  const parse = (y) => Object.fromEntries(y.split('\n').filter((l) => /^\w/.test(l)).map((l) => [l.split(':')[0], l.split(': ')[1]?.replace(/^"|"$/g, '')]));
  const out = regenerateFrontMatter('---\nname: "Site"\ncolors:\n  old: "#fff"\n---\n\n# Overview\nCalm.\n', data, parse);
  assert.match(out, /^---\nname: "Site"\ncolors:\n {2}primary: "#000000"/);
  assert.doesNotMatch(out, /old:/);
  assert.ok(out.endsWith('\n---\n\n# Overview\nCalm.\n'));
});
await check('impeccable sidecar: schemaVersion 2, colour meta from description and role, motion and breakpoints from tokens', () => {
  const tree = {
    color: { $type: 'color', primary: { $value: '#000', $description: 'Ink', $extensions: { [EXT]: { raw: true, role: 'primary' } } } },
    motion: { enter: { $type: 'duration', $value: { value: 700, unit: 'ms' } }, ease: { $type: 'cubicBezier', $value: [0.16, 1, 0.3, 1] } },
    breakpoint: { $type: 'dimension', md: { $value: { value: 768, unit: 'px' } } },
  };
  const t = flatten(tree);
  t.get('color.primary').type = 'color';
  const s = impeccableSidecar(t, null, { title: 'Design System: Site', generatedAt: 'T' });
  assert.equal(s.schemaVersion, 2);
  assert.deepEqual(s.extensions.colorMeta.primary, { role: 'primary', displayName: 'Ink' });
  assert.deepEqual(s.extensions.motion.map((m) => m.value), ['700ms', 'cubic-bezier(0.16, 1, 0.3, 1)']);
  assert.deepEqual(s.extensions.breakpoints, [{ name: 'md', value: '768px' }]);
});
await check('reverse reader types: rgb()/rgba() and #rgba colours, font stacks (generic or by name), shadows (layers, inset, by name), font weights by name; the rest raw', () => {
  const none = () => null;
  assert.deepEqual(tokenOf('rgba(0, 0, 0, .1)', none).$value, { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.1, hex: '#000000' });
  assert.deepEqual(tokenOf('rgb(10 20 30 / 50%)', none).$value.alpha, 0.5);
  assert.equal(tokenOf('#0008', none).$value.alpha, 0.5333);
  assert.equal(tokenOf('hsl(10 20% 30%)', none).$extensions[EXT].raw, true, 'other colour functions stay raw');
  assert.deepEqual(tokenOf('"Open Sans", arial, sans-serif', none), { $type: 'fontFamily', $value: ['Open Sans', 'arial', 'sans-serif'] });
  assert.deepEqual(tokenOf('Brand Grotesk', none, '--font-display'), { $type: 'fontFamily', $value: ['Brand Grotesk'] }, 'a single family by its name');
  assert.equal(tokenOf('Brand Grotesk', none).$extensions[EXT].raw, true, 'without a generic family or a font name it is not a stack');
  assert.equal(tokenOf('"serif", sans-serif', none).$extensions[EXT].raw, true, 'a quoted generic is a family name; unquoting it would change it');
  assert.equal(tokenOf('var(--x), sans-serif', none).$extensions[EXT].raw, true);
  assert.deepEqual(tokenOf('0 2px 8px rgba(0,0,0,.12)', none), { $type: 'shadow', $value: { color: { colorSpace: 'srgb', components: [0, 0, 0], alpha: 0.12, hex: '#000000' }, offsetX: { value: 0, unit: 'px' }, offsetY: { value: 2, unit: 'px' }, blur: { value: 8, unit: 'px' }, spread: { value: 0, unit: 'px' } } });
  const layers = tokenOf('rgba(0, 0, 0, 0.1) 0px 1px 2px 0px, inset 0 0 0 1px #ddd', none).$value;
  assert.equal(layers.length, 2); assert.equal(layers[1].inset, true); assert.deepEqual(layers[1].spread, { value: 1, unit: 'px' });
  assert.equal(tokenOf('1px 1px #000', none).$extensions?.[EXT]?.raw, true, 'two lengths and a colour are a shadow only by name');
  assert.equal(tokenOf('1px 1px #000', none, '--text-shadow').$type, 'shadow');
  assert.equal(tokenOf('0 0 1em #000', none, '--shadow').$extensions[EXT].raw, true, 'em has no DTCG type: raw (typed shadow by its name)');
  assert.equal(tokenOf('0 2px 4px currentcolor', none, '--shadow').$extensions[EXT].raw, true);
  assert.deepEqual(tokenOf('600', none, '--heading-font-weight'), { $type: 'fontWeight', $value: 600 });
  assert.deepEqual(tokenOf('600', none), { $type: 'number', $value: 600 });
  assert.deepEqual(tokenOf('inter, "system-ui", sans-serif', none, '--font-inter'), { $type: 'fontFamily', $value: 'inter, "system-ui", sans-serif', $extensions: { [EXT]: { raw: true } } }, 'kept verbatim, typed by its name');
  assert.equal(tokenOf('0 0 1em #000', none, '--card-shadow').$type, 'shadow');
  for (const raw of ['clamp(1rem, 2vw, 2rem)', 'calc(100% - 2rem)', 'var(--a, var(--b))', '1.5em', '50%', 'red']) assert.equal(tokenOf(raw, none).$extensions[EXT].raw, true, raw);
});
await check('round trip with fonts, shadows and rgba colours: CSS → tokens → CSS → tokens is stable, every name kept', () => {
  const css = `:root { --body-font-family: "Source Sans", helvetica, sans-serif; --mono: menlo, monospace; --card-shadow: 0 2px 8px rgba(0, 0, 0, 0.12); --deep-shadow: 0 1px 2px #0000001a, 0 12px 32px rgb(0 0 0 / 20%); --scrim: rgba(17, 34, 51, .65); --weight-bold: 700; --gutter: clamp(1rem, 3vw, 2rem); }`;
  const { tree, resolver } = tokensFromCss([css]);
  const t = flatten(tree);
  assert.deepEqual([...t.values()].map((x) => `${x.path}:${x.type ?? 'raw'}`), ['body.font-family:fontFamily', 'mono:fontFamily', 'card.shadow:shadow', 'deep.shadow:shadow', 'scrim:color', 'weight.bold:fontWeight', 'gutter:raw']);
  const out = tokensCss(t, resolver);
  assert.match(out, /--body-font-family: "Source Sans", helvetica, sans-serif;/);
  assert.match(out, /--card-shadow: 0px 2px 8px rgb\(0 0 0 \/ 0\.12\);/);
  assert.match(out, /--deep-shadow: 0px 1px 2px #0000001a, 0px 12px 32px #00000033;/);
  assert.match(out, /--scrim: rgb\(17 34 51 \/ 0\.65\);/);
  const again = tokensFromCss([out]);
  assert.deepEqual(again.tree, tree);
  assert.equal(tokensCss(flatten(again.tree), again.resolver), out);
});
await check('unresolved aliases: every one listed with its path, composite part and context, not only the first', () => {
  const tree = {
    color: { $type: 'color', ink: { $value: { colorSpace: 'srgb', components: [0, 0, 0], hex: '#000000' } }, primary: { $value: '{color.brand}' } },
    typography: { body: { $type: 'typography', $value: { fontFamily: '{font.body}', fontSize: { value: 16, unit: 'px' } } } },
    shadow: { m: { $type: 'shadow', $value: [{ color: '{color.shade}', offsetX: { value: 0, unit: 'px' }, offsetY: { value: 1, unit: 'px' }, blur: { value: 2, unit: 'px' }, spread: { value: 0, unit: 'px' } }] } },
  };
  const resolver = { version: '2025.10', modifiers: { theme: { contexts: { light: [], dark: [{ color: { ink: { $value: '{color.night}' } } }] }, default: 'light', $extensions: { [EXT]: { conditions: { dark: '@media (prefers-color-scheme: dark)' } } } } } };
  assert.deepEqual(unresolvedAliases(flatten(tree), resolver), [
    { path: 'color.primary', at: '', name: 'color.brand', mode: null },
    { path: 'typography.body', at: 'fontFamily', name: 'font.body', mode: null },
    { path: 'shadow.m', at: '0.color', name: 'color.shade', mode: null },
    { path: 'color.ink', at: '', name: 'color.night', mode: 'theme.dark' },
  ]);
});
await check('front matter: a fluid font size shows its largest bound, an em letter spacing stays, a size with no bound is left out and listed', () => {
  const tree = {
    fs: { $type: 'dimension', d: { $value: 'clamp(2rem, 5vw, 4rem)', $extensions: { [EXT]: { raw: true } } }, v: { $value: '5vw', $extensions: { [EXT]: { raw: true } } } },
    typography: {
      display: { $type: 'typography', $value: { fontFamily: ['Serif Display', 'serif'], fontSize: '{fs.d}', letterSpacing: '-0.02em', lineHeight: 1.1 } },
      poster: { $type: 'typography', $value: { fontFamily: ['Serif Display', 'serif'], fontSize: '{fs.v}' } },
    },
  };
  const { data, skipped } = frontMatterTokens(flatten(tree), null);
  assert.deepEqual(data.typography.display, { fontFamily: '"Serif Display", serif', fontSize: '4rem', letterSpacing: '-0.02em', lineHeight: 1.1 });
  assert.deepEqual(data.typography.poster, { fontFamily: '"Serif Display", serif' });
  assert.deepEqual(skipped.map((x) => x.path), ['typography.poster.fontSize']);
});
await check('front matter regenerated: a components key the tokens no longer generate is removed, not kept', () => {
  const parse = () => ({ name: 'Site', components: { 'button-primary': { rounded: '{rounded.primary}' } } });
  const out = regenerateFrontMatter('---\nname: "Site"\ncomponents:\n  button-primary:\n    rounded: "{rounded.primary}"\n---\nProse.\n', { colors: { ink: '#000000' } }, parse);
  assert.equal(out, '---\nname: "Site"\ncolors:\n  ink: "#000000"\n---\n\nProse.\n');
});
await check('style rules: every declaration in order, nested blocks skipped, a ; inside url() or quotes kept', () => {
  const r = styleRules('@layer base { h1 { font: 700 3rem/1.1 "A;B", serif; &:hover { color: red } letter-spacing: -.01em } } @media (min-width: 900px) { .x { background: url(data:a;b) } }');
  assert.deepEqual(r, [
    { condition: null, selector: 'h1', decls: [['font', '700 3rem/1.1 "A;B", serif'], ['letter-spacing', '-.01em']] },
    { condition: '@media (min-width: 900px)', selector: '.x', decls: [['background', 'url(data:a;b)']] },
  ]);
});
await check('CLI: from-css refuses to overwrite, css --check catches a hand edit, front-matter needs a file or --name, usage errors exit 2', () => {
  const p = join(tmp, 'cli'); mkdirSync(p);
  writeFileSync(join(p, 'site.css'), FIXTURE_CSS);
  assert.equal(run(p, '--help').code, 0);
  assert.equal(run(p, 'bogus').code, 2);
  assert.equal(run(p, 'css').code, 2, 'no tokens yet');
  const r = run(p, 'from-css', 'site.css', '--out', 'design/tokens');
  assert.equal(r.code, 0, r.err); assert.match(r.out, /13 tokens \+ 5 derived → design\/tokens\/tokens\.json \+ design\/tokens\/resolver\.json \(modifiers: theme, media, scope\)/);
  assert.match(r.out, /derived: color\.text, color\.background, color\.primary, color\.link, radius\.primary/);
  assert.match(r.err, /skipped main \.card/);
  assert.equal(run(p, 'from-css', 'site.css', '--out', 'design/tokens').code, 2);
  const vars = run(p, 'from-css', 'site.css', '--out', 'vars', '--vars-only');
  assert.equal(vars.code, 0, vars.err); assert.match(vars.out, /^design-tokens: 13 tokens → vars\/tokens\.json/, '--vars-only derives nothing');
  assert.equal(run(p, 'from-css', 'site.css', '--out', 'x', '--computed', 'missing.json').code, 2);
  assert.equal(run(p, 'css', '--computed', 'c.json').code, 2, '--computed belongs to from-css');
  assert.equal(run(p, 'css').code, 0); assert.equal(run(p, 'css', '--check').code, 0);
  writeFileSync(join(p, 'styles/tokens.css'), readFileSync(join(p, 'styles/tokens.css'), 'utf8').replace('#ffffff', '#fefefe'));
  const c = run(p, 'css', '--check');
  assert.equal(c.code, 1); assert.match(c.err, /styles\/tokens\.css is not what the tokens generate \(line \d+: expected "  --color-bg: #ffffff;", found "  --color-bg: #fefefe;"\)/);
  assert.equal(run(p, 'front-matter').code, 2, 'no DESIGN.md and no --name');
  assert.equal(existsSync(join(p, 'design/DESIGN.md')), false);
});

await check('CLI through a symlink (a symlinked checkout, macOS /tmp): it runs and writes, not a silent exit 0', () => {
  const p = join(tmp, 'linked'); mkdirSync(join(p, 'bin'), { recursive: true });
  symlinkSync(SCRIPT, join(p, 'bin', 'design-tokens.mjs'));
  writeFileSync(join(p, 'site.css'), FIXTURE_CSS);
  const r = spawnSync(process.execPath, [join(p, 'bin', 'design-tokens.mjs'), 'from-css', 'site.css', '--out', 'design/tokens'], { cwd: p, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr); assert.match(r.stdout, /13 tokens.* → design\/tokens\/tokens\.json/);
  assert.ok(existsSync(join(p, 'design/tokens/tokens.json')));
});

await check('sync-root: token values copied into a page are set from the tokens; other custom properties and rules untouched; CLI --check lists stale copies', () => {
  const { tree, resolver } = tokensFromCss([FIXTURE_CSS]);
  const t = flatten(tree);
  const page = '<html><head><style>\n:root {\n  --color-bg: #fefefe;\n  --spacing-l: 32px;\n  --page-only: 3px;\n}\n.x { --color-bg: red; }\n</style></head></html>';
  const r = syncRoot(page, t, resolver);
  assert.deepEqual(r.changed, ['--color-bg']);
  assert.match(r.text, /:root \{\n {2}--color-bg: #ffffff;\n {2}--spacing-l: 32px;\n {2}--page-only: 3px;\n\}\n\.x \{ --color-bg: red; \}/);
  assert.deepEqual(syncRoot('<p>no root</p>', t, resolver).changed, []);
  const p = join(tmp, 'sync'); mkdirSync(join(p, 'design'), { recursive: true });
  writeFileSync(join(p, 'site.css'), FIXTURE_CSS);
  assert.equal(run(p, 'from-css', 'site.css').code, 0);
  writeFileSync(join(p, 'proto.html'), page);
  const c = run(p, 'sync-root', 'proto.html', '--check');
  assert.equal(c.code, 1); assert.match(c.err, /proto\.html: 1 :root value\(s\) differ from the tokens \(--color-bg\)/);
  assert.equal(run(p, 'sync-root', 'proto.html').code, 0);
  assert.equal(run(p, 'sync-root', 'proto.html', '--check').code, 0);
  assert.equal(run(p, 'sync-root').code, 2);
});

await check('CLI check in an EDS project: styles/tokens.css required, a token name redeclared on styles.css :root fails', () => {
  const p = join(tmp, 'eds'); mkdirSync(join(p, 'styles'), { recursive: true });
  writeFileSync(join(p, 'head.html'), '<link rel="stylesheet" href="/styles/styles.css"/>\n');
  writeFileSync(join(p, 'styles/styles.css'), FIXTURE_CSS);
  assert.equal(run(p, 'from-css', 'styles/styles.css').code, 0);
  const c = run(p, 'check');
  assert.equal(c.code, 1);
  assert.match(c.err, /styles\/tokens\.css is missing/);
  assert.match(c.err, /styles\/styles\.css redeclares \d+ token name\(s\) on :root \(--color-bg/);
  assert.equal(run(p, 'css').code, 0);
  writeFileSync(join(p, 'styles/styles.css'), 'main { color: var(--color-fg); }\n:root { --page-only: 1px; }\n');
  const ok = run(p, 'check');
  assert.equal(ok.code, 0, ok.err);
});

// ---- browser: computed values match after the round trip ------------------------------------------------------
const pw = spawnSync(process.execPath, ['--input-type=module', '-e', "import('playwright').then(() => process.exit(0), () => process.exit(1))"], { cwd: dirname(SCRIPT) });
if (pw.status !== 0) console.log('- browser round trip: playwright not importable from the scripts dir — skipped (run the copy inside a project with playwright installed)');
else {
  await check('browser: every custom property and every probe element computes the same with the original CSS and with the generated one (360, 1440, dark)', async () => {
    const { chromium } = await import('playwright');
    const { tree, resolver } = tokensFromCss([FIXTURE_CSS]);
    const generated = tokensCss(flatten(tree), resolver);
    const page = (css) => `<!doctype html><style>${css}
      .probe { background: var(--color-bg); color: var(--color-accent); font-family: var(--heading-font-family); padding: var(--spacing-l); border-radius: var(--radius-pill); max-width: var(--max-width); transition: opacity var(--enter-duration) var(--ease-out); line-height: var(--line-height-body); margin: var(--section-padding); }</style>
      <div class="probe">a</div><div class="section dark-band"><div class="probe">b</div></div>`;
    const browser = await chromium.launch();
    try {
      const names = [...flatten(tree).values()].map((t) => cssNameOf(t));
      const read = async (html, opts) => {
        const ctx = await browser.newContext(opts); const pg = await ctx.newPage(); await pg.setContent(html);
        const out = await pg.evaluate((ns) => ({
          vars: ns.map((n) => getComputedStyle(document.documentElement).getPropertyValue(n).trim()),
          probes: [...document.querySelectorAll('.probe')].map((el) => { const s = getComputedStyle(el); return ['background-color', 'color', 'font-family', 'padding-top', 'border-top-left-radius', 'max-width', 'transition', 'line-height', 'margin-top'].map((p) => s.getPropertyValue(p)); }),
        }), names);
        await ctx.close(); return out;
      };
      for (const opts of [{ viewport: { width: 360, height: 800 } }, { viewport: { width: 1440, height: 900 } }, { viewport: { width: 1440, height: 900 }, colorScheme: 'dark' }]) {
        const a = await read(page(FIXTURE_CSS), opts); const b = await read(page(generated), opts);
        assert.deepEqual(b.probes, a.probes, JSON.stringify(opts));
        // custom properties are kept as written: colours are normalised (#FFF → #ffffff), everything else is identical
        a.vars.forEach((v, i) => { if (!/^#/.test(v)) assert.equal(b.vars[i], v, names[i]); });
      }
    } finally { await browser.close(); }
  });
}

rmSync(tmp, { recursive: true, force: true });
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
