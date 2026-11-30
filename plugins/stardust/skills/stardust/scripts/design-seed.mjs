#!/usr/bin/env node
/**
 * skills/stardust/scripts/design-seed.mjs — seed a design/ folder's mechanical layers from what stardust captured, so
 * an agent writes only the prose (DESIGN.md body, PRODUCT.md) and the checks have something exact to hold it to.
 *
 * Usage:
 *   node design-seed.mjs current [--from stardust/current] [--state stardust/state.json]
 *                                [--migration stardust/migration.json] [--out stardust/current/design] [--json]
 *
 *   current   writes, from the extraction:
 *               tokens/tokens.json   colours from `_brand-extraction.json` palette (`color.<role>`, role kept in
 *                                    $extensions["com.stardust"].role), font stacks (`font.heading|body|mono`),
 *                                    typography per heading level and body (`typography.h1…`, `typography.body`),
 *                                    the spacing scale, section padding and grid gap (`spacing.*`), radii
 *                                    (`radius.primary|secondary|pill`), shadows (`shadow.<uses>`) and the observed
 *                                    component styles (`components.button-primary`, `card`, `input`: background
 *                                    and text colours as aliases of the palette where they match, radius, padding).
 *                                    Only values that parse are kept (a colour, a px/rem/em length, a number);
 *                                    every value left out is listed.
 *               context.json         schemaVersion 1 and the page types of `state.json` pages[].type.
 *               components/<id>.json one contract per module of `stardust/migration.json` modules[] (prep): its
 *                                    slots as author fields, no instances (where a module is used is derived).
 *             It overwrites what it generates (the capture is the origin) and never touches DESIGN.md, PRODUCT.md
 *             or a reference document. Then: `design-tokens.mjs front-matter` and `design-validate.mjs`.
 * Exit: 0 written, 1 nothing to seed from (no _brand-extraction.json), 2 usage.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  console.log(src.match(/\/\*\*[\s\S]*?\*\//)[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim());
  process.exit(0);
}

const { EXT, tokenOf } = await import('./lib/tokens.mjs');

class UsageError extends Error {}
const kebab = (s) => String(s).normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/^-+|-+$/g, '') || 'x';
const readJson = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
const COLOR = /^(#[0-9a-f]{3,8}|(rgb|rgba|hsl|hsla|oklch|oklab|lab|lch|hwb|color)\([^)]*\))$/i;
const LENGTH = /^-?\d*\.?\d+(px|rem|em)$/;

/** A colour token, typed even when DTCG cannot type its value (then raw). Null when the value is not a colour. */
export function colorToken(value, extra = {}) {
  const v = String(value ?? '').trim();
  if (!COLOR.test(v)) return null;
  const t = tokenOf(v, () => null);
  if (t.$type === 'color') return { ...t, ...extra };
  return { $type: 'color', $value: v, $extensions: { [EXT]: { raw: true, ...(extra.$extensions?.[EXT] ?? {}) } }, ...(extra.$description ? { $description: extra.$description } : {}) };
}
/** A length token: px/rem typed, em raw; null otherwise. */
export function lengthToken(value) {
  const v = String(value ?? '').trim();
  if (v === '0') return { $type: 'dimension', $value: { value: 0, unit: 'px' } };
  if (!LENGTH.test(v)) return null;
  const t = tokenOf(v, () => null);
  return t.$type === 'dimension' ? t : { $type: 'dimension', $value: v, $extensions: { [EXT]: { raw: true } } };
}

