#!/usr/bin/env node
/**
 * skills/reskin/scripts/page-sanity.mjs — the PAGE SANITY GATE.
 *
 * The rendered page holds nothing the source page does not, in the source's language and shape. It catches what the
 * content gate (dom-equality, scoped to the content, byte equality) cannot: donor sample copy in the header or footer,
 * body text in another language, a table flattened to paragraphs, a footnote marker split off its sentence, a
 * heading hyphenated or broken inside a word, empty grid columns, clipped or broken media.
 *
 * The source page is opened once at 1440 (the --normalize ledger applied, like dom-equality), the rendered page at
 * each --widths width. extractSnapshot runs in the page and returns plain JSON; every check below is a pure function
 * of those snapshots (exported, tested without a browser).
 *
 * Checks (FAIL unless marked):
 *   added         every visible text chunk of the whole rendered page (header and footer included; split into lines and
 *                 sentences, whitespace-normalised, case-sensitive; chunks of 2 characters or fewer, punctuation and
 *                 digits, icon-font ligature words left out) occurs in the source page's text (innerText after the
 *                 ledger, hidden text and alt / title / aria-label / placeholder included); every visible link href
 *                 and image src is on the source page (a link on the rendered page's own host by path — on a file
 *                 render, by its path below the folder the source path mirrors; an image by
 *                 host+path, its data-source-src, or by file name when its host serves no source image; EDS
 *                 media-bus names are not comparable and are counted, not failed); a link to either path of a redirect
 *                 pair (stardust/redirects.tsv and the capture records' url → finalUrl under stardust/current/pages,
 *                 plus --redirects) matches a source link to the other, and a file render of a source URL
 *                 that redirected mirrors the path asked for
 *   lang          <html lang> primary subtag equals the source's; a rendered text block of 8 words or more whose
 *                 stop words say another language (detectLang) and whose text is not on the source
 *   tables        tables of 2 rows or more in the rendered scope: no fewer than in the source scope
 *   footnotes     a block-level element whose whole text is a footnote marker (MARKER), not on the line of the block
 *                 before it, where the source has that marker inline (sup, a #-link, raised, or glued to a word); a
 *                 marker the source raises after a run of text, in the rendered scope after that text but not raised
 *   split         a line of 5 words or more of one source block in scope, rebuilt only from consecutive rendered
 *                 blocks in scope that are not all on one line (a sentence broken into paragraphs at a bold run)
 *   beside        in-scope images of 80×80 px or more, paired by order (skipped when the counts differ): a rendered
 *                 block in scope level with image N (overlapping it by half the lower height, wholly left or right
 *                 of it), a heading or a line of 5 words or more, whose text no source block level with image N holds
 *                 (a composite source section pulled whole into an image-and-text module)
 *   accordion     fewer items that open and close in the rendered scope than in the source scope (2 or more): a
 *                 <details> with a <summary>, or an [aria-expanded][aria-controls] control (not a tab or popup, not in
 *                 a nav or header) whose panel is in scope, counted once per panel; a panel holding its own close
 *                 control is a popup (capture-content records it as a dialog), never an accordion item
 *   tabs          each source tab (an ARIA [role=tab] of a set of 2 or more, its panel in scope, clicked one by one on the
 *                 source) whose label, clicked on the rendered page at the first width (the innermost in-scope element
 *                 with that text, interactive first; a link off the page never followed), shows under half the lines
 *                 only its panel holds (up to 10); panels the rendered page shows all at once pass
 *   hyphens       h1–h6 / [role=heading] with hyphens: auto, word-break: break-all or overflow-wrap: anywhere, or a
 *                 word (between spaces, hyphens and slashes) drawn on more than one line that fits the heading's
 *                 content box whole (a single word wider than the box, a long compound at 360, may break: kept whole
 *                 it would overflow the page)
 *   empty-cells   a grid / flex child in the rendered scope, 40×40 px or more, with no text, no media or form control
 *                 and no background image
 *   clipped-media an img / video / iframe in the rendered scope with under 60% of its box visible inside its clipping
 *                 ancestors (0% is hidden, a scrolling or overflowing carousel track is exempt, and so is object-fit:
 *                 cover clipped by its own frame); a broken image (complete, naturalWidth 0) anywhere; an in-scope img
 *                 drawn with object-fit: fill at an aspect ratio more than 10% off its natural one (its content box,
 *                 padding and border excluded; an SVG is exempt: it keeps its own aspect)
 *   text over image (advisory, never fails) a text block 30% or more of whose box lies over a foreground img, not on a
 *                 panel, where the source had no such overlap for that text
 *
 * Exit: 0 pass, 1 fail, 2 usage / setup error (missing browser.mjs, scope missing), 3 bot challenge on a live page
 *       (never measured), 124 a page load timed out.
 */
