/**
 * skills/stardust/scripts/browser.mjs
 *
 * The one entry to the browser for every stardust script: load Playwright, open a browser in one of three modes,
 * make contexts and pages, navigate. The live-site rules (identity, pacing, overlays) stay in live-session.mjs,
 * re-exported here, so a script needs only this file. A library: no CLI.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { installFastClose, isInstalledChrome, keepOursIn, launchLiveBrowser as launchChrome, launchStealthHeaded as launchHeaded, withInstalledChromeFlags } from './live-session.mjs';
import { handOver, realEntry } from './own-playwright.mjs';
import { limitsInOrder } from './lib/shader-limits.mjs';
import { guardPlaywright, isOwnScript, projectOf } from './own-script.mjs';

export * from './live-session.mjs';

const INSTALL_LINE = 'npm i -D playwright pixelmatch pngjs cheerio --legacy-peer-deps';

let playwrightModule;

const notFound = (error) => error?.code === 'MODULE_NOT_FOUND' || error?.code === 'ERR_MODULE_NOT_FOUND';
const firstLine = (error) => String(error?.message ?? error).split('\n')[0];
function broken(where, cause) {
  return Object.assign(new Error(`playwright is installed (${where}) but failed to load: ${firstLine(cause)}`, { cause }), { code: 'PLAYWRIGHT_BROKEN' });
}

// Where playwright resolves from, or null when it is not installed there. Resolving loads nothing, so "not
// found" here is about playwright itself, never about one of its dependencies.
function resolveFrom(where, resolve) {
  try { return resolve(); } catch (error) {
    if (notFound(error)) return null;
    throw broken(where, error);
  }
}

// The project at the working directory first, then this file's own location. The first copy that resolves
// is the one that loads: a copy that fails to load is an error, never replaced by the other one (another
// playwright brings another bundled browser).
async function importPlaywright() {
  const here = dirname(fileURLToPath(import.meta.url));
  const entry = resolveFrom(process.cwd(), () => ({ where: process.cwd(), url: pathToFileURL(realEntry(createRequire(join(process.cwd(), 'package.json')).resolve('playwright'))).href }))
    ?? resolveFrom(here, () => ({ where: here, url: pathToFileURL(realEntry(fileURLToPath(import.meta.resolve('playwright')))).href }));
  if (!entry) {
    throw Object.assign(new Error(`playwright is not importable from ${here} or from ${process.cwd()}. From the project root run: ${INSTALL_LINE}`), { code: 'PLAYWRIGHT_MISSING' });
  }
  let mod;
  try { mod = await import(entry.url); } catch (error) { throw broken(entry.where, error); }
  const root = projectOf(); if (root) { const copy = join(root, 'stardust/scripts/stardust/browser.mjs'); handOver(root, createRequire(entry.url).resolve(fileURLToPath(entry.url).replace(/\.mjs$/, '.js')), existsSync(copy) ? copy : join(here, 'browser.mjs')); }
  return guardPlaywright(mod.chromium ? mod : mod.default, placeOfProcess); // a script of the run gets every browser with the rules for the live site
}

/** For the package own-playwright.mjs puts into a project: this playwright, guarded for a script of the run. */
export const guarded = (mod) => guardPlaywright(mod, placeOfProcess);

/** The playwright module ({ chromium, … }), loaded once. Tries the working directory's project, then the script's own location. */
export function loadPlaywright() {
  playwrightModule ??= importPlaywright().catch((error) => { playwrightModule = undefined; throw error; });
  return playwrightModule;
}

const probes = new WeakMap();
/**
 * The --disable-features list this Playwright passes Chrome by default, read from the arguments of one launch whose
 * executable is a script that writes its argv to a file and exits (no browser starts, ~0.3 s, once per `chromium`).
 * Public API only, so it holds across Playwright versions and bundle layouts. [] when Playwright passes no such switch;
 * undefined, with one stderr line, when it cannot be read (the launches then keep Playwright's options as they are).
 * POSIX shell: openBrowser calls it on macOS only, where the code-sign clone exists.
 */
