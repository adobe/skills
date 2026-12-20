// skills/reskin/scripts/figma/design.mjs — the descriptive design context direct reads when designSource
// is stamped: canon-source/design/ (DESIGN.md, tokens/tokens.json, context.json) and
// canon-source/_brand-extraction.json, in the shapes extract writes. Mechanical parts come from the
// foundation and the curated donor tokens: the tokens are the origin and the DESIGN.md front matter is
// generated from them (the master skill's lib/tokens.mjs, as design-tokens.mjs does); prose comes only
// from curation-rules.json#design, and is left as a visible placeholder when absent, never invented.
// Figma has no breakpoints model (cap-probe measures the rendered page later). Pure and deterministic.
import { existsSync } from 'node:fs';
import { mdProvenance, provenance } from './io.mjs';

// The master skill's tokens library and YAML writer, in the plugin tree or the project copy.
const LIB = ['../../../stardust/scripts/lib/', '../../stardust/lib/'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(new URL('tokens.mjs', u)));
if (!LIB) throw new Error('reskin figma: the master skill\'s scripts/lib/ not found (looked in ../../../stardust/scripts/lib/ and ../../stardust/lib/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).');
const { EXT, flatten, frontMatterTokens, tokenOf } = await import(new URL('tokens.mjs', LIB).href);
const { toYaml } = await import(new URL('design-files.mjs', LIB).href);

const NOTE = 'DESCRIPTIVE capture of a Figma design system (REST), not browser-rendered';
const PLACEHOLDER = '_(not authored: add design.narrative to curation-rules.json)_';
const BUTTON_CSS = [['background', 'background'], ['color', 'color'], ['fontFamily', 'font-family'], ['fontSize', 'font-size'], ['fontWeight', 'font-weight'], ['lineHeight', 'line-height'], ['letterSpacing', 'letter-spacing'], ['borderRadius', 'border-radius'], ['padding', 'padding'], ['border', 'border'], ['boxShadow', 'box-shadow']];

const q = (s) => JSON.stringify(String(s));
const num = (s) => (/^-?\d+(\.\d+)?$/.test(String(s)) ? String(Number(s)) : q(s));
const uniq = (xs) => [...new Set(xs)];

function paletteRoles(donorTokens) {
  const byValue = new Map();
  for (const [role, value] of Object.entries(donorTokens.palette || {})) {
    if (typeof value !== 'string') continue;
    byValue.set(value, [...(byValue.get(value) || []), role]);
  }
  return byValue;
}

function radiusMotifs(foundation) {
  const ranked = Object.values(foundation.radii || {}).map((r, i) => ({ r, i })).sort((a, b) => b.r.count - a.r.count || a.i - b.i).map(({ r }) => r);
  const pill = ranked.find((r) => parseFloat(r.value) >= 999);
  const rest = ranked.filter((r) => r !== pill);
  return { primary: rest[0]?.value ?? null, secondary: rest[1]?.value ?? null, pill: pill?.value ?? null };
}

function gradients(moduleCandidates) {
  return moduleCandidates.frames.flatMap((f) => f.sections
    .filter((s) => s.backgroundKind?.startsWith('GRADIENT'))
    .map((s) => ({ value: s.backgroundKind, uses: `${s.name} (${f.slug}, node ${s.node})` })));
}

function narrativeOf(rules) {
  const n = rules.design?.narrative || {};
  const list = (x) => (Array.isArray(x) ? x.filter((s) => typeof s === 'string') : []);
  return {
    northStar: typeof n.northStar === 'string' ? n.northStar : '',
    overview: typeof n.overview === 'string' ? n.overview : '',
    keyCharacteristics: list(n.keyCharacteristics),
    rules: (Array.isArray(n.rules) ? n.rules : []).map((r, i) => (typeof r === 'string'
      ? { name: `Rule ${i + 1}`, body: r, section: 'Overview' }
      : { name: r?.name ?? `Rule ${i + 1}`, body: r?.body ?? '', section: r?.section ?? 'Overview' })),
    dos: list(n.dos),
    donts: list(n.donts),
  };
}

