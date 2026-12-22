#!/usr/bin/env node
/**
 * rollout/seed-redirects.mjs — seed stardust/redirects.tsv from a spec's knowledge (stardust/spec/knowledge/) and the
 * crawl's redirects, so the redirects sheet carries every source URL that changes on EDS before the path-safety gate
 * adds its own rows.
 *
 *   node seed-redirects.mjs [--knowledge stardust/spec/knowledge] [--out stardust/redirects.tsv]
 *        [--coverage stardust/rollout/coverage/pages.json] [--dry-run]
 *
 * Rows (source path → delivered URL, eds-path.mjs):
 *   migration  every page whose delivered URL differs from its source path (`.html` dropped, segments sanitised)
 *   legacy     a redirect the source serves today, when its target is a page of the knowledge: the source path → that
 *              page (one hop on EDS instead of two)
 *   crawl      a redirect the crawl followed (stardust/state.json site.redirects and every run's crawl.redirects in
 *              stardust/current/_crawl-log.json, one row per source) whose every hop is a 301 or 308, when its target is
 *              a page (of the knowledge, else a state.json pages[] row): the source path → that page. A source the
 *              knowledge already has is kept.
 * The destination is the URL the page is served at: its coverage row's (found by source URL, else by path), else the
 * knowledge's eds_path, else migrate's rule. A folder index keeps its `/`.
 * A chain with a 302, 303 or 307 hop, a meta refresh or a script redirect is often temporary (a campaign), and a source
 * with a query would redirect the page at its path: neither is written, both are listed on stdout under "needs a
 * decision" (the source with its query, and why), for rollout's report. So is a redirect whose source is the URL another
 * page is or will be served at: the sheet wins over the page, so the row would hide it. Without spec knowledge the
 * crawl's rows are seeded alone.
 * Skipped and counted: external targets, targets that are not pages of the knowledge, loops. Rows already in the file
 * win (the path-safety gate's and the owner's decisions); comments and order are kept; new rows are appended under
 * one comment line. A source EDS never matches against the redirects sheet (a `:`, `%` or other character outside
 * `A-Za-z0-9._~/-`: the request 404s first, measured on a live site) goes to <out dir>/redirects-cdn.tsv instead:
 * a CDN rule's job. With rollout's coverage (default path, when present) a row is written only when its destination
 * is a delivered page (not pending, converting, or a failed first delivery) — a redirect into a page of a later wave
 * would 404; re-run the seed after each wave.
 * Exit 1 when there is nothing to seed from: no knowledge, no state.json site.redirects and no crawl log.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deliveredUrl, isFolderIndexFile, outputPathFor, pathKey, publicUrl, servedPath } from './lib.mjs'; // the path rules (lib/paths.mjs)
if (typeof outputPathFor !== 'function') { console.error('seed-redirects: contracts.mjs has no outputPathFor: the master skill\'s scripts dir is older than this script. Copy the master skill\'s scripts dir to stardust/scripts/stardust/ again (skills/stardust/SKILL.md § Setup).'); process.exit(1); }

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

const pathOf = (u) => { try { return new URL(u).pathname; } catch { return String(u || ''); } };
/** A source path the EDS redirects sheet can match. Pure. */
export const sheetMatchable = (src) => !/[^A-Za-z0-9._~/-]/.test(src);

/**
 * The crawl's redirect rows: state.json `site.redirects` and every run's `crawl.redirects` of the crawl log, one row per
 * source url, the log's latest run last (it wins). Both, because an extend pass's log holds only its own redirects at
 * `crawl`, and a state copy taken from it alone drops the earlier passes'. Pure.
 */
export function crawlRedirects(state, log) {
  const runs = [...(Array.isArray(log?.runs) ? log.runs : []), log || {}];
  const all = [...(Array.isArray(state?.site?.redirects) ? state.site.redirects : []), ...runs.flatMap((run) => (Array.isArray(run?.crawl?.redirects) ? run.crawl.redirects : []))];
  const bySource = new Map();
  for (const r of all) if (r?.url) bySource.set(r.url, r);
  return [...bySource.values()];
}

/**
 * The document a URL names on its host: path and query. A trailing slash does not count (`/about/`), except after a file
 * extension: migrate writes `/a.html` and `/a.html/` to two files. Pure.
 */
