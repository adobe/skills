#!/usr/bin/env node
/**
 * skills/stardust/scripts/design-validate.mjs — is this `design/` folder the one fixed shape?
 *
 * Usage:
 *   node design-validate.mjs [<dir>] [--json] [--blocks <dir>] [--new-blocks a,b]
 *   node design-validate.mjs --legacy [<dir>] [--json]
 *
 * <dir> defaults to ./design. It checks the design context's five layers:
 *   DESIGN.md                 required; YAML front matter required, `name` required, only the Stitch 0.4.0 keys
 *                             (version name description omitted colors typography rounded spacing components); then,
 *                             when the project has it, the Stitch linter `@google/design.md` at exactly 0.4.0 (its
 *                             errors are errors, its warnings are warnings; absent or another version: one warning,
 *                             `stitch-lint-skipped`, and every other check still runs).
 *   PRODUCT.md                expected (warning when absent).
 *   context.json              required; schemas/context.schema.json; page types unique, their components resolve.
 *   tokens/tokens.json        required, JSON; tokens/resolver.json optional, JSON. No `_provenance` anywhere.
 *   components/<block>.json   schemas/component.schema.json; name = file stem; unique parts, looks, look classes and
 *                             fields; list fields need `of`, select fields need `options`; a field's `part` and every
 *                             `related.uses` / `slots[].accepts` name resolve.
 *   components/<block>.md     needs <block>.json; front matter per schemas/reference-frontmatter.schema.json with
 *                             `id` = stem; in section 1 (`# 1 · Requirements` or `## 1. Requirements`) every line
 *                             that looks like a requirement matches `^[-*] (\[open\] |\[review\] ){0,2}[FSBCAI]<n>: `
 *                             (indented continuation lines allowed), IDs unique. Counts `[open]` and `[review]`
 *                             per block; "ready" is computed from them, never stored.
 *   checks/<block>.spec.js    needs <block>.json.
 *   anything else             an unknown file is an error.
 * Also reported: a look class used by 3 or more contracts (warning: likely a section style), and each folder
 * under the project's blocks/ (default: the folder beside <dir>, or --blocks) that has no contract — a warning,
 * an error for a block named in --new-blocks (a block created after the switch must have one).
 *
 * --legacy validates an old root or stardust/current/ pair as layer 1: <dir> (default .) holds DESIGN.md and
 * DESIGN.json; DESIGN.md gets the DESIGN.md checks above, the unknown-file rule is skipped, and the shape of
 * DESIGN.json (top-level and extensions keys) is printed.
 *
 * Optional, from the project's node_modules: `@google/design.md` 0.4.0 (devDependency) for the Stitch lint. YAML
 * comes from `yaml` (the linter's own dependency), else `js-yaml`, else a built-in reader for the front-matter subset
 * (block mappings, `- ` lists of scalars, flow `[…]`/`{…}`, quoted and plain scalars).
 *
 * --json prints { dir, mode, ok, errors, warnings, findings[{severity, file, path, rule, message}],
 *                 components{<block>: {requirements, open, review}}, legacyShape? }.
 * Exit: 0 no errors (warnings allowed), 1 errors, 2 usage.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { basename, dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const HERE = dirname(fileURLToPath(import.meta.url));

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  console.log(header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim());
  process.exit(0);
}

export const LINTER_PACKAGE = '@google/design.md';
export const LINTER_VERSION = '0.4.0';
export const INSTALL_LINE = `npm i -D --save-exact ${LINTER_PACKAGE}@${LINTER_VERSION} --legacy-peer-deps`;
export const STITCH_KEYS = ['version', 'name', 'description', 'omitted', 'colors', 'typography', 'rounded', 'spacing', 'components'];
export const REQUIREMENT_LINE = /^[-*] (\[open\] |\[review\] ){0,2}[FSBCAI][1-9][0-9]*: \S/;
// A line that reads as a requirement whatever its form: optional indent, bullet and bracket markers, then a letter
// and a number followed by `:` `.` `)` or a dash. Such a line must match REQUIREMENT_LINE.
const REQUIREMENT_LIKE = /^\s*(?:[-*+]\s*)?(?:\[[^\]]*\]\s*)*[A-Za-z][0-9]+\s*[:.)\-–—]/;
const SECTION_ONE = /^(#{1,6})\s*1\s*(?:·|\.)\s*Requirements\b/i;
const SECTION_STYLE_MIN = 3;

// ---- the schema checker -----------------------------------------------------------------------------------
// Exactly the JSON Schema 2020-12 keywords the shipped schemas use. A schema that uses another keyword fails the
// test (design-validate.test.mjs), so this checker never silently ignores a constraint.
export const ASSERTION_KEYWORDS = ['type', 'properties', 'required', 'additionalProperties', 'items', 'enum', 'const',
  'pattern', 'minLength', 'minItems', 'minimum', '$ref'];
export const ANNOTATION_KEYWORDS = ['$schema', '$id', '$defs', 'title', 'description'];

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : Number.isInteger(v) ? 'integer' : typeof v);
const typeMatches = (v, t) => t === typeOf(v) || (t === 'number' && typeof v === 'number');
const pointer = (path) => (path.length ? `/${path.join('/')}` : '/');

/** Validate `value` against `schema` (whose `$ref`s resolve in `root`). Returns [{ path, message }]. */
export function checkSchema(value, schema, root = schema, path = []) {
  const out = [];
  const at = pointer(path);
  if (schema.$ref !== undefined) {
    const m = /^#\/\$defs\/([A-Za-z0-9_-]+)$/.exec(schema.$ref);
    if (!m || !root.$defs?.[m[1]]) throw new Error(`unsupported $ref ${schema.$ref}`);
    out.push(...checkSchema(value, root.$defs[m[1]], root, path));
  }
  if (schema.type !== undefined) {
    const types = [].concat(schema.type);
    if (!types.some((t) => typeMatches(value, t))) {
      out.push({ path: at, message: `expected ${types.join(' or ')}, got ${typeOf(value)}` });
      return out;
    }
  }
  if (schema.const !== undefined && value !== schema.const) out.push({ path: at, message: `must be ${JSON.stringify(schema.const)}` });
  if (schema.enum !== undefined && !schema.enum.includes(value)) {
    out.push({ path: at, message: `must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(', ')}, got ${JSON.stringify(value)}` });
  }
  if (typeof value === 'string') {
    if (schema.minLength !== undefined && value.length < schema.minLength) out.push({ path: at, message: `shorter than ${schema.minLength}` });
    if (schema.pattern !== undefined && !new RegExp(schema.pattern, 'u').test(value)) out.push({ path: at, message: `${JSON.stringify(value)} does not match ${schema.pattern}` });
  }
  if (typeof value === 'number' && schema.minimum !== undefined && value < schema.minimum) out.push({ path: at, message: `below ${schema.minimum}` });
  if (Array.isArray(value)) {
    if (schema.minItems !== undefined && value.length < schema.minItems) out.push({ path: at, message: `fewer than ${schema.minItems} items` });
    if (schema.items !== undefined) value.forEach((v, i) => out.push(...checkSchema(v, schema.items, root, [...path, i])));
  }
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    for (const key of schema.required ?? []) if (!(key in value)) out.push({ path: at, message: `missing required "${key}"` });
    const props = schema.properties ?? {};
    for (const [key, v] of Object.entries(value)) {
      if (key in props) out.push(...checkSchema(v, props[key], root, [...path, key]));
      else if (schema.additionalProperties === false) out.push({ path: pointer([...path, key]), message: `unknown key "${key}"` });
      else if (schema.additionalProperties && typeof schema.additionalProperties === 'object') out.push(...checkSchema(v, schema.additionalProperties, root, [...path, key]));
    }
  }
  return out;
}

