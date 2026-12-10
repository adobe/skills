// skills/reskin/scripts/deployed/inherited.mjs — A5 of the deployed leg, `inherited`: the gates deploy runs on a delivered
// page, run on the preview. The rows, in order:
//   .plain.html         the authored form (preview.json's `plain`) fetched directly: 200, exactly one <h1>, no about:error,
//                       no src, srcset candidate or poster that starts with /img/ (a repo-relative image the ingester could
//                       not take) and a top-level <div> (the sections EDS delivers). Tags and attribute values are read,
//                       never text that looks like them; a 5xx or 429 answer is no verdict, a 404 or other answer a FAIL
//   internal links      no <a href> to the live source for a page the migration serves (the paths of every captured
//                       content model), read on what EDS delivers: the page's .plain.html and the chrome documents its
//                       header and footer load (/<ns>/nav, /<ns>/footer; /nav, /footer without a namespace). Such a link
//                       sends the visitor back to the old site: deploy's localize-links was skipped or a later generator
//                       undid it (a recorded migration shipped 998, header nav included). n/a without a live source
//   ai-readability      deploy's ai-readability.mjs on the preview's origin and path, --min 98: the page's code score, read
//                       from the --json report
//   qa-gate             deploy's qa-gate.mjs on the preview with the page's section schema (<dir>/eds-schema/<slug>.json,
//                       deploy Step 2b) and the sizing model parity's cap-probe captured (<deployed>/sizing.json); run on
//                       the inputs there are, and a missing one makes the row a FAIL ("incomplete: ..."), never a pass
//   by deploy           localize-links --check, davids-model-lint and block-roundtrip --ew run in deploy's own loop before the
//                       push; recorded, never PASS or FAIL, never part of the verdict
// A protected preview (HTTP 401 or 403 on the .plain.html) is a setup error: the leg measures a preview reachable without
// auth.
//   plainAsserts(html)  the problems of an authored form, as strings; none is a pass
//   runInherited({ dir, slug, preview, tools, env })  writes inherited.json ({ verdict, rows }) and returns
//        { verdict: 'PASS' | 'FAIL' | 'ERROR', exit, rows }. A row is { check, value, bar, status: 'PASS' | 'FAIL' |
//        'ERROR' | 'by deploy', detail? }. A check that gave no verdict (no answer or a 5xx or 429 from the preview, an
//        instrument exiting other than 0 or 1, no score in the report, no QA GATE line) is "ERROR (exit N)", the verdict
//        ERROR and the exit 124; a bot challenge throws an error with code 3. A setup problem throws a UsageError: a record
//        without its url, a missing instrument, a protected preview. `tools` maps readability and qa to script paths (default: deployTools()), for tests.
//   deployTools(from)   the two instruments in either layout of the scripts, or a UsageError naming what is missing
//   inheritedLines(result)  the lines the CLI prints
// Evidence: <deployed>/inherited/ (ai-readability.json, qa-gate.txt) and <deployed>/inherited.json.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UsageError } from '../figma/errors.mjs';
import { writeJson } from '../figma/io.mjs';
import { callTool, childEnv, exitOf, firstLine, outputOf, parseJson } from './child.mjs';
import { fetchOnce } from './fetch.mjs';
import { deployedDir } from './io.mjs';
import { EXIT, listed, stepLines, verdictOf } from './rows.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
// Two layouts, one level deeper than the top-level scripts: the plugin tree (skills/reskin/scripts/deployed ↔
// skills/deploy/scripts) and the project copy (stardust/scripts/reskin/deployed ↔ stardust/scripts/deploy).
const DEPLOY = ['../../../deploy/scripts', '../../deploy'];
const TOOL_FILES = { readability: 'ai-readability.mjs', qa: 'qa-gate.mjs' };

const MIN_READABILITY = 98;
const REQUEST_MS = 30000;
const MAX_BLOCKS = 3;
const MAX_SRCS = 3;
const BY_DEPLOY = ['localize-links --check', 'davids-model-lint', 'block-roundtrip --ew'];
const BAR_OF = {
  '.plain.html': '200, one <h1>, no about:error, no /img/ src',
  'internal links': 'no link to the source site for a migrated page (page, nav, footer)',
  'ai-readability': `≥ ${MIN_READABILITY}`,
  'qa-gate': '0 fail',
  ...Object.fromEntries(BY_DEPLOY.map((check) => [check, 'run by deploy before the DA push'])),
};

function missingTools(names) {
  return new UsageError(`${names.join(', ')} not found (looked in ../../../deploy/scripts/ and ../../deploy/): copy the deploy skill's scripts beside the reskin scripts (stardust/scripts/deploy/)`);
}

