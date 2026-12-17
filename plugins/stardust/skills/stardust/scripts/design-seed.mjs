#!/usr/bin/env node
/**
 * skills/stardust/scripts/design-seed.mjs — seed a design/ folder's mechanical layers from what stardust captured, so
 * an agent writes only the prose (DESIGN.md body, PRODUCT.md) and the checks have something exact to hold it to.
 *
 * Usage:
 *   node design-seed.mjs current [--from stardust/current] [--state stardust/state.json]
 *                                [--migration stardust/migration.json] [--out stardust/current/design] [--json]
 *   node design-seed.mjs blocks [--blocks blocks] [--out design/components] [--json]
 *
 *   current   writes, from the extraction:
 *               tokens/tokens.json   colours from `_brand-extraction.json` palette (`color.<role>`, role kept in
 *                                    $extensions["com.stardust"].role), font stacks (`font.heading|body|mono`,
 *                                    typed fontFamily), section padding and grid gap (`spacing.section|gap`), radii
 *                                    (`radius.primary|secondary|pill`), shadows (`shadow.<uses>`, the shadow
 *                                    composite) and the observed component styles (`components.button-primary`,
 *                                    `card`, `input`: background and text colours as aliases of the palette where
 *                                    they match, radius, padding). Then, by lib/foundation.mjs, what that leaves
 *                                    out, from the brand surface's type levels and spacing scale, else from the
 *                                    census `<from>/_computed-styles.json` when it exists: the type scale by role
 *                                    (`typography.display|headline|title|subtitle|body|caption|label`), the
 *                                    spacing scale (`spacing.xs…xl`), and the colour roles `color.primary`,
 *                                    `on-primary`, `text`, `background`, `link` as aliases of the palette.
 *                                    Only values that parse are kept; every value left out is listed.
 *               context.json         schemaVersion 1 and the page types of `state.json` pages[].type.
 *               components/<id>.json one contract per module of `stardust/migration.json` modules[] (prep): its
 *                                    slots as author fields, no instances (where a module is used is derived).
 *             With --from other than stardust/current (a donor such as stardust/canon-source) state.json and
 *             migration.json are not read unless named. It overwrites what it generates (the capture is the origin) and never touches DESIGN.md, PRODUCT.md
 *             or a reference document. Then: `design-tokens.mjs front-matter` and `design-validate.mjs`.
 *   blocks    drafts a contract for each block folder that has none (an existing contract is never touched — the
 *             code is the origin, the contract is checked against it): `looks` from the look classes the block's
 *             CSS styles (`.<block>.<class>`) and from a `@variants` list in its JS header comment, each with the
 *             comment's `` `<class>`: … `` line as description; `title` from the comment's first line. Beside it a
 *             reference document (`lifecycle: interim`) whose § 2 Rules and reasons carries the rest of the header
 *             comment (authoring rows, decode notes) verbatim, so the comment can shrink to its first line. Anatomy
 *             and author fields are the agent's to add (it knows the block); `design-validate.mjs --drift` then
 *             compares looks and CSS.
 * Exit: 0 written, 1 nothing to seed from (no _brand-extraction.json), 2 usage.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  console.log(src.match(/\/\*\*[\s\S]*?\*\//)[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim());
  process.exit(0);
}

const { EXT, tokenOf } = await import('./lib/tokens.mjs');
const { completeFoundation, evidenceFromBrand, evidenceFromCensus, mergeEvidence } = await import('./lib/foundation.mjs');
const { headerOf, lookClassesOf } = await import('./lib/blocks.mjs');
export { headerOf, lookClassesOf };

class UsageError extends Error {}
const kebab = (s) => String(s).normalize('NFKD').replace(/[^A-Za-z0-9]+/g, '-').replace(/([a-z0-9])([A-Z])/g, '$1-$2').toLowerCase().replace(/^-+|-+$/g, '') || 'x';
const readJson = (f) => (f && existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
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
  // A number is px; a string may carry a note after its first length ("1600px / 100rem (from …)").
  const v = typeof value === 'number' ? `${value}px` : (/^\s*(-?\d*\.?\d+(?:px|rem|em))(?=\s*$|\s*[/(,]|\s+[^\d\s.-])/.exec(String(value ?? '')) ?? [null, String(value ?? '').trim()])[1];
  if (v === '0') return { $type: 'dimension', $value: { value: 0, unit: 'px' } };
  if (!LENGTH.test(v)) return null;
  const t = tokenOf(v, () => null);
  return t.$type === 'dimension' ? t : { $type: 'dimension', $value: v, $extensions: { [EXT]: { raw: true } } };
}

/**
 * tokens.json from a _brand-extraction.json and, when given, extract's computed-style census (`_computed-styles.json`):
 * the palette, fonts, radii, shadows and component styles from the brand surface, then the foundation it lacks (the
 * type scale named by role, the spacing scale, the colour roles) from lib/foundation.mjs. Returns { tree, skipped:
 * [string], derived: [path] }.
 */