/** Every keyword a schema uses, walked through its subschemas. */
export function schemaKeywords(schema, seen = new Set()) {
  if (!schema || typeof schema !== 'object') return seen;
  for (const [k, v] of Object.entries(schema)) {
    seen.add(k);
    if (k === 'properties' || k === '$defs') for (const sub of Object.values(v)) schemaKeywords(sub, seen);
    else if (k === 'items' || (k === 'additionalProperties' && typeof v === 'object')) schemaKeywords(v, seen);
  }
  return seen;
}

export const SCHEMA_DIR = join(HERE, 'schemas');
export const loadSchema = (name) => JSON.parse(readFileSync(join(SCHEMA_DIR, `${name}.schema.json`), 'utf8'));

// ---- dependencies from the project's node_modules ----------------------------------------------------------
class SetupError extends Error {}

// Node's lookup: <dir>/node_modules/<pkg>, then each parent. The linter exports no ./package.json, so it is found
// on disk rather than through require.resolve.
export function findPackage(pkg, from) {
  for (let dir = resolve(from); ; dir = dirname(dir)) {
    const manifest = join(dir, 'node_modules', ...pkg.split('/'), 'package.json');
    if (existsSync(manifest)) return { dir: dirname(manifest), manifest: JSON.parse(readFileSync(manifest, 'utf8')) };
    if (dirname(dir) === dir) return null;
  }
}

/**
 * The pinned linter, from the project (cwd) or the script's own location: { lint, note }. `lint` is null when the
 * package is absent, another version or unusable; `note` then says why (reported as one warning, never a stop).
 */
