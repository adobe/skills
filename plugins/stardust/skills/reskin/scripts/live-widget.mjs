/**
 * skills/reskin/scripts/live-widget.mjs — a live data widget: a source region with form fields AND charts its
 * scripts draw (a dashboard). Its text and charts change at run time, so the byte gates cannot hold it to the
 * capture; it is the dynamics owner's (stardust/dynamic-features.md). Library, no CLI.
 *
 * Evidence, all of it required, measured on the live source (dom-equality, which loads it):
 *   - at least one visible form field (input other than hidden / submit / button / reset, select, textarea) and at
 *     least one visible chart (a canvas, or an svg with ≥ CHART_SHAPES shapes), both at least CHART_AREA px²;
 *   - the widget is the smallest element holding the fields and the charts, grown only while its parent adds no
 *     visible heading, paragraph, list item, quote, image, media or link: it never holds content around it;
 *   - the render has exactly one counterpart: an element inside one top-level section (section[data-slot], an EDS
 *     .section) holding no heading, the same number of each field type, and the same first LEAD characters of text
 *     (compared without whitespace: inline controls read with or without a space between them) — the smallest such
 *     element, grown as the source widget is; the section's heading and intro are not part of it.
 * dom-equality then measures both pages without the widget and its counterpart, lists them as n/a, and writes the
 * evidence (widgetFile beside its report); slot-coverage and parity read it and hold only that counterpart's text,
 * images and charts n/a, only when the rendered page still shows it. No evidence file, nothing is n/a.
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

export const CHART_AREA = 10000;
export const CHART_SHAPES = 10;
export const LEAD = 24;

/** The rendered page's key in the evidence: a URL's path or a file's path from the project root, without a leading /. */
export function renderedKey(rendered) {
  const r = String(rendered || '');
  if (/^https?:/i.test(r)) { try { return new URL(r).pathname.replace(/^\/+/, ''); } catch { return r; } }
  if (/^file:/i.test(r)) { try { return relative(process.cwd(), new URL(r).pathname); } catch { return r; } }
  return relative(process.cwd(), resolve(r));
}
/** Where a gate whose report is `report` finds (or dom-equality writes) the evidence for `rendered`. */
export function widgetFile(report, rendered) {
  return join(dirname(resolve(report)), `live-widgets-${createHash('sha1').update(renderedKey(rendered)).digest('hex').slice(0, 12)}.json`);
}
export function writeWidgets(report, rendered, record) {
  const f = widgetFile(report, rendered);
  mkdirSync(dirname(f), { recursive: true });
  writeFileSync(f, `${JSON.stringify({ schema: 1, writtenBy: 'skills/reskin/scripts/dom-equality.mjs', rendered: renderedKey(rendered), ...record }, null, 2)}\n`);
  return f;
}
/** The evidence for `rendered` beside `report`: { widgets: [{ slot, fields, charts, canvas, lead, labels }] } or null. */
export function readWidgets(report, rendered) {
  const f = widgetFile(report, rendered);
  if (!existsSync(f)) return null;
  try { const j = JSON.parse(readFileSync(f, 'utf8')); return j && j.rendered === renderedKey(rendered) && Array.isArray(j.widgets) ? { ...j, file: f } : null; } catch { return null; }
}

/**
 * In the page (pass `.toString()` to page.evaluate and call it): the source's live widgets inside `scopes` (selectors)
 * — [{ i, fields, charts, canvas, lead, labels, chars }], each widget element marked data-live-widget="<i>".
 */
