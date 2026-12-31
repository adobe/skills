/* eslint-disable no-console, max-len */
/**
 * features-beside.mjs — a page check uses the dynamic features of the build too, while it judges pages: those of stardust/dynamics/parity.json that no
 * check has used yet, or that failed. Used only after the pages, their faults came when the pages were done, and each repair of shared code made pages due again.
 * They come after the home page and the pages judged for the first time, one at a time, from the same queue of browsers. A fault uses no round of any page.
 * It is no verdict: at the end all of them are used once more, on the final build (dynamics-check.mjs --require-operated, close-run.mjs).
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { notInMine } from './run-queue.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DYNAMICS = ['../../dynamics/scripts', '../dynamics'].map((p) => join(HERE, p)).find((d) => existsSync(join(d, 'used.mjs')));
const TAIL_MS = 180000; // the pages are judged: so long the check still waits for features, the next one does the rest
/** An empty list is offered only where the capture shows nothing (`seen`). Pure. */
export const noList = (seen) => `NOW: the first page of every type is on the host, and the feature list is not there: write stardust/dynamics/parity.json now, beside the repairs. Every check then uses the features by itself. ${seen.length ? `The live pages have ${seen.join(', ')}` : 'The capture shows no feature. Has the site none? { "features": [] }'}`;
const some = (l, n) => `${l.slice(0, n).join('; ')}${l.length > n ? `; ${l.length - n} more in summary.md` : ''}`;
const failing = (u, broken, say) => `${broken.length} feature(s) do not work on this host: ${some(broken.map(say), 6)}. Repair them with the faults of the pages and publish once. No page loses a round by it; the next check after a change uses them again`;

/**
 * The end of a check: one line for each feature that does not work, with its reason, eight at most, then one for all that no check has used yet: those are no work. While pages are open it is work beside them: in a run
 * two features failed at the end of every check for 38 minutes, and were looked at when all pages had passed. Pure.
 */
export const besideLines = ({ broken, never }, say, pagesOpen) => { const head = pagesOpen ? 'BESIDE THE PAGES' : 'BEFORE YOU FINISH'; const more = broken.length - 8; return [...broken.slice(0, 8).map((u) => `${head}: ${say(u)}`), ...(more > 0 ? [`… and ${more} more that do not work, in summary.md`] : []),
  ...(never.length ? [`not used by any check yet, the next one does it: ${never.map((f) => f.feature || f.id).join(', ')}`] : [])]; };

/** What of the features does not work, for the summary. */
export async function brokenFeatures(origin) { if (!DYNAMICS) return []; const u = await import(join(DYNAMICS, 'used.mjs')); return u.featuresNow(origin).broken.map(u.sayBroken); }
/** What of the features is ours to repair and fails nothing, as the last full replay found it. */
export async function featureRepairs() { if (!DYNAMICS) return []; const u = await import(join(DYNAMICS, 'used.mjs')); return u.repairsNow ? u.repairsNow().map((l) => `REPAIR ${l}`) : []; }

/**
 * Starts when `first` is done, if `ready()`: every type has a page on the host and the host serves the code that is here. → end(): waits for them, not for
 * ever, and gives the lines for the end of the check. `children` = the processes that end with the check; `home` = the record of the home page.
 */
export function featuresBeside({ origin, first, ready, home, browsers, children, log, tailMs = TAIL_MS }) {
  if (!DYNAMICS) return async () => [];
  let child = null; let over = false;
  const work = (async () => {
    await first; if (over || !await ready()) return; const u = await import(join(DYNAMICS, 'used.mjs')); const now = u.featuresNow(origin);
    if (!now.list) { console.log(noList(u.seenOnSource())); return; } if (!now.due.length) return; const from = Date.now();
    const code = await new Promise((ok) => {
      child = spawn(process.execPath, [join(DYNAMICS, 'dynamics-check.mjs'), '--origin', origin, '--open', ...(home ? ['--home', home] : [])], { stdio: ['ignore', 'ignore', 'pipe'], env: { ...process.env, ...notInMine(), STARDUST_MAX_BROWSERS: String(browsers) } });
      let said = ''; child.stderr.on('data', (d) => { said = (said + d).slice(-2000); }); children.add(child); child.on('error', () => ok(1)); child.on('close', (c) => { children.delete(child); if (![0, 1, 143].includes(c)) console.log(`the features were not used: ${said.trim().split('\n').pop()}`); ok(c); });
    });
    const then = u.featuresNow(origin); log('features', { due: now.due.length, left: then.never.length, broken: then.broken.length, exit: code, took: Math.round((Date.now() - from) / 1000) });
    if (!over && then.broken.length) console.log(`NOW: ${failing(u, then.broken, u.sayBroken)}`);
  })().catch((e) => { console.log(`the features were not used: ${e.message.split('\n')[0]}`); });
  return async (pagesOpen = 0) => {
    over = true; let timer; await Promise.race([work, new Promise((ok) => { timer = setTimeout(ok, tailMs); })]); clearTimeout(timer);
    if (child && child.exitCode === null && child.signalCode === null) { child.kill('SIGTERM'); await work; }
    const u = await import(join(DYNAMICS, 'used.mjs')); const { list, never, broken, works, persons } = u.featuresNow(origin); if (!list || !list.length) return [];
    return [...besideLines({ broken, never }, u.sayBroken, pagesOpen), `features: ${works} of ${list.length} worked when they were used${persons ? `, ${persons} a person has to look at` : ''}${never.length ? `, ${never.length} not used yet` : ''}. ${broken.length ? `Repair what does not work ${pagesOpen ? 'now, with the faults of the pages, not when they are done' : 'now'}, and publish once: no page loses a round by it. ` : ''}Once more all of them after the last change`];
  };
}
