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
 * Checks per page: reachable (HTTP 200 / file exists), body has no `about:error`
 * (#75 broken-image ingestion), every internal href="/…" resolves to a page
 * in coverage, or over HTTP to a document the host under test answers with itself (a shared
 * document, a redirect of the project that ends in one; each address is asked for once), and `delivery.gate.pass` is not false (the pixel table's verdict,
 * written by `update-coverage.mjs --gate` — #125).
 *
 * Usage: node skills/rollout/scripts/verify.mjs [--base <url> | --root <dir>] [--slug <s>] [--all] [--out <rolloutDir>]
 *   --out defaults to stardust/rollout
 *
 * Over HTTP the pages are fetched through the paced delivery-host fetch (skills/stardust/scripts/lib/eds-fetch.mjs,
 * STARDUST_EDS_RPS). A page the host keeps answering 429 is neither verified nor failed: its status stays as it was,
 * the summary counts it as rate-limited, and the run exits 3 (wait 10 minutes and run again; never republish for it).
 * ROLLOUT_EDS_BACKOFF_MS (a test hook) sets each of the four waits after a 429.
 *
 * Exit: 0 every checked page verified; 1 a page failed; 2 usage; 3 none failed, but the host rate-limited a page.
 *
 * Writes (under <out>/): coverage/pages.json (each checked page flipped to verified | failed),
 * coverage/templates.json (roll-up) and rollout.json (lastRun) when they exist. The per-page
 * result lines go to stdout.
 */
import { readFileSync, existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { readJSON, writeJSON, rollupTemplates, rollupConfig, publicUrl, edsFetcher, RATE_LIMITED } from './lib.mjs';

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
let request = null;
try {
  const backoff = Number(process.env.ROLLOUT_EDS_BACKOFF_MS) || 0;
  request = ROOT ? null : edsFetcher(backoff ? { backoffMs: Array(4).fill(backoff) } : {});
} catch (e) { console.error(`rollout verify: ${e.message}`); process.exit(2); }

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
    const res = await request(`${BASE}${publicUrl(p)}`);
    if (res === RATE_LIMITED) return { ok: false, rateLimited: true };
    const body = await res.text();
    if (!res.ok) return { ok: false, reason: `HTTP ${res.status}` };
    return { ok: true, body };
  } catch (e) { return { ok: false, reason: `fetch error: ${e.message}` }; }
}

// An address that is no page of the roster, over HTTP: does the host under test answer it with a document of its own? Redirects
// are followed one by one, on that host only: each address is asked for once in a run. → true | false | RATE_LIMITED
const HOPS = 5;
const asked = new Map();
function answers(path, hops = 0) {
  if (hops && knownPaths.has(norm(path))) return true; // a redirect to a page of the roster, which has a check of its own
  if (hops > HOPS) return false;
  if (!asked.has(path)) asked.set(path, ask(path));
  return asked.get(path).then((r) => (r.to ? answers(r.to, hops + 1) : r.is));
}
async function ask(path, again = false) {
  try {
    const url = new URL(path, BASE); const res = await request(url.href, { redirect: 'manual' });
    if (res === RATE_LIMITED) return { is: RATE_LIMITED };
    if (res.status >= 300 && res.status < 400) {
      await res.body?.cancel?.(); const to = res.headers.get('location') && new URL(res.headers.get('location'), url);
      return to && to.host === url.host && to.pathname !== url.pathname ? { to: to.pathname } : { is: false };
    }
    const body = await res.text(); const type = res.headers.get('content-type') || 'text/html';
    return { is: res.status === 200 && /html/i.test(type) && body.trim() !== '' };
  } catch { // no answer at all: once more before it counts, for the answer is kept for every page with this link
    if (again) return { is: false }; await new Promise((r) => { setTimeout(r, Number(process.env.ROLLOUT_EDS_BACKOFF_MS) || 2000); }); return ask(path, true);
  }
}

/** → { broken: [paths], limited: the host did not say whether one of them is there } */
async function checkLinks(body) {
  const broken = new Set(); let limited = false;
  for (const m of body.matchAll(/href="(\/[^"]*)"/g)) {
    const target = norm(m[1]);
    if (target.startsWith('//')) continue; // protocol-relative external
    if (/\.(css|js|png|jpe?g|gif|webp|avif|svg|ico|woff2?|xml|txt|json|pdf|mp4|webm|mov|zip|ics)$/i.test(target)) continue; // assets
    if (knownPaths.has(target) || broken.has(target)) continue;
    const is = ROOT ? false : await answers(m[1].split(/[?#]/)[0]);
    if (is === RATE_LIMITED) limited = true; else if (!is) broken.add(target);
  }
  return { broken: [...broken], limited };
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

// Typed render-truth: returns a failure reason, RATE_LIMITED (its links could not all be asked for) or null. Pages must render one
// <h1> and carry no about:error; fragments skip the <h1> rule; indexes must be
// valid JSON with rows. Link integrity applies to pages and fragments.
async function renderCheck(type, body) {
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
    if (h1 !== 1) return `page should render exactly one <h1>, found ${h1}`;
  }
  const { broken, limited } = await checkLinks(body);
  if (broken.length) return `broken internal links: ${broken.slice(0, 5).join(', ')}`;
  return limited ? RATE_LIMITED : null;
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
  const said = r.ok ? await renderCheck(type, r.body) : null;
  if (r.rateLimited || said === RATE_LIMITED) { results.push({ slug: p.slug, type, status: 'rate-limited', reason: 'HTTP 429' }); continue; } // the host, not the page
  let status = 'verified'; let reason = null;
  if (!r.ok) { status = 'failed'; reason = r.reason; }
  else { reason = said; if (reason) status = 'failed'; }
  // #125: a page the pixel table failed is not verified (update-coverage.mjs --gate wrote delivery.gate)
  if (status === 'verified' && p.delivery && p.delivery.gate && p.delivery.gate.pass === false) { status = 'failed'; reason = `gate: ${(p.delivery.gate.reasons || []).join('; ') || 'FAIL'}`; }
  p.delivery = p.delivery || {};
  p.delivery.status = status;
  if (status === 'verified') { p.delivery.verifiedAt = now; p.delivery.error = null; }
  else p.delivery.error = reason;
  results.push({ slug: p.slug, type, status, reason });
}

// persist + re-roll
pagesDoc.generatedAt = now;
writeJSON(pagesPath, pagesDoc);
const tDoc = readJSON(join(OUT, 'coverage', 'templates.json'));
const blocksDoc = readJSON(join(OUT, 'coverage', 'blocks.json'));
if (tDoc) { rollupTemplates(tDoc, pages); tDoc.generatedAt = now; writeJSON(join(OUT, 'coverage', 'templates.json'), tDoc); }
if (config && config.lastRun !== undefined) { rollupConfig(config, pages, blocksDoc && blocksDoc.blocks, now); writeJSON(join(OUT, 'rollout.json'), config); }

const ok = results.filter((r) => r.status === 'verified').length;
const bad = results.filter((r) => r.status === 'failed');
const limited = results.filter((r) => r.status === 'rate-limited');
const byType = results.reduce((a, r) => { a[r.type] = (a[r.type] || 0) + 1; return a; }, {});
console.log(`rollout verify (${ROOT ? `root:${ROOT}` : BASE})`);
console.log('='.repeat(60));
console.log(`Checked ${results.length} · ${ok} verified · ${bad.length} failed${limited.length ? ` · ${limited.length} rate-limited` : ''} · types: ${Object.entries(byType).map(([k, v]) => `${k}:${v}`).join(' ')}`);
for (const r of bad) console.log(`  ✗ ${r.slug} (${r.type}): ${r.reason}`);
if (limited.length) console.log(`  ${limited.length} page(s) not checked, status kept — the live host answered 429: wait 10 minutes, then run verify again (never republish for it): ${limited.slice(0, 20).map((r) => r.slug).join(', ')}${limited.length > 20 ? ', …' : ''}`);
if (!target.length) console.log('Nothing to verify (no deployed pages). Deliver pages first, or pass --all.');
process.exit(bad.length ? 1 : limited.length ? 3 : 0);
