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
 *   - the render has exactly one counterpart: a section[data-slot] (an EDS .section) with no heading, the same
 *     number of each field type, and the same first LEAD characters of text (compared without whitespace: inline
 *     controls read with or without a space between them).
 * dom-equality then measures both pages without the widget and its counterpart, lists them as n/a, and writes the
 * evidence (widgetFile beside its report); slot-coverage and parity read it and hold the same slot n/a only when
 * the rendered page still shows that counterpart. No evidence file, nothing is n/a.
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
      const i = out.length; w.setAttribute('data-live-widget', String(i));
      out.push({ i, fields, charts: cs.filter((c) => c.tagName !== 'CANVAS').length, canvas: cs.filter((c) => c.tagName === 'CANVAS').length,
        labels: cs.map((c) => (c.getAttribute('aria-label') || c.querySelector('title')?.textContent || '').trim()),
        lead: (w.innerText || '').replace(/\s+/g, ' ').trim().slice(0, lead), chars: (w.innerText || '').replace(/\s+/g, ' ').trim().length });
    }
  }
  return out;
}

/**
 * In the page: the rendered counterpart of each source widget (`wants`, findSourceWidgets' records) inside `scope` —
 * [{ i, slot, found }], each counterpart marked data-live-widget="<i>". Exactly one candidate or none.
 */
export function findRenderedWidgets({ scope, wants }) {
  const root = document.querySelector(scope) || document.body;
  const vis = (e) => { const r = e.getBoundingClientRect(); const c = getComputedStyle(e); return r.width > 0 && r.height > 0 && c.visibility !== 'hidden' && c.display !== 'none'; };
  const NOT_FIELD = /^(hidden|submit|button|reset|image)$/i;
  const fieldsOf = (el) => { const m = {}; for (const f of el.querySelectorAll('input, select, textarea')) { if (!vis(f) || (f.tagName === 'INPUT' && NOT_FIELD.test(f.type))) continue; const k = f.tagName === 'INPUT' ? `input:${(f.type || 'text').toLowerCase()}` : f.tagName.toLowerCase(); m[k] = (m[k] || 0) + 1; } return m; };
  const same = (a, b) => { const ka = Object.keys(a).sort(); const kb = Object.keys(b).sort(); return ka.length === kb.length && ka.every((k, j) => k === kb[j] && a[k] === b[k]); };
  const bare = (t) => String(t || '').replace(/\s+/g, '');
  const candidates = [...root.querySelectorAll('section[data-slot], .section')].filter((s) => vis(s) && !s.parentElement.closest('section[data-slot], .section'));
  return wants.map((w) => {
    const lead = bare(w.lead);
    const hits = candidates.filter((c) => !c.hasAttribute('data-live-widget') && ![...c.querySelectorAll('h1, h2, h3, h4, h5, h6')].some(vis) && same(fieldsOf(c), w.fields) && lead && bare(c.innerText).slice(0, lead.length) === lead);
    if (hits.length !== 1) return { i: w.i, slot: null, found: false, why: hits.length ? `${hits.length} rendered sections match` : 'no rendered section with the same fields and first text' };
    hits[0].setAttribute('data-live-widget', String(w.i));
    return { i: w.i, slot: hits[0].getAttribute('data-slot'), found: true };
  });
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
