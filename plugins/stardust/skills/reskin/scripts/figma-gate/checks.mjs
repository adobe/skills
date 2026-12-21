// skills/reskin/scripts/figma-gate/checks.mjs — the checks file (reskin/figma-checks/<slug>.json): the agent
// pairs page selectors with Figma nodes, this module validates the pairing against the join, the box trees
// and donor-tokens.json and applies the defaults. Every problem is collected, never the first only. An entry may
// carry previewSelector, the selector of the deployed DOM (selectorFor picks it on a preview). The coverage floor
// is computed from Figma, not from the file: every text style of a root needs a type entry at that width, every image
// size of the base root (an IMAGE-filled box at least 32px a side) a width entry on an image node of that size, a module
// that documents a mobile variant needs a mobile root, a root FIXED in height in Figma a height entry at each width it is checked at
// (marked fixedHeight, tolerance at most FIXED_HEIGHT_TOL), every HORIZONTAL row of 2+ text-holding items a gapX entry
// between two of them at that root's width, and only a waiver (node or width "mobile", with a why)
// or a skip lowers it; validateChecks returns the per-section coverage that floor left. The waiver budget holds per
// file: waivers and skips excuse at most WAIVER_BUDGET_PCT% of the floor's items (text styles per root and image sizes,
// those of a waived mobile or desktop root and of a skipped section included; waiverBudget raises it), and never every
// mobile root the floor requires.
// Pure: boxes come from loadBoxes/buildBoxes (rootsNamed lists the roots to load), no I/O here.
import { findBox, hexOf, round1 } from './boxes.mjs';

export const MEASURES = ['width', 'left', 'right', 'top', 'height', 'gapX', 'gapY', 'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'];
const CONTENT_DEPENDENT = new Set(['top', 'height']);
const FIXED_HEIGHT_TOL = 8;
const PADDING = { paddingTop: 0, paddingRight: 1, paddingBottom: 2, paddingLeft: 3 };
const PIXEL_MODES = ['auto', 'fixture', 'off'];
const PX = /^-?\d+(\.\d+)?px$/;
const MAX_VARIANTS_SHOWN = 6;
export const WAIVER_BUDGET_PCT = 25;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const text = (v) => typeof v === 'string' && v.trim() !== '';
const entries = (v) => (Array.isArray(v) ? v : []);

const rootOf = (section, joined) => (text(section?.node) ? section.node : joined.node);

// The selector an entry is measured by: its previewSelector on a deployed preview (EDS blocks rebuild the markup the
// reskin page was written with), its selector otherwise. Either one is scoped to the section the join found.
export const selectorFor = (entry, regime) => (regime === 'preview' ? entry.previewSelector ?? entry.selector : entry.selector);

const HEX = /[0-9a-f]/i;

// The index of the last character of the CSS escape that starts at selector[i] (a backslash): per CSS Syntax, 1 to 6
// hex digits and one optional whitespace after them (a CRLF is one), else the one character after the backslash.
// Nothing after it ends the escape at the end of the string.
function escapeEnd(selector, i) {
  let j = i + 1;
  if (!HEX.test(selector[j] ?? '')) return j;
  for (let digits = 0; digits < 6 && HEX.test(selector[j] ?? ''); digits += 1) j += 1;
  if (selector[j] === '\r' && selector[j + 1] === '\n') j += 1;
  if (/[ \t\r\n\f]/.test(selector[j] ?? '')) j += 1;
  return j - 1;
}

// Walks a selector for its structure: `visit(char, index, depth)` is called for every character that is not part of an
// escape and not inside a quoted string, with `depth` the nesting of (…) and […] that surrounds it (a bracket itself is
// visited at the depth outside the pair it opens or closes). An escape (escapeEnd) belongs to the identifier or string it
// is in: never a combinator, comma, bracket or quote, whatever character it spells. visit returns true to stop. The one
// lexical scan selectorBranches and leavesSection share, so a quote or an escape means the same to both.
function scanSelector(selector, visit) {
  let depth = 0; let quote = null;
  for (let i = 0; i < selector.length; i += 1) {
    const c = selector[i];
    if (c === '\\') i = escapeEnd(selector, i);
    else if (quote) { if (c === quote) quote = null; }
    else if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') { if (visit(c, i, depth)) return; depth += 1; }
    else if (c === ')' || c === ']') { depth = Math.max(0, depth - 1); if (visit(c, i, depth)) return; }
    else if (visit(c, i, depth)) return;
  }
}

// The branches of a selector list: it splits at the commas that stand at the top level, none inside (…) or […] or a
// quoted string, none escaped. The pieces are not trimmed.
export function selectorBranches(selector) {
  const branches = [];
  let from = 0;
  scanSelector(selector, (c, i, depth) => {
    if (c === ',' && depth === 0) { branches.push(selector.slice(from, i)); from = i + 1; }
  });
  branches.push(selector.slice(from));
  return branches;
}

