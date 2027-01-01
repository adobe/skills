/**
 * skills/dynamics/scripts/lib.mjs — shared helpers for the dynamics instruments
 * (detect, plan, check, snapshot, sync). Standalone dev tooling: no site-specific
 * values live here; everything a site contributes arrives as arguments or files.
 */
/* eslint-disable import/no-extraneous-dependencies, no-await-in-loop, no-restricted-syntax */
import { createHash } from 'node:crypto';
import { readFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

export const HERE = dirname(fileURLToPath(import.meta.url));

/* --------------------------------------------------------------- args --- */
export function arg(name, fallback = null) {
  const i = process.argv.indexOf(`--${name}`);
  if (i < 0) return fallback;
  const v = process.argv[i + 1];
  return v === undefined || v.startsWith('--') ? true : v;
}
export function flag(name) { return process.argv.includes(`--${name}`); }
export function list(v) { return String(v || '').split(',').map((s) => s.trim()).filter(Boolean); }

/* ---------------------------------------------------------------- io ---- */
export function readJSON(file, fallback) {
  if (!existsSync(file)) { if (fallback !== undefined) return fallback; throw new Error(`missing ${file}`); }
  return JSON.parse(readFileSync(file, 'utf8'));
}
export function writeJSON(file, obj) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, `${JSON.stringify(obj, null, 1)}\n`); }
export function writeText(file, text) { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text.endsWith('\n') ? text : `${text}\n`); }
export function provenance(script, extra = {}) {
  return { writtenBy: `stardust:dynamics ${script}`, writtenAt: new Date().toISOString(), ...extra };
}
/** What a replay used: the documents, the code and the list of checks as they are here. The same digest = its report still says how the site is. `leftOut` is
 * for the reader and no check uses it: a reason written at the end does not ask for another replay. */
export function buildDigest(parity = 'stardust/dynamics/parity.json', roots = ['content', 'blocks', 'scripts', 'styles', 'fonts', 'icons', 'head.html', 'helix-query.yaml', 'stardust/martech-contract.json']) {
  const h = createHash('sha256'); const add = (f) => { if (!existsSync(f)) return; if (statSync(f).isDirectory()) readdirSync(f).sort().forEach((x) => add(join(f, x))); else h.update(`${f}\0`).update(readFileSync(f)).update('\0'); };
  roots.forEach(add); let checks = null; try { const { leftOut, ...rest } = JSON.parse(readFileSync(parity, 'utf8')); checks = JSON.stringify(rest); } catch { /* not there, or not readable: as it is */ }
  if (checks) h.update(`${parity}\0`).update(checks).update('\0'); else add(parity); return h.digest('hex').slice(0, 16);
}

