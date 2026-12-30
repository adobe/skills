/**
 * skills/replica/scripts/run-queue.mjs — one queue for the browsers of a project, whatever started them.
 *
 * A capture of the live site in the background, its second looks and two checks used to open three browsers each. On a
 * machine of four processors that was no faster than three in all, and a run that exhausts the machine is lost. Every
 * browser job of check-once.mjs now takes a place here first: `slots` places (STARDUST_MAX_BROWSERS, default 3) for all
 * processes that work in the same project, first come first served; the feature check (dynamics-check.mjs) holds one while it runs, `page-file.mjs off` too, one of them at a time. A place is a file with its holder's number; one left
 * by a stopped process is taken over. openBrowser (stardust/scripts/browser.mjs) takes one for every other process, a script of the run too, while it has a browser open:
 * holdPlace(). Who works inside a place asks for no second one: isPlaced(); a job of withBrowser takes the place of the process that started this one, one job at a time.
 *
 * Also the machine's own numbers, for whoever asks later what a run was waiting for: machineLog().
 */
/* eslint-disable no-restricted-syntax, no-await-in-loop, object-curly-newline, max-len */
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { cpus, freemem, loadavg, totalmem } from 'node:os';
import { join } from 'node:path';

export const QUEUE = 'stardust/.work/browsers';
export const COMPARES = 'stardust/.work/compares'; // comparing two pictures needs no browser: a queue of its own, limited by memory
const STALE_MS = 120000; // a holder says every 20 s that it is there; its number may be another program's by now
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; } };
const mine = new Set(); let beat = null; let tickets = 0; let lent = false;
const drop = (f) => { mine.delete(f); rmSync(f, { force: true }); };
process.on('exit', () => { for (const f of mine) { try { rmSync(f, { force: true }); } catch { /* the next one takes it over */ } } });
function hold(f) {
  mine.add(f);
  beat = beat || setInterval(() => { const now = new Date(); for (const x of mine) { try { utimesSync(x, now, now); } catch { /* gone */ } } }, 20000).unref();
}
/** Is the process behind this file gone? The number is in the file's name (a ticket) or in the file (a place). */
function gone(f, pid) {
  try {
    if (Date.now() - statSync(f).mtimeMs > STALE_MS) return true;
    const p = pid || Number(readFileSync(f, 'utf8')); return p > 0 && !alive(p); // written a moment ago and still empty: held
  } catch { return false; }
}
/** The processes above this one that have held a place, by number: a process that takes one adds its own, and what it starts inherits it. */
const HOLDERS = 'STARDUST_BROWSER_HOLDERS';
const holders = () => (process.env[HOLDERS] || '').split(' ').filter(Boolean);
function take(f) {
  try { writeFileSync(f, String(process.pid), { flag: 'wx' }); hold(f); const me = String(process.pid); if (!holders().includes(me)) process.env[HOLDERS] = [...holders(), me].join(' '); return true; } catch (e) { if (e.code !== 'EEXIST') throw e; }
  if (!gone(f)) return false;
  const old = `${f}.${process.pid}.old`; // moved first: of two that see the same dead holder one gets it
  try { renameSync(f, old); } catch { return false; }
  if (!gone(old)) { try { writeFileSync(f, readFileSync(old, 'utf8'), { flag: 'wx' }); } catch { /* taken meanwhile */ } rmSync(old, { force: true }); return false; }
  rmSync(old, { force: true }); return take(f);
}
/**
 * Run `fn` when one of `slots` places is free, or `takes` of them. → fn's result; `told({ waited, took })` in seconds, also when it throws. `fits()` = is
 * there room for it now? While others hold a place it waits for a yes; with nobody there it runs anyway.
 */
export async function withBrowser(fn, { slots = 3, dir = QUEUE, pollMs = 200, told = () => {}, takes = 1, fits = () => true } = {}) {
  mkdirSync(dir, { recursive: true }); const came = Date.now(); tickets += 1;
  const name = `wait-${String(came).padStart(15, '0')}-${process.pid}-${String(tickets).padStart(6, '0')}`; const ticket = join(dir, name); let borrowed = false;
  const wants = Math.min(takes, slots); writeFileSync(ticket, wants > 1 ? String(wants) : ''); hold(ticket); const places = [];
  const asks = (f) => { try { return Number(readFileSync(join(dir, f), 'utf8')) || 1; } catch { return 1; } };
  try {
    for (;;) {
      if (wants === 1 && !lent && dir.endsWith('browsers') && isPlaced(dir, holders().filter((x) => x !== String(process.pid)))) { lent = true; borrowed = true; break; } // the place of the process that started this one, for one job at a time: it waits for us and gives none back
      const line = readdirSync(dir).filter((f) => /^wait-\d+-\d+-\d+$/.test(f)).sort().filter((f) => { if (f === name || !gone(join(dir, f), Number(f.split('-')[2]))) return true; rmSync(join(dir, f), { force: true }); return false; });
      const before = line.slice(0, line.indexOf(name)).reduce((n, f) => n + asks(f), 0); const free = [];
      for (let i = 0; i < slots; i += 1) { const f = join(dir, `place-${i}`); let there = true; try { statSync(f); } catch { there = false; } if (!there || gone(f)) free.push(f); }
      if (free.length - before >= wants && (free.length === slots || fits())) { // those who came earlier get the other free ones
        for (const f of free.slice(before)) if (places.length < wants && take(f)) places.push(f);
        if (places.length === wants) break;
        for (const f of places.splice(0)) drop(f);
      }
      await sleep(pollMs + Math.random() * 50);
    }
  } finally { drop(ticket); }
  const start = Date.now(); const s = (a, b) => Math.round((b - a) / 100) / 10;
  try { return await fn(); } finally { for (const f of places) drop(f); if (borrowed) lent = false; told({ waited: s(came, start), took: s(start, Date.now()) }); }
}
/**
 * Does this process hold a place now, or one that started it? The number alone says nothing: the place has to be there still, in its name, and its holder alive.
 * What a holder has started so works in its place, and asks for its own as soon as the holder has given it back or was stopped.
 */
