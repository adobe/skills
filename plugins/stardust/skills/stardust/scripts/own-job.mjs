/* eslint-disable no-console, max-len */
/**
 * own-job.mjs — a command that takes longer than one step may wait starts as a job of run-bg.mjs or not at all. An agent that waits for it in its shell pays
 * for all it has read once more after five minutes, and a command that hangs is noticed when the shell's limit ends, not before.
 * Called by check-once, crawl, dynamics-check and close-run. run-bg.mjs names the job it starts in STARDUST_JOB; what that job starts itself inherits it.
 * STARDUST_DIRECT=1 starts them directly: for tests, and for a person at a terminal.
 */
import { existsSync } from 'node:fs';
import { relative } from 'node:path';
import { fileURLToPath } from 'node:url';

/** NOT STARTED. No verdict: no script here says it of a page or a feature. */
export const NOT_STARTED_EXIT = 64;
export const DIRECT_HELP = `Longer than one step may wait: started with run-bg.mjs, else it prints that command and does nothing, exit ${NOT_STARTED_EXIT} (STARDUST_DIRECT=1 starts it directly)`;
const runBg = () => ['../../replica/scripts/run-bg.mjs', '../replica/run-bg.mjs'].map((p) => fileURLToPath(new URL(p, import.meta.url))).find((f) => existsSync(f));
/** Is somebody else waiting? Without run-bg.mjs beside these scripts there is no other way to start: then nothing is refused. */
export const inJob = (env = process.env) => !!(env.STARDUST_JOB || env.STARDUST_DIRECT) || !runBg();

const word = (s) => (/^[\w@%+=:,./-]+$/.test(s) ? s : `'${s.replace(/'/g, "'\\''")}'`);
const here = (f) => { const r = relative(process.cwd(), f); return r && !r.startsWith('../../..') ? r : f; };
/** The commands that start `argv` (as process.argv) as the job `name`, wait for it, and read all it said. */
export const jobCommands = (name, argv = process.argv) => { const bg = `node ${word(here(runBg()))}`; return { start: `${bg} start --name ${name} -- node ${[here(argv[1]), ...argv.slice(2)].map(word).join(' ')}`, wait: `${bg} wait ${name}`, log: `${bg} log ${name}` }; };
/** Started directly? Then the job's commands are printed, and nothing is done. → true: the caller ends with NOT_STARTED_EXIT. */
export function notHere(name, argv = process.argv) {
  if (inJob()) return false; const c = jobCommands(name, argv);
  console.log(`NOT STARTED, nothing was done: this takes longer than one step may wait. Start it as a job:\n  ${c.start}\nthen, as steps of their own, until it has ended: ${c.wait}\nall it said: ${c.log}`); return true;
}
