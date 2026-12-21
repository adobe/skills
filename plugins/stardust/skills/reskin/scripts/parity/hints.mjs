// skills/reskin/scripts/parity/hints.mjs — per-slot layout hints from the source measurements the parity gate caches
// (replica source-spec: sections[] bands, nodes[] boxes, per width). stream-render lays out a slot from these where
// mapping.json is silent, so the render aims at exactly what parity/layout.mjs judges: the same columns(), bodySize(),
// luminance(), assetKey() and RULES. Arrangement only — never colour or font. Pure.
import { RULES, columns, bodySize, luminance, assetKey } from './layout.mjs';

export const normText = (t) => String(t || '').toLowerCase().replace(/\s+/g, ' ').trim().slice(0, 24);
const px = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const inMain = (x) => !x.region || x.region === 'main';
const textOf = (n) => n.text ?? (n.children || []).map(textOf).join(' ');

/** slot id → spec section index. One-to-one, in source order: each slot searches only bands after the last match. */
export function matchSlots(model, spec) {
  const out = new Map();
  const bands = (spec?.sections || []).filter(inMain);
  let from = 0;
  for (const s of model?.sections || []) {
    const st = normText(s.visibleText ?? (s.ordered || []).map(textOf).join(' '));
    const imageLed = s.ordered?.[0]?.kind === 'image';
    // An image-led slot's band is the one holding its lead image (background included), whatever text it opens with (a
    // phone-only control); an empty spacer before it is not.
    const lead = imageLed && assetKey(s.ordered[0].currentSrc || s.ordered[0].src || '');
    const holds = (b) => !!lead && (spec.nodes || []).some((n) => n.section === b.i && n.src && assetKey(n.src) === lead);
    for (let k = from; k < bands.length; k += 1) {
      const bt = normText(bands[k].firstText);
      const textHit = (x) => !!x && !!st && (st.startsWith(x) || x.startsWith(st));
      // An empty band goes to an image-led slot unless the next band with text is the slot's own, or a later band holds
      // the slot's lead image.
      const next = bt ? null : bands.slice(k + 1).find((x) => normText(x.firstText));
      const later = !bt && !holds(bands[k]) && bands.slice(k + 1).some(holds);
      const hit = holds(bands[k]) || (bt ? textHit(bt) : imageLed && !later && !(next && textHit(normText(next.firstText))));
      if (hit) { out.set(s.slot, bands[k].i); from = k + 1; break; }
    }
  }
  return out;
}

/**
 * slot id → spec section index for the slots matchSlots leaves out because they start inside a band an earlier slot
 * matched (the source wraps several slots in one band): the one main band holding the slot's first text node, by its
 * text. Only text-level hints (size, display) come from it — the band's backdrop, height, columns and placement are
 * the other slot's. A first text found in no band or in several gives nothing.
 */
export function textBands(model, spec, matched = matchSlots(model, spec)) {
  const out = new Map();
  const nodes = (spec?.nodes || []).filter(inMain);
  for (const s of model?.sections || []) {
    if (matched.has(s.slot)) continue;
    const first = (s.ordered || []).find((n) => normText(textOf(n)));
    const k = first && normText(textOf(first));
    if (!k) continue;
    const held = new Set(nodes.filter((n) => (n.kind === 'text' || n.kind === 'control') && normText(n.text) === k).map((n) => n.section));
    if (held.size === 1) out.set(s.slot, [...held][0]);
  }
  return out;
}

/** The widest row of column intervals (same row and gap rule as columns()), as merged [start, end] intervals. */
function columnRow(nodes, width) {
  const minW = RULES.colMinW[width] ?? (width >= 900 ? RULES.colMinW[1440] : RULES.colMinW[360]);
  const ns = nodes.filter((n) => (n.kind === 'text' || n.kind === 'image') && n.w >= minW && n.h > 0);
  let best = [];
  for (const n of ns) {
    const row = ns.filter((m) => m.y < n.y + n.h && n.y < m.y + m.h).map((m) => [m.x, m.x + m.w]).sort((a, b) => a[0] - b[0]);
    const merged = [];
    for (const [a, b] of row) {
      const last = merged[merged.length - 1];
      if (last && a < last[1] + RULES.colGap) last[1] = Math.max(last[1], b); else merged.push([a, b]);
    }
    if (merged.length > best.length) best = merged;
  }
  return best;
}

