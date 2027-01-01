/**
 * skills/stardust/scripts/live-session.mjs
 *
 * The single home for "hit a live site to measure it, as robustly as the
 * capture engine". Every live-side navigation in the gate instruments
 * (content-diff, visual-diff, replica's stitch-shot, measure-live's probes)
 * goes through here, so capture-hardening and gate-hardening are the SAME
 * surface — a field finding was that they weren't: the crawler cleared the
 * edge while headless gate instruments were served "Access Denied" and would
 * have silently measured it as the source.
 *
 * THE IDENTITY RULE — every context presents the running browser's own user
 * agent with the headless token removed, or the caller's override. Real Chrome
 * presents matching client hints; a bundled Chromium's own hints ride.
 * The existing automation-signal handling stays on unless STARDUST_STEALTH=0.
 *   - Default tier (launchLiveBrowser): real Chrome headless (`channel:
 *     'chrome'`) — its own user agent without the headless token, its own
 *     client hints, its own identity; bundled Chromium only when Chrome is not
 *     installed (tier 'chromium-fallback', one stderr line). Every context gets
 *     the existing navigator.webdriver spoof unless STARDUST_STEALTH=0.
 *   - The sec-ch-ua* client hints are derived from the browser's real version
 *     and running OS (or from the caller's UA string). A bundled Chromium's
 *     own hints ride untouched — it is not Chrome and the headers must not say so.
 *   - The STANDARD request headers (Accept, Accept-Language,
 *     Upgrade-Insecure-Requests) ride on DOCUMENT requests only (F-R1: a bot
 *     manager fingerprints their absence; F-B2: on every request they make
 *     cross-origin font fetches non-simple → silent fallback type).
 *   - --headed (launchStealthHeaded) is the same real Chrome, window-free, plus
 *     the challenge-solve window (gotoLive `solveWindow`) and the existing
 *     launch flags. STARDUST_STEALTH=0 disables the flags and spoof with one
 *     stderr line; STARDUST_HEADED_WINDOW=1 opens a window.
 *
 * Fail-loud contract: a challenge / edge block (header signature, CloudFront /
 * AWS WAF included) or a 2xx DENIAL page (pageDenial / denialMarker own the
 * rule) throws BotChallengeError — never measured as the source. A page that
 * is nothing but a CAPTCHA (captchaMarker) is refused before anything on it is
 * pressed, and ends all loads of that site for the run (lib/live-stop.mjs). With
 * `expectUrl`, a navigation that lands on another page (lib/same-page.mjs
 * landedOn) throws LiveRedirectError; isSourceChange names the errors that
 * mean the source changed (exit SOURCE_CHANGED_EXIT in every instrument). Overlays:
 * consent clicked (never DOM-removed), timed marketing modals closed, the mouse
 * parked. `--locale` pins Accept-Language + context locale for geo determinism.
 *
 * SHARED LIVE SESSION: live navigations to one host are coordinated across
 * processes. Fresh hosts start at STARDUST_LIVE_PACE_MS (default 1000; 0
 * disables) and STARDUST_LIVE_MAX_PARALLEL (default 2; 0 disables); a shared
 * bot signal cuts the host to one in flight and doubles its pace up to 15000 ms;
 * signals are an edge challenge, a denial page, any 429 (Retry-After honoured
 * up to 120 s), a 503 with Retry-After, or a timeout or connection error after
 * that host has answered (on our own pages, isOurs, only the 429 and the 503);
 * each 50 clean navigations halves the pace down to its configured floor, then
 * one more such window restores the configured parallelism, and a host's
 * backoff is forgotten STARDUST_LIVE_STATE_TTL_MS after its last signal (0
 * keeps it). STARDUST_LIVE_MAX_WAIT_MS caps shared-slot waits (default 300000;
 * 0 disables); that ceiling may bypass a Retry-After hold without clearing it.
 * Bookkeeping lock waits cap at 10 s; failures warn once per host and proceed
 * unthrottled. A waiting process prints one stderr line per host.
 * A repository-scoped browser-state jar is loaded for new contexts and refreshed
 * after successful navigations. STARDUST_LIVE_STATE_TTL_MS defaults to 12 hours;
 * STARDUST_LIVE_STATE=0 disables jar reads and writes. The shared files live
 * outside the working tree under the OS temp directory at
 * stardust-live/<repository-path-sha1>/<host>/. The jar holds whatever cookies
 * the site set, so OS-temp storage and repository scoping are deliberate.
 * STARDUST_LIVE_NAV_LOG=<file> appends one JSON line per gotoLive call on a live URL ({ at, pid, script, url }):
 * the count of live navigations a run made (the replica gates read the live side from a snapshot; this checks it).
 * Without it, in a project (a stardust/ folder), the loads of pages that are not ours go to stardust/replica/live-loads.jsonl, without what follows a ?.
 * The escalation ladder is documented in replica/reference/source-fidelity-gate.md.
 */

/* eslint-disable import/no-extraneous-dependencies, import/extensions, no-await-in-loop, no-restricted-syntax, brace-style, object-curly-newline, max-len */
/* standalone dev-tool library: sequential page ops use awaited loops by design */
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import {
  appendFileSync, chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, renameSync, rmdirSync, rmSync, statSync, utimesSync,
  writeFileSync,
} from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { landedOn } from './lib/same-page.mjs';
import { answeredLive, liveStopped, oneRetry, refuseStopped, refusedLive, stopLive, stoppedError } from './lib/live-stop.mjs';
import { limitsInOrder } from './lib/shader-limits.mjs';

export { livePhase, liveStopped, stoppedLine } from './lib/live-stop.mjs';
export { drawingUnsure, shadersOf } from './lib/shader-limits.mjs';

// ---- shared throttle and browser state -----------------------------------------------------------------------------
export const LIVE_PACE_MS_DEFAULT = 1000;
export const LIVE_MAX_PARALLEL_DEFAULT = 2;
export const LIVE_MAX_WAIT_MS_DEFAULT = 300000;
export const LIVE_LEASE_MS_DEFAULT = 120000;
export const LIVE_WAITER_STALE_MS = 60000;
export const LIVE_STATE_TTL_MS_DEFAULT = 12 * 60 * 60 * 1000;
export const LIVE_RETRY_AFTER_MAX_MS = 120000;
export const LIVE_BOOKKEEPING_WAIT_MS = 10000;
const LIVE_LOCK_STALE_MS = 60000;
const LIVE_LOCK_POLL_MS = 100;
const LIVE_STATE_WRITE_INTERVAL_MS = 5000;
const LIVE_BACKOFF_MAX_MS = 15000;
const LIVE_RECOVERY_SUCCESSES = 50;

