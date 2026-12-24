#!/usr/bin/env node
/**
 * rollout/done-check.mjs — is the delivery complete? One verdict from the ledgers the run already
 * wrote, so "done" is computed once instead of re-derived by every reader.
 *
 * Usage: node stardust/scripts/rollout/done-check.mjs [--out stardust/rollout] [--ledger stardust/status.jsonl]
 *          [--live-host <host> | --offline] [--chrome stardust/chrome] [--state stardust/state.json]
 *          [--gates stardust/replica/gates] [--site-index stardust/site-index.json] [--track <name>] [--json]
 *   --out        rollout dir (default stardust/rollout): coverage/pages.json, optimize/findings.json, rollout.json
 *   --ledger     run-status ledger (default stardust/status.jsonl)
 *   --live-host  aem.live host or origin the delivered pages must answer 200 on (default rollout.json site.liveHost)
 *   --offline    skip the live probe; pages_not_live and source_url_404 are not checked and the verdict says so
 *   --track      a ledger track (replica's extend pass: x<N>): only that track's I-dashboard lines count, so an
 *                earlier pass's `end` never completes this one; a missing, blank or flag-shaped name exits 2
 *   --json       print { complete, gaps[], liveChecked } instead of one line per gap
 *
 * Gaps, one per line in this order; complete = none:
 *   pages_unfinished:N             coverage rows not yet verified (pending, content-pending, converting, deployed, stale)
 *   pages_failed:N: <paths>        rows failed, or whose published-origin gate (delivery.gate.pass) is false
 *   pages_not_live:N: <paths>      deployed or verified rows that do not answer 200 on the live host
 *   source_url_404:N: <paths>      reskin flow (state.json `flow`) only: the source's URL forms of a deployed or verified
 *                                  row (source.sourceUrl's path as the source wrote it, plus its `.html`-dropped form
 *                                  when the source used `.html`) that the live host answers with neither 200 nor a 3xx
 *                                  redirect (HEAD, not followed): a link or bookmark to the old URL 404s. Clear it with a
 *                                  `stardust/redirects.tsv` row (that form → the delivered path) wired into the redirects
 *                                  sheet. No slash variant the source did not write is probed (an EDS leaf 404s on `/a/`)
 *   live_probe_rate_limited:N: <paths> — …   the live host answered 429 to these paths and forms through every retry
 *                                  (lib/eds-fetch.mjs, 100 requests per second, STARDUST_EDS_RPS). They are not counted in
 *                                  pages_not_live or source_url_404. Nothing to republish: wait 10 minutes, then run again
 *   open_p1:N                      open or in-progress P1 findings in optimize/findings.json, source parity
 *                                  excluded — the optimize gate's own count
 *   header_parity:<why>            migration projects (state.json `flow`) only: the header contract
 *                                  (chrome/header-contract.json, chrome-explore of the source) was never recorded, or
 *                                  chrome/header-parity.json (chrome-compare) is missing, older than the contract,
 *                                  of the wrong profile (replica flow: replica; redesign, reskin: functional),
 *                                  short of a contract width, not run on the live host, or has undecided errors —
 *                                  `header_parity:3 — 2 owner, 1 no class: <key> (owner), …` when chrome-compare wrote a
 *                                  class beside one (its --help § Round cap) that chrome/header-decisions.json still
 *                                  holds: a class names who closes it, never closes it
 *   library_missing[:<why>]        pages were delivered but da-library.mjs has not written the site's block library to
 *                                  DA for them: <out>/library/published.json is absent (never run, or its last run
 *                                  stopped or failed), was published to another org/site than rollout.json site.da,
 *                                  or is stale — delivered pages it never read, or pages re-delivered (deployedAt)
 *                                  after it ran (lib.mjs libraryGap)
 *   site_index_missing[:stale]     pages were delivered but site-index.mjs has not indexed them
 *                                  (stardust/site-index.json), or it ran before the last page was (re-)delivered
 *   stale_eds:N: <w>px: <slugs>    block CSS or capture still stale at this width
 *   gate_failed:N: <w>px: <slugs>  a published recheck failed at this width
 *   rollout_incomplete             the last stardust:rollout I-dashboard ledger line (of --track, when given) is not
 *                                  an `end`
 *
 * Advisory, after the verdict line — never a gap, the verdict and the exit code do not read it:
 *   wide_report:N: <w>px — <slugs>   N pages the wide report (replica's gate-all.mjs --wide, <gates>/wide-<w>/summary.json)
 *                                  flags as over its threshold or off in height; --json: `advisories` [..]
 *   units_not_declared:N: <w>px — <slugs>   N pages of the published gate (gate-all.mjs, <gates>/all-<w>/summary.json)
 *                                  no repeated-unit family applies to: they passed without the repeated-unit check
 *                                  (stardust/replica/units.json); `(M with repeated modules recorded)` when the
 *                                  table says so. A page with no repeated unit stays listed: information, not a gap
 *
 * Exit: 0 complete · 1 gaps · 2 usage (no coverage/pages.json; no live host and no --offline; a STARDUST_EDS_RPS that is
 *   not a number above 0).
 */
