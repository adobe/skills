// skills/reskin/scripts/figma/templates.mjs — page templates in a Figma file and the source page types
// they fit. findTemplates walks the whole file (every canvas, nested SECTION / FRAME / GROUP containers)
// for full-page frames; bindTemplates scores each source page type against them; kindOf / slotKind put a
// Figma section and a content-model slot on one coarse kind vocabulary so the two can be compared. Pure.
//
// A template is a FRAME, COMPONENT or INSTANCE that is a full page, judged only by its shape:
//   - width ≥ 1000 (desktop) or ≤ 500 (mobile); anything between is neither;
//   - ≥ 3 visible direct children, after unwrapping up to 3 single wrapper children;
//   - the topmost child is header-like: its name or its main component's name says header / nav /
//     masthead / top bar / app bar, or it starts at the top, is ≤ 20% of the frame tall and holds a
//     logo, brand, menu or nav layer;
//   - the bottommost child is footer-like: its name or component says footer / bottom bar, or it spans
//     the frame's width and ends at its bottom.
// Desktop and mobile frames pair inside one parent container (the page for top-level frames): by name
// stem (the name without desktop / mobile / viewport-width words), else when the container holds exactly
// one of each. A lone mobile frame is not a template.
import { edsEquivalent } from './eds-map.mjs';

export const WEIGHTS = { name: 0.4, kinds: 0.3, order: 0.3 };
export const MODULE_WEIGHTS = { name: 0.2, modules: 0.4, order: 0.4 };
export const THRESHOLD = 0.5;
export const KINDS = ['hero', 'cards', 'tabs', 'accordion', 'carousel', 'form', 'media', 'quote', 'table', 'columns', 'text', 'other'];

const DESKTOP_MIN = 1000;
const MOBILE_MAX = 500;
const MAX_DEPTH = 8;
const PAGE_TYPES = new Set(['FRAME', 'COMPONENT', 'INSTANCE']);
const CONTAINERS = new Set(['SECTION', 'FRAME', 'GROUP']);
const WRAPPERS = new Set(['FRAME', 'GROUP', 'COMPONENT', 'INSTANCE']);
const HEADER = /header|\bnav(igation)?\b|navbar|masthead|top ?bar|app ?bar/i;
const FOOTER = /footer|bottom ?bar/i;
const LOGO_NAV = /logo|brand|menu|\bnav|hamburger|burger/i;

const visible = (n) => n && n.visible !== false;
const box = (n) => n?.absoluteBoundingBox || null;
const round = (x) => Math.round(x);
const r2 = (x) => Math.round(x * 100) / 100;

function mergeMaps(file, nodes) {
  const maps = { components: {}, componentSets: {} };
  for (const src of [file, ...Object.values(nodes?.nodes || {})]) {
    if (!src) continue;
    for (const k of Object.keys(maps)) for (const [id, v] of Object.entries(src[k] || {})) if (!(id in maps[k])) maps[k][id] = v;
  }
  return maps;
}

// An INSTANCE's main component: the set's name when the component is a variant, else its own.
function componentOf(n, maps) {
  if (n?.type !== 'INSTANCE' || !n.componentId) return { component: null, componentId: null, componentSetId: null };
  const comp = maps.components[n.componentId];
  const setId = comp?.componentSetId ?? null;
  return { component: (setId && maps.componentSets[setId]?.name) || comp?.name || null, componentId: n.componentId, componentSetId: setId };
}

// Layers that can be a page band; a background rectangle, a stray text or a vector is not.
const BANDS = new Set(['FRAME', 'GROUP', 'SECTION', 'COMPONENT', 'INSTANCE']);
const kidsOf = (n) => (n?.children || []).filter((c) => visible(c) && box(c) && BANDS.has(c.type));
function pageKids(frame) {
  let kids = kidsOf(frame);
  for (let i = 0; i < 3 && kids.length === 1 && WRAPPERS.has(kids[0].type) && kidsOf(kids[0]).length; i += 1) kids = kidsOf(kids[0]);
  return kids;
}
const hasLayer = (n, re, depth = 0) => depth <= 4 && (n.children || []).some((c) => visible(c) && (re.test(c.name || '') || hasLayer(c, re, depth + 1)));

