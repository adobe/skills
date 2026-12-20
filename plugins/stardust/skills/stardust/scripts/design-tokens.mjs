#!/usr/bin/env node
/**
 * skills/stardust/scripts/design-tokens.mjs — the design tokens (design/tokens/, DTCG 2025.10) are the origin of every
 * token value; this writes what is generated from them and reads them back from an existing site's CSS.
 *
 * Usage:
 *   node design-tokens.mjs from-css <file.css…> [--computed <file>] [--vars-only] [--out <dir>] [--force]
 *   node design-tokens.mjs css [--tokens <dir>] [--out <file>] [--check]
 *   node design-tokens.mjs front-matter [--tokens <dir>] [--design <file>] [--name <n>] [--check]
 *   node design-tokens.mjs sidecar [--tokens <dir>] [--out <file>] [--title <t>] [--check]
 *   node design-tokens.mjs sync-root <file.html|file.css…> [--tokens <dir>] [--check]
 *   node design-tokens.mjs check [--tokens <dir>] [--css <file>] [--design <file>]
 *
 * --tokens defaults to design/tokens; --out of css to styles/tokens.css; --design to design/DESIGN.md (the default mode's
 * values only; the first context of each resolver modifier, or its `default`).
 *
 *   from-css      reads the custom properties of the given stylesheets into <dir>/tokens.json (+ resolver.json when
 *                 there are modes): `:root` → the base set; `@media (prefers-color-scheme: dark)` :root → modifier
 *                 `theme`; other at-rule :root blocks → modifier `media` (file order kept); `.class` rules → modifier
 *                 `scope`. A CSS name becomes a path at its first dash (`--color-bg` → `color.bg`); a name that does
 *                 not derive back keeps it in `$extensions["com.stardust"].cssName`. Hex and rgb() colours,
 *                 px/rem, ms/s, numbers, cubic-bezier(), font stacks (fontFamily), shadows (the shadow composite)
 *                 and `var(--x)` are typed; anything else (clamp(), calc(), var() chains, em, %) is kept verbatim
 *                 with `$extensions["com.stardust"].raw: true`, so CSS → tokens → CSS is lossless. Then the
 *                 foundation the custom properties lack is derived from the plain rules of the same stylesheets
 *                 at 1440px — and, with --computed, from extract's census (stardust/current/_computed-styles.json),
 *                 which wins wherever it has evidence — by lib/foundation.mjs: typography
 *                 per heading level in use (display, headline, title, subtitle), body, caption and label; radii
 *                 and radius.primary; a spacing scale; shadows; the colour roles primary, on-primary, text,
 *                 background and link; components.button-primary. Each aliases a custom property wherever the
 *                 value is one; a new token never takes a CSS name the stylesheets use. --vars-only skips it.
 *                 Refuses to overwrite an existing tokens.json without --force. Prints the selectors it skipped
 *                 (not tokens) and the tokens it derived.
 *   css           writes the generated stylesheet (`--out -` prints it, to inline as a prototype's :root): the default mode on :root, every other mode re-declared under its
 *                 condition (`modifiers.<m>.$extensions["com.stardust"].conditions`), aliases as var(--x).
 *   front-matter  rewrites the token keys of the DESIGN.md front matter (colors, typography, rounded, spacing,
 *                 components) from the tokens — a key the tokens do not generate is removed; name, description,
 *                 version and omitted stay the file's own, and the prose below is untouched. Rounded and type
 *                 values that are not px/rem/em are left out and listed (Stitch 0.4.0 rejects them); a fluid
 *                 clamp() font size shows its largest bound. --name creates a missing file.
 *   sidecar       writes impeccable's `.impeccable/design.json` (schemaVersion 2: colorMeta, typographyMeta, shadows,
 *                 motion, breakpoints) from the tokens — impeccable's working file for its live panel.
 *   sync-root     a token's value copied into a page — the first top-level `:root` block of a prototype, canon.css
 *                 or a migrated page — is set to what the tokens generate (default mode), declaration by declaration;
 *                 other custom properties in the block are left alone. --check lists the stale ones (exit 1). Run it
 *                 on the prototypes and canon.css after a token changes, before migrate.
 *   check         css + front-matter --check together (each file only when it exists). In an EDS project (a
 *                 head.html beside design/) styles/tokens.css must exist, and a top-level `:root` of
 *                 styles/styles.css must not redeclare a token's name: the values live in design/tokens.
 * --check compares instead of writing: exit 1 and the first differing line when the file is not what the tokens
 * generate (a hand edit, or tokens changed without regenerating).
 *
 * Needs `yaml` or `js-yaml` from the project's node_modules for front-matter (design-validate.mjs's setup line).
 * Exit: 0 written / in step, 1 out of step or invalid tokens (TokenError), 2 usage or setup.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, realpathSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(fileURLToPath(import.meta.url), 'utf8');
  console.log(src.match(/\/\*\*[\s\S]*?\*\//)[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim());
  process.exit(0);
}

const { GENERATED_FRONT_MATTER_KEYS, RESOLVER_FILE, TOKENS_FILE, TokenError, cssNameOf, customPropertyBlocks, flatten, frontMatterTokens, impeccableSidecar, readTokens, syncRoot, tokensCss, tokensFromCss } = await import('./lib/tokens.mjs');
const { completeFoundation, cssNamesIn, evidenceFromCensus, evidenceFromCss, mergeEvidence } = await import('./lib/foundation.mjs');
const { SetupError, loadYaml, splitFrontMatter, toYaml, STITCH_KEYS } = await import('./lib/design-files.mjs');

class UsageError extends Error {}
const COMMANDS = ['from-css', 'css', 'front-matter', 'sidecar', 'sync-root', 'check'];
const VALUE_FLAGS = ['--tokens', '--out', '--design', '--css', '--name', '--title', '--computed'];

export function parseArgs(argv) {
  const [cmd, ...rest] = argv;
  if (!COMMANDS.includes(cmd)) throw new UsageError(`first argument must be one of ${COMMANDS.join(', ')} (see --help)`);
  const o = { cmd, files: [], tokens: 'design/tokens', check: false, force: false };
  for (let i = 0; i < rest.length; i += 1) {
    const a = rest[i];
    if (VALUE_FLAGS.includes(a)) {
      const v = rest[i + 1];
      if (v === undefined || v.startsWith('--')) throw new UsageError(`${a} needs a value`);
      o[a.slice(2)] = v; i += 1;
    } else if (a === '--check') o.check = true;
    else if (a === '--force') o.force = true;
    else if (a === '--vars-only') o.varsOnly = true;
    else if (a.startsWith('-')) throw new UsageError(`unknown flag ${a} (see --help)`);
    else if (cmd === 'from-css' || cmd === 'sync-root') o.files.push(a);
    else throw new UsageError(`${cmd} takes no positional argument (got ${a})`);
  }
  if (cmd === 'from-css' && !o.files.length) throw new UsageError('from-css needs at least one stylesheet');
  if (cmd === 'from-css' && o.check) throw new UsageError('from-css has no --check');
  if (cmd !== 'from-css' && (o.computed || o.varsOnly)) throw new UsageError('--computed and --vars-only belong to from-css');
  if (cmd === 'sync-root' && !o.files.length) throw new UsageError('sync-root needs at least one file');
  return o;
}

const firstDiff = (a, b) => {
  const x = a.split('\n'); const y = b.split('\n');
  for (let i = 0; i < Math.max(x.length, y.length); i += 1) if (x[i] !== y[i]) return `line ${i + 1}: expected ${JSON.stringify(y[i] ?? '(end)')}, found ${JSON.stringify(x[i] ?? '(end)')}`;
  return null;
};

/**
 * An EDS project loads the generated tokens.css (deploy Step 3; replica's lift step): a missing file, or a
 * token name redeclared on styles.css's top-level :root, means the tokens are not the origin of the values.
 */