export function tokensFromBrand(brand, { census = null } = {}) {
  const tree = {}; const skipped = [];
  const put = (group, name, token, why) => { if (token) (tree[group] ??= {})[name] = token; else if (why) skipped.push(why); };
  const colorByValue = new Map();
  const seen = new Map();
  for (const raw of Array.isArray(brand.palette) ? brand.palette : []) {
    // Captures in the field spell an entry { value, role } or { hex, roles[] }.
    const p = { ...raw, value: raw.value ?? raw.hex ?? raw.color, role: raw.role ?? (Array.isArray(raw.roles) ? raw.roles[0] : raw.name) };
    let name = kebab(p.role ?? 'color'); const n = (seen.get(name) ?? 0) + 1; seen.set(name, n); if (n > 1) name = `${name}-${n}`;
    const t = colorToken(p.value, { $extensions: { [EXT]: { role: p.role ?? null } } });
    if (t && t.$extensions?.[EXT]) { if (t.$extensions[EXT].role == null) delete t.$extensions[EXT].role; }
    put('color', name, t, `color.${name}: ${JSON.stringify(p.value)} is not a colour`);
    if (t && !colorByValue.has(String(p.value).toLowerCase())) colorByValue.set(String(p.value).toLowerCase(), `color.${name}`);
  }
  const type = brand.type ?? {};
  // A family is { stack } or a bare name; older captures list `families[]` (role heading/body/text).
  const families = Array.isArray(type.families) ? type.families.filter((f) => f?.family && f.family !== 'null') : [];
  const famOf = (fam, role) => (typeof fam === 'string' ? fam : fam?.stack ?? fam?.name ?? families.find((f) => String(f.role ?? '').includes(role))?.family ?? families[0]?.family ?? null);
  const stacks = { heading: famOf(type.headingFamily, 'heading'), body: famOf(type.bodyFamily, 'body'), mono: typeof type.monoFamily === 'string' ? type.monoFamily : type.monoFamily?.stack };
  for (const [key, fam] of Object.entries(stacks)) {
    if (!fam) continue;
    const t = tokenOf(String(fam).trim(), () => null, 'font-family');
    put('font', key, t.$type === 'fontFamily' ? t : { $type: 'fontFamily', $value: fam, $extensions: { [EXT]: { raw: true } } });
  }
  const sp = brand.spacing ?? {};
  put('spacing', 'section', lengthToken(sp.sectionPadding), sp.sectionPadding != null ? `spacing.section: ${JSON.stringify(sp.sectionPadding)} is not one length` : null);
  put('spacing', 'gap', lengthToken(sp.gridGap), sp.gridGap != null ? `spacing.gap: ${JSON.stringify(sp.gridGap)} is not one length` : null);
  const rad = brand.motifs?.borderRadius ?? brand.motifs?.radius ?? {};
  const br = rad.primary === undefined && rad.mode !== undefined ? { primary: rad.mode } : rad;
  for (const k of ['primary', 'secondary', 'pill']) {
    if (br[k] == null) continue;
    const t = lengthToken(br[k]);
    if (t) put('radius', k, t);
    else if (/^\s*-?\d*\.?\d+%\s*$/.test(String(br[k]))) put('radius', k, { $type: 'dimension', $value: String(br[k]).trim(), $extensions: { [EXT]: { raw: true } } });
    else skipped.push(`radius.${k}: ${JSON.stringify(br[k])} is not one length`);
  }
  (brand.motifs?.shadows ?? []).forEach((s, i) => {
    if (!s?.value) return;
    const t = tokenOf(String(s.value).trim(), () => null, 'shadow');
    put('shadow', kebab(s.uses ?? `s${i + 1}`), t.$type === 'shadow' ? t : { $type: 'shadow', $value: s.value, $extensions: { [EXT]: { raw: true } } });
  });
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
  // The foundation the brand surface leaves out: the type scale (by role), the spacing scale, the colour roles.
  const ev = mergeEvidence(evidenceFromBrand(brand, (role) => stacks[role] ?? null), census ? evidenceFromCensus(census) : null);
  const done = completeFoundation(tree, ev, { defaults: false });
  return { tree: done.tree, skipped: [...skipped, ...done.skipped], derived: done.added };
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

/** A drafted contract (+ reference document text) for a block folder. */
export function contractFromBlock(name, { css = '', js = '' } = {}) {
  const h = headerOf(js);
  const classes = new Set([...lookClassesOf(css, name), ...(h ? h.variants.keys() : [])]);
  const looks = [{ name: 'default' }, ...[...classes].sort().map((c) => ({ name: c, class: c, ...(h?.variants.get(c) ? { description: h.variants.get(c) } : {}) }))];
  const title = h?.title && h.title !== name ? h.title : name.replace(/-/g, ' ').replace(/^./, (c) => c.toUpperCase());
  const contract = { $schema: 'https://stardust/schema/component/1', name, title, looks };
  const md = `---\nid: ${name}\nversion: 0.1.0\nlifecycle: interim\n---\n\n# ${title}\n\n## 1. Requirements\n\n## 2. Rules and reasons\n${h?.rest ? `\n${h.rest}\n` : ''}`;
  return { contract, md };
}

function seedBlocks(o) {
  if (!existsSync(o.blocks)) throw new UsageError(`${o.blocks} does not exist`);
  mkdirSync(o.out, { recursive: true });
  const drafted = []; const kept = [];
  for (const name of readdirSync(o.blocks).sort()) {
    const dir = join(o.blocks, name);
    if (!/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/.test(name) || !existsSync(join(dir, `${name}.js`)) && !existsSync(join(dir, `${name}.css`))) continue;
    if (existsSync(join(o.out, `${name}.json`))) { kept.push(name); continue; }
    const read = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8') : '');
    const { contract, md } = contractFromBlock(name, { css: read(`${name}.css`), js: read(`${name}.js`) });
    writeFileSync(join(o.out, `${name}.json`), `${JSON.stringify(contract, null, 2)}\n`);
    if (!existsSync(join(o.out, `${name}.md`))) writeFileSync(join(o.out, `${name}.md`), md);
    drafted.push({ name, looks: contract.looks.length - 1 });
  }
  if (o.json) console.log(JSON.stringify({ out: o.out, drafted, kept }, null, 2));
  else console.log(`design-seed: ${o.out} — ${drafted.length} contract(s) drafted (${drafted.reduce((n, d) => n + d.looks, 0)} looks), ${kept.length} kept as they are`);
  return 0;
}

function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (cmd === 'blocks') {
    const o = { cmd, blocks: 'blocks', out: 'design/components', json: false };
    for (let i = 0; i < rest.length; i += 1) {
      const a = rest[i];
      if (a === '--json') { o.json = true; continue; }
      const key = { '--blocks': 'blocks', '--out': 'out' }[a];
      if (!key) throw new UsageError(`unknown argument ${a} (see --help)`);
      const v = rest[i + 1]; if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
      o[key] = v; i += 1;
    }
    return o;
  }
  if (cmd !== 'current') throw new UsageError('the subcommand is `current` or `blocks` (see --help)');
  const o = { cmd, from: 'stardust/current', state: 'stardust/state.json', migration: 'stardust/migration.json', out: 'stardust/current/design', json: false };
  const given = new Set();
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (a === '--json') { o.json = true; continue; }
    const key = { '--from': 'from', '--state': 'state', '--migration': 'migration', '--out': 'out' }[a];
    if (!key) throw new UsageError(`unknown argument ${a} (see --help)`);
    const v = rest[i + 1]; if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
    o[key] = v; i += 1; given.add(key);
  }
  // A donor (--from other than stardust/current) has none of the content site's page types or modules.
  if (o.from !== 'stardust/current') { if (!given.has('state')) o.state = null; if (!given.has('migration')) o.migration = null; }
  return o;
}

function main(argv) {
  const o = parseArgs(argv);
  if (o.cmd === 'blocks') return seedBlocks(o);
  const brand = readJson(join(o.from, '_brand-extraction.json'));
  if (!brand) { console.error(`design-seed: no ${join(o.from, '_brand-extraction.json')} — run extract Phase 3 first`); return 1; }
  const { tree, skipped } = tokensFromBrand(brand, { census: readJson(join(o.from, '_computed-styles.json')) });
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

// Run as a CLI by real path: node resolves the entry's symlinks for import.meta.url, not for process.argv[1], so a
// symlinked checkout or temp dir (/tmp → /private/tmp) would otherwise make the CLI a silent no-op.
const isMainModule = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMainModule()) {
  try { process.exitCode = main(process.argv.slice(2)); } catch (e) {
    console.error(`design-seed: ${e.message}`); process.exitCode = e instanceof UsageError ? 2 : 1;
  }
}