export function playwrightDisabledFeatures(chromium) {
  if (!probes.has(chromium)) probes.set(chromium, (async () => {
    const dir = mkdtempSync(join(tmpdir(), 'stardust-pw-args-'));
    try {
      const out = join(dir, 'argv'); const exe = join(dir, 'argv-probe');
      writeFileSync(exe, `#!/bin/sh\nfor a in "$@"; do printf '%s\\n' "$a"; done > '${out}'\nexit 1\n`, { mode: 0o755 });
      await chromium.launch({ executablePath: exe, headless: true, timeout: 15000 }).then((b) => b.close(), () => {});
      const argv = readFileSync(out, 'utf8').split('\n');
      const arg = argv.find((a) => a.startsWith('--disable-features='));
      return arg ? arg.slice('--disable-features='.length).split(',').filter(Boolean) : [];
    } catch (error) {
      console.error(`[browser] WARNING: Playwright's default --disable-features could not be read (${firstLine(error)}) — Chrome starts without MacAppCodeSignClone and may leave a copy of itself in the temp folder`);
      return undefined;
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  })());
  return probes.get(chromium);
}

const released = new WeakSet();
/**
 * An installed Chrome starts helpers (its updater, its crash reporter) that inherit its output pipes and outlive it.
 * browser.close() waits for those pipes, so a finished script hung until the helper ended (recorded: over 6 minutes
 * after a 27 s capture). Once the browser process itself has exited, its pipes are closed after `graceMs`.
 */
export function releaseOnExit(handles = process._getActiveHandles?.() ?? [], graceMs = 1000) {
  for (const child of handles) {
    if (!child || released.has(child) || !Array.isArray(child.spawnargs) || !child.spawnargs.some((a) => /^--remote-debugging-(pipe|port)/.test(a))) continue;
    released.add(child);
    child.once('exit', () => { setTimeout(() => { for (const s of child.stdio || []) s?.destroy?.(); }, graceMs).unref(); });
  }
}

/**
 * Open a browser. `mode`: 'chrome' (default, real Chrome headless), 'headed' (the stealth escalation tier) or
 * 'plain' (`chromium.launch(launchOptions)`, tagged `tier`, default 'chromium'). `launchOptions` and `tier` belong
 * to 'plain' only. `playwright` is a stub module for tests. On macOS every start of the installed Chrome, 'plain'
 * with a chrome channel included, carries withInstalledChromeFlags (live-session.mjs) with this Playwright's own list.
 */
export async function openBrowser(options = {}) {
  if (options.playwright) { const stub = await launchBrowser(options); releaseOnExit(); return stub; }
  const left = await placeOfProcess();
  try {
    const browser = await launchBrowser(options); releaseOnExit(); browser.on?.('disconnected', left); return browser;
  } catch (error) { left(); throw error; }
}

const QUEUES = ['../../replica/scripts/run-queue.mjs', '../replica/run-queue.mjs']; const OWN_LIMIT_MS = 15 * 60000;
let place = null; let users = 0; // one place for all browsers of this process, from the first it opens to the last it closes
/**
 * In a project every process with a browser has one of its places (replica/scripts/run-queue.mjs, STARDUST_MAX_BROWSERS, default 3), unless it works inside one already: it took one
 * itself, or was started by a process that holds one. A script of the run gives it back after 15 minutes: one that was forgotten must not stop the checks. → what to call when a browser is closed
 */
async function placeOfProcess() {
  users += 1; let done = false; const left = () => { if (done) return; done = true; users -= 1; if (!users && place) { const was = place; place = null; was.then((free) => free(), () => {}); } };
  place ??= (async () => {
    const queue = QUEUES.map((p) => new URL(p, import.meta.url)).find((u) => existsSync(u)); const root = queue && projectOf(); if (!root) return () => {};
    const { QUEUE, holdPlace, isPlaced } = await import(queue.href); const dir = join(root, QUEUE); if (isPlaced(dir)) return () => {};
    const slots = Number(process.env.STARDUST_MAX_BROWSERS) || 3; const say = setTimeout(() => console.error(`[browser] all ${slots} browsers of this project are in use: this one opens when a place is free`), 5000);
    let free; try { free = await holdPlace({ dir, slots }); } finally { clearTimeout(say); }
    if (isOwnScript()) setTimeout(() => { console.error('[browser] this script has had a browser for 15 minutes: its place goes to the next one. Close the browser as soon as the script has what it needs'); free(); }, Number(process.env.STARDUST_OWN_BROWSER_MS) || OWN_LIMIT_MS).unref();
    return free;
  })();
  try { await place; } catch (error) { left(); throw error; } return left;
}
async function launchBrowser({ mode = 'chrome', launchOptions, tier, playwright } = {}) {
  if (!['chrome', 'headed', 'plain'].includes(mode)) throw new Error(`openBrowser: unknown mode '${mode}' (chrome, headed or plain)`);
  if (mode !== 'plain' && (launchOptions !== undefined || tier !== undefined)) throw new Error(`openBrowser: launchOptions and tier are for mode 'plain' only, not '${mode}'`);
  const { chromium } = playwright ?? await loadPlaywright();
  const pwDisabled = process.platform === 'darwin' && !playwright ? await playwrightDisabledFeatures(chromium) : undefined;
  if (mode === 'chrome') return launchLiveBrowser(chromium, { playwrightDisabled: pwDisabled });
  if (mode === 'headed') return launchStealthHeaded(chromium, { playwrightDisabled: pwDisabled });
  const options = launchOptions ?? {};
  const browser = await chromium.launch(isInstalledChrome(options) ? withInstalledChromeFlags(options, pwDisabled) : options);
  browser.stardustTier = tier || 'chromium';
  return installFastClose(isInstalledChrome(options) ? limitsInOrder(browser) : browser);
}

/** The launches of live-session.mjs, also with a `chromium` the script imported itself: guarded for a script of the run. */
export const launchLiveBrowser = (chromium, options) => launchChrome(guardPlaywright({ chromium }, placeOfProcess).chromium, options);
export const launchStealthHeaded = (chromium, options) => launchHeaded(guardPlaywright({ chromium }, placeOfProcess).chromium, options);

export const newContext = (browser, options = {}) => browser.newContext(options);
export const newPage = (browser, options = {}) => browser.newPage(options);
/** A page of ours keeps its measuring requests in this browser (live-session keepIn), whatever tool opens it. */
export const goto = async (page, url, options = {}) => { await keepOursIn(page, url); return page.goto(url, options); };