function headerLike(n, fb, maps) {
  if (HEADER.test(n.name || '') || HEADER.test(componentOf(n, maps).component || '')) return true;
  const b = box(n);
  return b.y - fb.y <= Math.max(8, fb.height * 0.01) && b.height <= 0.2 * fb.height && hasLayer(n, LOGO_NAV);
}
function footerLike(n, fb, maps) {
  if (FOOTER.test(n.name || '') || FOOTER.test(componentOf(n, maps).component || '')) return true;
  const b = box(n);
  return b.width >= 0.95 * fb.width && Math.abs(b.y + b.height - (fb.y + fb.height)) <= Math.max(8, fb.height * 0.02);
}

// The visible instances a band that is not itself an instance holds, top to bottom then document order:
// descend through other nodes (as deep as hasLayer) and stop at each instance.
function innerInstances(n, maps) {
  const found = [];
  const walk = (x, depth) => {
    if (depth > 4) return;
    for (const c of x.children || []) {
      if (!visible(c)) continue;
      if (c.type === 'INSTANCE') found.push(c);
      else walk(c, depth + 1);
    }
  };
  walk(n, 0);
  return found.map((c, i) => ({ c, i, y: box(c)?.y ?? 0 })).sort((a, b) => a.y - b.y || a.i - b.i)
    .map(({ c }) => ({ node: c.id, name: c.name, ...componentOf(c, maps) }));
}

// The frame's page anatomy, or null when it is not a full page.
function anatomy(frame, maps) {
  const fb = box(frame);
  if (!PAGE_TYPES.has(frame.type) || !fb || !(fb.width >= DESKTOP_MIN || fb.width <= MOBILE_MAX)) return null;
  const kids = pageKids(frame).map((n, i) => ({ n, i, b: box(n) }));
  if (kids.length < 3) return null;
  const byTop = [...kids].sort((a, c) => a.b.y - c.b.y || a.i - c.i);
  const byBottom = [...kids].sort((a, c) => (c.b.y + c.b.height) - (a.b.y + a.b.height) || c.i - a.i);
  // A header laid over the hero shares its top (and a footer its bottom): of the bands at the edge, the
  // one that looks the part.
  const edge = (list, at, like) => list.filter((k) => Math.abs(at(k) - at(list[0])) <= 8).find((k) => like(k.n, fb, maps)) || null;
  const header = edge(byTop, (k) => k.b.y, headerLike);
  const footer = edge(byBottom, (k) => k.b.y + k.b.height, footerLike);
  if (!header || !footer || header === footer) return null;
  let middle = byTop.filter((k) => k !== header && k !== footer).map((k) => k.n);
  // One content wrapper between header and footer: its children are the sections.
  if (middle.length === 1 && middle[0].type !== 'INSTANCE' && WRAPPERS.has(middle[0].type) && kidsOf(middle[0]).length >= 2) {
    middle = kidsOf(middle[0]).map((n, i) => ({ n, i })).sort((a, c) => box(a.n).y - box(c.n).y || a.i - c.i).map((k) => k.n);
  }
  const sections = middle.map((n) => {
    const c = componentOf(n, maps);
    const k = c.component ? kindOf(c.component) : 'other';
    const inner = n.type === 'INSTANCE' ? [] : innerInstances(n, maps);
    return { node: n.id, name: n.name, component: c.component, componentId: c.componentId, componentSetId: c.componentSetId, kind: k === 'other' ? kindOf(n.name) : k, y: round(box(n).y - fb.y), height: round(box(n).height), ...(inner.length ? { inner } : {}) };
  });
  return { header: { node: header.n.id, name: header.n.name }, footer: { node: footer.n.id, name: footer.n.name }, sections };
}