import { readFileSync, readdirSync, existsSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readCoverage, readJSON, isSourceParity, publicUrl, scopeLine, libraryMarkerPath, libraryGap,
  loadSibling, gatePassChecker, coverageChecks, gateTargets, recordGate, gateRowVerdict,
  reconcileGates, edsFetcher, RATE_LIMITED,
} from './lib.mjs';

const UNFINISHED = new Set(['pending', 'content-pending', 'converting', 'deployed', 'stale']);
const DELIVERED = new Set(['deployed', 'verified']);
const LIST_MAX = 20;

const statusOf = (p) => (p.delivery && p.delivery.status) || 'pending';
const pathOf = (p) => p.path || `/${p.slug}`;
const listed = (paths) => (paths.length > LIST_MAX ? `${paths.slice(0, LIST_MAX).join(', ')}, … (+${paths.length - LIST_MAX})` : paths.join(', '));

/** The rows that should answer on the live host. */
// probed at the URL EDS serves (a folder index at `/a/`): `/a` 404s on a plain site (some add a 301; neither is 200)
export const deliveredPaths = (pages) => pages.filter((p) => DELIVERED.has(statusOf(p))).map(publicUrl);

/**
 * Is the rollout's final phase ended? The LAST I-dashboard line decides (a later `start` re-opens it); with a
 * track, only that track's lines are read — another pass's `end` never completes it.
 */
export function rolloutEnded(ledgerLines, track = null) {
  const want = track == null ? null : String(track).toLowerCase();
  const dash = ledgerLines.filter((l) => l && l.skill === 'stardust:rollout' && l.phase === 'I-dashboard' && (want == null || String(l.track || '').toLowerCase() === want));
  return dash.length > 0 && dash[dash.length - 1].event === 'end';
}

/** Open P1 findings the optimize gate counts: open or in-progress, severity P1, not source parity. */
export const openP1 = (findings) => findings.filter((f) => (f.status === 'open' || f.status === 'in-progress')
  && f.severity === 'P1' && !isSourceParity(f));

/**
 * The verdict. `notLive` is the list of delivered paths the live probe found missing, or null when the
 * probe did not run (offline).
 */
const hostOf = (u) => { try { return new URL(/^https?:/.test(u) ? u : `https://${u}`).host; } catch { return ''; } };

/** The header's gap, or null: a migration is not done while its header's behaviour is unproven (header-parity). */
export function headerGap({ flow = null, contract = null, parity = null, liveHost = null, decisions = [] }) {
  if (!flow) return null;
  const want = flow === 'replica' ? 'replica' : 'functional';
  if (!contract) return 'header_parity:no contract — the header contract was never recorded, so the header\'s behaviour was never compared: node stardust/scripts/diff/chrome-explore.mjs <source home> stardust/chrome/header-contract.json, then chrome-compare.mjs the live header against it';
  if (!parity) return `header_parity:unchecked: chrome-compare.mjs the live header against the contract --profile ${want} --json stardust/chrome/header-parity.json`;
  if (parity.source !== contract.url) return `header_parity:compared against ${parity.source}, not the contract (${contract.url})`;
  if (String(parity.at) < String(contract.at)) return 'header_parity:stale: the contract is newer than the comparison';
  if (parity.profile !== want) return `header_parity:profile ${parity.profile}; the ${flow} flow needs ${want}`;
  const short = Object.keys(contract.widths || {}).filter((w) => !(parity.widths || []).map(String).includes(w));
  if (short.length) return `header_parity:not compared at ${short.join(', ')}`;
  if (liveHost && hostOf(parity.build) !== hostOf(liveHost)) return `header_parity:compared on ${hostOf(parity.build)}, not the live host ${hostOf(liveHost)}`;
  const open = (parity.findings || []).filter((f) => f.severity === 'error' && !f.decided);
  if (!open.length) return null;
  // the classes chrome-compare wrote at its round cap: said with the gap, which stays a gap
  // … and only a class the decisions file still holds for that key, with a reason: a class written by hand into the verdict is none
  const held = (f) => decisions.some((d) => d && d.finding === f.key && d.class === f.classed.class && String(d.reason || '').trim());
  const cls = (f) => (f.classed && f.classed.class && held(f) ? f.classed.class : null);
  if (!open.some(cls)) return `header_parity:${open.length}: ${listed(open.map((f) => f.key))}`;
  const counts = [...new Set(open.map(cls).filter(Boolean))].map((c) => `${open.filter((f) => cls(f) === c).length} ${c}`);
  const none = open.filter((f) => !cls(f)).length;
  return `header_parity:${open.length} — ${[...counts, ...(none ? [`${none} no class`] : [])].join(', ')}: ${listed(open.map((f) => (cls(f) ? `${f.key} (${cls(f)})` : f.key)))}`;
}

