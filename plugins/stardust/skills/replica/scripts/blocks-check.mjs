#!/usr/bin/env node
/**
 * skills/replica/scripts/blocks-check.mjs — do the blocks of a build follow the plan in stardust/blocks.md?
 * Reads files only: no browser, no request.
 *
 * Usage: node blocks-check.mjs [<project folder>] [--content <dir>] [--json]
 *        node blocks-check.mjs [<project folder>] --draft      print a plan table made from the build as it is
 *
 * The plan is a table with the columns "Block" and "Variants" (comma separated, "-" for none); its other columns are for
 * people. Reported: a block or variant that is used and not planned, a folder in blocks/ that is not planned, a planned
 * block or variant that no document uses. Header, footer, fragment and blocks the code builds by itself are left out.
 * Exit 0 = follows the plan, 2 = it does not, or there is no plan.
 */
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';

// The HTML reader lives with the spec skill: the plugin tree or the stardust/scripts/ copy.
const READER = ['../../spec/scripts/lib.mjs', '../spec/lib.mjs'].map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!READER) throw new Error('blocks-check.mjs: spec/lib.mjs not found. Copy skills/spec/scripts/ to stardust/scripts/spec/');
const { parseHTML, helpAndExit } = await import(READER.href);
helpAndExit(import.meta.url);
const FREE = new Set(['metadata', 'section-metadata']); // tables of the platform, not blocks
const SITE = new Set(['header', 'footer', 'fragment']); // used without being named in a document
const root = process.argv[2] && !process.argv[2].startsWith('--') ? process.argv[2] : '.';
const opt = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const content = opt('--content', join(root, 'content'));

const files = (dir) => (existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(join(dir, e.name)) : e.name.endsWith('.html') ? [join(dir, e.name)] : [])) : []);

/** One document: its blocks with variants. */
function doc(file) {
  const html = readFileSync(file, 'utf8'); const tree = parseHTML(html); const blocks = [];
  const main = (function find(n) { if (n.tag === 'main') return n; for (const c of n.children || []) { const r = find(c); if (r) return r; } return null; }(tree)) || tree;
  for (const s of (main.children || []).filter((c) => c.tag === 'div')) for (const b of (s.children || []).filter((c) => c.tag === 'div' && c.attrs?.class)) { const [name, ...variants] = b.attrs.class.split(/\s+/).filter(Boolean); if (!FREE.has(name)) blocks.push({ name, variants }); }
  return { file: relative(content, file), blocks };
}

function readPlan(file) { // the table with a column named "block"
  const plan = new Map(); let col = null;
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    if (!line.trim().startsWith('|')) { col = null; continue; } const c = line.trim().replace(/^\||\|$/g, '').split('|').map((x) => x.trim().replace(/`/g, ''));
    if (!col) { col = c.map((x) => x.toLowerCase()); continue; } if (/^:?-+:?$/.test(c[0])) continue; const b = col.indexOf('block'); const v = col.indexOf('variants'); const name = c[b]; if (b < 0 || !name || name === '-') continue;
    if (!plan.has(name)) plan.set(name, new Set()); for (const x of (c[v] || '').split(',').map((y) => y.trim()).filter((y) => y && y !== '-')) plan.get(name).add(x);
  }
  return plan;
}

const docs = files(content).map(doc); const used = new Map();
for (const d of docs) for (const b of d.blocks) { if (!used.has(b.name)) used.set(b.name, new Map()); for (const v of b.variants) { const m = used.get(b.name); if (!m.has(v)) m.set(v, []); m.get(v).push(d.file); } }
const auto = new Set(); // blocks the code builds by itself: no document names them
const code = existsSync(join(root, 'blocks')) ? readdirSync(join(root, 'blocks'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name) : [];
const js = [join(root, 'scripts', 'scripts.js'), ...code.map((b) => join(root, 'blocks', b, `${b}.js`))].filter(existsSync).map((f) => readFileSync(f, 'utf8')).join('\n');
for (const b of code) if (new RegExp(`(buildBlock|loadBlock|loadFragment|createElement|blocks/|className|classList)[^\\n]{0,80}['"\`/ ]${b}['"\`/ ]`).test(js)) auto.add(b);

if (process.argv.includes('--draft')) {
  console.log('| Pattern on the source | Choice | Block | Variants | Reason |\n|---|---|---|---|---|'); for (const [b, v] of [...used].sort()) console.log(`| | | ${b} | ${[...v.keys()].sort().join(', ') || '-'} | |`);
  process.exit(0);
}

const problems = []; const t0 = Date.now(); const planFile = join(root, 'stardust', 'blocks.md');
if (!existsSync(planFile)) problems.push({ kind: 'no plan', what: 'stardust/blocks.md is missing' });
else {
  const plan = readPlan(planFile);
  for (const [b, vs] of used) { if (!plan.has(b)) problems.push({ kind: 'not planned', what: `block ${b}` }); else for (const [v, where] of vs) if (!plan.get(b).has(v)) problems.push({ kind: 'not planned', what: `variant ${b} ${v} (${where[0]})` }); }
  for (const b of code) if (!used.has(b) && !plan.has(b) && !SITE.has(b) && !auto.has(b)) problems.push({ kind: 'not planned', what: `folder blocks/${b}` });
  for (const [b, vs] of plan) { if (!used.has(b) && !auto.has(b) && !SITE.has(b)) problems.push({ kind: 'never used', what: `block ${b}` }); else for (const v of vs) if (!used.get(b)?.has(v)) problems.push({ kind: 'never used', what: `variant ${b} ${v}` }); }
}

if (process.argv.includes('--json')) console.log(JSON.stringify({ problems }));
else { for (const p of problems) console.log(`${p.kind}: ${p.what}`); console.log(`blocks-check: ${docs.length} documents, ${used.size} blocks, ${problems.length} problems, ${((Date.now() - t0) / 1000).toFixed(1)} s`); }
process.exit(problems.length ? 2 : 0);
