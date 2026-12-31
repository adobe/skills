/* eslint-disable max-len, no-restricted-syntax */
/**
 * skills/replica/scripts/open-work.mjs — which page type can be built now and has no page on the preview host yet, read from the files of the run: the live pictures are there,
 * deploy-batch.mjs has published none of its pages (a run may write all documents at once, before the first block) and no check has seen one. The home page comes before all others until its first check. For run-bg.mjs, whose `wait` does not sit while there is such
 * work: it ends at once, once for each type, for a helper's work is not seen before it is merged. A run waited 5.6 minutes for the live pictures of all pages after it had been
 * told three times that the home page could be built. After a check that failed the home page comes first again, for its hour: a run was sent on to the next type, and the repair of
 * a minute waited 17 for its check. A library, no CLI.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const GATES = 'stardust/replica/gates'; const TOLD = 'open.told'; const ROUNDS = 3; const HOUR = 3600000; // as in check-once.mjs, which imports this file
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const pathOf = (url) => { try { return decodeURIComponent(new URL(url).pathname).replace(/\/+$/, '').replace(/\.(html?|php|aspx?)$/i, '') || '/'; } catch { return null; } };

/**
 * The path of the home page, from state.json: the page that has the site's own address; else the one page of type `home`, for a site that sends its visitors
 * from / to /en or /gb has no page at /. Without either the site's own path, which is then no page of the list. Pure.
 */
export function homePath(state, path = pathOf) {
  const own = path(((state || {}).site || {}).originUrl) || '/'; const pages = ((state || {}).pages || []).filter((p) => p && p.url && !p.duplicateOf);
  if (pages.some((p) => path(p.url) === own)) return own; const typed = pages.filter((p) => /^home(-?page)?$/i.test(p.type || ''));
  return typed.length === 1 ? path(typed[0].url) : own;
}
/** rows = state.json's pages; captured, published = (row) => bool; seen = (row) => a check has judged it; home = its path. → [{ type, pages, first }], the home page alone while it is open or was never judged. Pure. */
export function openTypes(rows, { captured, published, seen, home = '/' }) {
  const pages = (rows || []).filter((p) => p && p.slug && p.url && !p.duplicateOf); const by = new Map(); for (const p of pages) by.set(p.type || p.slug, [...(by.get(p.type || p.slug) || []), p]);
  const one = pages.find((p) => pathOf(p.url) === home); const work = (type, l) => ({ type, pages: l.length, first: l.find(captured).slug });
  if (one && captured(one) && !seen(one)) return published(one) ? [] : [{ type: one.type || one.slug, pages: 1, first: one.slug, home: true }];
  return [...by].filter(([, l]) => l.some(captured) && !l.some((p) => published(p) || seen(p))).sort((a, b) => b[1].length - a[1].length).map(([type, l]) => work(type, l));
}
/** When the first check of this page began to look at it, from the check's log; NaN without one. */
const firstCheck = (file, slug) => { try { for (const l of readFileSync(file, 'utf8').split('\n')) if (l.includes('"cmd":"check"') && l.includes(`"slug":"${slug}"`)) return Date.parse(JSON.parse(l).at); } catch { /* none */ } return NaN; };
/** The same from the files under `cwd`. A page is captured when its pictures are there and the freeze no longer holds it. jobs = those that run or wait, see homeOwed; checks = false: nothing but the home page is asked for. */
export function openWork(cwd = '.', jobs = [], checks = true) {
  const state = read(join(cwd, 'stardust/state.json')); if (!state) return []; const at = (...p) => join(cwd, ...p);
  const home = homePath(state); const { slug } = (state.pages || []).find((p) => p && p.url && !p.duplicateOf && pathOf(p.url) === home) || {}; const record = slug && read(at(GATES, 'check/pages', `${slug}.json`));
  const owed = record && homeOwed({ slug, record, first: firstCheck(at(GATES, 'check/log.jsonl'), slug), jobs }); if (owed) return [owed]; if (!checks) return []; const { held = {} } = read(at(GATES, 'check/freeze.json')) || {};
  let widths; try { widths = readdirSync(at(GATES)).filter((d) => /^all-\d+$/.test(d)); } catch { return []; }
  const captured = (p) => !(p.slug in held) && widths.some((w) => existsSync(at(GATES, w, p.slug, 'baseline.json'))); const seen = (p) => existsSync(at(GATES, 'check/pages', `${p.slug}.json`));
  const sent = read(at('content/.deploy-ledger.json')) || {}; const published = (p) => { const path = pathOf(p.url); return path === null || [path === '/' ? '/index' : path, `${path}/index`].some((k) => /^(live|previewed)$/.test((sent[k] || {}).status)); };
  return openTypes(state.pages, { captured, published, seen, home });
}
/**
 * Does the home page wait for its repair or the check of it? record = its page of the last check, first = when its first check began, jobs = the arguments and the start of the jobs of
 * run-bg.mjs that run or wait. → { type, pages, first, again, fails, at: [width], since, host }, or null: it passes, owes only its actions, could not be measured, has no check left, its hour is over, or a
 * check that will judge it is under way. One that judged it already, or leaves it out for want of --again, is none. Pure.
 */