/** 12-column spans from interval widths; equal spans when the rounded shares do not sum to 12. */
function spansOf(row) {
  if (row.length < 2) return null;
  const ws = row.map(([a, b]) => b - a); const sum = ws.reduce((a, b) => a + b, 0);
  const spans = ws.map((w) => Math.max(1, Math.round((w / sum) * 12)));
  return spans.reduce((a, b) => a + b, 0) === 12 ? spans : ws.map(() => Math.floor(12 / ws.length));
}

/** Each text, link or image node's column in row (index of the interval holding it), -1 when it spans more than one, its top y and bottom b, h on a heading, c on a link; null under 2 columns. */
function placeOf(nodes, row) {
  if (row.length < 2) return null;
  const out = [];
  for (const n of nodes) {
    if (!['text', 'image', 'control'].includes(n.kind) || !(n.w > 0)) continue;
    const k = n.kind === 'image' ? (n.src ? assetKey(n.src) : '') : normText(n.text);
    if (!k) continue;
    const hit = row.map(([a, b], j) => (n.x < b && a < n.x + n.w ? j : -1)).filter((j) => j >= 0);
    out.push({ k, col: hit.length === 1 ? hit[0] : -1, y: Math.round(n.y), b: Math.round(n.y + n.h), ...(n.kind === 'text' && /^h[1-6]$/.test(n.tag) ? { h: true } : {}), ...(n.kind === 'control' ? { c: true } : {}) });
  }
  return out;
}

/** Each run of source rows with its own columns: nodes that overlap in height form a row; rows next to each other with the
 * same number of columns overlapping column by column are one region, a single-column row ends one. Every node is placed
 * in its region and column (r -1, col -1: full width), small nodes by the row they sit in. { shapes: [{ spans, gap }], place } or null. */
function rowsOf(nodes, width) {
  const minW = RULES.colMinW[width] ?? (width >= 900 ? RULES.colMinW[1440] : RULES.colMinW[360]);
  const all = nodes.filter((n) => ['text', 'image', 'control'].includes(n.kind) && n.w > 0 && n.h > 0);
  const big = all.filter((n) => n.w >= minW).sort((a, b) => a.y - b.y);
  const groups = [];
  for (const n of big) {
    const g = groups.find((q) => q.nodes.some((m) => m.y < n.y + n.h && n.y < m.y + m.h));
    if (g) g.nodes.push(n); else groups.push({ nodes: [n] });
  }
  for (const g of groups) {
    const iv = [];
    for (const [a, b] of g.nodes.map((m) => [m.x, m.x + m.w]).sort((p, q) => p[0] - q[0])) {
      const last = iv[iv.length - 1];
      if (last && a < last[1] + RULES.colGap) last[1] = Math.max(last[1], b); else iv.push([a, b]);
    }
    g.iv = iv; g.top = Math.min(...g.nodes.map((m) => m.y)); g.bottom = Math.max(...g.nodes.map((m) => m.y + m.h));
  }
  const regions = [];
  for (const g of groups.sort((a, b) => a.top - b.top)) {
    const prev = regions[regions.length - 1];
    if (g.iv.length < 2) { regions.push(null); continue; }
    if (prev && prev.iv.length === g.iv.length && prev.iv.every(([a, b], j) => a < g.iv[j][1] && g.iv[j][0] < b)) {
      prev.iv = prev.iv.map(([a, b], j) => [Math.min(a, g.iv[j][0]), Math.max(b, g.iv[j][1])]); prev.bottom = Math.max(prev.bottom, g.bottom); prev.groups.push(g);
    } else if (prev && g.iv.length < prev.iv.length && new Set(g.iv.map(([a, b]) => prev.iv.findIndex(([c, d]) => a >= c - 1 && b <= d + 1))).size === g.iv.length
      && g.iv.every(([a, b]) => prev.iv.some(([c, d]) => a >= c - 1 && b <= d + 1))) {
      // A row of fewer cells, each inside its own column of the region above (buttons under some of its cards), is that region's.
      prev.bottom = Math.max(prev.bottom, g.bottom); prev.groups.push(g);
    } else regions.push({ iv: g.iv.map((x) => [...x]), top: g.top, bottom: g.bottom, groups: [g] });
  }
  const rs = regions.filter(Boolean);
  if (!rs.length) return null;
  // A small node in a region's height overlapping one column, and clear of its neighbours, widens that column to hold it.
  for (const q of rs) for (const n of all) {
    const mid = n.y + n.h / 2;
    if (n.w >= minW || mid < q.top || mid > q.bottom) continue;
    const hit = q.iv.flatMap(([a, b], j) => (n.x < b && n.x + n.w > a ? [j] : []));
    if (hit.length !== 1) continue;
    const j = hit[0];
    if (n.x >= (q.iv[j - 1]?.[1] ?? -Infinity) && n.x + n.w <= (q.iv[j + 1]?.[0] ?? Infinity)) q.iv[j] = [Math.min(q.iv[j][0], n.x), Math.max(q.iv[j][1], n.x + n.w)];
  }
  const place = [];
  for (const n of all) {
    const k = n.kind === 'image' ? (n.src ? assetKey(n.src) : '') : normText(n.text);
    if (!k) continue;
    const mid = n.y + n.h / 2;
    let r = rs.findIndex((q) => q.groups.some((g) => g.nodes.includes(n)));
    if (r < 0 && n.w < minW) r = rs.findIndex((q) => mid >= q.top && mid <= q.bottom);
    // An icon set just above a region (within its own height, over its link) heads the column under it.
    if (r < 0 && n.w < minW && n.kind === 'image') r = rs.findIndex((q) => q.top - (n.y + n.h) >= 0 && q.top - (n.y + n.h) <= n.h);
    const col = r < 0 ? -1 : rs[r].iv.findIndex(([a, b]) => n.x >= a - 1 && n.x + n.w <= b + 1);
    // ln: the line of its region the node sits on (a region of rows with the same columns has one line per row).
    const gs = r < 0 ? [] : rs[r].groups;
    let ln = gs.findIndex((g) => g.nodes.includes(n)); if (ln < 0) ln = gs.findIndex((g) => mid >= g.top && mid <= g.bottom);
    place.push({ k, r: col < 0 ? -1 : r, col, y: Math.round(n.y), b: Math.round(n.y + n.h), ...(col >= 0 && ln >= 0 ? { ln } : {}), ...(n.kind === 'text' && /^h[1-6]$/.test(n.tag) ? { h: true } : {}), ...(n.kind === 'control' ? { c: true } : {}) });
  }
  const shapes = rs.map((q) => ({ spans: spansOf(q.iv), gap: Math.round(Math.min(...q.iv.slice(1).map(([a], j) => a - q.iv[j][1]))) }));
  return { shapes, place };
}