export async function loadLinter(from = [process.cwd(), HERE]) {
  const found = from.map((d) => findPackage(LINTER_PACKAGE, d)).find(Boolean);
  if (!found) return { lint: null, note: `${LINTER_PACKAGE} ${LINTER_VERSION} is not in the project, so the Stitch lint did not run (add it as a devDependency to run it: ${INSTALL_LINE})` };
  if (found.manifest.version !== LINTER_VERSION) return { lint: null, note: `${LINTER_PACKAGE} ${found.manifest.version} found at ${found.dir}; the Stitch lint runs only on the pinned ${LINTER_VERSION}, so it did not run` };
  const entry = found.manifest.exports?.['./linter'];
  const file = typeof entry === 'string' ? entry : entry?.import ?? entry?.default;
  const mod = file ? await import(pathToFileURL(join(found.dir, file)).href).catch(() => null) : null;
  if (typeof mod?.lint !== 'function') return { lint: null, note: `${LINTER_PACKAGE} at ${found.dir} has no usable ./linter export, so the Stitch lint did not run` };
  return { lint: mod.lint, note: null };
}

/** A YAML `parse(text)` that keeps dates as strings: `yaml` (core schema), else `js-yaml` (CORE_SCHEMA), else the built-in subset. */
export async function loadYaml(from = [process.cwd(), HERE]) {
  for (const dir of from) {
    const req = createRequire(join(dir, 'package.json'));
    for (const [name, wrap] of [
      ['yaml', (m) => (text) => m.parse(text)],
      ['js-yaml', (m) => (text) => m.load(text, { schema: m.CORE_SCHEMA })],
    ]) {
      let url;
      try { url = pathToFileURL(req.resolve(name)).href; } catch { continue; }
      const mod = await import(url);
      return wrap(mod.parse || mod.load ? mod : mod.default);
    }
  }
  return parseYamlSubset;
}

/**
 * The YAML front matter of design files, read without a YAML package (the last fallback after `yaml` and `js-yaml`):
 * block mappings by indentation, `- ` lists of scalars, flow `[…]` / `{…}`, quoted and plain scalars (numbers,
 * true/false, null; dates stay strings), `#` comments. Anything else (block scalars, anchors, `- key: v` items) throws.
 */
