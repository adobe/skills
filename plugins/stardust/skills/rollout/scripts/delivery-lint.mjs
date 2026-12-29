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
 *        [--type page|fragment|index] [--content content] [--json] [--optimizing-blocks a,b,c]
 *   node skills/rollout/scripts/delivery-lint.mjs content/ [<page>.html …] [--json] …   # all pages in one call
 * A folder or several files: each page's path is its place in the content tree, a fault with the same words is printed once with
 * its pages, clean pages are only counted. Files under drafts/ are not delivered: a folder leaves them out and says how many, one
 * named by itself is judged. --json: { pages: [{ file, path, type, findings, gate }], drafts, gate }.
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
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, resolve, sep } from 'node:path';
import { reservedStem, pathKey, safePath, documentKind, widgetStem, widgetCodePath } from './lib.mjs'; // the shared rules (lib/paths, kinds, names)
import { eachOnce, treePath } from './lib.mjs';
await import(new URL('../../stardust/scripts/printed.mjs', import.meta.url)).catch(() => import(new URL('../stardust/printed.mjs', import.meta.url))).then((m) => m.count(import.meta.url), () => {}); // how much this call prints


// --help prints this file's usage header, so an agent never reads the source to learn the flags.
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
  process.exit(0);
}

function arg(name, fb) { const i = process.argv.indexOf(`--${name}`); return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fb; }
const VALUED = ['--file', '--path', '--type', '--content', '--optimizing-blocks'];
const TARGETS = process.argv.slice(2).filter((a, i, l) => !a.startsWith('--') && !VALUED.includes(l[i - 1]));
const ONE = arg('file', null);
const TYPE = arg('type', null); // page | fragment | index — inferred if absent
const JSON_OUT = process.argv.includes('--json');
const OPTIMIZING = (arg('optimizing-blocks', 'cards,columns,hero')).split(',').map((s) => s.trim()).filter(Boolean);
const usage = (why) => { console.error(`delivery-lint: ${why}`); process.exit(2); };
if (!ONE && !TARGETS.length) usage('need --file <html>, or the content folder');
if (TARGETS.length && (ONE || arg('path', null) || TYPE)) usage('--file, --path and --type go with one page; a folder or several files are linted by their place in the content tree');
for (const t of TARGETS) if (!existsSync(t)) usage(`${t} is not there`);
// the content tree tells a folder index (x/index.html, served at /x/) from a leaf (x.html, served at /x)
const within = (dir, f) => !/^\.\.(\/|\\|$)/.test(relative(dir, f)); // a part of the tree is not its root
const CONTENT = arg('content', existsSync('content') && TARGETS.every((t) => within('content', t)) ? 'content' : TARGETS.find((t) => statSync(t).isDirectory()) || (existsSync('content') ? 'content' : null));
const targetKind = (key) => {
  if (!CONTENT) return null;
  if (existsSync(join(CONTENT, key === '/' ? 'index.html' : `${key.slice(1)}/index.html`))) return 'folder';
  return existsSync(join(CONTENT, `${key.slice(1)}.html`)) ? 'leaf' : null;
};
// the code tree (blocks/, widgets/) is the content tree's parent; widget links are checked only when widgets/ exists
const WIDGETS_DIR = CONTENT ? resolve(CONTENT, '..', 'widgets') : (existsSync('widgets') ? resolve('widgets') : null);

/** One page. → { type, findings } */
function lintPage(FILE, DAPATH) {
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
  if (type === 'page' && h1Count !== 1) add(h1Count === 0 ? 'P0' : 'P1', 'h1', `expected exactly one <h1>, found ${h1Count}`);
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

  return { type, findings };
}

const count = (l, sev) => l.filter((f) => f.sev === sev).length; const failing = (l) => count(l, 'P0') + count(l, 'P1') > 0;
const RULE = '='.repeat(60);
if (TARGETS.length) {
  const files = (t) => (statSync(t).isDirectory() ? readdirSync(t).filter((n) => !n.startsWith('.')).flatMap((n) => files(join(t, n))) : /\.html$/.test(t) ? [t] : []);
  const place = (file) => (CONTENT ? relative(CONTENT, file).split(sep).join('/') : '..'); const isDraft = (f) => /^drafts(\/|$)/.test(place(f)); const drafts = []; // work of the run, never delivered: judged only when named
  const list = [...new Set(TARGETS.flatMap((t) => files(t).filter((f) => isDraft(t) || !isDraft(f) || !drafts.push(f))))]; if (!list.length) usage(`no page in ${TARGETS.join(', ')}`);
  const pages = list.map((file) => {
    const at = place(file); if (at.startsWith('..')) usage(`${file} is not in the content tree${CONTENT ? ` ${CONTENT}` : ''}: give --content <dir>`);
    const path = treePath(at); const { type, findings } = lintPage(file, path); return { file, path, type, findings, gate: failing(findings) ? 'FAIL' : 'PASS' };
  });
  const all = ['P0', 'P1', 'P2'].flatMap((sev) => pages.flatMap((p) => p.findings.filter((f) => f.sev === sev).map((f) => ({ ...f, file: p.file })))); const gate = failing(all) ? 'FAIL' : 'PASS';
  if (JSON_OUT) console.log(JSON.stringify({ pages, drafts, gate }, null, 2));
  else {
    console.log(`delivery-lint ${TARGETS.join(' ')} (${pages.length} pages)\n${RULE}`);
    for (const l of eachOnce(all, (f, at) => `  ${f.sev} ${f.rule.padEnd(22)} ${at}: ${f.msg}`)) console.log(l);
    console.log(`\n${count(all, 'P0')} P0 · ${count(all, 'P1')} P1 · ${count(all, 'P2')} P2; ${pages.filter((p) => !p.findings.length).length} of ${pages.length} pages clean${drafts.length ? `; ${drafts.length} draft${drafts.length > 1 ? 's' : ''} not judged` : ''}`);
  }
  process.exit(gate === 'FAIL' ? 1 : 0);
}
const { type, findings } = lintPage(ONE, arg('path', null));
if (JSON_OUT) {
  console.log(JSON.stringify({ file: ONE, type, findings, gate: failing(findings) ? 'FAIL' : 'PASS' }, null, 2));
} else {
  console.log(`delivery-lint ${ONE} (type:${type})`);
  console.log(RULE);
  if (!findings.length) console.log('  clean — no contract violations');
  for (const f of findings) console.log(`  ${f.sev} ${f.rule.padEnd(22)} ${f.msg}`);
  console.log(`\n${count(findings, 'P0')} P0 · ${count(findings, 'P1')} P1 · ${count(findings, 'P2')} P2`);
}
process.exit(failing(findings) ? 1 : 0);
