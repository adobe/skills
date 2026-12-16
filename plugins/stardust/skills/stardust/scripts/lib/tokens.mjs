/**
 * skills/stardust/scripts/lib/tokens.mjs — the design tokens (layer 2 of design/): DTCG 2025.10 tokens.json and its
 * resolver.json, the one origin of every token value. Owns: flattening the tree (types inherited from groups, aliases),
 * the CSS name of a token (`spacing.l` → `--spacing-l`, or its `$extensions["com.stardust"].cssName`), the CSS value of
 * each type, styles/tokens.css (re-declared under each mode's condition), the Stitch DESIGN.md front matter for the
 * default mode, and the reverse reader CSS custom properties → tokens for existing sites.
 *
 * Values DTCG 2025.10 has no type for (clamp(), calc(), %, em, vw, named or functional colours, font stacks) are kept
 * verbatim as `$value` strings marked `$extensions["com.stardust"].raw: true`, so CSS → JSON → CSS is lossless.
 * Pure: file I/O happens only in readTokens.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const EXT = 'com.stardust';
export const TOKENS_FILE = 'tokens.json';
export const RESOLVER_FILE = 'resolver.json';
export const RESOLVER_VERSION = '2025.10';

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const ALIAS = /^\{([^{}]+)\}$/;

export class TokenError extends Error { constructor(m) { super(m); this.name = 'TokenError'; } }

/** Flatten a DTCG tree → Map(path → { path, type, value, cssName, raw, description }). Groups pass $type down. */
export function flatten(tree, { prefix = [], type = null, out = new Map() } = {}) {
  if (!isObj(tree)) throw new TokenError(`${prefix.join('.') || 'tokens'} is not a group`);
  const groupType = tree.$type ?? type;
  for (const [key, node] of Object.entries(tree)) {
    if (key.startsWith('$')) continue;
    if (/[{}.]/.test(key)) throw new TokenError(`token or group name "${key}" may not contain { } or .`);
    const path = [...prefix, key];
    if (!isObj(node)) throw new TokenError(`${path.join('.')} is neither a token nor a group`);
    if ('$value' in node) {
      if (Object.keys(node).some((k) => !k.startsWith('$'))) throw new TokenError(`${path.join('.')} has both $value and children`);
      const ext = isObj(node.$extensions?.[EXT]) ? node.$extensions[EXT] : {};
      out.set(path.join('.'), { path: path.join('.'), type: node.$type ?? groupType, value: node.$value, cssName: ext.cssName ?? null, raw: ext.raw === true, role: ext.role ?? null, description: node.$description ?? null });
    } else flatten(node, { prefix: path, type: groupType, out });
  }
  return out;
}

/** The CSS custom property of a token: its override, else `--` + the path joined by `-`. */
export const cssNameOf = (t) => t.cssName ?? `--${t.path.replace(/\./g, '-')}`;

const aliasOf = (v) => (typeof v === 'string' ? ALIAS.exec(v)?.[1] ?? null : null);

/** Follow an alias chain to the token holding the value (cycle → TokenError). */
export function resolveAlias(tokens, path, seen = new Set()) {
  const t = tokens.get(path);
  if (!t) throw new TokenError(`alias target ${path} does not exist`);
  if (seen.has(path)) throw new TokenError(`alias cycle: ${[...seen, path].join(' → ')}`);
  seen.add(path);
  const next = aliasOf(t.value);
  return next ? resolveAlias(tokens, next, seen) : t;
}

/** The type of a token, an alias taking its target's. Untyped non-raw tokens are invalid. */
export function typeOf(tokens, t) {
  if (t.raw) return t.type ?? null;
  const a = aliasOf(t.value);
  return t.type ?? (a ? typeOf(tokens, resolveAlias(tokens, a)) : null);
}

const num = (n) => String(Math.round(n * 10000) / 10000);
const hex2 = (x) => Math.round(Math.max(0, Math.min(1, x)) * 255).toString(16).padStart(2, '0');