import {
  existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, statSync, writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const SELF = fileURLToPath(import.meta.url);

export const HELP = `usage: node page-sanity.mjs --source <url|file> --rendered <url|file>
         [--source-scope 'selA,selB'] [--rendered-scope main] [--normalize <ledger.mjs>] [--widths 1440,360]
         [--report <md>] [--json <file>] [--ua <string>] [--wait-until domcontentloaded] [--headed] [--locale <tag>]
         [--wait-eds] [--eds-timeout <ms>] [--timeout <ms>] [--checks tables,footnotes,...] [--redirects <file|dir>,...]
Page sanity gate: the rendered page (at each --widths width; the source once at 1440, --normalize applied) holds
nothing the source page does not. FAIL checks (--checks runs only those named):
  added          rendered text of the whole page (header and footer too), link hrefs and image srcs not on the source
  lang           <html lang> differs from the source's; a block of 8+ words in another language and not on the source
  tables         fewer tables of 2+ rows in --rendered-scope than in --source-scope
  footnotes      a marker inline on the source rendered as a block of its own, or no longer raised
  split          a source line of 5+ words rebuilt only from several rendered blocks on separate lines
  beside         a heading or 5+ word line beside an in-scope image (paired by order) that the source sets full width
  accordion      fewer items that open and close in --rendered-scope than in --source-scope
  tabs           a source ARIA tab whose label, clicked on the rendered page, does not show its panel's own lines
  hyphens        h1-h6 with hyphens:auto, word-break:break-all or overflow-wrap:anywhere, or a word broken across lines
                 that fits the heading whole
  empty-cells    a 40x40+ grid/flex child in --rendered-scope with no text, media or background image
  clipped-media  under 60% of a media box visible inside its clipping ancestors; a broken image; an image stretched
                 out of its own shape (object-fit: fill, aspect off by over 10%)
Advisory (never fails): text over image.
stdout: "page-sanity PASS" or "page-sanity FAIL <k> checks: added 3, lang 1, ..." then the findings (20 per check,
"+N more"). --report writes the markdown report; --json { pass, checks: { <check>: { pass, findings } }, advisories }.
--wait-eds settles the rendered page's EDS decoration (default on for an EDS host, --eds-timeout 20000 ms).
--timeout bounds each page load (default 60000 ms).
--redirects: redirect pairs for the link check — a .tsv (old path<TAB>new path), a .json or a directory of capture
records ({ url, finalUrl }), added to stardust/redirects.tsv and stardust/current/pages when they exist. A link to
either path of a pair matches a source link to the other.
Exit: 0 pass, 1 fail, 2 usage/setup error, 3 bot challenge on a live page (never measured), 124 a page load timed out.`;

export const CHECKS = ['added', 'lang', 'tables', 'footnotes', 'split', 'beside', 'accordion', 'tabs', 'hyphens', 'empty-cells', 'clipped-media'];
export const CAP = 20;
export const MARKER = /^[*†‡§¶#]+$|^[¹²³⁴⁵⁶⁷⁸⁹⁰]+$|^\(?\d{1,2}\)?$/;
const MEDIA_BUS = /^media_[0-9a-f]{8,}\./i;

// ---- text ---------------------------------------------------------------------------------------------------------

export const norm = (s) => String(s ?? '').normalize('NFC').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => { const t = norm(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** Line and sentence chunks of a text, whitespace-normalised; chunks of ≤ 2 characters and punctuation / digits dropped. */
export function chunks(text) {
  return String(text ?? '').split(/\n+|(?<=[.!?…。！？])\s+/u).map(norm)
    .filter((c) => c.length > 2 && !/^[\p{P}\p{S}\p{N}\s]+$/u.test(c));
}

/** An icon-font ligature word ("east", "search"): drawn as a glyph, its word in the DOM. Runs in the page too. */
export function iconLigature({ text, fontFamily = '', className = '', fontSize = 16, ariaHidden = false }) {
  if (!/^[a-z][a-z0-9_]*$/.test(String(text ?? '').trim())) return false;
  return /icon|symbol|awesome|glyph|ligature/i.test(fontFamily) || /\b(glyph|icons?|material-(icons|symbols)[\w-]*)\b/i.test(className)
    || fontSize === 0 || ariaHidden;
}

// ---- language -----------------------------------------------------------------------------------------------------

const STOP = Object.fromEntries(Object.entries({
  en: 'the and of to in is that for it with as was on are be this by at from or an have not you your we our they their which will can has more all about been but would there what its these into',
  de: 'der die das und ist nicht mit den von zu sich des auf für ein eine einen dem im auch es an werden aus er sie wir ihr ihre oder bei nach wie sind wird über noch nur unser unsere können durch zum zur diese dass',
  fr: 'le la les des et est une un du en que qui dans pour pas sur au aux avec ce ces par plus sont nous vous leur leurs son sa ses mais ou été être cette notre nos votre vos il elle ils à se',
  it: 'il la di che e è per un una del della delle dei degli gli le nel nella con non sono si da al alla alle lo più come ma anche questo questa nostro nostra nostri suo sua loro essere ha hanno tra sul',
  es: 'el la los las de del que y en un una es por para con no se al lo como más su sus pero este esta son nuestro nuestra nuestros también entre sobre desde muy todo todos hay ser ha cuando donde porque',
  nl: 'de het een en van is dat op te in voor met zijn niet aan er ook als bij door om maar naar uit wordt worden kan onze ons deze dit die wij we u uw hun meer tot over of nog',
  pt: 'o a os as de do da dos das e que em um uma para com não no na nos nas por se ao mais como mas é são seu sua seus suas também pelo pela nosso nossa você isso este esta ou',
  sv: 'och att det som en på är av för med till den har de inte om ett men var sig så vi er från kan eller när vår våra din dina sin sina också mot hur under efter alla mer',
  da: 'og i at det er en til som på de med for af den ikke der et har vi kan om fra men eller også vores jeres sin sine hvor når efter alle mere være bliver skal dig din dine',
  no: 'og i det er en til som på de med for av den ikke der et har vi kan om fra men eller også våre vår deres sin sine hvor når etter alle mer være blir skal deg din dine jeg',
  pl: 'i w na z do nie się jest to że o jak ale po co od są przez dla tak czy ich jego jej oraz lub przy tylko może także nasz nasza nasze który która które być już ze we',
}).map(([k, v]) => [k, new Set(v.split(' '))]));

/** The language a text's stop words say (en de fr it es nl pt sv da no pl): ≥ 3 hits and ≥ 2× the runner-up, else null. */
export function detectLang(text) {
  const words = norm(text).toLowerCase().split(/[^\p{L}]+/u).filter(Boolean);
  const hits = Object.keys(STOP).map((l) => [l, words.filter((w) => STOP[l].has(w)).length]).sort((a, b) => b[1] - a[1]);
  const [[lang, top], [, next]] = hits;
  return top >= 3 && top >= 2 * next ? lang : null;
}

export const primaryLang = (l) => { const p = String(l ?? '').trim().toLowerCase().split(/[-_]/)[0]; return p === 'nb' || p === 'nn' ? 'no' : p; };

// ---- URLs ---------------------------------------------------------------------------------------------------------

/** host, host+path(+query) and path of a link; null for script, data and blob URLs. mailto: and tel: keep the raw value. */
export function linkKey(href, base) {
  let u; try { u = new URL(href, base); } catch { return null; }
  if (/^(javascript|data|blob):$/.test(u.protocol)) return null;
  if (u.protocol === 'mailto:' || u.protocol === 'tel:') return { raw: u.href.toLowerCase(), host: '', abs: u.href.toLowerCase(), path: u.href.toLowerCase() };
  u.hash = '';
  const path = `${u.pathname.replace(/\/index\.html?$/, '/').replace(/\.html?$/, '').replace(/\/+$/, '') || '/'}${u.search}`;
  return { host: u.protocol === 'file:' ? 'file:' : u.host, abs: `${u.protocol === 'file:' ? 'file:' : u.host}${path}`, path };
}

/** host, host+path (query dropped: cache-busters) and file name of an image URL; null for data: URIs. */
export function imageKey(src, base) {
  let u; try { u = new URL(src, base); } catch { return null; }
  if (u.protocol === 'data:' || u.protocol === 'blob:') return null;
  const host = u.protocol === 'file:' ? 'file:' : u.host;
  let file = u.pathname.split('/').pop() || '';
  try { file = decodeURIComponent(file); } catch { /* keep the raw name */ }
  return { host, abs: `${host}${u.pathname}`, file: file.toLowerCase() };
}

// ---- checks over snapshots ----------------------------------------------------------------------------------------
// A snapshot (extractSnapshot) is { url, width, lang, text, blocks: [{ text, landmark, tag, sameLine, inScope, markers,
// marks: [{ m, before }] }], links: [{ href, landmark }], images: [{ src, sourceSrc, landmark }] (the source: every image
// URL it names), tables, accordions, headings, cells, media, overlaps, inlineMarkers }.

const redirectPath = (u) => { const k = linkKey(u, 'https://redirect.invalid/'); return k && k.host !== '' ? k.path : null; };

/** A redirects.tsv (`<old path>\t<new path>` per line, `#` comments) → [[old, new]] link paths. */
export function parseRedirectsTsv(text) {
  return String(text ?? '').split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#'))
    .map((l) => l.split('\t').map((c) => c.trim())).filter((c) => c.length >= 2)
    .map(([a, b]) => [redirectPath(a), redirectPath(b)]).filter(([a, b]) => a && b && a !== b);
}

/** Capture records ({ url, finalUrl }) → [[old, new]] link paths of the same-host redirects among them. */
export function redirectsFromRecords(records) {
  const out = [];
  for (const r of records ?? []) {
    let a; let b; try { a = new URL(r?.url); b = new URL(r?.finalUrl); } catch { continue; }
    if (a.host !== b.host) continue;
    const pa = redirectPath(a.href); const pb = redirectPath(b.href);
    if (pa && pb && pa !== pb) out.push([pa, pb]);
  }
  return out;
}

/** Rendered text chunks, link hrefs and image srcs that are not on the source page. `redirects` ([[old, new]] link
 * paths) makes a link to either path of a pair match the other. */
export function checkAdded(src, rnd, { redirects = [] } = {}) {
  const pool = norm(src.text);
  const findings = []; const seen = new Set(); const notes = [];
  for (const b of rnd.blocks ?? []) {
    for (const c of chunks(b.text)) {
      // a sentence stop the rendering appended ("Impressum.") does not make the words new
      if (pool.includes(c) || pool.includes(c.replace(/[.!?…:;,]+$/u, '')) || seen.has(c)) continue;
      seen.add(c); findings.push(`added: ${b.landmark}: "${clip(c, 80)}"`);
    }
  }
  const rHost = linkKey(rnd.url ?? 'file:///', 'file:///')?.host;
  const to = new Map(redirects);
  const via = (p) => { let q = p; for (let i = 0; i < 5 && to.has(q); i += 1) q = to.get(q); return q; };
  const sLinks = (src.links ?? []).map((l) => linkKey(l.href, src.url)).filter(Boolean);
  const abs = new Set(sLinks.flatMap((k) => [k.abs, `${k.host}${via(k.path)}`]));
  const paths = new Set(sLinks.flatMap((k) => [k.path, via(k.path)]));
  const self = linkKey(rnd.url ?? '', 'file:///');
  // A file render mirrors the site below a root (…/migrated/en/x.html for /en/x): its relative links resolve under that root.
  // The source URL may have redirected: the render mirrors the path asked for, any path that redirects where it landed.
  const sPath = src.url ? linkKey(src.url)?.path : null;
  let root = null;
  if (rHost === 'file:' && self && sPath) {
    const asked = [sPath, ...[...to.keys()].filter((p) => p !== sPath && via(p) === via(sPath))];
    if (sPath === '/') root = self.path;
    else {
      const p = asked.find((a) => a !== '/' && self.path.endsWith(a) && self.path.length > a.length);
      if (p) root = self.path.slice(0, -p.length);
    }
  }
  const local = (k) => (root && (k.path === root || k.path.startsWith(`${root}/`)) ? k.path.slice(root.length) || '/' : k.path);
  for (const l of rnd.links ?? []) {
    const k = linkKey(l.href, rnd.url);
    if (!k || (self && k.abs === self.abs && /#/.test(l.href))) continue; // an in-page anchor
    const onSource = abs.has(k.abs) || abs.has(`${k.host}${via(k.path)}`)
      || (k.host === rHost && [k.path, local(k)].some((p) => paths.has(p) || paths.has(via(p))));
    if (onSource || seen.has(`link ${k.abs}`)) continue;
    seen.add(`link ${k.abs}`); findings.push(`added link: ${l.landmark}: ${l.href}`);
  }
  const sImgs = (src.images ?? []).map((i) => imageKey(i.src, src.url)).filter(Boolean);
  const iAbs = new Set(sImgs.map((k) => k.abs)); const iFiles = new Set(sImgs.map((k) => k.file)); const iHosts = new Set(sImgs.map((k) => k.host));
  let bus = 0;
  for (const i of rnd.images ?? []) {
    const k = imageKey(i.src, rnd.url);
    if (!k) continue;
    const viaSource = i.sourceSrc ? imageKey(i.sourceSrc, src.url) : null;
    if (iAbs.has(k.abs) || (viaSource && iAbs.has(viaSource.abs)) || (!iHosts.has(k.host) && iFiles.has(k.file))) continue;
    if (MEDIA_BUS.test(k.file)) { bus += 1; continue; }
    if (seen.has(`img ${k.abs}`)) continue;
    seen.add(`img ${k.abs}`); findings.push(`added image: ${i.landmark}: ${i.src}`);
  }
  if (bus) notes.push(`${bus} image(s) under media-bus names not compared (the content gate pairs them)`);
  return { findings, notes };
}

/** <html lang> against the source's, then ≥ 8-word blocks detected in another language and not on the source. */
export function checkLang(src, rnd) {
  const findings = [];
  const s = primaryLang(src.lang); const r = primaryLang(rnd.lang);
  if (s && s !== r) findings.push(`lang: html lang "${rnd.lang ?? ''}", source "${src.lang}"`);
  const page = r || s;
  if (!page) return { findings };
  const pool = norm(src.text);
  for (const b of rnd.blocks ?? []) {
    const t = norm(b.text);
    if (t.split(' ').length < 8) continue;
    const d = detectLang(t);
    if (!d || d === page || chunks(b.text).every((c) => pool.includes(c))) continue;
    findings.push(`lang: ${b.landmark}: detected ${d}, page ${page}: "${clip(t, 60)}"`);
  }
  return { findings };
}

export function checkTables(src, rnd) {
  const s = src.tables ?? 0; const r = rnd.tables ?? 0;
  return { findings: r < s ? [`tables: source ${s}, rendered ${r}`] : [] };
}

const bareMarker = (m) => norm(m).replace(/^\((.*)\)$/, '$1');
const squash = (s) => norm(s).replace(/\s+/g, '');
const scoped = (b) => b.inScope !== false;
/** The markers the source has inline: inside a sup / #-link / raised element of a longer block, or glued to a word. */
export function inlineMarkers(src) {
  const set = new Set((src.inlineMarkers ?? []).map(bareMarker));
  for (const b of src.blocks ?? []) {
    for (const m of String(b.text ?? '').matchAll(/[^\s*†‡§¶#¹²³⁴⁵⁶⁷⁸⁹⁰]([*†‡§¶]+|[¹²³⁴⁵⁶⁷⁸⁹⁰]+)/gu)) set.add(m[1]);
  }
  return set;
}

export function checkFootnotes(src, rnd) {
  const inline = inlineMarkers(src);
  const findings = [];
  for (const b of rnd.blocks ?? []) {
    const t = norm(b.text);
    if (!MARKER.test(t) || b.sameLine || !inline.has(bareMarker(t))) continue;
    findings.push(`footnote split: "${t}" in ${b.landmark}`);
  }
  // a marker the source raises after a run of text, rendered after that text as plain text
  const seen = new Set();
  for (const sb of (src.blocks ?? []).filter(scoped)) {
    for (const { m, before } of sb.marks ?? []) {
      const at = squash(`${before}${m}`);
      if (squash(before).length < 8 || seen.has(at)) continue;
      const flat = (rnd.blocks ?? []).find((b) => scoped(b) && squash(b.text).includes(at) && !(b.markers ?? []).includes(m));
      if (!flat) continue;
      seen.add(at); findings.push(`footnote flattened: "…${clip(before, 30)}${m}" in ${flat.landmark}`);
    }
  }
  return { findings };
}

/** A source line of 5+ words that no rendered block holds, rebuilt from consecutive rendered blocks on separate lines. */
export function checkSplit(src, rnd) {
  const blocks = rnd.blocks ?? [];
  const lines = blocks.flatMap((b, i) => (scoped(b) ? String(b.text ?? '').split('\n').map((t) => ({ k: squash(t), i })).filter((l) => l.k) : []));
  const findings = []; const seen = new Set();
  for (const sb of (src.blocks ?? []).filter(scoped)) {
    for (const line of String(sb.text ?? '').split('\n')) {
      const t = norm(line); const key = squash(t);
      if (t.split(' ').length < 5 || seen.has(key) || lines.some((l) => l.k.includes(key))) continue;
      for (let s = 0; s < lines.length; s += 1) {
        let acc = ''; let e = s;
        while (e < lines.length && acc !== key && key.startsWith(acc + lines[e].k)) { acc += lines[e].k; e += 1; }
        const run = lines.slice(s, e);
        if (acc !== key || run.every((l, k) => !k || l.i === run[k - 1].i || blocks[l.i].sameLine)) continue;
        seen.add(key); findings.push(`split: "${clip(t, 70)}" over ${new Set(run.map((l) => l.i)).size} blocks in ${blocks[run[0].i].landmark}`);
        break;
      }
    }
  }
  return { findings };
}

export function checkAccordion(src, rnd) {
  const s = src.accordions ?? 0; const r = rnd.accordions ?? 0;
  return { findings: s >= 2 && r < s ? [`accordion: source ${s} items open and close, rendered ${r}`] : [] };
}

/**
 * Text set beside an image that the source sets full width: in-scope images are paired by order (no findings when the
 * counts differ); a rendered block beside image N, a heading or a line of 5+ words, whose text no source block beside
 * image N holds.
 */
export function checkBeside(src, rnd) {
  const s = src.beside ?? []; const r = rnd.beside ?? [];
  if (s.length !== r.length) return { findings: [] };
  const findings = [];
  r.forEach((im, k) => {
    const pool = (s[k].blocks ?? []).map((b) => squash(b.text)).join('\n');
    for (const b of im.blocks ?? []) {
      const heading = /^h[1-6]$/.test(b.tag);
      for (const line of String(b.text ?? '').split('\n')) {
        const t = norm(line);
        if (!t || (!heading && t.split(' ').length < 5) || pool.includes(squash(t))) continue;
        findings.push(`beside: "${clip(t, 70)}" beside image ${k + 1} in ${im.landmark}; the source has it full width`);
      }
    }
  });
  return { findings };
}

/** Each source tab (2 or more) whose label, clicked on the rendered page, shows under half the lines only its panel holds. */
export function checkTabs(src, rnd) {
  if ((src.tabs?.length ?? 0) < 2 || !rnd.tabs) return { findings: [] };
  return {
    findings: rnd.tabs.filter((t) => t.seen * 2 < t.of)
      .map((t) => `tabs: "${clip(t.label, 60)}" ${t.found ? 'clicked' : 'no control with this label'}, ${t.seen} of ${t.of} lines of its source panel shown`),
  };
}

const perWidth = (rnds, fn) => {
  const by = new Map();
  for (const r of rnds) for (const f of fn(r)) { if (!by.has(f)) by.set(f, []); by.get(f).push(r.width); }
  return [...by].map(([f, ws]) => (ws.some((w) => w != null) ? `${f} @${ws.join(',')}` : f));
};

export function checkHyphens(rnds) {
  return {
    findings: perWidth(rnds, (r) => (r.headings ?? []).flatMap((h) => {
      const at = `hyphens: ${h.landmark} ${h.tag} "${clip(h.text, 60)}"`;
      const out = [];
      if (h.hyphens === 'auto') out.push(`${at}: hyphens: auto`);
      if (h.wordBreak === 'break-all') out.push(`${at}: word-break: break-all`);
      if (h.overflowWrap === 'anywhere') out.push(`${at}: overflow-wrap: anywhere`);
      for (const w of h.brokenWords ?? []) out.push(`${at}: word broken across lines "${w}"`);
      return out;
    })),
  };
}

export function checkEmptyCells(rnds) {
  return {
    findings: perWidth(rnds, (r) => (r.cells ?? [])
      .filter((c) => c.width >= 40 && c.height >= 40 && !c.text && !c.media && !c.background)
      .map((c) => `empty cell: ${c.path} (${Math.round(c.width)}×${Math.round(c.height)})`)),
  };
}

export function checkClippedMedia(rnds) {
  return {
    findings: perWidth(rnds, (r) => (r.media ?? []).flatMap((m) => {
      if (m.broken) return [`broken image: ${m.path} ${m.src}`];
      const out = [];
      const [nw, nh] = m.natural ?? [];
      // An SVG keeps its own aspect inside the box (preserveAspectRatio), whatever object-fit says.
      const [w, h] = m.content ?? [m.width, m.height];
      if (m.inScope && !m.svg && m.objectFit === 'fill' && nw > 0 && nh > 0 && w > 0 && h > 0
        && Math.abs(Math.log((w / h) / (nw / nh))) > Math.log(1.1)) {
        out.push(`stretched: ${m.path} ${w}×${h} drawn from ${nw}×${nh} (object-fit: fill)`);
      }
      if (!m.inScope || m.carousel || !(m.visible > 0) || m.visible >= 0.6) return out;
      if (m.objectFit === 'cover' && m.clipOwn) return out;
      return [...out, `clipped: ${m.path} ${Math.round(m.visible * 100)}% visible`];
    })),
  };
}

/** Advisory: rendered text over a foreground image where the source had that text over none. */
export function textOverImage(src, rnds) {
  const before = new Set((src.overlaps ?? []).map((o) => norm(o.text)));
  return perWidth(rnds, (r) => (r.overlaps ?? []).filter((o) => !before.has(norm(o.text)))
    .map((o) => `text over image: check the image holds no baked-in text — ${o.landmark}: "${clip(o.text, 60)}" over ${o.src}`));
}

/** Every check (or those `only` names) over the source snapshot and the rendered snapshots (widest first). */
export function runChecks(src, rnds, { only = CHECKS, redirects = [] } = {}) {
  const first = rnds[0];
  const added = only.includes('added') ? checkAdded(src, first, { redirects }) : { findings: [], notes: [] };
  const run = {
    added: () => added.findings,
    lang: () => checkLang(src, first).findings,
    tables: () => checkTables(src, first).findings,
    footnotes: () => checkFootnotes(src, first).findings,
    split: () => checkSplit(src, first).findings,
    beside: () => checkBeside(src, first).findings,
    accordion: () => checkAccordion(src, first).findings,
    tabs: () => checkTabs(src, first).findings,
    hyphens: () => checkHyphens(rnds).findings,
    'empty-cells': () => checkEmptyCells(rnds).findings,
    'clipped-media': () => checkClippedMedia(rnds).findings,
  };
  const out = Object.fromEntries(CHECKS.filter((c) => only.includes(c)).map((c) => { const f = run[c](); return [c, { pass: f.length === 0, findings: f }]; }));
  return { pass: Object.values(out).every((c) => c.pass), checks: out, advisories: textOverImage(src, rnds), notes: added.notes };
}

const capped = (list, cap, indent) => [...list.slice(0, cap).map((f) => `${indent}${f}`), ...(list.length > cap ? [`${indent}+${list.length - cap} more`] : [])];

/** stdout: the verdict line, then each failed check's findings and the advisories, capped at `cap` per list. */
export function verdictLines(result, cap = CAP) {
  const failed = Object.keys(result.checks).filter((c) => !result.checks[c].pass);
  const head = failed.length
    ? `page-sanity FAIL ${failed.length} check${failed.length === 1 ? '' : 's'}: ${failed.map((c) => `${c} ${result.checks[c].findings.length}`).join(', ')}`
    : 'page-sanity PASS';
  return [head, ...failed.flatMap((c) => capped(result.checks[c].findings, cap, '  ')),
    ...capped((result.advisories ?? []).map((a) => `advisory: ${a}`), cap, '  ')];
}

export function reportMd(result, meta = {}) {
  let md = '# Page sanity gate\n\n';
  md += `- Source: ${meta.source ?? ''} (scopes: \`${meta.sourceScope ?? 'main'}\`, normalize: \`${meta.normalize ?? 'default'}\`)\n`;
  md += `- Rendered: ${meta.rendered ?? ''} (scope: \`${meta.renderedScope ?? 'main'}\`, widths: ${meta.widths ?? ''})\n`;
  if (meta.generated) md += `- Generated: ${meta.generated}\n`;
  for (const n of result.notes ?? []) md += `- ${n}\n`;
  md += '\n| Check | Status | Findings |\n|---|---|---|\n';
  for (const c of Object.keys(result.checks)) md += `| ${c} | ${result.checks[c].pass ? 'PASS' : 'FAIL'} | ${result.checks[c].findings.length} |\n`;
  md += `| text over image (advisory) | ${result.advisories?.length ? 'CHECK' : 'PASS'} | ${result.advisories?.length ?? 0} |\n`;
  md += `\n**Overall: ${result.pass ? 'PASS' : 'FAIL'}**\n`;
  for (const c of Object.keys(result.checks).filter((k) => !result.checks[k].pass)) md += `\n## ${c} — FAIL\n\n${capped(result.checks[c].findings, 200, '- ').join('\n')}\n`;
  if (result.advisories?.length) md += `\n## Advisories (never fail)\n\n${capped(result.advisories, 200, '- ').join('\n')}\n`;
  return md;
}

// ---- in the page --------------------------------------------------------------------------------------------------

/**
 * Runs in the page (page.evaluate): self-contained, returns plain JSON. `scope` is the comma-separated scope list;
 * `source` adds the source-only pools (hidden text, attribute text, every image URL the page names).
 */
export function extractSnapshot({ scope, source, imgVisibleSrc, iconSrc, markerSrc }) {
  const imgVisible = (0, eval)(imgVisibleSrc);
  const isIcon = (0, eval)(`(${iconSrc})`);
  const MARK = new RegExp(markerSrc);
  const SKIP = new Set(['script', 'style', 'noscript', 'template', 'title', 'desc']);
  const MEDIA = 'img,picture,video,svg,iframe,canvas,input,select,textarea,object,embed';
  const norm = (s) => String(s ?? '').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const styles = new Map(); const style = (el) => { if (!styles.has(el)) styles.set(el, getComputedStyle(el)); return styles.get(el); };
  const seen = new Map();
  const shown = (el) => {
    if (!seen.has(el)) seen.set(el, el.checkVisibility ? el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : el.getClientRects().length > 0);
    return seen.get(el);
  };
  const sx = window.scrollX; const sy = window.scrollY;
  const box = (r) => ({ x: r.left + sx, y: r.top + sy, w: r.width, h: r.height });
  const inter = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
  const fileOf = (u) => { try { return new URL(u, document.baseURI).pathname.split('/').pop() || u; } catch { return u; } };
  const sels = scope.split(',').map((s) => s.trim().replace(/!$/, '')).filter(Boolean);
  const scopes = sels.map((s) => { try { return document.querySelector(s); } catch { return null; } });
  if (!sels.length || scopes.some((s) => !s)) return { error: `scope missing among: ${scope}` };
  const inScope = (el) => scopes.some((s) => s === el || s.contains(el));
  const landmark = (el) => {
    const h = el.closest('header'); if (h && !h.closest('main')) return 'header';
    const f = el.closest('footer'); if (f && !f.closest('main')) return 'footer';
    const slot = el.closest('[data-slot]'); if (slot) return `${slot.tagName.toLowerCase()}[data-slot="${slot.getAttribute('data-slot')}"]`;
    if (el.closest('main')) return 'main';
    if (el.closest('nav')) return 'nav';
    return 'body';
  };
  const cssPath = (el) => {
    const parts = [];
    for (let e = el; e && e !== document.body && e !== document.documentElement; e = e.parentElement) {
      const tag = e.tagName.toLowerCase();
      if (e.id) { parts.unshift(`${tag}#${CSS.escape(e.id)}`); break; }
      if (e.hasAttribute('data-slot')) { parts.unshift(`${tag}[data-slot="${e.getAttribute('data-slot')}"]`); break; }
      const cls = typeof e.className === 'string' && e.className.trim() ? `.${CSS.escape(e.className.trim().split(/\s+/)[0])}` : '';
      const same = e.parentElement ? [...e.parentElement.children].filter((c) => c.tagName === e.tagName) : [];
      parts.unshift(`${tag}${cls}${same.length > 1 ? `:nth-of-type(${same.indexOf(e) + 1})` : ''}`);
      if (tag === 'main') break;
    }
    return parts.join(' > ');
  };
  const blockOf = (el) => { let b = el; while (b && b !== document.body && ['inline', 'contents'].includes(style(b).display)) b = b.parentElement; return b || document.body; };

  // Text blocks: text nodes grouped by their nearest non-inline ancestor, in document order.
  const recs = new Map(); const rec = (b) => { if (!recs.has(b)) recs.set(b, { parts: [], nodes: [], markers: [], markAt: [], marks: [] }); return recs.get(b); };
  const pool = [];
  let last = null;
  const tw = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT, {
    acceptNode: (n) => (n.nodeType === 1 && SKIP.has(n.tagName.toLowerCase()) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT),
  });
  for (let n = tw.nextNode(); n; n = tw.nextNode()) {
    if (n.nodeType === 1) { if (n.tagName === 'BR' && shown(n.parentElement)) rec(blockOf(n.parentElement)).parts.push('\n'); continue; }
    const v = n.nodeValue; const p = n.parentElement;
    if (!v || !p) continue;
    if (source && v.trim()) pool.push(v);
    if (!shown(p)) continue;
    const b = blockOf(p); const r = rec(b);
    if (last !== b) r.parts.push('\n');
    last = b;
    const t = v.trim();
    if (!t) { r.parts.push(' '); continue; }
    const cs = style(p);
    if (isIcon({ text: t, fontFamily: cs.fontFamily, className: String(p.getAttribute('class') ?? ''), fontSize: parseFloat(cs.fontSize), ariaHidden: !!p.closest('[aria-hidden="true"]') })) { r.parts.push(' '); continue; }
    r.parts.push(v); r.nodes.push(n);
    const raised = p.closest('sup') || /^(super|top|text-top)$/.test(cs.verticalAlign) || (p.closest('a[href*="#"]') && b.contains(p.closest('a[href*="#"]')) && p.closest('a[href*="#"]') !== b);
    if (p !== b && MARK.test(t) && raised) {
      r.markers.push(t); r.markAt.push(r.parts.length - 1);
      r.marks.push({ m: t, before: norm(r.parts.slice(0, -1).join('').split('\n').pop()).slice(-24) });
    }
  }
  const blocks = [];
  for (const [el, r] of recs) {
    const text = r.parts.join('').split('\n').map(norm).filter(Boolean).join('\n');
    if (!text) continue;
    let rect = null;
    for (const n of r.nodes) {
      const rg = document.createRange(); rg.selectNodeContents(n);
      const q = rg.getBoundingClientRect(); if (!q.width || !q.height) continue;
      const k = box(q);
      rect = rect ? { x: Math.min(rect.x, k.x), y: Math.min(rect.y, k.y), w: Math.max(rect.x + rect.w, k.x + k.w) - Math.min(rect.x, k.x), h: Math.max(rect.y + rect.h, k.y + k.h) - Math.min(rect.y, k.y) } : k;
    }
    // the text with its raised footnote markers left out: a rendering that drops or moves a marker is reported by
    // the footnotes check, not again as added text
    const bare = r.markAt.length ? r.parts.map((x, i) => (r.markAt.includes(i) ? '' : x)).join('').split('\n').map(norm).filter(Boolean).join('\n') : null;
    blocks.push({ el, text, bare, landmark: landmark(el), tag: el.tagName.toLowerCase(), rect, markers: r.markers, marks: r.marks, inScope: inScope(el) });
  }
  blocks.forEach((b, i) => {
    const prev = blocks[i - 1];
    b.sameLine = !!(prev && prev.rect && b.rect && Math.min(prev.rect.y + prev.rect.h, b.rect.y + b.rect.h) - Math.max(prev.rect.y, b.rect.y) >= 0.5 * Math.min(prev.rect.h, b.rect.h));
  });
  const inlineMarkers = blocks.flatMap((b) => b.markers.filter((m) => norm(b.text).length > m.length));

  const tables = new Set(scopes.flatMap((s) => [...s.querySelectorAll('table')]).filter((t) => t.rows.length >= 2)).size;

  // items that open and close: a <details> with a <summary>, or a disclosure control's panel (not a tab, popup or menu).
  // A panel holding its own close control (a button or role=button labelled close / dismiss / ×) is a popup, a dialog
  // as capture-content records it, never an accordion item; aria-controls is read as written first (an id can hold a space).
  const chrome = (el) => !!el.closest('nav,[role="navigation"],[role="menu"],[role="menubar"],[role="tablist"]') || landmark(el) === 'header';
  const CLOSE = /^(close|dismiss|×|✕|x)\b|\bclose\b/i;
  const closes = (panel) => [...panel.querySelectorAll('button, [role="button"]')].some((b) => CLOSE.test(norm(b.getAttribute('aria-label') || b.textContent || '')));
  const panels = new Set();
  for (const d of document.querySelectorAll('details')) if (d.querySelector(':scope > summary') && inScope(d) && !chrome(d)) panels.add(d);
  for (const c of document.querySelectorAll('[aria-expanded][aria-controls]')) {
    const pop = c.getAttribute('aria-haspopup');
    if (c.getAttribute('role') === 'tab' || (pop && pop !== 'false') || chrome(c)) continue;
    const ids = c.getAttribute('aria-controls').trim();
    const panel = document.getElementById(ids) || document.getElementById(ids.split(/\s+/)[0]);
    if (panel && inScope(panel) && !panel.contains(c) && !closes(panel)) panels.add(panel);
  }
  const accordions = panels.size;

  const headings = [...document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')].filter(shown).map((h) => {
    const cs = style(h); const broken = [];
    const box = h.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const w = document.createTreeWalker(h, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) {
      for (const m of n.nodeValue.matchAll(/[^\s\-‐‑–—/]{2,}/gu)) {
        const rg = document.createRange(); rg.setStart(n, m.index); rg.setEnd(n, m.index + m[0].length);
        const tops = []; let wide = 0;
        for (const q of rg.getClientRects()) {
          if (q.width > 0.5 && q.height > 0.5) wide += q.width;
          if (q.width > 0.5 && q.height > 0.5 && !tops.some((t) => Math.abs(t - q.top) < q.height / 2)) tops.push(q.top);
        }
        // a word wider than the heading's box cannot be kept whole without overflowing the page
        if (tops.length > 1 && wide <= box + 1 && broken.length < 5) broken.push(m[0].replace(/\u00ad/g, ''));
      }
    }
    return { text: norm(h.textContent).slice(0, 120), tag: h.tagName.toLowerCase(), landmark: landmark(h), hyphens: cs.hyphens || cs.webkitHyphens || 'manual', wordBreak: cs.wordBreak, overflowWrap: cs.overflowWrap || cs.wordWrap, brokenWords: broken };
  });

  const bgOf = (e) => [null, '::before', '::after'].some((p) => (p ? getComputedStyle(e, p) : style(e)).backgroundImage !== 'none');
  const cells = []; const cellSeen = new Set();
  for (const root of scopes) {
    for (const c of [root, ...root.querySelectorAll('*')]) {
      if (!/^(inline-)?(grid|flex)$/.test(style(c).display) || !shown(c)) continue;
      for (const k of c.children) {
        if (cellSeen.has(k) || !shown(k) || /^(absolute|fixed)$/.test(style(k).position)) continue;
        cellSeen.add(k);
        const q = k.getBoundingClientRect();
        if (q.width < 40 || q.height < 40 || norm(k.innerText)) continue;
        cells.push({ path: cssPath(k), width: Math.round(q.width), height: Math.round(q.height), text: false, media: k.matches(MEDIA) || !!k.querySelector(MEDIA), background: [k, ...k.querySelectorAll('*')].slice(0, 300).some(bgOf), landmark: landmark(k) });
      }
    }
  }

  const media = [];
  for (const el of document.querySelectorAll('img,video,iframe')) {
    if (!shown(el)) continue;
    const q = el.getBoundingClientRect(); if (q.width < 2 || q.height < 2) continue;
    const broken = el.tagName === 'IMG' && el.complete && el.naturalWidth === 0 && !!(el.currentSrc || el.getAttribute('src'));
    let x1 = q.left; let y1 = q.top; let x2 = q.right; let y2 = q.bottom;
    let clipper = null; let worst = 0; let carousel = false;
    for (let a = el.parentElement; a && a !== document.body && a !== document.documentElement; a = a.parentElement) {
      const as = style(a); const cx = as.overflowX !== 'visible'; const cy = as.overflowY !== 'visible';
      if (!cx && !cy) continue;
      const ar = a.getBoundingClientRect(); const before = Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      if (cx) { x1 = Math.max(x1, ar.left); x2 = Math.min(x2, ar.right); }
      if (cy) { y1 = Math.max(y1, ar.top); y2 = Math.min(y2, ar.bottom); }
      const cut = before - Math.max(0, x2 - x1) * Math.max(0, y2 - y1);
      if (cut > 0.5) {
        if (cut > worst) { worst = cut; clipper = a; }
        if (/auto|scroll/.test(`${as.overflowX} ${as.overflowY}`) || ((a.scrollWidth > a.clientWidth + 1 || a.scrollHeight > a.clientHeight + 1) && a.querySelectorAll('img,video,iframe').length > 1)) carousel = true;
      }
    }
    const visible = (Math.max(0, x2 - x1) * Math.max(0, y2 - y1)) / (q.width * q.height);
    const clipOwn = !!clipper && clipper.querySelectorAll('img,video,iframe').length === 1 && !norm(clipper.innerText);
    // object-fit draws into the content box: padding and border are not part of the drawn image.
    const es = style(el); const px = (k) => parseFloat(es[k]) || 0;
    const content = [q.width - px('paddingLeft') - px('paddingRight') - px('borderLeftWidth') - px('borderRightWidth'), q.height - px('paddingTop') - px('paddingBottom') - px('borderTopWidth') - px('borderBottomWidth')].map(Math.round);
    const svg = /^data:image\/svg\+xml|\.svg(?:[?#]|$)/i.test(el.currentSrc || el.getAttribute('src') || '');
    media.push({ content, svg, path: cssPath(el), tag: el.tagName.toLowerCase(), src: fileOf(el.currentSrc || el.src || ''), landmark: landmark(el), inScope: inScope(el), width: Math.round(q.width), height: Math.round(q.height), visible: Math.round(visible * 1000) / 1000, objectFit: style(el).objectFit, clipOwn, carousel, broken, natural: el.tagName === 'IMG' && el.naturalWidth > 0 ? [el.naturalWidth, el.naturalHeight] : null });
  }

  const alpha = (c) => { if (c === 'transparent') return 0; const m = /rgba?\(([^)]*)\)/.exec(c); if (!m) return 1; const p = m[1].split(/[\s,/]+/).filter(Boolean); return p.length >= 4 ? parseFloat(p[3]) : 1; };
  const fg = [...document.images].filter((i) => shown(i) && !i.closest('[aria-hidden="true"]'))
    .map((i) => ({ i, r: box(i.getBoundingClientRect()) })).filter(({ r }) => r.w * r.h >= 1600);
  const overlaps = [];
  for (const b of blocks) {
    const ta = b.rect ? b.rect.w * b.rect.h : 0; if (!ta) continue;
    for (const { i, r } of fg) {
      if (b.el.contains(i) || inter(b.rect, r) / ta < 0.3) continue;
      let panel = false;
      for (let a = b.el; a && !a.contains(i); a = a.parentElement) { const c = style(a); if (c.backgroundImage !== 'none' || alpha(c.backgroundColor) > 0.5) { panel = true; break; } }
      if (panel) continue;
      overlaps.push({ text: b.text.slice(0, 120), landmark: b.landmark, src: fileOf(i.currentSrc || i.src || '') });
      break;
    }
  }

  const links = [...document.querySelectorAll('a[href]')].filter((a) => source || shown(a)).map((a) => ({ href: a.href, landmark: landmark(a) }));
  // per in-scope image of 80×80 or more, the in-scope text blocks level with it, wholly left or right of it
  const beside = [...document.images].filter((i) => inScope(i) && imgVisible(i)).map((i) => ({ i, r: box(i.getBoundingClientRect()) }))
    .filter(({ r }) => r.w >= 80 && r.h >= 80)
    .map(({ i, r }) => ({
      landmark: landmark(i),
      blocks: blocks.filter((b) => b.inScope && b.rect && !b.el.contains(i)
        && Math.min(b.rect.y + b.rect.h, r.y + r.h) - Math.max(b.rect.y, r.y) > Math.min(b.rect.h, r.h) / 2
        && (b.rect.x >= r.x + r.w - 1 || b.rect.x + b.rect.w <= r.x + 1)).map((b) => ({ text: b.text, tag: b.tag })),
    }));
  let images;
  if (source) {
    const urls = new Set();
    const add = (u) => { if (!u || /^data:/.test(u)) return; try { urls.add(new URL(u.trim(), document.baseURI).href); } catch { /* not a URL */ } };
    const addSet = (s) => String(s ?? '').split(',').forEach((c) => add(c.trim().split(/\s+/)[0]));
    for (const i of document.querySelectorAll('img')) {
      [i.currentSrc, i.getAttribute('src'), i.dataset.src, i.dataset.lazySrc, i.dataset.original].forEach(add);
      addSet(i.getAttribute('srcset')); addSet(i.dataset.srcset);
    }
    for (const s of document.querySelectorAll('source[srcset], source[data-srcset]')) { addSet(s.getAttribute('srcset')); addSet(s.dataset.srcset); }
    for (const v of document.querySelectorAll('video[poster]')) add(v.getAttribute('poster'));
    for (const m of document.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"]')) add(m.content);
    for (const e of document.querySelectorAll('*')) {
      for (const p of [null, '::before', '::after']) {
        const bg = (p ? getComputedStyle(e, p) : style(e)).backgroundImage;
        if (bg && bg !== 'none') for (const m of bg.matchAll(/url\(\s*(["']?)(.*?)\1\s*\)/g)) add(m[2]);
      }
    }
    images = [...urls].map((src) => ({ src }));
  } else {
    images = [...document.images].filter(imgVisible).map((i) => ({ src: i.currentSrc || i.src || '', sourceSrc: i.dataset.sourceSrc || null, landmark: landmark(i) }));
  }
  let text = document.body.innerText || '';
  if (source) {
    const attrs = [...document.querySelectorAll('[alt],[title],[aria-label],[placeholder],input[type="submit"][value],input[type="button"][value]')]
      .flatMap((e) => ['alt', 'title', 'aria-label', 'placeholder', 'value'].map((a) => e.getAttribute(a)).filter(Boolean));
    text = [text, ...pool, ...blocks.map((b) => b.bare).filter(Boolean), ...attrs].join('\n');
  }
  return {
    url: location.href, lang: document.documentElement.getAttribute('lang') || '', text,
    blocks: blocks.map(({ text: t, landmark: l, tag, sameLine, inScope: s, markers, marks }) => ({ text: t, landmark: l, tag, sameLine, inScope: s, markers, marks })),
    inlineMarkers, links, images, tables, accordions, headings, cells, media, overlaps, beside,
  };
}

/**
 * Runs in the source page (page.evaluate): clicks each ARIA tab ([role=tablist] [role=tab] whose aria-controls or
 * #href panel exists, the tab or its panel in scope) and returns, per tab of a set of 2 or more, its label and up to 10
 * lines of its panel that no other panel of the set holds and that are not a tab label.
 */
export async function sourceTabs({ scope, waitMs = 250 }) {
  const norm = (s) => String(s ?? '').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const lines = (t) => String(t ?? '').split(/\n+/).map(norm).filter((c) => c.length > 2 && !/^[\p{P}\p{S}\p{N}\s]+$/u.test(c));
  const scopes = scope.split(',').map((x) => x.trim().replace(/!$/, '')).filter(Boolean).map((x) => { try { return document.querySelector(x); } catch { return null; } }).filter(Boolean);
  const inScope = (el) => scopes.some((x) => x === el || x.contains(el));
  const panelOf = (t) => {
    const id = (t.getAttribute('aria-controls') || '').trim().split(/\s+/)[0] || (/^#./.test(t.getAttribute('href') || '') ? t.getAttribute('href').slice(1) : '');
    return id ? document.getElementById(id) : null;
  };
  const here = location.href.split('#')[0];
  const guard = (e) => {
    const a = e.target instanceof Element ? e.target.closest('a[href],area[href]') : null;
    if (a && a.href.split('#')[0] !== here) e.preventDefault();
  };
  window.addEventListener('click', guard, true);
  const out = []; let set = 0;
  try {
    for (const list of document.querySelectorAll('[role="tablist"]')) {
      const pairs = [...list.querySelectorAll('[role="tab"]')].filter((t) => t.closest('[role="tablist"]') === list)
        .map((t) => ({ t, p: panelOf(t) })).filter(({ t, p }) => p && (inScope(t) || inScope(p)));
      if (pairs.length < 2) continue;
      const texts = [];
      for (const { t, p } of pairs) { t.click(); await new Promise((r) => { setTimeout(r, waitMs); }); texts.push([...new Set(lines(p.innerText))]); }
      const labels = pairs.map(({ t }) => norm(t.innerText || t.textContent));
      const taken = new Set(labels.map((l) => l.toLowerCase()));
      const kept = pairs.map((_, i) => ({ set, label: labels[i], lines: texts[i].filter((l) => !taken.has(l.toLowerCase()) && !texts.some((o, j) => j !== i && o.includes(l))).slice(0, 10) }))
        .filter((x) => x.label && x.lines.length);
      if (kept.length >= 2) { out.push(...kept); set += 1; }
    }
  } finally { window.removeEventListener('click', guard, true); }
  return out;
}

/**
 * Runs in the rendered page (page.evaluate): for each source tab, clicks the innermost shown in-scope element whose text
 * is the tab's label (an interactive one first; up to 3 tried, a link off the page never followed) and counts the
 * panel lines then visible in scope. Panels shown all at once count too.
 */
export async function probeTabs({ scope, tabs, waitMs = 250 }) {
  const norm = (s) => String(s ?? '').replace(/[\u00ad\u200b-\u200d\u2060\ufeff]/g, '').replace(/\s+/g, ' ').trim();
  const scopes = scope.split(',').map((x) => x.trim().replace(/!$/, '')).filter(Boolean).map((x) => { try { return document.querySelector(x); } catch { return null; } }).filter(Boolean);
  const shown = (e) => (e.checkVisibility ? e.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true }) : e.getClientRects().length > 0);
  const lower = (s) => norm(s).toLowerCase();
  const seen = (ls) => { const v = lower(scopes.map((x) => x.innerText).join('\n')); return ls.filter((l) => v.includes(lower(l))).length; };
  const here = location.href.split('#')[0];
  const guard = (e) => {
    const el = e.target instanceof Element ? e.target : null;
    const a = el?.closest('a[href],area[href]');
    if (a && a.href.split('#')[0] !== here) e.preventDefault();
    const b = el?.closest('button,input');
    if (b?.form && /^(submit|image)$/.test(b.type)) e.preventDefault();
  };
  const ACT = '[role="tab"],button,a[href],summary,[tabindex],li,label';
  window.addEventListener('click', guard, true);
  const out = [];
  try {
    for (const tab of tabs) {
      const want = lower(tab.label);
      const all = scopes.flatMap((x) => [x, ...x.querySelectorAll('*')])
        .filter((e) => { const t = lower(e.textContent); return (t === want || (t.includes(want) && lower(e.innerText) === want)) && shown(e); });
      const cands = all.filter((e) => !all.some((o) => o !== e && e.contains(o)))
        .map((e) => ({ e, rank: e.closest('[role="tab"]') ? 0 : (e.closest(ACT) || getComputedStyle(e).cursor === 'pointer' ? 1 : 2) }))
        .sort((x, y) => x.rank - y.rank).slice(0, 3);
      let best = 0;
      for (const { e } of cands) {
        e.click(); await new Promise((r) => { setTimeout(r, waitMs); });
        best = Math.max(best, seen(tab.lines));
        if (best * 2 >= tab.lines.length) break;
      }
      if (!cands.length) best = seen(tab.lines);
      out.push({ label: tab.label, found: cands.length > 0, seen: best, of: tab.lines.length });
    }
  } finally { window.removeEventListener('click', guard, true); }
  return out;
}

// ---- CLI ----------------------------------------------------------------------------------------------------------

class Halt extends Error { constructor(message, code) { super(message); this.code = code; } }

const VALUE_FLAGS = new Set(['source', 'rendered', 'source-scope', 'rendered-scope', 'normalize', 'widths', 'report', 'json', 'ua', 'wait-until', 'locale', 'eds-timeout', 'timeout', 'checks', 'redirects']);
/** argv → options; a usage error throws Halt(…, 2). */
export function parseArgs(argv) {
  const opts = { 'source-scope': 'main', 'rendered-scope': 'main', widths: '1440,360', 'wait-until': 'domcontentloaded' };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--headed') opts.headed = true;
    else if (a === '--wait-eds') opts.waitEds = true;
    else if (a.startsWith('--') && VALUE_FLAGS.has(a.slice(2))) {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--') || !v.trim()) throw new Halt(`${a} needs a value`, 2);
      opts[a.slice(2)] = v; i += 1;
    } else throw new Halt(`unknown arg: ${a}`, 2);
  }
  if (!opts.source || !opts.rendered) throw new Halt('--source and --rendered are required (--help for usage)', 2);
  const ws = opts.widths.split(',').map((w) => w.trim());
  if (!ws.every((w) => /^[1-9]\d*$/.test(w))) throw new Halt(`--widths needs comma-separated positive integers, got "${opts.widths}"`, 2);
  opts.widthList = ws.map(Number);
  opts.checkList = opts.checks ? opts.checks.split(',').map((c) => c.trim()).filter(Boolean) : CHECKS;
  const unknown = opts.checkList.filter((c) => !CHECKS.includes(c));
  if (unknown.length || !opts.checkList.length) throw new Halt(`--checks takes names among ${CHECKS.join(',')}, got "${opts.checks}"`, 2);
  for (const k of ['eds-timeout', 'timeout']) if (Object.hasOwn(opts, k) && !/^[1-9]\d*$/.test(opts[k])) throw new Halt(`--${k} needs a positive integer (milliseconds), got "${opts[k]}"`, 2);
  return opts;
}

export const DEFAULT_REDIRECTS = ['stardust/redirects.tsv', 'stardust/current/pages'];
/** The redirect pairs of DEFAULT_REDIRECTS that exist, plus those of --redirects (comma-separated files / directories,
 * each must exist): a .tsv
 * file (parseRedirectsTsv), a .json file (capture records, an array or { pages }), a directory of capture records. */
export function loadRedirects(spec, cwd = process.cwd()) {
  const named = spec ? spec.split(',').map((s) => s.trim()).filter(Boolean) : [];
  const out = [];
  for (const rel of [...DEFAULT_REDIRECTS, ...named]) {
    const p = resolve(cwd, rel);
    if (!existsSync(p)) { if (named.includes(rel)) throw new Halt(`--redirects: not found: ${rel}`, 2); continue; }
    const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
    if (statSync(p).isDirectory()) {
      out.push(...redirectsFromRecords(readdirSync(p).filter((f) => f.endsWith('.json')).map((f) => read(join(p, f)))));
    } else if (p.endsWith('.json')) {
      const j = read(p); out.push(...redirectsFromRecords(Array.isArray(j) ? j : j?.pages));
    } else out.push(...parseRedirectsTsv(readFileSync(p, 'utf8')));
  }
  return out;
}

const toUrl = (p) => (/^(https?|file):/.test(p) ? p : pathToFileURL(resolve(p)).href);

async function capture({ browser, live, eds, url, width, scope, normalize, rendered, opts, args, tabs }) {
  const ctx = await live.newLiveContext(browser, { ua: opts.ua, locale: opts.locale, viewport: { width, height: 900 }, stateUrl: url });
  try {
    const page = await ctx.newPage();
    const timeout = opts.timeout ? Number(opts.timeout) : 60000;
    try {
      if (live.isLiveHttpUrl(url)) {
        // solveWindow only under --headed: headless clearance never lands and the loop spends the block budget.
        await live.gotoLive(page, url, { waitUntil: opts['wait-until'], timeoutMs: timeout, settleMs: 0, solveWindow: !!opts.headed });
      } else {
        const { goto } = live;
        await goto(page, url, { waitUntil: 'load', timeout });
        await page.waitForLoadState('networkidle', { timeout: 10000 }).catch(() => {});
      }
    } catch (e) {
      if (e.name === 'BotChallengeError') throw new Halt(e.message, 3);
      if (e.name === 'TimeoutError') throw new Halt(`page load timed out after ${timeout} ms: ${url}`, 124);
      throw new Halt(`navigation failed: ${url}: ${String(e.message).split('\n')[0]}`, 2);
    }
    if (rendered && (opts.waitEds || eds.isEdsHost(url))) {
      const { stalled } = await eds.edsSettle(page, { timeoutMs: opts['eds-timeout'] ? Number(opts['eds-timeout']) : 20000 });
      if (stalled.length) throw new Halt(`stalled decoration: ${stalled.join(', ')}`, 2);
    }
    await page.waitForTimeout(1000);
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += 700) { window.scrollTo(0, y); await new Promise((r) => setTimeout(r, 120)); }
      window.scrollTo(0, 0);
    });
    await page.waitForFunction(() => [...document.images].every((i) => i.complete), null, { timeout: 8000 }).catch(() => {});
    await page.waitForTimeout(500);
    if (normalize) { await page.evaluate(normalize); await page.waitForTimeout(300); }
    const snap = await page.evaluate(extractSnapshot, { scope, source: !rendered, ...args });
    if (snap.error) throw new Halt(`${snap.error} (page: ${url})`, 2);
    if (tabs) {
      try {
        snap.tabs = tabs === 'source' ? await page.evaluate(sourceTabs, { scope }) : await page.evaluate(probeTabs, { scope, tabs });
      } catch (e) { throw new Halt(`tabs: clicking the tabs failed: ${String(e.message).split('\n')[0]} (page: ${url})`, 2); }
    }
    return { ...snap, width };
  } finally {
    await ctx.close().catch(() => {});
  }
}

export async function main(argv, { log = console.log, err = (m) => console.error(`[page-sanity] ${m}`) } = {}) {
  if (argv.includes('--help') || argv.includes('-h')) { log(HELP); return 0; }
  let opts; let redirects;
  try { opts = parseArgs(argv); redirects = loadRedirects(opts.redirects); } catch (e) { if (!(e instanceof Halt)) throw e; err(e.message); return e.code; }

  // Siblings are imported here, after the --help guard: --help answers from a directory holding only this script.
  // browser.mjs lives in the master skill's scripts dir (two layouts, resolved by eds.mjs: the plugin tree and the
  // project copy stardust/scripts/reskin ↔ stardust/scripts/stardust).
  let eds; let live; let normalizeLib;
  try {
    eds = await import('./deployed/eds.mjs');
    live = await eds.loadLiveSession();
    normalizeLib = await import('./source-normalize.mjs');
  } catch (e) {
    if (e.name !== 'UsageError' && e.code !== 'ERR_MODULE_NOT_FOUND') throw e;
    err(e.message.split('\n')[0]);
    err('Copy skills/reskin/scripts/* (deployed/ and figma/ included) and the master skill\'s scripts into the project (SKILL.md § Setup).');
    return 2;
  }
  try { await live.loadPlaywright(); } catch (e) { err(e.message); return 2; }
  let ledger;
  try { ledger = await normalizeLib.loadNormalize(opts.normalize); } catch (e) { err(e.message); return 2; }

  const args = { imgVisibleSrc: normalizeLib.IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source };
  const browser = await live.openBrowser({ mode: opts.headed ? 'headed' : 'plain' });
  let src; const rnds = [];
  const wantTabs = opts.checkList.includes('tabs');
  try {
    err(`source ${opts.source} scope=${opts['source-scope']} normalize=${ledger.source}`);
    src = await capture({ browser, live, eds, url: toUrl(opts.source), width: 1440, scope: opts['source-scope'], normalize: ledger.script, rendered: false, opts, args, tabs: wantTabs ? 'source' : null });
    for (const width of opts.widthList) {
      err(`rendered ${opts.rendered} scope=${opts['rendered-scope']} @${width}`);
      // the tabs are clicked at the first (widest) width only, where the check reads them
      const tabs = wantTabs && !rnds.length && (src.tabs?.length ?? 0) >= 2 ? src.tabs : null;
      rnds.push(await capture({ browser, live, eds, url: toUrl(opts.rendered), width, scope: opts['rendered-scope'], normalize: null, rendered: true, opts, args, tabs }));
    }
  } catch (e) {
    if (!(e instanceof Halt)) throw e;
    err(e.message); return e.code;
  } finally {
    await browser.close().catch(() => {});
  }

  const result = runChecks(src, rnds, { only: opts.checkList, redirects });
  if (opts.report) {
    mkdirSync(dirname(resolve(opts.report)), { recursive: true });
    writeFileSync(opts.report, reportMd(result, {
      source: opts.source, sourceScope: opts['source-scope'], normalize: ledger.source, rendered: opts.rendered,
      renderedScope: opts['rendered-scope'], widths: opts.widthList.join(','), generated: new Date().toISOString(),
    }));
  }
  if (opts.json) {
    mkdirSync(dirname(resolve(opts.json)), { recursive: true });
    writeFileSync(opts.json, `${JSON.stringify({ pass: result.pass, checks: result.checks, advisories: result.advisories }, null, 2)}\n`);
  }
  for (const line of verdictLines(result)) log(line);
  return result.pass ? 0 : 1;
}

function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && SELF === safeRealpath(process.argv[1])) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    console.error(`[page-sanity] ${String(e?.stack ?? e)}`);
    process.exitCode = 2;
  });
}
