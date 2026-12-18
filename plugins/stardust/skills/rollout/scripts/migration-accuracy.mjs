#!/usr/bin/env node
/**
 * Audit source inventory against rollout routes and live HTTP. Write a versioned migration accuracy report.
 *
 * node migration-accuracy.mjs --inventory <file> --base <destination-origin>
 *   [--rollout <dir>] [--evidence <file>] [--out <file>]
 *
 * --rollout defaults to stardust/rollout; --out defaults to <rollout>/migration-accuracy.json.
 * Evidence JSON: { routes: { "<source URL>": { kind, path?, target?, reason?, critical? } },
 *   checks: { "<source URL>": { <facet>: { passed, total, evidence, criticalFailures? } } } }.
 * Route kinds: move (new destination path), redirect (optional destination path, required target path),
 * handoff (optional destination path, required external target URL), exclude (required reason).
 * Facets: content, links, visual, metadata. Checks apply to source/destination HTTP 200 HTML pairs only.
 * Record a check with its measured counts and evidence reference. Missing checks stay unassessed.
 * Exit 1 for a missing/broken route, failed critical check, or incomplete route audit; 2 for invalid input.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { publicUrl, readJSON, writeJSON } from './lib.mjs';

const weights = { routes: 35, content: 25, links: 20, visual: 15, metadata: 5 };
const facetNames = Object.keys(weights).filter((name) => name !== 'routes');
const redirect = (status) => [301, 302, 303, 307, 308].includes(status);
const html200 = (row) => row?.status === 200 && row.html === true && !row.error;
const round = (n) => Math.round(n * 100) / 100;

function identity(value, foldSlash = false) {
  const url = new URL(value);
  return `${url.origin}${foldSlash ? url.pathname.replace(/\/+$/, '') || '/' : url.pathname}${url.search}`;
}

function destinationPath(value, base) {
  const url = new URL(value, base);
  if (!value.startsWith('/') || url.origin !== base || url.hash) throw new Error(`expected a same-origin path: ${value}`);
  return url.href;
}

function validateChecks(checks) {
  for (const [name, check] of Object.entries(checks)) {
    if (!facetNames.includes(name) || !check || !Number.isSafeInteger(check.total) || check.total < 1
      || !Number.isSafeInteger(check.passed) || check.passed < 0 || check.passed > check.total
      || typeof check.evidence !== 'string' || !check.evidence.trim()
      || (check.criticalFailures !== undefined && (!Number.isSafeInteger(check.criticalFailures)
        || check.criticalFailures < 0 || check.criticalFailures > check.total - check.passed))) {
      throw new Error(`invalid ${name} check: supply passed, total, and an evidence reference`);
    }
  }
  return checks;
}

function liveVerdict(result) {
  if (result.error) return 'unverified';
  if (html200(result)) return 'reachable';
  if ([404, 410].includes(result.status)) return 'missing';
  if (redirect(result.status)) return 'unexpected-redirect';
  if (result.status === 200) return 'non-html';
  return 'unverified';
}

function score(rows, routeComplete) {
  const passed = rows.filter((r) => ['delivered', 'moved', 'redirected', 'handoff'].includes(r.status)).length;
  const expected = rows.filter((r) => r.expected).length;
  const unknown = rows.filter((r) => ['unverified', 'source-unverified'].includes(r.status)).length;
  const pairs = rows.filter((r) => r.comparable);
  const facets = { routes: { passed, expected, unknown, score: expected ? round(100 * passed / expected) : null } };
  for (const name of facetNames) {
    const checks = pairs.map((r) => r.checks[name]).filter(Boolean);
    const totals = checks.reduce((out, c) => ({ passed: out.passed + c.passed, total: out.total + c.total }), { passed: 0, total: 0 });
    // Equal page weight within each facet; a page with many checks cannot dominate the site.
    facets[name] = { ...totals, assessedPages: checks.length, eligiblePages: pairs.length,
      score: checks.length ? round(100 * checks.reduce((sum, c) => sum + c.passed / c.total, 0) / checks.length) : null };
  }
  const complete = routeComplete && !unknown && pairs.length > 0 && facetNames.every((name) => facets[name].assessedPages === pairs.length);
  return { weights, facets, overall: complete ? round(Object.entries(weights).reduce((sum, [name, weight]) => sum + facets[name].score * weight / 100, 0)) : null };
}

export async function auditMigration({ inventory, pages, base, evidence = {}, read }) {
  if (inventory.version !== 1 || !Array.isArray(inventory.pages)) throw new Error('expected a version 1 source inventory');
  const baseUrl = new URL(base);
  const origin = baseUrl.origin;
  if (!/^https?:\/\//.test(origin) || baseUrl.href !== `${origin}/`) throw new Error('--base must be an HTTP(S) origin');
  const sourceRows = new Map(inventory.pages.map((row) => [row.url, row]));
  for (const url of [...Object.keys(evidence.routes || {}), ...Object.keys(evidence.checks || {})]) {
    if (!sourceRows.has(url)) throw new Error(`evidence source URL missing from inventory: ${url}`);
  }
  const candidatePaths = new Map();
  const foldedPaths = new Map();
  const sourceCounts = new Map();
  for (const source of inventory.pages.filter(html200)) {
    const key = identity(source.url, true);
    sourceCounts.set(key, (sourceCounts.get(key) || 0) + 1);
  }
  for (const page of pages) {
    if (!page.source?.sourceUrl || ['fragment', 'index'].includes(page.delivery?.type || page.type)) continue;
    const sourceUrl = new URL(page.source.sourceUrl, inventory.origin);
    const path = publicUrl(page);
    const withQuery = path.includes('?') ? path : path + sourceUrl.search;
    for (const [map, key] of [[candidatePaths, identity(sourceUrl)], [foldedPaths, identity(sourceUrl, true)]]) {
      if (!map.has(key)) map.set(key, new Set());
      map.get(key).add(withQuery);
    }
  }
  const requests = new Map();
  function get(url) {
    if (!requests.has(url)) requests.set(url, read(url));
    return requests.get(url);
  }
  const rows = [];
  async function reconcile(source) {
    const sourceUrl = new URL(source.url);
    const rule = Object.hasOwn(evidence.routes || {}, source.url) ? evidence.routes[source.url] : null;
    const checks = validateChecks(Object.hasOwn(evidence.checks || {}, source.url) ? evidence.checks[source.url] : {});
    if (rule && !['move', 'redirect', 'handoff', 'exclude'].includes(rule.kind)) throw new Error(`invalid route kind for ${source.url}`);
    if (rule?.kind === 'exclude' && (typeof rule.reason !== 'string' || !rule.reason.trim())) throw new Error(`exclusion needs a reason: ${source.url}`);
    const row = { source, rule, status: 'source-unverified', expected: false, comparable: false, checks };
    if (rule?.kind === 'exclude') { row.status = 'excluded'; return row; }
    const explicitRedirect = rule?.kind === 'redirect' || rule?.kind === 'handoff';
    if (!html200(source)) {
      const visited = new Set([source.url]);
      let next = source;
      while (redirect(next?.status) && next.redirectTo && !visited.has(next.redirectTo)) {
        visited.add(next.redirectTo);
        next = sourceRows.get(next.redirectTo);
      }
      if (html200(next)) row.status = 'source-alias';
      else if (!source.error && ([404, 410].includes(source.status) || (source.status === 200 && source.html === false))) row.status = 'source-not-page';
      if (row.status !== 'source-alias' || !explicitRedirect) return row;
    }
    row.expected = true;
    const folded = identity(source.url, true);
    const paths = candidatePaths.get(identity(source.url)) || (sourceCounts.get(folded) === 1 ? foldedPaths.get(folded) : null);
    if (!rule && paths?.size > 1) { row.status = 'unverified'; row.reason = 'ambiguous rollout route'; return row; }
    const path = rule?.path ?? (rule ? null : paths?.values().next().value) ?? `${sourceUrl.pathname}${sourceUrl.search}`;
    if (rule?.kind === 'move' && !rule.path) throw new Error(`move needs a path: ${source.url}`);
    const destination = destinationPath(path, origin);
    row.destination = destination;
    row.response = await get(destination);
    const verdict = liveVerdict(row.response);
    if (explicitRedirect) {
      const handoff = rule.kind === 'handoff';
      const target = handoff ? new URL(rule.target) : new URL(destinationPath(rule.target, origin));
      if (handoff && (!/^https?:$/.test(target.protocol) || target.origin === origin || target.username || target.password)) {
        throw new Error(`handoff requires an external HTTP(S) URL: ${source.url}`);
      }
      let location;
      try { if (row.response.location) location = new URL(row.response.location, destination).href; } catch { /* malformed redirect */ }
      if (verdict === 'unexpected-redirect' && location === target.href && location !== destination) {
        if (handoff) row.status = 'handoff';
        else {
          row.finalResponse = await get(location);
          row.comparable = html200(source) && html200(row.finalResponse);
          row.status = html200(row.finalResponse) ? 'redirected' : liveVerdict(row.finalResponse);
        }
      } else row.status = verdict === 'reachable' ? 'missing-redirect' : verdict;
      return row;
    }
    row.comparable = verdict === 'reachable' && Boolean(rule || paths?.size);
    row.status = verdict !== 'reachable' ? verdict : !row.comparable ? 'unmapped' : rule?.kind === 'move' ? 'moved' : 'delivered';
    return row;
  }

  for (let i = 0; i < inventory.pages.length; i += 4) {
    rows.push(...await Promise.all(inventory.pages.slice(i, i + 4).map(reconcile)));
  }
  const counts = {};
  const problems = ['missing', 'unmapped', 'unexpected-redirect', 'missing-redirect', 'non-html'];
  const blocked = rows.some((r) => problems.includes(r.status) || (r.comparable && Object.values(r.checks).some((c) => c.criticalFailures))
    || (r.rule?.critical && !['delivered', 'moved', 'redirected', 'handoff'].includes(r.status)));
  const incomplete = !inventory.pages.some(html200) || inventory.frontier > 0 || inventory.sitemapFrontier > 0 || inventory.sitemapErrors?.length > 0
    || inventory.renderErrors?.length > 0 || rows.some((r) => ['unverified', 'source-unverified'].includes(r.status));
  for (const row of rows) counts[row.status] = (counts[row.status] || 0) + 1;
  return { version: 1, sourceOrigin: inventory.origin, destinationOrigin: origin,
    routeAudit: blocked ? 'blocked' : incomplete ? 'incomplete' : 'pass', auditIncomplete: Boolean(incomplete), counts,
    ...score(rows, !incomplete), rows };
}

