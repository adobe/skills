// skills/reskin/scripts/figma-gate/geometry.mjs — B1, geometry: every geometry entry of the checks file is
// measured on the page (measure-live's measureInPage, one page load per width) and compared with the same
// measure taken from the Figma box tree, or with a token. All values are relative to the section on the
// page and to the module root in Figma. measureInPage rounds to whole px, tolerancePx (default 1) absorbs
// Figma's half pixels. An entry on an image node (checks.mjs isImageBox) must pick the element that shows the image:
// a wrapper's box is not the image's. expected, observed and judge are pure.
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { findBox } from './boxes.mjs';
import { isImageBox, scopeSelector } from './checks.mjs';
import { derivedSelector } from './derive.mjs';
import { stampsOf } from './stamp.mjs';
import { loadMeasureLive, openPlain } from './target.mjs';

const PADDING = { paddingTop: 0, paddingRight: 1, paddingBottom: 2, paddingLeft: 3 };
const MEDIA = new Set(['img', 'picture', 'video', 'svg', 'canvas']);
const fmt = (n) => Number(n.toFixed(2));
const tokenValue = (tokens, path) => path.split('.').reduce((v, k) => (v !== null && typeof v === 'object' ? v[k] : undefined), tokens);

// The Figma side of an entry: { want, source } relative to the root box.
export function expected(entry, root, tokens) {
  if (entry.token !== undefined) return { want: parseFloat(tokenValue(tokens, entry.token)), source: `token ${entry.token}` };
  const ids = entry.nodes ?? [entry.node];
  const boxes = ids.map((id) => {
    const b = findBox(root, id);
    if (!b) throw new Error(`${id} is not inside root ${root.id}`);
    return b;
  });
  const [a, b] = boxes;
  const source = entry.nodes ? `nodes ${ids.join(', ')}` : `node ${ids[0]}`;
  const want = {
    left: () => a.x,
    right: () => root.w - (a.x + a.w),
    top: () => a.y,
    width: () => a.w,
    height: () => a.h,
    gapX: () => b.x - (a.x + a.w),
    gapY: () => b.y - (a.y + a.h),
  }[entry.measure]?.() ?? a.layout?.padding?.[PADDING[entry.measure]];
  if (!Number.isFinite(want)) throw new Error(`${entry.id}: no ${entry.measure} on ${ids.join(', ')}`);
  return { want, source };
}

const pathTo = (box, id) => {
  if (box.id === id) return [box];
  for (const c of box.children ?? []) {
    const p = pathTo(c, id);
    if (p) return [box, ...p];
  }
  return null;
};

// Figma's row around a node: the node or its nearest ancestor whose parent sets 2+ same-size items side by side.
// { n, itemW, gap, inner, filled } (inner: the item's width the node does not fill, its padding; filled: the items
// not named in absent), or null.
export function kitRow(root, id, absent = []) {
  const path = root ? pathTo(root, id) : null;
  if (!path) return null;
  const node = path[path.length - 1];
  for (let i = path.length - 1; i > 0; i -= 1) {
    const item = path[i];
    const row = (path[i - 1].children ?? []).filter((c) => Math.abs(c.y - item.y) <= 1 && Math.abs(c.w - item.w) <= 1).sort((a, b) => a.x - b.x);
    if (row.length >= 2) return { n: row.length, itemW: item.w, gap: row[1].x - (row[0].x + row[0].w), inner: item.w - node.w, filled: row.filter((c) => !absent.includes(c.id)).length };
  }
  return null;
}

// The page side of a row: how many matches of sel share the picked match's row.
export function pageRow(items, sel, index = 0) {
  const matches = items.filter((it) => it.sel === sel && !it.missing && !it.error && it.w);
  const a = matches[index];
  return a ? matches.filter((m) => Math.abs(m.y - a.y) <= 2).length : 0;
}

// A source that sets more items in a row than the kit draws (4 or 5 cards against a 3-up kit row) keeps the kit's
// row width and gap: each item is the row width shared out, less the padding the node keeps inside its item.
// A source that fills 2 or more of the kit's items and marks the rest absent (2 tiles on a 3-up row) shares the
// row out between the filled items the same way, so an item and its image keep the source's share of the row.
// Otherwise fewer items is not rescaled: a page that stacks a kit row, or one item left, keeps the kit width.
export function rowWant(want, kit, pageN) {
  if (!kit) return want;
  const n = pageN > kit.n ? pageN : kit.filled >= 2 && kit.filled < kit.n ? kit.filled : 0;
  if (!n) return want;
  const span = kit.n * kit.itemW + (kit.n - 1) * kit.gap;
  return (span - (n - 1) * kit.gap) / n - kit.inner;
}

const padOf = (it, i) => Number(String(it.pad ?? '').split(' ')[i]);