const SCOPE = /^:scope(?![\w-])/i;

// An entry's selector, written relative to its section, as a document-wide selector that matches only inside the
// section (sectionSel is the join's selector for it, free of top-level commas). Each top-level branch is scoped on
// its own: a branch that starts with :scope has the section stand for it (`:scope > .a .b`), any other is a descendant
// of the section. A comma inside :is(), :where(), :not() or an attribute value is not a branch. A blank branch stays
// blank, so a stray comma still makes an invalid selector.
export function scopeSelector(sectionSel, selector) {
  return selectorBranches(selector).map((branch) => {
    const b = branch.trim();
    if (!b) return '';
    const scope = SCOPE.exec(b);
    return scope ? `${sectionSel}${b.slice(scope[0].length)}` : `${sectionSel} ${b}`;
  }).join(', ');
}

// Why a selector cannot stay inside its section, or null: a branch that, once its :scope (if any) and the compound
// on it are set aside, begins with a sibling combinator (`:scope + p`, `:scope.x ~ p`, `+ p`) reaches the section's
// siblings. The compound ends at the first space or combinator that is outside every (…), […], quoted string and escape.
export function leavesSection(selector) {
  const reaches = (b) => {
    let end = 0;
    if (SCOPE.test(b)) {
      end = b.length;
      scanSelector(b, (c, i, depth) => {
        if (i < ':scope'.length || depth !== 0 || !/[\s>+~]/.test(c)) return false;
        end = i;
        return true;
      });
    }
    return /^\s*[+~]/.test(b.slice(end));
  };
  const branch = selectorBranches(selector).map((b) => b.trim()).find(reaches);
  return branch ? `selector "${branch}" reaches the section's siblings with a sibling combinator: scope it with a descendant, ":scope > …"` : null;
}

// The roots a checks file needs in loadBoxes: each joined module's frame (the mobile rule reads it even when the
// section's own node is a desktop instance inside it), the section's own node and every per-width root, in
// first-seen order.
export function rootsNamed(checks, join) {
  const out = new Set();
  for (const j of join?.sections ?? []) {
    if (!j.module) continue;
    const section = checks?.sections?.[j.slot];
    const root = rootOf(section, j);
    if (root) out.add(root);
    if (j.node) out.add(j.node);
    for (const node of Object.values(isObject(section?.roots) ? section.roots : {})) if (text(node)) out.add(node);
  }
  return [...out];
}

const tokenValue = (tokens, path) => path.split('.').reduce((v, k) => (isObject(v) ? v[k] : undefined), tokens);

// The text style of a TEXT box's `text`, as one key: first font family, size, weight, line height and letter
// spacing to 0.1px, colour. The six things ramp.mjs asserts (it asserts them exactly, so equal keys are one check).
export const styleKey = (t) => [String(t.fontFamily ?? '').split(',')[0].trim(), t.fontSize, t.fontWeight, round1(t.lineHeightPx), round1(t.letterSpacing), hexOf(t.color)].map((v) => v ?? '').join('|');
// size/weight/line height, then the letter spacing when it is not 0 and the colour: two styles that differ only in those
// two never print the same label.
const styleLabel = (t) => `${[t.fontSize, t.fontWeight, round1(t.lineHeightPx)].map((v) => v ?? '?').join('/')}${round1(t.letterSpacing) ? ` ls ${round1(t.letterSpacing)}` : ''}${t.color ? ` ${hexOf(t.color)}` : ''}`;
const sampleOf = (characters) => {
  const s = String(characters ?? '').replace(/\s+/g, ' ').trim();
  return s.length > 24 ? `${s.slice(0, 23)}…` : s;
};

// The text styles a root asks for → Map<styleKey, { nodes: ids in tree order, sample, label }>. A waiver on a
// container drops everything under it; one on a TEXT node waives its style, as an entry on one node covers it.
// absent: ids of module parts the slot's content does not fill; each subtree is left out, its styles kept if used elsewhere.
export function textStyles(rootBox, waived = [], absent = []) {
  const ids = new Set(waived);
  const gone = new Set(absent);
  const live = [];
  const walk = (b) => {
    if (gone.has(b.id)) return;
    if (ids.has(b.id) && !b.text) return;
    if (b.text) live.push(b);
    b.children.forEach(walk);
  };
  walk(rootBox);
  const waivedKeys = new Set(live.filter((b) => ids.has(b.id)).map((b) => styleKey(b.text)));
  const out = new Map();
  for (const b of live) {
    const key = styleKey(b.text);
    if (waivedKeys.has(key)) continue;
    if (!out.has(key)) out.set(key, { nodes: [], sample: sampleOf(b.text.characters), label: styleLabel(b.text) });
    out.get(key).nodes.push(b.id);
  }
  return out;
}