/** A value of a known type as CSS text. `ref` maps an alias path to its CSS (var(--x)). */
export function cssValue(value, type, ref) {
  const a = aliasOf(value);
  if (a) return ref(a);
  if (typeof value === 'string') return value;
  switch (type) {
    case 'color': {
      if (!isObj(value)) break;
      if (typeof value.hex === 'string' && (value.alpha === undefined || value.alpha === 1)) return value.hex;
      if (value.colorSpace === 'srgb' && Array.isArray(value.components)) {
        const [r, g, b] = value.components;
        return `#${hex2(r)}${hex2(g)}${hex2(b)}${value.alpha !== undefined && value.alpha !== 1 ? hex2(value.alpha) : ''}`;
      }
      // CSS has functional forms for these spaces (color() accepts only the rgb-family and xyz spaces).
      const a = value.alpha !== undefined && value.alpha !== 1 ? ` / ${num(value.alpha)}` : '';
      const c = value.components;
      if (['oklch', 'oklab', 'lab', 'lch'].includes(value.colorSpace)) return `${value.colorSpace}(${c.map(num).join(' ')}${a})`;
      if (value.colorSpace === 'hsl' || value.colorSpace === 'hwb') return `${value.colorSpace}(${num(c[0])} ${num(c[1])}% ${num(c[2])}%${a})`;
      return `color(${value.colorSpace} ${c.map(num).join(' ')}${a})`;
    }
    case 'dimension': case 'duration':
      if (isObj(value)) return `${num(value.value)}${value.unit}`;
      break;
    case 'number': case 'fontWeight':
      if (typeof value === 'number') return num(value);
      break;
    case 'cubicBezier':
      if (Array.isArray(value)) return `cubic-bezier(${value.map(num).join(', ')})`;
      break;
    case 'fontFamily':
      if (Array.isArray(value)) return value.map((f) => (/^[a-z-]+$/i.test(f) ? f : `"${f}"`)).join(', ');
      break;
    case 'shadow': {
      const one = (s) => [s.inset ? 'inset' : null, ...['offsetX', 'offsetY', 'blur', 'spread'].map((k) => cssValue(s[k], 'dimension', ref)), cssValue(s.color, 'color', ref)].filter(Boolean).join(' ');
      if (Array.isArray(value)) return value.map((s) => (aliasOf(s) ? ref(aliasOf(s)) : one(s))).join(', ');
      if (isObj(value)) return one(value);
      break;
    }
    default: break;
  }
  throw new TokenError(`no CSS form for a ${type ?? 'untyped'} value ${JSON.stringify(value)}`);
}

/** Read design/tokens: { tree, tokens (flattened base), resolver (or null) }. */
export function readTokens(dir) {
  const file = join(dir, TOKENS_FILE);
  if (!existsSync(file)) throw new TokenError(`no ${file}`);
  const tree = JSON.parse(readFileSync(file, 'utf8'));
  const rfile = join(dir, RESOLVER_FILE);
  const resolver = existsSync(rfile) ? JSON.parse(readFileSync(rfile, 'utf8')) : null;
  return { tree, tokens: flatten(tree), resolver };
}

/**
 * The modes of a resolver: [{ modifier, context, isDefault, condition, tokens (flattened inline overrides) }]. Only the
 * shape stardust writes is read: sources of a context are inline token trees; the CSS condition of each context is
 * `modifiers.<m>.$extensions["com.stardust"].conditions[<context>]` (an at-rule prefix `@media (…)` or a selector).
 */