// A Figma frame that paints nothing (no fill, stroke or effect): its edge is not seen, only what it holds.
const FRAMES = new Set(['FRAME', 'GROUP', 'INSTANCE', 'COMPONENT', 'COMPONENT_SET']);
export const paintsNothing = (box) => Boolean(box && FRAMES.has(box.type) && box.fillKind === 'NONE' && box.stroke === false && box.effects === false);

// On a preview an entry measured by a stand-in (its previewSelector or a derived selector, not its own) whose Figma
// node paints nothing is held by its content box for width, left and right: the stand-in's horizontal padding (an EDS
// wrapper's gutter) sits where the invisible frame shows nothing. A painted frame keeps the border box.
export const contentBoxFor = ({ regime, measure, selector, entrySelector, nodeBox }) => regime === 'preview' && selector !== entrySelector && ['width', 'left', 'right'].includes(measure) && paintsNothing(nodeBox);

// The page side: one { id, value, why? } per entry, from measureInPage items (the section's own, then the
// entries' scopeSelector), relative to the section's rect. An entry with image: true (its node is an image node) is
// unmeasurable unless the picked element is media or paints its own background-image (measureInPage's bgi). An entry
// with contentBox: true (contentBoxFor) measures width, left and right inside the element's horizontal padding.
export function observed(entries, items, sectionSel) {
  const section = items.find((it) => it.sel === sectionSel && !it.missing && !it.error);
  return entries.map((e) => {
    const sel = scopeSelector(sectionSel, e.selector);
    if (!section) return { id: e.id, value: null, why: `section ${sectionSel} matched nothing` };
    const hits = items.filter((it) => it.sel === sel);
    if (hits.some((it) => it.error)) return { id: e.id, value: null, why: `${e.selector} is not a valid selector` };
    const matches = hits.filter((it) => !it.missing);
    if (!matches.length) return { id: e.id, value: null, why: `${e.selector} matched nothing in the section` };
    const index = e.index ?? 0;
    const gap = e.measure === 'gapX' || e.measure === 'gapY';
    const picked = gap ? [matches[index], matches[index + 1]] : [matches[index]];
    if (picked.some((it) => !it)) {
      return { id: e.id, value: null, why: gap ? `${e.selector} has ${matches.length} match(es), a gap needs two from index ${index}` : `${e.selector} has ${matches.length} match(es), no index ${index}` };
    }
    if (picked.some((it) => !it.w || !it.h)) return { id: e.id, value: null, why: `${e.selector} has a zero-size box` };
    const [a, b] = picked;
    if (e.image && !MEDIA.has(a.tag) && !a.bgi) return { id: e.id, value: null, why: `${e.selector} picked <${a.tag}>, which shows no image: measure an image node on its img, picture, video, svg or canvas, or on the element whose background-image it is` };
    const [padL, padR] = e.contentBox ? [padOf(a, 3) || 0, padOf(a, 1) || 0] : [0, 0];
    const value = {
      width: () => a.w - padL - padR,
      height: () => a.h,
      left: () => a.x + padL - section.x,
      right: () => section.w - (a.x - section.x + a.w) + padR,
      top: () => a.y - section.y,
      gapX: () => b.x - (a.x + a.w),
      gapY: () => b.y - (a.y + a.h),
    }[e.measure]?.() ?? padOf(a, PADDING[e.measure]);
    return e.contentBox && (padL || padR) ? { id: e.id, value, box: `content box (padding ${padL}/${padR} out: the Figma frame paints nothing)` } : { id: e.id, value };
  });
}

// A fixedHeight entry (checks.mjs: a root FIXED in height in Figma) is held to the Figma height, or to natural (the
// element's height with height: auto and min-height: 0, its content's own) when that is taller: a box that collapses
// to its content or is stretched past what the content needs fails.
export function judge(entry, want, got, why, natural) {
  const tol = entry.tolerancePx ?? 1;
  if (got === null || got === undefined) return { status: 'FAIL', detail: `unmeasurable: ${why}` };
  const measured = Number.isFinite(natural);
  const target = entry.fixedHeight && measured ? Math.max(want, natural) : want;
  const note = entry.fixedHeight ? `; fixed in Figma, natural ${measured ? fmt(natural) : 'not measured'}` : '';
  const detail = `${fmt(got)} vs ${fmt(target)} (±${tol}${note})`;
  const ok = Math.abs(got - target) <= tol + 1e-9 && (!entry.fixedHeight || measured);
  return { status: ok ? 'PASS' : 'FAIL', detail };
}

// In the page: the natural height of each { sel, index } (the match's height with height: auto and min-height: 0, its
// inline styles put back after), or null when it matches nothing.
export function naturalHeights(list) {
  return list.map(({ sel, index }) => {
    const el = document.querySelectorAll(sel)[index];
    if (!el) return null;
    const { height, minHeight } = el.style;
    el.style.height = 'auto';
    el.style.minHeight = '0';
    const h = Math.round(el.getBoundingClientRect().height);
    el.style.height = height;
    el.style.minHeight = minHeight;
    return h;
  });
}