// The two instruments by role, from `from` (the directory of this file) in whichever layout holds them.
export function deployTools(from = HERE) {
  const dirs = DEPLOY.map((p) => resolve(from, p));
  const tools = {};
  const missing = [];
  for (const [role, file] of Object.entries(TOOL_FILES)) {
    const dir = dirs.find((d) => existsSync(join(d, file)));
    if (dir) tools[role] = join(dir, file); else missing.push(file);
  }
  if (missing.length) throw missingTools(missing);
  return tools;
}

function checkTools(tools) {
  const missing = Object.entries(TOOL_FILES).filter(([role]) => !tools[role] || !existsSync(tools[role])).map(([, file]) => file);
  if (missing.length) throw missingTools(missing);
  return tools;
}

// ---- the authored form ---------------------------------------------------------------------------------------------

const VOID = new Set(['area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr']);
const WRAPPERS = new Set(['html', 'head', 'body', 'main']);
const TAG = /<(\/?)([a-z][a-z0-9-]*)\b(?:"[^"]*"|'[^']*'|[^>"'])*>/gi;
const ATTR = /([^\s"'<>/=]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
// Comments, scripts and styles, which hold tag-like text, in one pass: removed one kind at a time, the opening of one kind
// inside another ("<!--" in a script) would swallow the page.
const INERT = /<!--[\s\S]*?-->|<(script|style)(?=[\s/>])[\s\S]*?<\/\1\s*>/gi;

// The URLs of a srcset: each candidate is a URL (no whitespace) and its descriptors, up to the next comma.
function srcsetUrls(value) {
  const urls = [];
  let rest = value.replace(/^[\s,]+/, '');
  while (rest) {
    const url = rest.match(/^\S+/)[0];
    rest = rest.slice(url.length);
    if (url.endsWith(',')) urls.push(url.replace(/,+$/, ''));
    else {
      urls.push(url);
      rest = rest.replace(/^[^,]*,?/, '');
    }
    rest = rest.replace(/^[\s,]+/, '');
  }
  return urls;
}

// The image sources a tag's attributes name (src, poster, every srcset candidate): the attribute values, never text.
function sourcesOf(attrs) {
  const urls = [];
  for (const [, name, dq, sq, bare] of attrs.matchAll(ATTR)) {
    const value = (dq ?? sq ?? bare ?? '').trim();
    const key = name.toLowerCase();
    if (key === 'src' || key === 'poster') urls.push(value);
    else if (key === 'srcset') urls.push(...srcsetUrls(value));
  }
  return urls;
}

// What the tags of the markup say: how many <h1> open, the image sources they name, and whether a <div> sits directly in
// the document, <body> or <main>: how EDS delivers the sections of a page.
function scanTags(markup) {
  const open = [];
  const scan = { h1: 0, sources: [], topLevelDiv: false };
  for (const [tag, closing, name] of markup.matchAll(TAG)) {
    const el = name.toLowerCase();
    if (closing) {
      const at = open.lastIndexOf(el);
      if (at >= 0) open.length = at;
      continue;
    }
    if (el === 'h1') scan.h1 += 1;
    scan.sources.push(...sourcesOf(tag.slice(name.length + 1)));
    if (el === 'div' && open.every((n) => WRAPPERS.has(n))) scan.topLevelDiv = true;
    if (!VOID.has(el) && !tag.endsWith('/>')) open.push(el);
  }
  return scan;
}

// The problems of a `.plain.html` body, [] when it is as deploy delivers a page. Tags and their attributes are read from
// the markup left once comments, scripts and styles are out; text that looks like a tag or an attribute is not one.
export function plainAsserts(html) {
  const text = String(html ?? '');
  const { h1, sources, topLevelDiv } = scanTags(text.replace(INERT, ''));
  const problems = [];
  if (h1 !== 1) problems.push(`${h1} <h1>`);
  if (text.includes('about:error')) problems.push('about:error');
  const imgs = sources.filter((src) => src.startsWith('/img/'));
  if (imgs.length) problems.push(`${imgs.length} /img/ src${imgs.length === 1 ? '' : 's'}: ${imgs.slice(0, MAX_SRCS).join(', ')}${imgs.length > MAX_SRCS ? ', …' : ''}`);
  if (!topLevelDiv) problems.push('no top-level <div>');
  return problems;
}

// ---- rows ----------------------------------------------------------------------------------------------------------

const row = (check, status, value, detail = null) => ({ check, value, bar: BAR_OF[check], status, ...(detail ? { detail } : {}) });
const errorRow = (check, code, detail) => row(check, 'ERROR', `ERROR (exit ${code})`, detail);
const counted = (r) => r.status === 0 || r.status === 1;
const readJsonFile = (file) => { try { return parseJson(readFileSync(file, 'utf8')); } catch { return null; } };

async function plainRow(run) {
  const { preview } = run;
  const got = await fetchOnce(preview.plain, REQUEST_MS);
  if (got.status === 200) run.plainBody = got.body;
  if (got.status === 0 || got.status === 429 || got.status >= 500) return errorRow('.plain.html', EXIT.ERROR, got.last);
  if (got.status === 401 || got.status === 403) {
    throw new UsageError(`${preview.plain} answered HTTP ${got.status}: the preview is protected, and a protected preview is out of scope: make it reachable without auth`);
  }
  if (got.status !== 200) return row('.plain.html', 'FAIL', `HTTP ${got.status}`);
  const problems = plainAsserts(got.body);
  return problems.length ? row('.plain.html', 'FAIL', problems.join('; ')) : row('.plain.html', 'PASS', '200, 1 <h1>');
}

// The migration set: the live source's host (this page's model) and the path of every captured page on it. null without
// a live source (a Figma-only model has no _provenance.url).
const bareHost = (h) => h.toLowerCase().replace(/^www\./, '');
export const pathKey = (p) => {
  const s = p.replace(/\.html$/, '').replace(/\/index$/, '/');
  return s.length > 1 ? s.replace(/\/+$/, '') || '/' : '/';
};
export function migratedSet(dir, slug) {
  const root = join(dir, 'reskin', 'content-model');
  const urlOf = (name) => readJsonFile(join(root, name, 'content-model.json'))?._provenance?.url;
  let host;
  try { host = new URL(urlOf(slug)).host; } catch { return null; }
  const paths = new Set();
  for (const name of existsSync(root) ? readdirSync(root) : []) {
    try { const u = new URL(urlOf(name)); if (bareHost(u.host) === bareHost(host)) paths.add(pathKey(decodeURIComponent(u.pathname))); } catch { /* no model or no url */ }
  }
  return { host, paths };
}

// The hrefs of one delivered document that point at the source host for a path in the migration set. Pure.
export function strandedLinks(html, { host, paths }) {
  const out = [];
  for (const m of html.matchAll(/<a\b[^>]*?\bhref\s*=\s*"([^"]*)"/gi)) {
    let u;
    try { u = new URL(m[1].replace(/&amp;/g, '&')); } catch { continue; }
    if (!/^https?:$/.test(u.protocol) || bareHost(u.host) !== bareHost(host)) continue;
    let path = u.pathname;
    try { path = decodeURIComponent(path); } catch { /* a malformed escape stays as it is */ }
    if (paths.has(pathKey(path))) out.push(m[1]);
  }
  return out;
}

async function linksRow({ dir, slug, preview, plainBody }) {
  const set = migratedSet(dir, slug);
  if (!set) return row('internal links', 'n/a', 'n/a: no live source (the content model has no source url)');
  const ns = preview.namespace ? `/${preview.namespace}` : '';
  const docs = [['page', preview.plain], ['nav', `${preview.origin}${ns}/nav.plain.html`], ['footer', `${preview.origin}${ns}/footer.plain.html`]];
  const found = [];
  let read = 0;
  for (const [name, url] of docs) {
    // the page's authored form was fetched by the .plain.html row; its HTTP status is that row's
    if (name === 'page' && plainBody === undefined) continue;
    const got = name === 'page' ? { status: 200, body: plainBody } : await fetchOnce(url, REQUEST_MS);
    if (got.status === 0 || got.status === 429 || got.status >= 500) return errorRow('internal links', EXIT.ERROR, `${url}: ${got.last}`);
    if (got.status !== 200) continue; // the page's own HTTP status is .plain.html's row; no chrome document, nothing to read
    read += 1;
    for (const href of strandedLinks(got.body, set)) found.push(`${name}: ${href}`);
  }
  if (found.length) return row('internal links', 'FAIL', `${found.length} link(s) to ${set.host} for pages the migration serves — run deploy's localize-links over the content tree, then deploy-batch`, listed(found));
  return row('internal links', 'PASS', `none in ${read} document(s)`);
}

// The blocks a crawler that does not run scripts reads least of, by the words the served HTML lacks.
function gapDetail(page) {
  const lines = [];
  if (Number.isFinite(page.strict?.score)) lines.push(`strict ${page.strict.score}%`);
  const blocks = (Array.isArray(page.blocks) ? page.blocks : []).filter((b) => b.servedGap > 0).sort((a, b) => b.servedGap - a.servedGap).slice(0, MAX_BLOCKS);
  for (const b of blocks) lines.push(`${b.block}: ${b.servedGap} of ${b.words} words not in the served HTML`);
  return lines.join('\n') || null;
}

async function readabilityRow({ preview, out, tools, env }) {
  const file = join(out, 'ai-readability.json');
  const r = await callTool('ai-readability', tools.readability, ['--origin', preview.origin, preview.path, '--min', String(MIN_READABILITY), '--json', file], env);
  const page = counted(r) ? readJsonFile(file)?.pages?.[0] : null;
  const score = page?.code?.score;
  if (!Number.isFinite(score)) {
    const said = page?.error ? `${page.path}: ${page.error}` : firstLine(outputOf(r));
    return errorRow('ai-readability', exitOf(r), said || `ai-readability exited ${exitOf(r)} without a score`);
  }
  return score < MIN_READABILITY ? row('ai-readability', 'FAIL', String(score), gapDetail(page)) : row('ai-readability', 'PASS', String(score));
}

// qa-gate runs on whatever inputs there are (its schema-free checks need neither). An input it is meant to read that is missing
// makes the row a FAIL naming the step that writes it: the preview is not accepted on a partial run, and the fix is a step to run.
async function qaRow({ preview, schema, sizing, out, tools, env }) {
  const missing = [];
  const flags = [];
  if (existsSync(schema)) flags.push('--schema', schema); else missing.push(`no eds-schema/${basename(schema)} (run deploy Step 2b)`);
  if (existsSync(sizing)) flags.push('--sizing', sizing); else { flags.push('--no-cap'); missing.push('no sizing.json (run deployed-gate parity first)'); }
  const incomplete = missing.length ? `incomplete: ${missing.join('; ')}` : null;
  const r = await callTool('qa-gate', tools.qa, [preview.url, ...flags], env);
  writeFileSync(join(out, 'qa-gate.txt'), r.stdout);
  const summary = r.stdout.match(/^QA GATE: (?:PASS|FAIL) — (.+)$/m)?.[1];
  if (!counted(r) || !summary) {
    const said = firstLine(outputOf(r)) || `qa-gate exited ${exitOf(r)} without a QA GATE line`;
    return errorRow('qa-gate', exitOf(r), incomplete ? `${said}\n${incomplete}` : said);
  }
  const fails = r.stdout.split('\n').filter((l) => /^\s*✗ /.test(l)).map((l) => l.replace(/^\s*✗ /, '').trim());
  if (incomplete) return row('qa-gate', 'FAIL', incomplete, listed([`what it measured: ${summary}`, ...fails]));
  if (r.status === 0) return row('qa-gate', 'PASS', summary);
  return row('qa-gate', 'FAIL', summary, listed(fails));
}

// preview is the record of `deployed-gate preview`.
export async function runInherited({ dir, slug, preview, tools = null, env = process.env }) {
  const deployed = deployedDir(dir, slug);
  const out = join(deployed, 'inherited');
  const record = join(deployed, 'inherited.json');
  for (const stale of [record, out]) rmSync(stale, { recursive: true, force: true });

  for (const key of ['url', 'origin', 'path', 'plain']) {
    if (typeof preview?.[key] !== 'string' || !preview[key]) throw new UsageError(`${join(deployed, 'preview.json')} has no ${key}: run deployed-gate preview --page ${slug} again`);
  }
  const instruments = tools ? checkTools(tools) : deployTools();
  mkdirSync(out, { recursive: true });

  const run = {
    dir,
    slug,
    preview,
    out,
    tools: instruments,
    env: childEnv(env),
    schema: join(dir, 'eds-schema', `${slug}.json`),
    sizing: join(deployed, 'sizing.json'),
  };
  const rows = [await plainRow(run), await linksRow(run), await readabilityRow(run), await qaRow(run), ...BY_DEPLOY.map((check) => row(check, 'by deploy', 'by deploy'))];
  const verdict = verdictOf(rows);
  writeJson(record, { verdict, rows });
  return { verdict, exit: EXIT[verdict], rows };
}

// What a failing row says: ai-readability's score against its bar, any other row its value.
const failure = (r) => (r.check === 'ai-readability' ? `ai-readability ${r.value} < ${MIN_READABILITY}` : `${r.check}: ${r.value}`);

// The lines the CLI prints: a line for the checks that gave no verdict, the verdict line, one indented line per failing
// row (its findings below), and one line for deploy's own gates.
export const inheritedLines = (result) => stepLines('inherited', result, { failure, unrun: ['by deploy', 'n/a'] });
