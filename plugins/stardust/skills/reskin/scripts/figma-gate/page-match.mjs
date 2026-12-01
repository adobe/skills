// skills/reskin/scripts/figma-gate/page-match.mjs — the page-match gate: when the page's type is bound to a Figma page
// template (reskin/template-binding.json), the rendered page must match that template at PASS or better.
// score = WEIGHTS.structure · structure + WEIGHTS.visual · visual, where structure is the template's sections found on
// the page in its order and visual the mean grid similarity of each matched section with its slice of the template
// image (at the desktop frame's width, and at the mobile frame's when the template has one). A page section that
// matches no template section is an extra: left out of the score, it keeps its own B0–B3 checks.
// matchSections, structureScore, gridOf, gridSimilarity, pageScore, sectionRect, resolveBinding, moduleKinds and
// templateSectionsOf are pure; runPage opens the page.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UsageError } from '../figma/errors.mjs';
import { localTarget, openPlain } from './target.mjs';

export const WEIGHTS = { structure: 0.6, visual: 0.4 };
export const PASS = 0.8;
export const KINDS = ['hero', 'cards', 'tabs', 'accordion', 'carousel', 'form', 'media', 'quote', 'table', 'columns', 'text', 'other'];
// A Figma node id: "12:34", or an instance path "I12:34;56:78".
export const NODE_ID = /^(\d+:\d+|I\d+:\d+(;\d+:\d+)+)$/;

const kindOk = (k) => typeof k === 'string' && k !== 'other' && KINDS.includes(k);

// Pairs page sections ([{ slot, module, templateSection?, kind? }], DOM order) with template sections
// ([{ node, name, kind, module, modules? }]): an explicit templateSection first, then an equal module (or one of a
// wrapper's modules), then an equal kind (not
// 'other'); greedy in page order, each template section used once, the first unused in template order.
// → { matched: [{ slot, module, node, name, kind, index, by }] in page order, missing: [template sections], extras: [page sections] }
export function matchSections(templateSections = [], pageSections = []) {
  const used = new Set();
  const pair = new Map();
  const rules = [
    ['templateSection', (p, t) => p.templateSection && p.templateSection === t.node],
    ['module', (p, t) => p.module && (p.module === t.module || (t.modules || []).includes(p.module))],
    ['kind', (p, t) => kindOk(p.kind) && p.kind === t.kind],
  ];
  for (const [by, fits] of rules) {
    pageSections.forEach((p, pi) => {
      if (pair.has(pi)) return;
      const ti = templateSections.findIndex((t, i) => !used.has(i) && fits(p, t));
      if (ti < 0) return;
      used.add(ti);
      pair.set(pi, { index: ti, by });
    });
  }
  const matched = [];
  const extras = [];
  pageSections.forEach((p, pi) => {
    const m = pair.get(pi);
    if (!m) { extras.push(p); return; }
    const t = templateSections[m.index];
    matched.push({ slot: p.slot, module: p.module ?? null, selector: p.selector, node: t.node, name: t.name, kind: t.kind, index: m.index, by: m.by });
  });
  const missing = templateSections.filter((_, i) => !used.has(i));
  return { matched, missing, extras };
}

// The longest strictly increasing subsequence of a list of indices: the matched sections already in template order.
function lis(seq) {
  const tails = [];
  for (const v of seq) {
    let lo = 0; let hi = tails.length;
    while (lo < hi) { const mid = (lo + hi) >> 1; if (tails[mid] < v) lo = mid + 1; else hi = mid; }
    tails[lo] = v;
  }
  return tails.length;
}

// presence = matched template sections ÷ template sections (1 for a template with none); order = the matched template
// indices, in page order, that keep template order ÷ matched (1 when at most one matched); structure = their mean.
export function structureScore(templateSections = [], pageSections = []) {
  const { matched, missing, extras } = matchSections(templateSections, pageSections);
  const presence = templateSections.length ? matched.length / templateSections.length : 1;
  const inOrder = matched.length <= 1 ? matched.length : lis(matched.map((m) => m.index));
  const order = matched.length <= 1 ? 1 : inOrder / matched.length;
  return { presence, order, inOrder, structure: (presence + order) / 2, matched, missing, extras };
}

