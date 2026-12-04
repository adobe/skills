#!/usr/bin/env node
/**
 * rollout/delivery-lint.mjs — PRE-deploy static linter for the EDS/DA delivery
 * contract. Encodes the deterministic rendering rules the pipeline otherwise
 * re-learns by failing (one-CTA-per-<p>, wrapper, trailing-slash, path-safety,
 * cross-origin image optimization, metadata, widget links). Run BEFORE PUT; a P0 blocks deploy.
 *
 * This is the static half of the delivery gates (the dynamic half — does it
 * actually render — is verify.mjs § renderer-truth). Reference:
 * reference/delivery-lint.md and reference/delivery-gates.md.
 *
 * Usage:
 *   node skills/rollout/scripts/delivery-lint.mjs --file <html> [--path </da/path>]
 *        [--type page|fragment|index] [--content content] [--json] [--optimizing-blocks a,b,c] [--h1 <n>]
 * --h1: the <h1> count a page must have (default 1). A reskin passes the source page's count (its content
 * model's h1 headings), so a source with no h1, or two, is not forced to one.
 * --content: the content tree (default ./content when present) — tells a folder index, served at /x/,
 * from a leaf served at /x, so a trailing slash is judged by its target. Its parent is the code tree:
 * when it holds widgets/, every /widgets/<path>/<name>.html link must resolve to a file there.
 * Exit: 0 = clean (no P0/P1), 1 = P0/P1 findings, 2 = bad invocation.
 * Writes: nothing — findings (text or --json) go to stdout.
 *
 * Blocks known to run createOptimizedPicture over their images (cross-origin
 * breakage risk) — extend per project via --optimizing-blocks a,b,c
 * (default cards,columns,hero).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { reservedStem, pathKey, safePath, documentKind, widgetStem, widgetCodePath } from './lib.mjs'; // the shared rules (lib/paths, kinds, names)


// --help prints this file's usage header, so an agent never reads the source to learn the flags.
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
  process.exit(0);
}

function arg(name, fb) { const i = process.argv.indexOf(`--${name}`); return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fb; }
const FILE = arg('file', null);
const DAPATH = arg('path', null);
const TYPE = arg('type', null); // page | fragment | index — inferred if absent
const JSON_OUT = process.argv.includes('--json');
const OPTIMIZING = (arg('optimizing-blocks', 'cards,columns,hero')).split(',').map((s) => s.trim()).filter(Boolean);
const H1_WANT = Number(arg('h1', '1'));
if (!Number.isInteger(H1_WANT) || H1_WANT < 0) { console.error(`delivery-lint: --h1 needs a whole number ≥ 0, got ${arg('h1', '')}`); process.exit(2); }
if (!FILE) { console.error('delivery-lint: need --file <html>'); process.exit(2); }
// the content tree tells a folder index (x/index.html, served at /x/) from a leaf (x.html, served at /x)
const CONTENT = arg('content', existsSync('content') ? 'content' : null);
const targetKind = (key) => {
  if (!CONTENT) return null;
  if (existsSync(join(CONTENT, key === '/' ? 'index.html' : `${key.slice(1)}/index.html`))) return 'folder';
  return existsSync(join(CONTENT, `${key.slice(1)}.html`)) ? 'leaf' : null;
};
// the code tree (blocks/, widgets/) is the content tree's parent; widget links are checked only when widgets/ exists
const WIDGETS_DIR = CONTENT ? resolve(CONTENT, '..', 'widgets') : (existsSync('widgets') ? resolve('widgets') : null);
const html = readFileSync(FILE, 'utf8');

// page | fragment | index from the path (lib/kinds.mjs documentKind: only top-level /nav, /footer or a /fragments/ path is
// a fragment — a content page like /about/nav must NOT be downgraded out of the P0 gates)
const type = TYPE || documentKind(DAPATH);
const findings = [];
const add = (sev, rule, msg) => findings.push({ sev, rule, msg });

/* ---- structural wrapper (DA silently discards content without it) ---- */
if (type !== 'index') {
  const hasBody = /<body[\s>]/i.test(html);
  const hasMain = /<main[\s>]/i.test(html);
  if (!hasBody || !hasMain) add('P0', 'wrapper', 'missing <body>…<main>…</main>…</body> wrapper — DA discards content without it');
  if (!/<header>\s*<\/header>|<header[\s>]/i.test(html)) add('P1', 'wrapper', 'missing <header> tag (DA expects <header></header>)');
  if (!/<footer>\s*<\/footer>|<footer[\s>]/i.test(html)) add('P1', 'wrapper', 'missing <footer> tag (DA expects <footer></footer>)');
}

