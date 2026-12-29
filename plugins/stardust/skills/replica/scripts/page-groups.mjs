#!/usr/bin/env node
/**
 * skills/replica/scripts/page-groups.mjs — which pages are built alike, how the pages of a group differ, and which few
 * pages to build first. Reads the captured HTML only: no browser, no request, seconds for a thousand pages.
 *
 * Usage: node page-groups.mjs [<folder with *.html>] [--out <file.md>] [--json <file.json>]
 *   <folder>   default stardust/current/pages (what extract/crawl.mjs writes)
 *   --out      write the list there instead of to stdout; it always fits one read
 *   --json     the same with every page and every difference
 *
 * The list names: the pages to build first (together they show every group and every difference found on 1 % of the
 * pages or more), then what stands with the same words on nearly every page beside the header and the footer (put in once,
 * by code), then each group with its differences, the number of pages that have it and one example, then the
 * pages in no group. It sees markup, not CSS or what a script adds later: a group is a proposal, split or join it.
 * Exit 0 = written, 1 = no pages.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { availableParallelism } from 'node:os';
import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints

// The HTML reader lives with the spec skill: the plugin tree or the stardust/scripts/ copy.
const READER = ['../../spec/scripts/lib.mjs', '../spec/lib.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!READER) throw new Error('page-groups.mjs: spec/lib.mjs not found. Copy skills/spec/scripts/ to stardust/scripts/spec/');
const { parseHTML, helpAndExit, isMain } = await import(READER.href);
const NEAR = 0.85; const MOST = 40; // a page is close to a build page when they share this part; no more build pages than this for closeness
const ALIKE = 0.6; // two pages are built alike when they share this part of what is not on every page
const SKIP = new Set(['script', 'style', 'noscript', 'template', 'link', 'meta', 'svg', 'head']);
const KINDS = new Set(['table', 'iframe', 'video', 'blockquote', 'ul', 'ol', 'figure', 'figcaption', 'h2', 'h3', 'h4', 'h5', 'h6', 'form', 'pre', 'audio', 'dl', 'hr', 'img', 'code']);
// what other companies put on a page: consent, advertising, chat, translation. Not the page's design
export const FOREIGN = /onetrust|optanon|(^|[ _-])ot-|otflat|cybot|cookiebot|usercentrics|truste|didomi|qc-cmp|osano|ub-emb|doubleclick|googletag|adsbygoogle|fls\.|facebook\.com\/tr|recaptcha|grecaptcha|intercom|drift-|hubspot-messages|goog-te|skiptranslate|bat\.bing|criteo|adsrvr|demdex|gtm|hotjar|qualtrics/i;
// what a script adds while the page runs: the state of a carousel or a lazy picture, not another design
const STATE = /^(slick-(?!slider)|swiper-(?!container)|(is|has)-(active|open|visible|hidden|loaded|selected|current|focus|sticky|stuck|animat|init)|js-|lazy|loaded|active|open|show|hide|hidden|in-?view|aos-|wow|animate|visible|current|selected|draggable|collapsed?|initiali[sz]ed|sr-only)/i;
const BLOCKISH = new Set(['div', 'section', 'article', 'aside', 'main', 'figure', 'li', 'p', 'span']);

export function norm(c) {
  let x = c.slice(0, 45);
  if (/(^|[-_])(?=[a-z]*\d)(?=\d*[a-zA-Z])[a-zA-Z0-9]{6,}$/.test(x)) x = x.replace(/[a-zA-Z0-9]{6,}$/, '*');
  return x.replace(/\d+/g, '#');
}

export const treeOf = (html) => parseHTML(html.replace(/<(script|style|noscript|template)\b[\s\S]*?<\/\1\s*>/gi, '').replace(/<svg\b[\s\S]*?<\/svg\s*>/gi, '<x-icon></x-icon>'));
// the frame of the site, built once anyway, and what comes over a page: consent, pop-ups, notices, links to skip to the content
const FRAME = /(^|[\s_-])(site-?|page-?)?(header|footer|nav(bar|igation)?|menu|breadcrumbs?|masthead|skip)([\s_-]|$)|cookie|consent|pop-?up|modal|overlay|dialog|toast|flyout|notification|(^|[\s_-])alert/i;
const holdsPage = (el) => (el.children || []).some((c) => c.tag === 'main' || c.tag === 'h1' || (c.attrs || {}).role === 'main' || holdsPage(c)); // a wrapper of everything, whatever its name says
const LEAST_PAGES = 5; const NEARLY = 0.85; // a part is on nearly every page from this share on, and with this many pages at least

/** The parts of one page with their words, header, footer and pop-ups left out: [{ words, up: the place of the part it stands in, or -1, name }]. Long ones have no words. */
export function partsOf(root) {
  const out = [];
  const visit = (el, up) => {
    if (!el.tag) return el.text || ''; const a = el.attrs || {}; if (SKIP.has(el.tag) || ['header', 'footer', 'nav', 'dialog'].includes(el.tag)) return ''; const own = !['#root', 'html', 'body', 'main'].includes(el.tag) && !holdsPage(el);
    if (own && (/^(banner|contentinfo|navigation|dialog|alertdialog)$/.test(a.role || '') || FOREIGN.test(`${a.id || ''} ${a.class || ''}`) || FRAME.test(`${a.id || ''} ${a.class || ''}`) || (el.tag === 'a' && /^#./.test(a.href || '')))) return '';
    const me = own ? out.push({ words: '', up, name: '' }) - 1 : up; const t = (el.children || []).map((c) => visit(c, me)).join(' '); if (!own) return t;
    const words = t.replace(/&nbsp;|\s+/g, ' ').trim(); const first = (a.class || '').split(/\s+/)[0]; if (words.length < 1500 && words.split(' ').length >= 3) Object.assign(out[me], { words, name: first ? `.${first.slice(0, 45)}` : `<${el.tag}>` }); return t;
  };
  visit(root, -1); return out;
}
/** What stands on nearly all pages with the same words, the largest part only: [{ words, name, n, lack: [page] }]. Pure. */
export function shared(pages) {
  const N = pages.length; if (N < LEAST_PAGES) return []; const count = new Map(); for (const p of pages) for (const w of new Set(p.parts.map((x) => x.words))) if (w) count.set(w, (count.get(w) || 0) + 1);
  const wide = (w) => !!w && count.get(w) >= NEARLY * N; const inside = new Set(); const got = new Map();
  for (const p of pages) for (const x of p.parts) if (wide(x.words)) { let u = x.up; while (u >= 0 && !wide(p.parts[u].words)) u = p.parts[u].up; if (u >= 0 && p.parts[u].words !== x.words) inside.add(x.words); else if (u < 0 && !got.has(x.words)) got.set(x.words, x.name); }
  return [...got].filter(([w]) => !inside.has(w)).map(([words, name]) => { const lack = pages.filter((p) => !p.parts.some((x) => x.words === words)).map((p) => p.name); return { words, name, n: N - lack.length, lack }; });
}

/** The features of one page: component names, kinds of content, inline styles, empty endings. */
export function features(html) {
  const root = typeof html === 'string' ? treeOf(html) : html; const F = new Set();
  let paras = 0; let just = 0;
  const visit = (el, zone) => { // → { text, media } of the element
    let text = el.text && /[^\s\u00a0]/.test(el.text) ? 1 : 0; let media = 0; if (!el.tag) return { text, media };
    if (SKIP.has(el.tag)) return { text: 0, media: 0 };
    const a = el.attrs || {}; const names = `${a.id || ''} ${a.class || ''}`; const src = a.src || a['data-src'] || '';
    if (el.tag !== 'body' && el.tag !== 'html' && el.tag !== '#root' && (FOREIGN.test(names) || (el.tag === 'iframe' && (FOREIGN.test(src) || !/^(https?:)?\/\//.test(src))))) return { text: 0, media: 0 };
    let z = zone; if (!z && (el.tag === 'header' || el.tag === 'footer')) { z = el.tag; F.add(`<${el.tag}>`); }
    if (['img', 'iframe', 'video', 'picture', 'audio', 'input', 'button', 'x-icon'].includes(el.tag)) media = 1;
    for (const c of el.children || []) { const r = visit(c, z); text |= r.text; media |= r.media; }
    const cl = (a.class || '').split(/\s+/).filter((c) => c && !c.includes('/') && !STATE.test(c)).map(norm);
    if (z) { if (cl.length) F.add(`${z} .${cl[0]}`); return { text, media }; } // built once for the site: only which parts it has
    if (KINDS.has(el.tag)) F.add(`<${el.tag}>`);
    if (el.tag === 'iframe') F.add(`iframe ${((/^(?:https?:)?\/\/([^/]+)/.exec(src)) || [])[1]}`);
    for (const c of cl) F.add(`${el.tag === 'body' ? 'body' : ''}.${c}`);
    if (cl.length && BLOCKISH.has(el.tag)) F.add(`${text || media ? 'with' : 'empty'} .${cl[0]}`);
    const s = (a.style || '').toLowerCase();
    if (s) {
      for (const [, p, v] of s.matchAll(/(?:^|;)\s*(text-align|float|columns|background-color|background-image)\s*:\s*([a-z-]+)/g)) if (!['left', 'start', 'inherit', 'initial', 'url', 'none', 'transparent'].includes(v)) F.add(`style ${p}: ${v}`);
      const f = /font-family\s*:\s*([^;,]+)/.exec(s); if (f && !/emoji|inherit/.test(f[1])) F.add(`style font: ${f[1].replace(/&quot;|["']/g, '').trim().slice(0, 25)}`);
    }
    if (el.tag === 'p') {
      if (text) { paras += 1; if (/text-align\s*:\s*justify/.test(s)) just += 1; }
      const sib = (el.parent.children || []).filter((x) => x.tag); if (!text && !media && sib[sib.length - 1] === el) F.add('ends with an empty paragraph');
    }
    return { text, media };
  };
  visit(root, null); if (paras && just > paras / 2) F.add('most paragraphs justified');
  return [...F];
}

const bits = (n) => { let c = 0; for (let x = n; x; x &= x - 1) c += 1; return c; };
const makeSet = (n) => new Uint32Array(Math.ceil(n / 32)); const add = (s, i) => { s[i >>> 5] |= 1 << (i & 31); };
const both = (a, b) => { let n = 0; for (let i = 0; i < a.length; i += 1) n += bits(a[i] & b[i]); return n; }; const size = (a) => both(a, a);

/** pages: [{ name, f: [feature] }] → groups with their variations, and the pages to build. */
export function facts(pages) {
  const N = pages.length; const count = new Map(); for (const p of pages) for (const k of p.f) count.set(k, (count.get(k) || 0) + 1);
  const ids = new Map([...count.keys()].filter((k) => count.get(k) < 0.98 * N && count.get(k) > 1).map((k, i) => [k, i]));
  const sets = new Map(); // equal pages first
  for (const p of pages) { const s = makeSet(ids.size); for (const k of p.f) if (ids.has(k)) add(s, ids.get(k)); const key = s.join(); if (!sets.has(key)) sets.set(key, { s, n: size(s), pages: [] }); sets.get(key).pages.push(p); }
  const leaders = [];
  for (const x of [...sets.values()].sort((a, b) => b.pages.length - a.pages.length || b.n - a.n)) {
    let best = null; let top = 0; for (const l of leaders) { const i = both(x.s, l.s); const u = x.n + l.n - i; const j = u ? i / u : 1; if (j > top) { top = j; best = l; } }
    if (top >= ALIKE) best.pages.push(...x.pages); else leaders.push({ s: x.s, n: x.n, pages: [...x.pages] });
  }
  const groups = leaders.map((l) => l.pages).sort((a, b) => b.length - a.length); const least = Math.max(1, Math.ceil(0.01 * N)); const out = [];
  for (const g of groups) {
    const n = g.length; if (n < 3) { out.push({ pages: g, variations: [], single: [] }); continue; }
    const by = new Map(); g.forEach((p, i) => p.f.forEach((k) => { if (!by.has(k)) by.set(k, makeSet(n)); add(by.get(k), i); }));
    const V = []; for (const [k, s] of [...by].sort((a, b) => size(b[1]) - size(a[1]))) {
      const c = size(s); if (c >= 0.95 * n) continue; const near = V.find((v) => { const i = both(v.s, s); return i >= 0.9 * (v.c + c - i); }); if (near) near.names.push(k); else V.push({ s, c, names: [k] });
    }
    const where = (v) => g.filter((_, i) => v.s[i >>> 5] & (1 << (i & 31)));
    out.push({ pages: g, variations: V.filter((v) => v.c > 1).map((v) => ({ names: v.names, pages: where(v) })), single: V.filter((v) => v.c === 1).map((v) => ({ names: v.names, pages: where(v) })) });
  }
  // the fewest pages that show every variation on 1 % of the pages or more, and one page of every group
  const need = []; for (const g of out) { if (g.pages.length >= 3) need.push(new Set(g.pages.map((p) => p.name))); for (const v of [...g.variations, ...g.single.filter((x) => x.names.some(plain))]) if (v.pages.length >= least) need.push(new Set(v.pages.map((p) => p.name))); }
  const build = []; let left = need;
  while (left.length) { const c = new Map(); for (const s of left) for (const p of s) c.set(p, (c.get(p) || 0) + 1); const [p, k] = [...c].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length || a[0].localeCompare(b[0]))[0]; build.push({ page: p, shows: k }); left = left.filter((s) => !s.has(p)); }
  // then pages that stand for the most others that are not yet close to a build page, until 95 % of the pages in groups are
  const same = [...sets.values()].filter((x) => groups.some((g) => g.length >= 3 && g.includes(x.pages[0]))); const setOf = new Map(); for (const x of sets.values()) for (const p of x.pages) setOf.set(p.name, x);
  const close = (a, b) => { const i = both(a.s, b.s); const u = a.n + b.n - i; return !u || i / u >= NEAR; }; const total = same.reduce((n, x) => n + x.pages.length, 0);
  let far = same.filter((x) => !build.some((b) => close(x, setOf.get(b.page)))); const count2 = (l) => l.reduce((n, x) => n + x.pages.length, 0); const cap = Math.min(MOST, Math.max(build.length, Math.ceil(0.2 * N)));
  while (count2(far) > 0.05 * total && build.length < cap) { let top = null; let k = 0; for (const x of far) { const n = count2(far.filter((y) => close(x, y))); if (n > k) { k = n; top = x; } } build.push({ page: top.pages.map((p) => p.name).sort((a, b) => a.length - b.length || a.localeCompare(b))[0], like: k }); far = far.filter((y) => !close(top, y)); }
  return { pages: N, least, shared: shared(pages.filter((p) => p.parts)), groups: out, build, common: need.length, near: total ? 1 - count2(far) / total : 1 };
}
const plain = (k) => /^(<|iframe|style|ends|most)/.test(k); // says something about the content, not only a class name
const rank = (k) => (/^(most|ends)/.test(k) ? 0 : k.startsWith('style') ? 1 : /^(<|iframe)/.test(k) ? 2 : k.startsWith('empty') ? 3 : k.startsWith('.') ? 4 : 5);
const label = (names) => { const u = names.filter((k) => !k.startsWith('with ') || !names.includes(k.slice(5))).sort((a, b) => rank(a) - rank(b) || a.length - b.length); return u.slice(0, 3).join(', ') + (u.length > 3 ? ` +${u.length - 3}` : ''); };

/** The list for the AI, always short enough to read in one go: the rarest differences are only counted when it is too long. */
export function text(r, limit = 23000) { for (let k = 1; ; k += 1) { const t = render(r, k); if (t.length <= limit || k > 50) return t; } }
function render(r, k) {
  const cut = (s) => (s.length > 60 ? `${s.slice(0, 57)}…` : s); const eg = (ps) => cut(ps.map((p) => p.name).sort((a, b) => a.length - b.length || a.localeCompare(b))[0]);
  const real = r.groups.filter((g) => g.pages.length >= 3); const alone = r.groups.filter((g) => g.pages.length < 3).flatMap((g) => g.pages);
  const L = [`${r.pages} pages: ${real.length} groups built alike, ${alone.length} pages in no group.`, '', `## Build these ${r.build.length} pages first`, `Together they show every group and every difference found on ${r.least} page${r.least > 1 ? 's' : ''} or more.${alone.length ? ` The ${alone.length} pages in no group (at the end) are built one by one.` : ''} ${Math.round(100 * r.near)} % of the pages in groups are close to one of them.`, ''];
  for (const b of r.build) { const g = real.findIndex((x) => x.pages.some((p) => p.name === b.page)); L.push(`- ${b.page} (group ${g + 1 || 'none'}, ${b.shows ? `${b.shows} new` : `stands for ${b.like} pages`})`); }
  if ((r.shared || []).length) {
    L.push('', '## On nearly every page', 'Beside the header and the footer, with the same words each time. Put each in once, by code, for every page, before the pages are built.');
    for (const x of r.shared.slice(0, 12)) L.push(`- ${x.n}: ${x.name} "${cut(x.words)}"${x.lack.length ? ` | not on ${x.lack.slice(0, 5).map(cut).join(', ')}${x.lack.length > 5 ? `, ${x.lack.length - 5} more` : ''}` : ''}`);
  }
  real.forEach((g, i) => {
    const n = g.pages.length; const min = Math.max(1 + k, Math.min(r.least, Math.ceil(n / 20))); const shown = g.variations.filter((v) => v.pages.length >= min); const rare = g.variations.length - shown.length;
    L.push('', `## Group ${i + 1}: ${n} pages like ${eg(g.pages)}`); for (const v of shown) L.push(`- ${v.pages.length}: ${label(v.names)} | ${eg(v.pages)}`);
    const one = g.single.map((v) => ({ v, k: v.names.filter(plain) })).filter((x) => x.k.length); if (one.length) L.push(`- on one page: ${one.slice(0, 6).map((x) => `${x.k.slice(0, 2).join(', ')} (${eg(x.v.pages)})`).join('; ')}${one.length > 6 ? `; ${one.length - 6} more` : ''}`);
    if (rare) L.push(`- ${rare} rarer differences, on fewer than ${min} pages each`);
  });
  if (alone.length) L.push('', `## In no group`, alone.slice(0, 40).map((p) => cut(p.name)).join(', ') + (alone.length > 40 ? `, ${alone.length - 40} more` : ''));
  return `${L.join('\n')}\n`;
}

if (!isMainThread && workerData?.facts) {
  parentPort.postMessage(workerData.files.map((f) => { const root = treeOf(readFileSync(f, 'utf8')); return { name: f.split('/').pop().slice(0, -5), f: features(root), parts: partsOf(root).map((x) => (x.words ? x : { up: x.up, words: '' })) }; }));
} else if (isMain(import.meta.url)) {
  helpAndExit(import.meta.url); const dir = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : join('stardust', 'current', 'pages'); const opt = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : null; };
  if (!existsSync(dir)) { console.error(`page-groups: no folder ${dir}`); process.exit(1); }
  const t0 = Date.now(); const files = readdirSync(dir).filter((f) => f.endsWith('.html')).sort().map((f) => join(dir, f)); if (!files.length) { console.error(`page-groups: no *.html in ${dir}`); process.exit(1); }
  const W = Math.min(6, availableParallelism(), Math.ceil(files.length / 20)); const parts = Array.from({ length: W }, (_, w) => files.filter((_f, i) => i % W === w));
  const pages = (await Promise.all(parts.map((p) => new Promise((ok, no) => { new Worker(fileURLToPath(import.meta.url), { workerData: { facts: true, files: p } }).on('message', ok).on('error', no); })))).flat().sort((a, b) => a.name.localeCompare(b.name));
  const r = facts(pages); const md = text(r); if (opt('--out')) writeFileSync(opt('--out'), md); else process.stdout.write(md);
  if (opt('--json')) writeFileSync(opt('--json'), JSON.stringify({ pages: r.pages, build: r.build, shared: r.shared, groups: r.groups.map((g) => ({ pages: g.pages.map((p) => p.name), variations: [...g.variations, ...g.single].map((v) => ({ names: v.names, pages: v.pages.map((p) => p.name) })) })) }));
  console.error(`page-groups: ${r.pages} pages, ${r.groups.filter((g) => g.pages.length >= 3).length} groups, ${r.build.length} pages to build for ${r.common} differences, ${Math.round(100 * r.near)} % of pages close, ${md.length} characters, ${((Date.now() - t0) / 1000).toFixed(1)} s`);
}