export function buildDesign({ foundation, moduleCandidates, rules, manifest, donorTokens, dir = 'stardust' }) {
  const design = rules.design || {};
  const displayName = design.displayName || 'Figma donor';
  const roles = paletteRoles(donorTokens);
  const colorNames = design.colorNames || {};
  const typo = donorTokens.type || {};
  const purposes = design.typography || {};
  const buttons = donorTokens.buttons || {};
  const narrative = narrativeOf(rules);
  const readArtifacts = [`${dir}/reskin/curation-rules.json`, `${dir}/reskin/donor-tokens.json`, `${dir}/canon-source/foundation/`];

  // ---- tokens (the origin) ---------------------------------------------------------------------
  const ext = (extra) => ({ $extensions: { [EXT]: extra } });
  const value = (v, type) => { const t = tokenOf(String(v), () => null); return t.$type === type ? t : { $type: type, $value: String(v), ...ext({ raw: true }) }; };
  const tokens = { color: {} };
  const colorKeyOf = new Map();
  for (const [key, c] of Object.entries(foundation.colors || {})) {
    const role = (roles.get(c.value) || ['unassigned']).join(', ');
    tokens.color[key] = { ...value(c.hex, 'color'), $description: colorNames[key] || c.styles?.[0] || key };
    tokens.color[key].$extensions = { [EXT]: { ...(tokens.color[key].$extensions?.[EXT] ?? {}), role } };
    colorKeyOf.set(c.value, key);
  }
  for (const [name, t] of [['display', typo.display], ['headline', typo.h2], ['title', typo.h3], ['body', typo.body]]) {
    if (!t) continue;
    const v = {};
    if (t.fontFamily) { const f = tokenOf(String(t.fontFamily), () => null, 'font-family'); v.fontFamily = f.$type === 'fontFamily' ? f.$value : t.fontFamily; }
    if (t.fontSize) v.fontSize = value(t.fontSize, 'dimension').$value;
    if (t.fontWeight) v.fontWeight = /^\d+$/.test(String(t.fontWeight)) ? Number(t.fontWeight) : t.fontWeight;
    if (t.lineHeight) v.lineHeight = /^-?\d+(\.\d+)?$/.test(String(t.lineHeight)) ? Number(t.lineHeight) : value(t.lineHeight, 'dimension').$value;
    (tokens.typography ??= {})[name] = { $type: 'typography', $value: v, ...(purposes[name === 'display' ? 'display' : name] ? { $description: purposes[name === 'display' ? 'display' : name] } : {}) };
  }
  for (const [k, v] of Object.entries(donorTokens.radii || {})) (tokens.radius ??= {})[k] = value(v, 'dimension');
  if (donorTokens.layout?.sectionPaddingY) (tokens.spacing ??= {}).section = value(donorTokens.layout.sectionPaddingY, 'dimension');
  if (donorTokens.layout?.containerMaxWidth) (tokens.spacing ??= {}).container = value(donorTokens.layout.containerMaxWidth, 'dimension');
  for (const [name, v] of Object.entries(donorTokens.shadows || {})) { const t = tokenOf(String(v), () => null, 'shadow'); (tokens.shadow ??= {})[name] = t.$type === 'shadow' ? t : { $type: 'shadow', $value: String(v), ...ext({ raw: true }) }; }
  const ref = (v) => (colorKeyOf.has(v) ? { $value: `{color.${colorKeyOf.get(v)}}` } : value(v, 'color'));
  const comp = (name, src, map) => {
    const c = {};
    for (const [from, to, type] of map) if (src[from]) c[to] = type === 'color' ? ref(src[from]) : value(src[from], 'dimension');
    if (Object.keys(c).length) (tokens.components ??= {})[name] = c;
  };
  for (const [k, b] of Object.entries(buttons)) if (b && typeof b === 'object') comp(`button-${k}`, b, [['background', 'backgroundColor', 'color'], ['color', 'textColor', 'color'], ['borderRadius', 'rounded'], ['padding', 'padding'], ['height', 'height']]);
  for (const [k, c] of Object.entries(donorTokens.cards || {})) if (c && typeof c === 'object') comp(`card-${k}`, c, [['background', 'backgroundColor', 'color'], ['titleColor', 'textColor', 'color'], ['borderRadius', 'rounded'], ['padding', 'padding']]);
  if (!Object.keys(tokens.color).length) delete tokens.color;
  const context = { $schema: 'https://stardust/schema/context/1', schemaVersion: 1, pageTypes: [] };

  // ---- DESIGN.md: the front matter generated from the tokens, then the prose ----------------------
  const { data } = frontMatterTokens(flatten(tokens), null);
  const fm = ['---', toYaml({ name: displayName, description: design.description || `Design system captured from Figma (file version ${manifest.version})`, ...data }), '---'];
  const shadows = Object.entries(donorTokens.shadows || {}).map(([name, v]) => ({ name, value: v }));
  const colorMeta = Object.fromEntries(Object.entries(foundation.colors || {}).map(([key, c]) => [key, { displayName: colorNames[key] || c.styles?.[0] || key, canonical: c.hex, role: (roles.get(c.value) || ['unassigned']).join(', ') }]));

  const bullets = (xs, fmt = (x) => x) => (xs.length ? xs.map((x) => `- ${fmt(x)}`) : [PLACEHOLDER]);
  const hierarchy = [['Display', typo.display, purposes.display], ['Headline', typo.h2, ''], ['Title', typo.h3, ''], ['Body', typo.body, purposes.body]]
    .filter(([, t]) => t)
    .map(([n, t, p]) => `- **${n}** (${[t.fontWeight, t.fontSize, t.lineHeight].filter(Boolean).join(', ')})${p ? `: ${p}` : ''}.`);
  const buttonLine = (label, b) => (b ? `- **${label}:** ${BUTTON_CSS.filter(([k]) => typeof b[k] === 'string').map(([k, prop]) => `${prop} ${b[k]}`).join(', ')}.` : null);
  const md = [
    ...fm,
    '',
    mdProvenance(provenance({ at: manifest.capturedAt, readArtifacts, note: NOTE })),
    '',
    `# Design System: ${displayName}`,
    '',
    '## 1. Overview',
    '',
    narrative.northStar ? `**Creative North Star: "${narrative.northStar}"**` : PLACEHOLDER,
    '',
    narrative.overview || PLACEHOLDER,
    '',
    '**Key Characteristics:**',
    ...bullets(narrative.keyCharacteristics),
    ...narrative.rules.flatMap((r) => ['', `**${r.name}.** ${r.body}`]),
    '',
    '## 2. Colors',
    '',
    ...Object.entries(colorMeta).map(([, c]) => `- **${c.displayName}** (${c.canonical}): ${c.role}.`),
    '',
    '## 3. Typography',
    '',
    `**Display Font:** ${typo.display?.fontFamily || typo.family || '—'}`,
    `**Body Font:** ${typo.body?.fontFamily || typo.family || '—'}`,
    '',
    `${typo.familyNote ? `${typo.familyNote[0].toUpperCase()}${typo.familyNote.slice(1)}.` : ''}`,
    '',
    '### Hierarchy',
    ...(hierarchy.length ? hierarchy : ['- (no type roles mapped)']),
    '',
    '## 4. Elevation',
    '',
    ...(shadows.length ? shadows.map((s) => `- **${s.name}:** \`box-shadow: ${s.value}\``) : ['Flat: no shadows captured.']),
    '',
    '## 5. Components',
    '',
    '### Buttons',
    ...[buttonLine('Primary', buttons.primary), buttonLine('Secondary', buttons.secondary)].filter(Boolean),
    '',
    "## 6. Do's and Don'ts",
    '',
    '### Do:',
    ...bullets(narrative.dos, (d) => `**Do** ${d}`),
    '',
    "### Don't:",
    ...bullets(narrative.donts, (d) => `**Don't** ${d}`),
    '',
  ].join('\n');

  return { tokens, context, designMd: md };
}

