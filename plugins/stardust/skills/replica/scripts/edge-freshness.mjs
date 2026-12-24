#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const HELP = `Usage: node edge-freshness.mjs <build-url>
       node edge-freshness.mjs --capture <gate-dir>    Verify build.png and hash the pair.
Check the block CSS for this delivered page on its AEM preview or live host.
Print the expected SHA-256 hashes by path, or null for a non-EDS URL.
GATE_EDGE_TIMEOUT bounds the wait in seconds (default 180). Exit 9: no verdict.`;

export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const contracts = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs']
  .map((p) => new URL(p, import.meta.url)).find((url) => existsSync(url));
if (!contracts) throw new Error('Copy the master scripts to stardust/scripts/stardust/');
const { linkedBlocks, widgetLinks, isProjectCss, isEdge, contentCandidates, coveragePath,
  findFile } = await import(contracts.href);

/** Include blocks that scripts build from links, not only explicit block tables. */
export function blockNames(html, root = '.') {
  const known = (name) => existsSync(join(root, 'blocks', name));
  const names = Array.from(
    html.matchAll(/<div\b[^>]*?\sclass\s*=\s*["']\s*([a-z0-9_-]+)/gi), (m) => m[1],
  );
  return names.concat(linkedBlocks(html, known));
}

/** Validate saved paths before opening files or contacting the edge. */
export function validCss(map, { observed = false } = {}) {
  if (!map || typeof map !== 'object' || Array.isArray(map)) return false;
  return Object.entries(map).every(([path, hash]) => {
    if (!isProjectCss(path)) return false;
    if (hash === null) return observed;
    return typeof hash === 'string' && /^[a-f0-9]{64}$/.test(hash);
  });
}

/** Check styles from the browser, even those that do not appear in the markup. */
export function cssIssue(map, root = '.') {
  if (!validCss(map, { observed: true })) return 'missing CSS capture proof';
  for (const [path, hash] of Object.entries(map)) {
    const file = join(root, path);
    const current = existsSync(file) ? sha256(readFileSync(file)) : null;
    if (current !== hash) {
      const label = path.startsWith('/blocks/') ? 'block ' + path.split('/')[2] : path;
      return label + ' changed';
    }
  }
  return null;
}

/** Find the delivered file. A folder URL and a leaf can both exist. */
export function deliveredFile(path, contentDir, migrated) {
  const key = path.replace(/\/$/, '').replace(/\.html$/, '');
  const names = contentCandidates(coveragePath(key), migrated || key + '.html');
  if (path.endsWith('/')) names.sort((a, b) =>
    Number(b.endsWith('/index.html')) - Number(a.endsWith('/index.html')));
  return findFile(contentDir, names);
}

/** Styles beside the widget code, distinct from the shared widget loader. */
export function widgetStyles(html, base) {
  return widgetLinks(html, { mount: 'any', base, dedupeBy: 'path' })
    .map(({ path }) => path.replace(/[.]html?$/i, '') + '.css').filter(isProjectCss);
}

function localStyles(paths, root = '.', includeMissing = false) {
  const styles = {};
  for (const path of paths) {
    if (!isProjectCss(path)) continue;
    const file = join(root, path);
    if (existsSync(file)) styles[path] = sha256(readFileSync(file));
    else if (includeMissing) styles[path] = null;
  }
  return styles;
}

/** Read the blocks the delivered document uses, not the template plan. */
export function expectedCss(url, { root = '.', contentDir = 'content' } = {}) {
  const { pathname } = new URL(url);
  const file = deliveredFile(pathname, resolve(root, contentDir));
  if (!file) throw new Error(`no delivered file in ${contentDir} for ${pathname}`);
  if (!existsSync(join(root, 'blocks'))) throw new Error('missing project blocks/ directory');
  const html = readFileSync(resolve(root, contentDir, file), 'utf8');
  const names = new Set([...blockNames(html, root), 'header', 'footer']);
  const paths = [...names].map((name) => '/blocks/' + name + '/' + name + '.css');
  return localStyles([...paths, ...widgetStyles(html, url)], root);
}

async function readEdge(url, expected, signal, fetchImpl) {
  const res = await fetchImpl(url, { redirect: 'manual', signal });
  if (expected === null || res.status !== 200) {
    await res.body?.cancel();
    if (expected === null) return res.status === 404 ? null : 'expected 404, got ' + res.status;
    return `HTTP ${res.status}`;
  }
  return sha256(Buffer.from(await res.arrayBuffer())) === expected ? null : 'CSS differs';
}

async function waitForCss(url, expected, { fetchImpl = fetch, pollMs = 3000, timeoutMs }) {
  const end = Date.now() + timeoutMs;
  let left = timeoutMs;
  let why;
  do {
    const signal = AbortSignal.timeout(Math.min(left, 10000));
    try {
      why = await readEdge(url, expected, signal, fetchImpl);
      if (!why) return;
    } catch (error) {
      why = error.message;
    }
    left = end - Date.now();
    if (left <= pollMs) break;
    await delay(pollMs);
    left = end - Date.now();
  } while (left > 0);
  throw new Error(`${url}: ${why}. Check the branch and Code Sync, then retry`);
}

/** The upper bound for the edge and browser checks, in milliseconds. */
export function cssTimeout(ms = Number(process.env.GATE_EDGE_TIMEOUT ?? 180) * 1000) {
  if (!Number.isSafeInteger(ms) || ms < 1 || ms > 180000) {
    throw new Error('GATE_EDGE_TIMEOUT must be positive and at most 180 seconds');
  }
  return ms;
}

/** Check each block once per host and job, even when pages share a block. */
export async function checkEdge(url, options = {}) {
  if (!isEdge(url)) return null;
  const { cache = new Map() } = options;
  const timeoutMs = cssTimeout(options.timeoutMs);
  const expected = expectedCss(url, options);
  // Preflight known paths, but do not require a new render to load obsolete sheets.
  const prior = localStyles(options.observed || [], options.root, true);
  await Promise.all(Object.entries({ ...prior, ...expected }).map(([path, hash]) => {
    const asset = new URL(url).origin + path;
    const key = `${asset}#${hash}`;
    if (!cache.has(key)) cache.set(key, waitForCss(asset, hash, { ...options, timeoutMs }));
    return cache.get(key);
  }));
  return expected;
}