/* ------------------------------------------------------------- browser --- */
// The browser front door (stardust/scripts/browser.mjs), resolved once. Pure instruments (plan, martech) never
// need it; a browser step that cannot find it stops with the copy instruction.
const BROWSER = ['../../stardust/scripts/browser.mjs', '../stardust/browser.mjs', './stardust/browser.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
function frontDoor() {
  if (!BROWSER) throw Object.assign(new Error('dynamics/lib.mjs: browser.mjs not found (looked in ../../stardust/scripts/, ../stardust/ and ./stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).'), { code: 'FRONT_DOOR_MISSING' });
  return import(BROWSER.href);
}
const SETUP_ERRORS = ['FRONT_DOOR_MISSING', 'PLAYWRIGHT_MISSING', 'PLAYWRIGHT_BROKEN'];
/** CLI boundary: a missing front door or Playwright is a setup error. One line, exit 2 (in dynamics-check exit 1 is a failed check); any other error passes on. */
export function stopOnSetupError(error) {
  if (!SETUP_ERRORS.includes(error?.code)) throw error;
  console.error(error.message);
  process.exit(2);
}
const viaFrontDoor = (name) => async (...args) => (await frontDoor())[name](...args);
export const loadPlaywright = viaFrontDoor('loadPlaywright');
export const openBrowser = viaFrontDoor('openBrowser');
export const newContext = viaFrontDoor('newContext');
export const withoutFeedback = viaFrontDoor('withoutFeedback');
export const newPage = viaFrontDoor('newPage');
export const goto = viaFrontDoor('goto');

/* -------------------------------------------------------------- auth ---- */
/**
 * Resolve the site auth header from `--auth-header "<scheme> <secret>"` or
 * `--token-env NAME` (process.env first, then a `.env` in the cwd). Returns
 * null when the origin is public. The value is never logged.
 */
export function resolveAuthHeader({ authHeader = arg('auth-header'), tokenEnv = arg('token-env') } = {}) {
  if (authHeader && authHeader !== true) return authHeader;
  const name = tokenEnv && tokenEnv !== true ? tokenEnv : 'SITE_TOKEN';
  let v = process.env[name];
  if (!v && existsSync('.env')) v = (readFileSync('.env', 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm')) || [])[1];
  if (!v) return null;
  v = v.trim().replace(/^["']|["']$/g, '');
  return /^(token|bearer) /i.test(v) ? v : `token ${v}`;
}

/**
 * Attach the auth header to requests for ONE origin only, through a route
 * filter (the front door's). Never use context-wide extraHTTPHeaders for a
 * secret: it leaks to every third party and turns their CORS checks into false
 * failures that real users never see (recorded on a video vendor's playback API).
 */
export const attachOriginAuth = viaFrontDoor('attachOriginAuth');
export const uncounted = viaFrontDoor('uncounted');
/** Does this address or host only measure or advertise (live-session measures)? A promise, like all of the front door. */
export const measures = viaFrontDoor('measures');

/* ------------------------------------------------------------- hosts ---- */
export function registrable(host) { return String(host || '').split(':')[0].split('.').slice(-2).join('.'); }
export function sameSite(hostA, hostB) { return registrable(hostA) === registrable(hostB); }
const webHost = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.hostname : ''; } catch { return ''; } };

/**
 * Loads a page of ours once and waits until it is still: no request of the page itself open for half a second (to any host), nor of a frame of
 * `named`, the services the feature uses; `limit` ms at most. A frame of any other host (a film with its own polling and statistics) never gets
 * quiet: it has only to be loaded, `frameLimit` ms at most. A second load only when the first one failed.
 */
export async function openStill(page, url, { named = [], limit = 60000, frameLimit = 10000 } = {}) {
  const start = Date.now(); const own = new URL(url).hostname; const open = new Set(); let since = start;
  const other = (h) => !!h && !sameSite(h, own) && !named.some((n) => sameSite(n, h));
  const outside = (f) => { for (let x = f; x && x.parentFrame(); x = x.parentFrame()) if (other(webHost(x.url()))) return true; return false; };
  const frameOf = (r) => { try { return r.frame(); } catch { return null; } }; // null: the first request of a new frame, or a worker's
  const came = (r) => { const f = frameOf(r); if ((r.isNavigationRequest() && f !== page.mainFrame() && other(webHost(r.url()))) || outside(f)) return; open.add(r); since = Date.now(); };
  const went = (r) => { if (open.delete(r)) since = Date.now(); };
  const still = async () => { while (Date.now() - start < limit && ([...open].some((r) => !frameOf(r)?.isDetached()) || Date.now() - since < 500)) await new Promise((ok) => { setTimeout(ok, 50); }); };
  page.on('request', came); page.on('requestfinished', went); page.on('requestfailed', went);
  try {
    const load = () => goto(page, url, { waitUntil: 'domcontentloaded', timeout: limit });
    await load().catch(() => { open.clear(); return load(); });
    await still(); await Promise.all(page.frames().filter(outside).map((f) => f.waitForLoadState('load', { timeout: frameLimit }).catch(() => {}))); await still();
  } finally { page.off('request', came); page.off('requestfinished', went); page.off('requestfailed', went); }
}
export function pathPattern(pathname) {
  return pathname
    .replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi, '{uuid}')
    .replace(/\/[0-9a-f]{16,}(?=\/|$)/gi, '/{hash}')
    .replace(/\/\d+(?=\/|$)/g, '/{n}');
}
export function slug(s) { return String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60); }

/* ---------------------------------------------------------- taxonomy ---- */
// The shared rules (contracts.mjs) live beside browser.mjs and are found the same way, but at import: the triage
// vocabulary is every instrument's, pure ones included. Missing, it is the same setup error as a missing front door.
const CONTRACTS = ['../../stardust/scripts/contracts.mjs', '../stardust/contracts.mjs', './stardust/contracts.mjs']
  .map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u));