// An image node: an IMAGE-filled box at least 32px on each side (a smaller one is an icon).
export const isImageBox = (b) => b.fillKind === 'IMAGE' && b.w >= 32 && b.h >= 32;
const sizeOf = (b) => `${Math.round(b.w)}×${Math.round(b.h)}`;

// The image sizes a root asks for → Map<"w×h", { nodes: ids in tree order, name }>, waived and absent as textStyles
// takes them: a waiver on a container drops its subtree, one on an image node waives its size.
export function imageSizes(rootBox, waived = [], absent = []) {
  const ids = new Set(waived);
  const gone = new Set(absent);
  const live = [];
  const walk = (b) => {
    if (gone.has(b.id)) return;
    if (ids.has(b.id) && !isImageBox(b)) return;
    if (isImageBox(b)) live.push(b);
    b.children.forEach(walk);
  };
  walk(rootBox);
  const waivedSizes = new Set(live.filter((b) => ids.has(b.id)).map(sizeOf));
  const out = new Map();
  for (const b of live) {
    const key = sizeOf(b);
    if (waivedSizes.has(key)) continue;
    if (!out.has(key)) out.set(key, { nodes: [], name: b.name });
    out.get(key).nodes.push(b.id);
  }
  return out;
}

// The mobile variants a joined module frame documents: a COMPONENT or INSTANCE named for mobile, 320 to 480 wide
// (narrower is an icon or a swatch, not a page), each with the parent it sits in (its component set or group).
export function mobileVariants(moduleBox) {
  const found = [];
  const walk = (b) => {
    for (const c of b.children) {
      if ((c.type === 'COMPONENT' || c.type === 'INSTANCE') && /\bmobile\b/i.test(c.name) && c.w >= 320 && c.w <= 480) found.push({ id: c.id, name: c.name, w: c.w, parent: { id: b.id, name: b.name } });
      walk(c);
    }
  };
  walk(moduleBox);
  return found;
}

// The mobile variants a desktop root may be paired with: those in the same parent as it (the same component set or
// variant group) when the module frame holds several sets, else, when the box tree cannot tell them apart (the root is
// the frame itself, or sits in a parent that holds no variant), every one. → { list, apart, total }: apart says the sets
// were told apart, total how many variants the frame holds.
export function mobileCandidates(moduleBox, desktopBox) {
  const variants = mobileVariants(moduleBox);
  const parentOf = (b, id) => b.children.reduce((hit, c) => hit ?? (c.id === id ? b.id : parentOf(c, id)), null);
  const parent = desktopBox ? parentOf(moduleBox, desktopBox.id) : null;
  const same = parent ? variants.filter((v) => v.parent.id === parent) : [];
  return { list: same.length ? same : variants, apart: same.length > 0, total: variants.length };
}

// What a { width: "desktop" } waiver stands for in the module frame: its first component or instance named desktop and
// wider than 480, else the frame itself when it holds no mobile variant (a page section is the desktop), else null.
export function desktopRoot(frame) {
  const find = (b) => b.children.reduce((hit, c) => hit
    ?? (((c.type === 'COMPONENT' || c.type === 'INSTANCE') && /\bdesktop\b/i.test(c.name) && c.w > 480) ? c : find(c)), null);
  return find(frame) ?? (frame.w > 480 && mobileVariants(frame).length === 0 ? frame : null);
}

// A section's waive list, as { node, why } or { width: 'mobile', why } entries; every malformed entry is a problem.
function readWaivers(slot, list, inRoots, problems) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) { problems.push(`${slot}: waive must be a list of { node | width: "mobile" | "desktop", why }`); return []; }
  const out = [];
  list.forEach((w, i) => {
    const at = `${slot}: waive[${i}]`;
    if (!isObject(w)) { problems.push(`${at} must be { node | width: "mobile" | "desktop", why }`); return; }
    if ((w.node === undefined) === (w.width === undefined)) { problems.push(`${at} needs exactly one of node and width`); return; }
    if (!text(w.why)) problems.push(`${at} needs why`);
    if (w.node !== undefined) {
      if (!text(w.node)) problems.push(`${at}: node must be a node id`);
      else if (!inRoots(w.node)) problems.push(`${at}: ${w.node} is not inside any of the section's roots`);
      else out.push({ node: w.node, why: w.why });
    } else if (w.width !== 'mobile' && w.width !== 'desktop') problems.push(`${at}: width must be "mobile" or "desktop"`);
    else out.push({ width: w.width, why: w.why });
  });
  return out;
}