export function modesOf(resolver) {
  if (!resolver) return [];
  if (resolver.version !== RESOLVER_VERSION) throw new TokenError(`resolver.json version must be "${RESOLVER_VERSION}"`);
  const out = [];
  for (const [name, mod] of Object.entries(resolver.modifiers ?? {})) {
    const contexts = Object.keys(mod.contexts ?? {});
    if (!contexts.length) throw new TokenError(`modifier ${name} has no contexts`);
    if (mod.default !== undefined && !contexts.includes(mod.default)) throw new TokenError(`modifier ${name}: default "${mod.default}" is not a context`);
    const conditions = mod.$extensions?.[EXT]?.conditions ?? {};
    for (const ctx of contexts) {
      const tokens = new Map();
      for (const src of mod.contexts[ctx]) {
        if (!isObj(src) || '$ref' in src) throw new TokenError(`modifier ${name}.${ctx}: stardust writes inline token sources only`);
        for (const [k, v] of flatten(src)) tokens.set(k, v);
      }
      const isDefault = ctx === (mod.default ?? contexts[0]);
      if (!isDefault && tokens.size && !conditions[ctx]) throw new TokenError(`modifier ${name}.${ctx} has tokens but no CSS condition`);
      out.push({ modifier: name, context: ctx, isDefault, condition: conditions[ctx] ?? null, tokens });
    }
  }
  return out;
}

/** The token set of the default mode: base, then every modifier's default context. */
export function defaultTokens(tokens, resolver) {
  const out = new Map(tokens);
  for (const m of modesOf(resolver)) if (m.isDefault) for (const [k, v] of m.tokens) out.set(k, { ...(out.get(k) ?? {}), ...v });
  return out;
}

function declarations(all, subset) {
  const ref = (p) => { if (!all.has(p)) throw new TokenError(`alias target ${p} does not exist`); return `var(${cssNameOf(all.get(p))})`; };
  return [...subset.values()].map((t) => {
    const base = all.get(t.path) ?? t;
    return `  ${cssNameOf(base)}: ${cssValue(t.value, typeOf(all, { ...base, ...t }), ref)};`;
  });
}

export const CSS_HEADER = '/* Generated from design/tokens by design-tokens.mjs — edit design/tokens/tokens.json, never this file. */';

/** styles/tokens.css: the default mode on :root, each other mode re-declared under its condition. */
export function tokensCss(tokens, resolver) {
  const all = defaultTokens(tokens, resolver);
  const typed = new Map([...all].filter(([, t]) => typeOf(all, t) !== 'typography'));
  for (const [p, t] of all) resolveAlias(all, aliasOf(t.value) ?? p);
  const blocks = [CSS_HEADER, `:root {\n${declarations(all, typed).join('\n')}\n}`];
  for (const m of modesOf(resolver)) {
    if (m.isDefault || !m.tokens.size) continue;
    const body = declarations(new Map([...all, ...m.tokens]), m.tokens);
    blocks.push(m.condition.startsWith('@')
      ? `${m.condition} {\n  :root {\n${body.map((l) => `  ${l}`).join('\n')}\n  }\n}`
      : `${m.condition} {\n${body.join('\n')}\n}`);
  }
  return `${blocks.join('\n\n')}\n`;
}

/**
 * Copies of the token values in a page: the first top-level `:root { … }` block of `text` gets, for each declaration
 * whose name is a token's CSS name, the value the tokens generate (default mode). Returns { text, changed: [names] }.
 */
export function syncRoot(text, tokens, resolver) {
  const generated = new Map();
  for (const m of customPropertyBlocks(tokensCss(tokens, resolver))) if (m.selector === ':root' && !m.condition) for (const [n, v] of m.decls) generated.set(n, v);
  const open = /(^|[^\w-])(:root)\s*\{/m.exec(text);
  if (!open) return { text, changed: [] };
  const start = open.index + open[0].length;
  let depth = 1; let i = start;
  while (i < text.length && depth) { if (text[i] === '{') depth += 1; else if (text[i] === '}') depth -= 1; i += 1; }
  const body = text.slice(start, i - 1);
  const changed = [];
  const next = body.replace(/(--[A-Za-z0-9_-]+)(\s*:\s*)([^;}]*?)(\s*)(;|(?=\s*$))/g, (all, name, sep, value, ws, end) => {
    if (!generated.has(name) || generated.get(name) === value.replace(/\s+/g, ' ').trim()) return all;
    changed.push(name);
    return `${name}${sep}${generated.get(name)}${ws}${end}`;
  });
  return { text: `${text.slice(0, start)}${next}${text.slice(i - 1)}`, changed };
}