// Mean RGB per cell of a rect of a decoded PNG ({ width, height, data } RGBA, as pngjs reads it), alpha composited
// over white. rect defaults to the whole image; every cell is at least one pixel. → { cols, rows, cells: [[r, g, b]] }
export function gridOf(png, rect = { x: 0, y: 0, w: png.width, h: png.height }, cols = 12, rows = 8) {
  const { x, y, w, h } = rect;
  if (!(w > 0 && h > 0)) throw new Error(`gridOf: empty rect ${w}×${h}`);
  const cells = [];
  for (let r = 0; r < rows; r += 1) {
    const y0 = y + Math.floor((r * h) / rows); const y1 = Math.max(y0 + 1, y + Math.floor(((r + 1) * h) / rows));
    for (let c = 0; c < cols; c += 1) {
      const x0 = x + Math.floor((c * w) / cols); const x1 = Math.max(x0 + 1, x + Math.floor(((c + 1) * w) / cols));
      const sum = [0, 0, 0]; let n = 0;
      for (let py = y0; py < Math.min(y1, png.height); py += 1) {
        for (let px = x0; px < Math.min(x1, png.width); px += 1) {
          const i = (py * png.width + px) * 4;
          const a = png.data[i + 3] / 255;
          for (let k = 0; k < 3; k += 1) sum[k] += png.data[i + k] * a + 255 * (1 - a);
          n += 1;
        }
      }
      cells.push(n ? sum.map((s) => s / n) : [255, 255, 255]);
    }
  }
  return { cols, rows, cells };
}

// 1 − mean(|ΔR| + |ΔG| + |ΔB|) / (3 · 255) over the cells of two grids of one size.
export function gridSimilarity(a, b) {
  if (a.cols !== b.cols || a.rows !== b.rows) throw new Error(`gridSimilarity: grids of different sizes (${a.cols}×${a.rows} vs ${b.cols}×${b.rows})`);
  const d = a.cells.reduce((s, ca, i) => s + ca.reduce((t, v, k) => t + Math.abs(v - b.cells[i][k]), 0), 0);
  return 1 - d / (a.cells.length * 3 * 255);
}

// visual null (no renderable template image): the score is the structure alone.
export function pageScore({ structure, visual }) {
  const score = visual === null || visual === undefined ? structure : WEIGHTS.structure * structure + WEIGHTS.visual * visual;
  return { score, pass: score >= PASS, structure, visual: visual ?? null };
}

// A section's slice of its template frame's root screenshot: the frame at offset, the section at its y (relative to the
// frame), the frame's width by the section's height, clamped to the PNG. null when nothing of it is in the PNG.
export function sectionRect(frame, section, png) {
  const x = Math.round(frame.offset?.x ?? 0);
  const y = Math.round((frame.offset?.y ?? 0) + section.y);
  const w = Math.min(Math.round(frame.width), png.width - x);
  const h = Math.min(Math.round(section.height), png.height - y);
  return x >= 0 && y >= 0 && w > 0 && h > 0 ? { x, y, w, h } : null;
}

// The template a page type is bound to. binding: template-binding.json or null. → { skip: reason[, review] } or
// { id, template }. review: the binding lists the type, binds it to nothing, and the file has templates, so no
// template fit it. A type bound to a template id the file does not describe is a usage error.
export function resolveBinding(binding, type, slug) {
  if (!type) return { skip: `${slug} has no page type (state.json pages[].type or --type): no bound template (section approach)` };
  const entry = binding?.types?.[type];
  const bound = entry?.template;
  if (!bound) {
    const skip = `${type} has no bound template (section approach)`;
    if (!entry || !Object.keys(binding.templates || {}).length) return { skip };
    const c = entry.candidates?.[0];
    return { skip, review: c ? `no template fit ${type} (best ${c.label} ${Number(c.score ?? 0).toFixed(2)})` : `no template fit ${type}` };
  }
  const template = binding.templates?.[bound];
  if (!template?.desktop || !Array.isArray(template.sections)) throw new UsageError(`reskin/template-binding.json binds ${type} to ${bound}, which its templates do not describe (desktop and sections)`);
  return { id: bound, template };
}