export function findSourceWidgets({ scopes, area, shapes, lead }) {
  const roots = scopes.map((s) => document.querySelector(s)).filter(Boolean);
  const vis = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const big = (e) => { const r = e.getBoundingClientRect(); return r.width * r.height >= area; };
  const NOT_FIELD = /^(hidden|submit|button|reset|image)$/i;
  const fieldsIn = (el) => [...el.querySelectorAll('input, select, textarea')].filter((f) => vis(f) && !(f.tagName === 'INPUT' && NOT_FIELD.test(f.type)));
  const chartsIn = (el) => [...el.querySelectorAll('canvas, svg')].filter((c) => vis(c) && big(c) && !c.parentElement.closest('svg') && (c.tagName === 'CANVAS' || c.querySelectorAll('path, rect, circle, ellipse, line, polyline, polygon, text').length >= shapes));
  const CONTENT = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, img, picture, figure, video, iframe, a[href]';
  const isRoot = (e) => roots.some((r) => e === r || e.contains(r));
  const headingFree = (e) => ![...e.querySelectorAll('h1, h2, h3, h4, h5, h6')].some(vis);
  const lca = (els) => { let a = els[0]; while (a && !els.every((x) => a.contains(x))) a = a.parentElement; return a; };
  const out = []; const taken = [];
  for (const root of roots) {
    const charts = chartsIn(root);
    // each chart's nearest ancestor that holds a field: a widget only when it holds no heading and is no scope root
    const homes = [];
    for (const c of charts) {
      let a = c.parentElement;
      while (a && root.contains(a) && !fieldsIn(a).length) a = a.parentElement;
      if (a && root.contains(a) && a !== root && !isRoot(a) && headingFree(a)) homes.push(a);
    }
    const tops = homes.filter((h, k) => !homes.some((o, j) => j !== k && o !== h && o.contains(h))).filter((h, k, a) => a.indexOf(h) === k);
    for (const h of tops) {
      let w = lca([...chartsIn(h), ...fieldsIn(h)]) || h;
      for (let p = w.parentElement; p && root.contains(p) && p !== root && !isRoot(p); p = p.parentElement) {
        const adds = [...p.querySelectorAll(CONTENT)].some((x) => vis(x) && !w.contains(x));
        if (adds) break;
        w = p;
      }
      if (taken.some((t) => t.contains(w) || w.contains(t))) continue;
      taken.push(w);
      const fields = {}; for (const f of fieldsIn(w)) { const k = f.tagName === 'INPUT' ? `input:${(f.type || 'text').toLowerCase()}` : f.tagName.toLowerCase(); fields[k] = (fields[k] || 0) + 1; }
      const cs = chartsIn(w);
      // the first `lead` visible characters after the widget in its scope (whitespace dropped): where its counterpart ends
      let after = '';
      const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
      for (let t = walk.nextNode(); t && after.length < lead; t = walk.nextNode()) {
        if (w.contains(t) || !(w.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING) || !t.parentElement || !vis(t.parentElement)) continue;
        after += t.textContent.replace(/\s+/g, '');
      }
      const i = out.length; w.setAttribute('data-live-widget', String(i));
      out.push({ i, fields, charts: cs.filter((c) => c.tagName !== 'CANVAS').length, canvas: cs.filter((c) => c.tagName === 'CANVAS').length,
        labels: cs.map((c) => (c.getAttribute('aria-label') || c.querySelector('title')?.textContent || '').trim()),
        lead: (w.innerText || '').replace(/\s+/g, ' ').trim().slice(0, lead), after: after.slice(0, lead), chars: (w.innerText || '').replace(/\s+/g, ' ').trim().length });
    }
  }
  return out;
}

/**
 * In the page: the rendered counterpart of each source widget (`wants`, findSourceWidgets' records) inside `scope` —
 * [{ i, slot, found }], each counterpart marked data-live-widget="<i>". The counterpart is an element inside one
 * top-level section (section[data-slot], an EDS .section): the smallest one holding no visible heading, the same
 * number of each field type and the same first LEAD characters, grown as the source widget is (while its parent
 * adds no visible content and stays in the section). The section's heading and intro around it stay judged. Exactly
 * one candidate across the page, or none.
 */
export function findRenderedWidgets({ scope, wants }) {
  const root = document.querySelector(scope) || document.body;
  const vis = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const NOT_FIELD = /^(hidden|submit|button|reset|image)$/i;
  const fieldsOf = (el) => { const m = {}; for (const f of el.querySelectorAll('input, select, textarea')) { if (!vis(f) || (f.tagName === 'INPUT' && NOT_FIELD.test(f.type))) continue; const k = f.tagName === 'INPUT' ? `input:${(f.type || 'text').toLowerCase()}` : f.tagName.toLowerCase(); m[k] = (m[k] || 0) + 1; } return m; };
  const same = (a, b) => { const ka = Object.keys(a).sort(); const kb = Object.keys(b).sort(); return ka.length === kb.length && ka.every((k, j) => k === kb[j] && a[k] === b[k]); };
  const bare = (t) => String(t || '').replace(/\s+/g, '');
  const CONTENT = 'h1, h2, h3, h4, h5, h6, p, li, blockquote, img, picture, figure, video, iframe, a[href]';
  const headingFree = (e) => ![...e.querySelectorAll('h1, h2, h3, h4, h5, h6')].some(vis);
  const sections = [...root.querySelectorAll('section[data-slot], .section')].filter((s) => vis(s) && !s.parentElement.closest('section[data-slot], .section'));
  return wants.map((w) => {
    const lead = bare(w.lead);
    const fits = (e) => vis(e) && !e.closest('[data-live-widget]') && headingFree(e) && same(fieldsOf(e), w.fields) && lead && bare(e.innerText).slice(0, lead.length) === lead;
    const hits = [];
    for (const s of sections) {
      const all = [s, ...s.querySelectorAll('*')].filter(fits);
      for (const m of all.filter((e) => !all.some((o) => o !== e && e.contains(o)))) {
        let c = m;
        for (let p = c.parentElement; p && s.contains(p); p = p.parentElement) {
          if ([...p.querySelectorAll(CONTENT)].some((x) => vis(x) && !c.contains(x)) || !fits(p)) break;
          c = p;
        }
        if (!hits.some((h) => h.el === c)) hits.push({ el: c, slot: s.getAttribute('data-slot') });
      }
    }
    // A renderer that lays the widget's nodes into the slot's flow (beside its heading and intro) leaves no element
    // of its own: then the counterpart is a run of sibling elements — it starts where the lead starts, holds exactly
    // the widget's fields and no heading, and the visible text right after it is the text after the widget on the
    // source (`after`, its evidence; none recorded, no run).
    if (!hits.length && typeof w.after === 'string') {
      const after = bare(w.after);
      const following = (el) => {
        let t = ''; const walk = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        for (let n = walk.nextNode(); n && t.length < after.length + 1; n = walk.nextNode()) {
          if (el.contains(n) || !(el.compareDocumentPosition(n) & Node.DOCUMENT_POSITION_FOLLOWING) || !n.parentElement || !vis(n.parentElement)) continue;
          t += bare(n.textContent);
        }
        return t;
      };
      for (const s of sections) {
        const fs = [...s.querySelectorAll('input, select, textarea')].filter(vis);
        if (!fs.length) continue;
        let c = fs[0].parentElement; while (c && !fs.every((f) => c.contains(f))) c = c.parentElement;
        if (!c || !s.contains(c)) continue;
        const kids = [...c.children].filter(vis);
        for (let k = 0; k < kids.length; k += 1) {
          if (!bare(kids[k].innerText) || !bare(kids.slice(k).map((x) => x.innerText).join('')).startsWith(lead)) continue;
          for (let e = k; e < kids.length; e += 1) {
            const run = kids.slice(k, e + 1);
            if (run.some((x) => x.matches('h1, h2, h3, h4, h5, h6') || !headingFree(x))) break;
            const f = {}; for (const x of run) for (const [n, v] of Object.entries(fieldsOf(x))) f[n] = (f[n] || 0) + v;
            const next = following(run.at(-1));
            if (same(f, w.fields) && (after ? next.startsWith(after) : next === '')) { hits.push({ run, slot: s.getAttribute('data-slot') }); break; }
          }
        }
      }
      if (hits.length === 1) { for (const x of hits[0].run) x.setAttribute('data-live-widget', String(w.i)); return { i: w.i, slot: hits[0].slot, found: true }; }
    }
    if (hits.length !== 1) return { i: w.i, slot: null, found: false, why: hits.length ? `${hits.length} rendered elements match` : 'no rendered element with the same fields and first text' };
    hits[0].el.setAttribute('data-live-widget', String(w.i));
    return { i: w.i, slot: hits[0].slot, found: true };
  });
}