// ---- Stitch front matter (default mode) ------------------------------------------------------------------------
const STITCH_GROUPS = { rounded: ['rounded', 'radius'], spacing: ['spacing', 'space'] };
const stitchKey = (path, drop) => { const parts = path.split('.'); return (drop.includes(parts[0]) && parts.length > 1 ? parts.slice(1) : parts).join('-'); };

/**
 * The Stitch 0.4.0 token keys for the default mode: colors (every colour token), typography (typography composites),
 * rounded (radius/rounded groups, px/rem/em only), spacing (spacing/space groups). Aliases resolve to values (Stitch
 * primitives may not reference each other). Returns { data, skipped: [{ path, why }] }.
 */
export function frontMatterTokens(tokens, resolver) {
  const all = defaultTokens(tokens, resolver);
  const data = { colors: {}, typography: {}, rounded: {}, spacing: {} };
  const skipped = [];
  const ref = (p) => { const t = resolveAlias(all, p); return cssValue(t.value, typeOf(all, t), ref); };
  for (const t of all.values()) {
    const type = typeOf(all, t);
    const head = t.path.split('.')[0];
    if (head === 'components') continue;
    try {
      if (type === 'color') data.colors[stitchKey(t.path, ['color', 'colors'])] = ref(t.path);
      else if (type === 'typography') {
        const v = resolveAlias(all, t.path).value;
        const ty = {};
        for (const [k, sub] of Object.entries(v)) ty[k] = cssValue(sub, { fontFamily: 'fontFamily', fontSize: 'dimension', letterSpacing: 'dimension', lineHeight: typeof sub === 'number' ? 'number' : 'dimension', fontWeight: 'fontWeight' }[k] ?? null, ref);
        if (ty.fontWeight !== undefined && /^\d+$/.test(ty.fontWeight)) ty.fontWeight = Number(ty.fontWeight);
        if (ty.lineHeight !== undefined && /^\d+(\.\d+)?$/.test(ty.lineHeight)) ty.lineHeight = Number(ty.lineHeight);
        data.typography[stitchKey(t.path, ['typography', 'type'])] = ty;
      } else for (const [key, heads] of Object.entries(STITCH_GROUPS)) {
        if (!heads.includes(head)) continue;
        const v = ref(t.path);
        if (key === 'rounded' && !/^-?\d*\.?\d+(px|rem|em)$/.test(v) && v !== '0') { skipped.push({ path: t.path, why: `${v} is not px, rem or em (Stitch 0.4.0)` }); continue; }
        data[key][stitchKey(t.path, heads)] = v;
      }
    } catch (e) { skipped.push({ path: t.path, why: e.message }); }
  }
  // Stitch `components` (style-only entries such as button-primary) come from the `components` group: one child group
  // per component, its tokens the sub-token properties; an alias to a front-matter token stays a `{group.key}` ref.
  const fmRef = (p) => {
    const target = all.get(p); const type = target && typeOf(all, target);
    if (type === 'color') return `{colors.${stitchKey(p, ['color', 'colors'])}}`;
    if (type === 'typography') return `{typography.${stitchKey(p, ['typography', 'type'])}}`;
    for (const [key, heads] of Object.entries(STITCH_GROUPS)) if (heads.includes(p.split('.')[0])) return `{${key}.${stitchKey(p, heads)}}`;
    return ref(p);
  };
  const comps = {};
  for (const t of all.values()) {
    const parts = t.path.split('.');
    if (parts[0] !== 'components' || parts.length !== 3) continue;
    const a = aliasOf(t.value);
    try { (comps[parts[1]] ??= {})[parts[2]] = a ? fmRef(a) : cssValue(t.value, typeOf(all, t), ref); } catch (e) { skipped.push({ path: t.path, why: e.message }); }
  }
  if (Object.keys(comps).length) data.components = comps;
  for (const k of Object.keys(data)) if (!Object.keys(data[k]).length) delete data[k];
  return { data, skipped };
}