/* ---- h1 cardinality (typed) ---- */
const h1Count = (html.match(/<h1[\s>]/gi) || []).length;
if (type === 'page' && h1Count !== H1_WANT) add(h1Count === 0 ? 'P0' : 'P1', 'h1', `expected ${H1_WANT === 1 ? 'exactly one' : H1_WANT} <h1>, found ${h1Count}`);
if (type === 'fragment' && h1Count > 0) add('P1', 'h1', `fragment should not contain an <h1> (found ${h1Count})`);

/* ---- one CTA per <p> (decorateButtons only buttonizes a link that is the
   sole content of its <p>; two links in one <p> ship as unstyled text) ---- */
for (const m of html.matchAll(/<p\b[^>]*>([\s\S]*?)<\/p>/gi)) {
  const inner = m[1];
  const links = (inner.match(/<a\b[^>]*>/gi) || []).length;
  const emphasized = /<(strong|em)\b/i.test(inner);
  // a buttonizable paragraph wraps its link(s) in strong/em; >1 link there breaks buttonization
  if (links > 1 && emphasized) {
    add('P1', 'one-cta-per-p', 'paragraph contains >1 emphasized link — split each CTA into its own <p> or they ship unstyled');
  }
}

/* ---- image hygiene ---- */
const imgs = [...html.matchAll(/<img\b[^>]*\ssrc="([^"]+)"[^>]*>/gi)].map((m) => m[1]);
if (/about:error/i.test(html)) add('P0', 'about-error', 'about:error present — a broken image rendition shipped');
for (const src of imgs) {
  if (/^\/img\//i.test(src)) add('P0', 'img-path', `/img/ src will 404 at delivery: ${src.slice(0, 60)}`);
}
/* cross-origin <img> inside an optimizing block → createOptimizedPicture breaks it */
for (const blk of OPTIMIZING) {
  const re = new RegExp(`class="${blk}(\\s[^"]*)?"([\\s\\S]*?)(?=<div class="(?!${blk})|</main>)`, 'i');
  const seg = html.match(re);
  if (!seg) continue;
  for (const m of seg[2].matchAll(/<img\b[^>]*\ssrc="(https?:\/\/[^"]+)"/gi)) {
    add('P2', 'cross-origin-optimize', `external <img> inside .${blk} (optimizing block) — run media-reconcile (skip-optimize or rehost) to confirm it renders: ${m[1].slice(0, 50)}…`);
  }
}

/* ---- internal link hygiene: no .html — except the one widget mount, /widgets/<path>/<name>.html?<params>, which
   must name existing widget code with a block-safe stem; a trailing slash exactly on a folder index (eds-path.mjs) ---- */
