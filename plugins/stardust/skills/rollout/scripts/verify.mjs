#!/usr/bin/env node
/**
 * rollout/verify.mjs — full-site verification (Phase 2).
 *
 * For every delivered page, confirm it actually renders and that its internal
 * links resolve to known delivered paths. Flips each page to `verified` or
 * `failed` in the coverage ledger (re-deriving roll-ups), so the "what's missing"
 * report reflects reality, not just "we pushed it".
 *
 * Two modes:
 *   --base <url>     fetch <base><path> over HTTP (uses rollout.json liveHost if omitted)
 *   --root <dir>     offline: resolve <path> to a file under <dir> (for the migrated
 *                    tree or a local export) — checks existence + content
 *
 * Checks per page: reachable (HTTP 200 / file exists), exactly one <h1> (a reskin page: its source's count, from
 * <stardust>/reskin/content-model/<slug>/content-model.json), body has no `about:error`
 * (#75 broken-image ingestion), every internal href="/…" resolves to a page
 * in coverage, and `delivery.gate.pass` is not false (the pixel table's verdict,
 * written by `update-coverage.mjs --gate` — #125). A reskin project (<out>/../reskin/donor-modules.md)
 * verifies no page while a donor module is not built (reskin vocabulary-check.mjs over the project root,
 * the parent of the stardust dir), and no page whose saved source page (source.currentStatePath, as .html) has a
 * link or heading — hidden menus and the breadcrumb included — that is missing from the delivered page, nav and
 * footer and not waived with a reason in <out>/completeness-waivers.json ([{text, reason, slug?}]). The misses
 * go to <out>/completeness/<slug>.json. --base renders the page in a browser; --root reads the files.
 *
 * Usage: node skills/rollout/scripts/verify.mjs [--base <url> | --root <dir>] [--slug <s>] [--all] [--out <rolloutDir>]
 *   --out defaults to stardust/rollout
 *
 * Writes (under <out>/): coverage/pages.json (each checked page flipped to verified | failed),
 * coverage/templates.json (roll-up) and rollout.json (lastRun) when they exist. The per-page
 * result lines go to stdout.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { readJSON, writeJSON, rollupTemplates, rollupConfig, publicUrl, sourceItems, missingItems, htmlText } from './lib.mjs';

// --help prints this file's usage header, so an agent never reads the source to learn the flags.
if (process.argv.includes('--help') || process.argv.includes('-h')) {
  const src = readFileSync(new URL(import.meta.url), 'utf8');
  const header = src.match(/\/\*\*[\s\S]*?\*\//);
  console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
  process.exit(0);
}

function arg(name, fallback) { const i = process.argv.indexOf(`--${name}`); return i !== -1 && process.argv[i + 1] ? process.argv[i + 1] : fallback; }
const OUT = arg('out', 'stardust/rollout');
const ROOT = arg('root', null);
const onlySlug = arg('slug', null);
const ALL = process.argv.includes('--all');

const pagesPath = join(OUT, 'coverage', 'pages.json');
const config = readJSON(join(OUT, 'rollout.json'), {});
const pagesDoc = readJSON(pagesPath);
if (!pagesDoc) { console.error('rollout verify: run inventory.mjs first.'); process.exit(1); }
const pages = pagesDoc.pages || [];
const BASE = arg('base', (config.site && config.site.liveHost) ? `https://${config.site.liveHost}` : null);

if (!ROOT && !BASE) { console.error('rollout verify: need --base <url> or --root <dir> (or set site.liveHost).'); process.exit(2); }

const knownPaths = new Set(pages.map((p) => (p.path || '/').replace(/\/$/, '') || '/'));
const norm = (p) => (p.split(/[?#]/)[0].replace(/\/$/, '') || '/');

function resolveLocal(p) {
  // map a delivered extensionless path to a file under ROOT (migrated tree shape)
  const candidates = p === '/'
    ? ['index.html']
    : [`${p.slice(1)}.html`, `${p.slice(1)}/index.html`, p.slice(1)];
  for (const c of candidates) { const f = join(ROOT, c); if (existsSync(f) && statSync(f).isFile()) return f; }
  return null;
}

async function fetchPage(p) {
  if (ROOT) {
    const f = resolveLocal(p.path);
    if (!f) return { ok: false, reason: `not found under ${ROOT}` };
    return { ok: true, body: readFileSync(f, 'utf8') };
  }
  try {
    const res = await fetch(`${BASE}${publicUrl(p)}`);
    const body = await res.text();
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    return { ok: true, body };
  } catch (e) { return { ok: false, reason: `fetch error: ${e.message}` }; }
}

function checkLinks(body) {
  const broken = [];
  for (const m of body.matchAll(/href="(\/[^"]*)"/g)) {
    const target = norm(m[1]);
    if (target.startsWith('//')) continue; // protocol-relative external
    if (/\.(css|js|png|jpe?g|gif|webp|avif|svg|ico|woff2?|xml|txt|json|pdf|mp4|webm|mov|zip)$/i.test(target)) continue; // assets
    if (!knownPaths.has(target)) broken.push(target);
  }
  return [...new Set(broken)];
}

// Artifact type drives what "renders correctly" means — a fragment has no <h1>,
// an index is JSON not a page. A one-size <h1> check false-fails fragments.
function artifactType(p) {
  const t = (p.delivery && p.delivery.type) || p.type;
  if (t) return t; // explicit wins
  const s = (p.path || '').toLowerCase();
  // anchor to top-level /nav,/footer or a /fragments/ path so a content page
  // named e.g. /about/nav is not mistyped out of the page render checks.
  if (/^\/(nav|footer)$/.test(s) || /\/fragments?\//.test(s)) return 'fragment';
  if (/query-index(\.json)?$/.test(s) || /\.json$/.test(s)) return 'index';
  return 'page';
}

// A reskin page keeps its source's <h1> count (its content model's h1 headings, as delivery-lint --h1 and reskin
// inherited.mjs read it); any other page, or one without a readable model, must render exactly one.
function h1Want(p) {
  const model = join(STARDUST, 'reskin', 'content-model', p.slug || '', 'content-model.json');
  if (!RESKIN || !existsSync(model)) return 1;
  try {
    const m = JSON.parse(readFileSync(model, 'utf8'));
    return (m.sections || []).flatMap((s) => s.headings || []).filter((h) => String(h?.level).toLowerCase() === 'h1').length;
  } catch { return 1; }
}

// Typed render-truth: returns a failure reason or null. Pages must render h1Want <h1>s
// and carry no about:error; fragments skip the <h1> rule; indexes must be
// valid JSON with rows. Link integrity applies to pages and fragments.
function renderCheck(type, body, want = 1) {
  if (type === 'index') {
    // a valid index with zero rows is a legitimate state (nothing published yet),
    // not a failure — only malformed JSON or a missing data[] array fails.
    try { const j = JSON.parse(body); if (!Array.isArray(j.data)) return 'index missing data[] array'; }
    catch { return 'index is not valid JSON'; }
    return null;
  }
  if (/about:error/.test(body)) return 'about:error in body (#75 broken image)';
  if (type === 'page') {
    const h1 = (body.match(/<h1[\s>]/gi) || []).length;
    if (h1 !== want) return want === 1 ? `page should render exactly one <h1>, found ${h1}` : `page should render ${want} <h1> (the source's count), found ${h1}`;
  }
  const broken = checkLinks(body);
  if (broken.length) return `broken internal links: ${broken.slice(0, 5).join(', ')}`;
  return null;
}

// Reskin: the whole donor vocabulary is built before any page counts as verified (skills/reskin/reference/vocabulary.md).
async function vocabularyGap() {
  const stardust = dirname(resolve(OUT));
  const modules = join(stardust, 'reskin', 'donor-modules.md');
  if (!existsSync(modules)) return null;
  const script = ['../../reskin/scripts/vocabulary-check.mjs', '../reskin/vocabulary-check.mjs']
    .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
  if (!script) return 'vocabulary-check.mjs not found (looked in ../../reskin/scripts/ and ../reskin/): copy the reskin scripts to stardust/scripts/reskin/';
  const v = await import(script.href);
  const project = dirname(stardust);
  const read = (p) => { const f = join(project, p); return existsSync(f) ? readFileSync(f, 'utf8') : null; };
  const rows = v.checkVocabulary(v.parseModulesMd(readFileSync(modules, 'utf8')), read, { blocks: v.projectBlocks(project), files: v.projectFiles(project) });
  const bad = rows.filter((r) => r.verdict === 'FAIL');
  if (!rows.length) return `${modules} has no module table`;
  return bad.length ? `${bad.length} donor module(s) not built: ${bad.map((r) => r.id).join(', ')} — vocabulary-check.mjs names why` : null;
}
const vocabGap = await vocabularyGap();

// Reskin: every link and heading of the saved source page (hidden menus and the breadcrumb included) reaches the
// delivered page, nav and footer, or is waived with a reason in <out>/completeness-waivers.json. Misses go to
// <out>/completeness/<slug>.json. --base renders the page (the nav, footer and breadcrumb arrive by script).
const STARDUST = dirname(resolve(OUT));
const RESKIN = existsSync(join(STARDUST, 'reskin', 'donor-modules.md'));
const waiverFile = join(OUT, 'completeness-waivers.json');
const waivers = readJSON(waiverFile, []);
let browser = null;
async function deliveredText(p, body) {
  if (ROOT) {
    const seg = (p.path || '/').split('/').filter(Boolean)[0];
    const chrome = ['nav', 'footer'].flatMap((n) => [seg ? `/${seg}/${n}` : null, `/${n}`]).filter(Boolean)
      .map(resolveLocal).filter(Boolean).map((f) => readFileSync(f, 'utf8'));
    return htmlText([body, ...chrome].join(' '));
  }
  if (!browser) {
    const front = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs'].map((u) => new URL(u, import.meta.url)).find((u) => existsSync(u));
    if (!front) throw new Error('browser.mjs not found (looked in ../../stardust/scripts/ and ../stardust/)');
    const { openBrowser, newPage, goto } = await import(front.href);
    browser = { newPage, goto, open: await openBrowser({ mode: 'plain' }) };
  }
  const { newPage, goto } = browser;
  const page = await newPage(browser.open);
  try {
    await goto(page, `${BASE}${publicUrl(p)}`, { waitUntil: 'load', timeout: 60000 });
    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.waitForTimeout(3000);
    return await page.evaluate(() => {
      const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT); const parts = [];
      while (w.nextNode()) if (!w.currentNode.parentElement.closest('script,style,noscript,template')) parts.push(w.currentNode.nodeValue);
      return parts.join(' ');
    });
  } finally { await page.close(); }
}
async function completenessGap(p, body) {
  if (!RESKIN || artifactType(p) !== 'page') return null;
  const state = (p.source && p.source.currentStatePath) || `stardust/current/pages/${p.slug}.json`;
  const snap = join(dirname(STARDUST), state.replace(/\.json$/, '.html'));
  if (!existsSync(snap)) return null;
  let text;
  try { text = await deliveredText(p, body); } catch (e) { return `completeness: could not read the delivered page (${e.message})`; }
  const { missing, waived } = missingItems(sourceItems(readFileSync(snap, 'utf8')), text, waivers, p.slug);
  const out = join(OUT, 'completeness', `${p.slug}.json`);
  writeJSON(out, { slug: p.slug, source: state, missing, waived });
  if (!missing.length) return null;
  const eg = missing.slice(0, 4).map((m) => `"${m.text.slice(0, 40)}"`).join(', ');
  return `completeness: ${missing.length} source link(s)/heading(s) missing (${eg}…): add each to the page, nav or footer document as the source places it (${out}), redeploy, re-run verify; waive one only with a reason in ${waiverFile}`;
}

const target = pages.filter((p) => {
  if (onlySlug) return p.slug === onlySlug;
  if (ALL) return true;
  return ['deployed', 'verified'].includes(p.delivery && p.delivery.status);
});

const now = new Date().toISOString();
const results = [];
for (const p of target) {
  const r = await fetchPage(p);
  const type = artifactType(p);
  let status = 'verified'; let reason = null;
  if (!r.ok) { status = 'failed'; reason = r.reason; }
  else { reason = renderCheck(type, r.body, h1Want(p)); if (reason) status = 'failed'; }
  // #125: a page the pixel table failed is not verified (update-coverage.mjs --gate wrote delivery.gate)
  if (status === 'verified' && p.delivery && p.delivery.gate && p.delivery.gate.pass === false) { status = 'failed'; reason = `gate: ${(p.delivery.gate.reasons || []).join('; ') || 'FAIL'}`; }
  if (status === 'verified' && vocabGap) { status = 'failed'; reason = `vocabulary: ${vocabGap}`; }
  if (r.ok) { const gap = await completenessGap(p, r.body); if (gap) { reason = status === 'failed' ? `${reason}; ${gap}` : gap; status = 'failed'; } }
  p.delivery = p.delivery || {};
  p.delivery.status = status;
  if (status === 'verified') { p.delivery.verifiedAt = now; p.delivery.error = null; }
  else p.delivery.error = reason;
  results.push({ slug: p.slug, type, status, reason });
}

if (browser) await browser.open.close();

// persist + re-roll
pagesDoc.generatedAt = now;
writeJSON(pagesPath, pagesDoc);
const tDoc = readJSON(join(OUT, 'coverage', 'templates.json'));
const blocksDoc = readJSON(join(OUT, 'coverage', 'blocks.json'));
if (tDoc) { rollupTemplates(tDoc, pages); tDoc.generatedAt = now; writeJSON(join(OUT, 'coverage', 'templates.json'), tDoc); }
if (config && config.lastRun !== undefined) { rollupConfig(config, pages, blocksDoc && blocksDoc.blocks, now); writeJSON(join(OUT, 'rollout.json'), config); }

const ok = results.filter((r) => r.status === 'verified').length;
const bad = results.filter((r) => r.status === 'failed');
const byType = results.reduce((a, r) => { a[r.type] = (a[r.type] || 0) + 1; return a; }, {});
console.log(`rollout verify (${ROOT ? `root:${ROOT}` : BASE})`);
console.log('='.repeat(60));
console.log(`Checked ${results.length} · ${ok} verified · ${bad.length} failed · types: ${Object.entries(byType).map(([k, v]) => `${k}:${v}`).join(' ')}`);
if (vocabGap) console.log(`Vocabulary not built, no page verified: ${vocabGap}`);
for (const r of bad) console.log(`  ✗ ${r.slug} (${r.type}): ${r.reason}`);
if (!target.length) console.log('Nothing to verify (no deployed pages). Deliver pages first, or pass --all.');
process.exit(bad.length ? 1 : 0);