/** tokens.json from a _brand-extraction.json. Returns { tree, skipped: [string] }. */
export function tokensFromBrand(brand) {
  const tree = {}; const skipped = [];
  const put = (group, name, token, why) => { if (token) (tree[group] ??= {})[name] = token; else if (why) skipped.push(why); };
  const colorByValue = new Map();
  const seen = new Map();
  for (const p of Array.isArray(brand.palette) ? brand.palette : []) {
    let name = kebab(p.role ?? 'color'); const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); if (n > 1) name = `${name}-${n}`;
    const t = colorToken(p.value, { $extensions: { [EXT]: { role: p.role ?? null } } });
    if (t && t.$extensions?.[EXT]) { if (t.$extensions[EXT].role == null) delete t.$extensions[EXT].role; }
    put('color', name, t, `color.${name}: ${JSON.stringify(p.value)} is not a colour`);
    if (t && !colorByValue.has(String(p.value).toLowerCase())) colorByValue.set(String(p.value).toLowerCase(), `color.${name}`);
  }
  const type = brand.type ?? {};
  for (const [key, fam] of [['heading', type.headingFamily], ['body', type.bodyFamily], ['mono', type.monoFamily]]) {
    if (fam?.stack) put('font', key, { $type: 'fontFamily', $value: fam.stack, $extensions: { [EXT]: { raw: true } } });
  }
  const typo = (fam, level) => {
    const v = { fontFamily: fam === 'body' ? '{font.body}' : '{font.heading}' };
    const size = lengthToken(level.fontSize); if (size) v.fontSize = size.$value;
    if (Number.isFinite(Number(level.fontWeight))) v.fontWeight = Number(level.fontWeight);
    const lh = Number(level.lineHeight); const lhLen = lengthToken(level.lineHeight);
    if (Number.isFinite(lh)) v.lineHeight = lh; else if (lhLen) v.lineHeight = lhLen.$value;
    const ls = lengthToken(level.letterSpacing); if (ls) v.letterSpacing = ls.$value;
    return v;
  };
  if (tree.font?.heading) for (const [lvl, level] of Object.entries(type.headingFamily?.sizesByLevel ?? {})) {
    if (/^h[1-6]$/.test(lvl) && level) put('typography', lvl, { $type: 'typography', $value: typo('heading', level) });
  }
  if (tree.font?.body && type.bodyFamily) {
    const b = type.bodyFamily;
    put('typography', 'body', { $type: 'typography', $value: typo('body', { fontSize: b.sizes?.[0], fontWeight: b.weights?.[0], lineHeight: b.lineHeights?.[0], letterSpacing: b.letterSpacing?.[0] }) });
  }
  const sp = brand.spacing ?? {};
  for (const px of Array.isArray(sp.scale) ? sp.scale : []) put('spacing', String(px), lengthToken(`${px}px`));
  put('spacing', 'section', lengthToken(sp.sectionPadding), sp.sectionPadding != null ? `spacing.section: ${JSON.stringify(sp.sectionPadding)} is not one length` : null);
  put('spacing', 'gap', lengthToken(sp.gridGap), sp.gridGap != null ? `spacing.gap: ${JSON.stringify(sp.gridGap)} is not one length` : null);
  const br = brand.motifs?.borderRadius ?? {};
  for (const k of ['primary', 'secondary', 'pill']) {
    if (br[k] == null) continue;
    const t = lengthToken(br[k]);
    put('radius', k, t ?? { $type: 'dimension', $value: String(br[k]), $extensions: { [EXT]: { raw: true } } });
  }
  (brand.motifs?.shadows ?? []).forEach((s, i) => { if (s?.value) put('shadow', kebab(s.uses ?? `s${i + 1}`), { $type: 'shadow', $value: s.value, $extensions: { [EXT]: { raw: true } } }); });
  const cs = brand.componentStyle ?? {};
  const colorRef = (v) => { const k = String(v ?? '').toLowerCase(); return colorByValue.has(k) ? { $value: `{${colorByValue.get(k)}}` } : colorToken(v); };
  const radiusRef = (v) => { const hit = Object.entries(tree.radius ?? {}).find(([, t]) => JSON.stringify(t) === JSON.stringify(lengthToken(v))); return hit ? { $value: `{radius.${hit[0]}}` } : lengthToken(v); };
  const comp = (name, s) => {
    if (!s || typeof s !== 'object') return;
    const c = {};
    const bg = colorRef(s.background); if (bg) c.backgroundColor = bg;
    const fg = colorRef(s.color); if (fg) c.textColor = fg;
    const r = radiusRef(s.borderRadius); if (r) c.rounded = r;
    const pad = lengthToken(s.padding) ?? (s.padding ? { $type: 'dimension', $value: String(s.padding), $extensions: { [EXT]: { raw: true } } } : null); if (pad) c.padding = pad;
    if (Object.keys(c).length) (tree.components ??= {})[name] = c;
  };
  for (const [k, s] of Object.entries(cs.buttons ?? {})) comp(`button-${kebab(k)}`, s);
  comp('card', cs.cards); comp('input', cs.inputs);
  return { tree, skipped };
}

