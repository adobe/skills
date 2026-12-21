// skills/reskin/scripts/parity/layout.mjs — the parity gate's donor-aware layout verdict. Input: the record
// `source-spec.mjs compare --json` writes (replica's strict pass / fail is ignored). A reskin keeps the source's
// structure and changes its look, so this judges structure only — bands, height, columns, image size and side,
// large text, dark / light band tone — and never colour or font family. Pure.

/** Every threshold in one place (gates.md § (f)); calibrated on real pages, not guessed per run. */
export const RULES = {
  minSectionH: 100, // a band shorter than this is not judged for height
  hRatio: [0.5, 2.0], // render / source band content height
  bandHRatio: [0.8, 1.25], // … unless the whole band (padding in) is this close
  pageHRatio: [0.6, 1.6], // render / source page height, n/a band deltas removed
  headerHRatio: 1.5, // a header this much taller has wrapped
  colMinW: { 1440: 120, 360: 80 }, // a node narrower than this is not a column
  colGap: 16, // x-intervals closer than this are one column (a 16px donor gutter is two)
  inlineGap: 32, // … or this, for one-line pieces of a line of text, one a link (a breadcrumb)
  bodyMin: 12, // text smaller than this (footnotes, legal) is never the body size
  imgAreaRatio: [0.25, 4],
  imgShareDelta: 0.25, // change in an image's share of the page width
  iconShrinkPx: [120, 48], // a source image ≥ [0] wide rendered < [1] wide has become an icon
  sideMin: 0.15, // an image is beside its text only when their centres are this share of the width apart
  emphasisLive: 1.6, // source text ≥ this × body size is emphasised …
  emphasisBuild: 1.3, // … and must render ≥ this × body size
  darkL: 0.25,
  lightL: 0.6,
};

const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const clip = (s, n = 48) => { const t = String(s == null ? '' : s).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const r2 = (n) => Math.round(n * 100) / 100;

/** WCAG relative luminance of a CSS rgb()/rgba() colour; null for none, transparent (alpha < 0.5) or unparseable. */
export function luminance(css) {
  const m = String(css || '').match(/rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+%?))?\s*\)/i);
  if (!m) return null;
  if (m[4] !== undefined) { const a = m[4].endsWith('%') ? parseFloat(m[4]) / 100 : parseFloat(m[4]); if (a < 0.5) return null; }
  const lin = (c) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  const [r, g, b] = [m[1], m[2], m[3]].map(Number).map(lin);
  return r2(0.2126 * r + 0.7152 * g + 0.0722 * b);
}

// A link whose box is no taller than its lines is running text; a padded link is a button.
const textLink = (n) => n.kind === 'control' && n.role === 'link' && n.lines > 0 && n.h <= n.lines * (num(n.lineHeight) || num(n.fontSize) * 1.2 || 24) + 4;

/**
 * The most columns any horizontal run of the band has: text, text-link and image nodes ≥ colMinW wide, x-intervals
 * merged under colGap. compare records whole pixels, so a gap is read 1px short (a 16px gutter between 382.67px
 * cards reads 15px): a gap within 1px of colGap counts as colGap.
 */
export function columns(nodes, width) {
  const minW = RULES.colMinW[width] ?? (width >= 900 ? RULES.colMinW[1440] : RULES.colMinW[360]);
  const ns = nodes.filter((n) => (n.kind === 'text' || n.kind === 'image' || textLink(n)) && n.w >= minW && n.h > 0);
  let best = ns.length ? 1 : 0;
  for (const n of ns) {
    const row = ns.filter((m) => m.y < n.y + n.h && n.y < m.y + m.h).sort((a, b) => a.x - b.x);
    const inline = (p, m) => p && p.lines === 1 && m.lines === 1 && (textLink(p) || textLink(m)) && Math.abs(p.y - m.y) <= 4;
    let count = 0; let end = -Infinity; let prev = null;
    for (const m of row) { if (m.x + 1 >= end + (inline(prev, m) ? RULES.inlineGap : RULES.colGap)) { count += 1; end = m.x + m.w; } else end = Math.max(end, m.x + m.w); prev = m; }
    best = Math.max(best, count);
  }
  return best;
}