function edsProblems(css, tokens) {
  const problems = [];
  if (!existsSync(css)) problems.push(`${css} is missing — run \`design-tokens.mjs css\` and load it from head.html (with replica, first move the lifted :root into the tokens: from-css styles/styles.css --force)`);
  if (existsSync('styles/styles.css')) {
    const names = new Set([...tokens.values()].map(cssNameOf));
    const again = customPropertyBlocks(readFileSync('styles/styles.css', 'utf8'))
      .filter((b) => b.selector === ':root' && !b.condition)
      .flatMap((b) => b.decls.map(([n]) => n)).filter((n) => names.has(n));
    if (again.length) problems.push(`styles/styles.css redeclares ${again.length} token name(s) on :root (${again.slice(0, 4).join(', ')}${again.length > 4 ? ', …' : ''}) — delete them; tokens.css carries the values`);
  }
  return problems;
}

/** Write `text` to `file`, or with check compare it. Returns null (written / same) or a mismatch message. */
function emit(file, text, check) {
  if (file === '-' && !check) { process.stdout.write(text); return null; }
  if (!check) { mkdirSync(dirname(resolve(file)), { recursive: true }); writeFileSync(file, text); return null; }
  if (!existsSync(file)) return `${file} does not exist`;
  const d = firstDiff(readFileSync(file, 'utf8'), text);
  return d ? `${file} is not what the tokens generate (${d})` : null;
}