/** The front-matter keys a token set generates (the rest — name, description, version, omitted — is the file's own). */
export const GENERATED_FRONT_MATTER_KEYS = ['colors', 'typography', 'rounded', 'spacing', 'components'];

/**
 * impeccable's `.impeccable/design.json` (schemaVersion 2) generated from the tokens: colorMeta (display name =
 * $description, role = $extensions role), shadows, motion (durations and easings), breakpoints (the `breakpoint`
 * group). It is impeccable's working file for its live panel; the tokens stay the origin.
 */
export function impeccableSidecar(tokens, resolver, { title = 'Design System', generatedAt = new Date().toISOString() } = {}) {
  const all = defaultTokens(tokens, resolver);
  const ref = (p) => { const t = resolveAlias(all, p); return cssValue(t.value, typeOf(all, t), ref); };
  const ext = { colorMeta: {}, typographyMeta: {}, shadows: [], motion: [], breakpoints: [] };
  for (const t of all.values()) {
    const type = typeOf(all, t); const head = t.path.split('.')[0];
    const purpose = t.description ?? undefined;
    if (head === 'components') continue;
    if (type === 'color') ext.colorMeta[stitchKey(t.path, ['color', 'colors'])] = { ...(t.role ? { role: t.role } : {}), ...(purpose ? { displayName: purpose } : {}) };
    else if (type === 'typography' && purpose) ext.typographyMeta[stitchKey(t.path, ['typography', 'type'])] = { purpose };
    else if (type === 'shadow') ext.shadows.push({ name: t.path.replace(/\./g, '-'), value: ref(t.path), ...(purpose ? { purpose } : {}) });
    else if (type === 'duration' || type === 'cubicBezier' || type === 'transition') ext.motion.push({ name: t.path.replace(/\./g, '-'), value: ref(t.path), ...(purpose ? { purpose } : {}) });
    else if (['breakpoint', 'breakpoints'].includes(head)) ext.breakpoints.push({ name: stitchKey(t.path, ['breakpoint', 'breakpoints']), value: ref(t.path) });
  }
  return { schemaVersion: 2, generatedAt, title, generatedFrom: 'design/tokens (design-tokens.mjs sidecar)', extensions: ext };
}

// ---- the reverse reader: CSS custom properties → tokens ---------------------------------------------------------
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, '');

// The selector or at-rule prelude before a `{`: whatever follows the last top-level `;` (a statement at-rule such as
// `@import url("a;b.css");` ends there), quotes and parentheses respected.
function lastStatement(prefix) {
  let start = 0; let depth = 0; let quote = null;
  for (let k = 0; k < prefix.length; k += 1) {
    const ch = prefix[k];
    if (quote) { if (ch === '\\') k += 1; else if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '(') depth += 1;
    else if (ch === ')') depth = Math.max(0, depth - 1);
    else if (ch === ';' && depth === 0) start = k + 1;
  }
  return prefix.slice(start);
}

/** Custom-property blocks of a stylesheet: [{ condition, selector, decls: [[name, value]] }]. :root and class rules. */
export function customPropertyBlocks(css) {
  const src = stripComments(css);
  const out = [];
  const walk = (text, atPrefix) => {
    let i = 0;
    while (i < text.length) {
      const open = text.indexOf('{', i);
      if (open < 0) break;
      const head = lastStatement(text.slice(i, open)).trim();
      let depth = 1; let j = open + 1;
      while (j < text.length && depth) { if (text[j] === '{') depth += 1; else if (text[j] === '}') depth -= 1; j += 1; }
      const body = text.slice(open + 1, j - 1);
      if (head.startsWith('@media') || head.startsWith('@supports') || head.startsWith('@layer')) walk(body, head.startsWith('@layer') ? atPrefix : head);
      else if (!head.startsWith('@')) {
        const decls = [...body.matchAll(/(--[A-Za-z0-9_-]+)\s*:\s*([^;]*?)\s*(?:;|$)/g)].map((m) => [m[1], m[2].replace(/\s+/g, ' ').trim()]);
        if (decls.length) out.push({ condition: atPrefix, selector: head.replace(/\s+/g, ' '), decls });
      }
      i = j;
    }
  };
  walk(src, null);
  return out;
}