// A section's absent list, as { node, why }: module parts the slot's content does not fill, left unrendered and out
// of the floor without spending the waiver budget (content is never written for them). Every malformed entry is a problem.
function readAbsent(slot, list, inRoots, problems) {
  if (list === undefined) return [];
  if (!Array.isArray(list)) { problems.push(`${slot}: absent must be a list of { node, why }`); return []; }
  const out = [];
  list.forEach((a, i) => {
    const at = `${slot}: absent[${i}]`;
    if (!isObject(a)) { problems.push(`${at} must be { node, why }`); return; }
    if (!text(a.why)) problems.push(`${at} needs why (the part of the source the module part would hold, and that it has none)`);
    if (!text(a.node)) problems.push(`${at}: node must be a node id`);
    else if (!inRoots(a.node)) problems.push(`${at}: ${a.node} is not inside any of the section's roots`);
    else if (text(a.why)) out.push({ node: a.node, why: a.why });
  });
  return out;
}

// The coverage floor of one section: at every width it is checked at, each text style of that width's root (less
// the waived) needs a type entry at that width whose node has the style. → { covered, total, excused } over (width,
// style): excused counts the styles a node waiver takes out that no type entry covers.
// The base width goes first, and its first style problem takes `hint` (the root is the whole module frame).
function floorOf({ slot, roots, rootBox, type, waivedIds, absentIds = [], enforce, problems, baseWidth, hint = '' }) {
  let covered = 0;
  let total = 0;
  let excused = 0;
  let hinted = false;
  const widths = Object.entries(roots).sort(([a], [b]) => (a === baseWidth ? -1 : b === baseWidth ? 1 : 0));
  for (const [w, node] of widths) {
    const root = rootBox(node);
    const have = new Set();
    for (const e of type.filter((t) => String(t.width) === w)) {
      const box = text(e.node) ? findBox(root, e.node) : null;
      if (box?.text) have.add(styleKey(box.text));
    }
    const every = textStyles(root, [], absentIds);
    total += every.size;
    covered += [...every.keys()].filter((k) => have.has(k)).length;
    const kept = textStyles(root, waivedIds, absentIds);
    excused += [...every.keys()].filter((k) => !kept.has(k) && !have.has(k)).length;
    if (!enforce) continue;
    for (const [key, s] of kept) {
      if (have.has(key)) continue;
      const tail = hint && !hinted && w === baseWidth ? hint : '';
      hinted = hinted || Boolean(tail);
      problems.push(`${slot} @${w}: text style ${s.label} ("${s.sample}", node ${s.nodes[0]}) has no type entry or waiver${tail}`);
    }
  }
  return { covered, total, excused };
}

// The rows a root lays out: HORIZONTAL auto-layout frames with 2+ children that hold text (an icon beside a label is
// one item), outside the skipped subtrees → [{ row, items }].
const holdsText = (box) => box.type === 'TEXT' || box.children.some(holdsText);
export function rowsOf(rootBox, skip = []) {
  const rows = [];
  const walk = (box) => {
    if (skip.includes(box.id)) return;
    const items = box.layout?.mode === 'HORIZONTAL' ? box.children.filter((c) => !skip.includes(c.id) && holdsText(c)) : [];
    if (items.length >= 2) rows.push({ row: box, items });
    box.children.forEach(walk);
  };
  if (rootBox) walk(rootBox);
  return rows;
}

// Capacity: a root with exactly one title (a TEXT node bolder than 500 or larger than the root's smallest text) holds one
// item; a slot whose largest group of same-level headings has 2+ over-fills it → { level, headings } or null. A root with
// 2+ titles repeats (rows, a grid) and is not judged; a split sub-slot has no model entry and is not judged either.
export function capacityOf(headings, root, skip = []) {
  if (!Array.isArray(headings) || !root) return null;
  const texts = [];
  const walk = (b) => { if (skip.includes(b.id)) return; if (b.text) texts.push(b.text); b.children.forEach(walk); };
  walk(root);
  const smallest = Math.min(...texts.map((t) => t.fontSize ?? Infinity));
  if (texts.filter((t) => (t.fontWeight ?? 400) >= 600 || (t.fontSize ?? 0) > smallest).length !== 1) return null;
  const byLevel = new Map();
  for (const h of headings) if (h?.level) byLevel.set(h.level, [...(byLevel.get(h.level) ?? []), h.text]);
  const [level, list] = [...byLevel].sort((a, b) => b[1].length - a[1].length)[0] ?? [];
  return list?.length > 1 ? { level, headings: list } : null;
}

// The image floor of one section, at its base width: each image size of the root (less the waived) needs a width
// entry at that width on an image node of that size, so a page that renders the image smaller fails geometry.
// → { covered, total, excused } over sizes, as floorOf counts styles.
function imageFloorOf({ slot, root, width, geometry, waivedIds, absentIds, enforce, problems }) {
  const have = new Set();
  for (const e of geometry.filter((g) => g.measure === 'width' && String(g.width) === width && text(g.node))) {
    const box = findBox(root, e.node);
    if (box && isImageBox(box)) have.add(sizeOf(box));
  }
  const every = imageSizes(root, [], absentIds);
  const kept = imageSizes(root, waivedIds, absentIds);
  if (enforce) {
    for (const [key, s] of kept) {
      if (!have.has(key)) problems.push(`${slot} @${width}: image ${key} ("${s.name}", node ${s.nodes[0]}) has no width entry on an image node of its size or waiver`);
    }
  }
  return {
    covered: [...every.keys()].filter((k) => have.has(k)).length,
    total: every.size,
    excused: [...every.keys()].filter((k) => !kept.has(k) && !have.has(k)).length,
  };
}