function nonNegativeEnv(name, fallback, env = process.env) {
  const raw = env[name];
  if (raw === undefined || String(raw).trim() === '') return fallback;
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/** STARDUST_LIVE_PACE_MS as a non-negative integer; unset, empty or unparsable → the default (1000); 0 disables. */
export const livePaceMs = (env = process.env) => nonNegativeEnv('STARDUST_LIVE_PACE_MS', LIVE_PACE_MS_DEFAULT, env);
/** STARDUST_LIVE_MAX_PARALLEL as a non-negative integer; default 2; 0 disables the in-flight cap. */
export const liveMaxParallel = (env = process.env) => nonNegativeEnv('STARDUST_LIVE_MAX_PARALLEL', LIVE_MAX_PARALLEL_DEFAULT, env);
/** STARDUST_LIVE_MAX_WAIT_MS as a non-negative integer; default 300000; 0 disables the wait ceiling. */
export const liveMaxWaitMs = (env = process.env) => nonNegativeEnv('STARDUST_LIVE_MAX_WAIT_MS', LIVE_MAX_WAIT_MS_DEFAULT, env);
/** STARDUST_LIVE_STATE_TTL_MS as a non-negative integer; default 12 hours. */
export const liveStateTtlMs = (env = process.env) => nonNegativeEnv('STARDUST_LIVE_STATE_TTL_MS', LIVE_STATE_TTL_MS_DEFAULT, env);
/** The shared browser-state switch; only the exact value 0 disables reads and writes. */
export const liveStateEnabled = (env = process.env) => env.STARDUST_LIVE_STATE !== '0';

function repositoryRoot(start = process.cwd()) {
  let current;
  try { current = realpathSync(start); } catch { current = path.resolve(start); }
  while (true) {
    if (existsSync(path.join(current, '.git'))) return current;
    const parent = path.dirname(current);
    if (parent === current) return path.resolve(start);
    current = parent;
  }
}

/** The repository-scoped OS-temp root used by the shared throttle and storage-state jar. */
export function liveStateRoot({ tmpDir = os.tmpdir(), repositoryRootPath = repositoryRoot() } = {}) {
  const key = crypto.createHash('sha1').update(path.resolve(repositoryRootPath)).digest('hex');
  return path.join(tmpDir, 'stardust-live', key);
}

function liveHost(url) {
  try { return isLiveHttpUrl(url) ? new URL(url).host.toLowerCase() : null; } catch { return null; }
}

/** The state directory for a live URL's host. */
export function liveHostStateDir(url, { stateRoot = liveStateRoot() } = {}) {
  const host = liveHost(url);
  if (!host) return null;
  return path.join(stateRoot, encodeURIComponent(host));
}

function atomicWriteJson(file, value) {
  mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  chmodSync(path.dirname(file), 0o700);
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${process.pid}.${crypto.randomBytes(6).toString('hex')}.tmp`);
  try {
    writeFileSync(temp, JSON.stringify(value), { mode: 0o600 });
    renameSync(temp, file);
    chmodSync(file, 0o600);
  } finally {
    if (existsSync(temp)) rmSync(temp, { force: true });
  }
}

function pidIsAlive(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e && e.code === 'EPERM'; }
}

/**
 * Try to own one host's atomic mkdir lock. Returns null while a recent live owner holds it, otherwise
 * { release, reclaimed }. A dead owner or a lock older than 60 seconds is reclaimed.
 */
export function tryAcquireLiveLock(hostDir, {
  now = Date.now, pid = process.pid, pidAlive = pidIsAlive,
} = {}) {
  mkdirSync(hostDir, { recursive: true, mode: 0o700 });
  chmodSync(hostDir, 0o700);
  const lockDir = path.join(hostDir, 'throttle.lock');
  let reclaimed = false;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const token = `${pid}-${crypto.randomBytes(8).toString('hex')}`;
    const ownerDir = path.join(lockDir, token);
    try {
      mkdirSync(lockDir);
      try {
        mkdirSync(ownerDir, { mode: 0o700 });
        atomicWriteJson(path.join(ownerDir, 'owner.json'), { pid, createdAt: now(), token });
      } catch (e) {
        rmSync(ownerDir, { recursive: true, force: true });
        try { rmdirSync(lockDir); } catch { /* another owner cannot enter while the canonical directory exists */ }
        throw e;
      }
      return {
        reclaimed,
        release: () => {
          try {
            rmSync(ownerDir, { recursive: true, force: true });
            rmdirSync(lockDir);
          } catch (e) {
            if (e && e.code !== 'ENOENT' && e.code !== 'ENOTEMPTY') throw e;
          }
        },
      };
    } catch (e) {
      if (!e || e.code !== 'EEXIST') throw e;
    }

    let owner = null;
    let createdAt = null;
    let staleOwnerDir = null;
    try {
      const entry = readdirSync(lockDir, { withFileTypes: true }).find((item) => item.isDirectory());
      if (entry) {
        staleOwnerDir = path.join(lockDir, entry.name);
        owner = JSON.parse(readFileSync(path.join(staleOwnerDir, 'owner.json'), 'utf8'));
      }
    } catch { /* an incomplete lock ages out by directory mtime */ }
    try { createdAt = Number.isFinite(owner && owner.createdAt) ? owner.createdAt : statSync(lockDir).mtimeMs; } catch { /* raced with release; retry */ }
    const dead = owner && Number.isSafeInteger(owner.pid) && !pidAlive(owner.pid);
    const old = Number.isFinite(createdAt) && now() - createdAt > LIVE_LOCK_STALE_MS;
    if (!dead && !old) return null;
    try {
      if (staleOwnerDir) rmSync(staleOwnerDir, { recursive: true, force: true });
      rmdirSync(lockDir);
      reclaimed = true;
    } catch (e) {
      if (e && e.code === 'ENOENT') continue;
      return null;
    }
  }
  return null;
}

const emptyThrottleState = () => ({
  lastStart: null,
  nextTicket: 1,
  waiters: [],
  active: [],
  adaptive: {
    paceMs: null, signalSeen: false, successes: 0, lastBackoffAt: null, holdUntil: null, answered: false,
  },
});
function normalizedThrottleState(value) {
  if (!value || typeof value !== 'object') return emptyThrottleState();
  const adaptive = value.adaptive && typeof value.adaptive === 'object' ? value.adaptive : {};
  return {
    lastStart: Number.isFinite(value.lastStart) ? value.lastStart : null,
    nextTicket: Number.isSafeInteger(value.nextTicket) && value.nextTicket > 0 ? value.nextTicket : 1,
    waiters: Array.isArray(value.waiters) ? value.waiters.filter((w) => w && typeof w.id === 'string') : [],
    active: Array.isArray(value.active) ? value.active.filter((a) => a && typeof a.id === 'string') : [],
    adaptive: {
      paceMs: Number.isFinite(adaptive.paceMs) && adaptive.paceMs >= 0 ? adaptive.paceMs : null,
      signalSeen: adaptive.signalSeen === true,
      successes: Number.isSafeInteger(adaptive.successes) && adaptive.successes >= 0 ? adaptive.successes : 0,
      lastBackoffAt: Number.isFinite(adaptive.lastBackoffAt) ? adaptive.lastBackoffAt : null,
      holdUntil: Number.isFinite(adaptive.holdUntil) ? adaptive.holdUntil : null,
      answered: adaptive.answered === true,
    },
  };
}

function adaptiveLimits(state, { paceMs, maxParallel }) {
  const floor = Number.isFinite(paceMs) && paceMs > 0 ? Math.floor(paceMs) : 0;
  const ceiling = Number.isFinite(maxParallel) && maxParallel > 0 ? Math.floor(maxParallel) : 0;
  return {
    paceMs: floor > 0 ? Math.max(floor, Number.isFinite(state.adaptive.paceMs) ? state.adaptive.paceMs : floor) : 0,
    maxParallel: ceiling > 0 ? (state.adaptive.signalSeen ? 1 : ceiling) : 0,
    signalSeen: state.adaptive.signalSeen,
    successes: state.adaptive.successes,
    holdUntil: state.adaptive.holdUntil,
  };
}

/**
 * Pure throttle decision. Only the queue head may start. Pace gates the next start; maxParallel gates active leases.
 * The returned state removes a granted waiter, records its start, and holds an active lease only when the cap is on.
 */
export function liveThrottleDecision(value, waiterId, now, {
  paceMs = livePaceMs(), maxParallel = liveMaxParallel(), pollMs = LIVE_LOCK_POLL_MS,
  leaseMs = LIVE_LEASE_MS_DEFAULT,
} = {}) {
  const state = normalizedThrottleState(value);
  const waiterIndex = state.waiters.findIndex((w) => w.id === waiterId);
  if (waiterIndex < 0) return {
    canStart: false, requeue: true, waitMs: pollMs, state,
  };
  const waiter = { ...state.waiters[waiterIndex], seenAt: now };
  state.waiters[waiterIndex] = waiter;
  const head = state.waiters[0];
  if (!head || head.id !== waiterId) return { canStart: false, waitMs: pollMs, state };
  const paceWait = paceMs > 0 && Number.isFinite(state.lastStart) ? Math.max(0, state.lastStart + paceMs - now) : 0;
  const holdWait = Number.isFinite(state.adaptive.holdUntil) ? Math.max(0, state.adaptive.holdUntil - now) : 0;
  const slotWait = maxParallel > 0 && state.active.length >= maxParallel ? pollMs : 0;
  if (paceWait > 0 || holdWait > 0 || slotWait > 0) return {
    canStart: false, waitMs: Math.max(paceWait, holdWait, slotWait), state,
  };
  state.waiters = state.waiters.filter((w) => w.id !== waiterId);
  if (paceMs > 0) state.lastStart = now;
  if (maxParallel > 0) state.active.push({ ...waiter, startedAt: now, expiresAt: now + leaseMs });
  return { canStart: true, waitMs: 0, state };
}

function readThrottleState(hostDir, host) {
  const file = path.join(hostDir, 'throttle.json');
  if (!existsSync(file)) return emptyThrottleState();
  try {
    return normalizedThrottleState(JSON.parse(readFileSync(file, 'utf8')));
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error;
    warnSharedThrottle(host, error);
    return emptyThrottleState();
  }
}

function writeThrottleState(hostDir, state) {
  atomicWriteJson(path.join(hostDir, 'throttle.json'), state);
}

// A host's backoff is remembered for adaptiveTtlMs after its last signal (the browser-state TTL; 0 keeps it): after that
// a fresh run starts the host at its configured limits again.
function cleanThrottleState(state, pidAlive, now, adaptiveTtlMs = liveStateTtlMs()) {
  const backoffAt = state.adaptive ? state.adaptive.lastBackoffAt : null;
  const forgotten = Number.isFinite(backoffAt) && adaptiveTtlMs > 0 && now - backoffAt > adaptiveTtlMs;
  return {
    ...state,
    adaptive: forgotten ? emptyThrottleState().adaptive : state.adaptive,
    waiters: state.waiters.filter((w) => {
      const seenAt = Number.isFinite(w.seenAt) ? w.seenAt : w.queuedAt;
      return pidAlive(w.pid) && !(Number.isFinite(seenAt) && now - seenAt > LIVE_WAITER_STALE_MS);
    }),
    active: state.active.filter((a) => {
      const expiresAt = Number.isFinite(a.expiresAt)
        ? a.expiresAt : Number.isFinite(a.startedAt) ? a.startedAt + LIVE_LEASE_MS_DEFAULT : now;
      return pidAlive(a.pid) && now < expiresAt;
    }),
  };
}

const pacedHosts = new Set();
const requeuedHosts = new Set();
const maxWaitHosts = new Set();
const throttleWarningHosts = new Set();
const stateSaveWarningHosts = new Set();
function logSharedWait(host, paceMs, maxParallel, waitMs) {
  if (pacedHosts.has(host)) return;
  pacedHosts.add(host);
  console.error(`[live-session] waiting to pace live navigations to ${host} (${paceMs} ms apart, ${maxParallel} max parallel; STARDUST_LIVE_PACE_MS / STARDUST_LIVE_MAX_PARALLEL; 0 disables either) — first wait ${waitMs} ms`);
}
function logRequeued(host) {
  if (requeuedHosts.has(host)) return;
  requeuedHosts.add(host);
  console.error(`[live-session] ${host}: lost its place in the shared queue — re-queued`);
}
function logMaxWait(host, waitMs) {
  if (maxWaitHosts.has(host)) return;
  maxWaitHosts.add(host);
  console.error(`[live-session] ${host}: waited ${waitMs} ms for a shared slot — proceeding without one (STARDUST_LIVE_MAX_WAIT_MS)`);
}
function warnSharedThrottle(host, error) {
  if (!host || throttleWarningHosts.has(host)) return;
  throttleWarningHosts.add(host);
  const message = String(error && error.message ? error.message : error).split('\n')[0];
  console.error(`[live-session] WARNING: shared throttle unavailable for ${host}: ${message} — proceeding unthrottled`);
}
function warnStateSave(host, error) {
  if (stateSaveWarningHosts.has(host)) return;
  stateSaveWarningHosts.add(host);
  console.error(`[live-session] WARNING: cannot save shared browser state for ${host}: ${String(error && error.message ? error.message : error).split('\n')[0]}`);
}

async function updateAdaptiveThrottle(url, update, options = {}) {
  const host = liveHost(url);
  let paceMs = livePaceMs(); let maxParallel = liveMaxParallel();
  if (!host) return { paceMs, maxParallel, signalSeen: false, successes: 0, backedOff: false };
  const skipped = () => ({
    ...adaptiveLimits(emptyThrottleState(), { paceMs, maxParallel }),
    backedOff: false, recovered: false, skipped: true,
  });
  let held = null;
  let result;
  let failure;
  let failed = false;
  let waited = 0;
  try {
    const {
      now = Date.now, stateRoot, pid = process.pid, pidAlive = pidIsAlive,
      pollMs = LIVE_LOCK_POLL_MS, adaptiveTtlMs = liveStateTtlMs(),
      waitForTimeout = (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
    } = options;
    ({ paceMs = paceMs, maxParallel = maxParallel } = options);
    const hostDir = liveHostStateDir(url, { stateRoot });
    const observedAt = now();
    const interval = Number.isFinite(pollMs) && pollMs > 0 ? Math.max(1, Math.floor(pollMs)) : LIVE_LOCK_POLL_MS;
    while (!(held = tryAcquireLiveLock(hostDir, { now, pid, pidAlive }))) {
      const remaining = LIVE_BOOKKEEPING_WAIT_MS - waited;
      if (remaining <= 0) throw new Error(`shared throttle bookkeeping lock wait exceeded ${LIVE_BOOKKEEPING_WAIT_MS} ms`);
      const delay = Math.min(interval, remaining);
      await waitForTimeout(delay);
      waited += delay;
    }
    const state = cleanThrottleState(readThrottleState(hostDir, host), pidAlive, now(), adaptiveTtlMs);
    const updated = update(state, { observedAt, appliedAt: now(), paceMs, maxParallel });
    writeThrottleState(hostDir, state);
    result = { ...adaptiveLimits(state, { paceMs, maxParallel }), ...updated };
  } catch (error) {
    failure = error;
    failed = true;
  }
  if (held) {
    try { held.release(); } catch (error) { if (!failed) failure = error; failed = true; }
  }
  if (failed) {
    warnSharedThrottle(host, failure);
    return skipped();
  }
  return result;
}

/**
 * Record one host bot signal and return its effective shared throttle. Our own pages (isOurs) refuse nobody: a slow load or an odd page there is no signal, only an
 * answer that asks for less (429, 503 with Retry-After: kind 'asked'). Counted as one, a few loads that ran out of time put every later check of our pages 15 s apart.
 */
export async function recordLiveBotSignal(url, options = {}) {
  const host = liveHost(url);
  if (options?.kind !== 'asked' && isOurs(url)) return { backedOff: false };
  let retryAfterMs;
  const state = await updateAdaptiveThrottle(url, (shared, {
    observedAt, appliedAt, paceMs, maxParallel,
  }) => {
    retryAfterMs = Number.isFinite(options.retryAfterMs)
      ? Math.max(0, Math.min(LIVE_RETRY_AFTER_MAX_MS, options.retryAfterMs)) : undefined;
    if (options.kind === 'transport' && !shared.adaptive.answered) return { backedOff: false };
    if (retryAfterMs !== undefined) {
      shared.adaptive.holdUntil = Math.max(shared.adaptive.holdUntil ?? 0, appliedAt + retryAfterMs);
    }
    if (Number.isFinite(shared.adaptive.lastBackoffAt) && observedAt <= shared.adaptive.lastBackoffAt) return { backedOff: false };
    const before = adaptiveLimits(shared, { paceMs, maxParallel });
    shared.adaptive.signalSeen = true;
    shared.adaptive.successes = 0;
    shared.adaptive.lastBackoffAt = appliedAt;
    if (before.paceMs > 0) shared.adaptive.paceMs = Math.min(LIVE_BACKOFF_MAX_MS, before.paceMs * 2);
    const after = adaptiveLimits(shared, { paceMs, maxParallel });
    return { backedOff: after.paceMs > before.paceMs || after.maxParallel < before.maxParallel };
  }, options);
  if (host && state.backedOff) {
    const retryAfter = retryAfterMs === undefined ? '' : ` (Retry-After ${retryAfterMs / 1000} s honoured)`;
    console.error(`[live-session] ${host}: bot signal seen — one navigation at a time, ${state.paceMs} ms apart from now on${retryAfter}`);
  }
  return state;
}

/**
 * Record one successful host navigation and return its effective shared throttle. Recovery mirrors the backoff, pace
 * first: every LIVE_RECOVERY_SUCCESSES clean navigations halve the pace down to the configured floor; with the pace back
 * at the floor, one more such window clears the signal and restores the configured parallelism.
 */
export async function recordLiveNavigationSuccess(url, options = {}) {
  const host = liveHost(url);
  const state = await updateAdaptiveThrottle(url, (shared, {
    observedAt, paceMs, maxParallel,
  }) => {
    shared.adaptive.answered = true;
    if (Number.isFinite(shared.adaptive.lastBackoffAt) && observedAt <= shared.adaptive.lastBackoffAt) return { backedOff: false, recovered: false };
    shared.adaptive.successes += 1;
    const before = adaptiveLimits(shared, { paceMs, maxParallel });
    let recovered = false;
    if (shared.adaptive.successes >= LIVE_RECOVERY_SUCCESSES) {
      if (before.paceMs > paceMs && paceMs > 0) shared.adaptive.paceMs = Math.max(paceMs, Math.floor(before.paceMs / 2));
      else if (shared.adaptive.signalSeen) { shared.adaptive.signalSeen = false; recovered = true; }
      shared.adaptive.successes = 0;
    }
    return { backedOff: false, recovered };
  }, options);
  if (host && state.recovered) {
    console.error(`[live-session] ${host}: ${LIVE_RECOVERY_SUCCESSES} clean navigations at ${state.paceMs} ms — ${state.maxParallel} in flight again`);
  }
  return state;
}

async function acquireLiveNavigation(page, url, options = {}) {
  const host = liveHost(url);
  if (!host) return { wait: 0, release: async () => {} };
  let hostDir; let waiterId; let clock;
  let queued = false;
  let totalWait = 0;
  try {
    const {
      paceMs = livePaceMs(), maxParallel = liveMaxParallel(), now = Date.now, stateRoot,
      pid = process.pid, pidAlive = pidIsAlive, pollMs: configuredPollMs = LIVE_LOCK_POLL_MS,
      leaseMs = LIVE_LEASE_MS_DEFAULT, maxWaitMs = liveMaxWaitMs(), adaptiveTtlMs = liveStateTtlMs(),
    } = options;
    const pollMs = Number.isFinite(configuredPollMs) && configuredPollMs > 0
      ? Math.max(1, Math.floor(configuredPollMs)) : LIVE_LOCK_POLL_MS;
    hostDir = liveHostStateDir(url, { stateRoot });
    if (!(paceMs > 0) && !(maxParallel > 0)) {
      try {
        const observedAt = now();
        const state = cleanThrottleState(readThrottleState(hostDir, host), pidAlive, observedAt, adaptiveTtlMs);
        if (!Number.isFinite(state.adaptive.holdUntil) || state.adaptive.holdUntil <= observedAt) {
          return { wait: 0, release: async () => {} };
        }
      } catch (error) {
        warnSharedThrottle(host, error);
        return { wait: 0, release: async () => {} };
      }
    }
    waiterId = `${pid}-${crypto.randomBytes(10).toString('hex')}`;
    let logicalNow = now();
    clock = () => Math.max(now(), logicalNow);
    const configured = { paceMs, maxParallel };
    const reachedCeiling = () => maxWaitMs > 0 && totalWait >= maxWaitMs;
    const currentLimits = () => adaptiveLimits(readThrottleState(hostDir, host), configured);
    const sleep = async (ms, limits = currentLimits()) => {
      const remaining = maxWaitMs > 0 ? Math.max(0, maxWaitMs - totalWait) : Infinity;
      if (remaining === 0) {
        const delay = Math.max(1, Math.min(ms, pollMs));
        const startedAt = clock();
        await page.waitForTimeout(delay);
        logicalNow = Math.max(logicalNow, startedAt + delay);
        return;
      }
      const delay = Math.max(1, Math.min(ms, remaining));
      const startedAt = clock();
      logSharedWait(host, limits.paceMs, limits.maxParallel, delay);
      await page.waitForTimeout(delay);
      totalWait += delay;
      logicalNow = Math.max(logicalNow, startedAt + delay);
    };
    const enqueue = (state) => {
      const queuedAt = clock();
      const ticket = state.nextTicket;
      state.nextTicket += 1;
      state.waiters.push({
        id: waiterId, pid, ticket, queuedAt, seenAt: queuedAt,
      });
      queued = true;
    };
    const proceedWithoutLease = async () => {
      const state = cleanThrottleState(readThrottleState(hostDir, host), pidAlive, clock(), adaptiveTtlMs);
      state.waiters = state.waiters.filter((w) => w.id !== waiterId);
      writeThrottleState(hostDir, state);
      queued = false;
      logMaxWait(host, totalWait);
      return { wait: totalWait, release: async () => {} };
    };
    const lock = async () => {
      let waited = 0;
      while (waited <= LIVE_BOOKKEEPING_WAIT_MS) {
        const held = tryAcquireLiveLock(hostDir, { now: clock, pid, pidAlive });
        if (held) return held;
        if (reachedCeiling()) return null;
        const remaining = LIVE_BOOKKEEPING_WAIT_MS - waited;
        if (remaining <= 0) throw new Error(`shared throttle lock wait exceeded ${LIVE_BOOKKEEPING_WAIT_MS} ms`);
        const delay = Math.min(pollMs, remaining, maxWaitMs > 0 ? maxWaitMs - totalWait : Infinity);
        await sleep(delay);
        waited += delay;
      }
      return null;
    };

    let held = await lock();
    if (!held) {
      logMaxWait(host, totalWait);
      return { wait: totalWait, release: async () => {} };
    }
    try {
      if (reachedCeiling()) return await proceedWithoutLease(held);
      const state = cleanThrottleState(readThrottleState(hostDir, host), pidAlive, clock(), adaptiveTtlMs);
      enqueue(state);
      writeThrottleState(hostDir, state);
    } finally { held.release(); }

    while (true) {
      held = await lock();
      if (!held) {
        logMaxWait(host, totalWait);
        throw new Error('shared throttle lock unavailable at the slot wait ceiling');
      }
      let decision;
      let limits;
      try {
        if (reachedCeiling()) return await proceedWithoutLease(held);
        const state = cleanThrottleState(readThrottleState(hostDir, host), pidAlive, clock(), adaptiveTtlMs);
        limits = adaptiveLimits(state, configured);
        decision = liveThrottleDecision(state, waiterId, clock(), {
          ...limits, pollMs, leaseMs,
        });
        if (decision.requeue) {
          enqueue(decision.state);
          logRequeued(host);
        }
        writeThrottleState(hostDir, decision.state);
      } finally { held.release(); }
      if (decision.canStart) {
        queued = false;
        const holdsLease = limits.maxParallel > 0;
        return {
          wait: totalWait,
          release: async () => {
            if (!holdsLease) return;
            // Best effort: a lease that cannot be handed back (the lock held by another process past the wait
            // ceiling, an unwritable state file) expires on its own at expiresAt; a navigation that succeeded
            // never fails on the bookkeeping.
            try {
              const releaseLock = await lock();
              if (!releaseLock) throw new Error('shared throttle lease release lock unavailable at the slot wait ceiling');
              try {
                const state = cleanThrottleState(readThrottleState(hostDir, host), pidAlive, clock(), adaptiveTtlMs);
                state.active = state.active.filter((a) => a.id !== waiterId);
                writeThrottleState(hostDir, state);
              } finally { releaseLock.release(); }
            } catch (error) { warnSharedThrottle(host, error); }
          },
        };
      }
      await sleep(Math.min(decision.waitMs, Math.floor(LIVE_WAITER_STALE_MS / 2)), limits);
    }
  } catch (e) {
    if (queued) {
      try {
        const held = tryAcquireLiveLock(hostDir, { now: clock });
        if (held) {
          try {
            const state = readThrottleState(hostDir, host);
            state.waiters = state.waiters.filter((w) => w.id !== waiterId);
            state.active = state.active.filter((a) => a.id !== waiterId);
            writeThrottleState(hostDir, state);
          } finally { held.release(); }
        }
      } catch { /* stale waiters and leases expire if cleanup is unavailable */ }
    }
    warnSharedThrottle(host, e);
    return { wait: totalWait, release: async () => {} };
  }
}

/**
 * Pure: the slot a navigation takes given the host's next free time (`nextFree`, ms epoch, undefined for a host never
 * navigated), `now` and the pace → { wait, nextFree }: wait = how long to hold before navigating (0 when the host is
 * free), nextFree = when the host is free again. A pace of 0 (or less, or not a number) never waits.
 */
export function paceSlot(nextFree, now, paceMs) {
  if (!(Number.isFinite(paceMs) && paceMs > 0)) return { wait: 0, nextFree: now };
  const at = Math.max(now, Number.isFinite(nextFree) ? nextFree : 0);
  return { wait: at - now, nextFree: at + paceMs };
}
/**
 * Hold `page` until the host of `url` is free, reserve a shared start, then release the in-flight lease immediately.
 * Existing callers that pace before their own goto retain that behavior; runLiveNavigation holds the lease around
 * the operation and is the path used by gotoLive and the crawler. Returns the total milliseconds waited.
 */
export async function paceLiveNavigation(page, url, options = {}) {
  const lease = await acquireLiveNavigation(page, url, options);
  await lease.release();
  return lease.wait;
}

const recordedLiveResponses = new WeakSet();
/** Whether this response's transport signal has already been accounted for, including immutable responses. */
export const liveResponseSignalRecorded = (response) => Boolean(response && (recordedLiveResponses.has(response) || response.liveSignalRecorded));

const navigating = new AsyncLocalStorage();
/** Does the caller run inside a live navigation already? Then it has its lease. */
export const isNavigating = () => navigating.getStore() === true;
/** Run one live navigation under the shared per-host pace and in-flight lease. */
export async function runLiveNavigation(page, url, navigate, options = {}) {
  if (isLiveHttpUrl(url)) refuseStopped(url, { headed: true }); // a stop that is not final is gotoLive's and the crawler's own: they know their tier
  meetHost(page, url, options);
  const lease = await acquireLiveNavigation(page, url, options);
  try {
    let response;
    try {
      response = await navigating.run(true, navigate);
    } catch (error) {
      try {
        if (isTransportError(error)) await recordLiveBotSignal(url, options == null ? options : { ...options, kind: 'transport' });
      } catch (bookkeepingError) { warnSharedThrottle(liveHost(url), bookkeepingError); }
      throw error;
    }
    try {
      const responseUrl = response && typeof response.url === 'function' ? response.url() : url;
      if (liveHost(url) && liveHost(responseUrl) && response && typeof response.status === 'function' && !liveResponseSignalRecorded(response)) {
        const status = response.status();
        const headers = typeof response.headers === 'function' ? response.headers() || {} : {};
        const retryAfterHeader = Object.entries(headers)
          .find(([name]) => name.toLowerCase() === 'retry-after');
        if (status === 429 || (status === 503 && retryAfterHeader)) {
          const retryAfterMs = parseRetryAfter(retryAfterHeader && retryAfterHeader[1], options.now || Date.now);
          recordedLiveResponses.add(response);
          try { Object.defineProperty(response, 'liveSignalRecorded', { value: true }); }
          catch { /* immutable responses retain the mark in recordedLiveResponses */ }
          await recordLiveBotSignal(url, { ...options, retryAfterMs, kind: 'asked' });
        }
      }
    } catch (error) { warnSharedThrottle(liveHost(url), error); }
    return response;
  } finally { await lease.release(); }
}

function parseRetryAfter(value, now) {
  if (typeof value !== 'string' || !value.trim()) return undefined;
  const text = value.trim();
  let delay;
  if (/^\d+(?:\.\d+)?$/.test(text)) delay = Number(text) * 1000;
  else {
    // HTTP-date begins with a weekday, not a signed number accepted by Date.parse.
    if (!/^[A-Za-z]{3,9}[ ,]/.test(text)) return undefined;
    const at = Date.parse(text);
    if (!Number.isFinite(at)) return undefined;
    delay = Math.max(0, at - now());
  }
  return Math.min(LIVE_RETRY_AFTER_MAX_MS, delay);
}

/** Whether an error is a Playwright timeout or a browser transport failure. */
export function isTransportError(error) {
  if (!error) return false;
  if (error.name === 'TimeoutError') return true;
  const message = String(error.message || error);
  if (/Timeout \d+ms exceeded/.test(message)) return true;
  return /net::(?:ERR_CONNECTION_[A-Z_]+|ERR_TIMED_OUT|ERR_EMPTY_RESPONSE|ERR_HTTP2_PROTOCOL_ERROR|ERR_QUIC_PROTOCOL_ERROR|ERR_SSL_PROTOCOL_ERROR|ERR_NETWORK_CHANGED)\b/.test(message);
}

/** Forget process-local log and write-rate memory; shared disk state intentionally remains owned by all processes. */
const lastStateWriteByHost = new Map();
const stateWriteQueueByHost = new Map();
export function resetLivePacing() {
  pacedHosts.clear();
  requeuedHosts.clear();
  maxWaitHosts.clear();
  throttleWarningHosts.clear();
  stateSaveWarningHosts.clear();
  lastStateWriteByHost.clear();
  stateWriteQueueByHost.clear();
}

function liveStorageState(url, options = {}) {
  const host = liveHost(url);
  if (!host) return null;
  let file = host;
  try {
    const { stateRoot, now = Date.now, ttlMs = liveStateTtlMs(), env = process.env } = options;
    const hostDir = liveHostStateDir(url, { stateRoot });
    if (!liveStateEnabled(env)) return null;
    file = path.join(hostDir, 'storage-state.json');
    if (!existsSync(file) || now() - statSync(file).mtimeMs > ttlMs) return null;
    const state = JSON.parse(readFileSync(file, 'utf8'));
    return {
      cookies: Array.isArray(state.cookies) ? state.cookies : [],
      origins: Array.isArray(state.origins) ? state.origins : [],
    };
  } catch (e) {
    console.error(`[live-session] WARNING: cannot read shared browser state ${file}: ${String(e && e.message ? e.message : e).split('\n')[0]}`);
    return null;
  }
}

function storageStateForHost(state, url) {
  const target = new URL(url);
  const hostname = target.hostname.toLowerCase();
  const cookies = (Array.isArray(state.cookies) ? state.cookies : []).filter((cookie) => {
    const domain = String(cookie.domain || '').toLowerCase().replace(/^\./, '');
    return domain && (hostname === domain || hostname.endsWith(`.${domain}`));
  });
  const origins = (Array.isArray(state.origins) ? state.origins : []).filter((origin) => {
    try { return new URL(origin.origin).host.toLowerCase() === target.host.toLowerCase(); } catch { return false; }
  });
  return { cookies, origins };
}

// A drop (dropLiveStorageState) starts a new generation of the host's jar, counted in a file beside it, so every
// process sees it. A context made before the drop still holds the dropped cookies: it never saves again. The jar and
// its generation are read and written together under the host's lock (withJarLock), never across an await.
function jarGeneration(hostDir) {
  let text;
  try { text = readFileSync(path.join(hostDir, 'storage-generation'), 'utf8'); } catch (e) { if (e && e.code === 'ENOENT') return 0; throw e; }
  const generation = Number(text);
  if (!Number.isSafeInteger(generation) || generation < 0) throw new Error('the storage-generation file is unreadable: nothing is saved until the next drop rewrites it');
  return generation;
}
async function withJarLock(hostDir, work) {
  let held; let waited = 0;
  while (!(held = tryAcquireLiveLock(hostDir))) {
    if (waited >= LIVE_BOOKKEEPING_WAIT_MS) throw new Error(`shared browser state lock wait exceeded ${LIVE_BOOKKEEPING_WAIT_MS} ms`);
    await new Promise((resolve) => { setTimeout(resolve, LIVE_LOCK_POLL_MS); });
    waited += LIVE_LOCK_POLL_MS;
  }
  try { return work(); } finally { held.release(); }
}
const contextGenerations = new WeakMap(); // context → Map(host → the jar's generation when the context first met the host)
function contextGeneration(context, host, current) {
  let byHost = contextGenerations.get(context);
  if (!byHost) { byHost = new Map(); contextGenerations.set(context, byHost); }
  if (!byHost.has(host)) byHost.set(host, current);
  return byHost.get(host);
}
// A context meets a host at its first navigation there (a roster with the apex and `www.`), before any save.
function meetHost(page, url, options) {
  try {
    const context = typeof page?.context === 'function' ? page.context() : null;
    const host = liveHost(url);
    if (!host || !context || typeof context !== 'object' || contextGenerations.get(context)?.has(host)) return;
    contextGeneration(context, host, jarGeneration(liveHostStateDir(url, { stateRoot: options?.stateRoot })));
  } catch { /* an unreadable generation: the save reports it */ }
}

/**
 * Persist a page or context's Playwright storage state to its host jar, atomically and rate-limited per process.
 * Returns true when a file was written. A context older than the jar's last drop writes nothing.
 */
export async function persistLiveStorageState(pageOrContext, url, options = {}) {
  const host = liveHost(url);
  if (!host) return false;
  let write;
  try {
    const {
      stateRoot, now = Date.now, writeIntervalMs = LIVE_STATE_WRITE_INTERVAL_MS, env = process.env,
      waitForRateLimit = false,
    } = options;
    if (!liveStateEnabled(env)) return false;
    const context = typeof pageOrContext?.storageState === 'function'
      ? pageOrContext : typeof pageOrContext?.context === 'function' ? pageOrContext.context() : null;
    if (!context || typeof context.storageState !== 'function') return false;
    const previous = stateWriteQueueByHost.get(host) || Promise.resolve();
    write = previous.catch(() => {}).then(async () => {
      let at = now();
      const last = lastStateWriteByHost.get(host);
      const remaining = Number.isFinite(last) ? Math.max(0, writeIntervalMs - (at - last)) : 0;
      if (remaining > 0) {
        if (!waitForRateLimit) return false;
        if (typeof pageOrContext?.waitForTimeout === 'function') await pageOrContext.waitForTimeout(remaining);
        else await new Promise((resolve) => { setTimeout(resolve, remaining); });
        at = Math.max(now(), last + writeIntervalMs);
      }
      const hostDir = liveHostStateDir(url, { stateRoot });
      const state = storageStateForHost(await context.storageState(), url);
      // checked when the jar is written, not before the browser answered: a drop in between wins
      const written = await withJarLock(hostDir, () => {
        const generation = jarGeneration(hostDir);
        if (contextGeneration(context, host, generation) < generation) return false;
        atomicWriteJson(path.join(hostDir, 'storage-state.json'), state);
        return true;
      });
      if (written) lastStateWriteByHost.set(host, at);
      return written;
    });
    stateWriteQueueByHost.set(host, write);
    return await write;
  } catch (error) {
    warnStateSave(host, error);
    return false;
  } finally {
    if (write && stateWriteQueueByHost.get(host) === write) stateWriteQueueByHost.delete(host);
  }
}

// The cookies a browser earned by solving a challenge: dropped with the rest, the next context could not get past
// an edge that headless reloads do not clear. Not checked on a site that rate-limits by this cookie.
const CLEARANCE_COOKIES = new Set(['cf_clearance']);
/**
 * Drop a host's cookies and origins from its jar: a page that answered a denial holds denied cookies, and a later
 * context or process must not start with them. Every context that met the host before the drop stops saving
 * (jarGeneration), a save in flight included.
 * Clearance cookies (CLEARANCE_COOKIES) stay, at the jar's age. Returns true when the jar changed.
 */
export async function dropLiveStorageState(url, options = {}) {
  const host = liveHost(url);
  if (!host) return false;
  try {
    const { stateRoot, now = Date.now, ttlMs = liveStateTtlMs(), env = process.env } = options;
    if (!liveStateEnabled(env)) return false;
    const hostDir = liveHostStateDir(url, { stateRoot });
    return await withJarLock(hostDir, () => {
      let previous = 0;
      try { previous = jarGeneration(hostDir); } catch { /* unreadable: the clock is past every earlier generation */ }
      atomicWriteJson(path.join(hostDir, 'storage-generation'), Math.max(previous + 1, Date.now()));
      const file = path.join(hostDir, 'storage-state.json');
      if (!existsSync(file)) return false;
      const { mtime, mtimeMs } = statSync(file);
      let jar = null;
      try { jar = JSON.parse(readFileSync(file, 'utf8')); } catch { /* an unreadable jar is dropped whole */ }
      const cookies = jar && Array.isArray(jar.cookies) ? jar.cookies : [];
      const kept = now() - mtimeMs > ttlMs ? [] : cookies.filter((cookie) => CLEARANCE_COOKIES.has(cookie.name));
      if (!kept.length) { rmSync(file, { force: true }); return true; }
      if (kept.length === cookies.length && !(jar.origins || []).length) return false; // nothing but clearance cookies
      atomicWriteJson(file, { cookies: kept, origins: [] });
      utimesSync(file, mtime, mtime); // the kept cookies are as old as the jar was: the TTL still counts from there
      return true;
    });
  } catch (error) {
    warnStateSave(host, error);
    return false;
  }
}

// ---- identity: what the browser is, said once, derived never invented ----------------------------------------------
/** Whether the existing automation-signal handling is active; only STARDUST_STEALTH=0 disables it. */
export const stealthEnabled = () => process.env.STARDUST_STEALTH !== '0';
let stealthDisabledReported = false;
function reportStealthDisabled() {
  if (!stealthDisabledReported) {
    stealthDisabledReported = true;
    console.error('[live-session] STARDUST_STEALTH=0: automation-signal handling is OFF for this process');
  }
}

/** process.platform → the sec-ch-ua-platform label: darwin → macOS, win32 → Windows, anything else → Linux. */
export function platformLabel(platform = process.platform) {
  if (platform === 'darwin') return 'macOS';
  if (platform === 'win32') return 'Windows';
  return 'Linux';
}

/** The Chrome/Chromium major of a version string ('156.0.8078.74' → '156') or of a UA ('… Chrome/156.0.0.0 …'); null when absent. */
export function chromeMajor(s) {
  const m = String(s ?? '').match(/(?:Chrome|Chromium|CriOS|HeadlessChrome)\/(\d+)/) || String(s ?? '').match(/^(\d+)\.\d+/);
  return m ? m[1] : null;
}

/** The running browser's user agent without the headless token, cached once per browser. */
export async function browserUserAgent(browser) {
  if (Object.hasOwn(browser, 'stardustUserAgent')) return browser.stardustUserAgent;
  const pending = (async () => {
    let resolved = null;
    if (typeof browser.newBrowserCDPSession === 'function') {
      try {
        const cdp = await browser.newBrowserCDPSession();
        let userAgent;
        try {
          ({ userAgent } = await cdp.send('Browser.getVersion'));
        } finally {
          await cdp.detach();
        }
        if (typeof userAgent === 'string') resolved = userAgent.replace(/\bHeadlessChrome\//, 'Chrome/');
      } catch { /* browser.version() fallback below */ }
    }
    if (!resolved) {
      let major = null;
      try {
        major = chromeMajor(typeof browser.version === 'function' ? browser.version() : '');
      } catch { /* no readable browser version */ }
      if (major) {
        const token = process.platform === 'darwin'
          ? 'Macintosh; Intel Mac OS X 10_15_7'
          : process.platform === 'win32' ? 'Windows NT 10.0; Win64; x64' : 'X11; Linux x86_64';
        resolved = `Mozilla/5.0 (${token}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
      }
    }
    return resolved;
  })();
  browser.stardustUserAgent = pending;
  const resolved = await pending;
  browser.stardustUserAgent = resolved;
  return resolved;
}