function documentKey(url) {
  let u;
  try { u = new URL(url, 'https://origin.invalid'); } catch { return String(url); }
  return u.pathname.replace(/(?<!\.[a-z0-9]+)\/$/i, '') + u.search;
}
/** Two URLs name the same document (documentKey) on the same host. Pure. */
export function sameDocument(a, b) {
  const host = (url) => new URL(url, 'https://origin.invalid').host;
  try { return host(a) === host(b) && documentKey(a) === documentKey(b); } catch { return false; }
}
/** Why a crawled redirect is not written but listed for a person, or null when it can be written. Pure. */
export function decisionWhy(r) {
  if (/\?./.test(String(r.url))) return 'source has a query';
  if (r.kind !== 'http') return `${r.kind} redirect`;
  const hops = Array.isArray(r.chain) && r.chain.length > 1 ? r.chain.slice(0, -1).map((h) => h.status) : [r.status];
  // every hop must be a 301 or 308: a hop with no status recorded proves nothing (findIndex: find would read it as none)
  const temporary = hops.findIndex((s) => ![301, 308].includes(s));
  if (temporary >= 0) return `${hops.map((s) => s ?? '?').join(' → ')}: ${hops[temporary] == null ? 'an unknown' : `a ${hops[temporary]}`} hop`;
  // the HTTP chain ends on one page and a script or refresh moves on to the target: that last move is no 301
  const end = Array.isArray(r.chain) && r.chain.length ? r.chain[r.chain.length - 1].url : null;
  if (end && r.target && !sameDocument(end, r.target)) return `${hops.join(' → ')} to ${pathOf(end)}, then a client redirect`;
  return null;
}
/**
 * The URL a page at `path` is served at when nothing delivered names it, by migrate's rule (lib/paths.mjs outputPathFor):
 * a folder index keeps its `/`, a `.html` / `.htm` page does not; null for a passthrough path (`/events.php`, a file
 * migrate never renders as a page). Pure.
 */