/** `library` is the library gap (lib.mjs libraryGap) or null; it counts only once a page is delivered. */
/**
 * The site index's gap: null when nothing was delivered or site-index.json was written after the last delivery.
 * `index` = the parsed stardust/site-index.json (null when absent).
 */
export function siteIndexGap(index, pages = []) {
  const delivered = pages.filter((p) => DELIVERED.has(statusOf(p)));
  if (!delivered.length) return null;
  if (!index) return 'site_index_missing';
  const at = Date.parse(index._provenance && index._provenance.writtenAt);
  const last = Math.max(...delivered.map((p) => Date.parse((p.delivery && (p.delivery.verifiedAt || p.delivery.deployedAt)) || 0) || 0));
  return Number.isFinite(at) && at >= last ? null : 'site_index_missing:stale — re-run site-index.mjs';
}

/**
 * `sourceUrl404` is the list of source URL forms the live host does not answer (probeSourceForms), or null when not
 * probed. `rateLimited` is the paths and forms the host kept answering 429: their own gap, never not live or 404.
 */
export function doneGaps({ pages = [], findings = [], ledgerLines = [], notLive = null, sourceUrl404 = null, rateLimited = [], header = null, library = null, siteIndex = null, track = null }) {
  const gaps = [];
  const unfinished = pages.filter((p) => UNFINISHED.has(statusOf(p)) || p.delivery?.gate?.staleEds);
  if (unfinished.length) gaps.push(`pages_unfinished:${unfinished.length}`);
  const failed = pages.filter((p) => statusOf(p) === 'failed' || (p.delivery && p.delivery.gate && p.delivery.gate.pass === false));
  if (failed.length) gaps.push(`pages_failed:${failed.length}: ${listed(failed.map(pathOf))}`);
  if (notLive && notLive.length) gaps.push(`pages_not_live:${notLive.length}: ${listed(notLive)}`);
  if (sourceUrl404 && sourceUrl404.length) gaps.push(`source_url_404:${sourceUrl404.length}: ${listed(sourceUrl404)}`);
  if (rateLimited.length) gaps.push(`live_probe_rate_limited:${rateLimited.length}: ${listed(rateLimited)} — the live host answered 429: wait 10 minutes, then run done-check again (never republish for it)`);
  const p1 = openP1(findings);
  if (p1.length) gaps.push(`open_p1:${p1.length}`);
  if (header) gaps.push(header);
  if (library && deliveredPaths(pages).length) gaps.push(library);
  if (siteIndex) gaps.push(siteIndex);
  if (!rolloutEnded(ledgerLines, track)) gaps.push('rollout_incomplete');
  return { complete: gaps.length === 0, gaps, liveChecked: notLive !== null };
}

/**
 * The wide report's advisory lines, one per wide table that flags a page: `wide_report:N: <w>px — <slugs>`.
 * `tables` = the parsed <gates>/wide-<w>/summary.json files. Information for the operator: never a gap.
 */