// Why a root is not the joined module frame or an outermost COMPONENT/INSTANCE inside it, or null. A root that is
// a TEXT node, a plain frame, nested in another instance of the module, or outside it measures a slice of the
// module: the floor would be met by shrinking the root.
function rootFault(frame, root) {
  if (root.id === frame.id) return null;
  const path = [];
  const walk = (b) => {
    path.push(b);
    if (b.id === root.id) return true;
    if (b.children.some(walk)) return true;
    path.pop();
    return false;
  };
  if (!walk(frame)) return `is not inside the module frame ${frame.id}`;
  if (root.type !== 'COMPONENT' && root.type !== 'INSTANCE') return `is a ${root.type}, not a component or instance`;
  const outer = path.slice(1, -1).find((b) => b.type === 'COMPONENT' || b.type === 'INSTANCE');
  return outer ? `is nested inside ${outer.name}` : null;
}

function validatePixel(slot, pixel, problems) {
  const mode = pixel?.mode ?? 'auto';
  if (pixel !== undefined && !isObject(pixel)) problems.push(`${slot}: pixel must be { mode, fixtureUrl?, why? }`);
  else if (!PIXEL_MODES.includes(mode)) problems.push(`${slot}: pixel mode ${mode} is not auto, fixture or off`);
  else if (mode === 'fixture' && !text(pixel.fixtureUrl)) problems.push(`${slot}: pixel fixture needs fixtureUrl`);
  else if (mode === 'off' && !text(pixel.why)) problems.push(`${slot}: pixel off needs why`);
  return { ...(isObject(pixel) ? pixel : {}), mode };
}