/** The DESIGN.md text with its token keys regenerated. `parse` is a YAML parse function. */
export function regenerateFrontMatter(text, generated, parse) {
  const fm = splitFrontMatter(text);
  if (!fm) throw new TokenError('DESIGN.md has no front matter to regenerate (run with --name on a new file)');
  const own = parse(fm.yaml) ?? {};
  const data = {};
  for (const k of STITCH_KEYS) {
    if (GENERATED_FRONT_MATTER_KEYS.includes(k)) { if (generated[k]) data[k] = generated[k]; } else if (own[k] !== undefined) data[k] = own[k];
  }
  return `---\n${toYaml(data)}\n---\n${fm.body.startsWith('\n') ? '' : '\n'}${fm.body}`;
}

async function frontMatter(o, { tokens, resolver }) {
  const design = o.design ?? 'design/DESIGN.md';
  const { data, skipped } = frontMatterTokens(tokens, resolver);
  for (const s of skipped) console.error(`design-tokens: front matter leaves out ${s.path}: ${s.why}`);
  let text;
  if (existsSync(design)) text = readFileSync(design, 'utf8');
  else if (o.name) text = `---\nname: ${JSON.stringify(o.name)}\n---\n\n# ${o.name}\n`;
  else throw new UsageError(`${design} does not exist (pass --name to create it)`);
  const parse = await loadYaml();
  return emit(design, regenerateFrontMatter(text, data, parse), o.check);
}

