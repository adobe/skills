/**
 * skills/stardust/scripts/lib/live-stop.mjs — owns the end of all loads of a live site that answered with a block page.
 *
 * The first block page ends them for the whole run: one file per site under `stardust/replica/live-stopped/` of the
 * project (the working directory), read before every load, so the processes beside the one that met it stop as well. It
 * stays until a person removes it. Outside a project there is no run: the load that met it fails, as it always did.
 * `final`: a CAPTCHA, which nothing here solves or passes. A vendor's denial page without one ends the headless loads: the
 * headed tier and the crawler's own ladder may still ask, as documented there.
 * Consumers: live-session.mjs (writes it; gotoLive, runLiveNavigation, dismissOverlays), crawl.mjs, and the scripts that ask
 * a live site for something without a browser.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import path from 'node:path';

export const LIVE_STOPPED = path.join('stardust', 'replica', 'live-stopped');
const hostOf = (url) => { try { const u = new URL(url); return /^https?:$/.test(u.protocol) ? u.hostname.toLowerCase().replace(/\.$/, '').replace(/^www\./, '') : null; } catch { return null; } };
const fileOf = (host) => path.join(LIVE_STOPPED, `${encodeURIComponent(host)}.json`);

/** The stop of this URL's site → { host, at, url, marker, final } or null. A file that cannot be read is a final stop. */
export function liveStopped(url) {
  const host = hostOf(url); if (!host || !existsSync(fileOf(host))) return null;
  try { return { ...JSON.parse(readFileSync(fileOf(host), 'utf8')), host }; } catch { return { host, at: null, url: null, marker: 'a block page', final: true }; }
}

/** The one line: which site, what it answered, and that nothing of it is loaded any more. */
export const stoppedLine = (s) => `STOPPED: ${s.host} answered with a block page${s.url ? ` at ${s.url}` : ''} (${s.marker}). Nothing of that site is loaded any more in this run${s.final ? ': do not try another way in' : ', except with --headed'}. A person decides what comes next, and lifts this by removing ${fileOf(s.host)}`;

/** Ends all loads of this URL's site → the stop. The first one stands and is said once, on stderr; only a final one replaces one that is not. */
export function stopLive(url, marker, { final = false } = {}) {
  const host = hostOf(url); if (!host) return null;
  const was = liveStopped(url); if (was && (was.final || !final)) return was;
  const stop = { host, at: new Date().toISOString(), url: String(url).split(/[?#]/)[0], marker, final };
  if (!existsSync('stardust') || existsSync(path.join('stardust', 'SKILL.md'))) return stop; // no project here, or the plugin's own folder
  const temp = `${fileOf(host)}.${process.pid}`;
  try { mkdirSync(LIVE_STOPPED, { recursive: true }); writeFileSync(temp, `${JSON.stringify(stop, null, 1)}\n`); renameSync(temp, fileOf(host)); } catch (e) { console.error(`[live-stop] ${fileOf(host)} could not be written, other processes go on: end them. ${e.message}`); }
  console.error(stoppedLine(stop)); return stop;
}

/** The error of a site that is stopped: a BotChallengeError (exit 3), `stopped` = the stop. */
export const stoppedError = (stop, url) => Object.assign(new Error(`bot challenge at ${url}: ${stoppedLine(stop)}`), { name: 'BotChallengeError', marker: stop.marker, url, stopped: stop, liveSignalRecorded: true });

/** Throws stoppedError when this URL's site is stopped; `headed`: a stop that is not final lets this load through. */
export function refuseStopped(url, { headed = false } = {}) {
  const stop = liveStopped(url); if (stop && (stop.final || !headed)) throw stoppedError(stop, url);
}