const VIEWPORT_WORDS = /\b(desktop|mobile|tablet|web|dt|mb|mob|phone|ios|android|large|small|lg|sm|xs|xl|\d{3,4}(px|w)?)\b/g;
export const nameStem = (name) => String(name ?? '').toLowerCase().replace(VIEWPORT_WORDS, ' ').replace(/[^a-z0-9]+/g, ' ').trim();
const GENERIC = /^((frame|group|section|page|template|artboard|screen|layout)( \d+)?)?$/;

/**
 * findTemplates({ file, nodes, shots }) → templates in document order. file: the files depth=2 response;
 * nodes: the nodes response (full subtrees of the captured top-level nodes); shots: { <top-level node>:
 * <screenshot slug> } for rootShot. A top-level node without a nodes entry is seen only shallowly.
 */
export function findTemplates({ file, nodes, shots = {} } = {}) {
  const maps = mergeMaps(file, nodes);
  const found = [];
  for (const page of (file?.document?.children || []).filter((p) => p.type === 'CANVAS')) {
    const pageRef = { node: page.id, name: page.name };
    for (const shallow of (page.children || []).filter(visible)) {
      const root = nodes?.nodes?.[shallow.id]?.document || shallow;
      const rb = box(root);
      if (!rb) continue;
      // ancestor: the nearest enclosing node whose name has words (not "Frame 17"), name evidence for a misnamed frame.
      const visit = (n, container, ancestor, depth) => {
        if (!visible(n) || !box(n) || depth > MAX_DEPTH) return;
        const a = anatomy(n, maps);
        if (a) { found.push({ n, a, container, ancestor, page: pageRef, root, rb }); return; }
        if (!CONTAINERS.has(n.type)) return;
        const here = { node: n.id, name: n.name };
        for (const c of n.children || []) visit(c, here, nameTokens(n.name).length ? here : ancestor, depth + 1);
      };
      visit(root, null, null, 0);
    }
  }

  const view = ({ n, root, rb }) => {
    const b = box(n);
    return { node: n.id, width: round(b.width), height: round(b.height), root: root.id, ...(shots[root.id] ? { rootShot: shots[root.id] } : {}), offset: { x: round(b.x - rb.x), y: round(b.y - rb.y) } };
  };
  const groupKey = (f) => `${f.page.node}|${f.container?.node ?? ''}`;
  const groups = new Map();
  for (const f of found) { if (!groups.has(groupKey(f))) groups.set(groupKey(f), []); groups.get(groupKey(f)).push(f); }
  const mobileOf = new Map();
  for (const list of groups.values()) {
    const desktops = list.filter((f) => box(f.n).width >= DESKTOP_MIN);
    const mobiles = list.filter((f) => box(f.n).width <= MOBILE_MAX);
    const used = new Set();
    for (const d of desktops) {
      const m = mobiles.find((x) => !used.has(x) && nameStem(x.n.name) === nameStem(d.n.name));
      if (m) { used.add(m); mobileOf.set(d, m); }
    }
    if (desktops.length === 1 && mobiles.length === 1 && !mobileOf.has(desktops[0]) && !used.has(mobiles[0])) mobileOf.set(desktops[0], mobiles[0]);
  }

  return found.filter((f) => box(f.n).width >= DESKTOP_MIN).map((d) => {
    const m = mobileOf.get(d) || null;
    const generic = GENERIC.test(nameStem(d.n.name));
    return {
      id: d.n.id,
      name: d.n.name,
      label: generic && d.container ? d.container.name : d.n.name,
      page: d.page,
      container: d.container,
      ancestor: d.ancestor,
      desktop: view(d),
      mobile: m ? view(m) : null,
      header: d.a.header,
      footer: d.a.footer,
      sections: d.a.sections,
      mobileSections: m ? m.a.sections : null,
    };
  });
}