export function parseYamlSubset(text) {
  const lines = String(text).split(/\r?\n/).map((raw, n) => ({ n: n + 1, indent: raw.match(/^ */)[0].length, body: stripComment(raw).trimEnd() }))
    .filter((l) => l.body.trim() !== '' && l.body.trim() !== '---');
  let i = 0;
  const fail = (l, why) => { throw new Error(`YAML line ${l.n}: ${why} (the built-in reader handles the front-matter subset; install yaml for the rest)`); };
  function block(indent) {
    const first = lines[i];
    if (first.body.trim().startsWith('- ')) {
      const out = [];
      while (i < lines.length && lines[i].indent === indent && lines[i].body.trim().startsWith('- ')) {
        const item = lines[i].body.trim().slice(2).trim();
        if (/^[^"'[{][^:]*:\s/.test(item) || /^[^"'[{][^:]*:$/.test(item)) fail(lines[i], 'a mapping inside a list item');
        out.push(scalarOrFlow(item, lines[i])); i += 1;
      }
      return out;
    }
    const out = {};
    while (i < lines.length && lines[i].indent === indent) {
      const l = lines[i];
      const m = /^([^:#][^:]*?)\s*:(?:\s+(.*))?$/.exec(l.body.trim());
      if (!m) fail(l, 'expected "key: value"');
      const key = unquote(m[1].trim()); i += 1;
      const rest = (m[2] ?? '').trim();
      if (rest === '') out[key] = i < lines.length && lines[i].indent > indent ? block(lines[i].indent) : null;
      else if (/^[|>]/.test(rest) || /^[&*!]/.test(rest)) fail(l, 'block scalars, anchors and tags are not supported');
      else out[key] = scalarOrFlow(rest, l);
    }
    if (i < lines.length && lines[i].indent > indent) fail(lines[i], 'unexpected indentation');
    return out;
  }
  if (!lines.length) return null;
  const doc = block(lines[0].indent);
  if (i < lines.length) fail(lines[i], 'unexpected indentation');
  return doc;
}

function stripComment(raw) {
  let quote = null;
  for (let k = 0; k < raw.length; k += 1) {
    const ch = raw[k];
    if (quote) { if (ch === '\\' && quote === '"') k += 1; else if (ch === quote) quote = null; continue; }
    if (ch === '"' || ch === "'") quote = ch;
    else if (ch === '#' && (k === 0 || /\s/.test(raw[k - 1]))) return raw.slice(0, k);
  }
  return raw;
}

function unquote(s) {
  if (s.startsWith('"') && s.endsWith('"') && s.length >= 2) return JSON.parse(s);
  if (s.startsWith("'") && s.endsWith("'") && s.length >= 2) return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

function plain(s) {
  if (s === '' || s === '~' || s === 'null') return null;
  if (s === 'true') return true;
  if (s === 'false') return false;
  if (/^-?(0|[1-9]\d*)(\.\d+)?([eE][-+]?\d+)?$/.test(s)) return Number(s);
  return s;
}

function scalarOrFlow(s, l) {
  if (s.startsWith('[') || s.startsWith('{')) {
    let k = 0;
    const ws = () => { while (k < s.length && /\s/.test(s[k])) k += 1; };
    const item = (stop) => {
      ws();
      if (s[k] === '[') { k += 1; const out = []; ws(); if (s[k] === ']') { k += 1; return out; } for (;;) { out.push(item(',]')); ws(); if (s[k] === ',') { k += 1; continue; } if (s[k] === ']') { k += 1; return out; } throw new Error(`YAML line ${l.n}: bad flow list`); } }
      if (s[k] === '{') { k += 1; const out = {}; ws(); if (s[k] === '}') { k += 1; return out; } for (;;) { const key = String(item(':')); ws(); if (s[k] !== ':') throw new Error(`YAML line ${l.n}: bad flow mapping`); k += 1; out[key] = item(',}'); ws(); if (s[k] === ',') { k += 1; continue; } if (s[k] === '}') { k += 1; return out; } throw new Error(`YAML line ${l.n}: bad flow mapping`); } }
      if (s[k] === '"' || s[k] === "'") { const q = s[k]; let j = k + 1; while (j < s.length && s[j] !== q) { if (s[j] === '\\' && q === '"') j += 1; j += 1; } const tok = s.slice(k, j + 1); k = j + 1; return unquote(tok); }
      let j = k; while (j < s.length && !stop.includes(s[j])) j += 1;
      const tok = s.slice(k, j).trim(); k = j; return plain(tok);
    };
    const v = item(''); ws();
    if (k !== s.length) throw new Error(`YAML line ${l.n}: text after a flow value`);
    return v;
  }
  if (s.startsWith('"') || s.startsWith("'")) return unquote(s);
  return plain(s);
}


// ---- helpers ------------------------------------------------------------------------------------------------
/** Split `---` front matter from a markdown text. Returns { yaml, body } or null when there is none. */
export function splitFrontMatter(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return m ? { yaml: m[1], body: text.slice(m[0].length) } : null;
}

/**
 * Parse section 1 of a reference document. Returns { found, requirements: [{ id, open, review, line }], problems:
 * [{ line, message }] }. Lines are 1-based, counted in `body` from `offset`.
 */
export function parseRequirements(body, offset = 0) {
  const lines = body.split(/\r?\n/);
  const out = { found: false, requirements: [], problems: [] };
  let level = 0; let fence = false;
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (/^\s*(```|~~~)/.test(line)) { fence = !fence; continue; }
    if (fence) continue;
    const h = /^(#{1,6})\s/.exec(line);
    if (h) {
      if (level && h[1].length <= level) break;
      const s1 = SECTION_ONE.exec(line);
      if (s1 && !level) { level = s1[1].length; out.found = true; }
      continue;
    }
    if (!level || !REQUIREMENT_LIKE.test(line)) continue;
    const n = offset + i + 1;
    if (!REQUIREMENT_LINE.test(line)) {
      out.problems.push({ line: n, message: `requirement line does not match "- [open] [review] F1: …": ${JSON.stringify(line.trim().slice(0, 60))}` });
      continue;
    }
    const markers = line.match(/\[(open|review)\] /g) ?? [];
    if (new Set(markers).size !== markers.length) out.problems.push({ line: n, message: `marker repeated: ${JSON.stringify(line.trim().slice(0, 60))}` });
    const id = /([FSBCAI][1-9][0-9]*):/.exec(line)[1];
    out.requirements.push({ id, open: markers.includes('[open] '), review: markers.includes('[review] '), line: n });
  }
  const seen = new Map();
  for (const r of out.requirements) {
    if (seen.has(r.id)) out.problems.push({ line: r.line, message: `requirement ID ${r.id} repeated (first at line ${seen.get(r.id)})` });
    else seen.set(r.id, r.line);
  }
  return out;
}

function hasKeyDeep(value, key) {
  if (!value || typeof value !== 'object') return false;
  if (!Array.isArray(value) && Object.hasOwn(value, key)) return true;
  return Object.values(value).some((v) => hasKeyDeep(v, key));
}

const listFiles = (dir) => readdirSync(dir).filter((f) => f !== '.DS_Store').sort();
const isDir = (p) => existsSync(p) && statSync(p).isDirectory();

// ---- the validator ------------------------------------------------------------------------------------------
export class Report {
  constructor(dir) { this.dir = dir; this.findings = []; this.components = {}; }
  add(severity, file, rule, message, path = '') { this.findings.push({ severity, file, path, rule, message }); }
  error(...a) { this.add('error', ...a); }
  warn(...a) { this.add('warning', ...a); }
  get errors() { return this.findings.filter((f) => f.severity === 'error').length; }
  get warnings() { return this.findings.filter((f) => f.severity === 'warning').length; }
}

function readJson(report, abs, file) {
  try { return JSON.parse(readFileSync(abs, 'utf8')); } catch (e) {
    report.error(file, 'json', `not valid JSON: ${e.message.split('\n')[0]}`);
    return undefined;
  }
}

function schemaFindings(report, file, value, schema) {
  for (const f of checkSchema(value, schema)) report.error(file, 'schema', f.message, f.path);
}

/** DESIGN.md: front matter, `name`, the Stitch keys only, then the pinned linter. */
export function checkDesignMd(report, abs, file, { lint, lintNote, parseYaml }) {
  const text = readFileSync(abs, 'utf8');
  const fm = splitFrontMatter(text);
  if (!fm) report.error(file, 'front-matter', 'no YAML front matter (the token values for the default mode belong there)');
  else {
    let data;
    try { data = parseYaml(fm.yaml); } catch (e) { report.error(file, 'front-matter', `front matter is not valid YAML: ${e.message.split('\n')[0]}`); }
    if (data !== undefined) {
      if (!data || typeof data !== 'object' || Array.isArray(data)) report.error(file, 'front-matter', 'front matter is not a mapping');
      else {
        if (typeof data.name !== 'string' || !data.name.trim()) report.error(file, 'front-matter', '"name" is required', '/name');
        for (const key of Object.keys(data)) {
          if (!STITCH_KEYS.includes(key)) report.error(file, 'stitch-keys', `"${key}" is not a Stitch ${LINTER_VERSION} key (${STITCH_KEYS.join(', ')})`, `/${key}`);
        }
      }
    }
  }
  if (!lint) { report.warn(file, 'stitch-lint-skipped', lintNote ?? 'the Stitch lint did not run'); return; }
  const result = lint(text);
  for (const f of result.findings ?? []) {
    if (f.severity === 'error' || f.severity === 'warning') report.add(f.severity, file, `stitch:${f.rule ?? 'schema'}`, f.message, f.path ? `/${String(f.path).replace(/\./g, '/')}` : '');
  }
}

function checkProperties(report, file, props, parts, path) {
  const names = new Set();
  props.forEach((p, i) => {
    const at = `${path}/${i}`;
    if (names.has(p.name)) report.error(file, 'unique-field', `field "${p.name}" declared twice`, `${at}/name`);
    names.add(p.name);
    if (p.type === 'list' && !p.of) report.error(file, 'field-shape', `list field "${p.name}" needs "of"`, at);
    if (p.type !== 'list' && p.of) report.error(file, 'field-shape', `"of" belongs to list fields only ("${p.name}" is ${p.type})`, `${at}/of`);
    if (p.type === 'select' && !p.options) report.error(file, 'field-shape', `select field "${p.name}" needs "options"`, at);
    if (p.type !== 'select' && p.options) report.error(file, 'field-shape', `"options" belongs to select fields only ("${p.name}" is ${p.type})`, `${at}/options`);
    if (p.maxLength !== undefined && !['text', 'richtext'].includes(p.type)) report.error(file, 'field-shape', `"maxLength" belongs to text fields only ("${p.name}" is ${p.type})`, `${at}/maxLength`);
    if (p.part !== undefined && !parts.has(p.part)) report.error(file, 'unknown-part', `field "${p.name}" fills part "${p.part}", which anatomy does not declare`, `${at}/part`);
    if (Array.isArray(p.of)) checkProperties(report, file, p.of, parts, `${at}/of`);
  });
}

/** Cross-file checks of design/components/. Returns the contracts by name. */
function checkComponents(report, root, { parseYaml }) {
  const dir = join(root, 'components');
  const contracts = new Map();
  if (!isDir(dir)) return contracts;
  const schema = loadSchema('component');
  const fmSchema = loadSchema('reference-frontmatter');
  const files = listFiles(dir);
  for (const f of files) {
    const file = `components/${f}`;
    const abs = join(dir, f);
    if (isDir(abs) || !/^[^.]+\.(json|md)$/.test(f)) { report.error(file, 'unknown-file', 'only <block>.json and <block>.md belong in components/'); continue; }
    if (!f.endsWith('.json')) continue;
    const stem = f.slice(0, -5);
    const c = readJson(report, abs, file);
    if (c === undefined) continue;
    const before = report.errors;
    schemaFindings(report, file, c, schema);
    if (report.errors > before || !c || typeof c !== 'object') { contracts.set(stem, null); continue; }
    if (c.name !== stem) report.error(file, 'name-stem', `name "${c.name}" differs from the file name "${stem}"`, '/name');
    const parts = new Set();
    (c.anatomy ?? []).forEach((a, i) => { if (parts.has(a.part)) report.error(file, 'unique-part', `part "${a.part}" declared twice`, `/anatomy/${i}/part`); parts.add(a.part); });
    const lookNames = new Set(); const lookClasses = new Set();
    (c.looks ?? []).forEach((l, i) => {
      if (lookNames.has(l.name)) report.error(file, 'unique-look', `look "${l.name}" declared twice`, `/looks/${i}/name`);
      lookNames.add(l.name);
      if (l.class === undefined) return;
      if (lookClasses.has(l.class)) report.error(file, 'unique-look-class', `look class "${l.class}" used by two looks`, `/looks/${i}/class`);
      lookClasses.add(l.class);
    });
    checkProperties(report, file, c.properties ?? [], parts, '/properties');
    const slotNames = new Set();
    (c.slots ?? []).forEach((s, i) => { if (slotNames.has(s.name)) report.error(file, 'unique-slot', `slot "${s.name}" declared twice`, `/slots/${i}/name`); slotNames.add(s.name); });
    contracts.set(stem, c);
  }
  for (const [stem, c] of contracts) {
    if (!c) continue;
    const file = `components/${stem}.json`;
    (c.related?.uses ?? []).forEach((u, i) => {
      if (u === stem) report.error(file, 'uses', 'a block cannot use itself', `/related/uses/${i}`);
      else if (!contracts.has(u)) report.error(file, 'uses', `uses "${u}", which has no contract in components/`, `/related/uses/${i}`);
    });
    (c.slots ?? []).forEach((s, si) => (s.accepts ?? []).forEach((a, i) => {
      if (!contracts.has(a)) report.error(file, 'uses', `slot "${s.name}" accepts "${a}", which has no contract in components/`, `/slots/${si}/accepts/${i}`);
    }));
  }
  // A look class shared by several blocks styles the section, not the block.
  const classUse = new Map();
  for (const [stem, c] of contracts) for (const l of c?.looks ?? []) if (l.class) classUse.set(l.class, [...(classUse.get(l.class) ?? []), stem]);
  for (const [cls, users] of classUse) {
    if (users.length >= SECTION_STYLE_MIN) report.warn('components/', 'section-style', `look class "${cls}" is declared by ${users.length} contracts (${users.join(', ')}): likely a section style, not a block look`);
  }
  // Reference documents.
  for (const f of files.filter((x) => /^[^.]+\.md$/.test(x))) {
    const file = `components/${f}`;
    const stem = f.slice(0, -3);
    if (!contracts.has(stem)) report.error(file, 'reference-needs-contract', `${stem}.md has no ${stem}.json beside it`);
    const text = readFileSync(join(dir, f), 'utf8');
    const fm = splitFrontMatter(text);
    let body = text; let offset = 0;
    if (!fm) report.error(file, 'front-matter', 'no YAML front matter (id, version, lifecycle)');
    else {
      body = fm.body; offset = text.slice(0, text.length - fm.body.length).split(/\r?\n/).length - 1;
      let data;
      try { data = parseYaml(fm.yaml); } catch (e) { report.error(file, 'front-matter', `front matter is not valid YAML: ${e.message.split('\n')[0]}`); }
      if (data !== undefined) {
        schemaFindings(report, file, data ?? null, fmSchema);
        if (data && typeof data === 'object' && data.id !== undefined && data.id !== stem) report.error(file, 'name-stem', `id "${data.id}" differs from the file name "${stem}"`, '/id');
        for (const kind of ['dependency', 'precedent']) {
          const list = data?.related_crds?.[kind];
          if (Array.isArray(list)) list.forEach((id, i) => { if (!contracts.has(id)) report.warn(file, 'related-crds', `related_crds.${kind} "${id}" has no contract in components/`, `/related_crds/${kind}/${i}`); });
        }
      }
    }
    const req = parseRequirements(body, offset);
    if (!req.found) report.warn(file, 'requirements', 'no section 1 ("# 1 · Requirements" or "## 1. Requirements")');
    for (const p of req.problems) report.error(file, 'requirement-line', p.message, `line ${p.line}`);
    report.components[stem] = {
      requirements: req.requirements.length,
      open: req.requirements.filter((r) => r.open).length,
      review: req.requirements.filter((r) => r.review).length,
    };
  }
  return contracts;
}

/** Validate a design/ folder. `deps` = { lint, parseYaml }. */
export function validateDesignDir(root, deps, { blocksDir, newBlocks = [] } = {}) {
  const report = new Report(root);
  const known = new Set(['DESIGN.md', 'PRODUCT.md', 'context.json', 'tokens', 'components', 'checks']);
  for (const f of listFiles(root)) if (!known.has(f)) report.error(f, 'unknown-file', 'not part of the design context (DESIGN.md, PRODUCT.md, context.json, tokens/, components/, checks/)');
  for (const f of ['tokens', 'components', 'checks']) if (existsSync(join(root, f)) && !isDir(join(root, f))) report.error(f, 'unknown-file', `${f} must be a folder`);

  if (existsSync(join(root, 'DESIGN.md'))) checkDesignMd(report, join(root, 'DESIGN.md'), 'DESIGN.md', deps);
  else report.error('DESIGN.md', 'missing', 'required: brand prose and the default-mode token values (Stitch format)');
  if (!existsSync(join(root, 'PRODUCT.md'))) report.warn('PRODUCT.md', 'missing', 'expected: who the site is for and why');

  const contracts = checkComponents(report, root, deps);

  if (existsSync(join(root, 'context.json'))) {
    const ctx = readJson(report, join(root, 'context.json'), 'context.json');
    if (ctx !== undefined) {
      const before = report.errors;
      schemaFindings(report, 'context.json', ctx, loadSchema('context'));
      if (report.errors === before) {
        const names = new Set();
        ctx.pageTypes.forEach((t, i) => {
          if (names.has(t.name)) report.error('context.json', 'unique-page-type', `page type "${t.name}" declared twice`, `/pageTypes/${i}/name`);
          names.add(t.name);
          (t.components ?? []).forEach((c, j) => { if (!contracts.has(c)) report.error('context.json', 'uses', `page type "${t.name}" names "${c}", which has no contract in components/`, `/pageTypes/${i}/components/${j}`); });
        });
      }
    }
  } else report.error('context.json', 'missing', 'required: { "schemaVersion": 1, "pageTypes": [] }');

  const tokens = join(root, 'tokens');
  if (isDir(tokens)) {
    for (const f of listFiles(tokens)) {
      const file = `tokens/${f}`;
      if (!['tokens.json', 'resolver.json'].includes(f)) { report.error(file, 'unknown-file', 'only tokens.json and resolver.json belong in tokens/'); continue; }
      const data = readJson(report, join(tokens, f), file);
      if (data !== undefined && hasKeyDeep(data, '_provenance')) report.error(file, 'no-provenance', '_provenance does not belong in design/ (git history records who wrote what)');
    }
  }
  if (!existsSync(join(tokens, 'tokens.json'))) report.error('tokens/tokens.json', 'missing', 'required: the origin of every token value (DTCG format)');

  const checks = join(root, 'checks');
  if (isDir(checks)) {
    for (const f of listFiles(checks)) {
      const file = `checks/${f}`;
      const m = /^([^.]+)\.spec\.js$/.exec(f);
      if (!m) report.error(file, 'unknown-file', 'only <block>.spec.js belongs in checks/');
      else if (!contracts.has(m[1])) report.error(file, 'check-needs-contract', `${m[1]} has no contract in components/`);
    }
  }

  const blocks = blocksDir ?? (basename(root) === 'design' ? join(dirname(root), 'blocks') : null);
  const fresh = new Set(newBlocks);
  if (blocks && isDir(blocks)) {
    for (const b of listFiles(blocks)) {
      if (!isDir(join(blocks, b)) || contracts.has(b)) continue;
      if (fresh.has(b)) report.error(`components/${b}.json`, 'block-without-contract', `block "${b}" was created after the switch and has no contract`);
      else report.warn(`components/${b}.json`, 'block-without-contract', `block "${b}" has no contract yet`);
    }
  }
  for (const b of fresh) {
    if (!contracts.has(b) && !(blocks && isDir(join(blocks, b)))) report.error(`components/${b}.json`, 'block-without-contract', `block "${b}" was created after the switch and has no contract`);
  }
  return report;
}

/** The shape of an old DESIGN.json, for --legacy. */
export function legacyShape(json) {
  const ext = json?.extensions && typeof json.extensions === 'object' ? json.extensions : null;
  const bp = ext?.breakpoints;
  return {
    topLevel: Object.keys(json ?? {}).sort(),
    extensions: ext ? Object.keys(ext).sort() : null,
    breakpoints: bp === undefined ? 'absent' : Array.isArray(bp) ? 'array' : bp === null ? 'null' : typeof bp,
    modules: Array.isArray(ext?.modules) ? ext.modules.length : 0,
  };
}

export function validateLegacy(root, deps) {
  const report = new Report(root);
  const md = join(root, 'DESIGN.md');
  if (existsSync(md)) checkDesignMd(report, md, 'DESIGN.md', deps);
  else report.error('DESIGN.md', 'missing', 'the legacy pair has no DESIGN.md');
  const jsonPath = join(root, 'DESIGN.json');
  if (existsSync(jsonPath)) {
    const json = readJson(report, jsonPath, 'DESIGN.json');
    if (json !== undefined) report.legacyShape = legacyShape(json);
  }
  return report;
}

// ---- CLI ----------------------------------------------------------------------------------------------------
function parseArgs(argv) {
  const opts = { legacy: false, json: false, dir: null, blocksDir: null, newBlocks: [] };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === '--legacy') opts.legacy = true;
    else if (a === '--json') opts.json = true;
    else if (a === '--blocks' || a === '--new-blocks') {
      const v = argv[i + 1];
      if (v === undefined || v.startsWith('--')) throw new SetupError(`${a} needs a value`);
      i += 1;
      if (a === '--blocks') opts.blocksDir = resolve(v);
      else opts.newBlocks = v.split(',').map((s) => s.trim()).filter(Boolean);
    } else if (a.startsWith('-')) throw new SetupError(`unknown flag ${a} (see --help)`);
    else if (opts.dir) throw new SetupError(`one folder only (got ${opts.dir} and ${a})`);
    else opts.dir = a;
  }
  if (opts.legacy && (opts.blocksDir || opts.newBlocks.length)) throw new SetupError('--blocks and --new-blocks do not apply to --legacy');
  return opts;
}

function print(report, mode, json) {
  const findings = report.findings.map((f) => ({ ...f, file: f.file.split(sep).join('/') }));
  if (json) {
    const out = { dir: report.dir, mode, ok: report.errors === 0, errors: report.errors, warnings: report.warnings, findings, components: report.components };
    if (report.legacyShape) out.legacyShape = report.legacyShape;
    console.log(JSON.stringify(out, null, 2));
    return;
  }
  const rel = relative(process.cwd(), report.dir);
  const where = rel.startsWith('..') ? report.dir : rel || '.';
  console.log(`design-validate (${mode}) ${where}: ${report.errors} error(s), ${report.warnings} warning(s)`);
  for (const f of findings) console.log(`  ${f.severity.padEnd(7)} ${f.file}${f.path ? ` ${f.path}` : ''} — ${f.message} [${f.rule}]`);
  const comps = Object.entries(report.components);
  if (comps.length) {
    console.log('  requirements:');
    for (const [name, c] of comps) console.log(`    ${name}: ${c.requirements} (${c.open} [open], ${c.review} [review])`);
  }
  if (report.legacyShape) {
    const s = report.legacyShape;
    console.log(`  DESIGN.json shape: top-level ${s.topLevel.join(', ') || '(empty)'}`);
    console.log(`    extensions: ${s.extensions ? s.extensions.join(', ') || '(empty)' : '(none)'}; breakpoints: ${s.breakpoints}; modules: ${s.modules}`);
  }
}

async function main() {
  let opts;
  try {
    opts = parseArgs(process.argv.slice(2));
    const dir = resolve(opts.dir ?? (opts.legacy ? '.' : 'design'));
    if (!isDir(dir)) throw new SetupError(`${dir} is not a folder`);
    if (opts.legacy && !existsSync(join(dir, 'DESIGN.md')) && !existsSync(join(dir, 'DESIGN.json'))) {
      throw new SetupError(`${dir} holds neither DESIGN.md nor DESIGN.json`);
    }
    const linter = await loadLinter();
    const deps = { lint: linter.lint, lintNote: linter.note, parseYaml: await loadYaml() };
    const report = opts.legacy ? validateLegacy(dir, deps) : validateDesignDir(dir, deps, opts);
    print(report, opts.legacy ? 'legacy' : 'design', opts.json);
    process.exit(report.errors ? 1 : 0);
  } catch (e) {
    if (!(e instanceof SetupError)) throw e;
    console.error(`design-validate: ${e.message}`);
    process.exit(2);
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
