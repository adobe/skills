/**
 * skills/stardust/scripts/lib/foundation.mjs — owns deriving the foundation of a site's design system as it renders: the type
 * scale (one typography token per level in use), the radii, a spacing scale, the shadows, the semantic colour roles
 * (primary, on-primary, text, background, link, with radius.primary) and the primary button, written as DTCG tokens
 * with the site's own values and named for their role, never for a selector.
 *
 * Two evidence readers feed one writer:
 *   evidenceFromCss(cssTexts)       the plain rules in force at a desktop width (1440px): h1–h6, body/p, small, a, the
 *                                   button rules; every border-radius, box-shadow, padding, margin and gap.
 *   evidenceFromCensus(computed)    extract's computed-style census (_computed-styles.json): headings and text per page
 *                                   at the widest width, buttons, links, the radius / shadow / spacing histograms and
 *                                   the palette roles of its aggregate.
 *   completeFoundation(tree, ev)    adds what the tokens lack — typography when no typography token exists, radii when
 *                                   no radius group, a spacing scale when fewer than three spacing tokens, shadows when
 *                                   none, each colour role and radius.primary when absent, components.button-primary
 *                                   when there is no components group — and aliases an existing token wherever the
 *                                   value is one (a var() reference, or an equal value no resolver context overrides),
 *                                   so the custom properties stay
 *                                   the origin. A value DTCG cannot type (clamp(), em, %) becomes its own raw token
 *                                   that the composite aliases. New CSS names avoid every name in `reserved`.
 * Used by design-tokens.mjs from-css and design-seed.mjs current. Pure.
 */
import { EXT, colorValue, cssNameOf, cssValue, flatten, fontStack, modesOf, resolveAlias, shadowValue, splitTop, styleRules, tokenOf, typeOf } from './tokens.mjs';

export const DESKTOP_WIDTH = 1440;
const STEPS = ['3xs', '2xs', 'xs', 's', 'm', 'l', 'xl', '2xl', '3xl', '4xl', '5xl'];
/** Role names for the distinct heading styles, largest first. */
export const HEADING_ROLES = ['display', 'headline', 'title', 'subtitle', 'heading-5', 'heading-6'];
/** The colour roles every writer defines (as aliases of the site's colours where one matches). */
export const COLOR_ROLES = ['primary', 'on-primary', 'text', 'background', 'link'];

const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const clean = (v) => (typeof v === 'string' ? v.replace(/\s*!important\s*$/i, '').trim() : v);
const VAR = /^var\(\s*(--[A-Za-z0-9_-]+)\s*(?:,\s*(.*))?\)$/;

/** Step names for an n-step scale, `m` at the middle: 3 → s m l, 5 → xs s m l xl. */
export function stepNames(n) {
  const start = Math.max(0, 4 - Math.floor((n - 1) / 2));
  return STEPS.slice(start, start + Math.min(n, STEPS.length));
}

/** A length as px (rem/em at 16px; the largest argument of clamp()/min()/max()); NaN when it has none. */
export function pxOf(css) {
  const v = String(css ?? '').trim();
  const m = /^(-?\d*\.?\d+)(px|rem|em)?$/.exec(v);
  if (m) return Number(m[1]) * (m[2] === 'rem' || m[2] === 'em' ? 16 : 1);
  const f = /^(clamp|min|max)\((.*)\)$/.exec(v);
  if (f) { const parts = splitTop(f[2], ',').map(pxOf).filter(Number.isFinite); return parts.length ? Math.max(...parts) : NaN; }
  return NaN;
}

/** Does a media / supports condition hold at `width` on a light-mode screen? Unknown features count as true. */
export function conditionHolds(condition, width = DESKTOP_WIDTH) {
  if (!condition) return true;
  const c = condition.toLowerCase();
  if (c.startsWith('@supports')) return true;
  if (/\bprint\b/.test(c) && !/\b(screen|all)\b/.test(c)) return false;
  if (/\bnot\b|prefers-color-scheme\s*:\s*dark|prefers-reduced-motion\s*:\s*reduce|prefers-contrast|forced-colors\s*:\s*active/.test(c)) return false;
  const len = (n, u) => Number(n) * (u === 'rem' || u === 'em' ? 16 : 1);
  for (const m of c.matchAll(/\(\s*(min|max)-width\s*:\s*([\d.]+)(px|rem|em)\s*\)/g)) {
    const w = len(m[2], m[3]);
    if (m[1] === 'min' ? width < w : width > w) return false;
  }
  for (const m of c.matchAll(/\(\s*width\s*(>=|>|<=|<)\s*([\d.]+)(px|rem|em)\s*\)/g)) {
    const w = len(m[2], m[3]);
    if (!({ '>=': width >= w, '>': width > w, '<=': width <= w, '<': width < w })[m[1]]) return false;
  }
  for (const m of c.matchAll(/\(\s*([\d.]+)(px|rem|em)\s*(<=|<|>=|>)\s*width\s*\)/g)) {
    const w = len(m[1], m[2]);
    if (!({ '<=': w <= width, '<': w < width, '>=': w >= width, '>': w > width })[m[3]]) return false;
  }
  return true;
}