if (!CONTRACTS) stopOnSetupError(Object.assign(new Error('dynamics/lib.mjs: contracts.mjs not found (looked in ../../stardust/scripts/, ../stardust/ and ./stardust/). Copy the master skill\'s scripts dir to stardust/scripts/stardust/ (skills/stardust/SKILL.md § Setup).'), { code: 'FRONT_DOOR_MISSING' }));
/** The triage vocabulary (reference/triage.md, classes-and-signals.md) and the class labels: every writer of feature rows checks against them — one copy, lib/taxonomy.mjs. */
export const { TAXONOMY, CLASS_NAMES } = await import(CONTRACTS.href);
/** Where sync-sheets finds its DA token (lib/da-token.mjs, the rule deploy and rollout use). */
export const { daTokenSource, readDaToken } = await import(CONTRACTS.href);
/** The address of a page of ours (lib/paths.mjs, lib/resolve.mjs). */
export const { deliveredUrl, documentUrl, liveStopped } = await import(CONTRACTS.href);

/* ----------------------------------------------------------- vendors ---- */
let VENDORS = null;
export function vendors() {
  if (!VENDORS) {
    const table = readJSON(join(HERE, 'vendors.json'));
    VENDORS = table.vendors.map((v) => ({ ...v, re: new RegExp(v.match, 'i') }));
  }
  return VENDORS;
}
/** first vendor whose pattern matches a host or URL; null when unknown */
export function vendorFor(hostOrUrl) { return vendors().find((v) => v.re.test(hostOrUrl)) || null; }

/* --------------------------------------------------------- page steps --- */
// the click tried when the shared consent pass (the front door's acceptConsent) clicks nothing
export const CONSENT_ACCEPT = [
  '#onetrust-accept-btn-handler', '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll', '#usercentrics-root button[data-testid="uc-accept-all-button"]',
  '[id*="accept-all" i]', '[id*="acceptAll" i]', 'button[aria-label*="accept" i]', 'button[title*="accept all" i]',
].join(', ');

/** What may be pressed on the source's page (stardust/scripts/live-lock.mjs). */
export const liveLock = async () => { await frontDoor(); return import(new URL('live-lock.mjs', BROWSER).href); };
/** The cookie question of a page, answered with the shared pass, and not kept for another browser. → was there one? */
export const consentAnswer = async (page) => !!await (await frontDoor()).acceptConsent(page, undefined, { settleMs: 300, saveState: false }).catch(() => null);

/** accept consent (so tags fire), settle, scroll (lazy bands/tags), settle again */
export async function settlePage(page, { settleMs = 5000, scrollStep = 800, maxScroll = 8000 } = {}) {
  const accept = (await frontDoor()).acceptConsent;
  if (!(await accept(page).catch(() => null))) {
    try { await page.click(CONSENT_ACCEPT, { timeout: 3000 }); } catch { /* no dialog */ }
  }
  await page.waitForTimeout(settleMs);
  for (let y = 0; y < maxScroll; y += scrollStep) { await page.mouse.wheel(0, scrollStep); await page.waitForTimeout(80); }
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.scrollTo(0, 0));
}

/** cheap `.env`-free fetch with status + headers; never throws */
export async function probe(url, { method = 'GET', headers = {}, timeoutMs = 15000 } = {}) {
  if (liveStopped(url)) return { status: 0, error: 'not asked: the site answered with a block page', ok: false };
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), timeoutMs);
  try {
    const r = await fetch(url, { method, headers, redirect: 'manual', signal: ctl.signal });
    const ct = r.headers.get('content-type') || '';
    return { status: r.status, contentType: ct.split(';')[0], ok: r.status < 400 };
  } catch (e) { return { status: 0, error: String(e.message || e).slice(0, 80), ok: false }; } finally { clearTimeout(t); }
}