for (const m of html.matchAll(/href="(\/[^"]*)"/gi)) {
  const href = m[1]; const bare = href.replace(/[?#].*/, '');
  if (bare === '/') continue;
  const stem = widgetStem(bare); // lib/names.mjs: non-null for /widgets/<path>/<name> with any extension or none
  if (stem !== null) {
    const code = widgetCodePath(bare); // widgets/<path>/<name>.html
    if (reservedStem(stem)) add('P1', 'widget-name', `widget name "${stem}" collides with a reserved block class or a derived -wrapper/-container class: ${href}`);
    else if (WIDGETS_DIR && existsSync(WIDGETS_DIR) && !existsSync(join(WIDGETS_DIR, code.slice('widgets/'.length)))) add('P1', 'unknown-widget', `widget link names no file under widgets/ (${code} missing): ${href}`);
    continue;
  }
  const kind = targetKind(pathKey(bare));
  if (bare.endsWith('/')) {
    if (kind === 'leaf') add('P1', 'trailing-slash', `internal link to a page has a trailing slash (404s on EDS): ${href}`);
    else if (!kind) add('P2', 'trailing-slash', `internal link has a trailing slash; right only for a folder index, and its target is not in ${CONTENT || 'the content tree (pass --content)'}: ${href}`);
  } else if (kind === 'folder' && !/\.html$/i.test(bare)) {
    add('P1', 'folder-index-slash', `internal link to a folder index without its trailing slash (404s on a plain EDS site): ${href} → ${bare}/`);
  }
  if (/\.html(\?|#|$)/i.test(href)) add('P1', 'html-extension', `internal link ends in .html (EDS serves extensionless): ${href}`);
}

/* ---- blocks: a data table is a table block, and every authored block has code. The pipeline names a <table>
   block by its first row's first cell ("Cards (horizontal)" → cards) and a <div class> block by its first class ---- */
const mainHtml = (html.match(/<main[\s>][\s\S]*<\/main>/i) || [html])[0];
const cellText = (s) => s.replace(/<[^>]+>/g, ' ').replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/\s+/g, ' ').trim();
const className = (s) => s.toLowerCase().replace(/[^0-9a-z]/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
const authored = new Set();
for (const m of mainHtml.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/gi)) {
  const row = (m[1].match(/<tr\b[^>]*>([\s\S]*?)<\/tr>/i) || [])[1];
  const cells = row ? [...row.matchAll(/<t[hd]\b[^>]*>([\s\S]*?)<\/t[hd]>/gi)].map((c) => cellText(c[1])) : [];
  const name = className((cells[0] || '').replace(/\(.*$/, ''));
  if (!name) continue;
  if (cells.length > 1) add('P0', 'raw-table', `a <table> whose first row has ${cells.length} cells: DA reads its first cell "${cells[0]}" as the block name ${name} — author a data table as a table block, one row per source row (deploy encode contract D3)`);
  authored.add(name);
}
// A block is a div directly in a section (main > div > div.name); a class deeper down is the block's own markup.
let depth = 0;
for (const m of mainHtml.matchAll(/<(\/?)div\b([^>]*)>/gi)) {
  if (m[1]) { depth = Math.max(0, depth - 1); continue; }
  depth += 1;
  const cls = depth !== 2 ? '' : (m[2].match(/\bclass="([^"]+)"/i) || [])[1] || '';
  if (cls && cls.trim()) authored.add(cls.trim().split(/\s+/)[0]);
}
// the code tree is the content tree's parent, as for widgets/; checked only when it has blocks/
const BLOCKS_DIR = CONTENT ? resolve(CONTENT, '..', 'blocks') : (existsSync('blocks') ? resolve('blocks') : null);
const NO_CODE = new Set(['metadata', 'section-metadata']);
if (BLOCKS_DIR && existsSync(BLOCKS_DIR)) {
  for (const name of authored) {
    // EDS loads a block's CSS and JS each on its own: a CSS-only block is styled, not undecorated
    const has = (ext) => existsSync(join(BLOCKS_DIR, name, `${name}.${ext}`));
    if (!NO_CODE.has(name) && !has('js') && !has('css')) add('P0', 'block-code', `block "${name}" has no code (blocks/${name}/${name}.js and .css missing): it ships undecorated and its JS and CSS 404`);
  }
}

/* ---- path-safety of the target DA path ---- */
if (DAPATH) {
  const norm = safePath(DAPATH); // lib/paths.mjs
  if (norm !== DAPATH) add('P0', 'path-safety', `path is not delivery-safe; normalize ${DAPATH} → ${norm} (record in redirects.tsv)`);
  if (/\/\//.test(DAPATH)) add('P0', 'path-safety', 'double slash in path makes the DA PUT 400 while preview/live still 200');
}

/* ---- metadata block present (rich indexes at import time) ---- */
if (type === 'page' && !/class="metadata"/i.test(html)) {
  add('P2', 'metadata', 'no metadata block — query-index rows will be thin (title/description/og:image)');
}

const p0 = findings.filter((f) => f.sev === 'P0');
const p1 = findings.filter((f) => f.sev === 'P1');
if (JSON_OUT) {
  console.log(JSON.stringify({ file: FILE, type, findings, gate: p0.length || p1.length ? 'FAIL' : 'PASS' }, null, 2));
} else {
  console.log(`delivery-lint ${FILE} (type:${type})`);
  console.log('='.repeat(60));
  if (!findings.length) console.log('  clean — no contract violations');
  for (const f of findings) console.log(`  ${f.sev} ${f.rule.padEnd(22)} ${f.msg}`);
  console.log(`\n${p0.length} P0 · ${p1.length} P1 · ${findings.filter((f) => f.sev === 'P2').length} P2`);
}
process.exit(p0.length || p1.length ? 1 : 0);