async function main(argv) {
  const o = parseArgs(argv);
  if (o.cmd === 'from-css') {
    const out = o.out ?? o.tokens;
    if (existsSync(join(out, TOKENS_FILE)) && !o.force) throw new UsageError(`${join(out, TOKENS_FILE)} exists — pass --force to replace it`);
    const missing = o.files.find((f) => !existsSync(f));
    if (missing) throw new UsageError(`${missing} does not exist`);
    const texts = o.files.map((f) => readFileSync(f, 'utf8'));
    if (o.computed && !existsSync(o.computed)) throw new UsageError(`${o.computed} does not exist`);
    const read = tokensFromCss(texts);
    const { resolver, skipped } = read;
    let { tree } = read;
    const n = flatten(tree).size;
    let derived = null;
    if (!o.varsOnly) {
      const css = evidenceFromCss(texts);
      const census = o.computed ? evidenceFromCensus(JSON.parse(readFileSync(o.computed, 'utf8'))) : null;
      // The census measures what renders; the rules fill what it lacks. Equal values alias the custom properties.
      const ev = mergeEvidence(census, css);
      derived = completeFoundation(tree, ev, { reserved: cssNamesIn(texts), defaults: true, resolver });
      tree = derived.tree;
    }
    mkdirSync(out, { recursive: true });
    writeFileSync(join(out, TOKENS_FILE), `${JSON.stringify(tree, null, 2)}\n`);
    if (resolver) writeFileSync(join(out, RESOLVER_FILE), `${JSON.stringify(resolver, null, 2)}\n`);
    for (const s of skipped) console.error(`design-tokens: skipped ${s} (not a :root, media :root or class rule)`);
    for (const s of derived?.skipped ?? []) console.error(`design-tokens: not derived ${s}`);
    console.log(`design-tokens: ${n} tokens${derived ? ` + ${derived.added.length} derived` : ''} → ${join(out, TOKENS_FILE)}${resolver ? ` + ${join(out, RESOLVER_FILE)} (modifiers: ${Object.keys(resolver.modifiers).join(', ')})` : ''}`);
    if (derived?.added.length) console.log(`  derived: ${derived.added.join(', ')}`);
    return 0;
  }
  if (!existsSync(join(o.tokens, TOKENS_FILE))) throw new UsageError(`no ${join(o.tokens, TOKENS_FILE)} (the origin of every token value)`);
  const set = readTokens(o.tokens);
  const problems = [];
  if (o.cmd === 'css' || (o.cmd === 'check' && existsSync(o.css ?? 'styles/tokens.css'))) {
    const p = emit(o.cmd === 'css' ? o.out ?? 'styles/tokens.css' : o.css ?? 'styles/tokens.css', tokensCss(set.tokens, set.resolver), o.check || o.cmd === 'check');
    if (p) problems.push(p);
  }
  if (o.cmd === 'check' && existsSync('head.html')) problems.push(...edsProblems(o.css ?? 'styles/tokens.css', set.tokens));
  if (o.cmd === 'front-matter' || (o.cmd === 'check' && existsSync(o.design ?? 'design/DESIGN.md'))) {
    const p = await frontMatter({ ...o, check: o.check || o.cmd === 'check' }, set);
    if (p) problems.push(p);
  }
  if (o.cmd === 'sync-root') {
    for (const f of o.files) {
      if (!existsSync(f)) { problems.push(`${f} does not exist`); continue; }
      const { text, changed } = syncRoot(readFileSync(f, 'utf8'), set.tokens, set.resolver);
      if (!changed.length) continue;
      if (o.check) problems.push(`${f}: ${changed.length} :root value(s) differ from the tokens (${changed.slice(0, 4).join(', ')}${changed.length > 4 ? ', …' : ''})`);
      else { writeFileSync(f, text); console.log(`design-tokens: ${f} — ${changed.length} :root value(s) updated (${changed.slice(0, 4).join(', ')}${changed.length > 4 ? ', …' : ''})`); }
    }
  }
  if (o.cmd === 'sidecar') {
    const file = o.out ?? '.impeccable/design.json';
    const body = impeccableSidecar(set.tokens, set.resolver, { title: o.title ?? 'Design System', generatedAt: o.check && existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')).generatedAt : undefined });
    const p = emit(file, `${JSON.stringify(body, null, 2)}\n`, o.check);
    if (p) problems.push(p);
  }
  for (const p of problems) console.error(`design-tokens: ${p}`);
  if (!problems.length && o.out !== '-') console.log(`design-tokens: ${o.cmd} ${o.check || o.cmd === 'check' ? 'in step' : 'written'}`);
  return problems.length ? 1 : 0;
}

// Run as a CLI by real path: node resolves the entry's symlinks for import.meta.url, not for process.argv[1], so a
// symlinked checkout or temp dir (/tmp → /private/tmp) would otherwise make the CLI a silent no-op.
const isMainModule = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMainModule()) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; }, (e) => {
    console.error(`design-tokens: ${e.message}`);
    process.exitCode = e instanceof TokenError ? 1 : e instanceof UsageError || e instanceof SetupError || e.code === 'ENOENT' ? 2 : 1;
  });
}