// Module id → kind, for a page section with no module match: the kind of a template section that has the module (any
// template of the binding), else its EDS block when that is a kind (eds: Map(module → { block }), io.mjs edsModules;
// default content is text).
export function moduleKinds(binding, eds = new Map()) {
  const out = new Map();
  for (const t of Object.values(binding?.templates || {})) {
    for (const s of [...(t.sections || []), ...(t.mobileSections || [])]) if (s.module && kindOk(s.kind) && !out.has(s.module)) out.set(s.module, s.kind);
  }
  for (const [module, e] of eds) {
    if (out.has(module)) continue;
    const kind = e?.block === null ? 'text' : e?.block;
    if (kindOk(kind)) out.set(module, kind);
  }
  return out;
}

// mapping.json pages.<slug>.slots.<id>.templateSection → Map(slot → node id).
export function templateSectionsOf(mapping, slug) {
  const out = new Map();
  for (const [id, s] of Object.entries(mapping?.pages?.[slug]?.slots || {})) if (typeof s?.templateSection === 'string') out.set(id, s.templateSection);
  return out;
}

const pct = (v) => `${Math.round(v * 100)}%`;

// The verdict line and its indented detail lines.
export function pageLines(r) {
  if (r.skipped) return [r.review ? `page REVIEW: ${r.review}` : `page SKIP: ${r.reason}`];
  const visual = r.visual.score === null ? `visual: null (${r.visual.reason})` : `visual ${pct(r.visual.score)}`;
  const lines = [`page ${r.pass ? 'PASS' : 'FAIL'} ${pct(r.score)} vs ${r.label} (structure ${pct(r.structure.structure)}, ${visual})`];
  for (const m of r.missing) lines.push(`  missing: ${m.name} (${m.kind})`);
  for (const e of r.extras) lines.push(`  extra: ${e.slot} ${e.module ?? '—'}`);
  if (r.structure.order < 1) {
    lines.push(`  order: ${r.structure.inOrder}/${r.structure.matched.length} matched sections in template order (page: ${r.structure.matched.map((m) => `${m.slot}→${m.name}`).join(', ')})`);
  }
  return lines;
}

// The ledger fragment value: "PASS 86% vs <label>", "FAIL 71% vs <label>", "needs-review: <why>" for a type no
// template fits, or "n/a: <why>" for a skip.
export function pageFragment(r) {
  if (r.skipped) return r.review ? `needs-review: ${r.review}` : `n/a: ${r.reason}`;
  return `${r.pass ? 'PASS' : 'FAIL'} ${pct(r.score)} vs ${r.label}`;
}

async function loadPng() {
  try { return (await import('pngjs')).PNG; } catch {
    throw new UsageError('pngjs is not importable from the reskin scripts: run npm i -D pngjs pixelmatch in stardust/, its own package root, not the project (reskin SKILL.md § Setup step 2)');
  }
}

// A template frame's root screenshot: canon-source/assets/screenshots/<rootShot>.png, unless index.json says it is
// not renderable. → { file } or { na }.
export function frameImage(dir, frame) {
  if (!frame?.rootShot) return { na: 'no template image' };
  const base = join(dir, 'canon-source', 'assets', 'screenshots');
  let index = null;
  try { index = existsSync(join(base, 'index.json')) ? JSON.parse(readFileSync(join(base, 'index.json'), 'utf8')) : null; } catch { index = null; }
  if (index?.[frame.rootShot]?.renderable === false) return { na: 'no template image (not renderable)' };
  const file = join(base, `${frame.rootShot}.png`);
  return existsSync(file) ? { file } : { na: `no template image (${file} missing)` };
}

// The page sections at one width, DOM order: the local page's top-level main section[data-slot] (data-module,
// data-template-section), or a preview's joined sections (join.json, chrome left out).
async function sectionsAt(page, joined) {
  if (joined) return joined.filter((s) => !s.chrome).map((s) => ({ slot: s.slot, module: s.module ?? null, selector: s.selector }));
  return page.evaluate(() => [...document.querySelectorAll('main section[data-slot]')]
    .filter((el) => !el.parentElement?.closest('section[data-slot]'))
    .map((el) => ({ slot: el.getAttribute('data-slot'), module: el.getAttribute('data-module'), templateSection: el.getAttribute('data-template-section'), selector: `main section[data-slot="${el.getAttribute('data-slot')}"]` })));
}

