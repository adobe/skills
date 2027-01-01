/**
 * skills/stardust/scripts/lib/live-stop.mjs — owns the end of all loads of a live site that answered with a block page.
 *
 * The first block page ends them for the whole run: one file per site under `stardust/replica/live-stopped/` of the
 * project (the working directory), read before every load, so the processes beside the one that met it stop as well. It
 * stays until a person removes it. Outside a project there is no run: the load that met it fails, as it always did.
 * `final`: a CAPTCHA, which nothing here solves or passes. A vendor's denial page without one ends the headless loads: the
 * headed tier and the crawler's own ladder may still ask, as documented there.
 *
 * One retry (STARDUST_ONE_RETRY=1, set by check-once.mjs for its live loads): a refusal of any kind, also a bare 403 or 429 or
 * an "access denied", stops all loads at once. Then one single load is let through, nothing else (retryLive). Refused or
 * without an answer: the end. Answered: the loads go on, one at a time; a page that is refused again then is refused by
 * itself, a second page ends all loads for good. `phase` in the file says which: refused → retry → slow | ended.
 * A CAPTCHA has no retry.
 * Consumers: live-session.mjs (writes it; gotoLive, runLiveNavigation, dismissOverlays), crawl.mjs, and the scripts that ask
 * a live site for something without a browser.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const LIVE_STOPPED = path.join('stardust', 'replica', 'live-stopped');
const hostOf = (url) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '') : null; } catch { return null; } };
const RETRY = 'STARDUST_LIVE_RETRY';
const bare = (url) => String(url).split(/[?#]/)[0];
const inProject = () => existsSync('stardust') && !existsSync(path.join('stardust', 'SKILL.md')); // a run's project, not the plugin's own folder
function put(s) {
  const file = fileOf(s.host); const temp = `${file}.${process.pid}`;
  try { mkdirSync(LIVE_STOPPED, { recursive: true }); writeFileSync(temp, `${JSON.stringify(s, null, 1)}\n`); renameSync(temp, file); } catch (e) { console.error(`[live-stop] ${file} could not be written, other processes go on: end them. ${e.message}`); }
}
const fileOf = (host) => path.join(LIVE_STOPPED, `${encodeURIComponent(host)}.json`);

/** A retry whose process is gone, or that began long ago on another machine, was none: it is still to come. */
const lost = (s) => { const [pid, at] = String(s.retry).split('-').map(Number); if (!(Date.now() - at < 900000)) return true; try { process.kill(pid, 0); return false; } catch (e) { return e.code !== 'EPERM'; } };
/** What stands in the file of this URL's site, or null. */
function onFile(url) {
  const host = hostOf(url); if (!host || !existsSync(fileOf(host))) return null;
  try { const s = { ...JSON.parse(readFileSync(fileOf(host), 'utf8')), host }; return s.phase === 'retry' && lost(s) ? { ...s, phase: 'refused', retry: undefined } : s; } catch { return { host, at: null, url: null, marker: 'a block page', final: true }; }
}
/** The stop of this URL's site → { host, at, url, marker, final, phase } or null. A file that cannot be read is a final stop. The one retry and, once it was answered, all others get through. */
export function liveStopped(url) {
  const s = onFile(url); return !s || s.phase === 'slow' || (s.phase === 'retry' && s.retry === process.env[RETRY]) ? null : s;
}
/** The stop that stays: null while the one retry is still to come or under way. */
export function liveEnded(url) { const s = onFile(url); return s && (!s.phase || s.phase === 'ended') ? s : null; }
/** Where the one retry stands: null (nothing refused), 'refused', 'retry', 'slow' or 'ended'; `pages` = the addresses refused so far that did not answer since. */
export function livePhase(url) { const s = onFile(url); return { phase: s ? s.phase || 'ended' : null, pages: s ? (s.refusals || []).map((r) => r.url) : [] }; }
export const refusedLine = (s) => `REFUSED: ${s.host} answered ${s.url} with ${s.marker}. All loads of that site are stopped; one more load asks whether it answers again`;

