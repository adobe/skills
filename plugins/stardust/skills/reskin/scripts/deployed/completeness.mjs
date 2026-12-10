// skills/reskin/scripts/deployed/completeness.mjs — the fourth gate of A1 `content`: every link and heading of the saved
// source page (stardust/current/pages/<slug>.html; hidden ones too: closed menus, tabs, the breadcrumb outside the
// captured scope) reaches the preview, its nav and footer included, or is waived with a reason in
// <dir>/reskin/completeness-waivers.json ([{ text, reason, slug? }]). Run in-process by content.mjs, never a CLI.
//   htmlText(html)       the text of an HTML string: script, style, noscript, template and svg dropped; an inline tag
//                        (INLINE) removed without a space, any other tag and <br> a space. Pure.
//   contentKey(s)        letters and digits only, lower-cased: markup, punctuation and ® never decide a match. Pure.
//   sourceItems(html)    [{ kind: 'link' | 'heading', text, href? }], de-duplicated by text. Pure.
//   missingItems(items, text, waivers, slug)  { missing, waived }: a waiver clears an item only with a reason. Pure.
//   renderedText(url)    the preview's text read in the browser after its EDS decoration settled and a scroll to the
//                        bottom (the footer loads late), by the same rule as htmlText, hidden text included: not
//                        innerText, which leaves out a closed menu's links. Returns { text, deadAnchors }: each in-page
//                        href of <main> (but # and #top) with no element of that id, as DA drops authored ids
//   runCompleteness({ dir, slug, url, report, readText })  writes the report and returns { exit: 0 | 1, report, lines,
//        missing, waived, deadAnchors }; a dead anchor fails like a missing item, with no waiver. readText may return the
//        text alone. A page without a saved source is exit 0, "n/a". A preview it cannot read throws (code 3 on a
//        bot challenge, 124 otherwise); an unreadable waiver file is a UsageError.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { UsageError } from '../figma/errors.mjs';
import { loadMeasureLive } from '../figma-gate/target.mjs';
import { coded, firstLine } from './child.mjs';
import { edsSettle, loadLiveSession } from './eds.mjs';

const INLINE = ['span', 'strong', 'em', 'b', 'i', 'a', 'sup', 'sub', 'small', 'mark'];
const INLINE_TAG = new RegExp(`</?(?:${INLINE.join('|')})\\b[^>]*>`, 'gi');
const INERT = /<!--[\s\S]*?-->|<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi;
const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', reg: '®', trade: '™', copy: '©' };
const decode = (s) => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') { const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
  return ENTITIES[e.toLowerCase()] ?? m;
});
const MAX_LINES = 15;
const WIDTH = 1440;
const NAV_TIMEOUT_MS = 30000;
const EDS_TIMEOUT_MS = 20000;

export const contentKey = (s) => decode(String(s)).normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const htmlText = (html) => decode(String(html).replace(INERT, ' ').replace(INLINE_TAG, '').replace(/<[^>]+>/g, ' '));