async function checkResponse(request, path, expected, styles, root) {
  try {
    const response = await request.response();
    if (!response) return path;
    const file = join(root, path);
    if (!expected[path] && response.status() === 404 && !existsSync(file)) {
      // A JS-only block can gain a stylesheet after this capture.
      styles[path] = null;
      return null;
    }
    const hash = expected[path] ?? sha256(readFileSync(file));
    if (response.status() !== 200 || sha256(await response.body()) !== hash) return path;
    styles[path] = hash;
    return null;
  } catch (error) {
    return path + ': ' + error.message;
  }
}

/** Check pending requests before capture. A later stylesheet invalidates the whole stitch. */
export function watchCss(page, url, expected, { root = '.' } = {}) {
  const { origin } = new URL(url);
  const styles = {};
  const checks = [];
  let sealed = false;
  let late;
  const watch = (request) => {
    if (request.resourceType() !== 'stylesheet') return;
    const { origin: host, pathname } = new URL(request.url());
    if (host !== origin || !isProjectCss(pathname)) return;
    if (sealed) late = pathname;
    else checks.push(checkResponse(request, pathname, expected, styles, root));
  };
  page.on('request', watch);
  return {
    async ready() {
      // A stylesheet can start another request while its body loads.
      for (const check of checks) {
        const problem = await check;
        if (problem) throw new Error('STALE EDS: browser CSS differs at ' + origin + problem);
      }
      const missing = Object.keys(expected).find((path) => styles[path] !== expected[path]);
      if (missing) throw new Error('STALE EDS: browser did not load ' + origin + missing);
      sealed = true;
      return styles;
    },
    finish() {
      page.off('request', watch);
      if (late || !sealed || new URL(page.url()).origin !== origin) {
        throw new Error('STALE EDS: CSS changed during capture at ' + origin + (late || ''));
      }
    },
  };
}

/** Hash the full probe report without the run time, snapshot metadata or settling retries. */
export function probeDigest(report) {
  if (!report) return null;
  const incidental = ['_provenance', 'at', 'settlePasses', 'tier'];
  return sha256(JSON.stringify(report, (key, value) =>
    incidental.includes(key) ? undefined : value));
}

/** Verify the recorded build image before comparing this pair or reusing a result. */
export function capturePair(dir, imageHash, build = 'eds', source = 'origin') {
  const current = sha256(readFileSync(join(dir, build + '.png')));
  if (current !== imageHash) throw new Error('build PNG differs from the checked capture');
  const origin = sha256(readFileSync(join(dir, source + '.png')));
  return sha256(origin + current);
}

function main(args) {
  if (args.includes('--help') || args.includes('-h')) { console.log(HELP); return; }
  if (args.length === 2 && args[0] === '--capture') {
    const record = JSON.parse(readFileSync(join(args[1], 'build.capture.json'), 'utf8'));
    const problem = cssIssue(record.css);
    if (problem) throw new Error(problem);
    console.log(capturePair(args[1], record.imageHash, 'build', 'live'));
    return;
  }
  if (args.length !== 1) { console.error(HELP); process.exitCode = 125; return; }
  return checkEdge(args[0]).then((css) => console.log(JSON.stringify(css)));
}

if (process.argv[1] && existsSync(process.argv[1])
    && realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await main(process.argv.slice(2)); }
  catch (error) { console.error('STALE EDS: ' + error.message); process.exitCode = 9; }
}
