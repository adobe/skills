/* eslint-disable import/no-extraneous-dependencies, import/extensions, no-await-in-loop, no-restricted-syntax, brace-style, object-curly-newline, max-len, no-continue, no-nested-ternary, no-plusplus, no-bitwise, no-underscore-dangle */
/* global __clipChain, __inScroller, __norm, __pageRect, __rendered, __sel, __srOnly, __style, __visibleText, __walk, __parent */
/**
 * skills/diff/scripts/live-snapshot-capture.mjs — take the live snapshot (live-snapshot.mjs § the snapshot) from a page
 * that is ALREADY LOADED AND SETTLED: stitch-shot.mjs calls it after the stitch, on the same page, when the freeze
 * (reference.mjs) asks for `--snapshot`. It never navigates.
 *
 * Each probe's live-side measurement is taken with the probe's OWN in-page function, at the probe's own viewport, so
 * a probe fed from the snapshot measures what it would have measured on that load: the element table and
 * content-presence at the 900 px tall viewport those probes open, then chrome-parity (900), then content-diff and
 * visual-diff at 1000 px with reduced motion, as they open their pages. The generic layer (DOM, element table) is
 * taken first, before any probe tags the DOM.
 *
 * Library only (no CLI): captureSnapshot(page, { url, width, vh, flags, spec, html, status, tier }) → the snapshot object;
 * writeSnapshot(file, snap) writes it atomically.
 */
import { renameSync, writeFileSync } from 'node:fs';
import { MAX_FINDINGS, clipInventoryInPage, inPage, morePrelude, summarize } from './clip-probe.mjs';
import { inventoryRoots, parseRoots } from './content-diff.mjs';
import { presenceInventoryInPage } from './content-presence.mjs';
import { resolveProfile } from './diff-profiles.mjs';
import { COLS, SNAPSHOT_SCHEMA, SNAPSHOT_WRITER, mergeSpec, sha256, sourceHashOf } from './live-snapshot.mjs';
import { analyse } from './visual-diff.mjs';


// ---- in-page: the generic layer (needs IN_PAGE_LIB — run via inPage()) ----------------------------------------------
/** page.evaluate(inPage(snapshotTableInPage, {})) → { rows, nodes, landmarks, mainN, tree, pageW, docH, compat, text }.
 * Leaves window.__sdIndex (element → row) for the probe functions that follow. */