export function sourceItems(html) {
  const body = String(html).replace(INERT, ' ');
  const seen = new Set(); const out = [];
  const add = (kind, inner, href) => {
    const text = htmlText(inner).replace(/\s+/g, ' ').trim(); const key = contentKey(text);
    if (key.length < 2 || seen.has(key)) return;
    seen.add(key); out.push(href === undefined ? { kind, text } : { kind, text, href });
  };
  for (const m of body.matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a>/gi)) {
    const href = (m[1].match(/\bhref\s*=\s*["']([^"']*)["']/i) || [])[1];
    if (href !== undefined && !/^(#|javascript:)/i.test(href)) add('link', m[2], href);
  }
  for (const m of body.matchAll(/<h([1-6])\b[^>]*>([\s\S]*?)<\/h\1>/gi)) add('heading', m[2]);
  return out;
}

export function missingItems(items, deliveredText, waivers = [], slug = null) {
  const hay = ` ${contentKey(deliveredText)} `;
  const ok = (waivers || []).filter((w) => w && typeof w.reason === 'string' && w.reason.trim() && (!w.slug || w.slug === slug));
  const missing = []; const waived = [];
  for (const it of items) {
    if (hay.includes(` ${contentKey(it.text)} `)) continue;
    const w = ok.find((x) => contentKey(x.text) === contentKey(it.text));
    (w ? waived : missing).push(w ? { ...it, reason: w.reason } : it);
  }
  return { missing, waived };
}

// Runs in the page: in-page hrefs of <main> that resolve to no element.
const deadOf = () => [...new Set([...document.querySelectorAll('main a[href^="#"]')].map((a) => a.getAttribute('href')))]
  .filter((h) => h.length > 1 && h !== '#top' && !document.getElementById((() => { try { return decodeURIComponent(h.slice(1)); } catch { return h.slice(1); } })()));
// Runs in the page: htmlText's rule over the live DOM.
const textOf = (inline) => {
  const keep = new Set(inline.map((t) => t.toUpperCase()));
  const skip = new Set(['SCRIPT', 'STYLE', 'NOSCRIPT', 'TEMPLATE', 'SVG']);
  const parts = [];
  const walk = (node) => {
    for (const c of node.childNodes) {
      if (c.nodeType === 3) { parts.push(c.nodeValue); continue; }
      if (c.nodeType !== 1) continue;
      const tag = c.tagName.toUpperCase();
      if (skip.has(tag)) continue;
      if (tag === 'BR') { parts.push(' '); continue; }
      const gap = keep.has(tag) ? '' : ' ';
      parts.push(gap); walk(c); parts.push(gap);
    }
  };
  walk(document.body);
  return parts.join('');
};

export async function renderedText(url, { edsTimeoutMs = EDS_TIMEOUT_MS } = {}) {
  const { openBrowser, openPage } = await loadMeasureLive();
  const { gotoLive } = await loadLiveSession();
  const browser = await openBrowser({ mode: 'plain' });
  try {
    const { ctx, page } = await openPage(browser, { width: WIDTH, height: 900 });
    try {
      await gotoLive(page, url, { waitUntil: 'domcontentloaded', timeoutMs: NAV_TIMEOUT_MS, settleMs: 0 });
      await edsSettle(page, { timeoutMs: edsTimeoutMs });
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await edsSettle(page, { timeoutMs: edsTimeoutMs });
      return { text: await page.evaluate(textOf, INLINE), deadAnchors: await page.evaluate(deadOf) };
    } finally { await ctx.close(); }
  } catch (e) {
    if (e?.name === 'BotChallengeError') throw coded(3, e.message);
    const why = e?.name === 'LiveHTTPError' ? `HTTP ${e.status} at ${url}` : firstLine(String(e?.message ?? e)) || 'the page could not be read';
    throw coded(124, `completeness could not read the preview: ${why}`);
  } finally { await browser.close(); }
}

function readWaivers(file) {
  if (!existsSync(file)) return [];
  let list;
  try { list = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { throw new UsageError(`${file} is not JSON (${e.message}): fix it or remove it`); }
  if (!Array.isArray(list)) throw new UsageError(`${file} must be an array of { text, reason, slug? }`);
  return list;
}

const itemLine = (it) => `${it.kind} "${it.text}"${it.href ? ` (${it.href})` : ''}`;

export async function runCompleteness({ dir, slug, url, report, readText = renderedText }) {
  const source = join(dir, 'current', 'pages', `${slug}.html`);
  const waiverFile = join(dir, 'reskin', 'completeness-waivers.json');
  if (!existsSync(source)) {
    writeFileSync(report, `# completeness — ${slug}\n\nn/a: no saved source page (${source})\n`);
    return { exit: 0, report, lines: [], missing: [], waived: [], deadAnchors: [] };
  }
  const waivers = readWaivers(waiverFile);
  const items = sourceItems(readFileSync(source, 'utf8'));
  const read = await readText(url);
  const { text, deadAnchors = [] } = typeof read === 'string' ? { text: read } : read;
  const { missing, waived } = missingItems(items, text, waivers, slug);
  const md = [`# completeness — ${slug}`, '', `source: ${source}`, `preview: ${url}`, `${items.length} source links and headings, ${missing.length} missing, ${waived.length} waived; ${deadAnchors.length} in-page link(s) with no target`, ''];
  if (missing.length) md.push('## Missing', '', 'Add each where the source places it (page, nav or footer document), redeploy, run the gate again; waive one only with a reason in', `${waiverFile}.`, '', ...missing.map((m) => `- ${itemLine(m)}`), '');
  if (waived.length) md.push('## Waived', '', ...waived.map((w) => `- ${itemLine(w)}: ${w.reason}`), '');
  if (deadAnchors.length) md.push('## In-page links with no target', '', 'DA drops authored ids and EDS ids each heading from its text: point the href at that id (stream-render does), redeploy, run the gate again.', '', ...deadAnchors.map((h) => `- ${h}`), '');
  writeFileSync(report, md.join('\n'));
  const lines = [
    ...(missing.length ? [`FAIL completeness: ${missing.length} source link(s)/heading(s) missing from the preview (${report})`, ...missing.slice(0, MAX_LINES - 1).map((m) => `  ${itemLine(m)}`)] : []),
    ...(deadAnchors.length ? [`FAIL completeness: ${deadAnchors.length} in-page link(s) with no target on the preview: ${deadAnchors.slice(0, MAX_LINES).join(', ')}`] : []),
  ];
  return { exit: missing.length || deadAnchors.length ? 1 : 0, report, lines, missing, waived, deadAnchors };
}