// ---- evidence -----------------------------------------------------------------------------------------------------
const emptyEvidence = (source) => ({ source, vars: new Map(), type: {}, radii: [], shadows: [], spacing: [], colors: {}, button: null });
const tally = (list, value, n = 1) => { if (!value) return; const row = list.find((r) => r.value === value); if (row) row.count += n; else list.push({ value, count: n }); };
const FONT_KEYS = { 'font-family': 'fontFamily', 'font-size': 'fontSize', 'line-height': 'lineHeight', 'font-weight': 'fontWeight', 'letter-spacing': 'letterSpacing' };
const BUTTONISH = /^(?:button|a|input)?(?:\.[A-Za-z0-9_-]+)+$|^button$/;
const isButtonSelector = (s) => BUTTONISH.test(s) && (s === 'button' || /\.(?:[\w-]*[-_])?(btn|button|cta)(?:[-_][\w-]*)?(?=\.|$)/i.test(s));

/** `font: italic 700 48px/1.1 "X", sans-serif` → its longhands (style and variant dropped). */
export function fontShorthand(value) {
  const m = /^((?:(?:italic|oblique|normal|small-caps|bold|bolder|lighter|\d{3})\s+)*)(\S+?)(?:\s*\/\s*(\S+))?\s+(.+)$/i.exec(String(value).trim());
  if (!m || !/^(-?\d*\.?\d+(px|rem|em|%)|var\(.*\)|(clamp|min|max|calc)\(.*\))$/.test(m[2])) return null;
  const weight = (m[1].match(/\b(bold|\d{3})\b/i) ?? [])[1];
  return { 'font-size': m[2], ...(m[3] ? { 'line-height': m[3] } : {}), ...(weight ? { 'font-weight': weight } : {}), 'font-family': m[4] };
}

/** The foundation evidence in a site's stylesheets, at `width` (default 1440, light mode). */
export function evidenceFromCss(cssTexts, { width = DESKTOP_WIDTH } = {}) {
  const ev = emptyEvidence('css');
  const rules = [].concat(cssTexts).flatMap((c) => styleRules(c)).filter((r) => conditionHolds(r.condition, width));
  const el = {}; // level → Map(prop → value): root, p, h1…h6, small, a, button
  const set = (level, prop, value) => { (el[level] ??= new Map()).set(prop, value); };
  let buttonSelector = null;
  for (const r of rules) {
    const sels = splitTop(r.selector, ',');
    for (const [prop, raw] of r.decls) {
      const value = clean(raw);
      if (prop.startsWith('--')) { if (sels.some((s) => s === ':root' || s === 'html')) ev.vars.set(prop, value); continue; }
      if (prop === 'border-radius' && !/^(0|0px|inherit|initial|unset)$/.test(value)) tally(ev.radii, value);
      else if (prop === 'box-shadow' && !/^(none|inherit|initial|unset)$/.test(value)) tally(ev.shadows, value);
      else if (/^(padding|margin)(-(top|right|bottom|left|block|inline)(-(start|end))?)?$|^(row-|column-)?gap$/.test(prop)) for (const part of splitTop(value, ' ')) tally(ev.spacing, part);
    }
    for (const s of sels) {
      const level = /^h[1-6]$/.test(s) ? s : s === ':root' || s === 'html' || s === 'body' ? 'root' : ['p', 'small', 'a'].includes(s) ? s : isButtonSelector(s) ? 'button' : null;
      if (!level) continue;
      if (level === 'button') {
        if (!buttonSelector && r.decls.some(([p]) => p === 'background' || p === 'background-color')) buttonSelector = s;
        if (s !== buttonSelector) continue;
      }
      for (const [prop, raw] of r.decls) {
        const value = clean(raw);
        if (prop === 'font') { const f = fontShorthand(value); if (f) for (const [k, v] of Object.entries(f)) set(level, k, v); } else set(level, prop, value);
      }
    }
  }
  const pick = (level, ...props) => props.map((p) => el[level]?.get(p)).find((v) => v !== undefined);
  const bgColor = (level) => { const v = pick(level, 'background-color', 'background'); return v && (colorValue(resolveVar(ev, v)) || /^var\(/.test(v)) ? v : null; };
  const typeOfLevel = (level, base = {}) => {
    const out = { ...base };
    for (const [prop, key] of Object.entries(FONT_KEYS)) { const v = el[level]?.get(prop); if (v !== undefined && !/^(inherit|initial|unset)$/.test(v)) out[key] = v; }
    return out;
  };
  const root = typeOfLevel('root');
  const body = typeOfLevel('p', root);
  if (body.fontSize || body.fontFamily) ev.type.body = { ...body, tags: ['body'] };
  for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
    if (!el[h]?.get('font-size')) continue;
    ev.type[h] = { fontWeight: '700', ...typeOfLevel(h, { fontFamily: root.fontFamily, lineHeight: root.lineHeight }), tags: [h] };
  }
  if (el.small?.get('font-size')) ev.type.small = { ...typeOfLevel('small', { fontFamily: root.fontFamily, lineHeight: root.lineHeight }), tags: ['small'] };
  if (buttonSelector) {
    ev.type.button = { ...typeOfLevel('button', { fontFamily: root.fontFamily }), tags: ['button'] };
    ev.button = { background: bgColor('button'), color: pick('button', 'color') ?? null, radius: pick('button', 'border-radius') ?? null, padding: pick('button', 'padding') ?? null };
  }
  ev.colors = { text: pick('root', 'color') ?? null, background: bgColor('root'), link: pick('a', 'color') ?? null, primary: ev.button?.background ?? null, 'on-primary': ev.button?.background ? ev.button.color : null };
  return ev;
}