/**
 * The identity the context's document headers state, or null for "the browser's own hints ride untouched".
 * Without a caller UA: the real-Chrome tiers ('chrome' / 'chrome-window') → { major: browser.version()'s major,
 * platform: the running OS, chrome: true } — exactly what the binary itself sends, so stating it is honest; any other
 * tier → null (a bundled Chromium announces its own brands, which this module must not rewrite into Chrome's).
 * With a caller UA: the major and platform read from the UA string, chrome = it names Chrome; a UA without a Chrome
 * token → null (nothing honest to derive).
 */
export function browserIdentity(browser, { ua = null, platform = process.platform } = {}) {
  if (ua) {
    const major = chromeMajor(ua);
    if (!major) return null;
    const p = /Windows/i.test(ua) ? 'win32' : /Macintosh|Mac OS X/i.test(ua) ? 'darwin' : /Linux|X11|Android/i.test(ua) ? 'linux' : platform;
    return { major, platform: platformLabel(p), chrome: /(?<!Headless)Chrome\//.test(ua) };
  }
  const tier = browserTier(browser);
  if (tier !== 'chrome' && tier !== 'chrome-window') return null;
  const major = chromeMajor(typeof browser.version === 'function' ? browser.version() : '');
  return major ? { major, platform: platformLabel(platform), chrome: true } : null;
}

// 'en' → the exact field-proven value ('en-US,en;q=0.9' — the B-probe that
// turned a nonprofit site's 403 into a 200); a regioned tag keeps its base as fallback.
function acceptLanguage(locale) {
  const tag = locale === 'en' ? 'en-US' : locale;
  const base = tag.split('-')[0];
  return tag === base ? tag : `${tag},${base};q=0.9`;
}

/**
 * Is this a LIVE http(s) URL (not localhost)? The callers key two defaults
 * off it: waitUntil (via defaultWaitUntil below) and the timed-modal late
 * window (0 on local targets — a prototype's overlays are not timed
 * third-party scripts, they render immediately).
 */
export function isLiveHttpUrl(url) {
  try {
    const u = new URL(url);
    const hostname = u.hostname.toLowerCase().replace(/\.$/, '');
    const local = hostname === 'localhost' || hostname.endsWith('.localhost')
      || /^127\./.test(hostname) || /^\[::ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4}\]$/.test(hostname)
      || ['[::1]', '0.0.0.0'].includes(hostname);
    return (u.protocol === 'http:' || u.protocol === 'https:') && !local;
  } catch { return false; }
}

// EDS/Helix build + preview origins (…aem.page / …aem.live / …hlx.page /
// …hlx.live) — they decorate asynchronously after domcontentloaded, so an
// inventory taken at domcontentloaded measures the undecorated page.
export const EDS_HOST_RE = /(^|\.)(aem|hlx)\.(page|live)$/i;

/**
 * The SINGLE default-waitUntil rule for every probe (--wait-until always
 * overrides). Three tiers:
 *   - localhost/127.0.0.1 (and file:) → 'networkidle' — local prototypes/
 *     harnesses, unchanged legacy behavior;
 *   - EDS build/preview origins (hostname ends in .aem.page / .aem.live /
 *     .hlx.page / .hlx.live) → 'networkidle' — they decorate async and
 *     reliably reach networkidle; measuring them at domcontentloaded reads
 *     the pre-decoration DOM (flaky false reds / FONT FORK on deploy Step 10);
 *   - all other live http(s) → 'domcontentloaded' — the field-proven live-site
 *     rule (analytics beacons never reach networkidle; hard timeout otherwise).
 */
export function defaultWaitUntil(url) {
  if (!isLiveHttpUrl(url)) return 'networkidle';
  try {
    if (EDS_HOST_RE.test(new URL(url).hostname)) return 'networkidle';
  } catch { /* unparseable — fall through to the live default */ }
  return 'domcontentloaded';
}

/**
 * The standard header set every real Chrome sends on a navigation and a bare Playwright context can omit
 * (the bundled headless shell sends no Accept-Language at all). A UA alone is NOT sufficient against
 * Akamai-class bot management (F-R1); these headers are the other half. The sec-ch-ua* client hints are
 * stated ONLY from a given `identity` ({ major, platform, chrome } — browserIdentity); with none, the trio
 * is left out and the browser's own hints ride (newLiveContext merges over the request's headers).
 */