/** Median font size of the p / li text nodes at least bodyMin (all of them when none is) — the body size large text is measured against. */
export function bodySize(nodes) {
  const all = nodes.filter((n) => n.kind === 'text' && (n.tag === 'p' || n.tag === 'li')).map((n) => num(n.fontSize)).filter((v) => v).sort((a, b) => a - b);
  const big = all.filter((v) => v >= RULES.bodyMin); const s = big.length ? big : all;
  if (!s.length) return null;
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

const key = (t) => clip(t, 24).toLowerCase();
const SIZE_PARAMS = /^(w|h|width|height|wid|hei|q|quality|fmt|format|dpr|fit|crop|auto|scale|size|resize)$/i;
/** One image asset across renditions: the path up to an AEM /jcr:content rendition; width/format params dropped, any other query kept. */
export function assetKey(src) {
  const [u, q = ''] = String(src || '').split('#')[0].split('?');
  const keep = q.split('&').filter((kv) => kv && !SIZE_PARAMS.test(kv.split('=')[0])).sort().join('&');
  return `${u.split('/jcr:content/')[0] || u}${keep ? `?${keep}` : ''}`.toLowerCase();
}
function behaviourOf(behaviours, ...texts) {
  if (!behaviours) return [];
  for (const t of texts) {
    const k = key(t); if (!k) continue;
    for (const [bk, kinds] of behaviours) { const b = key(bk); if (b && (b.startsWith(k) || k.startsWith(b))) return kinds; }
  }
  return [];
}
const norm = (t) => String(t == null ? '' : t).replace(/\s+/g, ' ').trim().toLowerCase();
const nodeKey = (n) => (n.kind === 'image' && n.src ? `img:${assetKey(n.src)}` : (norm(n.text) ? `txt:${norm(n.text)}` : null));

/**
 * One source band the render splits over several sections (one section per slot, as a Figma join requires, where
 * the source wraps the slots in one band). source-spec compare pairs a band with one section and nodes only inside
 * paired sections, so the band's other content reads as missing and the sections holding it as extra. An unpaired
 * build section right after a paired one folds into it when at least half of its text and image nodes are the
 * band's missing nodes, by text or image asset; those nodes are paired again, and the band is judged whole against
 * the group (span, nodes, every member's tone, content height less every member's padding). A section paired by
 * position only (how `order`) with a band of none of its nodes goes to the band before on the same evidence; its
 * band is then judged on its own. A band no section is paired with takes the unpaired section right after it on the
 * same evidence. A section without that evidence stays `extra-section`. Pure: returns
 * { cmp, folded: [{ section, build: [i…] }] } without changing the input.
 */
export function foldSplitBands(cmp) {
  const missing = [...(cmp.missing || [])]; const extra = [...(cmp.extra || [])]; const nodes = [...(cmp.nodes || [])];
  const main = (b) => (b.region || 'main') === 'main';
  // A source spacer (no text, node or background image) paired by position with a build section is no pair: the
  // spacer stays n/a as an empty band does, and the section is unpaired, so it folds on evidence or stays extra.
  const live = [...nodes.map((p) => p.live), ...missing].filter(Boolean);
  const spacer = (b) => !norm(b.firstText) && !/image\(|gradient/i.test(b.background || '') && !live.some((n) => n.section === b.i);
  const rows = (cmp.sections || []).flatMap((r) => (r.live && r.build && main(r.live) && spacer(r.live) && (norm(r.build.firstText) || extra.some((n) => n.section === r.build.i))
    ? [{ ...r, build: null }, { ...r, live: null }] : [r]));
  const keyed = (E) => extra.filter((n) => n.section === E && nodeKey(n));
  const wanted = (L) => { const w = new Map(); for (const m of missing.filter((n) => n.section === L && nodeKey(n))) { const q = w.get(nodeKey(m)) || []; q.push(m); w.set(nodeKey(m), q); } return w; };
  const hits = (E, L) => { const w = wanted(L); return keyed(E).filter((n) => w.get(nodeKey(n))?.length).length; };
  // At least half of section E's unpaired text and image nodes are band L's missing nodes.
  const evidence = (E, L) => { const n = keyed(E).length; return n > 0 && hits(E, L) * 2 >= n; };
  // An `order` row's section that holds band L's content and none of its own band's.
  const claims = (x, L) => x.how === 'order' && main(x.live) && main(x.build) && evidence(x.build.i, L)
    && !hits(x.build.i, x.live.i) && !nodes.some((p) => p.build?.section === x.build.i && p.live?.section === x.live.i);
  // Section E's unpaired nodes move to section B; those that are band L's missing nodes are paired with them.
  const absorb = (E, L, B) => {
    const w = wanted(L);
    for (const n of extra.filter((x) => x.section === E)) {
      const at = extra.indexOf(n); const q = nodeKey(n) && w.get(nodeKey(n));
      const moved = { ...n, section: B };
      if (q?.length) { const m = q.shift(); missing.splice(missing.indexOf(m), 1); extra.splice(at, 1); nodes.push({ section: L, live: m, build: moved, how: 'fold', status: 'ok' }); }
      else extra[at] = moved;
    }
  };
  const out = []; const folded = [];
  for (let k = 0; k < rows.length; k += 1) {
    let r = rows[k]; let adopted = false;
    if (!r.live || !main(r.live)) { out.push(r); continue; }
    if (!r.build) {
      const free = (x) => x && !x.live && x.build && main(x.build) && evidence(x.build.i, r.live.i);
      if (spacer(r.live)) { out.push(r); continue; }
      let p = out.length - 1; while (out[p]?.live && !out[p].build && spacer(out[p].live)) p -= 1;
      let n = k + 1; while (rows[n]?.live && !rows[n].build && spacer(rows[n].live)) n += 1;
      if (free(out[p])) { const [x] = out.splice(p, 1); absorb(x.build.i, r.live.i, x.build.i); r = { ...r, build: x.build, how: 'fold' }; }
      else if (free(rows[n])) { const x = rows[n]; absorb(x.build.i, r.live.i, x.build.i); out.push(...rows.slice(k + 1, n)); r = { ...r, build: x.build, how: 'fold' }; k = n; }
      else { out.push(r); continue; }
      adopted = true;
    }
    const L = r.live.i; const B = r.build.i; const members = [r.build]; const passed = [];
    for (let j = k + 1; j < rows.length; j += 1) {
      const x = rows[j];
      if (x.live && !x.build && spacer(x.live)) { passed.push(x); continue; }
      if (x.live && x.build && claims(x, L)) {
        absorb(x.build.i, L, B); members.push(x.build); out.push(...passed.splice(0));
        rows[j] = { ...x, build: null }; k = j - 1; break; // its band is judged next, on its own
      }
      if (x.live || !x.build || !main(x.build) || !evidence(x.build.i, L)) break;
      absorb(x.build.i, L, B); members.push(x.build); out.push(...passed.splice(0)); k = j;
    }
    if (members.length === 1) { out.push(r); if (adopted) folded.push({ section: L, build: [B] }); continue; }
    const top = Math.min(...members.map((b) => b.y)); const end = Math.max(...members.map((b) => b.y + b.h));
    const pad = (side) => members.reduce((a, b) => a + (num(b[side]) || 0), 0);
    out.push({ ...r, build: { ...members[0], y: top, h: end - top, paddingTop: pad('paddingTop'), paddingBottom: pad('paddingBottom'), members } });
    folded.push({ section: L, build: members.map((b) => b.i) });
  }
  return { cmp: { ...cmp, sections: out, nodes, missing, extra }, folded };
}

/**
 * The slots whose band height a page's Figma geometry checks (stardust/reskin/figma-checks/<slug>.json, figma-gate)
 * assert at the frame `width` is judged against: [{ slot, id }] for every `height` entry on the slot's root
 * (selector `:scope`). An entry without its own width belongs to the section's frame (its `width`, else the desktop
 * frame); a frame under 900px is the phone frame parity measures at 360, one at 900 or more the desktop frame. Pure.
 */
export function figmaHeights(checks, width) {
  const phone = (w) => Number.isFinite(w) && w < 900;
  const out = [];
  for (const [slot, sec] of Object.entries(checks?.sections || {})) {
    for (const e of sec?.geometry || []) {
      if (e?.measure !== 'height' || String(e.selector || '').trim() !== ':scope') continue;
      const w = Number(e.width ?? sec.width ?? NaN);
      if (phone(w) === (width < 900)) out.push({ slot, id: e.id });
    }
  }
  return out;
}

/**
 * figmaHeights' slots on the compare record's rendered bands: Map<build section index, "<slot> <id>">. `boxes`: the
 * render's top-level section[data-slot] boxes at this width ([{ slot, y, h, firstText }], parity-gate's probe). A slot
 * is its band when the band's top and height are within 4px, else the one band with its first text; a slot with no
 * such band stays judged. Pure.
 */
export function assertedBands(heights, boxes, cmp) {
  const builds = (cmp.sections || []).map((r) => r.build).filter((b) => b && (b.region || 'main') === 'main');
  const out = new Map();
  for (const { slot, id } of heights) {
    const box = (boxes || []).find((x) => x.slot === slot);
    if (!box) continue;
    let b = builds.find((x) => Math.abs(x.y - box.y) <= 4 && Math.abs(x.h - box.h) <= 4);
    if (!b && norm(box.firstText)) { const by = builds.filter((x) => key(x.firstText) === key(box.firstText)); if (by.length === 1) [b] = by; }
    if (b) out.set(b.i, `${slot} ${id}`);
  }
  return out;
}

const NA_HEIGHT = { carousel: 'carousel slides', 'carousel-flat': 'carousel flattened', accordion: 'accordion panels open', tabs: 'tab panels open' };
// Source behaviours the render must keep (the spec: carousels and modals always kept).
const KEEP = ['carousel', 'dialog'];

/**
 * Judge one width. `behaviours`: Map<firstText, kinds[]> from the content model (carousel / accordion / tabs / dialog;
 * carousel-flat for a carousel known only from its class). `renderBehaviours`: Map<firstText, kinds[]> from the
 * render's data-behaviour; when given, a source carousel or dialog the render does not keep blocks. `widgets`: the live
 * data widgets (live-widget.mjs) dom-equality found on the source whose counterpart this render still shows —
 * { fields, charts, canvas }: in the one band holding at least that many source form fields (a phone layout may show
 * more), as many missing svg / canvas nodes as the widget draws charts are n/a (drawn at run time), never more.
 * `asserted`: Map<build section index, "<slot> <entry id>"> — the rendered bands whose height a Figma geometry check
 * asserts at this width's frame (figmaHeights, matched to the render by parity-gate): their band height is n/a
 * (figma.geometry holds it, the donor's design), listed and taken out of page-height; every other check still runs.
 * Returns { pass, findings: Finding[], na: [{ section, firstText, check, why }] }.
 * Finding = { section, firstText, check, live, build, hint, blocking }.
 */
export function judgeLayout(input, { width = input.width, behaviours, renderBehaviours, widgets = [], asserted = new Map() } = {}) {
  const { cmp, folded } = foldSplitBands(input);
  const findings = []; const na = [];
  const openWidgets = widgets.map((w) => ({ fields: Object.values(w.fields || {}).reduce((a, n) => a + n, 0), left: (w.charts || 0) + (w.canvas || 0) })).filter((w) => w.fields > 0 && w.left > 0);
  const add = (section, firstText, check, live, build, hint) => findings.push({ section, firstText: clip(firstText), check, live: String(live), build: String(build), hint, blocking: true });
  const rows = cmp.sections || [];
  const pairs = cmp.nodes || [];
  const liveAll = [...pairs.map((p) => p.live), ...(cmp.missing || [])];
  const buildAll = [...pairs.map((p) => p.build), ...(cmp.extra || [])];
  const inMain = (n) => !n.region || n.region === 'main';
  const liveBody = bodySize(liveAll.filter(inMain)); const buildBody = bodySize(buildAll.filter(inMain));
  const empty = (band, nodes) => !String(band.firstText || '').trim() && !/image\(|gradient/i.test(band.background || '') && !nodes.some((n) => n?.section === band.i);
  const renderedAssets = new Set(buildAll.filter((n) => n?.kind === 'image' && n.src).map((n) => assetKey(n.src)));
  let naDh = 0; let lastB = -1;

  for (const r of rows) {
    const s = r.live || r.build;
    if (s.region === 'header' && r.live && r.build && r.live.h > 0 && r.build.h / r.live.h > RULES.headerHRatio) {
      add(s.i, s.firstText, 'header-height', `${r.live.h}px`, `${r.build.h}px`, 'header is taller than the source: the nav wraps or a row was added — tighten the nav at this width');
    }
    if (s.region !== 'main') continue;
    if (!r.build && empty(r.live, liveAll)) continue;
    if (!r.live && empty(r.build, buildAll)) continue;
    if (!r.build) { add(r.live.i, r.live.firstText, 'missing-section', `band ${r.live.i} (${r.live.h}px)`, 'none', 'source band not rendered: check the content-model scope and mapping.json'); continue; }
    if (!r.live) { add(r.build.i, r.build.firstText, 'extra-section', 'none', `band ${r.build.i} (${r.build.h}px)`, 'the render adds a band the source does not have'); continue; }
    const { live: l, build: b } = r;
    if (b.i < lastB) add(l.i, l.firstText, 'order', `band ${l.i}`, `rendered as band ${b.i}`, 'bands are out of source order: check the mapping order');
    lastB = Math.max(lastB, b.i);

    const kinds = behaviourOf(behaviours, l.firstText, b.firstText);
    const naKind = kinds.find((k) => NA_HEIGHT[k]);
    if (renderBehaviours) {
      const kept = behaviourOf(renderBehaviours, b.firstText, l.firstText);
      for (const k of KEEP.filter((x) => kinds.includes(x) && !kept.includes(x))) add(l.i, l.firstText, 'behaviour', k, 'none', `source ${k} not kept: map behaviour "${k}"`);
    }
    const pinned = (b.members || [b]).map((m) => asserted.get(m.i)).find(Boolean);
    if (naKind) { na.push({ section: l.i, firstText: clip(l.firstText), check: 'height', why: NA_HEIGHT[naKind] }); naDh += b.h - l.h; }
    else if (pinned) { na.push({ section: l.i, firstText: clip(l.firstText), check: 'height', why: `height asserted by figma.geometry ${pinned}` }); naDh += b.h - l.h; }
    else if (l.h >= RULES.minSectionH) {
      // Content height: the source spaces bands with spacer rows (not judged), the build with band padding.
      const inner = (x) => x.h - (num(x.paddingTop) || 0) - (num(x.paddingBottom) || 0);
      const ratio = inner(b) / Math.max(1, inner(l)); const whole = b.h / Math.max(1, l.h);
      const near = whole >= RULES.bandHRatio[0] && whole <= RULES.bandHRatio[1];
      if (!near && (ratio < RULES.hRatio[0] || ratio > RULES.hRatio[1])) add(l.i, l.firstText, 'height', `${l.h}px`, `${b.h}px (${r2(ratio)}×)`, 'band height drifted: check stacked vs side-by-side, image size and padding');
    }

    const ln = liveAll.filter((n) => n.section === l.i); const bn = buildAll.filter((n) => n.section === b.i);
    const lc = columns(ln, width); const bc = columns(bn, width);
    if (width >= 900 && lc >= 2 && bc < lc) add(l.i, l.firstText, 'columns', `${lc} across`, `${bc} across`, `source is ${lc}-across: map tiles, grid-2, cards or split`);
    if (width < 900 && kinds.includes('accordion')) na.push({ section: l.i, firstText: clip(l.firstText), check: 'columns', why: 'source accordion closed' });
    else if (width < 900 && bc > Math.max(lc, 1)) add(l.i, l.firstText, 'columns', `${lc} across`, `${bc} across`, 'crammed on mobile: stack this band at 360');

    const centre = (ns) => { const t = ns.filter((n) => n.kind === 'text' && n.w > 0); return t.length ? t.reduce((a, n) => a + n.x + n.w / 2, 0) / t.length : null; };
    const lt = centre(ln); const bt = centre(bn);
    const sideOf = (n, tc) => { if (tc === null) return null; const c = n.x + n.w / 2; return Math.abs(c - tc) < RULES.sideMin * width ? null : (c < tc ? 'left' : 'right'); };
    for (const p of pairs.filter((q) => q.section === l.i && q.live.kind === 'image' && q.build && q.build.kind === 'image')) {
      const li = p.live; const bi = p.build; const name = li.text || String(li.src || '').split('/').pop() || 'image';
      if (li.w >= RULES.iconShrinkPx[0] && bi.w < RULES.iconShrinkPx[1]) { add(l.i, name, 'image-icon', `${li.w}×${li.h}`, `${bi.w}×${bi.h}`, 'a content image renders as an icon: map it as media, not an icon'); continue; }
      const area = (bi.w * bi.h) / Math.max(1, li.w * li.h); const share = Math.abs(bi.w - li.w) / width;
      if (area < RULES.imgAreaRatio[0] || area > RULES.imgAreaRatio[1] || share > RULES.imgShareDelta) { add(l.i, name, 'image-size', `${li.w}×${li.h}`, `${bi.w}×${bi.h}`, 'image size differs: check media-band / overlay vs split and the image column'); continue; }
      const ls = sideOf(li, lt); const bs = sideOf(bi, bt);
      if (ls && bs && ls !== bs) add(l.i, name, 'image-side', ls, bs, 'image moved to the other side of its text: mirror the split');
    }
    const fieldsHere = ln.filter((n) => n.kind === 'control' && n.role === 'field').length;
    const widget = fieldsHere ? openWidgets.find((w) => fieldsHere >= w.fields && (w.band == null || w.band === l.i)) : null;
    for (const m of (cmp.missing || []).filter((n) => n.section === l.i && n.kind === 'image' && !renderedAssets.has(assetKey(n.src)) && !(n.bg && !n.src) && !(!n.src && bn.some((x) => x?.kind === 'image' && (x.w * x.h) / Math.max(1, n.w * n.h) >= RULES.imgAreaRatio[0])))) {
      if (widget && widget.left > 0 && /^(svg|canvas)$/i.test(m.tag || '')) { widget.band = l.i; widget.left -= 1; na.push({ section: l.i, firstText: clip(m.text || m.tag), check: 'missing-image', why: 'a chart a live data widget draws at run time (dom-equality evidence): the dynamics owner\'s' }); continue; }
      add(l.i, m.text || String(m.src || '').split('/').pop() || 'image', 'missing-image', `${m.w}×${m.h}`, 'none', 'source image not rendered');
    }
    // Buttons the source lines up across 2+ columns (card buttons at the card foot) must share a line in the render.
    // A source text link (a breadcrumb, a link in running text) is no button: its line is the text's, not a card foot.
    const btns = pairs.filter((q) => q.section === l.i && q.live.kind === 'control' && !textLink(q.live) && q.build);
    const foot = (n) => n.y + n.h;
    for (const p of btns) {
      const line = btns.filter((q) => Math.abs(foot(q.live) - foot(p.live)) <= 6);
      if (line[0] !== p || new Set(line.map((q) => Math.round(q.live.x / 40))).size < 2) continue;
      const bs = line.map((q) => foot(q.build));
      if (Math.max(...bs) - Math.min(...bs) > 6) add(l.i, p.live.text, 'button-line', `${line.length} buttons on one line`, `bottoms ${Math.min(...bs)}–${Math.max(...bs)}px`, 'the source lines these buttons up at the foot of their cards: render each card a flex column with its actions at margin-top: auto');
    }
    if (liveBody && buildBody) {
      for (const p of pairs.filter((q) => q.section === l.i && q.live.kind === 'text' && q.build)) {
        const lf = num(p.live.fontSize); const bf = num(p.build.fontSize);
        if (lf && bf && lf >= RULES.emphasisLive * liveBody && bf < RULES.emphasisBuild * buildBody) {
          add(l.i, p.live.text, 'emphasis', `${lf}px (${r2(lf / liveBody)}× body)`, `${bf}px (${r2(bf / buildBody)}× body)`, 'large source text renders at body size: make it a display heading or emphasis-large');
        }
      }
    }
    const lL = luminance(l.background);
    for (const m of b.members || [b]) {
      const bL = luminance(m.background);
      if (lL !== null && bL !== null && ((lL < RULES.darkL && bL >= RULES.lightL) || (lL >= RULES.lightL && bL < RULES.darkL))) {
        add(l.i, l.firstText, 'tone', `${lL < RULES.darkL ? 'dark' : 'light'} (${l.background})`, `${bL < RULES.darkL ? 'dark' : 'light'} (${m.background})`, 'band flipped dark ↔ light: set the band tone in mapping.json');
        break;
      }
    }
  }

  const pl = num(cmp.page && cmp.page.live); const pb = num(cmp.page && cmp.page.build);
  if (pl && pb) {
    const ratio = (pb - naDh) / pl;
    if (ratio < RULES.pageHRatio[0] || ratio > RULES.pageHRatio[1]) add(null, 'page', 'page-height', `${pl}px`, `${pb}px (${r2(ratio)}× without n/a bands)`, 'page height drifted: fix the first band with a height finding');
  }
  return { pass: findings.every((f) => !f.blocking), findings, na, folded };
}