/** Whether the source lines up its cards' buttons at the foot of a row (ctaFloor): in a region of columns, the buttons
 * grouped by their bottom edge (within 6px) each make a group of two or more columns. One out of line, and it doesn't. */
function ctaFloorOf(rows) {
  const byR = new Map();
  for (const p of rows?.place || []) if (p.c && p.r >= 0 && p.col >= 0) (byR.get(p.r) || byR.set(p.r, []).get(p.r)).push(p);
  return [...byR.values()].some((cs) => {
    const groups = [];
    for (const p of cs.sort((a, b) => a.b - b.b)) {
      const g = groups.at(-1);
      if (g && p.b - g.at(-1).b <= 6) g.push(p); else groups.push([p]);
    }
    return groups.every((g) => new Set(g.map((p) => p.col)).size >= 2);
  });
}

/** Images the source sets beside their text: { [assetKey]: { side, share, gap, texts } }. A text or link is beside an image
 * when its middle falls in the image's height and it starts within besideGap of the image's edge (or shares a left edge
 * with one that does, on the image's left); side is the image's. Icons aside. Null when none. */
function besideOf(ns) {
  const out = {}; const G = 48;
  const imgs = ns.filter((m) => m.kind === 'image' && m.w > 0 && m.h > 0);
  const onImage = (t) => imgs.some((m) => t.x >= m.x && t.x + t.w <= m.x + m.w && t.y >= m.y && t.y + t.h <= m.y + m.h);
  // Text set on an image (a tile's title over its picture) is that image's, never beside another.
  const txt = ns.filter((n) => ['text', 'control'].includes(n.kind) && n.w > 0 && n.h > 0 && normText(n.text) && !onImage(n));
  for (const m of ns) {
    if (m.kind !== 'image' || !m.src || !(m.w >= RULES.iconShrinkPx[0]) || !(m.h > 0)) continue;
    const inY = txt.filter((t) => t.y + t.h / 2 >= m.y && t.y + t.h / 2 <= m.y + m.h);
    const right = inY.filter((t) => t.x - (m.x + m.w) >= 0 && t.x - (m.x + m.w) <= G);
    const near = inY.filter((t) => t.x + t.w <= m.x && m.x - (t.x + t.w) <= G);
    const left = inY.filter((t) => t.x + t.w <= m.x && near.some((u) => Math.abs(u.x - t.x) <= 2));
    const [side, ts] = right.length && !left.length ? ['left', right] : left.length && !right.length ? ['right', left] : [];
    if (!side) continue;
    const l = Math.min(m.x, ...ts.map((t) => t.x)); const r = Math.max(m.x + m.w, ...ts.map((t) => t.x + t.w));
    const gap = side === 'left' ? Math.min(...ts.map((t) => t.x)) - (m.x + m.w) : m.x - Math.max(...ts.map((t) => t.x + t.w));
    out[assetKey(m.src)] = { side, share: Math.round((100 * m.w) / (r - l)), gap: Math.round(gap), texts: [...new Set(ts.sort((a, b) => a.y - b.y).map((t) => normText(t.text)))] };
  }
  return Object.keys(out).length ? out : null;
}