// Name → kind. Keyword patterns first (most specific first), then the EDS block deploy would give it.
const KIND_PATTERNS = [
  ['form', /contact|\bforms?\b|input|newsletter|sign ?up|subscribe|log ?in|sign ?in|enquiry|inquiry|registration/],
  ['accordion', /faq|accordion|collaps|expand|q ?(&|and|n) ?a\b|disclosure/],
  ['tabs', /\btabs?\b|tab ?(bar|group|nav)/],
  ['carousel', /carousel|slider|slideshow|slide show|gallery/],
  ['quote', /quote|testimonial|\breviews?\b/],
  ['table', /\btables?\b|comparison|data ?grid/],
  ['hero', /hero|banner|\bstage\b|jumbotron|splash|billboard/],
  ['cards', /card|teaser|tile|\bgrid\b/],
  ['columns', /column|split|two ?up|image ?(\+|and|&|-)? ?text|text ?(\+|and|&|-)? ?image|media ?text/],
  ['media', /image|video|media|photo|picture|figure|illustration|\bmap\b|embed/],
  ['text', /rich ?text|\btext\b|copy|paragraph|\bbody\b|article|content|heading|title|intro|editorial/],
];
const BLOCK_KIND = { accordion: 'accordion', cards: 'cards', hero: 'hero', tabs: 'tabs', carousel: 'carousel', form: 'form', quote: 'quote', table: 'table', columns: 'columns', video: 'media', embed: 'media' };

export function kindOf(name) {
  const s = String(name ?? '').toLowerCase().replace(/[_-]+/g, ' ');
  if (!s.trim()) return 'other';
  for (const [kind, re] of KIND_PATTERNS) if (re.test(s)) return kind;
  return BLOCK_KIND[edsEquivalent(name).block] || 'other';
}

const flatten = (stream) => (stream || []).flatMap((n) => [n, ...flatten(n.children)]);
const NON_TEXT = new Set(['text', 'other']);

/**
 * slotKind(slot, { index }) → kind of one content-model section (reference/content-model.md): a form
 * control → form; a tabs or accordion behaviour → that kind; a rootClass that names a structural kind → that kind; the
 * first slot with an h1 and an image → hero; ≥ 3 repeated same-level headings each with an image or a
 * link → cards; images only → media; any other content → text; nothing → other.
 */
export function slotKind(slot, { index } = {}) {
  const all = flatten(slot?.ordered || slot?.stream);
  if (all.some((n) => n.kind === 'formControl')) return 'form';
  if (slot?.behaviour?.tabs) return 'tabs';
  if (slot?.behaviour?.accordion) return 'accordion';
  const hint = kindOf(slot?.rootClass || '');
  if (!NON_TEXT.has(hint)) return hint;
  const first = index === 0 || (index === undefined && /^s0*1$/.test(slot?.slot || ''));
  const has = (k) => all.some((n) => n.kind === k);
  if (first && has('image') && all.some((n) => n.kind === 'heading' && n.level === 'h1')) return 'hero';
  const levels = {};
  for (const n of all) if (n.kind === 'heading' && n.level !== 'h1') levels[n.level] = (levels[n.level] || 0) + 1;
  for (const [level, count] of Object.entries(levels)) {
    if (count < 3) continue;
    const at = all.map((n, i) => (n.kind === 'heading' && n.level === level ? i : -1)).filter((i) => i >= 0);
    const items = at.filter((i, k) => all.slice(k ? at[k - 1] + 1 : 0, at[k + 1] ?? all.length).some((n) => n.kind === 'image' || n.kind === 'cta'));
    if (items.length >= 3) return 'cards';
  }
  const content = all.filter((n) => !(n.kind === 'text' && !String(n.text || '').trim()));
  if (!content.length) return 'other';
  if (content.every((n) => n.kind === 'image')) return 'media';
  return 'text';
}