/**
 * The parts of a slot's text (the content model's) a live widget leaves to judge, compared without whitespace (inline
 * controls read with or without a space) — [part…], or null when the widget cannot be placed in it (the whole slot is
 * then judged as is). Placed by the source evidence when the slot text holds the widget's `lead`: the text before it,
 * and the text from `after` on (none when `after` is not in the slot: the widget ends it). Else by the counterpart's
 * own `widgetText` when the slot text holds it whole. Pure.
 */
export function aroundWidget(text, { lead = '', after = '', widgetText = '' } = {}) {
  const bare = (t) => String(t || '').replace(/\s+/g, '');
  const t = bare(text); const l = bare(lead); const a = bare(after); const w = bare(widgetText);
  const at = l ? t.indexOf(l) : -1;
  if (at >= 0 && (!l || t.indexOf(l, at + 1) < 0)) {
    const end = a ? t.indexOf(a, at + l.length) : -1;
    return [t.slice(0, at), end >= 0 ? t.slice(end) : ''].filter(Boolean);
  }
  if (!w || !t.includes(w)) return null;
  return t.split(w).filter(Boolean);
}

/**
 * In the page: what each marked counterpart (data-live-widget) holds — [{ i, whole, text, srcs }]: whether it is its
 * whole section, its text (whitespace squashed) and its images' sources (data-source-src, else currentSrc).
 * slot-coverage takes exactly that out of the slot it judges; the rest of the slot stays judged.
 */
export function renderedWidgetContent() {
  const by = new Map(); // a run of siblings is one counterpart: its elements' text and images together, in order
  for (const e of document.querySelectorAll('[data-live-widget]')) {
    const i = Number(e.getAttribute('data-live-widget'));
    const c = by.get(i) || { i, whole: false, parts: [], srcs: [] };
    c.whole = c.whole || e.matches('section[data-slot], .section');
    c.parts.push((e.innerText || '').replace(/\s+/g, ' ').trim());
    c.srcs.push(...[...e.querySelectorAll('img')].map((im) => im.dataset.sourceSrc || im.currentSrc || im.src));
    by.set(i, c);
  }
  return [...by.values()].map(({ parts, ...c }) => ({ ...c, text: parts.filter(Boolean).join(' ') }));
}

/** In the page: hide (true) or show again (false) every element marked data-live-widget, keeping its own style. */
export function setWidgetsHidden(hide) {
  for (const e of document.querySelectorAll('[data-live-widget]')) {
    if (hide) { if (e.hasAttribute('style')) e.setAttribute('data-live-widget-style', e.getAttribute('style')); e.style.setProperty('display', 'none', 'important'); }
    else {
      const was = e.getAttribute('data-live-widget-style'); e.style.cssText = was ?? '';
      if (was === null && e.getAttribute('style') === '') e.removeAttribute('style'); // read first: Chrome re-syncs an unread inline style as style=""
      e.removeAttribute('data-live-widget-style');
    }
  }
}