const DIM = /^(-?\d*\.?\d+)(px|rem)$/;
const DUR = /^(-?\d*\.?\d+)(ms|s)$/;
const NUM = /^-?\d*\.?\d+$/;
const HEX = /^#([0-9a-f]{3}|[0-9a-f]{4}|[0-9a-f]{6}|[0-9a-f]{8})$/i;
const BEZ = /^cubic-bezier\(\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*,\s*([-\d.]+)\s*\)$/;
const VAR = /^var\(\s*(--[A-Za-z0-9_-]+)\s*\)$/;

/** One CSS value → a DTCG token ({ $type, $value } or a raw string token). `pathOf` maps a CSS name to a token path. */
export function tokenOf(value, pathOf) {
  let m;
  if ((m = VAR.exec(value)) && pathOf(m[1])) return { $value: `{${pathOf(m[1])}}` };
  if ((m = HEX.exec(value)) && value.length !== 5 && value.length !== 9) {
    let h = m[1].toLowerCase();
    if (h.length === 3) h = h.split('').map((c) => c + c).join('');
    return { $type: 'color', $value: { colorSpace: 'srgb', components: [0, 2, 4].map((k) => Math.round(parseInt(h.slice(k, k + 2), 16) / 255 * 10000) / 10000), hex: `#${h}` } };
  }
  if ((m = DIM.exec(value))) return { $type: 'dimension', $value: { value: Number(m[1]), unit: m[2] } };
  if ((m = DUR.exec(value))) return { $type: 'duration', $value: { value: Number(m[1]), unit: m[2] } };
  if (NUM.test(value)) return { $type: 'number', $value: Number(value) };
  if ((m = BEZ.exec(value)) && Number(m[1]) >= 0 && Number(m[1]) <= 1 && Number(m[3]) >= 0 && Number(m[3]) <= 1) return { $type: 'cubicBezier', $value: [1, 2, 3, 4].map((k) => Number(m[k])) };
  return { $value: value, $extensions: { [EXT]: { raw: true } } };
}

/** A CSS name → its token path: `--color-bg` → `color.bg` (first dash splits group and name). */
export function pathOfName(name) {
  const bare = name.replace(/^--/, '');
  const at = bare.indexOf('-');
  if (at <= 0 || at === bare.length - 1 || bare.includes('--') || bare.endsWith('-')) return { path: bare.replace(/\./g, '_'), override: true };
  return { path: `${bare.slice(0, at)}.${bare.slice(at + 1)}`, override: false };
}

const setPath = (tree, path, token) => {
  const parts = path.split('.');
  let node = tree;
  for (const p of parts.slice(0, -1)) {
    if (node[p] && '$value' in node[p]) throw new TokenError(`${path}: ${p} is both a token and a group`);
    node = node[p] ??= {};
  }
  node[parts.at(-1)] = token;
};

/**
 * Stylesheets → { tree, resolver | null, skipped }. :root declarations are the base set (the last wins); a
 * `@media (prefers-color-scheme: dark)` :root block becomes modifier `theme` (light | dark), any other at-rule :root
 * block a context of modifier `media` (kept in file order, so the CSS cascade is unchanged); a class rule
 * (`.section.<style>`, `.<class>`) becomes a context of modifier `scope` keyed by its selector. Other selectors are
 * skipped (listed), since they are not tokens.
 */