export function wideAdvisories(tables = []) {
  const lines = [];
  for (const t of tables) {
    if (!t || !t._provenance || !t._provenance.wide) continue;
    const pages = t.wide && Array.isArray(t.wide.pages) ? t.wide.pages.map((p) => p.slug) : null;
    const n = pages ? pages.length : Number((t.totals || {}).overThreshold) || 0; // a table from before the flagged list: its count
    if (n) lines.push(`wide_report:${n}: ${t._provenance.breakpoint}px${pages ? ` — ${listed(pages)}` : ''}`);
  }
  return lines;
}
/**
 * The published gate's advisory lines, one per table with a page that took no repeated-unit check:
 * `units_not_declared:N: <w>px — <slugs>`. `tables` = the parsed <gates>/all-<w>/summary.json files; a table from
 * before the count (no `unitsDeclared` on its rows) gives no line. Never a gap.
 */
export function unitsAdvisories(tables = []) {
  const lines = [];
  for (const t of tables) {
    if (!t || !t._provenance || t._provenance.wide || !Array.isArray(t.rows)) continue;
    const rows = t.rows.filter((r) => r && r.unitsDeclared === 0);
    const recorded = rows.filter((r) => r.unitsRecorded > 0).length;
    if (rows.length) lines.push(`units_not_declared:${rows.length}: ${t._provenance.breakpoint}px — ${listed(rows.map((r) => r.slug))}${recorded ? ` (${recorded} with repeated modules recorded)` : ''}`);
  }
  return lines;
}

async function gateIssue(hit, page, check) {
  const { row, width, file } = hit;
  if (row.staleEds) return 'stale';
  if (!row.edsOrigin) return null;
  if (gateRowVerdict(row) === false) return 'failed';
  if (row.pct == null) return null;
  const reason = await check(row, width, file, row.firstPage && page);
  return reason ? 'stale' : null;
}

async function historyIssue(history, page, check) {
  let failure = null;
  for (const { stale, measured } of history.values()) {
    const issue = await gateIssue(stale || measured, page, check);
    if (issue === 'stale') return issue;
    if (issue) failure = issue;
  }
  return failure;
}

async function gateGaps(gates, pages, check, published) {
  const names = existsSync(gates) ? readdirSync(gates) : [];
  const widths = new Set(names.filter((n) => /^all-[0-9]+$/.test(n)).map((n) => n.slice(4)));
  const coverage = new Map();
  for (const page of pages) {
    const checks = coverageChecks(gateTargets(page));
    coverage.set(page, checks);
    for (const hit of checks) widths.add(hit.width);
  }
  if (!widths.size) return [];
  const { publishedRuns } = await loadSibling('replica', 'gate-evidence.mjs');
  const gaps = [];
  for (const width of widths) {
    const { targets } = published.get(width) || publishedRuns(gates, width);
    const issues = { stale: [], failed: [] };
    for (const [page, checks] of coverage) {
      const history = targets.get(page.slug) || new Map();
      for (const hit of checks) if (hit.width === width) recordGate(history, width, hit);
      const issue = await historyIssue(history, page, check);
      if (issue) issues[issue].push(page.slug);
    }
    const { stale, failed } = issues;
    const list = (items) => items.length + ': ' + width + 'px: ' + listed(items);
    if (stale.length) gaps.push('stale_eds:' + list(stale) + '. Use --recapture-eds');
    if (failed.length) gaps.push('gate_failed:' + list(failed));
  }
  return gaps;
}

/** The published-gate tables under a gates dir, by width (none when the dir or the table is absent). */
export function readGateTables(gates) {
  let names = [];
  try { names = readdirSync(gates).filter((n) => /^all-\d+$/.test(n)).sort((a, b) => Number(a.slice(4)) - Number(b.slice(4))); } catch { return []; }
  return names.map((n) => readJSON(join(gates, n, 'summary.json'))).filter(Boolean);
}
/** The wide tables under a gates dir (none when the dir or the report is absent). */
export function readWideTables(gates) {
  let names = [];
  try { names = readdirSync(gates).filter((n) => /^wide-\d+$/.test(n)).sort((a, b) => Number(a.slice(5)) - Number(b.slice(5))); } catch { return []; }
  return names.map((n) => readJSON(join(gates, n, 'summary.json'))).filter(Boolean);
}

/**
 * HEAD each path on the live host through the paced delivery-host fetch (`request`, lib/eds-fetch.mjs, built on
 * `fetchImpl` when not given). Returns { missing, rateLimited }, both in input order: the paths that do not answer
 * 200, and the paths the host kept answering 429 (never counted as missing).
 */