const mean = (xs) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : null);

// → the page.json body. target: a Target (target.mjs); template: the binding's template; id: its desktop node id;
// pins: Map(slot → templateSection) from mapping.json (wins over the DOM's data-template-section); kinds:
// moduleKinds(); joined: a preview's join sections (null on the local regime); out: the work dir.
export async function runPage({ target = null, url, type, id, template, pins = new Map(), kinds = new Map(), joined = null, dir, out }) {
  const tgt = target ?? localTarget(url);
  const frames = [['desktop', template.desktop, template.sections]];
  if (template.mobile && Array.isArray(template.mobileSections) && template.mobileSections.length) frames.push(['mobile', template.mobile, template.mobileSections]);
  const evidence = join(out, 'page');
  mkdirSync(evidence, { recursive: true });
  let PNG = null;
  let browser = null;
  const visual = { score: null, desktop: null, mobile: null, sections: [] };
  const reasons = [];
  let structure = null;
  try {
    browser = await openPlain();
    for (const [which, frame, tSections] of frames) {
      const page = await tgt.open(browser, Math.round(frame.width) || 1440);
      try {
        const pageSections = (await sectionsAt(page, joined)).map((s) => {
          const templateSection = pins.get(s.slot) ?? s.templateSection ?? null;
          return { ...s, templateSection, kind: s.module ? kinds.get(s.module) ?? null : null };
        });
        const st = structureScore(tSections, pageSections);
        if (which === 'desktop') structure = st;
        const img = frameImage(dir, frame);
        if (img.na) { reasons.push(`${which}: ${img.na}`); continue; }
        PNG ??= await loadPng();
        const shot = PNG.sync.read(readFileSync(img.file));
        const sims = [];
        for (const m of st.matched) {
          const t = tSections[m.index];
          const row = { width: which, slot: m.slot, node: m.node, name: m.name, similarity: null };
          visual.sections.push(row);
          const rect = sectionRect(frame, t, shot);
          if (!rect) { row.reason = 'template section outside the template image'; continue; }
          const loc = page.locator(m.selector).first();
          const box = await loc.boundingBox();
          if (!box || box.width < 1 || box.height < 1) { row.similarity = 0; row.reason = 'page section has no size'; sims.push(0); continue; }
          const buf = await loc.screenshot({ animations: 'disabled' });
          const mine = PNG.sync.read(buf);
          row.similarity = gridSimilarity(gridOf(shot, rect), gridOf(mine));
          sims.push(row.similarity);
          const crop = new PNG({ width: rect.w, height: rect.h });
          PNG.bitblt(shot, crop, rect.x, rect.y, rect.w, rect.h, 0, 0);
          writeFileSync(join(evidence, `${m.slot}.${which}.template.png`), PNG.sync.write(crop));
          writeFileSync(join(evidence, `${m.slot}.${which}.page.png`), buf);
        }
        visual[which] = mean(sims);
        if (visual[which] === null) reasons.push(`${which}: no matched section with a template slice`);
      } finally { await page.context().close(); }
    }
  } finally { if (browser) await browser.close(); }
  visual.score = mean([visual.desktop, visual.mobile].filter((v) => v !== null));
  if (visual.score === null) visual.reason = reasons.some((r) => /no template image/.test(r)) ? 'no template image' : reasons.join('; ') || 'no template image';
  const { score, pass } = pageScore({ structure: structure.structure, visual: visual.score });
  return {
    url: tgt.url,
    regime: tgt.regime,
    type,
    template: id,
    label: template.label ?? id,
    score,
    pass,
    structure: { presence: structure.presence, order: structure.order, inOrder: structure.inOrder, structure: structure.structure, matched: structure.matched.map(({ selector, ...m }) => m) },
    visual,
    missing: structure.missing.map(({ node, name, kind }) => ({ node, name, kind })),
    extras: structure.extras.map(({ slot, module }) => ({ slot, module: module ?? null })),
  };
}
