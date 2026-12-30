#!/usr/bin/env node
/* eslint-disable no-console, no-restricted-syntax, max-len, object-curly-newline */
/**
 * rollout/content-tree.mjs — the delivered documents as a migrated tree, for a flow that builds blocks directly and
 * renders no static pages. Rollout's inventory, block list, sitemap and dashboard read stardust/migrated/ and its
 * _meta.json sidecars; this writes both from content/ and state.json, so those steps run unchanged.
 *
 * Usage: node stardust/scripts/rollout/content-tree.mjs [--content content] [--state stardust/state.json]
 *          [--migrated stardust/migrated] [--archetypes <slug,…>]
 *   --archetypes  the page each type was built on (default: the first page of each type that has a document)
 * A page belongs to a document when its URL path is the document's path (/a/b/ or /a/b.html = content/a/b.html, / = index).
 * A document with no state row (nav, footer, fragments) is listed, not copied; a page with no document is listed.
 * Block names come from the document. Run it again whenever documents are added or changed; then inventory.mjs.
 * Writes: <migrated>/<path>.html, <migrated>/<path>._meta.json. Exit 0 every page has a document, 2 some do not, 1 error.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { coveragePath, deliveredUrl, sidecarName as sidecarFor } from './lib.mjs';

/** /a/b/ · /a/b.html · /a/b/index.html → /a/b ; / and /index.html → / */
export const docPath = (p) => {
  const s = decodeURIComponent(p).replace(/\.html?$/, '').replace(/\/index$/, '/').replace(/\/+$/, '');
  return s || '/';
};
/** The block names of a document: the first class of every div directly inside a section, metadata blocks left out. */
export function blocksOf(html) {
  const main = (/<main[^>]*>([\s\S]*)<\/main>/i.exec(html) || [null, html])[1];
  const names = []; let depth = 0;
  for (const m of main.matchAll(/<(\/?)div\b([^>]*)>/gi)) {
    if (m[1]) depth -= 1;
    else { depth += 1; const c = /class\s*=\s*["']\s*([\w-]+)/i.exec(m[2]); if (depth === 2 && c) names.push(c[1]); }
  }
  return [...new Set(names)].filter((n) => !['metadata', 'section-metadata'].includes(n));
}
export const titleOf = (html) => {
  const row = /<div>\s*(?:<p>)?\s*title\s*(?:<\/p>)?\s*<\/div>\s*<div>([\s\S]*?)<\/div>/i.exec(html);
  const t = row ? row[1] : (/<h1[^>]*>([\s\S]*?)<\/h1>/i.exec(html) || [])[1];
  return t ? t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim() || null : null;
};
/** documents [{ file, path }] + state pages → { pages: [{ page, doc, archetype }], noPage: [path], noDocument: [slug] } */
export function pair(docs, statePages, archetypes = []) {
  const byPath = new Map(docs.map((d) => [coveragePath(d.path), d])); const used = new Set(); const pages = []; const noDocument = [];
  for (const page of statePages) {
    if (!page || !page.slug || !page.url || page.duplicateOf) continue;
    const { pathname } = new URL(page.url); // its own spelling, or the one the platform gives it
    const doc = byPath.get(coveragePath(docPath(pathname))) || byPath.get(docPath(deliveredUrl(pathname.toLowerCase())));
    if (doc) { used.add(doc); pages.push({ page, doc }); } else noDocument.push(page.slug);
  }
  const lead = new Map();
  for (const { page } of pages) { const t = page.type || page.slug; if (archetypes.includes(page.slug) || !lead.has(t)) { if (!lead.has(t) || !archetypes.includes(lead.get(t))) lead.set(t, page.slug); } }
  return { pages: pages.map((x) => ({ ...x, archetype: lead.get(x.page.type || x.page.slug) })), noPage: docs.filter((d) => !used.has(d)).map((d) => d.path), noDocument };
}
export function sidecar({ page, doc, archetype }, html) {
  const isLead = page.slug === archetype;
  return { slug: page.slug, type: page.type || null, template: isLead ? null : archetype, fidelityTier: isLead ? 'archetype' : 'sibling', ...(isLead ? {} : { archetypeSource: archetype }),
    modules: blocksOf(html), widgets: [], metadata: { title: titleOf(html) || page.title || page.slug }, source: { url: page.url }, document: doc.file, _provenance: { writtenBy: 'stardust:rollout/content-tree' } };
}
function walk(dir, root = dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    if (e.name.startsWith('.')) return [];
    const f = join(dir, e.name);
    if (e.isDirectory()) return e.name === 'media' ? [] : walk(f, root);
    return e.name.endsWith('.html') ? [{ file: f, rel: relative(root, f), path: docPath(`/${relative(root, f)}`) }] : [];
  });
}
function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) { console.log(readFileSync(fileURLToPath(import.meta.url), 'utf8').match(/\/\*\*[\s\S]*?\*\//)[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim()); return 0; }
  const arg = (n, d) => { const i = argv.indexOf(`--${n}`); return i >= 0 && argv[i + 1] ? argv[i + 1] : d; };
  const content = arg('content', 'content'); const migrated = arg('migrated', 'stardust/migrated'); const stateFile = arg('state', 'stardust/state.json');
  for (const f of [content, stateFile]) if (!existsSync(f)) { console.error(`content-tree: ${f} not found — run from the project root`); return 1; }
  const got = pair(walk(content), JSON.parse(readFileSync(stateFile, 'utf8')).pages || [], arg('archetypes', '').split(',').filter(Boolean));
  for (const x of got.pages) {
    const html = readFileSync(x.doc.file, 'utf8'); const out = join(migrated, x.doc.rel);
    mkdirSync(dirname(out), { recursive: true }); writeFileSync(out, html);
    writeFileSync(join(migrated, sidecarFor(x.doc.rel)), `${JSON.stringify(sidecar(x, html), null, 2)}\n`);
  }
  console.log(`content-tree: ${got.pages.length} page(s) in ${new Set(got.pages.map((x) => x.archetype)).size} type(s) → ${migrated}`);
  if (got.noPage.length) console.log(`no page record (chrome, fragments): ${got.noPage.slice(0, 20).join(', ')}${got.noPage.length > 20 ? ', …' : ''}`);
  if (got.noDocument.length) console.log(`no document yet: ${got.noDocument.slice(0, 20).join(', ')}${got.noDocument.length > 20 ? ', …' : ''}`);
  return got.noDocument.length ? 2 : 0;
}
const real = (p) => { try { return realpathSync(p); } catch { return p; } };
if (process.argv[1] && fileURLToPath(import.meta.url) === real(process.argv[1])) process.exitCode = main();