export async function probeLive(host, paths, { fetchImpl = fetch, request = edsFetcher({ fetchImpl }), concurrency = 8 } = {}) {
  const origin = /^https?:\/\//.test(host) ? host.replace(/\/$/, '') : `https://${host}`;
  const results = await headAll(origin, paths, { request, concurrency });
  return { missing: paths.filter((p) => results.get(p) !== 200 && results.get(p) !== RATE_LIMITED), rateLimited: paths.filter((p) => results.get(p) === RATE_LIMITED) };
}

/** HEAD each path, redirects not followed: path → its status, RATE_LIMITED, or 0 for a network error. */
async function headAll(origin, paths, { request, concurrency }) {
  const results = new Map();
  let next = 0;
  async function worker() {
    while (next < paths.length) {
      const path = paths[next]; next += 1;
      let got = 0;
      try { const res = await request(`${origin}${path}`, { method: 'HEAD', redirect: 'manual' }); got = res === RATE_LIMITED ? res : res.status; } catch { got = 0; }
      results.set(path, got);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, paths.length) }, worker));
  return results;
}

/**
 * The URL forms a row's source address is reached by: the source's path as written (`/a`, `/a/`, `/a.html`,
 * `/a/index.html`), then, when the source used `.html`, its `.html`-dropped form (`/a`, `/a/`). A slash variant the
 * source never wrote is not a form: an EDS leaf answers `/a/` with 404 by design.
 */
export function sourceUrlForms(page) {
  const raw = (page.source && page.source.sourceUrl) || pathOf(page);
  let path;
  try { path = new URL(raw, 'https://source.invalid').pathname; } catch { path = pathOf(page); }
  const dropped = path.replace(/\/index\.html?$/i, '/').replace(/\.html?$/i, '');
  return [...new Set([path, dropped])];
}

/**
 * HEAD every source URL form of the delivered rows on the live host. Returns { failing, rateLimited }: the forms
 * answering neither 200 nor 3xx, and the forms the host kept answering 429 (never counted as failing).
 * Reskin flow only (`flow`, state.json): any other flow returns null — not probed, so no gap.
 */
export async function probeSourceForms(host, pages, { flow = null, fetchImpl = fetch, request = edsFetcher({ fetchImpl }), concurrency = 8 } = {}) {
  if (flow !== 'reskin') return null;
  const origin = /^https?:\/\//.test(host) ? host.replace(/\/$/, '') : `https://${host}`;
  const paths = [...new Set(pages.filter((p) => DELIVERED.has(statusOf(p))).flatMap(sourceUrlForms))];
  const results = await headAll(origin, paths, { request, concurrency });
  const answered = (s) => s === RATE_LIMITED || s === 200 || (s >= 300 && s < 400);
  return { failing: paths.filter((p) => !answered(results.get(p))), rateLimited: paths.filter((p) => results.get(p) === RATE_LIMITED) };
}

export function readLedger(path) {
  if (!existsSync(path)) return [];
  return readFileSync(path, 'utf8').split('\n').filter((l) => l.trim()).map((l) => { try { return JSON.parse(l); } catch { return null; } });
}