// checks is validateChecks(...).sections; join is runJoin's result (its sections hold the selectors). On a preview an
// entry is measured by its previewSelector, else the one prepare derived (derivedSelector). Each result carries root, the checks root it was measured
// against. Writes <out>/geometry.json.
export async function runGeometry({ target, join: joined, checks, boxes, tokens, out }) {
  const selectorOf = new Map(joined.sections.map((s) => [s.slot, s.selector]));
  const planned = [];
  for (const [slot, section] of Object.entries(checks)) {
    for (const entry of section.geometry) {
      const rootId = section.roots[entry.width];
      const rootBox = rootId ? boxes.roots[rootId]?.box : null;
      const base = { slot, id: entry.id, measure: entry.measure, node: entry.token !== undefined ? null : (entry.nodes?.[0] ?? entry.node ?? null), root: rootId ?? null };
      let want = null;
      let source = null;
      try {
        ({ want, source } = expected(entry, rootBox, tokens));
      } catch (e) {
        planned.push({ entry, slot, base, error: e.message });
        continue;
      }
      const nodeBox = entry.node !== undefined ? findBox(rootBox, entry.node) : null;
      const image = Boolean(nodeBox && isImageBox(nodeBox));
      const row = entry.measure === 'width' && entry.node !== undefined ? kitRow(rootBox, entry.node, (section.absent ?? []).map((a) => a.node)) : null;
      const selector = derivedSelector(target, slot, 'geometry', entry);
      const contentBox = contentBoxFor({ regime: target.regime, measure: entry.measure, selector, entrySelector: entry.selector, nodeBox });
      planned.push({ entry, slot, base, want, source, image, row, contentBox, sectionSel: selectorOf.get(slot), selector });
    }
  }

  const widths = [...new Set(planned.filter((p) => !p.error).map((p) => p.entry.width))];
  const measured = new Map();
  if (widths.length) {
    const { measureInPage } = await loadMeasureLive();
    const browser = await openPlain();
    try {
      for (const width of widths) {
        const at = planned.filter((p) => !p.error && p.entry.width === width);
        const sels = [...new Set(at.flatMap((p) => [p.sectionSel, scopeSelector(p.sectionSel, p.selector)]))];
        const page = await target.open(browser, width);
        try {
          const { items } = await page.evaluate(measureInPage, { sels, all: true });
          for (const sectionSel of new Set(at.map((p) => p.sectionSel))) {
            const own = at.filter((p) => p.sectionSel === sectionSel);
            observed(own.map((p) => ({ ...p.entry, selector: p.selector, image: p.image, contentBox: p.contentBox })), items, sectionSel).forEach((o, i) => {
              const p = own[i];
              measured.set(p, p.row ? { ...o, pageN: pageRow(items, scopeSelector(sectionSel, p.selector), p.entry.index ?? 0) } : o);
            });
          }
          const fixed = at.filter((p) => p.entry.fixedHeight);
          if (fixed.length) {
            const heights = await page.evaluate(naturalHeights, fixed.map((p) => ({ sel: scopeSelector(p.sectionSel, p.selector), index: p.entry.index ?? 0 })));
            fixed.forEach((p, i) => { measured.get(p).natural = heights[i]; });
          }
        } finally { await page.context().close(); }
      }
    } finally { await browser.close(); }
  }

  const results = planned.map((p) => {
    if (p.error) return { ...p.base, want: null, got: null, status: 'FAIL', detail: p.error };
    const o = measured.get(p);
    const want = rowWant(p.want, p.row, o.pageN);
    if (want !== p.want) {
      const j = judge(p.entry, want, o.value, o.why, o.natural);
      const shared = o.pageN > p.row.n ? `${o.pageN} in a row` : `${p.row.filled} filled, the rest absent`;
      return { ...p.base, want: fmt(want), got: o.value, row: { figma: p.row.n, page: o.pageN, filled: p.row.filled }, ...j, detail: `${j.detail}; ${shared}, Figma draws ${p.row.n}${o.box ? `; ${o.box}` : ''}` };
    }
    const j = judge(p.entry, p.want, o.value, o.why, o.natural);
    return { ...p.base, want: p.want, got: o.value, ...(p.entry.fixedHeight ? { natural: o.natural ?? null } : {}), ...j, ...(o.box ? { detail: `${j.detail}; ${o.box}` } : {}) };
  });
  const result = { pass: results.every((r) => r.status === 'PASS'), results };
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, 'geometry.json'), `${JSON.stringify({ version: 1, url: target.url, regime: target.regime, checksStamp: stampsOf(checks), ...result }, null, 2)}\n`);
  return result;
}