/** The foundation evidence in extract's computed-style census (`_computed-styles.json`, parsed). */
export function evidenceFromCensus(census) {
  const ev = emptyEvidence('census');
  const pages = census?.pages ?? {};
  const styles = {}; // level → [{ sig, style, count }]
  const add = (level, row, n = 1) => {
    const style = {}; for (const k of ['fontFamily', 'fontSize', 'lineHeight', 'fontWeight', 'letterSpacing']) if (row[k] && row[k] !== 'normal') style[k] = String(row[k]);
    if (!style.fontSize) return;
    const sig = JSON.stringify(style); const list = styles[level] ??= [];
    const hit = list.find((s) => s.sig === sig); if (hit) hit.count += n; else list.push({ sig, style, count: n });
  };
  const buttons = []; const links = [];
  for (const url of Object.keys(pages).sort()) {
    const widths = Object.keys(pages[url] ?? {}).map(Number).filter(Number.isFinite).sort((a, b) => b - a);
    const rec = widths.length ? pages[url][widths[0]] : null;
    if (!rec) continue;
    for (const h of rec.headings ?? []) add(h.tag, h);
    for (const t of rec.text ?? []) add('body', t);
    for (const b of rec.buttons ?? []) { add('button', b, b.count || 1); if (colorValue(b.backgroundColor)?.alpha !== 0 && colorValue(b.backgroundColor)) buttons.push(b); }
    for (const l of rec.links ?? []) tally(links, l.color, l.count || 1);
    for (const [key, list] of [['radii', ev.radii], ['shadows', ev.shadows]]) for (const row of rec[key] ?? []) tally(list, row.value, row.count || 1);
    if (Array.isArray(rec.spacing)) for (const row of rec.spacing) tally(ev.spacing, row.value, row.count || 1);
    else for (const s of [...(rec.surfaces ?? []), ...(rec.buttons ?? [])]) for (const part of splitTop(s.padding ?? '', ' ')) tally(ev.spacing, part);
  }
  for (const [level, list] of Object.entries(styles)) {
    const best = list.sort((a, b) => b.count - a.count || (a.sig < b.sig ? -1 : 1))[0];
    ev.type[level] = { ...best.style, count: list.reduce((n, s) => n + s.count, 0), tags: [level] };
  }
  const role0 = (r) => (census?.aggregate?.colors ?? []).find((c) => (c.roles ?? []).includes(r))?.hex ?? null;
  // The primary button: the most used one whose fill is not the page background (an outline-looking white button).
  const pageBg = colorValue(role0('background'))?.hex;
  const filled = buttons.filter((b) => colorValue(b.backgroundColor)?.hex !== pageBg);
  const button = (filled.length ? filled : buttons).sort((a, b) => (b.count || 1) - (a.count || 1))[0] ?? null;
  if (button) ev.button = { background: button.backgroundColor, color: button.color, radius: button.borderRadius && !/\s/.test(button.borderRadius) ? button.borderRadius : null, padding: button.padding ?? null };
  const role = (r) => (census?.aggregate?.colors ?? []).find((c) => (c.roles ?? []).includes(r))?.hex ?? null;
  const link = links.sort((a, b) => b.count - a.count)[0]?.value ?? null;
  ev.colors = { text: role('text'), background: role('background'), link: link ?? role('accent'), primary: ev.button?.background ?? role('primary'), 'on-primary': ev.button?.color ?? null };
  return ev;
}

/**
 * The evidence of the brand surface (`_brand-extraction.json`): type levels from `type` (headingFamily.sizesByLevel
 * or levels, bodyFamily), the spacing scale, the radii — in the shape the two readers above return.
 */