const FIELD_TYPES = new Set(['text', 'richtext', 'image', 'link', 'boolean', 'select', 'number', 'date', 'list']);
/** A contract from a module of the migration catalog: its slots as author fields, no instances. */
export function contractFromModule(m) {
  const name = kebab(m.id);
  const names = new Set();
  const properties = (Array.isArray(m.slots) ? m.slots : []).filter((s) => s?.name).map((s) => {
    let n = kebab(s.name); while (names.has(n)) n = `${n}-2`; names.add(n);
    const type = FIELD_TYPES.has(s.type) ? s.type : s.type === 'form' || s.type === 'html' ? 'richtext' : 'text';
    return { name: n, type, ...(s.required ? { required: true } : {}), ...(type === 'list' ? { of: [{ name: 'item', type: 'text' }] } : {}), ...(type === 'select' ? { options: ['default'] } : {}) };
  });
  return { $schema: 'https://stardust/schema/component/1', name, title: m.title ?? m.name ?? name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase()), ...(properties.length ? { properties } : {}) };
}

export function contextFromState(state) {
  const types = [...new Set((state?.pages ?? []).map((p) => p.type).filter(Boolean).map(kebab))].sort();
  return { $schema: 'https://stardust/schema/context/1', schemaVersion: 1, pageTypes: types.map((name) => ({ name })) };
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (cmd !== 'current') throw new UsageError('the subcommand is `current` (see --help)');
  const o = { from: 'stardust/current', state: 'stardust/state.json', migration: 'stardust/migration.json', out: 'stardust/current/design', json: false };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a === '--json') { o.json = true; continue; }
    const key = { '--from': 'from', '--state': 'state', '--migration': 'migration', '--out': 'out' }[a];
    if (!key) throw new UsageError(`unknown argument ${a} (see --help)`);
    const v = rest[i + 1]; if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
    o[key] = v; i += 1;
  }
  return o;
}

function main(argv) {
  const o = parseArgs(argv);
  const brand = readJson(join(o.from, '_brand-extraction.json'));
  if (!brand) { console.error(`design-seed: no ${join(o.from, '_brand-extraction.json')} — run extract Phase 3 first`); return 1; }
  const { tree, skipped } = tokensFromBrand(brand);
  mkdirSync(join(o.out, 'tokens'), { recursive: true });
  writeFileSync(join(o.out, 'tokens', 'tokens.json'), `${JSON.stringify(tree, null, 2)}\n`);
  writeFileSync(join(o.out, 'context.json'), `${JSON.stringify(contextFromState(readJson(o.state)), null, 2)}\n`);
  const modules = readJson(o.migration)?.modules ?? [];
  const comps = join(o.out, 'components');
  if (existsSync(comps)) for (const f of readdirSync(comps)) if (f.endsWith('.json')) rmSync(join(comps, f));
  if (modules.length) mkdirSync(comps, { recursive: true });
  const written = [];
  for (const m of modules) { const c = contractFromModule(m); writeFileSync(join(comps, `${c.name}.json`), `${JSON.stringify(c, null, 2)}\n`); written.push(c.name); }
  const summary = { out: o.out, tokens: Object.fromEntries(Object.entries(tree).map(([g, v]) => [g, Object.keys(v).length])), pageTypes: contextFromState(readJson(o.state)).pageTypes.length, contracts: written, skipped };
  if (o.json) console.log(JSON.stringify(summary, null, 2));
  else {
    console.log(`design-seed: ${o.out} — tokens ${Object.entries(summary.tokens).map(([g, n]) => `${g} ${n}`).join(', ') || 'none'}; ${summary.pageTypes} page type(s); ${written.length} contract(s)`);
    for (const s of skipped) console.log(`  left out ${s}`);
  }
  return 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) {
    console.error(`design-seed: ${e.message}`); process.exitCode = e instanceof UsageError ? 2 : 1;
  }
}