// waiverBudget: the share of the floor (percent, 0–100) waivers may excuse, WAIVER_BUDGET_PCT unless raised. → also budget:
// { limitPct, required, excused, mobileRequired, mobileExcused }.
// model (content-model.json, optional) adds the capacity check: a slot's headings against its root's titles.
export function validateChecks(checks, { join, boxes, tokens, waiverBudget = WAIVER_BUDGET_PCT, model = null }) {
  const problems = [];
  const sections = {};
  const coverage = {};
  const budget = { limitPct: waiverBudget, required: 0, excused: 0, mobileRequired: 0, mobileExcused: 0 };
  if (!isObject(checks)) return { sections, problems: ['the checks file must be a JSON object'], coverage, budget };
  if (checks.version !== 1) problems.push('version must be 1');
  if (!text(checks.page)) problems.push('page must be a slug');
  const file = isObject(checks.sections) ? checks.sections : {};
  const joined = new Map((join?.sections ?? []).filter((j) => j.module).map((j) => [j.slot, j]));

  for (const slot of Object.keys(file)) {
    if (!joined.has(slot)) problems.push(`${slot} is not a joined section`);
  }

  for (const [slot, j] of joined) {
    const section = isObject(file[slot]) ? file[slot] : {};
    const rootBox = (id) => boxes.roots?.[id]?.box;
    const root = rootOf(section, j);
    const base = rootBox(root);
    if (!base) {
      problems.push(`${slot}: root ${root} is not in the loaded boxes`);
      continue;
    }
    const width = Number.isFinite(section.width) ? section.width : Math.round(base.w);
    const roots = { [width]: root };
    for (const [w, node] of Object.entries(isObject(section.roots) ? section.roots : {})) {
      if (!text(node)) problems.push(`${slot}: roots["${w}"] must be a node id`);
      else if (!rootBox(node)) problems.push(`${slot}: root ${node} for width ${w} is not in the loaded boxes`);
      else roots[w] = node;
    }

    // The root box for an entry's width, or null (already reported) when the entry cannot be resolved.
    const scopeOf = (id, entryWidth, sourcedByToken) => {
      const w = entryWidth ?? width;
      const node = roots[w];
      if (node) return { w, node, box: rootBox(node) };
      if (!sourcedByToken) problems.push(`${id}: width ${w} needs sections.${slot}.roots["${w}"] or a token`);
      return null;
    };
    const locate = (id, nodeId, scope) => {
      const box = findBox(scope.box, nodeId);
      if (!box) problems.push(`${id}: ${nodeId} is not inside ${slot}'s root ${scope.node}`);
      return box;
    };
    const seen = new Set();
    const identify = (e, kind) => {
      if (!isObject(e)) { problems.push(`${slot}: each ${kind} entry must be an object`); return null; }
      if (!text(e.id)) { problems.push(`${slot}: a ${kind} entry has no id`); return null; }
      if (seen.has(e.id)) problems.push(`${slot}: duplicate id ${e.id}`);
      seen.add(e.id);
      if (!text(e.selector)) problems.push(`${e.id}: selector must be a CSS selector scoped to the section`);
      else if (leavesSection(e.selector)) problems.push(`${e.id}: ${leavesSection(e.selector)}`);
      if (e.previewSelector !== undefined) {
        if (typeof e.previewSelector !== 'string') problems.push(`${e.id}: previewSelector must be a string (a CSS selector scoped to the section)`);
        else if (!e.previewSelector.trim()) problems.push(`${e.id}: previewSelector must not be blank`);
        else if (leavesSection(e.previewSelector)) problems.push(`${e.id}: previewSelector: ${leavesSection(e.previewSelector)}`);
      }
      return e.id;
    };

    const geometry = [];
    for (const e of entries(section.geometry)) {
      const id = identify(e, 'geometry');
      if (!id) continue;
      const sources = ['node', 'nodes', 'token'].filter((k) => e[k] !== undefined);
      const tolerancePx = e.tolerancePx ?? 1;
      const index = e.index ?? 0;
      geometry.push({ ...e, width: e.width ?? width, tolerancePx, index });
      if (!MEASURES.includes(e.measure)) { problems.push(`${id}: unknown measure ${e.measure} (one of ${MEASURES.join(', ')})`); continue; }
      if (!Number.isInteger(index) || index < 0) problems.push(`${id}: index must be a non-negative integer`);
      if (typeof tolerancePx !== 'number' || tolerancePx < 0) problems.push(`${id}: tolerancePx must be a non-negative number`);
      else if (CONTENT_DEPENDENT.has(e.measure) && (e.tolerancePx === undefined || !text(e.why))) problems.push(`${id}: ${e.measure} is content-dependent: needs tolerancePx and why`);
      else if (tolerancePx > 1 && !CONTENT_DEPENDENT.has(e.measure) && !text(e.why)) problems.push(`${id}: tolerancePx ${tolerancePx} above 1 needs why`);

      if (e.measure === 'gapX' || e.measure === 'gapY') {
        const pair = Array.isArray(e.nodes) && e.nodes.length === 2 && e.nodes.every(text);
        if (!pair || sources.length !== 1) { problems.push(`${id}: ${e.measure} needs nodes: [a, b]`); continue; }
      } else if (sources.length !== 1 || e.nodes !== undefined) {
        problems.push(sources.length === 0 ? `${id}: needs one of node, nodes or token` : `${id}: ${e.nodes !== undefined ? 'nodes is for gapX and gapY' : 'node and token are alternatives'}`);
        continue;
      }

      if (e.token !== undefined) {
        const value = text(e.token) ? tokenValue(tokens ?? {}, e.token) : undefined;
        if (typeof value !== 'string' || !PX.test(value)) problems.push(`${id}: token ${e.token} is not a px value in donor-tokens.json`);
        continue;
      }
      const scope = scopeOf(id, e.width, false);
      if (!scope) continue;
      for (const nodeId of e.nodes ?? [e.node]) {
        const box = text(nodeId) ? locate(id, nodeId, scope) : null;
        if (box && e.measure in PADDING && !box.layout) problems.push(`${id}: ${nodeId} has no auto-layout padding`);
      }
    }

    const type = [];
    for (const e of entries(section.type)) {
      const id = identify(e, 'type');
      if (!id) continue;
      type.push({ ...e, width: e.width ?? width });
      if (!text(e.node)) { problems.push(`${id}: type needs a node`); continue; }
      const scope = scopeOf(id, e.width, false);
      const box = scope && locate(id, e.node, scope);
      if (box && box.type !== 'TEXT') problems.push(`${id}: ${e.node} is not TEXT (${box.type})`);
    }

    const skipped = text(section.skip);
    if (!skipped && geometry.length === 0) problems.push(`${slot} has no geometry checks: add one or "skip": "<why>"`);
    if (!skipped && type.length === 0) problems.push(`${slot} has no type checks: add one or "skip": "<why>"`);

    // A root FIXED in height in Figma holds that height: a height entry on the root is marked fixedHeight (geometry lets
    // it grow only to its content's natural height, so its tolerance stays small), and every width the section is
    // checked at whose root is fixed needs one — the phone root too (unless the section waives mobile): the design's
    // phone band height is what parity's height at that width defers to (gates.md § (f)), never assumed.
    for (const e of geometry) {
      const node = roots[e.width];
      const box = node && e.measure === 'height' && e.node === node ? rootBox(node) : null;
      if (box?.sizeV !== 'FIXED') continue;
      e.fixedHeight = true;
      if (typeof e.tolerancePx === 'number' && e.tolerancePx > FIXED_HEIGHT_TOL) problems.push(`${e.id}: ${node} is fixed at ${box.h}px high in Figma: tolerancePx ${e.tolerancePx} is over ${FIXED_HEIGHT_TOL} (the gate already lets it grow to its content's natural height)`);
    }
    const waivesMobile = entries(section.waive).some((w) => isObject(w) && w.width === 'mobile');
    for (const [w, node] of skipped ? [] : Object.entries(roots)) {
      const box = rootBox(node);
      if (box?.sizeV !== 'FIXED' || (Number(w) <= 480 && waivesMobile)) continue;
      if (geometry.some((e) => e.fixedHeight && String(e.width) === String(w))) continue;
      const at = String(w) === String(width) ? '' : `"width": ${w}, `;
      problems.push(`${slot} @${w}: root ${node} (${box.name}) is fixed at ${box.h}px high in Figma and has no height entry: add { "measure": "height", "selector": ":scope", "node": "${node}", ${at}"tolerancePx", "why" } on the element that holds the module (the gate lets it grow only to its content's natural height)`);
    }

    const inRoots = (id) => Object.values(roots).some((node) => findBox(rootBox(node), id));
    const waive = readWaivers(slot, section.waive, inRoots, problems);
    const frame = !j.node || j.node === root ? base : rootBox(j.node);
    const hint = j.node && roots[width] === j.node ? '; name the desktop instance in "node"' : '';
    const waivedIds = waive.flatMap((w) => (w.node ? [w.node] : []));
    const absent = readAbsent(slot, section.absent, inRoots, problems);
    const absentIds = absent.map((a) => a.node);
    // An absent part is not rendered: an entry measuring a node in it would hold the page to a part it lacks.
    const absentHolding = (id) => absent.find((a) => Object.values(roots).some((node) => {
      const part = findBox(rootBox(node), a.node);
      return part && findBox(part, id);
    }));
    for (const e of [...geometry, ...type]) {
      for (const nodeId of [...(Array.isArray(e.nodes) ? e.nodes : []), e.node].filter(text)) {
        const a = absentHolding(nodeId);
        if (a) problems.push(`${e.id}: ${nodeId} is in absent part ${a.node}: drop the entry or the absent part`);
      }
    }
    if (!skipped) {
      for (const [w, node] of Object.entries(roots)) {
        for (const { row, items } of rowsOf(rootBox(node), [...waivedIds, ...absentIds])) {
          const itemOf = (id) => items.findIndex((it) => findBox(it, id));
          const held = geometry.some((e) => e.measure === 'gapX' && String(e.width) === w && Array.isArray(e.nodes) && e.nodes.length === 2
            && itemOf(e.nodes[0]) >= 0 && itemOf(e.nodes[1]) >= 0 && itemOf(e.nodes[0]) !== itemOf(e.nodes[1]));
          if (!held) problems.push(`${slot} @${w}: row ${row.id} (${row.name}) sets ${items.length} items side by side in Figma and has no gapX entry between two of them: add { "measure": "gapX", "nodes": [a, b] } on two of ${items.map((it) => it.id).join(', ')} (a page that stacks them fails), or, when the source has fewer items than Figma, list each item it does not fill in absent (one item left: no gap to measure)`);
        }
      }
    }
    const over = capacityOf(model?.sections?.find((m) => m.slot === slot)?.headings, rootBox(roots[width]), [...waivedIds, ...absentIds]);
    if (over) problems.push(`${slot}: holds ${over.headings.length} ${over.level} headings (${over.headings.map((h) => `"${h}"`).join(', ')}) but its Figma root ${roots[width]} (${rootBox(roots[width]).name}) has one title: split the slot into atomic slots, one module each (mapping-brief.md § Slot splitting), or map it to a module that repeats`);
    const { excused, ...styles } = floorOf({ slot, roots, rootBox, type, waivedIds, absentIds, enforce: !skipped, problems, baseWidth: String(width), hint });
    budget.required += styles.total;
    budget.excused += skipped ? styles.total : excused;
    const { excused: imagesExcused, ...images } = imageFloorOf({ slot, root: rootBox(roots[width]), width: String(width), geometry, waivedIds, absentIds, enforce: !skipped, problems });
    budget.required += images.total;
    budget.excused += skipped ? images.total : imagesExcused;
    if (j.node && !frame && !skipped) problems.push(`${slot}: module frame ${j.node} is not in the loaded boxes`);
    // The base node is checked too when roots[<its width>] replaces it: it must not hide behind the replacement.
    const checked = Object.entries(roots);
    if (roots[width] !== root) checked.unshift([String(width), root]);
    const moduleHasText = frame ? textStyles(frame).size > 0 : false;
    for (const [w, node] of checked) {
      const box = rootBox(node);
      const refuse = (why) => problems.push(`${slot} @${w}: root ${node} (${box.name}) ${why} — name the module's outermost instance or variant`);
      const fault = j.node && frame ? rootFault(frame, box) : null;
      if (fault) refuse(fault);
      if (Number(w) > 0 && box.w < Number(w) / 2) refuse(`is ${box.w} wide, under half of ${w}`);
      if (!skipped && moduleHasText && textStyles(box, waivedIds, absentIds).size === 0) {
        if (absentIds.length && textStyles(box, waivedIds).size > 0) problems.push(`${slot} @${w}: every text part of root ${node} (${box.name}) is absent: the module does not fit the slot's content; take the next module or the source's own block (gates.md § Fallback ladder)`);
        else refuse('holds no text style to check (after waivers) and the module frame has some');
      }
    }
    const mobile = Object.entries(roots).filter(([w]) => Number(w) <= 480);
    const desktopNode = roots[width] && Number(width) > 480 ? roots[width] : Object.entries(roots).find(([w]) => Number(w) > 480)?.[1];
    const { list: variants, apart, total } = frame ? mobileCandidates(frame, desktopNode ? rootBox(desktopNode) : null) : { list: [], apart: true, total: 0 };
    const variantRooted = mobile.some(([, node]) => variants.some((v) => v.id === node));
    if (variants.length) {
      budget.mobileRequired += 1;
      if (skipped || (!variantRooted && waive.some((x) => x.width === 'mobile'))) budget.mobileExcused += 1;
    }
    // A waived mobile or desktop root takes its text styles out of the floor; a skipped section's are counted above.
    if (!skipped && frame) {
      const variant = variants[0] && findBox(frame, variants[0].id);
      const waivedRoot = (w) => (w === 'mobile' ? (variant && !variantRooted ? variant : null) : (mobile.length === Object.keys(roots).length ? desktopRoot(frame) : null));
      for (const w of new Set(waive.filter((x) => x.width).map((x) => x.width))) {
        const n = waivedRoot(w) ? textStyles(waivedRoot(w)).size : 0;
        budget.required += n;
        budget.excused += n;
      }
    }
    if (!skipped) {
      // With several variants in the frame a name alone does not say which: the id and the parent's name do.
      const which = (v) => (total > 1 ? `, ${v.id}, in ${v.parent.name}` : '');
      if (!waive.some((w) => w.width === 'desktop') && mobile.length === Object.keys(roots).length) {
        problems.push(`${slot}: no root is checked wider than 480 (${Object.keys(roots).join(', ')}) and no { width: "desktop" } waiver`);
      }
      if (variants.length && !waive.some((w) => w.width === 'mobile') && !mobile.some(([, node]) => variants.some((v) => v.id === node))) {
        const shown = variants.slice(0, MAX_VARIANTS_SHOWN);
        const more = variants.length > shown.length ? `; +${variants.length - shown.length} more` : '';
        if (!mobile.length) {
          const names = shown.map((v) => `${v.name}, ${v.w} wide${which(v)}`).join('; ');
          problems.push(`${slot}: module has a mobile variant (${names}${more}) but no roots[<w>] ≤ 480 and no { width: "mobile" } waiver${hint}`);
        } else {
          const roles = mobile.map(([w, node]) => `roots[${w}] (${rootBox(node).name})`).join(', ');
          const list = shown.map((v) => `${v.name} (${v.w} wide, ${v.id}${total > 1 ? `, in ${v.parent.name}` : ''})`).join('; ');
          problems.push(`${slot}: ${roles} is not one of the ${apart && variants.length < total ? 'desktop root\'s own' : "module's"} mobile variants (${list}${more}) and no { width: "mobile" } waiver${hint}`);
        }
      }
    }
    coverage[slot] = { styles, ...(images.total ? { images } : {}), widths: Object.keys(roots).map(Number).filter(Number.isFinite).sort((a, b) => a - b), waived: waive.length + (skipped ? 1 : 0), ...(absent.length ? { absent: absent.length } : {}) };
    sections[slot] = { root: roots[width], width, roots, geometry, type, waive, absent, pixel: validatePixel(slot, section.pixel, problems), ...(skipped ? { skip: section.skip } : {}) };
  }
  if (budget.required && budget.excused * 100 > budget.limitPct * budget.required) {
    const pct = ((budget.excused / budget.required) * 100).toFixed(1);
    problems.push(`waiver budget: waivers and skips excuse ${budget.excused} of ${budget.required} floor items (${pct}%), over the ${budget.limitPct}% a checks file may waive: add type entries or roots, or raise the budget with --waiver-budget <pct> (recorded)`);
  }
  if (budget.mobileRequired && budget.mobileExcused === budget.mobileRequired) {
    problems.push(`waiver budget: all ${budget.mobileRequired} mobile root(s) the floor requires are waived or skipped: check at least one at its variant's width (roots["<w>"] ≤ 480)`);
  }
  return { sections, problems, coverage, budget };
}