// Generic web page-type vocabulary: words in one group name the same kind of page.
const SYNONYMS = [
  ['home', 'landing', 'start', 'index', 'homepage', 'front'],
  ['error', '404', '500', 'notfound', 'oops'],
  ['article', 'detail', 'resource', 'post', 'news', 'blog', 'story', 'press', 'insight'],
  ['listing', 'overview', 'list', 'category', 'hub', 'index', 'archive', 'collection'],
  ['contact', 'form', 'enquiry', 'inquiry'],
  ['search', 'results', 'result'],
  ['product', 'detail', 'pdp', 'item', 'shop'],
  ['campaign', 'promo', 'promotion', 'offer'],
  ['login', 'signin', 'account', 'register', 'signup'],
  ['about', 'company', 'team'],
  ['faq', 'help', 'support'],
];
const STOP = new Set(['page', 'pages', 'template', 'templates', 'desktop', 'mobile', 'tablet', 'web', 'dt', 'mb', 'frame', 'the', 'a', 'an', 'of', 'and', 'v', 'version', 'new', 'final', 'copy', 'default', 'layout', 'screen', 'view', 'type', 'html']);
const stem = (w) => (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') ? w.slice(0, -1) : w);
const IN_TABLE = new Set(SYNONYMS.flat());
export function nameTokens(...parts) {
  const words = parts.flat().filter(Boolean).join(' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
    .replace(/not[\s_-]*found/g, 'notfound').replace(/sign[\s_-]*(in|up)/g, 'sign$1').replace(/log[\s_-]*in/g, 'login').replace(/home[\s_-]*page/g, 'homepage')
    .split(/[^a-z0-9]+/).filter(Boolean);
  return [...new Set(words.filter((w) => !STOP.has(w) && (IN_TABLE.has(w) || !/^\d+$/.test(w))).map((w) => (IN_TABLE.has(w) ? w : stem(w))))];
}
const groupsOf = (w) => SYNONYMS.flatMap((g, i) => (g.includes(w) ? [i] : []));
const wordMatch = (a, b) => a === b || groupsOf(a).some((g) => groupsOf(b).includes(g));
const matched = (from, to) => (from.length ? from.filter((w) => to.some((x) => wordMatch(w, x))).length / from.length : 0);

// name: how much of the type word is in the template's names, averaged with how much of the template's
// names the type and its archetype's slug and path support. Its named ancestor only ever raises it.
export function nameScore({ type, words = [] }, template) {
  const t = nameTokens(type);
  const p = nameTokens(type, words);
  const score = (l) => (t.length && l.length ? (matched(t, l) + matched(l, p)) / 2 : 0);
  const own = nameTokens(template.label, template.name, template.container?.name);
  return Math.max(score(own), score(nameTokens(own, template.ancestor?.name)));
}
export function jaccard(a, b) {
  const A = new Set(a); const B = new Set(b);
  const union = new Set([...A, ...B]).size;
  return union ? [...A].filter((x) => B.has(x)).length / union : 0;
}
export function lcsRatio(a, b) {
  const n = Math.max(a.length, b.length);
  if (!n) return 0;
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) dp[i][j] = a[i - 1] === b[j - 1] ? dp[i - 1][j - 1] + 1 : Math.max(dp[i - 1][j], dp[i][j - 1]);
  return dp[a.length][b.length] / n;
}

/**
 * bindTemplates({ templates, types, threshold }) → { <type>: { template, label, score, parts, archetype,
 * basis, candidates } }. types: [{ type, archetype, slugs, sections: [kind…], modules?: [module…], path? }]
 * — archetype the slug whose content model gave sections. A type with modules (its archetype's
 * mapping.json modules) is scored MODULE_WEIGHTS · { name, modules, order } against each template's
 * modules (basis "name+modules+order"); else WEIGHTS · { name, kinds, order } (basis "name+kinds+order");
 * a type with neither (no content model) on the name alone (basis "name-only"). Below threshold →
 * template null. Ties: the higher score, then document order. Several types may share a template.
 */
export function bindTemplates({ templates = [], types = [], threshold = THRESHOLD } = {}) {
  const out = {};
  for (const t of types) {
    const kinds = t.sections || [];
    const byModules = Boolean(t.modules?.length);
    const [key, w, seq] = byModules ? ['modules', MODULE_WEIGHTS, t.modules] : ['kinds', WEIGHTS, kinds];
    const nameOnly = !seq.length;
    const words = [t.archetype ?? t.slugs?.[0], t.path].filter(Boolean);
    const scored = templates.map((tpl, i) => {
      const tk = byModules ? tpl.modules || [] : (tpl.sections || []).map((s) => s.kind);
      const parts = { name: nameScore({ type: t.type, words }, tpl), [key]: nameOnly ? 0 : jaccard(seq, tk), order: nameOnly ? 0 : lcsRatio(seq, tk) };
      const score = nameOnly ? parts.name : w.name * parts.name + w[key] * parts[key] + w.order * parts.order;
      return { tpl, i, parts, score };
    }).sort((a, b) => b.score - a.score || a.i - b.i);
    const best = scored[0];
    const bound = best && best.score >= threshold ? best : null;
    const parts = best ? { name: r2(best.parts.name), [key]: r2(best.parts[key]), order: r2(best.parts.order) } : { name: 0, [key]: 0, order: 0 };
    out[t.type] = {
      template: bound ? bound.tpl.id : null,
      label: bound ? bound.tpl.label : null,
      score: best ? r2(best.score) : 0,
      parts,
      archetype: t.archetype ?? null,
      basis: nameOnly ? 'name-only' : `name+${key}+order`,
      candidates: scored.slice(0, 3).map((s) => ({ template: s.tpl.id, label: s.tpl.label, score: r2(s.score) })),
    };
  }
  return out;
}

// Included curation-rules modules a template section can resolve to, with the names each answers to: its
// own name, its components and, from module-candidates.json, the instance or component set its frame is.
const norm = (s) => String(s ?? '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
export function moduleIndex(rules, moduleCandidates) {
  const sections = new Map();
  for (const f of moduleCandidates?.frames || []) for (const s of f.sections || []) sections.set(s.node, s);
  const sets = new Map((moduleCandidates?.componentSets || []).map((c) => [c.node, c.name]));
  return (Array.isArray(rules?.modules) ? rules.modules : []).filter((m) => m?.status === 'include' && m.id).map((m) => {
    const s = sections.get(m.frame);
    const names = [m.name, ...(m.components || []), s?.instanceOf, sets.get(m.frame)].map(norm).filter(Boolean);
    return { id: m.id, frame: m.frame, names: new Set(names) };
  });
}

// The module a template section is: the same node, then its main component or set, then a component
// name, then the section's own name. null when none answers.
export function resolveModule(section, index) {
  const tests = [
    (m) => m.frame === section.node,
    (m) => Boolean(m.frame) && (m.frame === section.componentSetId || m.frame === section.componentId),
    (m) => Boolean(section.component) && m.names.has(norm(section.component)),
    (m) => m.names.has(norm(section.name)),
  ];
  for (const t of tests) { const m = index.find(t); if (m) return m.id; }
  return null;
}

const pathOf = (p) => { if (p.path) return p.path; try { return new URL(p.url).pathname; } catch { return null; } };

// A variant matches its base: follow variantOf in the rules, then drop a letter after the number (M4b → M4).
export function baseModule(id, rules) {
  if (id == null) return null;
  const byId = new Map((Array.isArray(rules?.modules) ? rules.modules : []).map((m) => [m?.id, m]));
  let cur = String(id);
  const seen = new Set();
  while (byId.get(cur)?.variantOf && !seen.has(cur)) { seen.add(cur); cur = String(byId.get(cur).variantOf); }
  return cur.replace(/^(.*\d)[a-z]+$/, '$1');
}

// The modules a page maps to, top to bottom: its mapping.json slot module, else kind:<kind>; empty slots skipped.
export function sourceModules(model, mappingPage, rules) {
  if (!mappingPage) return [];
  const slots = mappingPage.slots || {};
  return (model?.sections || []).flatMap((s, index) => {
    const kind = slotKind(s, { index });
    if (kind === 'other') return [];
    const mod = baseModule(slots[s.slot]?.module ?? null, rules);
    return [mod ?? `kind:${kind}`];
  });
}

// The modules a template holds, top to bottom: a section's own module, else those of the instances its
// wrapper holds, else kind:<kind> (none for kind other).
export function templateModules(tpl, index, rules) {
  return (tpl?.sections || []).flatMap((s) => {
    const own = resolveModule(s, index);
    if (own) return [baseModule(own, rules)];
    const inner = (s.inner || []).map((x) => resolveModule(x, index)).filter(Boolean).map((m) => baseModule(m, rules));
    if (inner.length) return inner;
    return s.kind && s.kind !== 'other' ? [`kind:${s.kind}`] : [];
  });
}

/**
 * buildBinding({ templates, pages, models, rules, moduleCandidates, mapping, threshold }) → the body of
 * reskin/template-binding.json (no _provenance) plus notes. pages: state.json pages[]; models: { <slug>:
 * content-model.json } for the slugs that have one; mapping: reskin/mapping.json. A type's archetype is its
 * first page with a model. With curation rules and a mapping.json entry for the archetype that names a
 * module, the type binds by modules; otherwise by kinds.
 */
export function buildBinding({ templates = [], pages = [], models = {}, rules = null, moduleCandidates = null, mapping = null, threshold = THRESHOLD } = {}) {
  const byType = new Map();
  let untyped = 0;
  for (const p of pages) {
    if (!p?.type) { untyped += 1; continue; }
    if (!byType.has(p.type)) byType.set(p.type, []);
    byType.get(p.type).push(p);
  }
  const index = moduleIndex(rules, moduleCandidates);
  // Without curation rules no template section has a module, so mapping ids would never match.
  const byModules = index.length > 0;
  const types = [...byType].map(([type, list]) => {
    const arch = list.find((p) => models[p.slug]);
    const model = arch ? models[arch.slug] : null;
    const mods = byModules && arch ? sourceModules(model, mapping?.pages?.[arch.slug], rules) : [];
    return {
      type,
      archetype: arch?.slug ?? null,
      slugs: list.map((p) => p.slug),
      path: pathOf(arch || list[0]),
      sections: (model?.sections || []).map((s, i) => slotKind(s, { index: i })),
      // kind:* tokens alone would match only module-less template sections: no module named, kinds decide.
      modules: mods.some((m) => !m.startsWith('kind:')) ? mods : [],
    };
  });
  const scored = byModules ? templates.map((t) => ({ ...t, modules: templateModules(t, index, rules) })) : templates;
  const bound = bindTemplates({ templates: scored, types, threshold });
  // A wrapper with no module of its own takes those of the instances it holds: one as module, several as modules.
  const modulesOf = (s) => {
    const own = resolveModule(s, index);
    if (own) return { module: own };
    const inner = [...new Set((s.inner || []).map((x) => resolveModule(x, index)).filter(Boolean))];
    return inner.length > 1 ? { module: null, modules: inner } : { module: inner[0] ?? null };
  };
  // y and height place each section in its frame's screenshot (figma-gate page: sectionRect).
  const withModules = (list) => list && list.map((s) => ({ node: s.node, name: s.name, kind: s.kind, ...modulesOf(s), y: s.y, height: s.height }));
  const out = {};
  for (const t of templates) out[t.id] = { label: t.label, desktop: t.desktop, mobile: t.mobile, sections: withModules(t.sections), mobileSections: withModules(t.mobileSections) };
  return { threshold, weights: { modules: MODULE_WEIGHTS, kinds: WEIGHTS }, types: bound, templates: out, untyped };
}