export function tokensFromCss(cssTexts) {
  const blocks = cssTexts.flatMap((c) => customPropertyBlocks(c));
  const names = new Map();
  const remember = (name) => { if (!names.has(name)) names.set(name, pathOfName(name)); return names.get(name); };
  for (const b of blocks) for (const [n] of b.decls) remember(n);
  // A path that is also a group of another (`--container` beside `--container-max`) moves under `.default`, keeping
  // its CSS name as an override.
  const all = new Set([...names.values()].map((v) => v.path));
  for (const v of names.values()) if ([...all].some((o) => o.startsWith(`${v.path}.`))) { v.path = `${v.path}.default`; v.override = true; }
  const pathOf = (name) => names.get(name)?.path ?? null;
  const mk = (name, value) => {
    const t = tokenOf(value, pathOf);
    const { override } = names.get(name);
    if (override) t.$extensions = { ...(t.$extensions ?? {}), [EXT]: { ...(t.$extensions?.[EXT] ?? {}), cssName: name } };
    return t;
  };
  const tree = {};
  const skipped = [];
  const contexts = { theme: {}, media: {}, scope: {} };
  const conditions = { theme: {}, media: {}, scope: {} };
  const slug = (c) => c.replace(/^@media\s*/, '').replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').toLowerCase();
  let lastMedia = null; const inMode = new Set();
  for (const b of blocks) {
    const isRoot = /^(:root|html)$/.test(b.selector);
    let target = null;
    if (isRoot && !b.condition) target = tree;
    else if (isRoot && /prefers-color-scheme\s*:\s*dark/.test(b.condition ?? '')) { target = contexts.theme.dark ??= {}; conditions.theme.dark = b.condition; }
    else if (isRoot && b.condition) {
      // A condition met again later is a new context, so the generated cascade keeps the source order.
      const last = lastMedia;
      let key = slug(b.condition);
      if (last?.condition !== b.condition) { let k = 2; const base = key; while (contexts.media[key]) key = `${base}-${k++}`; }
      else key = last.key;
      target = contexts.media[key] ??= {}; conditions.media[key] = b.condition; lastMedia = { condition: b.condition, key };
    }
    else if (!b.condition && /^(\.[A-Za-z0-9_-]+)+$/.test(b.selector)) { const key = b.selector.replace(/^\./, '').replace(/\./g, '-'); target = contexts.scope[key] ??= {}; conditions.scope[key] = b.selector; }
    if (!target) { skipped.push(`${b.condition ? `${b.condition} ` : ''}${b.selector} (${b.decls.length} custom properties)`); continue; }
    if (target !== tree) lastMedia = target === contexts.media[lastMedia?.key] ? lastMedia : null;
    for (const [n, v] of b.decls) {
      // A base declaration after a mode block that set the same name wins in the source but not in the generated
      // cascade (modes follow the base): name it rather than change the result silently.
      if (target === tree && inMode.has(n)) skipped.push(`order: ${n} is set on :root after a mode block that set it; the generated CSS lets the mode win`);
      if (target !== tree) inMode.add(n);
      setPath(target, pathOf(n), mk(n, v));
    }
  }
  const modifiers = {};
  if (Object.keys(contexts.theme).length) modifiers.theme = { contexts: { light: [], ...Object.fromEntries(Object.entries(contexts.theme).map(([k, v]) => [k, [v]])) }, default: 'light', $extensions: { [EXT]: { conditions: conditions.theme } } };
  // Width (or other) media blocks on :root cascade in file order; each is one context, re-declared under its condition.
  if (Object.keys(contexts.media).length) modifiers.media = { contexts: { base: [], ...Object.fromEntries(Object.entries(contexts.media).map(([k, v]) => [k, [v]])) }, default: 'base', $extensions: { [EXT]: { conditions: conditions.media } } };
  if (Object.keys(contexts.scope).length) modifiers.scope = { contexts: { none: [], ...Object.fromEntries(Object.entries(contexts.scope).map(([k, v]) => [k, [v]])) }, default: 'none', $extensions: { [EXT]: { conditions: conditions.scope } } };
  const resolver = Object.keys(modifiers).length ? {
    version: RESOLVER_VERSION,
    sets: { base: { sources: [{ $ref: TOKENS_FILE }] } },
    modifiers,
    resolutionOrder: [{ $ref: '#/sets/base' }, ...Object.keys(modifiers).map((m) => ({ $ref: `#/modifiers/${m}` }))],
  } : null;
  return { tree, resolver, skipped };
}