/** { [slot]: Hint } — see the reskin layout-parity spec § Section 1. specs = { 1440: spec|null, 360: spec|null }. */
export function slotHints(model, specs) {
  const hints = {}; const textSize = new Map(); const marked = new Map(); const smallText = new Map(); const headLevels = new Map(); const besideSm = new Map(); const shown = new Map(); const counts = new Map(); const controls = new Map();
  const get = (slot) => (hints[slot] ||= { cols: {}, spans: null, gap: null, place: null, tone: null, bgMedia: false, minH: null, display: [], media: [], size: null, ctaRow: false, ctaFloor: false, rows: null, bgSrc: null, bgTop: null, measure: null, inset: null, beside: null, imgRow: null, reveal: null, wide: null, stripSm: null });
  for (const [wKey, spec] of Object.entries(specs || {})) {
    if (!spec) continue;
    const width = Number(wKey);
    const nodes = (spec.nodes || []).filter(inMain);
    const body = bodySize(nodes);
    const bands = new Map((spec.sections || []).map((b) => [b.i, b]));
    const texts = nodes.filter((n) => n.kind === 'text' && n.w > 0);
    const pageL = texts.length ? Math.min(...texts.map((n) => n.x)) : 0;
    const pageW = texts.length ? Math.max(...texts.map((n) => n.x + n.w)) - pageL : 0;
    // The slot's own text marks (capture: small, emphasis large).
    const slotText = (h, slot) => {
      const ordered = model?.sections?.find((x) => x.slot === slot)?.ordered || [];
      if (!smallText.has(h)) smallText.set(h, new Set(ordered.filter((n) => n.small && n.kind === 'paragraph').map((n) => normText(n.text ?? '')).filter(Boolean)));
      if (!marked.has(h)) marked.set(h, new Set(ordered.filter((n) => n.emphasis === 'large').map((n) => normText(n.text ?? '')).filter(Boolean)));
    };
    // Text-level hints, keyed by text: display text (judged at 1440) and each heading's and text's size over body text.
    const textLevel = (h, ns) => {
      if (width >= 900) {
        for (const n of ns) {
          const f = px(n.fontSize);
          if (n.kind === 'text' && body && f && f >= RULES.emphasisLive * body) { const k = normText(n.text); if (k && !h.display.includes(k)) h.display.push(k); }
        }
      }
      // Each source heading's (and display text's) size over body text, so the render keeps its scale on the kit's body size.
      for (const n of ns) {
        const f = px(n.fontSize); const k = normText(n.text);
        // A link the capture renders as text (a story title) is a control in the source; it sizes like text.
        if (!(body && f && k && (n.kind === 'text' || n.kind === 'control'))) continue;
        const r = Math.round((f / body) * 100) / 100;
        if (n.kind === 'text' && /^h[1-6]$/.test(n.tag)) {
          const sz = ((h.size ||= {})[width] ||= {});
          // Headings that share text at different sizes each keep theirs under their level (<h2>text).
          const lv = ((headLevels.get(h) || headLevels.set(h, {}).get(h))[`${width} ${k}`] ||= {});
          lv[n.tag] = r;
          if (Object.keys(lv).length > 1 && new Set(Object.values(lv)).size > 1) for (const [tag, v] of Object.entries(lv)) sz[`<${tag}>${k}`] = v;
          sz[k] = r;
        }
        else ((textSize.get(h) || textSize.set(h, {}).get(h))[width] ||= {})[k] = r;
      }
    };
    const matched = matchSlots(model, spec);
    for (const [slot, i] of matched) {
      const h = get(slot); const b = bands.get(i); const ns = nodes.filter((n) => n.section === i);
      (shown.get(h) || shown.set(h, {}).get(h))[width] = new Map(ns.filter((n) => n.kind === 'text').map((n) => [normText(n.text), String(n.text || '').trim().length]));
      const seen = ((counts.get(h) || counts.set(h, {}).get(h))[width] = new Map());
      for (const n of ns) { const k = ['text', 'control'].includes(n.kind) && normText(n.text); if (k) seen.set(k, (seen.get(k) || 0) + 1); }
      slotText(h, slot);
      h.cols[width] = columns(ns, width);
      ((controls.get(slot) || controls.set(slot, {}).get(slot))[width] = ns.filter((n) => n.kind === 'control'));
      if (width >= 900) {
        const row = columnRow(ns, width);
        h.spans = spansOf(row);
        h.place = placeOf(ns, row);
        h.rows = rowsOf(ns, width);
        h.ctaFloor = ctaFloorOf(h.rows);
        h.gap = row.length >= 2 ? Math.round(Math.min(...row.slice(1).map(([a], j) => a - row[j][1]))) : null;
        h.beside = besideOf(ns);
        const L = luminance(b.background);
        if (L !== null) h.tone = L < RULES.darkL ? 'dark' : L >= RULES.lightL ? 'light' : null;
        // Buttons the source sets side by side: two or more controls sharing a top, apart.
        const ctl = ns.filter((n) => n.kind === 'control' && n.w > 0);
        // The photo the source paints the band with (a background image at least half the page wide): the slot's backdrop.
        const bg = ns.filter((n) => n.bg && n.src && n.w >= width / 2).sort((a, c) => c.w * c.h - a.w * a.h)[0];
        if (bg) h.bgSrc = bg.src;
        h.ctaRow = ctl.some((a) => ctl.some((c) => c !== a && Math.abs(c.y - a.y) <= 4 && (c.x >= a.x + a.w || a.x >= c.x + c.w)));
        // A single column of text the source centres in well under the page's text width keeps that share (measure).
        const tx = ns.filter((n) => n.kind === 'text' && n.w > 0);
        if (h.cols[width] === 1 && tx.length && pageW > 0) {
          const l = Math.min(...tx.map((n) => n.x)); const r = Math.max(...tx.map((n) => n.x + n.w));
          // Centred on the page's text, or on the viewport when a hero's text runs further out than the rest.
          const mid = (l + r) / 2;
          if (r - l <= 0.8 * pageW && Math.min(Math.abs(mid - (pageL + pageW / 2)), Math.abs(mid - width / 2)) <= 24) h.measure = `${Math.round((100 * (r - l)) / pageW)}%`;
        }
        for (const n of ns) if (n.kind === 'image' && n.src && n.w >= RULES.iconShrinkPx[0]) { const k = assetKey(n.src); if (!h.media.includes(k)) h.media.push(k); }
      }
      textLevel(h, ns);
      // On a phone, a wide photo (background or the image the source swaps in) that fills only a strip of the band sits above the text (bgTop).
      // Images the source sets side by side at the same size: how many share each one's row (imgRow).
      const pics = ns.filter((n) => n.kind === 'image' && !(n.bg && n.w >= width / 2) && n.src && n.w >= RULES.iconShrinkPx[0] && n.h > 0);
      for (const m of pics) {
        const k = assetKey(m.src);
        ((h.imgRow ||= {})[k] ||= {})[width] = pics.filter((o) => Math.abs(o.y - m.y) <= 4 && Math.abs(o.w - m.w) <= 4 && Math.abs(o.h - m.h) <= 4).length;
      }
      if (width < 900) {
        besideSm.set(h, new Set(Object.keys(besideOf(ns) || {})));
        const top = ns.filter((n) => (n.bg || n.kind === 'image') && n.src && n.w >= width / 2).sort((a, c) => c.w * c.h - a.w * a.h)[0];
        if (top && top.h < 0.6 * b.h) h.bgTop = { w: Math.round(top.w), h: Math.round(top.h) };
        // A photo whose text runs on just below it (within 40px, under its width) is a strip above that text here, whatever it is at desktop (stripSm).
        const texts = ns.filter((n) => n.kind === 'text' && n.w > 0 && n.h > 0);
        const strips = pics.filter((m) => texts.some((n) => n.x < m.x + m.w && n.x + n.w > m.x && n.y >= m.y + m.h - 4 && n.y - (m.y + m.h) <= 40));
        if (strips.length) h.stripSm = [...new Set([...(h.stripSm || []), ...strips.map((m) => assetKey(m.src))])];
      }
      // The space the source leaves above and below the band's content (inset [top, bottom]); background media aside.
      const vis = ns.filter((n) => !n.bg && n.h > 0 && n.w > 0);
      if (vis.length) h.inset = { ...(h.inset || {}), [width]: [Math.max(0, Math.min(...vis.map((n) => n.y)) - b.y), Math.max(0, b.y + b.h - Math.max(...vis.map((n) => n.y + n.h)))] };
      if (/image\(|gradient/i.test(b.background || '') || ns.some((n) => n.bg)) {
        h.bgMedia = true;
        h.minH = { ...(h.minH || {}), [width]: b.h };
      }
    }
    // A slot that starts inside a band an earlier slot matched takes that band's text-level hints only (textBands).
    for (const [slot, i] of textBands(model, spec, matched)) {
      const h = get(slot);
      slotText(h, slot);
      textLevel(h, nodes.filter((n) => n.section === i));
    }
  }
  // Display is judged at 1440; its size is kept at every width, as is that of text the capture marks large.
  for (const [h, byW] of textSize) {
    for (const [w, sizes] of Object.entries(byW)) {
      for (const k of new Set([...h.display, ...(marked.get(h) || [])])) if (sizes[k] && !h.size?.[w]?.[k]) ((h.size ||= {})[w] ||= {})[k] = sizes[k];
    }
  }
  // Text the capture marks small (under its page-wide body mode) that the source sets at body size or larger here keeps body size (notSmall).
  for (const [h, byW] of textSize) {
    const small = smallText.get(h); const sizes = byW[1440];
    if (!small?.size || !sizes) continue;
    const keep = [...small].filter((k) => sizes[k] >= 1);
    if (keep.length) h.notSmall = [...new Set([...(h.notSmall || []), ...keep])];
  }
  // An image beside its text stays beside it on phones only where the source keeps it there at 360.
  for (const h of Object.values(hints)) for (const [k, b] of Object.entries(h.beside || {})) b.sm = !!besideSm.get(h)?.has(k);
  for (const h of Object.values(hints)) if (!Object.values(h.imgRow || {}).some((r) => r[1440] >= 2)) h.imgRow = null;
  // Body text (40+ characters) the source shows on phones but not at 1440: a panel it reveals on hover there (reveal).
  for (const [h, s] of shown) {
    const k = s[1440] && s[360] ? [...s[360]].filter(([x, len]) => len >= 40 && !s[1440].has(x)).map(([x]) => x) : [];
    h.reveal = k.length ? k : null;
  }
  // Text the source shows at 1440 but not on phones (articles past the first): how many of its last occurrences to hide there (wide).
  for (const [h, c] of counts) {
    if (!c[1440] || !c[360]) continue;
    const w = Object.fromEntries([...c[1440]].filter(([k, n]) => n > (c[360].get(k) || 0)).map(([k, n]) => [k, n - (c[360].get(k) || 0)]));
    h.wide = Object.keys(w).length ? w : null;
  }
  // Capture tiles the source turns into tabs on a phone (tabsSm, the tab labels): at 360 one row of controls across
  // the band whose labels are, one to one and in order, each tile's first text, and none of them a control at 1440
  // (the source shows the tiles as columns there).
  for (const [slot, byW] of controls) {
    const sec = model?.sections?.find((x) => x.slot === slot);
    if (!(sec?.tiles?.length >= 2) || !byW[360] || !byW[1440] || !hints[slot]) continue;
    const heads = sec.tiles.map((t) => normText(textOf(sec.ordered?.[t.range[0]] || {})));
    if (!heads.every(Boolean) || new Set(heads).size !== heads.length) continue;
    const row = heads.map((k) => byW[360].filter((n) => normText(n.text) === k));
    if (!row.every((c) => c.length === 1)) continue;
    const tabs = row.map((c) => c[0]);
    const ys = tabs.map((n) => n.y);
    if (Math.max(...ys) - Math.min(...ys) > 4 || tabs.some((n, k) => k && n.x <= tabs[k - 1].x)) continue;
    if (byW[1440].some((n) => heads.includes(normText(n.text)))) continue;
    hints[slot].tabsSm = tabs.map((n) => String(n.text).trim());
  }
  return hints;
}