export function buildBrandExtraction({ foundation, moduleCandidates, rules, resolvedModules = [], manifest, donorTokens, donorUrl, dir = 'stardust' }) {
  const roles = paletteRoles(donorTokens);
  const palette = Object.values(foundation.colors || {}).map((c) => ({
    role: (roles.get(c.value) || ['unassigned']).join(', '),
    value: c.hex,
    occurrences: c.count,
    sourceSelectors: [],
    sources: c.nodes,
    usedAs: [['fill', 'background'], ['text', 'text'], ['stroke', 'border']].filter(([k]) => c.usage?.[k] > 0).map(([, v]) => v),
  }));

  const typoRecords = Object.values(foundation.typography || {});
  const recordOf = (path) => {
    const from = rules.roles?.[path]?.from;
    return typeof from === 'string' && from.startsWith('typography/') ? foundation.typography?.[from.slice('typography/'.length)] : null;
  };
  const largest = [...typoRecords].sort((a, b) => b.figma.fontSize - a.figma.fontSize)[0];
  const commonest = [...typoRecords].sort((a, b) => b.count - a.count)[0];
  const family = (rec, stack) => {
    if (!rec) return null;
    const name = rec.figma.fontFamily;
    const same = typoRecords.filter((r) => r.figma.fontFamily === name).sort((a, b) => b.figma.fontSize - a.figma.fontSize);
    return {
      name,
      stack: stack || name,
      weights: uniq(same.map((r) => r.figma.fontWeight)).sort((a, b) => a - b),
      sizes: uniq(same.map((r) => r.value.fontSize)),
      lineHeights: uniq(same.filter((r) => typeof r.figma.lineHeightPx === 'number').map((r) => Math.round((r.figma.lineHeightPx / r.figma.fontSize) * 1000) / 1000)),
      letterSpacing: uniq(same.map((r) => r.value.letterSpacing)),
      sourceSelectors: [],
    };
  };
  const typo = donorTokens.type || {};
  const headRec = recordOf('type.display') || largest;
  const bodyRec = recordOf('type.body') || recordOf('type.family') || commonest;

  return {
    _provenance: provenance({ at: manifest.capturedAt, readArtifacts: [`${dir}/canon-source/foundation/`, `${dir}/reskin/donor-tokens.json`, `${dir}/reskin/curation-rules.json`], note: NOTE }),
    site: null,
    origins: [{ origin: donorUrl, role: 'design-source', pagesCaptured: moduleCandidates.frames.length, contributedSignals: ['palette', 'type', 'motifs'] }],
    logo: null,
    palette,
    type: {
      headingFamily: family(headRec, typo.display?.fontFamily),
      bodyFamily: family(bodyRec, typo.body?.fontFamily || typo.family),
      monoFamily: null,
      scaleRatio: null,
      scaleAudit: null,
      loadStrategy: null,
      files: [],
    },
    spacing: null,
    motifs: {
      borderRadius: radiusMotifs(foundation),
      shadows: Object.entries(donorTokens.shadows || {}).map(([name, value]) => ({ value, uses: name })),
      gradients: gradients(moduleCandidates),
      patterns: resolvedModules.filter((m) => m.status === 'include').map((m) => ({ name: m.name, evidence: `canon-source/assets/screenshots/${m.slug}.png · node ${m.frame}: ${m.anatomy}` })),
    },
    componentStyle: null,
    systemComponents: [],
    iconFont: null,
    voice: null,
    voiceTable: null,
    crossPromo: null,
    register: null,
  };
}