async function main() {
  const argv = process.argv.slice(2);
  if (argv.includes('--help') || argv.includes('-h')) {
    console.log(readFileSync(new URL(import.meta.url), 'utf8').match(/\/\*\*([\s\S]*?)\*\//)[1].replace(/^\s*\* ?/gm, '').trim());
    return;
  }
  const options = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    if (!['--inventory', '--base', '--rollout', '--evidence', '--out'].includes(flag) || !argv[i + 1] || argv[i + 1].startsWith('--')) throw new Error(`invalid option: ${flag}`);
    options[flag.slice(2)] = argv[i + 1];
  }
  if (!options.inventory || !options.base) throw new Error('--inventory and --base are required');
  const rollout = options.rollout || 'stardust/rollout';
  const requiredJSON = (file) => JSON.parse(readFileSync(file, 'utf8'));
  const inventory = requiredJSON(options.inventory);
  const { pages } = requiredJSON(join(rollout, 'coverage', 'pages.json'));
  const evidence = options.evidence ? requiredJSON(options.evidence) : {};
  const read = async (url) => {
    try {
      const response = await fetch(url, { redirect: 'manual', signal: AbortSignal.timeout(10000) });
      const { status, headers } = response;
      await response.body?.cancel();
      const challenge = headers.get('cf-mitigated') === 'challenge' || headers.has('x-amzn-waf-action');
      return { status, html: /^(?:text\/html|application\/xhtml\+xml)\b/i.test(headers.get('content-type') || ''), location: headers.get('location'),
        ...(challenge ? { error: 'edge challenge' } : {}) };
    } catch (error) { return { status: null, error: error.message }; }
  };
  const audit = await auditMigration({ inventory, pages, base: options.base, evidence, read });
  audit.generatedAt = new Date().toISOString();
  audit.sourceInventoryAt = inventory.generatedAt || null;
  const out = options.out || join(rollout, 'migration-accuracy.json');
  writeJSON(out, audit);
  console.log(`migration accuracy: ${audit.routeAudit}; ${JSON.stringify(audit.counts)}; score ${audit.overall ?? 'unassessed'} → ${out}`);
  if (audit.routeAudit !== 'pass') process.exitCode = 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((error) => { console.error(`migration accuracy: ${error.message}`); process.exitCode = 2; });
}
