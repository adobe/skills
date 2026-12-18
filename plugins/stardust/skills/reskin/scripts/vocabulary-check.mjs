#!/usr/bin/env node
// skills/reskin/scripts/vocabulary-check.mjs — the full donor vocabulary is built (reference/vocabulary.md).
// Reads reskin/donor-modules.md (every included module, used by a page or not) and the EDS project, and
// checks each module's disposition: a block or variant exists in blocks/, a variant is handled by its block
// code and listed in metadata.json `variants`, a section-style is styled, and each module's library sample
// exists when --library is given. Every blockless kind (section-style, style, convention, feature,
// default-content) needs a why; an invented block another project block can host (chips → links) is a variant
// of it unless a why says otherwise (variant-first). A feature or style is built only when code carries its
// marker — `stardust-module: <id>[ <selector>]` in a comment of a scripts/ or blocks/ .js (feature) or a
// styles/ .css (style), with code (a rule) after it: a why alone is not a build. A donor-modules.md without a
// Disposition column (hand-authored, pre-0.34) is read from its EDS block column. No network unless --render:
// then each built feature's marker selector must match on at least one of the deployed pages given.
// Exit codes: 0 every module built · 1 a module is not built or not explained · 2 usage (missing file, no browser).
import { existsSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { NEEDS_WHY, parseDisposition, variantHost } from './figma/eds-map.mjs';

export const HELP = `Usage:
  node vocabulary-check.mjs [--modules stardust/reskin/donor-modules.md] [--project .]
                            [--library content/library/blocks] [--render <url>]... [--json <out.json>]
  --modules  the module vocabulary (default stardust/reskin/donor-modules.md)
  --project  the EDS project root holding blocks/ and styles/ (default .)
  --library  the block library sample folder (<block>.plain.html or <block>.html); checks every block and
             variant has a sample section there
  --render   a deployed page (repeatable): each built feature's marker selector must match on one of them
  --json     also write the per-module verdicts
Exit codes: 0 every module built · 1 a module not built or not explained · 2 usage`;

const BOILERPLATE_OR_COLLECTION = ['cards', 'columns', 'footer', 'fragment', 'header', 'hero', 'accordion', 'breadcrumbs',
  'carousel', 'embed', 'form', 'modal', 'quote', 'search', 'table', 'tabs', 'video'];

const splitRow = (line) => line.trim().replace(/^\||\|$/g, '').split(/(?<!\\)\|/).map((c) => c.trim().replace(/\\\|/g, '|'));

/** parseModulesMd(md) → [{ id, name, eds: { block, variant }, disposition: { kind, name, why } }] (excluded rows skipped). */
export function parseModulesMd(md) {
  const lines = md.split('\n');
  const h = lines.findIndex((l) => /^\|\s*#\s*\|/.test(l));
  if (h < 0) return [];
  const head = splitRow(lines[h]).map((c) => c.toLowerCase());
  const col = (n) => head.indexOf(n);
  const out = [];
  for (const line of lines.slice(h + 2)) {
    if (!line.trim().startsWith('|')) break;
    const c = splitRow(line);
    const id = c[col('#')];
    if (!id || id === '—') continue;
    const label = c[col('eds block')] ?? '';
    const m = label.match(/^([a-z0-9-]+)(?: \(([^)]+)\))?$/);
    const eds = label === 'default content' || !m ? { block: null, variant: null } : { block: m[1], variant: m[2] ?? null };
    let d = col('disposition') >= 0 ? parseDisposition(c[col('disposition')]) : null;
    if (!d) d = { kind: !eds.block ? 'default-content' : ['header', 'footer'].includes(eds.block) ? 'chrome' : eds.variant ? 'variant' : 'block', name: null, why: '', derived: true };
    out.push({ id, name: c[col('module')] ?? '', eds, disposition: d, malformed: col('disposition') >= 0 && !parseDisposition(c[col('disposition')]) });
  }
  return out;
}

const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// `stardust-module: <id>[ <selector>]` — the code after it, up to the next marker, is the module's build.
const MARKER = /stardust-module:[ \t]*([A-Za-z0-9]+)(?![\w-])([^\n]*)/g;
const hasCode = {
  js: (s) => s.replace(/^\s*\*\//, '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1').trim().length > 0,
  css: (s) => /[^{}\s][^{}]*\{[^{}]*[\w-]+\s*:[^{}]*\}/.test(s.replace(/\/\*[\s\S]*?\*\//g, '')),
};

/** moduleMarkers(files, read) → Map id → [{ path, lang: js|css, selector, code }] over scripts/ blocks/ .js and styles/ .css. */
export function moduleMarkers(files, read) {
  const out = new Map();
  for (const path of files) {
    const lang = /^(scripts|blocks)\/.+\.m?js$/.test(path) ? 'js' : /^styles\/.+\.css$/.test(path) ? 'css' : null;
    const text = lang && read(path);
    if (!text) continue;
    const hits = [...text.matchAll(MARKER)];
    hits.forEach((h, i) => {
      const [rest, tail = ''] = h[2].split('*/');
      const after = tail + text.slice(h.index + h[0].length, hits[i + 1]?.index ?? text.length);
      if (!out.has(h[1])) out.set(h[1], []);
      out.get(h[1]).push({ path, lang, selector: rest.trim() || null, code: hasCode[lang](after) });
    });
  }
  return out;
}

/**
 * checkVocabulary(modules, read, { library, blocks }) → [{ id, name, kind, verdict: PASS|FAIL|NOTE, why }]
 * read(relPath) → file text or null (the project); library: a folder relative to the project, or null;
 * blocks: the project's block names (for variant-first); files: the project's paths under scripts/ blocks/ styles/.
 */
export function checkVocabulary(modules, read, { library = null, blocks = [], files = [] } = {}) {
  const markers = moduleMarkers(files, read);
  const styles = ['styles/styles.css', 'styles/lazy-styles.css'].map(read).filter(Boolean).join('\n');
  const sample = (b) => (library ? read(join(library, `${b}.plain.html`)) ?? read(join(library, `${b}.html`)) : null);
  return modules.map((m) => {
    const { kind, name, why } = m.disposition;
    const r = (verdict, text) => ({ id: m.id, name: m.name, kind, block: m.eds.block, variant: m.eds.variant, verdict, why: text });
    if (m.malformed) return r('FAIL', 'Disposition cell is not "<kind>[ (<name>)][: <why>]"');
    const { block, variant } = m.eds;
    if (['block', 'variant', 'chrome'].includes(kind)) {
      if (!block) return r('FAIL', `${kind} with no EDS block`);
      const js = read(`blocks/${block}/${block}.js`);
      if (js === null) return r('FAIL', `blocks/${block}/${block}.js does not exist: build it (used by a page or not)`);
      if (kind === 'chrome') return r('PASS', `blocks/${block}`);
      const css = read(`blocks/${block}/${block}.css`) ?? '';
      if (variant) {
        const inCode = new RegExp(`\\.${esc(block)}\\.${esc(variant)}(?![\\w-])`).test(css) || new RegExp(`['"\`]${esc(variant)}['"\`]`).test(js);
        if (!inCode) return r('FAIL', `blocks/${block} has no rule or code for the variant "${variant}" (.${block}.${variant})`);
        const meta = read(`blocks/${block}/metadata.json`);
        if (meta !== null) {
          let v = null; try { v = JSON.parse(meta).variants; } catch { /* malformed below */ }
          if (!Array.isArray(v) || !v.includes(variant)) return r('FAIL', `blocks/${block}/metadata.json "variants" does not list "${variant}"`);
        }
      }
      if (library) {
        const s = sample(block);
        if (s === null) return r('FAIL', `no library sample ${library}/${block}.plain.html`);
        if (variant && !new RegExp(`class="${esc(block)}(?: [^"]*)? ${esc(variant)}(?: [^"]*)?"`).test(s)) return r('FAIL', `library sample ${block} has no "${block} (${variant})" section`);
      }
      const host = variantHost(block, blocks.filter((b) => b !== block));
      if (kind === 'block' && host && !why) return r('FAIL', `variant-first: blocks/${host} hosts it — build it as ${host} (${block}), or say why it is not a ${host} variant`);
      if (kind === 'block' && !BOILERPLATE_OR_COLLECTION.includes(block) && !why) return r('NOTE', `a new block (no boilerplate or Block Collection match): record why no existing block's variant fits`);
      return r('PASS', `blocks/${block}${variant ? ` (${variant})` : ''}`);
    }
    if (NEEDS_WHY.includes(kind) && !why) return r('FAIL', `${kind} needs a why: what it styles or does and where it lives`);
    if (kind === 'feature' || kind === 'style') {
      const lang = kind === 'feature' ? 'js' : 'css';
      const where = kind === 'feature' ? 'scripts/ or blocks/ .js' : 'styles/ .css';
      const mine = (markers.get(m.id) || []).filter((x) => x.lang === lang);
      const built = mine.find((x) => x.code);
      if (!built) return r('FAIL', mine.length ? `the "stardust-module: ${m.id}" marker in ${mine[0].path} has no ${kind === 'style' ? 'rule' : 'code'} after it` : `no code carries "stardust-module: ${m.id}" — build the ${kind} in ${where} and tag it (a why alone is not a build)`);
      return { ...r('PASS', `${built.path}${built.selector ? ` (${built.selector})` : ''}`), selector: built.selector };
    }
    if (kind === 'section-style') {
      if (!name) return r('FAIL', 'section-style needs its Style value: "section-style (<name>)"');
      if (!new RegExp(`\\.section\\.${esc(name)}(?![\\w-])`).test(styles)) return r('FAIL', `styles/ has no .section.${name} rule`);
      return r('PASS', `.section.${name}`);
    }
    return r('PASS', why || kind);
  });
}

/**
 * renderFeatures(rows, urls, probe) → rows with each built feature checked on deployed pages.
 * probe(url, selectors) → { selector: count } (-1 for an invalid selector); a feature passes when its marker
 * selector matches on at least one page.
 */
export async function renderFeatures(rows, urls, probe) {
  const feats = rows.filter((x) => x.kind === 'feature' && x.verdict === 'PASS');
  const sels = [...new Set(feats.map((x) => x.selector).filter(Boolean))];
  const counts = [];
  for (const u of urls) counts.push(sels.length ? await probe(u, sels) : {});
  return rows.map((x) => {
    if (!feats.includes(x)) return x;
    const fail = (why) => ({ ...x, verdict: 'FAIL', why });
    if (!x.selector) return fail(`--render needs a selector after the id in its marker: "stardust-module: ${x.id} <selector>"`);
    const n = counts.map((c) => c[x.selector] ?? 0);
    if (n.some((v) => v < 0)) return fail(`${x.selector} is not a valid selector (its marker in ${x.why})`);
    if (!n.some((v) => v > 0)) return fail(`${x.selector} renders on none of ${urls.length} page(s): ${urls.join(', ')}`);
    return { ...x, why: `${x.why} renders` };
  });
}

/** projectFiles(root) → project-relative paths under scripts/ blocks/ styles/ (posix separators). */
export function projectFiles(root) {
  const out = [];
  const walk = (d) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const f = join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(f); } else out.push(relative(root, f).split(sep).join('/'));
    }
  };
  for (const d of ['scripts', 'blocks', 'styles']) if (existsSync(join(root, d))) walk(join(root, d));
  return out;
}

/** projectBlocks(root) → the block folder names under blocks/. */
export const projectBlocks = (root) => (existsSync(join(root, 'blocks')) ? readdirSync(join(root, 'blocks'), { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name) : []);

// The browser comes from the master skill's front door: the plugin tree or the project copy.
async function browserProbe() {
  const front = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
  if (!front) throw new Error('browser.mjs not found (looked in ../../stardust/scripts/ and ../stardust/): copy the master skill\'s scripts dir to stardust/scripts/stardust/');
  const { openBrowser, newPage, goto } = await import(front.href);
  const browser = await openBrowser({ mode: 'plain' });
  const probe = async (url, sels) => {
    const page = await newPage(browser);
    try {
      const res = await goto(page, url, { waitUntil: 'load', timeout: 60000 });
      if (res && !res.ok()) console.error(`vocabulary-check: ${url} answered HTTP ${res.status()}`);
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(3000);
      return await page.evaluate((s) => Object.fromEntries(s.map((x) => { try { return [x, document.querySelectorAll(x).length]; } catch { return [x, -1]; } })), sels);
    } finally { await page.close(); }
  };
  return { probe, close: () => browser.close() };
}

export async function main(argv) {
  if (argv.includes('--help') || argv.includes('-h')) { console.log(HELP); return 0; }
  const opt = (k, d) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : d);
  const modulesPath = opt('--modules', 'stardust/reskin/donor-modules.md');
  const project = opt('--project', '.');
  const library = opt('--library', null);
  const jsonOut = opt('--json', null);
  const render = argv.flatMap((a, i) => (a === '--render' && argv[i + 1] ? [argv[i + 1]] : []));
  if (!existsSync(modulesPath)) { console.error(`vocabulary-check: no ${modulesPath} (reskin Phase 1 writes it; --modules <path>)`); return 2; }
  if (!existsSync(join(project, 'blocks'))) { console.error(`vocabulary-check: no blocks/ under ${project} (--project <EDS root>)`); return 2; }
  if (library && !existsSync(join(project, library))) { console.error(`vocabulary-check: no library folder ${join(project, library)}`); return 2; }
  const modules = parseModulesMd(readFileSync(modulesPath, 'utf8'));
  if (!modules.length) { console.error(`vocabulary-check: ${modulesPath} has no module table`); return 2; }
  const read = (p) => { const f = join(project, p); return existsSync(f) ? readFileSync(f, 'utf8') : null; };
  let rows = checkVocabulary(modules, read, { library, blocks: projectBlocks(project), files: projectFiles(project) });
  if (render.length) {
    let b;
    try { b = await browserProbe(); } catch (e) { console.error(`vocabulary-check: --render needs a browser: ${e.message}`); return 2; }
    try { rows = await renderFeatures(rows, render, b.probe); } finally { await b.close(); }
  }
  for (const x of rows) console.log(`${x.verdict.padEnd(4)} ${x.id} ${x.name} → ${x.kind}${x.block ? ` ${x.block}${x.variant ? ` (${x.variant})` : ''}` : ''}: ${x.why}`);
  const count = (v) => rows.filter((x) => x.verdict === v).length;
  const kinds = [...new Set(rows.map((x) => x.kind))].map((k) => `${rows.filter((x) => x.kind === k).length} ${k}`).join(', ');
  console.log(`vocabulary: ${rows.length} modules (${kinds}) · ${count('PASS')} PASS · ${count('NOTE')} NOTE · ${count('FAIL')} FAIL${library ? '' : ' · library not checked (--library)'}${render.length ? ` · features rendered on ${render.length} page(s)` : ''}`);
  if (jsonOut) writeFileSync(jsonOut, `${JSON.stringify({ modules: modulesPath, library, rows }, null, 2)}\n`);
  return count('FAIL') ? 1 : 0;
}

if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) main(process.argv.slice(2)).then((c) => process.exit(c));