export function homeOwed({ slug, record, first, jobs = [], now = Date.now() }) {
  if (!slug || !record || record.pending || !(now - first < HOUR)) return null; const bad = Object.entries(record.widths || {}).filter(([, r]) => !r.pass && !r.owed && (!r.error || r.pct != null)); if (!bad.length) return null;
  const fails = Math.max(...bad.map(([, r]) => r.counts ?? r.fails ?? 0)); const last = fails >= ROUNDS; if (last && record.again && (record.early || record.late)) return null; const again = last && !record.again; const since = Date.parse(record.at);
  const judges = ({ args, from }) => { const i = args.findIndex((x) => /(^|\/)check-once\.mjs$/.test(x)); if (i < 0 || /^(freeze|recheck|detail)$/.test(args[i + 1])) return false; const only = args.indexOf('--only'); return (only < 0 || args[only + 1].split(',').includes(slug)) && !(again && !args.includes('--again')) && !(from < since); };
  return jobs.some(judges) ? null : { type: `home again ${record.at}`, pages: 1, first: slug, fails, again, at: bad.map(([w]) => w), since, host: record.build ? new URL(record.build).origin : null };
}
/** The last line of a wait while there is such work. Pure. */
export function openLine(open, dir = relative(process.cwd(), fileURLToPath(new URL('.', import.meta.url))) || '.') {
  const [a, ...rest] = open; if (!a) return '';
  if (a.since) return `NEXT: the home page first. It failed ${Math.round((Date.now() - a.since) / 60000)} min ago at ${a.at.join(', ')} and was not judged since (why: ${GATES}/check/pages/${a.first}.json). Repair only that, push or publish it, then: node ${dir}/run-bg.mjs start --name home-after-${a.fails}${a.again ? '-again' : ''} --slots 9 -- node ${dir}/check-once.mjs --only ${a.first}${a.again ? ' --again' : ''}${a.host ? ` --eds-host ${a.host}` : ''}. Build and check nothing else before that check has begun. A helper goes on with its own pages`;
  return `NEXT: do not wait. ${a.home ? `The home page (${a.first})` : `The page type ${a.type} (${a.pages} page${a.pages > 1 ? 's' : ''}, the first is ${a.first})`} has its live pictures and is not published: build it now, publish it, check it with --only ${a.first}${rest.length ? `. So can ${rest.length} more type(s): ${rest.slice(0, 5).map((x) => x.first).join(', ')}` : ''}. Wait only if a helper of yours is on ${rest.length ? 'all of them' : 'it'}`;
}
/** Which of these types no wait has named yet; `tell` notes that it does now. */
export function untold(dir, open) { let told = []; try { told = readFileSync(join(dir, TOLD), 'utf8').split('\n'); } catch { /* none */ } return open.filter((x) => !told.includes(x.type)); }
export function tell(dir, open) { const n = untold(dir, open); if (n.length) try { appendFileSync(join(dir, TOLD), n.map((x) => `${x.type}\n`).join('')); } catch { /* no jobs here */ } }
/** How long a wait sat while a type was open, in the check's log: what this library is measured by. */
export function noteWait(cwd, seconds, open) { const f = join(cwd, GATES, 'check/log.jsonl'); if (seconds >= 1 && open.length && existsSync(f)) try { writeFileSync(f, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, cmd: 'wait', step: 'waited beside work', took: Math.round(seconds * 10) / 10, open: open.map((x) => x.type) })}\n`, { flag: 'a' }); } catch { /* read-only */ } }