export function standardHeaders(locale = 'en', identity = null) {
  const headers = {
    Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,*/*;q=0.8',
    'Accept-Language': acceptLanguage(locale),
    'Upgrade-Insecure-Requests': '1',
  };
  if (identity && identity.major) {
    const brands = [`"Chromium";v="${identity.major}"`, '"Not:A-Brand";v="8"'];
    if (identity.chrome) brands.push(`"Google Chrome";v="${identity.major}"`);
    headers['sec-ch-ua'] = brands.join(', ');
    headers['sec-ch-ua-mobile'] = '?0';
    headers['sec-ch-ua-platform'] = `"${identity.platform || platformLabel()}"`;
  }
  return headers;
}

/**
 * Ready-to-spread options for browser.newContext(): the standard headers, userAgent ONLY when the caller passed one,
 * viewport, and navigator.language coherence when a locale is pinned. newLiveContext resolves the browser default
 * before calling this helper. Callers add their own instrument-specific options (reducedMotion etc.).
 * NOTE: newLiveContext strips extraHTTPHeaders back out and delivers the header set per-request instead
 * (document requests only — F-B2 below); spreading these options raw would re-introduce the font-fork trap.
 */
export function contextOptions({ ua, locale, viewport, identity = null } = {}) {
  const opts = { extraHTTPHeaders: standardHeaders(locale || 'en', identity) };
  if (ua) opts.userAgent = ua;
  if (locale) opts.locale = locale === 'en' ? 'en-US' : locale;
  if (viewport) opts.viewport = viewport;
  return opts;
}

/**
 * newContext + contextOptions, resolving userAgent to the caller's `ua` or the cached browserUserAgent. Header identity
 * still receives the caller's `ua`: real-Chrome tiers state their version and OS, while bundled Chromium hints ride.
 * The existing navigator.webdriver spoof lands on every context unless STARDUST_STEALTH=0. Extra Playwright context
 * options pass through (reducedMotion, ...). ours = the address when the context is for a page of ours (keepIn).
 */
export async function newLiveContext(browser, {
  ua, locale, viewport, authOrigin, authHeader, storageState, stateUrl, stateRoot, stateNow, stateTtlMs, stateEnv, ours = null, ...rest
} = {}) {
  // F-B2 (financial-services site, 2026-08-25): the standard header set must ride on
  // DOCUMENT requests only. Forcing it via extraHTTPHeaders on every request
  // makes cross-origin CORS-mode subresource fetches (Typekit/webfont CDNs)
  // non-simple; they die with net::ERR_FAILED and the live capture silently
  // renders FALLBACK type — an asymmetric false measurement (the prototype
  // side loads the same kit fine). Bot-manager fingerprinting happens on the
  // navigation request, which still carries the full set below.
  const resolvedUa = ua || await browserUserAgent(browser);
  const { extraHTTPHeaders, ...base } = contextOptions({ ua: resolvedUa, locale, viewport, identity: browserIdentity(browser, { ua }) });
  // the jar and its generation, read as one pair: a context never holds dropped cookies under the new generation
  let generation = null; let sharedState = null;
  const stateHost = liveHost(stateUrl);
  if (stateHost) {
    try {
      if (liveStateEnabled(stateEnv)) {
        const hostDir = liveHostStateDir(stateUrl, { stateRoot });
        await withJarLock(hostDir, () => {
          generation = jarGeneration(hostDir);
          if (storageState === undefined) sharedState = liveStorageState(stateUrl, { stateRoot, now: stateNow, ttlMs: stateTtlMs, env: stateEnv });
        });
      }
    } catch (error) {
      warnStateSave(stateHost, error);
      generation = -1; sharedState = null; // no pair could be read: this context starts clean and never saves
    }
  }
  const ctx = await browser.newContext({
    ...rest,
    ...base,
    ...(storageState !== undefined ? { storageState } : sharedState ? { storageState: sharedState } : {}),
  });
  await ctx.route('**/*', (route) => {
    if (route.request().resourceType() === 'document') {
      route.continue({ headers: { ...route.request().headers(), ...extraHTTPHeaders } });
    } else {
      route.continue();
    }
  });
  await withoutFeedback(ctx);
  if (stealthEnabled()) {
    await ctx.addInitScript(() => {
      Object.defineProperty(navigator, 'webdriver', { get: () => undefined });
    });
  } else reportStealthDisabled();
  if (authOrigin && authHeader) await attachOriginAuth(ctx, authOrigin, authHeader);
  if (generation !== null) contextGeneration(ctx, stateHost, generation);
  if (ours) await keepIn(ctx, ours);
  return ctx;
}

/**
 * For a page of ours, never for the source: its telemetry (sampleRUM in aem.js) counts about one page view in a hundred, by chance. That view loads one more
 * script, waits for its timer of 10 s and can draw something else, and a check would be counted as a visitor. This is the switch of that code itself, as a
 * script for the context: nothing is chosen, loaded or sent, so nothing is refused either. What the page sets there is ignored; no other telemetry is touched.
 */
export const uncountedScript = (url) => `if (location.origin === ${JSON.stringify(new URL(url).origin)}) Object.defineProperty(window, 'SAMPLE_PAGEVIEWS_AT_RATE', { get: () => 'off', set() {}, configurable: true });`;
export const uncounted = async (context, url) => { await context.addInitScript({ content: uncountedScript(url) }); await keepIn(context, url); };

/**
 * Services that only count, record or advertise: a request to one of them is a hit in the customer's own figures. Narrower than class T of
 * dynamics/scripts/vendors.json, which also has what a visitor sees (consent question, chat, reviews, feeds, forms) and what changes the page (A/B tests):
 * those stay out. A row of vendors.json that only measures belongs here too.
 */
const MEASURING_HOSTS = `googletagmanager.com google-analytics.com analytics.google.com googleadservices.com googlesyndication.com doubleclick.net adobedtm.com tiqcdn.com tealiumiq.com
  ensighten.com commander1.com tagcommander.com demdex.net sc.omtrdc.net adobedc.net everesttech.net hotjar.com hotjar.io crazyegg.com clarity.ms fullstory.com mouseflow.com contentsquare.net
  quantummetric.com logrocket.io logrocket.com smartlook.com glassboxdigital.io decibelinsight.net owox.com munchkin.marketo.net mktoresp.com hs-analytics.net hscollectedforms.net track.hubspot.com
  demandbase.com company-target.com zoominfo.com zi-scripts.com dynatrace.com ruxit.com js-agent.newrelic.com nr-data.net go-mpulse.net pingdom.net datadoghq.com datadoghq.eu datadoghq-browser-agent.com
  browser-intake-datadoghq.com browser-intake-datadoghq.eu sentry.io sentry-cdn.com bugsnag.com rollbar.com adsrvr.org criteo.com criteo.net bat.bing.com snap.licdn.com ads.linkedin.com ads-twitter.com
  analytics.twitter.com alb.reddit.com amazon-adsystem.com analytics.tiktok.com ct.pinterest.com adnxs.com rubiconproject.com quantserve.com quantcount.com trc.taboola.com tr.outbrain.com amplify.outbrain.com`.split(/\s+/);
/** The same services at an address that also serves other things, or at the customer's own. */
const MEASURING_PATHS = /\/b\/ss\/|\/gtm\.js\?(.*&)?id=GTM-|\/gtag\/js\?|\/g\/collect\?|^(www\.)?google\.[a-z.]+\/(ccm|pagead|rmkt|ads|measurement)\/|^(www\.)?facebook\.com\/tr[/?]|^connect\.facebook\.net\/(signals\/|.*fbevents)|^t\.co\/(1\/)?i\/adsct|^(www\.)?linkedin\.com\/px|redditstatic\.com\/ads\//i;
/** Is this address (or a bare host) one of a service that only measures or advertises? Pure. */
export function measures(address) {
  let u; try { u = new URL(/^[a-z]+:\/\//i.test(address) ? address : `https://${address}/`); } catch { return false; }
  return MEASURING_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) || MEASURING_PATHS.test(u.host + u.pathname + u.search);
}
/**
 * Services that lay a survey or a feedback box of their own over the page, when they like and not for every visitor. It is no part of the page: it stands over
 * it in one picture and not in the next, and a page of ours could only draw it. So their script gets an empty answer, on the live page too (newLiveContext):
 * the box never comes, into no picture, no text and no action. The page still ASKS, so its tag is found. Hosts that serve such scripts alone. A form of the site stays, and so does a survey it has
 * put into its text, as a frame ('document') or by a service that is used for that (surveymonkey, typeform: not in this list).
 */
const FEEDBACK_HOSTS = `hotjar.com hotjar.io siteintercept.qualtrics.com kampyle.com digital-cloud.medallia.com digital-cloud.medallia.eu w.usabilla.com survey.survicate.com gateway.foresee.com deploy.mopinion.com cl.qualaroo.com`.split(/\s+/);
/** The service whose box this request would bring, or null. `type` = Playwright's resourceType: a frame is the page's own doing. Pure. */
export function feedbackBox(address, type = 'script') {
  let u; try { u = new URL(address); } catch { return null; } return type === 'document' || !/^https?:$/.test(u.protocol) ? null : FEEDBACK_HOSTS.find((h) => u.hostname === h || u.hostname.endsWith(`.${h}`)) || null;
}
/** Is it a survey the page has put into its text: the frame's document, or what that document loads from the service? It stays, here and on ours. */
function inItsFrame(q) {
  if (!feedbackBox(q.url())) return false; if (q.resourceType() === 'document') return true;
  try { const f = q.frame(); return !!f.parentFrame() && !!feedbackBox(f.url()); } catch { return false; /* a worker's request has no frame */ }
}
const feedbackAsked = new WeakMap(); // live context → Map(service → how often)
/** For a context of the live page: its feedback services get an answer with nothing in it. */
export async function withoutFeedback(context) {
  if (feedbackAsked.has(context)) return; const asked = new Map(); feedbackAsked.set(context, asked);
  await context.route((u) => !!feedbackBox(u.href), (route) => { const q = route.request(); const service = feedbackBox(q.url(), q.resourceType()); if (!service || inItsFrame(q)) return route.fallback(); asked.set(service, (asked.get(service) || 0) + 1); return route.fulfill(nothingAt(q)).catch(() => {}); });
}
/** The feedback services a live page of this context asked for, whose boxes were kept away: { service: times }. */
export const feedbackOf = (context) => Object.fromEntries([...(feedbackAsked.get(context) || [])].sort(([a], [b]) => (a < b ? -1 : 1)));
/** An answer with nothing in it: the page goes on as if the service had come and had nothing to do. No failed request, no broken script, no error. */
function nothingAt(request) {
  const type = request.resourceType(); const origin = request.headers().origin;
  const headers = { 'cache-control': 'no-store', ...(origin ? { 'access-control-allow-origin': origin, 'access-control-allow-credentials': 'true' } : { 'access-control-allow-origin': '*' }) };
  const [contentType, body] = { script: ['text/javascript', ''], document: ['text/html', '<!doctype html><title></title>'], stylesheet: ['text/css', ''], xhr: ['application/json', '{}'], fetch: ['application/json', '{}'], image: ['image/gif', Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64')] }[type] || [];
  return contentType ? { status: 200, headers, contentType, body } : { status: 204, headers };
}
const kept = new WeakMap(); // context → Map(host → how often)
/**
 * For pages of ours, never for the source: what they ask of a measuring or advertising service stays in this browser. A copy of the site that loads the
 * customer's real tags would send a hit with every look of ours, and its timers hold up every picture. The page still ASKS (its `request` event is there, so
 * "only after consent" can be proven), the answer is empty (nothingAt). keptIn(context) = what was asked.
 */
export async function keepIn(context, url) {
  if (!context || typeof context.route !== 'function' || kept.has(context)) return; const asked = new Map(); kept.set(context, asked); const own = new URL(url).origin;
  await context.route((u) => u.origin !== own && (measures(u.href) || !!feedbackBox(u.href)), (route) => { if (inItsFrame(route.request())) return route.fallback(); const { host } = new URL(route.request().url()); asked.set(host, (asked.get(host) || 0) + 1); return route.fulfill(nothingAt(route.request())).catch(() => {}); });
}
/** The measuring services the pages of this context asked for, none of which got the request: { host: times }. */
export const keptIn = (context) => Object.fromEntries([...(kept.get(context) || [])].sort(([a], [b]) => (a < b ? -1 : 1)));
/** The tools that read the source and nothing else: they see it as it is, wherever it is hosted. */
const READS_SOURCE = /^(crawl|style-census|dynamics-detect|snapshot-(api|forms)|spec-|live-snapshot|refusal)/;
/**
 * Is this a page of ours: on this machine or on a preview address of the platform? The front door asks it at every navigation, so no tool can forget
 * keepIn. Not when it is the source itself, which can be hosted there too (stardust/state.json). A build at another address: the tool says so (--build).
 */
export function isOurs(url) {
  try {
    const { protocol, hostname, host } = new URL(url); if (!/^https?:$/.test(protocol) || (isLiveHttpUrl(url) && !EDS_HOST_RE.test(hostname)) || READS_SOURCE.test(path.basename(process.argv[1] || ''))) return false;
    let source = ''; try { source = new URL(JSON.parse(readFileSync('stardust/state.json', 'utf8')).site.originUrl).host; } catch { /* no project here */ }
    return host !== source;
  } catch { return false; }
}
/** keepIn for the page's context when the address is ours. */
export const keepOursIn = async (page, url) => { if (isOurs(url) && typeof page.context === 'function') await keepIn(page.context(), url); };

/**
 * Origin-scoped site auth (protected demo origins: access allow-list + site
 * secret). Resolve from `--auth-header "token …"` or `--token-env NAME`
 * (process.env, then a cwd `.env`; default SITE_TOKEN). Attach through a route
 * filter on ONE origin — never via extraHTTPHeaders: the secret would ride every
 * third-party request and their CORS checks would fail a credentialed request,
 * reporting a vendor error real users never see (recorded on a video vendor's
 * playback API inside a modal). Every origin-reading instrument (stitch-shot,
 * qa, rollout verify, dynamics-check) uses these two.
 */
export function resolveSiteAuth({ authHeader, tokenEnv } = {}) {
  const idx = (k) => process.argv.indexOf(`--${k}`);
  const direct = authHeader || (idx('auth-header') >= 0 ? process.argv[idx('auth-header') + 1] : null);
  if (direct) return direct;
  const name = tokenEnv || (idx('token-env') >= 0 ? process.argv[idx('token-env') + 1] : null) || 'SITE_TOKEN';
  let v = process.env[name];
  if (!v && existsSync('.env')) v = (readFileSync('.env', 'utf8').match(new RegExp(`^${name}=(.*)$`, 'm')) || [])[1];
  if (!v) return null;
  v = v.trim().replace(/^["']|["']$/g, '');
  return /^(token|bearer) /i.test(v) ? v : `token ${v}`;
}
export async function attachOriginAuth(context, origin, headerValue) {
  if (!headerValue || !origin) return;
  const o = new URL(origin).origin;
  await context.route('**/*', (route) => {
    const u = route.request().url();
    if (u === o || u.startsWith(`${o}/`)) route.continue({ headers: { ...route.request().headers(), authorization: headerValue } });
    else route.fallback(); // to the context's other routes (newLiveContext, keepIn)
  });
}

// The marker that classifies a response as a bot-management challenge/block,
// or null. Same semantics as crawl.mjs isChallengeResponse: a bare 403 with
// NO edge signature is a genuine app-level status (fail loud as HTTP, not as
// a challenge — no 12s solve loop on an auth-gated page).
export function challengeMarker(resp) {
  if (!resp) return null;
  const status = resp.status();
  const h = resp.headers();
  // Cloudflare stamps this header specifically on managed/JS-challenge responses.
  if ((h['cf-mitigated'] || '').toLowerCase() === 'challenge') return 'cf-mitigated: challenge';
  // AWS WAF stamps its action (captcha / challenge) on the response it intercepts, whatever the status.
  if (h['x-amzn-waf-action']) return `HTTP ${status} + CloudFront/AWS WAF edge signature (x-amzn-waf-action: ${h['x-amzn-waf-action']})`;
  if (status === 403 || status === 429 || status === 503) {
    const server = (h.server || '').toLowerCase();
    if (h['cf-ray'] || server.includes('cloudflare')) return `HTTP ${status} + Cloudflare edge signature (cf-ray/server)`;
    if (h['x-akamai-transformed'] || server.includes('akamai') || server.includes('edgesuite')) return `HTTP ${status} + Akamai edge signature`;
    if (resp.url().includes('edgesuite.net')) return `HTTP ${status} + errors.edgesuite.net interstitial`;
    if (server.includes('big-ip') || server.includes('bigip') || server.includes('imperva') || h['x-iinfo']) return `HTTP ${status} + F5/Imperva edge signature`;
    // A CloudFront distribution answering 403 itself ("The request could not be satisfied. Request blocked.") is
    // the AWS WAF block after a burst of requests — recorded on a CloudFront-fronted site; the body pair is also
    // a denial signature below. A 403 the origin produced and CloudFront merely relayed carries the same two
    // headers, so the label names the edge, not a verdict on the origin.
    if (status === 403 && (server.includes('cloudfront') || (h['x-cache'] || '').toLowerCase().includes('error from cloudfront'))) return 'HTTP 403 + CloudFront/AWS WAF edge signature (server/x-cache)';
    // no edge signature — a genuine app-level status, not a challenge.
  }
  // Akamai escalates to HTTP 400 {"result":"Bad Request"} after a burst of headless
  // probes (#125): the instruments refused to measure it but never suggested
  // escalation. A 400 stamped by AkamaiGHost is a challenge marker.
  if (status === 400) {
    const server = (h.server || '').toLowerCase();
    if (server.includes('akamaighost') || server.includes('akamai') || h['x-akamai-transformed']) return 'HTTP 400 + Akamai edge signature (bot-management escalation)';
  }
  return null;
}

/** crawl.mjs semantics: is this response a bot-management challenge/block? */
export function isChallengeResponse(response) {
  return challengeMarker(response) !== null;
}

// ---- denial pages: a vendor wall that answers 200 ---------------------------------------------------
// The header marker above only sees 4xx/5xx + an edge signature. A site behind a vendor wall answered a
// headless instrument with HTTP 200 and its denial text ("can't process your request … Incident Number",
// "Access Denied … Reference #", "System Down") — no header to classify, so the gate measured the denial
// page as the source. The page itself is classified instead: a vendor signature in the title / visible
// text / iframe srcs, or a tiny page whose only heading is an error. A single phrase counts only on a page
// under DENIAL_TEXT_MAX_BYTES of text (title, text or iframe src): a full page that mentions "press & hold the
// button", or an article titled "System Down", is no denial page; a pair ("Access Denied" + "Reference #") is
// specific enough anywhere. (No heading: DENIAL_REFERENCE_ID.)
export const DENIAL_TEXT_MAX_BYTES = 2048;
export const DENIAL_CAPTURE_STYLE_OPTION = 1;
// One probe read's deadline (pageDenial): page.evaluate has no timeout of its own, and a renderer stuck in a busy
// loop never answers it — unbounded, the read inside gotoLive would undo the bounded navigation the callers rely on.
export const DENIAL_PROBE_MS = 10000;

const denialSignature = (id, label, all) => Object.freeze({ id, label, all: Object.freeze(all.map((p) => (Array.isArray(p) ? Object.freeze([...p]) : p))) });
/**
 * Vendor denial signatures, first match wins. `all` = phrases that must ALL occur (normalizeDenialText form);
 * an element that is an array lists alternatives (any one occurs). `label` names the vendor text in the marker.
 */
export const DENIAL_SIGNATURES = Object.freeze([
  denialSignature('cant-process', '"can\'t process your request" + "Incident Number"', ["can't process your request", 'incident number']),
  denialSignature('access-denied', '"Access Denied" + "Reference #"', ['access denied', 'reference #']),
  // CloudFront's own 403 body for an AWS WAF block (an origin's error page relayed by CloudFront reads differently)
  denialSignature('cloudfront-blocked', '"The request could not be satisfied" + "Request blocked"', ['the request could not be satisfied', 'request blocked']),
  denialSignature('just-a-moment', '"Just a moment…"', ['just a moment...']),
  // the openresty-style verification interstitial: served 200 to every client, reloads itself every few seconds
  denialSignature('one-moment', '"One moment, please…"', ['one moment, please']),
  denialSignature('request-verified', '"Please wait while your request is being verified"', ['please wait while your request is being verified']),
  denialSignature('press-and-hold', '"Press & Hold"', ['press & hold']),
  denialSignature('incapsula', '"Incapsula"', ['incapsula']),
  denialSignature('datadome', '"DataDome"', [['datadome', 'captcha-delivery.com']]),
  denialSignature('request-unsuccessful', '"Request unsuccessful"', ['request unsuccessful']),
  denialSignature('system-down', '"System Down"', ['system down']),
]);

// These let a real browser through after some seconds, without an answer: no CAPTCHA, even while a frame of the vendor shows.
const PASSES_BY_ITSELF = new Set(['just-a-moment', 'one-moment', 'request-verified']);

// The generic rule's heading (matched against the normalised heading): the words a block / error / bot-check
// page leads with. captcha is unbounded (recaptcha, hcaptcha); the rest are whole words.
export const DENIAL_ERROR_HEADING = /\b(?:errors?|denied|forbidden|blocked|unavailable|sorry|can't|cannot|unable|went wrong|not found|rejected|robots?|are you (?:a )?human|verify you are|security check|system down)\b|captcha/i;

// A proper block is a 4xx, handled by status. A block page served as 200 without a heading is recognised by the
// support ID edges print (a label and an opaque token of ≥ 8 hex/digit characters): a title alone is not enough.
export const DENIAL_REFERENCE_ID = /\b(?:(?:reference|ref\.?) ?(?:#|no\.|number|id)|(?:ray|incident|support|request|event|transaction|block) id|incident (?:number|#))(?: is)?[\s:#]*(?=[0-9a-f.-]*\d)[0-9a-f][0-9a-f.-]{7,}(?![a-z0-9])/i;

/** Lower-case; curly apostrophes/quotes (’ ‘ ʼ) → ', … → ..., every whitespace run → one space; trimmed. */
export function normalizeDenialText(s) {
  return String(s ?? '').toLowerCase().replace(/[’‘ʼ]/g, "'").replace(/…/g, '...')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * page.evaluate(denialProbeInPage) → { title, text, bytes, headings, frames }: the title; the body's visible text,
 * whitespace-collapsed, first 32768 chars; `bytes` = UTF-8 length of the FULL collapsed text; the collapsed texts
 * of the displayed headings (h1–h6, [role=heading]; display, visibility and a ≥ 1×1 box), ≤ 10; iframe srcs, ≤ 10;
 * `captcha`, on a page with little text (null on any other) = what captchaMarker reads: { says: the names and addresses of the
 * displayed pictures, frames, fields and buttons, fields: the types of the fields to fill in, links: links to other pages, frames }.
 * A capture-only stylesheet, when supplied, is disabled for this synchronous read and restored before returning.
 * Self-contained: playwright serialises it.
 */
/* eslint-disable no-undef */
export function denialProbeInPage(captureStyle = null) {
  const wasDisabled = captureStyle?.disabled;
  if (captureStyle) captureStyle.disabled = true;
  try {
    const collapse = (s) => String(s || '').replace(/\s+/g, ' ').trim();
    const full = collapse(document.body ? document.body.innerText : '');
    const headings = [];
    for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')) {
      if (headings.length >= 10) break;
      const cs = getComputedStyle(el);
      const r = el.getBoundingClientRect();
      if (cs.display !== 'none' && cs.visibility !== 'hidden' && r.width >= 1 && r.height >= 1) headings.push(collapse(el.innerText));
    }
    const frames = [...document.querySelectorAll('iframe[src]')].slice(0, 10).map((f) => f.src || f.getAttribute('src'));
    const bytes = new TextEncoder().encode(full).length;
    let captcha = null;
    if (bytes < 2048) { // a full page is none: its elements are not gone through
      const seen = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width >= 2 && r.height >= 2 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
      const badge = '.grecaptcha-badge, .grecaptcha-badge *'; // the note of a CAPTCHA that asks nothing
      const all = (sel) => [...document.querySelectorAll(sel)].filter((el) => !el.matches(badge) && seen(el));
      const says = all('img, svg, canvas, iframe, input, button, audio, a, label, [class*="captcha" i], [id*="captcha" i]').slice(0, 200)
        .map((el) => ['alt', 'aria-label', 'title', 'placeholder', 'name', 'id', 'class', 'data-src', 'src', 'href'].map((n) => (el.getAttribute(n) || '').slice(0, 300)).filter((v) => v && !v.startsWith('data:')).join(' ')).filter(Boolean);
      const fields = all('input, select, textarea').map((el) => (el.localName === 'input' ? el.type : el.localName)).filter((t) => !/^(submit|button|image|reset|checkbox|radio|hidden)$/.test(t));
      const links = all('a[href]').filter((a) => /^https?:$/.test(a.protocol) && a.pathname !== location.pathname && !/captcha/i.test(a.href + a.textContent)).length;
      captcha = { says, fields, links, frames: all('iframe[src]').map((f) => f.src).filter((x) => !/[?&]size=invisible/.test(x)) };
    }
    return { title: document.title, text: full.slice(0, 32768), bytes, headings, frames, captcha };
  } finally {
    if (captureStyle) captureStyle.disabled = wasDisabled;
  }
}
/* eslint-enable no-undef */

/**
 * The denial marker of a denialProbeInPage probe, or null (pure). A probe that is not { title: string,
 * text: string, bytes: finite number, headings: array, frames: array } → null. Signatures in order: a pair
 * (`all.length >= 2`) matches when every element occurs in the title + text; a single phrase only when bytes <
 * DENIAL_TEXT_MAX_BYTES, in the title, the text or an iframe src (a title alone is no evidence on a full page).
 * First match → 'denial page — <label>'.
 * Else the generic rule: bytes < DENIAL_TEXT_MAX_BYTES, exactly ONE heading, matching DENIAL_ERROR_HEADING →
 * 'denial page — <bytes> B of text under one error heading "<heading, ≤ 80 chars>"'.
 * With no heading, an error title over a DENIAL_REFERENCE_ID in the text → 'denial page — <bytes> B of text, no heading, under the error title "<title, ≤ 80 chars>"'.
 */
export function denialMarker(probe) {
  return denialVerdict(probe)?.marker ?? null;
}
// denialMarker's reading → { marker, errorHeading } or null (errorHeading: see pageDenial).
function denialVerdict(probe) {
  if (!probe || typeof probe !== 'object' || typeof probe.title !== 'string' || typeof probe.text !== 'string'
    || !Number.isFinite(probe.bytes) || !Array.isArray(probe.headings) || !Array.isArray(probe.frames)) return null;
  const title = normalizeDenialText(probe.title);
  const text = normalizeDenialText(probe.text);
  const frames = probe.frames.map(normalizeDenialText);
  const small = probe.bytes < DENIAL_TEXT_MAX_BYTES;
  const has = (hay, el) => (Array.isArray(el) ? el : [el]).some((p) => hay.includes(p));
  for (const sig of DENIAL_SIGNATURES) {
    const hit = sig.all.length >= 2
      ? sig.all.every((el) => has(`${title} ${text}`, el))
      : small && (has(title, sig.all[0]) || has(text, sig.all[0]) || frames.some((f) => has(f, sig.all[0])));
    if (hit) return { marker: `denial page — ${sig.label}`, errorHeading: null, passes: PASSES_BY_ITSELF.has(sig.id) };
  }
  if (small && probe.headings.length === 1) {
    const heading = String(probe.headings[0] ?? '').replace(/\s+/g, ' ').trim();
    if (DENIAL_ERROR_HEADING.test(normalizeDenialText(heading))) return { marker: `denial page — ${probe.bytes} B of text under one error heading "${heading.slice(0, 80)}"`, errorHeading: heading };
  }
  if (small && probe.headings.length === 0) {
    const heading = probe.title.replace(/\s+/g, ' ').trim();
    if (DENIAL_ERROR_HEADING.test(title) && DENIAL_REFERENCE_ID.test(text)) return { marker: `denial page — ${probe.bytes} B of text, no heading, under the error title "${heading.slice(0, 80)}"`, errorHeading: heading };
  }
  return null;
}

// ---- a page that is nothing but a CAPTCHA ------------------------------------------------------------
// Whatever vendor serves it, and under any status. By its kind: hardly any text, headings or links, nothing to fill in but the
// answer, and a CAPTCHA's own words or its frame in view. A page of the site with a small CAPTCHA in a form has more to it.
const CAPTCHA_LINKS_MAX = 8;
// A site's own sentence about an invisible CAPTCHA, on any small page with a form.
const CAPTCHA_NOTICE = /(?:this (?:site|form|page) is )?protected by (?:google )?h?(?:re)?captcha|h?(?:re)?captcha (?:privacy|terms)[^.]*/g;
const CAPTCHA_FRAME = /\/recaptcha\/(?:api2|enterprise)\/(?:anchor|bframe)|hcaptcha\.com\/|challenges\.cloudflare\.com|arkoselabs\.com|funcaptcha\.com|captcha-delivery\.com|geetest\.com|\bcaptcha\b/i;
const CAPTCHA_WORDS = new RegExp([
  'captcha', 'press & hold', '^client challenge$', '\\b(?:characters|letters|digits|numbers|symbols|text|words?|code)\\b.{0,20}\\b(?:you see|(?:seen|shown|displayed|appear\\w*) (?:in|on|above|below))\\b',
  "\\bnot an? (?:ro)?bot\\b", '\\b(?:you are|you\'re|are you) (?:an? )?(?:real |actual )?(?:human|(?:ro)?bot|person)\\b', '\\bhuman verification\\b', '\\b(?:checking|verifying) your browser\\b', '\\bslide to verify\\b',
  '\\bkein robot', '\\bpas un robot', '\\bno soy un robot', '\\bnon sono un robot', '\\bgeen robot', '\\bnejsem robot', '\\bnão sou um rob', '\\bnie jestem robot', '\\bzeichen\\b.{0,20}\\bbild(?:es)?\\b', '\\bcaractères\\b.{0,30}\\bimage\\b',
].join('|'));
// Words a page of the site may use as well: they count where there is next to nothing else.
const CAPTCHA_WORDS_BARE = /\bsecurity (?:check|verification|challenge)\b|\bunusual (?:traffic|activity)\b|\bautomated (?:access|requests|queries|traffic)\b|\bsicherheits(?:überprüfung|prüfung|abfrage)\b|\bvérification de sécurité\b|\bcomprobación de seguridad\b/;
/**
 * The marker of a denialProbeInPage probe that is nothing but a CAPTCHA, or null (pure; null for a probe without `captcha`):
 * 'CAPTCHA page — <bytes> B of text, <n> link(s), "<its words>"' | '…, the challenge frame of <host>'.
 */
export function captchaMarker(probe) {
  const c = probe?.captcha;
  if (!c || !Array.isArray(c.says) || !Array.isArray(c.fields) || !Array.isArray(c.frames) || !(probe.bytes < DENIAL_TEXT_MAX_BYTES)) return null;
  if ((probe.headings || []).length > 2 || c.links > CAPTCHA_LINKS_MAX || c.fields.length > 1 || c.fields.some((t) => /^(?:email|password|tel|search|date|file|select|textarea)$/.test(t))) return null;
  const is = (why) => `CAPTCHA page — ${probe.bytes} B of text, ${c.links} link(s), ${why}`;
  const frame = c.frames.find((f) => CAPTCHA_FRAME.test(f)); if (frame) { let host = 'its own'; try { host = new URL(frame).host; } catch { /* no address */ } return is(`the challenge frame of ${host}`); }
  const words = [probe.title, probe.text, ...c.says].map((t) => normalizeDenialText(t).replace(CAPTCHA_NOTICE, ' '));
  const about = (re) => { for (const t of words) { const m = re.exec(t); if (m) return is(`"${t.slice(Math.max(0, m.index - 30), m.index + 60).trim()}"`); } return null; };
  return about(CAPTCHA_WORDS) || (probe.bytes < 800 && c.links <= 3 ? about(CAPTCHA_WORDS_BARE) : null);
}

const MAX_TIMER_MS = 2 ** 31 - 1;
/**
 * Race `promise` against `ms`: on expiry reject with an Error named 'DeadlineError', message
 * `${label}: deadline ${ms} ms exceeded`. The timer is cleared when the promise settles first; the abandoned
 * promise gets a no-op catch (its late rejection is not an unhandled rejection). `ms` not a finite number > 0,
 * or above setTimeout's 2^31 − 1 ms ceiling → `promise` itself, unchanged (no deadline).
 */
export function withDeadline(promise, ms, label = 'step') {
  if (!(Number.isFinite(ms) && ms > 0 && ms <= MAX_TIMER_MS)) return promise;
  const work = Promise.resolve(promise);
  work.catch(() => {});
  let timer;
  const expiry = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const err = new Error(`${label}: deadline ${ms} ms exceeded`);
      err.name = 'DeadlineError';
      reject(err);
    }, ms);
  });
  return Promise.race([work, expiry]).finally(() => clearTimeout(timer));
}

/**
 * The page's denial marker → { marker, skipped }. Each read races `probeMs` (withDeadline, label 'denial-page
 * probe'): a wedged renderer never answers page.evaluate, so a read past the deadline is a failed read, like an
 * evaluate error (a navigation under the probe). A failed read is retried once after 500 ms; failing twice →
 * { marker: null, skipped: '<first line of the error>' } — the caller says the check was skipped, it never
 * silently passes. `captureStyle` is an optional Playwright element handle for a capture-only stylesheet.
 * `captcha` (only when true) = the page is nothing but a CAPTCHA (captchaMarker): never solved, reloaded or measured.
 * `errorHeading` (only when set) = the heading (or, with none, the title) the generic rule fired on: no vendor signature matched.
 */
export async function pageDenial(page, { probeMs = DENIAL_PROBE_MS, captureStyle = null } = {}) {
  let last = null;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await page.waitForTimeout(500).catch(() => {});
    try {
      const probe = await withDeadline(captureStyle ? page.evaluate(denialProbeInPage, captureStyle) : page.evaluate(denialProbeInPage), probeMs, 'denial-page probe');
      const { marker = null, errorHeading = null, passes = false } = denialVerdict(probe) || {};
      const captcha = passes ? null : captchaMarker(probe); if (captcha) return { marker: captcha, skipped: null, captcha: true };
      return { marker, skipped: null, ...(errorHeading ? { errorHeading } : {}) };
    } catch (e) { last = e; }
  }
  return { marker: null, skipped: String(last && last.message ? last.message : last).split('\n')[0] };
}

// A page of ours is no live site: its host is never stopped.
const endLoads = (url, marker, final) => (!isLiveHttpUrl(url) || isOurs(url) ? null : !final && oneRetry() ? refusedLive(url, marker) : stopLive(url, marker, { final }));
/** With the one retry (lib/live-stop.mjs) every refusal counts, also one that else ends its own load only: a bare 403 or 429, an edge's or a page's "access denied". */
const REFUSALS = [403, 429];
const refused = (url, marker, own) => { if (oneRetry() && isLiveHttpUrl(url) && !isOurs(url)) refusedLive(url, marker, { own }); };

/**
 * The Error every instrument recognises as a blocked live side (exit 3): name 'BotChallengeError', `.marker`,
 * `.url`. `denial` = the marker came from the page (denialMarker), not the response headers.
 * `captcha`: the page is a CAPTCHA: all loads of the site end (lib/live-stop.mjs).
 */
export function botChallengeError(url, marker, { denial = false, captcha = false } = {}) {
  if (captcha) return Object.assign(stoppedError(endLoads(url, marker, true) || { host: url, url, marker, final: true }, url), { liveSignalRecorded: false });
  const err = new Error(denial
    ? `bot challenge at ${url}: ${marker} — origin blocked: the live side served a denial page, NOT the page; refusing to measure it as the source. Escalate with --headed (real Chrome with the challenge-solve window); if that is still blocked, the site needs crawl.mjs-class capture (extract's bot-management ladder) and the gate cannot run against it unattended.`
    : `bot challenge at ${url}: ${marker} — the live side served an edge interstitial, NOT the page; `
      + 'refusing to measure it as the source. Escalate with --headed (real Chrome with the challenge-solve window); if that is '
      + "still blocked, the site needs crawl.mjs-class capture (extract's bot-management ladder) and the "
      + 'gate cannot run against it unattended.');
  err.name = 'BotChallengeError';
  err.marker = marker;
  err.url = url;
  return err;
}

/** The exit code of every instrument whose live side changed: isSourceChange. 5 to 7 are gate.sh's. */
export const SOURCE_CHANGED_EXIT = 8;

/** The source changed: a LiveRedirectError, or a LiveHTTPError 404 or 410 on a live side (a navigation with expectUrl). */
export const isSourceChange = (e) => Boolean(e && (e.name === 'LiveRedirectError' || (e.name === 'LiveHTTPError' && e.expected && (e.status === 404 || e.status === 410))));

/** The one line an instrument and a gate print for a source change: `SOURCE CHANGED: <url> now <final URL | HTTP n>`. */
export const sourceChangedLine = (e) => `SOURCE CHANGED: ${e.requested || e.url} now ${e.name === 'LiveRedirectError' ? e.finalUrl : `HTTP ${e.status}`}`;

/** The HTTP redirect chain of a response, first request first: [{ url, status }]. */
export async function redirectChain(resp) {
  const chain = [];
  let req = resp && typeof resp.request === 'function' ? resp.request() : null;
  for (req = req && req.redirectedFrom(); req; req = req.redirectedFrom()) {
    const r = await req.response().catch(() => null);
    chain.unshift({ url: req.url(), status: r ? r.status() : null });
  }
  return chain;
}

/** Runs in the page: the URL of the loaded document (the navigation entry). history.pushState / replaceState do not change it. */
/* eslint-disable no-undef */
export function documentUrlInPage() {
  const nav = performance.getEntriesByType('navigation')[0];
  return nav && nav.name ? nav.name : location.href;
}
/* eslint-enable no-undef */
/** The loaded document's URL (documentUrlInPage), or page.url() when the page cannot answer. */
export async function documentUrl(page) {
  try {
    const u = await withDeadline(page.evaluate(documentUrlInPage), DENIAL_PROBE_MS, 'document URL');
    if (typeof u === 'string' && /^https?:/i.test(u)) return u;
  } catch { /* a navigation under the read, or a wedged renderer: the address bar */ }
  return page.url();
}

/**
 * checkLanding(page, url, expectUrl, resp, { early }): throws LiveRedirectError { requested, expected, finalUrl, chain }
 * when the loaded document (documentUrl: a page that rewrites its own address with the history API has not moved) is
 * not the expected page (lib/same-page.mjs landedOn). `early`: a meta refresh or a script redirect may not have fired
 * yet, so the requested URL also counts. A caller that waits after gotoLive calls it again, without `early`, before it
 * measures. A landing that is a 2xx denial page (pageDenial) is a BotChallengeError: a vendor wall, not a moved page
 * (`denial: false`: the caller has just read the page for one).
 */
export async function checkLanding(page, url, expectUrl, resp, { early = false, denial = true } = {}) {
  if (!expectUrl) return;
  const finalUrl = await documentUrl(page);
  if (landedOn(expectUrl, finalUrl) || (early && landedOn(url, finalUrl))) return;
  const status = resp && typeof resp.status === 'function' ? resp.status() : null;
  if (denial && status != null && status < 400 && isLiveHttpUrl(finalUrl)) {
    const { marker } = await pageDenial(page);
    if (marker) throw botChallengeError(url, `HTTP ${status} ${marker}`, { denial: true });
  }
  const chain = await redirectChain(resp);
  const hops = chain.map((h) => `${h.status ?? '?'} ${h.url}`).join(' → ');
  const err = new Error(`${url} now lands on ${finalUrl}, not ${expectUrl}${hops ? ` (HTTP redirects: ${hops})` : ' (no HTTP redirect: a meta refresh or a script navigated)'}: not the page; refusing to measure it`);
  err.name = 'LiveRedirectError';
  Object.assign(err, { requested: url, expected: expectUrl, finalUrl, chain });
  throw err;
}

/**
 * Navigate + settle, with the full fail-loud contract:
 *   - challenge/blocked interstitial → per `solveWindow`:
 *       false (default tier): THROW BotChallengeError after the FIRST
 *         challenge-classified response, 1 hit total — a solve loop on the
 *         default tier just burns the documented ~3–4-request Akamai
 *         IP-block budget (source-fidelity-gate.md § Hit minimization)
 *         before the operator can escalate --headed.
 *       true (set it when the browser came from launchStealthHeaded): run
 *         the challenge-solve window first (wait + reload, 3 attempts —
 *         Cloudflare's non-interactive challenge sets its clearance cookie
 *         in that window when it clears at all), THEN throw if still
 *         challenged.
 *     Either way a challenge must NEVER be silently measured as the source
 *     (the Access-Denied trap) — regardless of `httpError`.
 *   - non-challenge entry status >= 400 → per `httpError`:
 *       'throw' (default): THROW LiveHTTPError. Measuring a 404/500 page is
 *         as false a measurement as measuring a challenge — the reskin byte
 *         gate must never measure an error page.
 *       'measure': warn loudly and RETURN the response so capture proceeds —
 *         the diff probes' advisory contract (a 404 build side is normal on
 *         aem.page before preview propagation; the probe's flags carry the
 *         signal, exit stays 0).
 *   - entry status < 400 on a live URL (isLiveHttpUrl — never localhost or
 *     loopback), after the settle: a DENIAL page (pageDenial /
 *     denialMarker) gets the same `solveWindow` treatment (each reload
 *     settled like the entry; a reload answered by an edge challenge or a
 *     >= 400, or one the probe cannot read, does not clear it), then THROWS
 *     BotChallengeError, marker `HTTP <status> denial page — …`, message
 *     "origin blocked" + the --headed escalation. Each probe read races
 *     DENIAL_PROBE_MS (a wedged renderer never answers it), so the navigation
 *     stays bounded; a probe that fails twice (an error or the deadline) is
 *     one stderr line ("denial-page check skipped"), never a pass.
 *   - `expectUrl` (a caller's live side): checkLanding on a status < 400, after
 *     the settle and the denial probe → LiveRedirectError when the loaded
 *     document is not the page (with settleMs 0 the requested URL also counts:
 *     the caller checks again after its wait). Without it nothing is compared.
 *   - source: true — the page is the source, wherever it is hosted: its measuring requests are let through (keepIn is for ours)
 * Returns the response.
 */
async function gotoLiveNavigation(page, url, {
  waitUntil = 'domcontentloaded', timeoutMs = 60000, settleMs = 1200, httpError = 'throw', solveWindow = false,
  throttle = {}, expectUrl = null,
} = {}) {
  let throttleOptions = null;
  try {
    if (!throttle || typeof throttle !== 'object') throw new TypeError('invalid shared throttle options');
    throttleOptions = { ...throttle, leaseMs: throttle.leaseMs ?? timeoutMs + settleMs + 30000 };
  } catch (error) { warnSharedThrottle(liveHost(url), error); }
  let resp = await runLiveNavigation(page, url, () => page.goto(url, { waitUntil, timeout: timeoutMs }), throttleOptions);
  if (!resp) {
    const err = new Error(`no response navigating to ${url} — network-level failure or non-HTTP navigation`);
    err.name = 'LiveNavigationError';
    throw err;
  }
  let signalRecorded = false;
  const recordSignal = async () => {
    if (liveResponseSignalRecorded(resp) || (typeof resp.url === 'function' && !isLiveHttpUrl(resp.url()))) {
      signalRecorded = true;
      return;
    }
    await recordLiveBotSignal(url, throttle);
    signalRecorded = true;
  };
  // A CAPTCHA, under any status: before the solve window, which would load it again, and before the page is settled.
  // `vendor`: the page under an error status is a vendor's own (or could not be read). A 403 with an edge's name in its headers alone may be the site's, for one page
  let vendor = false; const ownRefusal = (m) => resp.status() === 403 && !vendor && !/^cf-mitigated|x-amzn-waf-action/.test(m || '');
  const noCaptcha = async () => { if (!isLiveHttpUrl(url) || typeof page.evaluate !== 'function') return; const d = await pageDenial(page); vendor = !!d.skipped || (!!d.marker && !d.errorHeading); if (d.captcha) { await recordSignal(); throw Object.assign(botChallengeError(url, `HTTP ${resp.status()} ${d.marker}`, d), { liveSignalRecorded: signalRecorded }); } };
  let marker = challengeMarker(resp);
  if (marker || resp.status() >= 400) await noCaptcha();
  if (marker) await recordSignal(marker);
  // challenge-solve window (crawl.mjs clearChallenge semantics) — HEADED
  // sessions only (solveWindow). In plain headless the clearance never
  // lands, so the loop's up-to-3 extra hits are pure spent block budget:
  // fail loud on the first challenge-classified response instead (1 hit).
  if (solveWindow) {
    for (let attempt = 0; attempt < 3 && isChallengeResponse(resp); attempt += 1) {
      await page.waitForTimeout(4000);
      const reloaded = await runLiveNavigation(page, url, () => page.reload({ waitUntil, timeout: timeoutMs }), throttleOptions).catch(() => null);
      if (reloaded) {
        resp = reloaded;
        const reloadMarker = challengeMarker(resp);
        if (reloadMarker) await recordSignal(reloadMarker);
      }
    }
  }
  marker = challengeMarker(resp);
  if (marker) {
    // these two headers say it for certain; a 403 of an edge may be about one address alone and ends that load only
    const asks = /x-amzn-waf-action: captcha/i.test(marker); if (!asks && /^cf-mitigated|x-amzn-waf-action/.test(marker)) endLoads(url, marker, false);
    const error = botChallengeError(url, marker, { captcha: asks });
    error.liveSignalRecorded = signalRecorded; error.ownRefusal = ownRefusal(marker);
    throw error;
  }
  const status = resp.status();
  if (status >= 400) {
    if (httpError === 'measure') {
      console.error(`[live-session] WARNING: HTTP ${status} at ${url} — measuring the error page; flags will reflect it`);
    } else {
      const err = new Error(`HTTP ${status} at ${url} — not a challenge marker, but not the page either; refusing to measure it`);
      err.name = 'LiveHTTPError';
      Object.assign(err, { status, url, expected: expectUrl, ownRefusal: ownRefusal() });
      throw err;
    }
  }
  if (settleMs > 0) await page.waitForTimeout(settleMs);
  // a 2xx denial page (vendor wall): read after the settle; the same solve window as the header path. Live URLs
  // only — localhost and loopback serve no vendor wall, and a tiny build page under an error heading is the page.
  if (status < 400 && isLiveHttpUrl(url)) {
    let d = await pageDenial(page);
    if (d.marker) await recordSignal(`HTTP ${status} ${d.marker}`, { denial: true });
    for (let attempt = 0; solveWindow && attempt < 3 && d.marker && !d.captcha; attempt += 1) {
      await page.waitForTimeout(4000);
      const reloaded = await runLiveNavigation(page, url, () => page.reload({ waitUntil, timeout: timeoutMs }), throttleOptions).catch(() => null);
      if (reloaded) resp = reloaded;
      if (settleMs > 0) await page.waitForTimeout(settleMs); // the reloaded page is read (and returned) settled, like the entry
      // a reload answered by an edge challenge or an error status has not cleared the denial page
      const reloadMarker = challengeMarker(resp);
      if (reloadMarker) await recordSignal(reloadMarker);
      if (!reloadMarker && resp.status() < 400) {
        const next = await pageDenial(page);
        // nor has one the probe cannot read: only a verdict replaces the confirmed denial (fail closed)
        if (next.skipped) console.error(`[live-session] denial-page check skipped at ${url}: ${next.skipped}`);
        else {
          d = next;
          if (d.marker) await recordSignal(`HTTP ${resp.status()} ${d.marker}`, { denial: true });
        }
      }
    }
    if (d.skipped) console.error(`[live-session] denial-page check skipped at ${url}: ${d.skipped}`);
    if (d.marker) {
      if (!d.captcha && !d.errorHeading) endLoads(url, `HTTP ${status} ${d.marker}`, false);
      const error = botChallengeError(url, `HTTP ${status} ${d.marker}`, { denial: true, captcha: d.captcha });
      error.liveSignalRecorded = signalRecorded;
      throw error;
    }
  }
  // after the denial probe (a vendor wall reached through a redirect is blocked, exit 3, not a moved page). With no
  // settle, a client-side redirect may not have fired: the caller checks again after its own wait.
  if (status < 400) await checkLanding(page, url, expectUrl, resp, { early: !(settleMs > 0), denial: !isLiveHttpUrl(url) });
  if (throttleOptions) await persistLiveStorageState(page, url, throttleOptions);
  return resp;
}

/** Where the loads of a project's live pages are counted, unless STARDUST_LIVE_NAV_LOG names a file. Our own pages are not in it. */
export const LIVE_LOADS = path.join('stardust', 'replica', 'live-loads.jsonl');
/** STARDUST_LIVE_NAV_LOG: one JSON line per live navigation ({ at, pid, script, url }); never throws. */
export function logLiveNavigation(url, env = process.env) {
  if (!isLiveHttpUrl(url)) return;
  let file = env.STARDUST_LIVE_NAV_LOG;
  try {
    if (!file && existsSync('stardust') && !EDS_HOST_RE.test(new URL(url).hostname)) { file = LIVE_LOADS; mkdirSync(path.dirname(file), { recursive: true }); url = url.split(/[?#]/)[0]; } // eslint-disable-line no-param-reassign
    if (file) appendFileSync(file, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, script: path.basename(process.argv[1] || ''), url })}\n`);
  } catch { /* a count, never a failure */ }
}

// A page that is open while another process meets the block page: from then on it asks the site for nothing (offline).
const STOP_LOOK_MS = 1000;
const watched = new WeakSet();
function cutWhenStopped(page, url) {
  if (!isLiveHttpUrl(url) || isOurs(url) || typeof page.context !== 'function' || typeof page.on !== 'function') return;
  const ctx = page.context(); if (typeof ctx?.setOffline !== 'function' || watched.has(page)) return; watched.add(page);
  const look = setInterval(() => { if (!liveStopped(url)?.final) return; clearInterval(look); Promise.resolve(ctx.setOffline(true)).catch(() => {}); }, STOP_LOOK_MS);
  look.unref(); page.on('close', () => clearInterval(look));
}

/**
 * Before a live page is touched: throws when it is a block page by its kind or its vendor's words (all loads of the site
 * end), or when the site was stopped meanwhile. One error heading alone is left to the caller's later check: a page that is
 * still coming may show it. `captureStyle`: pageDenial's.
 */
export async function refuseBlockPage(page, url, { captureStyle = null } = {}) {
  if (!isLiveHttpUrl(url) || isOurs(url)) return;
  const stop = liveStopped(url); if (stop?.final) throw stoppedError(stop, url);
  const d = await pageDenial(page, { captureStyle }); if (!d.marker || d.errorHeading) return;
  if (!d.captcha) endLoads(url, d.marker, false);
  throw botChallengeError(url, d.marker, { denial: true, captcha: d.captcha });
}

/** Navigate with adaptive per-host success and bot-signal accounting. A stopped site is not loaded (lib/live-stop.mjs). */
export async function gotoLive(page, url, options = {}) {
  if (isLiveHttpUrl(url)) refuseStopped(url, { headed: options.solveWindow }); // nothing of a stopped site is loaded
  logLiveNavigation(url);
  if (!options.expectUrl && !options.source) await keepOursIn(page, url); // either one: the page is the source
  try {
    const response = await gotoLiveNavigation(page, url, options);
    try {
      if (response.status() < 400) await recordLiveNavigationSuccess(url, options.throttle);
    } catch (error) { warnSharedThrottle(liveHost(url), error); }
    if (oneRetry() && isLiveHttpUrl(url) && !isOurs(url)) { if (REFUSALS.includes(response.status())) refused(url, `HTTP ${response.status()}`, response.status() === 403); else if (response.status() < 500) answeredLive(url); } // measured all the same (httpError: 'measure')
    cutWhenStopped(page, url);
    return response;
  } catch (error) {
    if (error && error.name === 'BotChallengeError' && !error.liveSignalRecorded) {
      try { await recordLiveBotSignal(url, options.throttle); }
      catch (bookkeepingError) { warnSharedThrottle(liveHost(url), bookkeepingError); }
    }
    // a small page under an error heading may be the page itself ("not found"): only words that refuse count
    if (error && error.name === 'BotChallengeError' && !error.stopped) { const soft = /under (?:one|the) error/.test(error.marker); if (!soft || /denied|forbidden|blocked|rejected|robot|human|security check|captcha/i.test(error.marker)) refused(url, error.marker, soft || !!error.ownRefusal); }
    else if (error && error.name === 'LiveHTTPError' && REFUSALS.includes(error.status)) { refused(url, `HTTP ${error.status}`, error.ownRefusal); if (oneRetry() && error.status === 403) await recordLiveBotSignal(url, options.throttle).catch(() => {}); } else if (error && (error.name === 'LiveHTTPError' ? error.status < 500 : error.name === 'LiveRedirectError') && oneRetry() && !isOurs(url)) answeredLive(url); // a page that is gone or moved is an answer
    throw error;
  }
}

// The existing headed-tier launch flags strip the automation signals a managed challenge probes for.
// STARDUST_STEALTH=0 disables them together with the per-context navigator.webdriver spoof.
const STEALTH_LAUNCH = Object.freeze({ args: Object.freeze(['--disable-blink-features=AutomationControlled']), ignoreDefaultArgs: Object.freeze(['--enable-automation']) });

// Real Chrome on macOS copies its whole app bundle into <user temp>/X/com.google.Chrome.code_sign_clone/ at start-up
// (Chromium's CodeSignCloneManager) and deletes the copy only on a clean exit. A Playwright-driven Chrome does not exit
// clean (the teardown hang under installFastClose, its SIGTERM, a run-capped SIGKILL), so every launch left one copy:
// thousands per batch, and macOS's "Google Chrome.app.bundle is damaged" dialog. With the feature off Chrome runs from
// its install and copies nothing; the identity a site sees (user agent, navigator.webdriver) does not change. Chrome
// keeps only the LAST --disable-features switch, so the feature is merged into one switch with Playwright's own list
// (which a second switch would cancel) and the caller's; Playwright's switch is dropped through ignoreDefaultArgs.
// UnexportableKeyDeletion: each time a context closes, or the browser does, Chrome goes through all of its device-bound keys
// in the Mac's keychain to delete that context's. Where automated Chromes have left thousands of them this takes the
// keychain service seconds each time (31,808 keys: 4.8 s); a check closes contexts faster than that, and once the service
// is behind, no Chrome or Chromium on the Mac loads an https page. With the feature off: 0 s.
export const CHROME_DISABLED_FEATURES = Object.freeze(['MacAppCodeSignClone', 'UnexportableKeyDeletion']);
const DISABLE_FEATURES = '--disable-features=';
// A visitor's Chrome draws with a graphics chip, the machine of a run mostly has none, and without one Chrome shrinks photos in another, softer way: a photo from a file much
// wider than its place looked right there and was wrong for every visitor. With these two Chrome does the chip's work in software, the same on every machine. Every picture,
// of the live page and of ours, is taken so; `drawn` in baseline.json says it, and a picture without it is not compared with one that has it.
// What such a chip makes of a shader's unordered limits: lib/shader-limits.mjs.
export const DRAW_ARGS = Object.freeze(['--use-angle=swiftshader', '--enable-unsafe-swiftshader']);
export const DRAWN = 'swiftshader';

/**
 * Launch options for the installed Chrome: `opts` with CHROME_DISABLED_FEATURES merged into ONE --disable-features
 * switch and DRAW_ARGS added, after Playwright's own list (`playwrightDisabled`, the installed Playwright's, from browser.mjs) and any the
 * caller passed; Playwright's own switch (exact string) goes into ignoreDefaultArgs. The caller's other args and
 * ignoreDefaultArgs stay, in order. Without Playwright's list (not macOS, or it could not be read) only DRAW_ARGS are
 * added: a guessed list could cancel Playwright's defaults. With `ignoreDefaultArgs: true` nothing is merged or ignored.
 */
export function withInstalledChromeFlags(opts = {}, playwrightDisabled) {
  const args = [...(opts.args ?? []), ...DRAW_ARGS.filter((a) => !(opts.args ?? []).includes(a))];
  if (!Array.isArray(playwrightDisabled)) return { ...opts, args };
  const isSwitch = (a) => a.startsWith(DISABLE_FEATURES);
  const callers = args.filter(isSwitch).flatMap((a) => a.slice(DISABLE_FEATURES.length).split(',')).filter(Boolean);
  const ignoreAll = opts.ignoreDefaultArgs === true;
  const features = [...new Set([...(ignoreAll ? [] : playwrightDisabled), ...callers, ...CHROME_DISABLED_FEATURES])];
  const ignorePlaywright = !ignoreAll && playwrightDisabled.length > 0;
  return {
    ...opts,
    args: [...args.filter((a) => !isSwitch(a)), DISABLE_FEATURES + features.join(',')],
    ...(ignorePlaywright ? { ignoreDefaultArgs: [...(opts.ignoreDefaultArgs || []), DISABLE_FEATURES + playwrightDisabled.join(',')] } : {}),
  };
}

/** Whether launch options start the installed Chrome (channel chrome or chrome-*, or an executablePath into Google Chrome). */
export const isInstalledChrome = (opts = {}) => /^chrome(-|$)/.test(opts.channel ?? '') || /Google Chrome/.test(opts.executablePath ?? '');

// How long a browser is waited for. A page or context that does not close in time is left to browser.close(); a browser
// that does not end is killed; a browser that left PULSES_LOST questions in a row unanswered, one every PULSE_MS, is dead.
const PART_CLOSE_MS = 10000;
const CONTEXTS_CLOSE_MS = 5000;
const FAST_CLOSE_EXIT_MS = 3000;
const PULSE_MS = 15000;
const PULSES_LOST = 4;

/** What `job` gives, a failure included; after `ms` `late`, and the job is no longer waited for. */
function waitedFor(job, ms, late) {
  let timer;
  return Promise.race([job, new Promise((resolve) => { timer = setTimeout(() => resolve(late), ms); })]).finally(() => clearTimeout(timer));
}

/** The process group of the browser (Playwright starts it as its own group), or the process alone where there is none. */
function killBrowser(pid) {
  try { process.kill(-pid, 'SIGKILL'); } catch { try { process.kill(pid, 'SIGKILL'); } catch { /* it ended */ } }
}

/** Has the process ended, `ms` from now at the latest? Its connection can be gone while it still works. */
async function ended(pid, ms) {
  for (const till = Date.now() + ms; ; await new Promise((r) => { setTimeout(r, 25); })) { try { process.kill(pid, 0); } catch { return true; } if (Date.now() > till) return false; }
}

const LATE = Symbol('late');
function limitClose(part, name) {
  if (typeof part?.close !== 'function') return part;
  const close = part.close.bind(part);
  part.close = async (options) => {
    const r = await waitedFor(close(options), PART_CLOSE_MS, LATE);
    if (r === LATE) console.error(`[live-session] a ${name} did not close within ${PART_CLOSE_MS / 1000} s: left to the end of its browser`);
    return r === LATE ? undefined : r;
  };
  return part;
}

/**
 * The limits on every wait for a browser, for every launch of every script.
 * close(): real Chrome (seen on 157, macOS) hangs in browser teardown once any incognito context has existed — even one
 * already closed, even one that never had a page — until its teardown watchdog fires 10 s later, records a crash dump and
 * terminates (exit 2). Every probe paid those 10 s at close and left a ~1.2 MB dump in the operator's Chrome profile
 * (Crashpad), thousands per day under parallel gates. So close() closes the contexts, then ends the browser process
 * with SIGTERM: it exits in milliseconds, without a dump. The pid comes from CDP at launch; without it (no CDP, no pid)
 * Playwright's own close stays. A browser that has stopped answering closes no context and heeds no SIGTERM: after
 * CONTEXTS_CLOSE_MS and FAST_CLOSE_EXIT_MS its process group is killed (a check waited for one without end).
 * Before that: Playwright waits without a limit for an evaluate, a new page or a close. So the browser is asked for a sign of
 * life while it is open; one that gives none is killed, and all that waits for it fails at once and is the caller's to repeat.
 */
export async function installFastClose(browser) {
  if (!browser || typeof browser.newBrowserCDPSession !== 'function') return browser;
  let pid = null; let cdp;
  try {
    cdp = await browser.newBrowserCDPSession();
    const { processInfo } = await cdp.send('SystemInfo.getProcessInfo');
    pid = (processInfo || []).find((p) => p.type === 'browser')?.id ?? null;
  } catch { return browser; }
  if (!Number.isInteger(pid) || pid <= 0) { await cdp.detach().catch(() => {}); return browser; }
  // counted in questions, not in time: while this process itself is held up, none is counted
  const every = Number(process.env.STARDUST_BROWSER_PULSE_MS) || PULSE_MS; let asked = false; let lost = 0;
  const pulse = setInterval(() => {
    if (asked) {
      lost += 1; if (lost < PULSES_LOST) return;
      clearInterval(pulse); console.error(`[live-session] the browser (pid ${pid}) gave no sign of life for ${Math.round((lost * every) / 1000)} s: stopped`); killBrowser(pid); return;
    }
    asked = true; const heard = () => { asked = false; lost = 0; }; cdp.send('Browser.getVersion').then(heard, heard);
  }, every);
  pulse.unref(); browser.once('disconnected', () => clearInterval(pulse));
  if (typeof browser.newContext === 'function') {
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      const context = limitClose(await newContext(options), 'context'); const newPage = context.newPage?.bind(context);
      if (newPage) context.newPage = async () => limitClose(await newPage(), 'page');
      return context;
    };
  }
  const playwrightClose = browser.close.bind(browser);
  browser.close = async (options) => {
    clearInterval(pulse);
    if (!browser.isConnected()) return waitedFor(playwrightClose(options), PART_CLOSE_MS);
    const exited = new Promise((resolve) => { browser.once('disconnected', () => resolve(true)); });
    await waitedFor(Promise.allSettled(browser.contexts().map((c) => c.close(options))), CONTEXTS_CLOSE_MS);
    try { process.kill(pid, 'SIGTERM'); } catch { /* it ended, or is not ours to end: Playwright's close */ }
    if (!await waitedFor(exited, FAST_CLOSE_EXIT_MS, false) || !await ended(pid, FAST_CLOSE_EXIT_MS)) { killBrowser(pid); await waitedFor(exited, FAST_CLOSE_EXIT_MS, false); }
    // the process is gone: Playwright finishes its own cleanup
    return waitedFor(playwrightClose(options), PART_CLOSE_MS);
  };
  browser.stardustFastClose = true;
  return browser;
}

// Chrome first, bundled Chromium when Chrome is not installed. The binary is what clears TLS/H2-fingerprint blocks
// (#125: `channel:'chrome'` + headless gets HTTP 200 from Akamai where the bundled headless shell gets 400) — and it
// is the only browser whose identity is a normal Chrome's. Takes the caller's `chromium` so this module stays import-free.
// Every launch, the bundled-Chromium fallback included, carries withInstalledChromeFlags.
async function launchChromeFirst(chromium, { visible = false, stealth = false, playwrightDisabled } = {}) {
  const opts = withInstalledChromeFlags({ headless: !visible, channel: 'chrome', ...(stealth ? { args: [...STEALTH_LAUNCH.args], ignoreDefaultArgs: [...STEALTH_LAUNCH.ignoreDefaultArgs] } : {}) }, playwrightDisabled);
  try {
    const b = await chromium.launch(opts);
    b.stardustTier = visible ? 'chrome-window' : 'chrome';
    await installFastClose(limitsInOrder(b));
    return b;
  } catch (e) {
    console.error(`[live-session] WARNING: real Chrome (channel: chrome) failed to launch (${String(e.message).split('\n')[0]}) — falling back to bundled Chromium (tier chromium-fallback); bot-managed origins may block this tier`);
    const { channel, ...rest } = opts;
    const b = await chromium.launch(rest);
    b.stardustTier = 'chromium-fallback';
    return installFastClose(limitsInOrder(b));
  }
}

/**
 * THE DEFAULT TIER of every live instrument: real Chrome, headless, presenting its user agent without the headless
 * token and matching client hints. Falls back to bundled Chromium with one stderr line when Chrome is not installed.
 * Tier tag (browserTier): 'chrome' | 'chromium-fallback'. `playwrightDisabled`: the installed Playwright's own disabled
 * features, for withInstalledChromeFlags (openBrowser passes them on macOS).
 */
export function launchLiveBrowser(chromium, { playwrightDisabled } = {}) {
  return launchChromeFirst(chromium, { playwrightDisabled });
}

/**
 * The --headed escalation tier: the same real Chrome, WINDOW-FREE by default (#125 — the window was never what
 * cleared a block, the binary was; visible windows blocked an operator's desktop under four parallel agents), plus
 * the challenge-solve window the callers enable with gotoLive `solveWindow`. A window is opt-in
 * (`STARDUST_HEADED_WINDOW=1`, for a challenge that genuinely needs a human). The existing launch flags stay on;
 * `STARDUST_STEALTH=0` disables them and the per-context navigator.webdriver spoof. Falls back like launchLiveBrowser.
 * Tier tag: 'chrome' | 'chrome-window' | 'chromium-fallback'.
 */
export function launchStealthHeaded(chromium, { playwrightDisabled } = {}) {
  const stealth = stealthEnabled();
  if (!stealth) reportStealthDisabled();
  return launchChromeFirst(chromium, { visible: process.env.STARDUST_HEADED_WINDOW === '1', stealth, playwrightDisabled });
}
/** The tier a browser from launchLiveBrowser / launchStealthHeaded / chromium.launch actually runs: 'chrome' |
 * 'chrome-window' | 'chromium-fallback' (Chrome elected, not installed) | 'chromium' (elected). Every probe records
 * it in its evidence so a run that degraded is visible in the artifact, not only in a log line. */
export const browserTier = (b) => (b && b.stardustTier) || 'chromium';

// Consent-accept candidates (clicked, never DOM-removed, so consent-gated
// layout settles the way a real visit does) — stitch-shot's proven list.
// Exported for the test that pins the list; every instrument goes through
// dismissOverlays below.
export const CONSENT_CANDIDATES = [
  '#onetrust-accept-btn-handler',
  // cmp-prefixed consent managers: the welcome box's "yes" button, its box
  // variant and the button's text span
  '#cmpwelcomebtnyes',
  '.cmpboxbtnyes',
  '#cmpbntyestxt',
  // the other common consent managers' accept-all controls, by vendor id/class:
  // CookieHub, Cookiebot (dialog v2, then v1), Didomi, Usercentrics, Osano,
  // Termly, TrustArc, Quantcast Choice, iubenda, Complianz, CookieYes, vanilla-cookieconsent (v3)
  '.ch2-allow-all-btn',
  '#CybotCookiebotDialogBodyLevelButtonLevelOptinAllowAll',
  '#CybotCookiebotDialogBodyButtonAccept',
  '#didomi-notice-agree-button',
  '[data-testid="uc-accept-all-button"]',
  '.osano-cm-accept-all',
  '[data-tid="banner-accept"]',
  '#truste-consent-button',
  '.qc-cmp2-summary-buttons button[mode="primary"]',
  '.iubenda-cs-accept-btn',
  '.cmplz-accept',
  '.cky-btn-accept',
  '#cc-main [data-role="all"]',
  'button:has-text("Accept all")',
  'button:has-text("Accept All")',
  // an unlisted manager's "Allow all": the label must START the button text
  // (:has-text is a case-insensitive substring and would hit "Disallow all"),
  // and it sits before the bare "Accept", which also hits "Accept only necessary"
  'button:text-matches("^[^a-z]*allow all([^a-z]|$)", "i")',
  'button:has-text("Accept")',
  'button:has-text("I agree")',
  '[data-testid*="accept"]',
];

// A candidate that is no vendor's own control: it finds words, and words stand on other buttons too (consentAnswerInPage).
const isGenericConsent = (sel) => /^button:(has-text|text-matches)\(|^\[data-testid\*=/.test(sel);

/**
 * Runs IN THE PAGE: does this element answer a cookie question? 1 = its label as a whole is an answer ("Accept", "Accept all
 * cookies", "OK, I agree"), 2 = a short label in something that speaks of cookies, consent or, laid over the page, privacy,
 * 3 = as 2, but it accepts less or refuses ("Accept only necessary"): the last resort. 0 = no: a card "Accept and optimise
 * payments", a question of an FAQ, the button of a form with fields.
 */
export function consentAnswerInPage(el) {
  const plain = (s) => String(s || '').toLowerCase().replace(/[^\p{L}\p{N}?]+/gu, ' ').trim();
  const seen = (n) => { // the text a visitor sees: not the one kept for screen readers, nor an icon's title
    if (n.nodeType === 3) return n.data; if (n.nodeType !== 1 || /^(script|style|template|svg)$/i.test(n.tagName)) return '';
    if (n !== el) { const b = n.getBoundingClientRect(); if (getComputedStyle(n).display !== 'contents' && (b.width <= 1 || b.height <= 1)) return ''; }
    return [...n.childNodes].map(seen).join(' ');
  };
  const labels = [seen(el), el.getAttribute('aria-label'), el.textContent].map(plain).filter(Boolean);
  const ANSWER = /^(accept|agree|allow|accepter|accepte|accepteer|accepteren|acceptera|accepta|acceptă)$/; // the languages whose word has "accept" in it
  const BESIDE = /^(i|we|yes|ok|okay|and|to|the|these|this|our|my|use|of|on|all|any|everything|cookies?|optional|additional|recommended|settings|preferences|tracking|site|website|continue|close|proceed|now|oui|j|je|tout|tous|toutes|les|et|fermer|continuer|ja|ik|alles?|en|sluiten|doorgaan|alla|och|og|luk|tot|toate)$/;
  if (labels.some((l) => { const w = l.split(' '); return w.length <= 8 && w.some((x) => ANSWER.test(x)) && w.every((x) => ANSWER.test(x) || BESIDE.test(x)); })) return 1;
  const label = labels[0] || ''; if (!label || label.length > 60 || label.includes('?') || el.hasAttribute('aria-expanded') || el.hasAttribute('aria-haspopup')) return 0;
  for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement || (n.getRootNode() || {}).host) {
    const PAGE = 'main, nav, [role="main"], [role="navigation"]'; if (n.matches(PAGE) || n.querySelector(PAGE)) return 0;
    const fields = n.querySelectorAll('input:not([type]), input[type="text"], input[type="email"], input[type="tel"], input[type="password"], input[type="number"], input[type="date"], select, textarea');
    if ([...fields].some((f) => f.checkVisibility())) return 0;
    const text = n.innerText || ''; if (text.length > 8000) return 0;
    const over = /^(fixed|sticky)$/.test(getComputedStyle(n).position) || n.matches('dialog, [role="dialog"], [role="alertdialog"], [aria-modal="true"]');
    if (!over && text.length > 1000) continue;
    const said = `${n.tagName} ${n.id} ${['class', 'aria-label', 'data-testid'].map((a) => n.getAttribute(a)).join(' ')} ${text}`;
    if (/cookie|consent|gdpr/i.test(said) || (over && /privacy|confidentialité/i.test(said))) {
      return /\b(only|necessary|essential|required|selected|selection|reject|refuse|decline|deny|not|don t|without|sans|uniquement|nécessaires|alleen|noodzakelijke|niet|kun|nødvendige|ikke|endast|nödvändiga|inte)\b/.test(label) ? 3 : 2;
    }
  }
  return 0;
}

/**
 * Runs IN THE PAGE: is this pressed button gone for a visitor? Hidden or detached, or faded out in its place (opacity 0 on it or around it keeps the
 * box), or moved out of the window with its fixed bar. A button that went is remembered on the element. `before`: did it go by an earlier press, and is
 * it still gone? One that is not shown YET, a banner that fades in, is not: it is pressed when it comes.
 */
export function consentGoneInPage(el, before = false) {
  const b = el.getBoundingClientRect(); let gone = !el.isConnected || !b.width || !b.height || !el.checkVisibility({ visibilityProperty: true, opacityProperty: true });
  if (!gone && (b.right <= 0 || b.bottom <= 0 || b.left >= window.innerWidth || b.top >= window.innerHeight)) for (let n = el; n && !gone; n = n.parentElement || (n.getRootNode() || {}).host) gone = getComputedStyle(n).position === 'fixed';
  if (before) return gone && el.stardustAnswered === true;
  if (gone) el.stardustAnswered = true; return gone;
}

/**
 * Waits until the page is being drawn, at most `ms`: a browser that draws in software (DRAW_ARGS) needs 3 to 4 s for its first picture on some machines, and a click
 * waits for one. On a page that came quickly the click on a cookie box gave up first, and the box stayed in the picture. Where the page is drawn already it is 2 frames.
 * The page's own script may have replaced what tells of a frame: after a third of the time a picture of one pixel is asked for as well, from outside the page.
 * Nothing drawn by then: it throws (`notDrawn`). Nobody can say what is on such a page, and a picture without the question would be a wrong one. Its words are those of a lost picture (check-once.mjs): taken once more.
 */
export async function beingDrawn(page, ms = 15000) {
  const timers = []; const after = (t) => new Promise((ok) => { timers.push(setTimeout(() => ok(false), t)); }); const end = after(ms);
  const frame = Promise.resolve(page.evaluate(() => new Promise((ok) => { requestAnimationFrame(() => requestAnimationFrame(() => ok(true))); }))).then(() => true, () => true); // a page that left meanwhile is its caller's to judge
  let came = await Promise.race([frame, after(ms / 3)]);
  if (!came) came = await Promise.race([frame, end, (async () => page.screenshot({ clip: { x: 0, y: 0, width: 1, height: 1 }, timeout: ms }))().then(() => true, () => end)]);
  for (const t of timers) clearTimeout(t); if (came) return;
  const why = `Timeout ${ms}ms exceeded: the browser has drawn nothing of the page, so nothing was looked for or pressed on it. The machine is too busy, or a script of the page never ends`; console.error(`[live-session] ${why}`); throw Object.assign(new Error(why), { notDrawn: true });
}

/**
 * The consent pass every live instrument shares (dismissOverlays, crawl.mjs, dynamics settlePage).
 * Candidates in list order, each resolved to its first VISIBLE match (CMPs repeat the accept
 * class in a hidden preference panel); a click is credited only once that control is gone
 * for a visitor (consentGoneInPage), else the next candidate is tried (a second layer, a manager still initialising).
 * One union probe first, so a page with no consent control costs one round trip.
 * A generic candidate (words, not a vendor's id or class) is pressed only where consentAnswerInPage says that it answers a
 * cookie question: the banner is often gone when this runs again, and a card of the page has the words too. What was
 * pressed and did not go away is said on stderr: it may have changed the page.
 * `saveState: false`: the answer is not kept for the next browser, and nothing waits to write it (many pages of ours at once).
 * Returns the credited selector, or null.
 */
export async function acceptConsent(page, candidates = CONSENT_CANDIDATES, { settleMs = 1500, saveState = true } = {}) {
  if (!(await page.locator(candidates.join(', ')).locator('visible=true').count().catch(() => 0))) return null;
  await beingDrawn(page); const pressed = new Set();
  const press = async (sel, btn) => {
    try {
      const label = await btn.evaluate((e) => (e.innerText || e.getAttribute('aria-label') || e.tagName).replace(/\s+/g, ' ').trim().slice(0, 80));
      await btn.click({ timeout: 3000 }); pressed.add(label);
      for (const until = Date.now() + 3000; !(await btn.evaluate(consentGoneInPage));) { if (Date.now() > until) return false; await new Promise((ok) => { setTimeout(ok, 50); }); }
      pressed.delete(label);
      await page.waitForTimeout(settleMs);
      if (saveState && typeof page.url === 'function') await persistLiveStorageState(page, page.url(), { waitForRateLimit: true });
      return true;
    } catch { return false; /* still showing after the click, or gone before it: try next */ }
  };
  const answered = (btn) => btn.evaluate(consentGoneInPage, true).catch(() => false); // a faded button still counts as visible for the browser's driver
  const pass = async () => {
    const vendor = candidates.filter((sel) => !isGenericConsent(sel)); const generic = candidates.filter(isGenericConsent);
    for (const sel of vendor) {
      const loc = page.locator(sel).locator('visible=true').first();
      const btn = await loc.count().catch(() => 0) ? await loc.elementHandle({ timeout: 1000 }).catch(() => null) : null;
      if (btn && !await answered(btn) && await press(sel, btn)) return sel;
    }
    // a whole answer of any candidate before a label that needs its surroundings, before one that accepts less
    for (const kind of [1, 2, 3]) {
      for (const sel of generic) {
        for (const btn of await page.locator(sel).locator('visible=true').elementHandles().catch(() => [])) {
          if (await btn.evaluate(consentAnswerInPage).catch(() => 0) !== kind || await answered(btn)) continue;
          if (await press(sel, btn)) return sel;
          break;
        }
      }
    }
    return null;
  };
  const answer = await pass();
  for (const label of pressed) console.error(`[live-session] cookie step: pressed "${label}" and it did not go away. The page may have changed: look at its picture`);
  return answer;
}

// Container candidates for timed marketing/newsletter interstitials (CH-1).
// [role=dialog]/[aria-modal]/.modal alone is NOT enough: the recorded
// fashion-retailer "Sign up, stay updated!" panel is a bare `#wps_popup` div —
// no role, no modal class, and the wrapper itself measures 0x0 while its
// visible panel is a fixed child. Hence the popup/newsletter id+class
// markers, and hence the close-control-visibility test below (the ROOT may
// be 0x0 even while the interstitial is showing).
// The pop-ups of outside services say neither: by the service's own classes. Only one that was seen; a bar such a service puts at the edge is not among them.
const SERVICE_POPUPS = { Unbounce: '.ub-emb-iframe-wrapper' };
const SERVICE_CLOSE = '.ub-emb-close';
const MODAL_ROOTS = ['[role="dialog"], [aria-modal="true"], .modal, [id*="popup" i], [class*="popup" i], [id*="newsletter" i], [class*="newsletter" i]', ...Object.values(SERVICE_POPUPS)].join(', ');
const MODAL_CLOSE_CANDIDATES = [
  '[aria-label*="close" i]',
  'button[class*="close" i]',
  '[class*="close" i] button',
  '[class*="close-button" i]',
  '[data-dismiss]',
  'button:has-text("×")',
  'button:has-text("✕")',
  'button:has-text("Close")',
  'button:has-text("No thanks")',
  'button:has-text("No, thanks")',
  SERVICE_CLOSE,
];
/** What a frame answers, '' when it does not within `ms`: a frame whose page never comes must not hold up the capture. */
const inTime = (p, ms) => { let t; return Promise.race([p.catch(() => ''), new Promise((ok) => { t = setTimeout(ok, ms, ''); })]).finally(() => clearTimeout(t)); };
/** The outside service a pop-up with this close control is from, and its words where they stand in a frame, which the page itself cannot read. null = the site's own. */
async function servicePopup(btn) {
  const service = await btn.evaluate((e, all) => (all.find(([, css]) => e.closest(css)) || [null])[0], Object.entries(SERVICE_POPUPS)).catch(() => null); if (!service) return null; let says = '';
  const box = (await btn.evaluateHandle((e, css) => e.closest(css), SERVICE_POPUPS[service]).catch(() => null))?.asElement(); const frames = box ? await box.$$('iframe').catch(() => []) : [];
  for (const f of frames) { const frame = await f.contentFrame().catch(() => null); if (frame) says += ` ${await inTime(frame.evaluate(() => (document.body ? document.body.innerText : '')), 2000)}`; }
  return { service, says: says.replace(/\s+/g, ' ').trim().slice(0, 600) };
}
/** The pop-up of an outside service that lies over the page now: { service, says, at: where its close control is, gone() }. null = none. It presses nothing: for a tool that has its own way to press. */
export async function servicePopupShown(page) {
  const btn = await page.locator(Object.values(SERVICE_POPUPS).join(', ')).locator(SERVICE_CLOSE).locator('visible=true').first().elementHandle({ timeout: 300 }).catch(() => null); const b = btn && await btn.boundingBox().catch(() => null); if (!b) return null;
  return { ...await servicePopup(btn), at: [b.x + b.width / 2, b.y + b.height / 2], gone: async () => !(await btn.isVisible().catch(() => false)) };
}

/** Runs IN THE PAGE: how many close controls show in what may be a pop-up. Cheap: the full look is worth it only when this number moves. */
function closersInPage([roots, css, words]) {
  const shows = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length > 0; const said = new RegExp(words, 'i'); const all = new Set();
  for (const r of document.querySelectorAll(roots)) for (const e of r.querySelectorAll('*')) if ((e.matches(css) || (e.localName === 'button' && said.test(e.textContent))) && shows(e)) all.add(e);
  return all.size;
}
/** What dismissOverlays would find to do now, as a text that stays the same while nothing comes or goes; '' = nothing. */
export async function overlaysShowing(page, extra = []) {
  const [own, consent, closers] = await Promise.all([
    Promise.all(extra.map((sel) => page.locator(sel).first().isVisible().catch(() => false))), page.locator(CONSENT_CANDIDATES.join(', ')).locator('visible=true').count().catch(() => 0),
    page.evaluate(closersInPage, [MODAL_ROOTS, MODAL_CLOSE_CANDIDATES.filter((s) => !s.includes(':has-text')).join(', '), '×|✕|close|no,? thanks']).catch(() => 0)]);
  return own.some(Boolean) || consent || closers ? `${own.map(Number).join('')}/${consent}/${closers}` : '';
}

/** How long a note that was closed on the live page is waited for on ours: it opens after a moment there too. */
export const NOTE_MS = 3000;
/** Runs IN THE PAGE on a close control, before it is used: the boxes around it and what they say. */
function notesBefore(btn) {
  window.__sdNote = []; for (let e = btn.parentElement; e && e !== document.body && e !== document.documentElement; e = e.parentElement) window.__sdNote.push([e, e.innerText || '']);
}
/** After it was used: the words of the largest of them that is gone. That is the note, whatever else its container holds. */
function noteAfter() {
  const gone = (window.__sdNote || []).filter(([e]) => !e.isConnected || !e.checkVisibility({ visibilityProperty: true }) || !e.getClientRects().length).pop(); delete window.__sdNote;
  return gone ? gone[1].replace(/\s+/g, ' ').trim().slice(0, 600) : '';
}
/**
 * Runs IN THE PAGE: the control that closes the note with these words, whatever its class; null when no such note shows
 * or it has nothing to close it with. The smallest box that says the same, at least 4 of 5 words both ways.
 */
export function noteCloser(said) {
  const words = (t) => new Set(t.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(Boolean)); const want = words(said); if (want.size < 3) return null;
  const shows = (e) => e.checkVisibility({ visibilityProperty: true }) && e.getClientRects().length > 0; let box = null;
  for (const e of document.body.querySelectorAll('*')) {
    const n = e.textContent.length; if (n < said.length * 0.6 || n > said.length * 4 + 400 || e.closest('script,style') || !shows(e)) continue;
    const has = words(e.innerText || ''); const both = [...want].filter((w) => has.has(w)).length;
    if (both >= 0.8 * Math.max(want.size, has.size) && (!box || box.contains(e))) box = e;
  }
  for (let e = box, i = 0; e && e !== document.body && i < 3; e = e.parentElement, i += 1) { // the control may stand beside the words
    const has = words(e.innerText || ''); if (has.size > want.size * 1.25 + 2) break;
    const all = [...e.querySelectorAll('button,[role=button],a,[class*="close" i],[aria-label*="close" i]')].filter(shows);
    const by = all.find((b) => /close|dismiss/i.test(`${b.getAttribute('aria-label') || ''} ${b.getAttribute('title') || ''} ${b.getAttribute('class') || ''}`) || /^(×|✕|close|no,? thanks)$/i.test((b.innerText || '').trim())) || all.find((b) => b.matches('button,[role=button]') && !(b.innerText || '').trim());
    if (by) return by;
  }
  return null;
}

/**
 * Dismiss the two overlay classes that corrupt live measurement:
 *   (a) cookie consent — clicked (never removed), acceptConsent above;
 *   (b) timed marketing/newsletter interstitials (CH-1) — every modal-like
 *       container with a VISIBLE close control gets it clicked, verified
 *       gone. Because these fire on a TIMER (recorded: a fashion retailer's panel
 *       appears ~5–9s after load), the sweep polls for late arrivals for up
 *       to `lateWindowMs` (default 6000) when nothing was dismissed yet.
 * `extra` selectors are site-specific dismissers, clicked first (each once).
 * `settleMs`: the wait after consent was accepted (a caller that waits for a calm page itself needs less). `saveState`: acceptConsent's.
 * Parks the mouse afterwards (bottom-left — dead space on virtually every
 * layout) so no :hover-styled element under the cursor captures hovered.
 * `notes`: on a page of ours, the words of the notes that were closed on the live page. Then only those are closed, by
 * their words, whatever class ours gives them; a note the live page did not have stays. null = by class, as on a live page.
 * Returns { extra: [...], consent: <sel|null>, marketing: [...], notes: [the words of each note that was closed], stuck: [those that show and whose control closed nothing],
 * popups: [{ service, says }, those of an outside service], looks: [when it looked], seen: [{ what: 'extra' | 'consent' | 'note', at: when it was found }] } (times in ms).
 */
export async function dismissOverlays(page, { extra = [], lateWindowMs = 6000, settleMs = 1500, saveState = true, notes = null } = {}) {
  await beingDrawn(page); const dismissed = { extra: [], consent: null, marketing: [], notes: [], popups: [], stuck: [], looks: [Date.now()], seen: [] };
  if (notes === null && typeof page.url === 'function') await refuseBlockPage(page, page.url()); // nothing of a CAPTCHA is pressed

  for (const sel of extra) {
    try {
      const btn = page.locator(sel).first();
      if (await btn.count() && await btn.isVisible()) {
        const at = Date.now(); await btn.click({ timeout: 3000 });
        await page.waitForTimeout(1000);
        dismissed.extra.push(sel); dismissed.seen.push({ what: 'extra', at });
      }
    } catch { /* candidate absent — try next */ }
  }

  const asked = Date.now(); dismissed.consent = await acceptConsent(page, CONSENT_CANDIDATES, { settleMs, saveState });
  if (dismissed.consent) dismissed.seen.push({ what: 'consent', at: asked });

  // marketing/newsletter interstitials — close every modal container that
  // shows a visible close control. Gate on the CONTROL's visibility, not the
  // root's: the recorded fashion-retailer wrapper is 0x0 while its panel shows.
  const closeVisibleDialogs = async () => {
    let acted = 0;
    const roots = page.locator(MODAL_ROOTS);
    const n = Math.min(await roots.count().catch(() => 0), 25);
    for (let i = 0; i < n; i += 1) {
      const root = roots.nth(i);
      for (const sel of MODAL_CLOSE_CANDIDATES) {
        try {
          const btn = root.locator(sel).first();
          if (!(await btn.count()) || !(await btn.isVisible())) continue;
          const at = Date.now(); await btn.evaluate(notesBefore).catch(() => {}); const from = await servicePopup(btn);
          await btn.click({ timeout: 3000 });
          await page.waitForTimeout(800);
          // verify the interstitial actually went away before crediting the click
          if (!(await btn.isVisible().catch(() => false))) {
            dismissed.marketing.push(sel); const said = await page.evaluate(noteAfter).catch(() => '') || (from ? from.says : ''); if (said) dismissed.notes.push(said);
            if (from) dismissed.popups.push({ service: from.service, says: said });
            dismissed.seen.push({ what: 'note', at }); acted += 1;
          }
          break;
        } catch { /* candidate absent — try next */ }
      }
    }
    return acted;
  };
  const closeKnownNotes = async () => {
    let acted = 0;
    for (const said of notes.filter((n) => !dismissed.notes.includes(n))) {
      const btn = (await page.evaluateHandle(noteCloser, said).catch(() => null))?.asElement(); if (!btn) continue;
      try {
        const at = Date.now(); await btn.click({ timeout: 3000 }); await page.waitForTimeout(300);
        if (!(await btn.isVisible().catch(() => false))) { dismissed.notes.push(said); dismissed.marketing.push(`its words: "${said.slice(0, 40)}"`); dismissed.seen.push({ what: 'note', at }); acted += 1; continue; }
      } catch { /* covered: it stays, and shows in the picture */ }
      if (!dismissed.stuck.includes(said)) dismissed.stuck.push(said);
    }
    return acted;
  };
  const sweep = () => { dismissed.looks.push(Date.now()); return (notes ? closeKnownNotes : closeVisibleDialogs)(); }; const over = () => notes && dismissed.notes.length >= new Set(notes).size;
  // timed modals fire late (recorded: ~5–9s post-load) — poll until one is
  // dismissed or the window closes; a page with no interstitial burns the
  // window once, which is the price of not baking a modal into the capture.
  const deadline = Date.now() + lateWindowMs;
  let acted = await sweep();
  while (!(notes ? over() : acted) && Date.now() < deadline) {
    await page.waitForTimeout(notes ? 250 : 1500);
    acted = await sweep();
  }

  dismissed.stuck = dismissed.stuck.filter((n) => !dismissed.notes.includes(n));
  // park the mouse (rule 10): a dismissal click leaves the virtual cursor at
  // the button's coordinates; anything :hover-styled under it captures hovered.
  const vp = page.viewportSize();
  await page.mouse.move(0, (vp ? vp.height : 900) - 1).catch(() => {});

  return dismissed;
}

// ---- page size before a screenshot (#602) ----------------------------------------------------------------------------
// Chrome lays nothing out past 2^25 px, its LayoutUnit maximum: a document that measures that in either direction is
// a page whose own CSS overflowed (recorded: a CMS listing widget with a column width of `calc(100% / 0)` — the page is
// 33,554,432 px wide and tall in every browser), not a long page. A full-page screenshot of it takes gigabytes and
// kills the renderer or the container; a stitched capture would loop for days. Every capture instrument measures the
// page first (pageSizeInPage) and asks shotPlan / layoutOverflow before it captures more than the viewport.
export const LAYOUT_MAX_PX = 33554432;
// The tallest full-page screenshot an instrument takes in one call; a taller page is captured down to here
// (Playwright: `fullPage: true` with a `clip` — a `clip` without `fullPage` stops at the viewport).
export const SHOT_MAX_HEIGHT = 30000;

/** Runs IN THE PAGE (page.evaluate(pageSizeInPage)): the document's scroll size → { w, h } in CSS px. */
export function pageSizeInPage() {
  const de = document.documentElement; const b = document.body;
  return { w: Math.max(de.scrollWidth, b ? b.scrollWidth : 0), h: Math.max(de.scrollHeight, b ? b.scrollHeight : 0) };
}

/** The page reached Chrome's layout maximum in either direction (a CSS defect on the page) → the line that says so, else null. */
export function layoutOverflow(size) {
  if (!size || !(size.w >= LAYOUT_MAX_PX || size.h >= LAYOUT_MAX_PX)) return null;
  return `layout overflow: the page lays out at ${size.w}x${size.h}px, Chrome's layout maximum — a CSS defect on the source page (a size such as calc(100% / 0)), the same in a visitor's browser; capturing it again cannot help`;
}

/**
 * How to screenshot a page of `size` ({ w, h } from pageSizeInPage; null = not measured) in a viewport `viewportWidth`
 * wide → { mode, clip, reason }: 'fullPage' (clip null — as every instrument did before #602), 'capped' (taller than
 * maxHeight: fullPage with `clip` down to maxHeight), or 'viewport' (layout overflow, or wider than 4 viewports: the
 * viewport only). `reason` names why a capture is less than the full page.
 */
export function shotPlan(size, viewportWidth, { maxHeight = SHOT_MAX_HEIGHT } = {}) {
  if (!size || !Number.isFinite(size.w) || !Number.isFinite(size.h)) return { mode: 'fullPage', clip: null, reason: null };
  const overflow = layoutOverflow(size);
  if (overflow) return { mode: 'viewport', clip: null, reason: overflow };
  if (size.w > viewportWidth * 4) return { mode: 'viewport', clip: null, reason: `the page is ${size.w}px wide, more than 4 viewports of ${viewportWidth}px — the viewport only` };
  if (size.h > maxHeight) return { mode: 'capped', clip: { x: 0, y: 0, width: Math.min(size.w, viewportWidth), height: maxHeight }, reason: `the page is ${size.h}px tall — captured down to ${maxHeight}px` };
  return { mode: 'fullPage', clip: null, reason: null };
}
