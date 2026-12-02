/**
 * skills/stardust/scripts/lib/design-files.mjs — reading the design context's text files. Owns: the pinned Stitch
 * linter (`@google/design.md` 0.4.0 from the project's node_modules, optional: absent or another version means the
 * Stitch lint is skipped with a note), the YAML parser (`yaml`, else `js-yaml`, else a built-in front-matter subset), front matter splitting, and a
 * deterministic YAML writer for the generated front matter. Used by design-validate.mjs and design-tokens.mjs.
 * File and module loading happen only inside the functions.
 */
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(dirname(fileURLToPath(import.meta.url)));

export const LINTER_PACKAGE = '@google/design.md';
export const LINTER_VERSION = '0.4.0';
export const INSTALL_LINE = `npm i -D --save-exact ${LINTER_PACKAGE}@${LINTER_VERSION} --legacy-peer-deps`;
export const STITCH_KEYS = ['version', 'name', 'description', 'omitted', 'colors', 'typography', 'rounded', 'spacing', 'components'];

// ---- dependencies from the project's node_modules ----------------------------------------------------------
export class SetupError extends Error {}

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

/** Split `---` front matter from a markdown text. Returns { yaml, body } or null when there is none. */
export function splitFrontMatter(text) {
  const m = /^﻿?---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(text);
  return m ? { yaml: m[1], body: text.slice(m[0].length) } : null;
}

/** YAML for the generated front matter: nested maps of strings and numbers, keys in the given order, strings quoted. */
export function toYaml(value, indent = 0) {
  const pad = ' '.repeat(indent);
  const scalar = (v) => (typeof v === 'number' || typeof v === 'boolean' ? String(v) : JSON.stringify(String(v)));
  return Object.entries(value).map(([k, v]) => {
    const key = /^[A-Za-z_][A-Za-z0-9_-]*$/.test(k) ? k : JSON.stringify(k);
    if (v && typeof v === 'object' && !Array.isArray(v)) return Object.keys(v).length ? `${pad}${key}:\n${toYaml(v, indent + 2)}` : `${pad}${key}: {}`;
    if (Array.isArray(v)) return v.length ? `${pad}${key}:\n${v.map((x) => `${pad}  - ${scalar(x)}`).join('\n')}` : `${pad}${key}: []`;
    return `${pad}${key}: ${scalar(v)}`;
  }).join('\n');
}