export function snapshotTableInPage({ attrMax = 512 } = {}) {
  const idx = new WeakMap();
  window.__sdIndex = idx;
  const els = [];
  for (const node of __walk(document.body)) { if (node.nodeType === 1) { idx.set(node, els.length); els.push(node); } }
  const pageW = document.documentElement.clientWidth;
  const px = (v) => Math.round(parseFloat(v) || 0);
  const overlap = (a0, a1, b0, b1) => Math.max(0, Math.min(a1, b1) - Math.max(a0, b0));
  // unit-geometry's roleOf, verbatim
  const roleOf = (el) => {
    const t = el.tagName;
    if (/^H[1-6]$/.test(t) || el.getAttribute('role') === 'heading') return 'heading';
    if (t === 'A' && el.hasAttribute('href')) return 'link';
    if (t === 'BUTTON' || el.getAttribute('role') === 'button' || (t === 'INPUT' && /^(button|submit|reset)$/i.test(el.type))) return 'button';
    if (t === 'IMG' || t === 'PICTURE' || t === 'SVG' || t === 'svg' || t === 'VIDEO' || t === 'IFRAME') return 'image';
    if (t === 'INPUT' || t === 'SELECT' || t === 'TEXTAREA') return 'input';
    return null;
  };
  const ownText = (el) => (el.tagName === 'DETAILS' && answerShut(el) ? '' : [...el.childNodes].filter((x) => x.nodeType === 3).map((x) => x.textContent).join(' ').replace(/\s+/g, ' ').trim());
  const parentOf = (el) => { const p = __parent(el); return p && idx.has(p) ? idx.get(p) : -1; };
  const scopeOf = (el) => { const r = el.getRootNode(); return r && r.host && idx.has(r.host) ? idx.get(r.host) : -1; };
  const rows = []; const nodes = {};
  els.forEach((el, n) => {
    const s = __style(el); const br = el.getBoundingClientRect(); const r = __pageRect(br);
    const rendered = __rendered(el); const sr = __srOnly(el);
    let flags = (rendered ? 1 : 0) | (sr ? 2 : 0);
    const boxed = s.backgroundColor !== 'rgba(0, 0, 0, 0)' || s.borderTopWidth !== '0px' || s.boxShadow !== 'none' || (s.backgroundImage && s.backgroundImage !== 'none');
    if (boxed) flags |= 16;
    if (br.width > 0 && br.height > 0) {
      const cc = __clipChain(el, false);
      if (cc.skip) flags |= 4;
      else {
        let q = r; for (const clip of cc.chain) { if (clip.mode === 'scroll') { q = __inScroller(q, clip); continue; } const vis = (clip.axes.y ? overlap(q.t, q.b, clip.rect.t, clip.rect.b) : q.h) * (clip.axes.x ? overlap(q.l, q.r, clip.rect.l, clip.rect.r) : q.w); if (vis / (q.w * q.h) < 0.5) { flags |= 8; break; } }
      }
    }
    rows.push([n, parentOf(el), scopeOf(el), __sel(el), r.l, r.t, br.width, br.height, flags]);
    if (!rendered || sr || !(br.width > 0) || !(br.height > 0)) return;
    const role = roleOf(el); const own = ownText(el);
    if (!role && !own && !boxed) return;
    const d = { role, own: __norm(own).slice(0, 60), fs: px(s.fontSize), lh: px(s.lineHeight), fw: s.fontWeight, color: s.color, position: s.position };
    if (s.backgroundColor !== 'rgba(0, 0, 0, 0)') d.bg = s.backgroundColor;
    if (role === 'link' || role === 'button' || role === 'heading') d.vt = __norm(__visibleText(el)).slice(0, 60);
    if (role === 'image') { d.ia = __norm(el.getAttribute('alt') || el.getAttribute('aria-label') || '').slice(0, 60); if (el.tagName === 'IMG') { d.nat = `${el.naturalWidth}x${el.naturalHeight}`; d.of = s.objectFit; } }
    const aria = el.getAttribute('aria-label'); if (aria) d.aria = aria.replace(/\s+/g, ' ').trim().slice(0, 120);
    d.ff = s.fontFamily.split(',')[0].replace(/["']/g, '').trim(); d.tt = s.textTransform; d.ta = s.textAlign;
    nodes[n] = d;
  });
  // end = the last row of each element's subtree (the walk is a preorder over the light tree, then each shadow tree)
  for (let n = rows.length - 1; n >= 0; n -= 1) { const p = rows[n][1]; if (p >= 0 && rows[n][0] > rows[p][0]) rows[p][0] = rows[n][0]; }
  // content-presence's chrome landmarks (light DOM, document order)
  const landmarks = [...document.querySelectorAll('header, [role="banner"], footer, [role="contentinfo"]')].filter((c) => idx.has(c)).map((c) => ({ n: idx.get(c), banner: c.matches('header, [role="banner"]') }));
  const firstMain = document.querySelector('main');
  // the light DOM as nested arrays: [tag, attrs | null, row, ...children]; text as strings
  const KEEP_EMPTY = new Set(['script', 'style', 'noscript', 'template', 'iframe']);
  const ser = (node) => {
    if (node.nodeType === 3) return node.textContent;
    if (node.nodeType !== 1) return null;
    const tag = node.localName;
    if (tag === 'base' || (tag === 'meta' && /refresh/i.test(node.getAttribute('http-equiv') || ''))) return null;
    let attrs = null;
    for (const a of node.attributes) {
      if (/^data-sd-/.test(a.name) || /^on/i.test(a.name) || (tag === 'script' && a.name === 'src')) continue;
      (attrs || (attrs = {}))[a.name] = a.value.length > attrMax ? a.value.slice(0, attrMax) : a.value;
    }
    const out = [tag, attrs, idx.has(node) ? idx.get(node) : -1];
    if (KEEP_EMPTY.has(tag)) return out;
    for (const c of node.childNodes) { const k = ser(c); if (k !== null && k !== '') out.push(k); }
    return out;
  };
  return { rows, nodes, landmarks, mainN: firstMain && idx.has(firstMain) ? idx.get(firstMain) : null, tree: ser(document.documentElement), pageW, docH: document.documentElement.scrollHeight, compat: document.compatMode, text: (document.body.innerText || '').replace(/\s+/g, ' ').trim() };
}

// ---- the capture -----------------------------------------------------------------------------------------------------
const settleTop = async (page, ms = 400) => { await page.evaluate(() => window.scrollTo(0, 0)); await page.waitForTimeout(ms); };

/**
 * Runs IN THE PAGE: how much of the text a visitor sees is drawn with which -webkit-font-smoothing: { value: characters }. Only macOS draws
 * the difference, so no picture made on Linux shows it.
 */
export function smoothingInPage() {
  const sum = {}; const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    const e = n.parentElement; const size = n.data.trim().length; if (!size || /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(e.tagName) || !e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
    const r = e.getBoundingClientRect(); if (r.width <= 1 || r.height <= 1 || r.right <= 0 || r.left >= window.innerWidth) continue; // a closed menu beside the window, words for a screen reader
    const v = getComputedStyle(e).webkitFontSmoothing || 'unknown'; sum[v] = (sum[v] || 0) + size;
  }
  return sum;
}

/**
 * Runs IN THE PAGE: the pictures over which the page shows the hand though they are in no link: a script opens the card around them, the largest box with the hand.
 * Only cards that hold one address → [{ href, box: [x, w, h] }].
 */
export function handsInPage() {
  const hand = (e) => getComputedStyle(e).cursor === 'pointer'; const out = [];
  for (const e of document.querySelectorAll('img,video,svg')) {
    const b = e.getBoundingClientRect(); if (b.width < 40 || b.height < 40 || e.parentElement.closest('svg') || e.closest('a[href],button,summary,label,[role=button]') || !hand(e) || !e.checkVisibility({ visibilityProperty: true })) continue;
    let card = e; while (card.parentElement && card.parentElement !== document.body && hand(card.parentElement)) card = card.parentElement;
    const to = new Set([...card.querySelectorAll('a[href]')].map((a) => a.href)); if (to.size === 1) out.push({ href: [...to][0], box: [b.left + window.scrollX, b.width, b.height].map(Math.round) });
  }
  return out;
}

/**
 * The snapshot of `page` (loaded and settled by the caller). spec = live-snapshot.mjs's spec ({ contentDiff,
 * visualDiff, chromeParity }); flags = the capture settings to stamp; html / status = the navigation's response body (read
 * right after the navigation: it becomes sourceHash, what `drift` compares) and status. `measureChrome(page, regions)` is chrome-parity's live-side measurement (passed in: it lives in
 * the replica scripts dir). `beforeMeasure` runs first (stitch-shot shows its fixed layers again). `alive()` is called whenever a part is done, and at
 * every icon: the reading of a large page takes minutes, and only one that no longer advances is stuck.
 */
export async function captureSnapshot(page, { url, width, vh = 900, flags = {}, spec = {}, html = null, status = null, tier = null, measureChrome = null, chromeProbe = null, beforeMeasure = null, now = () => new Date().toISOString(), alive = () => {} }) {
  const want = mergeSpec(spec, {});
  if (want.chromeParity.length && !measureChrome) throw new Error('live snapshot: chrome-parity regions asked for, but no chrome-parity measurement was given (chrome-parity.mjs beside stitch-shot.mjs)');
  if (beforeMeasure) await beforeMeasure(page);
  const capturedAt = now();
  // 900 px: the element table, content-presence and chrome-parity open their pages at this height
  await page.setViewportSize({ width, height: 900 });
  await settleTop(page); alive();
  const t = await page.evaluate(inPage(snapshotTableInPage, {})); alive();
  const smoothing = await page.evaluate(smoothingInPage).catch(() => null); const hands = await page.evaluate(handsInPage).catch(() => []);
  const inv = await page.evaluate(inPage(presenceInventoryInPage, { rootSel: null, variableSels: [] }, morePrelude(null))); alive();
  const clip = await page.evaluate(inPage(clipInventoryInPage, { minCut: 2, rootSel: null, maxFindings: MAX_FINDINGS }, morePrelude(null))); alive();
  const contentPresence = { key: { minCut: 2, countWords: null, moreWords: null }, mainN: t.mainN, inv, clip: { counts: clip.counts, groups: summarize(clip.findings), findings: clip.findings, max: MAX_FINDINGS }, textBoxes: clip.textBoxes };
  const chromeParity = [];
  for (const e of want.chromeParity) {
    const regions = e.regions.map((k) => { const i = k.indexOf('='); const name = k.slice(0, i); const live = k.slice(i + 1); return live === '@landmark' ? { name, auto: true, live, build: live } : { name, live, build: live }; });
    await settleTop(page, 200);
    chromeParity.push({ key: { probe: chromeProbe, regions: e.regions }, data: await measureChrome(page, regions, alive) });
  }
  // 1000 px, reduced motion: content-diff and visual-diff open their pages this way
  await page.setViewportSize({ width, height: 1000 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await settleTop(page);
  const contentDiff = [];
  for (const e of want.contentDiff) {
    const prof = resolveProfile(e.profile);
    const roots = parseRoots(e.main, e.chrome, prof);
    const got = await inventoryRoots(page, prof, roots, alive);
    const out = {};
    roots.forEach((r) => { out[`${r.primary ? 'P' : 'R'}:${r.sel}`] = got[r.name]; });
    // the primary root re-read at <main> and <body> (content-diff's alignment, when the build side falls back): each
    // in its own pass, after the first pass's icon signatures, so no pass re-tags another's icons before they are signed
    for (const to of ['main', 'body']) {
      if (out[`P:${to}`]) continue;
      const alt = await inventoryRoots(page, prof, [{ ...roots[0], sel: to, describe: `<${to}> (aligned)` }], alive);
      out[`P:${to}`] = alt[roots[0].name];
    }
    contentDiff.push({ key: { profile: e.profile, main: e.main, chrome: e.chrome }, roots: out });
  }
  const visualDiff = [];
  for (const e of want.visualDiff) { alive(); await settleTop(page, 100); visualDiff.push({ key: { main: e.main }, metrics: await page.evaluate(analyse, e.main) }); }
  await page.setViewportSize({ width, height: vh });
  return {
    writtenBy: SNAPSHOT_WRITER, schema: SNAPSHOT_SCHEMA, url, finalUrl: page.url(), width, vh, capturedAt,
    status, tier, compat: t.compat,
    flags: { consent: flags.consent ?? null, dismiss: flags.dismiss ?? null, noDismiss: flags.noDismiss === true, locale: flags.locale ?? null, holdTimers: flags.holdTimers ?? null, main: [...new Set(want.contentDiff.map((e) => e.main).concat(want.visualDiff.map((e) => e.main)))] },
    contentHash: sha256(t.text), sourceHash: sourceHashOf(html),
    page: { pageW: t.pageW, docH: t.docH }, ...(smoothing ? { smoothing } : {}), ...(hands.length ? { hands } : {}),
    spec: want,
    landmarks: t.landmarks,
    elements: { cols: COLS, rows: t.rows }, nodes: t.nodes,
    probes: { contentDiff, visualDiff, chromeParity, contentPresence },
    dom: t.tree,
  };
}

export function writeSnapshot(file, snap) {
  const tmp = `${file}.${process.pid}.tmp`;
  writeFileSync(tmp, JSON.stringify(snap));
  renameSync(tmp, file);
  return file;
}