async function main() {
  const argv = process.argv.slice(2);
  // --help prints this file's usage header, so an agent never reads the source to learn the flags.
  if (argv.includes('--help') || argv.includes('-h')) {
    const src = readFileSync(new URL(import.meta.url), 'utf8');
    const header = src.match(/\/\*\*[\s\S]*?\*\//);
    console.log(header ? header[0].replace(/^\/\*\*\s*|\s*\*\/$/g, '').replace(/^\s*\* ?/gm, '').trim() : 'no usage header');
    process.exit(0);
  }
  const arg = (name, fallback) => { const i = argv.indexOf(`--${name}`); return i !== -1 && argv[i + 1] && !argv[i + 1].startsWith('--') ? argv[i + 1] : fallback; };
  const OUT = arg('out', 'stardust/rollout');
  const LEDGER = arg('ledger', 'stardust/status.jsonl');
  const OFFLINE = argv.includes('--offline');
  const JSON_OUT = argv.includes('--json');
  // --track given without a usable name is a usage error, never the untracked verdict (an earlier pass's end)
  let TRACK = null;
  const ti = argv.indexOf('--track');
  if (ti !== -1) {
    // the ledger writer's grammar (ledger.mjs buildLine): trimmed, lower-cased, one token of letters, digits, dashes
    TRACK = typeof argv[ti + 1] === 'string' ? argv[ti + 1].trim().toLowerCase() : '';
    if (!/^[a-z][a-z0-9-]*$/.test(TRACK)) { console.error('rollout done-check: --track needs a track name as the ledger writes it (e.g. x1: letters, digits, dashes) — missing, blank or flag-shaped value.'); process.exit(2); }
  }

  const pagesDoc = readCoverage(join(OUT, 'coverage', 'pages.json'));
  if (!pagesDoc) { console.error(`rollout done-check: no ${join(OUT, 'coverage', 'pages.json')} — run inventory.mjs first.`); process.exit(2); }
  const config = readJSON(join(OUT, 'rollout.json'), {});
  const host = arg('live-host', config.site && config.site.liveHost);
  if (!OFFLINE && !host) { console.error('rollout done-check: need --live-host <host> (or rollout.json site.liveHost), or --offline.'); process.exit(2); }

  const pages = pagesDoc.pages || [];
  const findings = (readJSON(join(OUT, 'optimize', 'findings.json'), {}) || {}).findings || [];
  const state = arg('state', 'stardust/state.json');
  const flow = readJSON(state)?.flow || null;
  let request = null; // one pace for both probes: they ask the same host
  try { request = OFFLINE ? null : edsFetcher(); } catch (e) { console.error(`rollout done-check: ${e.message}`); process.exit(2); }
  const live = OFFLINE ? null : await probeLive(host, deliveredPaths(pages), { request });
  const forms = OFFLINE ? null : await probeSourceForms(host, pages, { flow, request });
  const notLive = live && live.missing;
  const sourceUrl404 = forms && forms.failing;
  const rateLimited = [...(live ? live.rateLimited : []), ...(forms ? forms.rateLimited : [])];
  const chrome = arg('chrome', 'stardust/chrome');
  const header = headerGap({ flow, contract: readJSON(join(chrome, 'header-contract.json')), parity: readJSON(join(chrome, 'header-parity.json')), liveHost: OFFLINE ? null : host, decisions: (readJSON(join(chrome, 'header-decisions.json'), {}) || {}).decisions || [] });
  // the coverage `path`s da-library recorded (it reads the same rows), not the probed public URLs, with when each was delivered
  const delivered = pages.filter((p) => DELIVERED.has(statusOf(p)) && p.path).map((p) => ({ path: p.path, deployedAt: p.delivery && p.delivery.deployedAt }));
  const library = libraryGap(readJSON(libraryMarkerPath(OUT)), { da: (config.site && config.site.da) || {}, delivered });
  const siteIndex = siteIndexGap(readJSON(arg('site-index', 'stardust/site-index.json')), pages);
  const GATES = arg('gates', 'stardust/replica/gates');
  const check = gatePassChecker(pages, state);
  const byWidth = await reconcileGates(pages, GATES, check);
  const verdict = doneGaps({
    pages, findings, ledgerLines: readLedger(LEDGER), notLive, sourceUrl404, rateLimited,
    header, library, siteIndex, track: TRACK,
  });
  verdict.gaps.push(...await gateGaps(GATES, pages, check, byWidth));
  verdict.complete = verdict.gaps.length === 0;
  const advisories = [...wideAdvisories(readWideTables(GATES)), ...unitsAdvisories(readGateTables(GATES))];

  if (JSON_OUT) console.log(JSON.stringify({ ...verdict, ...(config.scope ? { scope: config.scope } : {}), ...(advisories.length ? { advisories } : {}) }));
  else {
    for (const g of verdict.gaps) console.log(g);
    console.log(`${verdict.complete ? '✓ complete' : `✗ ${verdict.gaps.length} gap(s)`}${verdict.liveChecked ? '' : ' (live probe skipped: --offline)'}`);
    // "complete" is about the roster; a subset roster says so on the verdict
    if (config.scope) console.log(`scope: ${scopeLine(config.scope)}`);
    // advisory: the wide report's flagged pages, the pages gated without a unit check — printed for the operator, not a gap
    for (const a of advisories) console.log(a);
  }
  process.exit(verdict.complete ? 0 : 1);
}

const SELF = fileURLToPath(import.meta.url);
function safeRealpath(p) { try { return realpathSync(p); } catch { return p; } }
if (process.argv[1] && SELF === safeRealpath(process.argv[1])) main();
