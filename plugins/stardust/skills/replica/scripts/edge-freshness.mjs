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

export const isEdge = (url) => /\.(?:aem|hlx)\.(?:page|live)$/i.test(new URL(url).hostname);
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
export const blockNames = (html) => Array.from(
  html.matchAll(/<div\b[^>]*?\sclass\s*=\s*["']\s*([a-z0-9_-]+)/gi), (m) => m[1],
);

/** Find the delivered file. A folder URL and a leaf can both exist. */
export function deliveredFile(path, contentDir, isFile = existsSync) {
  const rel = path.replace(/^\/+|\/+$/g, '').replace(/\.html$/, '') || 'index';
  const names = [`${rel}.html`, `${rel}/index.html`];
  if (path.endsWith('/') && rel !== 'index') names.reverse();
  return names.map((f) => join(contentDir, f)).find(isFile);
}

/** Read the blocks the delivered document uses, not the template plan. */
export function expectedCss(url, { root = '.', contentDir = 'content' } = {}) {
  const { pathname } = new URL(url);
  const file = deliveredFile(pathname, resolve(root, contentDir));
  if (!file) throw new Error(`no delivered file in ${contentDir} for ${pathname}`);
  if (!existsSync(join(root, 'blocks'))) throw new Error('missing project blocks/ directory');
  const names = new Set([...blockNames(readFileSync(file, 'utf8')), 'header', 'footer']);
  const expected = {};
  for (const name of names) {
    const path = `/blocks/${name}/${name}.css`;
    const css = join(root, path);
    if (existsSync(css)) expected[path] = sha256(readFileSync(css));
  }
  return expected;
}

async function readEdge(url, expected, signal, fetchImpl) {
  const res = await fetchImpl(url, { redirect: 'manual', signal });
  if (res.status !== 200) {
    await res.body?.cancel();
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

/** Check each block once per host and job, even when pages share a block. */
export async function checkEdge(url, options = {}) {
  if (!isEdge(url)) return null;
  const { cache = new Map() } = options;
  const timeoutMs = options.timeoutMs ?? Number(process.env.GATE_EDGE_TIMEOUT ?? 180) * 1000;
  if (!Number.isSafeInteger(timeoutMs) || timeoutMs < 1 || timeoutMs > 180000) {
    throw new Error('GATE_EDGE_TIMEOUT must be positive and at most 180 seconds');
  }
  const expected = expectedCss(url, options);
  await Promise.all(Object.entries(expected).map(([path, hash]) => {
    const asset = new URL(url).origin + path;
    const key = `${asset}#${hash}`;
    if (!cache.has(key)) cache.set(key, waitForCss(asset, hash, { ...options, timeoutMs }));
    return cache.get(key);
  }));
  return expected;
}

/** Only the responses from this build can prove which CSS the screenshot used. */
export function watchCss(page, url, expected) {
  const { origin } = new URL(url);
  const seen = new Set();
  const checks = [];
  const watch = (response) => {
    const asset = new URL(response.url());
    const path = asset.pathname;
    if (asset.origin !== origin || !Object.hasOwn(expected, path)) return;
    if (response.request().resourceType() !== 'stylesheet') return;
    seen.add(path);
    checks.push(response.body().then(
      (body) => response.status() === 200 && sha256(body) === expected[path] ? null : path,
      (error) => path + ': ' + error.message,
    ));
  };
  page.on('response', watch);
  return async () => {
    page.off('response', watch);
    const problem = (await Promise.all(checks)).find(Boolean);
    const missing = Object.keys(expected).find((path) => !seen.has(path));
    if (problem || missing || new URL(page.url()).origin !== origin) {
      throw new Error('STALE EDS: browser did not load the checked CSS from ' + origin
        + (problem || missing || ''));
    }
  };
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