export function evidenceFromBrand(brand, famOf = () => null) {
  const ev = emptyEvidence('brand');
  const type = brand?.type ?? {};
  const heading = famOf('heading'); const body = famOf('body');
  for (const [lvl, level] of Object.entries(type.headingFamily?.sizesByLevel ?? type.levels ?? {})) {
    if (!/^h[1-6]$/.test(lvl) || !level) continue;
    const size = level.fontSize ?? level.size;
    ev.type[lvl] = { fontFamily: heading, fontSize: typeof size === 'number' ? `${size}px` : size, fontWeight: level.fontWeight ?? level.weight, lineHeight: level.lineHeight, letterSpacing: level.letterSpacing, tags: [lvl] };
  }
  const b = type.bodyFamily;
  if (b && typeof b === 'object' && b.sizes?.[0] !== undefined) ev.type.body = { fontFamily: body, fontSize: typeof b.sizes[0] === 'number' ? `${b.sizes[0]}px` : b.sizes[0], fontWeight: b.weights?.[0], lineHeight: b.lineHeights?.[0], letterSpacing: b.letterSpacing?.[0], tags: ['body'] };
  for (const px of Array.isArray(brand?.spacing?.scale) ? brand.spacing.scale : []) tally(ev.spacing, typeof px === 'number' ? `${px}px` : String(px));
  // Palette entries are spelled { value, role } or { hex, roles[] }; `text-primary` is the text role.
  const palette = (Array.isArray(brand?.palette) ? brand.palette : []).map((p) => ({ value: p?.value ?? p?.hex ?? p?.color, roles: [p?.role, ...(Array.isArray(p?.roles) ? p.roles : []), p?.name].filter(Boolean).map((r) => String(r).toLowerCase()) }));
  const ofRole = (r) => palette.find((p) => p.roles.some((x) => x === r || x.startsWith(`${r}-`) || x.startsWith(`${r} `)))?.value ?? null;
  const button = brand?.componentStyle?.buttons?.primary;
  if (button?.background) ev.button = { background: button.background, color: button.color ?? null, radius: button.borderRadius ?? null, padding: button.padding ?? null };
  ev.colors = { text: ofRole('text'), background: ofRole('background'), primary: ofRole('primary') ?? button?.background ?? null, link: ofRole('link'), 'on-primary': button?.color ?? null };
  return ev;
}

/** Evidence from several sources: per category, the first source that has any. */
export function mergeEvidence(...list) {
  const evs = list.filter(Boolean);
  const out = emptyEvidence(evs.map((e) => e.source).join('+'));
  for (const e of evs) for (const [k, v] of e.vars) if (!out.vars.has(k)) out.vars.set(k, v);
  out.type = evs.find((e) => Object.keys(e.type).length)?.type ?? {};
  for (const k of ['radii', 'shadows', 'spacing']) out[k] = evs.find((e) => e[k].length)?.[k] ?? [];
  // The button and the colours it carries (primary, on-primary) come from one source, so they agree.
  const withButton = evs.find((e) => e.button);
  out.button = withButton?.button ?? null;
  for (const r of COLOR_ROLES) out.colors[r] = (withButton && ['primary', 'on-primary'].includes(r) ? withButton.colors[r] : null) ?? evs.map((e) => e.colors[r]).find(Boolean) ?? null;
  return out;
}

function resolveVar(ev, value, depth = 0) {
  const m = VAR.exec(String(value ?? '').trim());
  if (!m || depth > 10) return value;
  return ev.vars.has(m[1]) ? resolveVar(ev, ev.vars.get(m[1]), depth + 1) : m[2] !== undefined ? resolveVar(ev, m[2], depth + 1) : value;
}

// ---- the writer ---------------------------------------------------------------------------------------------------
const clone = (v) => JSON.parse(JSON.stringify(v));
const WEIGHTS = { normal: 400, bold: 700 };

/**
 * Add the foundation the evidence shows and the tokens lack. Returns { tree (a new tree), added: [paths], skipped:
 * [why] }. Options: reserved — CSS custom property names a new token may not take (every name the site's CSS uses);
 * defaults — when true (CSS evidence), the browser's defaults stand in for an unstyled text and background colour;
 * resolver — the tokens' resolver.json, whose overridden tokens are never aliased by equal value.
 */
