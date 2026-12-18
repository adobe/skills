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
 *              page's delivered URL (one hop on EDS instead of two)
 *   crawl      a 301 or 308 the crawl followed (stardust/state.json site.redirects and every run's crawl.redirects in
 *              stardust/current/_crawl-log.json, one row per source), when its target is a page (of the knowledge, else a state.json
 *              pages[] row): the source path → that page's delivered URL. A source the knowledge already has is kept.
 * A crawled 302, 303, 307, meta refresh or script redirect is often temporary (a campaign), and a source with a query
 * would redirect the page at its path: neither is written, both are listed on stdout under "needs a decision", for
 * rollout's report. Without spec knowledge the crawl's rows are seeded alone.
 * Skipped and counted: external targets, targets that are not pages of the knowledge, loops. Rows already in the file
 * win (the path-safety gate's and the owner's decisions); comments and order are kept; new rows are appended under
 * one comment line. A source EDS never matches against the redirects sheet (a `:`, `%` or other character outside
 * `A-Za-z0-9._~/-`: the request 404s first, measured on a live site) goes to <out dir>/redirects-cdn.tsv instead:
 * a CDN rule's job. With rollout's coverage (default path, when present) a row is written only when its destination
 * is a delivered page — a redirect into a page of a later wave would 404; re-run the seed after each wave.
 * Exit 1 when there is nothing to seed from: no knowledge, no state.json site.redirects and no crawl log.
 */
import { existsSync, readFileSync, writeFileSync, mkdirSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { deliveredUrl, pathKey } from './lib.mjs'; // the delivered URL and the lookup key (lib/paths.mjs)

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf(`--${k}`); return i >= 0 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : d; };

const pathOf = (u) => { try { return new URL(u).pathname; } catch { return String(u || ''); } };
/** A source path the EDS redirects sheet can match (EDS lowercases incoming paths before lookup). Pure. */
export const sheetMatchable = (src) => !/[^a-z0-9._~/-]/.test(src);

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
 * New [source, destination] rows from knowledge redirects and urls, then the crawl's redirects (`crawl`, with `pages` =
 * the lookup keys of state.json's pages, null = not checked), minus sources already present (by lookup key). Returns
 * { rows, cdn, counts, decisions }: `cdn` holds the rows whose source the sheet cannot match, `decisions` the crawl's
 * temporary and client redirects nobody wrote. Pure given the path functions.
 */
export function seedRows(redirects, urls, existingSources, { pathKey, deliveredUrl, crawl = [], pages = null }, delivered = null) {
  const have = new Set([...existingSources].map(pathKey));
  const pageAt = new Map();
  for (const u of urls) if (u.outcome === 'page' && u.eds_path) { pageAt.set(u.url, u.eds_path); if (u.final_url) pageAt.set(u.final_url, u.eds_path); }
  const counts = { migration: 0, legacy: 0, crawl: 0, present: 0, external: 0, 'not-a-page': 0, loop: 0, cdn: 0, 'later-wave': 0, decision: 0 };
  const rows = []; const cdn = []; const seen = new Set(); const decisions = [];
  const add = (src, dst, kind) => {
    const k = pathKey(src);
    if (have.has(k) || seen.has(k)) { counts.present += 1; return; }
    if (delivered && !delivered.has(pathKey(dst))) { counts['later-wave'] += 1; return; }
    const sheetSrc = src.toLowerCase();
    if (sheetSrc === dst) return;
    seen.add(k);
    if (!sheetMatchable(sheetSrc)) { cdn.push([src, dst]); counts.cdn += 1; return; }
    rows.push([sheetSrc, dst]); counts[kind] += 1;
  };
  for (const r of redirects) {
    if (r.kind === 'migration') add(r.src, r.target, 'migration');
    else if (r.kind === 'legacy') {
      if (!r.target) counts.loop += 1;
      else if (r.external) counts.external += 1;
      else if (!pageAt.has(r.target)) counts['not-a-page'] += 1;
      else add(pathOf(r.src), pageAt.get(r.target), 'legacy');
    }
  }
  for (const r of crawl) {
    const src = pathOf(r.url);
    if (have.has(pathKey(src)) || seen.has(pathKey(src))) counts.present += 1;
    else if (r.external) counts.external += 1;
    // a source with a query: the row would redirect the page at its path, so a person decides (a CDN rule, or none)
    else if (r.kind !== 'http' || ![301, 308].includes(r.status) || /\?./.test(String(r.url))) { decisions.push(r); counts.decision += 1; }
    else if (pageAt.has(r.target)) add(src, pageAt.get(r.target), 'crawl');
    else if (pages && !pages.has(pathKey(pathOf(r.target)))) counts['not-a-page'] += 1;
    else add(src, deliveredUrl(pathOf(r.target)), 'crawl');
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
  // a delivered page by its delivered path, and by the knowledge row of its source URL (rollout records it)
  let delivered = null;
  if (existsSync(coverage)) {
    const covered = JSON.parse(readFileSync(coverage, 'utf8')).pages; const sources = new Set(covered.map((pg) => pg.source && pg.source.sourceUrl).filter(Boolean));
    delivered = new Set(covered.map((pg) => pathKey(pg.path || `/${pg.slug}`)));
    jl('urls.jsonl').forEach((u) => { if (u.eds_path && (sources.has(u.url) || sources.has(u.final_url))) delivered.add(pathKey(u.eds_path)); });
  }
  const { rows, cdn, counts, decisions } = seedRows(jl('redirects.jsonl'), jl('urls.jsonl'), sources, { pathKey, deliveredUrl, crawl, pages }, delivered);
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
    console.log(`needs a decision: ${decisions.length} temporary or client redirect(s) the crawl followed, not written (a permanent move? add the row to ${out}):`);
    for (const r of decisions) console.log(`  ${pathOf(r.url)}\t${r.target}\t${r.kind}${r.status ? ` ${r.status}` : ''}`);
  }
}

// Run as a CLI by real path: node resolves the entry's symlinks for import.meta.url, not for process.argv[1], so a
// symlinked checkout or temp dir (/tmp → /private/tmp) would otherwise make the CLI a silent no-op.
const isMainModule = () => { try { return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url)); } catch { return false; } };
if (isMainModule()) main().catch((e) => { console.error(e.message); process.exit(1); });