/** The one line: which site, what it answered, and that nothing of it is loaded any more. */
export const stoppedLine = (s) => (['refused', 'retry'].includes(s.phase) ? refusedLine(s) : s.phase === 'ended' ? `STOPPED: ${s.host} refused this machine: ${s.refusals.map((r) => `${r.url} (${r.marker})`).join(', then ')}. Nothing of that site is loaded any more in this run: no other way in, and no waiting until it answers. What is captured stays. A person lifts this by removing ${fileOf(s.host)}` : `STOPPED: ${s.host} answered with a block page${s.url ? ` at ${s.url}` : ''} (${s.marker}). Nothing of that site is loaded any more in this run${s.final ? ': do not try another way in' : ', except with --headed'}. A person decides what comes next, and lifts this by removing ${fileOf(s.host)}`);

/** Ends all loads of this URL's site → the stop. The first one stands and is said once, on stderr; only a final one replaces one that is not. */
export function stopLive(url, marker, { final = false } = {}) {
  const host = hostOf(url); if (!host) return null;
  const was = onFile(url); if (was && !was.phase && (was.final || !final)) return was;
  const stop = { host, at: new Date().toISOString(), url: String(url).split(/[?#]/)[0], marker, final };
  if (!inProject()) return stop;
  put(stop); console.error(stoppedLine(stop)); return stop;
}

const samePage = (a, b) => bare(a) === bare(b);
/** Is the one retry asked for here? */
export const oneRetry = () => process.env.STARDUST_ONE_RETRY === '1' && inProject();
/** The site refused this page. The first refusal stops all loads, one of the retry or of a second page ends them. → the state */
export function refusedLive(url, marker) {
  const host = hostOf(url); if (!host) return null; const s = onFile(url) || { host, phase: 'none', refusals: [] }; if (!s.phase || s.phase === 'ended') return s;
  const at = new Date().toISOString(); const known = (s.refusals || []).some((r) => samePage(r.url, url)); const refusals = known && s.phase !== 'retry' ? s.refusals : [...(s.refusals || []), { url: bare(url), marker, at }];
  const phase = { none: 'refused', refused: 'refused', retry: 'ended', slow: known ? 'slow' : 'ended' }[s.phase]; const next = { host, at, url: bare(url), marker, final: phase !== 'slow', phase, refusals }; put(next); if (phase !== s.phase) console.error(stoppedLine(next)); return next;
}
/** The one load that may ask again → its token for STARDUST_LIVE_RETRY, or null: another process has it, or there is none to give. */
export function retryLive(url) {
  const s = onFile(url); if (!s || s.phase !== 'refused') return null; const token = `${process.pid}-${Date.now()}`; const mine = `${fileOf(s.host)}.retry`;
  try { writeFileSync(mine, token, { flag: 'wx' }); } catch { return null; } put({ ...s, phase: 'retry', retry: token }); rmSync(mine, { force: true }); return token;
}
/** The site gave this page: it is refused no longer, and after the retry the loads go on. */
export function answeredLive(url) {
  const s = onFile(url); if (!s || !['retry', 'slow'].includes(s.phase)) return; const refusals = s.refusals.filter((r) => !samePage(r.url, url)); if (s.phase === 'slow' && refusals.length === s.refusals.length) return;
  const { retry, ...rest } = s; put({ ...rest, phase: 'slow', final: false, refusals }); if (s.phase === 'retry') console.error(`[live-stop] ${s.host} answers again: one load at a time from now on`);
}
/** The one retry is over. Without an answer, whatever the reason, it is the end. → the phase */
export function retryOver(url) {
  const s = onFile(url); if (s && s.phase === 'retry') { const { retry, ...rest } = s; const next = { ...rest, phase: 'ended', final: true, refusals: [...s.refusals, { url: bare(url), marker: 'no answer to the one retry', at: new Date().toISOString() }] }; put(next); console.error(stoppedLine(next)); } return livePhase(url).phase;
}

/** The error of a site that is stopped: a BotChallengeError (exit 3), `stopped` = the stop. */
export const stoppedError = (stop, url) => Object.assign(new Error(`bot challenge at ${url}: ${stoppedLine(stop)}`), { name: 'BotChallengeError', marker: stop.marker, url, stopped: stop, liveSignalRecorded: true });

/** Throws stoppedError when this URL's site is stopped; `headed`: a stop that is not final lets this load through. */
export function refuseStopped(url, { headed = false } = {}) {
  const stop = liveStopped(url); if (stop && (stop.final || !headed)) throw stoppedError(stop, url);
}
