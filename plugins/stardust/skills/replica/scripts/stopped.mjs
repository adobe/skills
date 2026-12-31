/* eslint-disable max-len */
/**
 * skills/replica/scripts/stopped.mjs — a page whose check was stopped before its verdict. Its record says `pending` and which process judges it, and nobody ends that when the
 * process is gone: a page out of rounds is not judged again, and a page in work holds up the last check of every other one. So a process is known by more than its number, which
 * comes back: by its start, and on Linux by the start of the machine too (a run goes over several sessions and containers). A check that begins releases the pages nobody judges,
 * and gives the round without a verdict back, once per page: what fails is printed before a verdict, so stopping must not become a way to more rounds. A library, no CLI.
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';

/** When a process started, as text that no other one with its number has. '' = there is none, or it only waits to be cleared away; null = cannot be told here. */
export function startOf(pid) {
  if (existsSync('/proc/self/stat')) {
    try { const s = readFileSync(`/proc/${pid}/stat`, 'utf8'); const f = s.slice(s.lastIndexOf(')') + 2).split(' '); return /^[ZX]/.test(f[0]) ? '' : `${readFileSync('/proc/sys/kernel/random/boot_id', 'utf8').trim()} ${f[19]}`; } catch (e) { return e.code === 'ENOENT' && !existsSync(`/proc/${pid}`) ? '' : null; }
  }
  const r = spawnSync('ps', ['-o', 'state=,lstart=', '-p', String(pid)], { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } }); if (r.error || r.stderr) return null;
  const t = r.stdout.trim().split(/\s+/); return t.length < 6 || /^[ZX]/.test(t[0]) ? '' : t.slice(1).join(' ');
}
let mine = null;
/** This process, as a record names it: { by, since }. */
export function me() { mine ||= { by: process.pid, since: startOf(process.pid) || undefined }; return mine; }
/** Does another process judge this page now? Without `since` (a record of an older version) its number alone decides, and so it does where a start cannot be read. */
export function judgedNow(record) {
  if (!record || !record.pending || !record.by || record.by === process.pid) return false; try { process.kill(record.by, 0); } catch (e) { if (e.code !== 'EPERM' || !record.since) return false; } // EPERM: it is there, another user's; its start says whether it is the one
  const now = startOf(record.by); return now !== '' && (!record.since || now === null || now === record.since);
}
/** What a record keeps of the time before its round, until the verdict: the rounds, and what they were counted by. Pure. */
export const beforeOf = (prev, rounds) => ({ rounds, inputs: prev.inputs, widths: Object.fromEntries(Object.entries(prev.widths || {}).map(([w, r]) => [w, { fails: r.fails, ...(r.pass ? {} : { look: r.look }) }])) });
/**
 * The record of a page whose process is gone: still not judged (`pending`), and nobody's. Its round is given back when it was the first one lost and its faults were not told as
 * final (`said`: that round counts). → { record, given }. Pure.
 */
export function released({ by, since, looks, before, ...page }) {
  if (!before || page.stopped || Object.values(page.widths || {}).some((r) => r.said)) return { record: page, given: false };
  const widths = Object.fromEntries(Object.entries(page.widths || {}).map(([w, { fails, look, counts, ...r }]) => [w, { ...r, ...JSON.parse(JSON.stringify(before.widths[w] || {})) }]));
  return { record: { ...page, stopped: true, rounds: before.rounds, inputs: before.inputs, widths }, given: true };
}
/** What a stopped page still gets: 'rounds', its 'again', the 'late' check once it is changed, or 'none'. limit = failed rounds before a page is set aside. Pure. */
export const leftOf = (record, limit) => (!Object.values(record.widths || {}).some((r) => (r.fails || 0) >= limit) ? 'rounds' : !record.again ? 'again' : !record.late ? 'late' : 'none');
/** A command of these scripts, ready to use. args = those of check-once.mjs. Pure. */
export const command = (dir, name, args) => `node ${dir}/run-bg.mjs start --name ${name} --slots 9 -- node ${dir}/check-once.mjs ${args.map((a) => (/^[\w@%+=:,./-]+$/.test(a) ? a : `'${a.replace(/'/g, "'\\''")}'`)).join(' ')}`;
/**
 * One line for the pages whose check was stopped: rows = { name, given, left }: leftOf, next = the command for them, or null where this check takes them. → line or null. Pure.
 */
export function releasedLine(rows, next) {
  if (!rows.length) return null; const names = (l) => `${l.slice(0, 8).map((r) => r.name).join(', ')}${l.length > 8 ? ` and ${l.length - 8} more` : ''}`; const given = rows.filter((r) => r.given); const of = (k) => rows.filter((r) => r.left === k); const none = of('none'); const late = of('late'); const some = rows.length > none.length + late.length;
  return `not judged, the check of it was stopped and its process is gone: ${names(rows)}. No other page waits for it${given.length ? `, and the round without a verdict does not count${given.length < rows.length ? ` for ${names(given)}` : ''} (once per page)` : ''}${some && next ? `. Check it again: ${next}` : ''}${late.length ? `. ${names(late)}: its --again is used; repair it, a check of all pages looks at it once more` : ''}${none.length ? `. ${names(none)}: every check is used, list it first in the report` : ''}`;
}