export function completeFoundation(input, ev, { reserved = new Set(), defaults = ev?.source === 'css', resolver = null } = {}) {
  const tree = clone(input ?? {});
  const added = []; const skipped = [];
  let flat = flatten(tree);
  const cssNames = new Map([...flat.values()].map((t) => [cssNameOf(t), t.path]));
  const pathTaken = (path) => { const parts = path.split('.'); return flat.has(path) || hasNode(tree, path) || parts.slice(1).some((_, i) => flat.has(parts.slice(0, i + 1).join('.'))); };
  const prefixIsToken = (path) => { const parts = path.split('.'); return parts.slice(1).some((_, i) => flat.has(parts.slice(0, i + 1).join('.'))); };
  const free = (path) => { if (prefixIsToken(path)) return path; let p = path; for (let k = 2; pathTaken(p); k += 1) p = `${path}-${k}`; return p; };
  // The path keeps its role name; a CSS name the site already uses moves the token to a free one (cssName).
  const put = (path, token) => {
    if (pathTaken(path)) return null;
    const css = `--${path.replace(/\./g, '-')}`;
    if (cssNames.has(css) || reserved.has(css)) {
      let k = 2; while (cssNames.has(`${css}-${k}`) || reserved.has(`${css}-${k}`)) k += 1;
      token.$extensions = { ...(token.$extensions ?? {}), [EXT]: { ...(token.$extensions?.[EXT] ?? {}), cssName: `${css}-${k}` } };
    }
    const parts = path.split('.'); let node = tree;
    for (const p of parts.slice(0, -1)) node = node[p] ??= {};
    node[parts.at(-1)] = token; added.push(path);
    flat = flatten(tree); cssNames.set(cssNameOf(flat.get(path)), path);
    return path;
  };
  // Tokens a resolver context overrides (dark mode, a width, a section style): an equal value in the default mode is
  // no reason to alias one, since the alias would follow the override where the site's value does not.
  const moded = new Set(modesOf(resolver).filter((m) => !m.isDefault).flatMap((m) => [...m.tokens.keys()]));
  const modeDependent = (path, seen = 0) => { const t = flat.get(path); if (!t || seen > 20) return false; if (moded.has(path)) return true; const a = /^\{([^{}]+)\}$/.exec(typeof t.value === 'string' ? t.value : ''); return a ? modeDependent(a[1], seen + 1) : false; };
  const cssOf = (path) => { try { const ref = (p) => { const t = resolveAlias(flat, p); return cssValue(t.value, typeOf(flat, t), ref); }; return ref(path); } catch { return null; } };
  const typed = (type) => [...flat.values()].filter((t) => t.path.split('.')[0] !== 'components' && typeOf(flat, t) === type);
  const same = (type, a, b) => {
    if (a == null || b == null) return false;
    if (type === 'color') { const x = colorValue(a); const y = colorValue(b); return x && y ? x.hex === y.hex && (x.alpha ?? 1) === (y.alpha ?? 1) : a.toLowerCase() === b.toLowerCase(); }
    if (type === 'fontFamily') { const x = fontStack(a); const y = fontStack(b); return x && y ? x.join(',').toLowerCase() === y.join(',').toLowerCase() : a === b; }
    if (type === 'fontFace') { const x = fontStack(a); const y = fontStack(b); return Boolean(x && y && x[0].toLowerCase() === y[0].toLowerCase()); }
    if (type === 'dimension') return a === b || (Number.isFinite(pxOf(a)) && pxOf(a) === pxOf(b) && /px$/.test(a) === /px$/.test(b));
    return a === b;
  };
  /**
   * A CSS value as `{alias}` (a var() to a token, or an equal token of `type` — for a dimension only one under the
   * `within` group heads, so a 12px gap never aliases a 12px radius), else its typed value, else null.
   */
  const refOrValue = (css, type, hint, within = null) => {
    const v = clean(css); if (v == null || v === '') return null;
    const m = VAR.exec(v);
    if (m && cssNames.has(m[1])) return `{${cssNames.get(m[1])}}`;
    const resolved = clean(resolveVar(ev, v));
    const scope = within ?? (type === 'dimension' ? [] : null);
    const candidates = typed(type).filter((t) => (!scope || scope.includes(t.path.split('.')[0])) && !modeDependent(t.path));
    // A font stack aliases the token with the same stack, else the one whose first face is the same (a replica's
    // stack adds fallback faces to the source's).
    const hit = candidates.find((t) => same(type, cssOf(t.path), resolved)) ?? (type === 'fontFamily' ? candidates.find((t) => same('fontFace', cssOf(t.path), resolved)) : null);
    if (hit) return `{${hit.path}}`;
    const t = tokenOf(resolved, () => null, hint);
    return t.$type === type || (type === 'fontWeight' && t.$type === 'number') ? t.$value : null;
  };
  const group = (preferred, alt) => (flat.has(preferred) ? alt : preferred);
  const by = (path) => flat.get(path);

  // -- colour roles: an alias of the site colour each role uses, else the value -------------------------------------
  const colorGroup = isObj(tree.colors) && !isObj(tree.color) ? 'colors' : group('color', 'colors');
  const roleValue = { ...ev.colors };
  if (defaults) { roleValue.text ??= '#000000'; roleValue.background ??= '#ffffff'; }
  const existing = (role) => [`${colorGroup}.${role}`, `color.${role}`, `colors.${role}`].find((p) => by(p));
  for (const role of ['text', 'background', 'primary', 'on-primary', 'link']) {
    const path = `${colorGroup}.${role}`;
    if (existing(role)) continue;
    let value = roleValue[role] ? refOrValue(roleValue[role], 'color') : null;
    const fallback = { primary: ['accent'], link: ['primary', 'accent'] }[role]?.map(existing).find(Boolean);
    if (value == null && !roleValue[role] && fallback) value = `{${fallback}}`;
    const ext = { $extensions: { [EXT]: { role } } };
    if (value != null) put(path, { ...(typeof value === 'string' ? {} : { $type: 'color' }), $value: value, ...ext });
    else if (roleValue[role]) put(path, { $type: 'color', $value: clean(roleValue[role]), $extensions: { [EXT]: { raw: true, role } } });
    else skipped.push(`${path}: the evidence shows no ${role} colour`);
  }

  // -- type scale --------------------------------------------------------------------------------------------------
  if (!typed('typography').length && Object.keys(ev.type).length) {
    const fontGroup = group('font', 'font-family');
    const familyRef = (css, name) => {
      const r = refOrValue(css, 'fontFamily', 'font-family');
      if (typeof r === 'string') return r;
      if (Array.isArray(r)) { const p = put(free(`${fontGroup}.${name}`), { $type: 'fontFamily', $value: r }); return p ? `{${p}}` : null; }
      return null;
    };
    const sub = (css, type, rawGroup, role, hint) => {
      const r = refOrValue(css, type, hint);
      if (r != null) return r;
      const v = clean(resolveVar(ev, css));
      if (v == null || v === '' || /^(normal|inherit|initial|unset)$/.test(v)) return null;
      const p = put(free(`${rawGroup}.${role}`), { $type: 'dimension', $value: v, $extensions: { [EXT]: { raw: true } } });
      return p ? `{${p}}` : null;
    };
    const composite = (style, role, familyName) => {
      const v = {};
      if (style.fontFamily) { const f = familyRef(style.fontFamily, familyName); if (f) v.fontFamily = f; }
      if (style.fontSize) { const s = sub(style.fontSize, 'dimension', 'font-size', role); if (s) v.fontSize = s; }
      if (style.fontWeight !== undefined) {
        const w = WEIGHTS[String(style.fontWeight).toLowerCase()] ?? (/^\d{3}$/.test(String(style.fontWeight)) ? Number(style.fontWeight) : refOrValue(String(style.fontWeight), 'fontWeight', 'font-weight'));
        if (w != null) v.fontWeight = w;
      }
      if (style.lineHeight !== undefined && style.lineHeight !== 'normal') {
        const lh = String(clean(resolveVar(ev, style.lineHeight)));
        const size = pxOf(clean(resolveVar(ev, style.fontSize)));
        // A computed px line height over a px size is the ratio the CSS most likely wrote (57.6px / 48px → 1.2).
        const ratio = Math.round(pxOf(lh) / size * 100) / 100;
        if (/^\d*\.?\d+$/.test(lh)) v.lineHeight = Number(lh);
        else if (/px$/.test(lh) && /px$/.test(String(clean(resolveVar(ev, style.fontSize)))) && size > 0 && Math.abs(ratio * size - pxOf(lh)) < 0.05) v.lineHeight = ratio;
        else { const s = sub(style.lineHeight, 'dimension', 'line-height', role); if (s) v.lineHeight = s; }
      }
      if (style.letterSpacing !== undefined && !/^(normal|0|0px)$/.test(String(style.letterSpacing))) { const s = sub(style.letterSpacing, 'dimension', 'letter-spacing', role); if (s) v.letterSpacing = s; }
      return v;
    };
    const sizeOf = (s) => pxOf(clean(resolveVar(ev, s.fontSize)));
    const headings = []; // distinct heading styles, largest first
    for (const h of ['h1', 'h2', 'h3', 'h4', 'h5', 'h6']) {
      const s = ev.type[h]; if (!s?.fontSize) continue;
      const sig = JSON.stringify(['fontFamily', 'fontSize', 'lineHeight', 'fontWeight', 'letterSpacing'].map((k) => s[k] ?? null));
      const hit = headings.find((x) => x.sig === sig);
      if (hit) { hit.tags.push(h); hit.count += s.count ?? 0; } else headings.push({ sig, style: s, tags: [h], count: s.count ?? 0 });
    }
    headings.sort((a, b) => (sizeOf(b.style) || 0) - (sizeOf(a.style) || 0));
    const levels = headings.map((h, i) => ({ role: HEADING_ROLES[i] ?? `heading-${i + 1}`, style: h.style, tags: h.tags, count: h.count, family: 'heading' }));
    const body = ev.type.body;
    if (body?.fontSize) levels.push({ role: 'body', style: body, tags: ['body text'], count: body.count ?? 0, family: 'body' });
    const small = ev.type.small;
    if (small?.fontSize && (!body?.fontSize || sizeOf(small) < sizeOf(body))) levels.push({ role: 'caption', style: small, tags: ['small text'], count: small.count ?? 0, family: 'body' });
    const label = ev.type.button;
    if (label?.fontSize) levels.push({ role: 'label', style: label, tags: ['buttons'], count: label.count ?? 0, family: 'label' });
    const tGroup = group('typography', 'type');
    for (const l of levels) {
      const familyName = l.family === 'heading' && body?.fontFamily && same('fontFamily', clean(resolveVar(ev, l.style.fontFamily)), clean(resolveVar(ev, body.fontFamily))) ? 'body' : l.family === 'label' && body?.fontFamily && same('fontFamily', clean(resolveVar(ev, l.style.fontFamily)), clean(resolveVar(ev, body.fontFamily))) ? 'body' : l.family;
      const value = composite(l.style, l.role, familyName);
      if (!value.fontSize) { skipped.push(`${tGroup}.${l.role}: no font size`); continue; }
      put(free(`${tGroup}.${l.role}`), { $type: 'typography', $value: value, $description: `${l.tags.join(', ')}${l.count ? ` (${l.count} seen)` : ''}` });
    }
  }

  // -- radii and radius.primary ------------------------------------------------------------------------------------
  // a site token named just `radius` (--radius) leaves the group name to `rounded`
  const radiusHead = ['radius', 'rounded'].find((g) => isObj(tree[g]) && !('$value' in tree[g])) ?? (flat.has('radius') ? 'rounded' : 'radius');
  const single = (rows) => rows.map((r) => ({ ...r, css: clean(resolveVar(ev, r.value)) })).filter((r) => r.css && splitTop(r.css, ' ').length === 1 && splitTop(r.css, '/').length === 1);
  const radii = single(ev.radii);
  const merged = [];
  for (const r of radii) { const hit = merged.find((m) => same('dimension', m.css, r.css)); if (hit) hit.count += r.count; else merged.push({ ...r }); }
  const isPill = (r) => pxOf(r.css) >= 999 || r.css === '50%';
  // A radius scale exists when a px/rem radius token does (a lone 50% or clamp() radius is no scale).
  const hasRadius = [...flat.values()].some((t) => ['radius', 'rounded'].includes(t.path.split('.')[0]) && /^-?\d*\.?\d+(px|rem)$/.test(cssOf(t.path) ?? ''));
  if (!hasRadius && merged.length) {
    const steps = merged.filter((r) => !isPill(r)).sort((a, b) => b.count - a.count).slice(0, 5).sort((a, b) => pxOf(a.css) - pxOf(b.css));
    const names = stepNames(steps.length);
    steps.forEach((r, i) => { r.path = put(free(`${radiusHead}.${names[i]}`), radiusToken(r, refOrValue)); });
    const pill = merged.filter(isPill).sort((a, b) => b.count - a.count)[0];
    if (pill) pill.path = put(free(`${radiusHead}.full`), radiusToken(pill, refOrValue));
  }
  if (!by(`${radiusHead}.primary`) && !by('rounded.primary') && !by('radius.primary')) {
    const top = merged.filter((r) => !isPill(r)).sort((a, b) => b.count - a.count)[0];
    const target = top && (top.path ?? [...flat.values()].find((t) => ['radius', 'rounded'].includes(t.path.split('.')[0]) && same('dimension', cssOf(t.path), top.css))?.path);
    const fallback = [...flat.values()].find((t) => ['radius', 'rounded'].includes(t.path.split('.')[0]) && typeOf(flat, t) === 'dimension' && pxOf(cssOf(t.path)) < 999)?.path;
    if (target || fallback) put(`${radiusHead}.primary`, { $value: `{${target ?? fallback}}`, $description: 'the most used corner radius' });
    else skipped.push(`${radiusHead}.primary: no corner radius in use`);
  }

  // -- spacing scale ----------------------------------------------------------------------------------------------
  const spaceHead = ['spacing', 'space'].find((g) => isObj(tree[g]) && !('$value' in tree[g])) ?? (flat.has('spacing') ? 'space' : 'spacing');
  const spaceCount = [...flat.values()].filter((t) => ['spacing', 'space'].includes(t.path.split('.')[0])).length;
  if (spaceCount < 3 && ev.spacing.length) {
    const rows = [];
    for (const r of ev.spacing) {
      const css = clean(resolveVar(ev, r.value));
      if (!/^\d*\.?\d+(px|rem)$/.test(css ?? '') || pxOf(css) < 2 || pxOf(css) > 256) continue;
      const hit = rows.find((x) => pxOf(x.css) === pxOf(css)); if (hit) hit.count += r.count; else rows.push({ ...r, css });
    }
    const common = rows.filter((r) => r.count >= 2);
    const steps = (common.length >= 3 ? common : rows).sort((a, b) => b.count - a.count || pxOf(a.css) - pxOf(b.css)).slice(0, 8).sort((a, b) => pxOf(a.css) - pxOf(b.css));
    const names = stepNames(steps.length);
    steps.forEach((r, i) => {
      const v = refOrValue(r.value, 'dimension', null, ['spacing', 'space']) ?? refOrValue(r.css, 'dimension', null, ['spacing', 'space']);
      if (v != null) put(free(`${spaceHead}.${names[i]}`), { ...(typeof v === 'string' ? {} : { $type: 'dimension' }), $value: v, ...uses(r.count) });
    });
  }

  // -- shadows ---------------------------------------------------------------------------------------------------
  if (!typed('shadow').length && ev.shadows.length) {
    const rows = ev.shadows.map((r) => ({ ...r, css: clean(resolveVar(ev, r.value)) })).sort((a, b) => b.count - a.count).slice(0, 4);
    const blur = (r) => { const s = shadowValue(r.css, { hinted: true }); const first = Array.isArray(s) ? s[0] : s; return first ? pxOf(cssValue(first.blur, 'dimension', () => '')) : 0; };
    rows.sort((a, b) => blur(a) - blur(b));
    const names = stepNames(rows.length);
    const shadowGroup = group('shadow', 'shadows');
    rows.forEach((r, i) => {
      const m = VAR.exec(r.value);
      const s = m && cssNames.has(m[1]) ? `{${cssNames.get(m[1])}}` : shadowValue(r.css, { hinted: true });
      put(free(`${shadowGroup}.${names[i]}`), s ? { ...(typeof s === 'string' ? {} : { $type: 'shadow' }), $value: s, ...uses(r.count) } : { $type: 'shadow', $value: r.css, $extensions: { [EXT]: { raw: true } }, ...uses(r.count) });
    });
  }

  // -- the primary button ----------------------------------------------------------------------------------------
  if (!isObj(tree.components) && ev.button?.background) {
    const c = {};
    const color = (css, role) => { const p = `${colorGroup}.${role}`; const t = by(p); return t && !modeDependent(p) && same('color', cssOf(p), clean(resolveVar(ev, css))) ? `{${p}}` : refOrValue(css, 'color'); };
    const bg = color(ev.button.background, 'primary'); if (bg) c.backgroundColor = { ...(typeof bg === 'string' ? {} : { $type: 'color' }), $value: bg };
    const fg = ev.button.color && color(ev.button.color, 'on-primary'); if (fg) c.textColor = { ...(typeof fg === 'string' ? {} : { $type: 'color' }), $value: fg };
    if (ev.button.radius) {
      const css = clean(resolveVar(ev, ev.button.radius));
      const hit = [...flat.values()].find((t) => ['radius', 'rounded'].includes(t.path.split('.')[0]) && same('dimension', cssOf(t.path), css));
      const r = hit ? `{${hit.path}}` : refOrValue(ev.button.radius, 'dimension', null, ['radius', 'rounded']);
      if (r) c.rounded = { ...(typeof r === 'string' ? {} : { $type: 'dimension' }), $value: r };
    }
    if (ev.button.padding) {
      const css = clean(resolveVar(ev, ev.button.padding));
      const t = tokenOf(css, () => null);
      c.padding = t.$type === 'dimension' ? t : { $type: 'dimension', $value: css, $extensions: { [EXT]: { raw: true } } };
    }
    if (Object.keys(c).length) { tree.components = { 'button-primary': c }; added.push('components.button-primary'); }
  }
  return { tree, added, skipped };
}

const uses = (n) => (n > 1 ? { $description: `${n} uses` } : {});

function radiusToken(r, refOrValue) {
  const v = refOrValue(r.value, 'dimension', null, ['radius', 'rounded']) ?? refOrValue(r.css, 'dimension', null, ['radius', 'rounded']);
  if (v != null) return { ...(typeof v === 'string' ? {} : { $type: 'dimension' }), $value: v, ...uses(r.count) };
  return { $type: 'dimension', $value: r.css, $extensions: { [EXT]: { raw: true } }, ...uses(r.count) };
}

function hasNode(tree, path) {
  let node = tree;
  for (const p of path.split('.')) { if (!isObj(node) || !(p in node)) return false; node = node[p]; }
  return true;
}

/** Every custom property name a stylesheet declares or references (the names a new token may not take). */
export function cssNamesIn(cssTexts) {
  const out = new Set();
  for (const c of [].concat(cssTexts)) for (const m of String(c).matchAll(/--[A-Za-z0-9_-]+/g)) out.add(m[0]);
  return out;
}