export function isPlaced(dir = QUEUE, whose = [String(process.pid), ...holders()]) {
  const who = new Set(whose);
  try { return readdirSync(dir).some((f) => { if (!/^place-\d+$/.test(f)) return false; let pid = ''; try { pid = readFileSync(join(dir, f), 'utf8').trim(); } catch { return false; } return who.has(pid) && !gone(join(dir, f)); }); } catch { return false; }
}
/** A place until `free()` is called or the process ends, for a job that is no function. → free */
export const holdPlace = (o = {}) => new Promise((ok, no) => { let free; const until = new Promise((r) => { free = r; }); withBrowser(() => { ok(free); return until; }, o).catch(no); });
/** How many wait for a place now. */
export const waiting = (dir = QUEUE) => { try { return readdirSync(dir).filter((f) => /^wait-\d+-\d+-\d+$/.test(f) && !gone(join(dir, f), Number(f.split('-')[2]))).length; } catch { return 0; } };
/** At most `n` at once in this process, in order; `urgent` ones go before those that wait. */
export function lanes(n) {
  let busy = 0; const q = [];
  const next = () => { while (busy < n && q.length) { const { fn, ok, no } = q.shift(); busy += 1; Promise.resolve().then(fn).then(ok, no).finally(() => { busy -= 1; next(); }); } };
  return (fn, urgent = false) => new Promise((ok, no) => { q[urgent ? 'unshift' : 'push']({ fn, ok, no }); next(); });
}

const cpuTimes = () => cpus().reduce((a, c) => { const t = c.times; const all = t.user + t.nice + t.sys + t.idle + t.irq; return { all: a.all + all, busy: a.busy + all - t.idle }; }, { all: 0, busy: 0 });
const number = (f) => { try { const n = Number(readFileSync(f, 'utf8').trim()); return Number.isFinite(n) ? n : null; } catch { return null; } };
const available = () => { try { return Number(/^MemAvailable:\s+(\d+)/m.exec(readFileSync('/proc/meminfo', 'utf8'))[1]) * 1024; } catch { return freemem(); } };
/** Bytes a process can still take here, or null where the system does not say. What a container holds of files counts as free: it gives it back. */
export function room() {
  if (process.platform !== 'linux') return null; const limit = number('/sys/fs/cgroup/memory.max'); const used = number('/sys/fs/cgroup/memory.current'); if (limit == null || used == null) return available();
  let files = 0; try { files = Number(/^inactive_file (\d+)/m.exec(readFileSync('/sys/fs/cgroup/memory.stat', 'utf8'))[1]); } catch { /* counted as taken */ } return Math.min(available(), limit - used + files);
}
/** The machine since `last` (a cpuTimes()): processors, how busy, memory, places taken. */
export function machine(last, dir = QUEUE) {
  const now = cpuTimes(); const d = now.all - last.all; const mb = (n) => Math.round(n / 1048576);
  const limit = number('/sys/fs/cgroup/memory.max'); const used = number('/sys/fs/cgroup/memory.current'); // a container's own, where it has one
  let browsers = 0; let waiting = 0; try { for (const f of readdirSync(dir)) { if (/^place-\d+$/.test(f)) browsers += 1; if (f.startsWith('wait-')) waiting += 1; } } catch { /* none yet */ }
  return { now, line: { cpus: cpus().length, busyPct: d > 0 ? Math.round((100 * (now.busy - last.busy)) / d) : null, load: Math.round(loadavg()[0] * 10) / 10, usedMB: mb(totalmem() - available()), totalMB: mb(totalmem()), ...(used != null ? { containerMB: mb(used) } : {}), ...(limit != null ? { containerMaxMB: mb(limit) } : {}), browsers, waiting } };
}
/** Every `everyMs` one line for the whole project, whichever process is first. → stop() */
export function machineLog(write, { dir = QUEUE, everyMs = 30000 } = {}) {
  let last = cpuTimes(); const stamp = join(dir, 'measured');
  const t = setInterval(() => {
    const m = machine(last, dir); last = m.now;
    try { if (Date.now() - statSync(stamp).mtimeMs < everyMs * 0.9) return; } catch { /* the first */ }
    try { mkdirSync(dir, { recursive: true }); writeFileSync(stamp, ''); write(m.line); } catch { /* the work goes on */ }
  }, everyMs); t.unref();
  return () => clearInterval(t);
}