export function servedUrlOf(path, deliveredUrlFn = deliveredUrl) {
  const out = outputPathFor(String(path).split(/[?#]/)[0] || '/');
  // the URL of the file migrate writes (`docs/index/index.html` → /docs/index/), not of the path it was given
  return out.passthrough ? null : servedPath(deliveredUrlFn(`/${out.outputPath}`), { folderIndex: isFolderIndexFile(out.outputPath) });
}
/**
 * New [source, destination] rows from knowledge redirects and urls, then the crawl's redirects (`crawl`, with `pages` =
 * the lookup keys of state.json's pages, null = not checked), minus sources already present (by lookup key). Returns
 * { rows, cdn, counts, decisions }: `cdn` holds the rows whose source the sheet cannot match, `decisions` the redirects
 * a person decides on, each with its `why`. Coverage comes as `servedBySource` (documentKey of a page's source URL →
 * the URL it is served at, null when it is not delivered yet), `served` (delivered key → that URL), `delivered` (every
 * delivered key) and `pageUrls` (the URL of every page, delivered or not). Pure given the path functions.
 */
export function seedRows(redirects, urls, existingSources, { pathKey, deliveredUrl, crawl = [], pages = null, served = null, servedBySource = new Map(), pageUrls = null }, delivered = null) {
  const have = new Set([...existingSources].map(pathKey));
  const pageAt = new Map(); // a knowledge page's url, final_url or path (a migration row's source) → its row
  for (const u of urls) if (u.outcome === 'page' && u.eds_path) for (const k of [u.url, u.final_url, pathOf(u.url)].filter(Boolean)) pageAt.set(k, u);
  const counts = { migration: 0, legacy: 0, crawl: 0, present: 0, external: 0, 'not-a-page': 0, loop: 0, cdn: 0, 'later-wave': 0, decision: 0 };
  const rows = []; const cdn = []; const seen = new Set(); const decisions = [];
  // The URL coverage serves a target at: null when its page is not delivered yet, `fallback` when no row is that page.
  // The source URL names one row; a path can name two (/about.html and /about), so it is only the second choice.
  const servedAt = (target, fallback) => {
    if (!served) return fallback;
    const page = pageAt.get(target);
    const source = [target, page?.url, page?.final_url].filter(Boolean).map(documentKey).find((k) => servedBySource.has(k));
    if (source) return servedBySource.get(source);
    const path = [deliveredUrl(pathOf(target)), page?.eds_path].filter(Boolean).map(pathKey).find((k) => served.has(k));
    return served.get(path) ?? fallback;
  };
  // a knowledge page's eds_path. The file migrate writes for the page decides the `/`, when it writes one: the spec also
  // gives a `/` to a leaf with pages below it
  const edsUrlOf = (page) => {
    const migrated = servedUrlOf(pathOf(page.url));
    return migrated ? servedPath(page.eds_path.replace(/(.)\/$/, '$1'), { folderIndex: migrated.endsWith('/') }) : page.eds_path;
  };
  // every URL a page is or will be served at, in coverage or, without it, in the knowledge
  const taken = pageUrls || new Set([...pageAt.values()].map(edsUrlOf));
  const add = (src, dst, kind) => { // dst null: its page is not delivered yet
    const k = pathKey(src);
    if (have.has(k) || seen.has(k)) { counts.present += 1; return; }
    if (dst === null || (delivered && !delivered.has(pathKey(dst)))) { counts['later-wave'] += 1; return; }
    if (src === dst) return;
    if (taken.has(src)) { // the redirect wins over the page: a person decides
      if (!decisions.some((d) => d.url === src)) { decisions.push({ url: src, target: dst, why: `another page is served at ${src}: the row would hide it` }); counts.decision += 1; }
      return;
    }
    seen.add(k);
    if (!sheetMatchable(src)) { cdn.push([src, dst]); counts.cdn += 1; return; }
    rows.push([src, dst]); counts[kind] += 1;
  };
  for (const r of redirects) {
    if (r.kind === 'migration') add(r.src, servedAt(r.src, pageAt.has(r.src) ? edsUrlOf(pageAt.get(r.src)) : r.target), 'migration');
    else if (r.kind === 'legacy') {
      if (!r.target) counts.loop += 1;
      else if (r.external) counts.external += 1;
      else if (!pageAt.has(r.target)) counts['not-a-page'] += 1;
      else add(pathOf(r.src), servedAt(r.target, edsUrlOf(pageAt.get(r.target))), 'legacy');
    }
  }
  for (const r of crawl) {
    const src = pathOf(r.url);
    if (have.has(pathKey(src)) || seen.has(pathKey(src))) counts.present += 1;
    else if (r.external) counts.external += 1;
    // a query (the row would redirect the page at its path), a temporary hop or a client redirect: a person decides
    else if (decisionWhy(r)) { decisions.push({ ...r, why: decisionWhy(r) }); counts.decision += 1; }
    else if (servedAt(r.target) !== undefined) add(src, servedAt(r.target), 'crawl');
    else if (pages && !pageAt.has(r.target) && !pages.has(pathKey(pathOf(r.target)))) counts['not-a-page'] += 1;
    // no coverage row: the knowledge's URL; for a target the knowledge does not know, the URL migrate serves it at,
    // never a passthrough file it does not render
    else if (pageAt.has(r.target)) add(src, edsUrlOf(pageAt.get(r.target)), 'crawl');
    else if (!servedUrlOf(pathOf(r.target), deliveredUrl)) counts['not-a-page'] += 1;
    else add(src, servedUrlOf(pathOf(r.target), deliveredUrl), 'crawl');
  }
  return { rows, cdn, counts, decisions };
}

async function main() {
  if (argv.includes('--help') || argv.includes('-h')) { process.stdout.write(`${readFileSync(fileURLToPath(import.meta.url), 'utf8').split('*/')[0].replace(/^#!.*\n\/\*\*\n?/, '').replace(/^ \* ?/gm, '')}\n`); return; }
  const dir = arg('knowledge', join('stardust', 'spec', 'knowledge')); const out = arg('out', join('stardust', 'redirects.tsv'));
  const knowledge = existsSync(join(dir, 'redirects.jsonl'));
  const stateFile = join('stardust', 'state.json'); const logFile = join('stardust', 'current', '_crawl-log.json');
  const json = (f) => (existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null);
  const state = json(stateFile); const crawlLog = json(logFile);
  if (!knowledge && !Array.isArray(state?.site?.redirects) && !crawlLog) { console.error(`seed-redirects: nothing to seed from: ${join(dir, 'redirects.jsonl')}, ${stateFile} site.redirects and ${logFile} are all missing`); process.exit(1); }
  const crawl = crawlRedirects(state, crawlLog);
  const pages = Array.isArray(state?.pages) ? new Set(state.pages.flatMap((pg) => [pg.url, pg.finalUrl]).filter(Boolean).map((u) => pathKey(pathOf(u)))) : null;
  const jl = (f) => (existsSync(join(dir, f)) ? readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const existing = existsSync(out) ? readFileSync(out, 'utf8') : '';
  const sources = existing.split(/\r?\n/).map((l) => l.trim()).filter((l) => l && !l.startsWith('#')).map((l) => l.split(/\t+|\s{2,}/)[0]);
  const coverage = arg('coverage', join('stardust', 'rollout', 'coverage', 'pages.json'));
  // the delivered pages, by source URL and by path: every row but the ones not delivered yet. A stale page keeps its
  // delivered URL (coverage-model.md), and so does a failed one that was deployed before (the gate flipped it); a failed
  // first delivery is not live
  let delivered = null; let served = null; let servedBySource; let pageUrls = null;
  if (existsSync(coverage)) {
    const live = (d) => d && !['pending', 'content-pending', 'converting'].includes(d.status) && (d.status !== 'failed' || Boolean(d.deployedAt));
    const all = JSON.parse(readFileSync(coverage, 'utf8')).pages; const covered = all.filter((pg) => live(pg.delivery));
    // publicUrl keeps a folder index's `/` and the source's spelling (/About_Us); deliveredUrl makes it path-safe
    const urlOf = (pg) => deliveredUrl(publicUrl(pg));
    const bySource = (list, value) => list.filter((pg) => pg.source?.sourceUrl).map((pg) => [documentKey(pg.source.sourceUrl), value(pg)]);
    servedBySource = new Map([...bySource(all, () => null), ...bySource(covered, urlOf)]); // the last entry of a key wins
    pageUrls = new Set(all.map(urlOf)); // pages of a later wave too: a row stays in the file
    delivered = new Set(covered.map((pg) => pathKey(urlOf(pg))));
    // two pages under one key (/about.html and /about/) are served at two URLs: neither wins, migrate's rule decides
    served = new Map();
    for (const url of covered.map(urlOf)) { const k = pathKey(url); served.set(k, served.has(k) && served.get(k) !== url ? null : url); }
    for (const [k, v] of served) if (v === null) served.delete(k);
  }
  const { rows, cdn, counts, decisions } = seedRows(jl('redirects.jsonl'), jl('urls.jsonl'), sources, { pathKey, deliveredUrl, crawl, pages, served, servedBySource, pageUrls }, delivered);
  const cdnOut = join(dirname(out), 'redirects-cdn.tsv');
  const fromCrawl = [Array.isArray(state?.site?.redirects) && state.site.redirects.length && `${stateFile} site.redirects`, crawlLog && `${logFile} crawl.redirects`].filter(Boolean);
  const from = [knowledge && `${dir}/redirects.jsonl`, ...(crawl.length ? fromCrawl : [])].filter(Boolean).join(' and ') || 'nothing';
  const summary = `${rows.length} added (migration ${counts.migration}, legacy ${counts.legacy}, crawl ${counts.crawl}); kept ${counts.present} already present or repeated; skipped external ${counts.external}, not-a-page ${counts['not-a-page']}, loop ${counts.loop}${delivered ? `, later wave ${counts['later-wave']}` : ''}${counts.cdn ? `; ${counts.cdn} the sheet cannot match → ${cdnOut} (a CDN rule)` : ''}${counts.decision ? `; ${counts.decision} need a decision (below)` : ''}`;
  if (rows.length && !argv.includes('--dry-run')) {
    mkdirSync(dirname(out), { recursive: true });
    const head = existing && !existing.endsWith('\n') ? `${existing}\n` : existing;
    writeFileSync(out, `${head}# seeded from ${from} (${new Date().toISOString().slice(0, 10)})\n${rows.map(([s, d]) => `${s}\t${d}`).join('\n')}\n`);
  }
  if (cdn.length && !argv.includes('--dry-run')) writeFileSync(cdnOut, `# sources the EDS redirects sheet never matches (they 404 first): configure them at the CDN\n${cdn.map(([s, d]) => `${s}\t${d}`).join('\n')}\n`);
  console.log(`seed-redirects: ${summary}${argv.includes('--dry-run') ? ' [dry run]' : ` → ${out}`}`);
  if (decisions.length) {
    console.log(`needs a decision: ${decisions.length} redirect(s) not written. A permanent move of that exact source? Add the row to ${out}; a source with a query needs a CDN rule, never a row for its path:`);
    for (const r of decisions) { const u = new URL(r.url, state?.site?.originUrl || 'https://origin.invalid'); console.log(`  ${u.pathname}${u.search}\t${r.target}\t${r.why}`); }
  }
}

// Run as a CLI by real path: node resolves the entry's symlinks for import.meta.url, not for process.argv[1], so a
// symlinked checkout or temp dir (/tmp → /private/tmp) would otherwise make the CLI a silent no-op.
const isMainModule = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMainModule()) main().catch((e) => { console.error(e.message); process.exit(1); });
