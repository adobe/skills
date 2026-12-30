/* eslint-disable max-len, no-restricted-syntax */
/**
 * skills/replica/scripts/open-work.mjs — which page type can be built now and has no page on the preview host yet, read from the files of the run: the live pictures are there,
 * deploy-batch.mjs has published none of its pages (a run may write all documents at once, before the first block) and no check has seen one. The home page comes before all others until its first check. For run-bg.mjs, whose `wait` does not sit while there is such
 * work: it ends at once, once for each type, for a helper's work is not seen before it is merged. A run waited 5.6 minutes for the live pictures of all pages after it had been
 * told three times that the home page could be built. A library, no CLI.
 */
import { appendFileSync, existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const GATES = 'stardust/replica/gates'; const TOLD = 'open.told';
const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };
const pathOf = (url) => { try { return decodeURIComponent(new URL(url).pathname).replace(/\/+$/, '').replace(/\.(html?|php|aspx?)$/i, '') || '/'; } catch { return null; } };

/** What a helper writes first, in this folder: its name, its pages, the time. From then on its page types have somebody, whatever a line says (helper-group.mjs), for BROKEN_OFF_MS: a type without a page by then is nobody's again. types = one group of `helpers.json`. */
export const logOf = (types, end = 'md') => join('stardust/replica/helpers', `${types[0].replace(/[^\w-]+/g, '-')}.${end}`);
const BROKEN_OFF_MS = 40 * 60000;
export const hasLog = (cwd = '.', now = Date.now()) => (types) => { try { const t = readFileSync(join(cwd, logOf(types)), 'utf8'); const begun = Date.parse((/^begun: *(\S+)/m.exec(t) || [])[1]); return /^helper: *\S/m.test(t) && /^pages: *\S/m.test(t) && now - begun < BROKEN_OFF_MS; } catch { return false; } };
/** The page types a helper is on. */
export const helpedTypes = (cwd = '.') => ((read(join(cwd, GATES, 'check/helpers.json')) || {}).groups || []).filter(hasLog(cwd)).flat();

/** rows = state.json's pages; captured, published = (row) => bool; seen = (row) => a check has judged it; home = its path. → [{ type, pages, first }], the home page alone while it is open or was never judged. Pure. */
export function openTypes(rows, { captured, published, seen, home = '/' }) {
  const pages = (rows || []).filter((p) => p && p.slug && p.url && !p.duplicateOf); const by = new Map(); for (const p of pages) by.set(p.type || p.slug, [...(by.get(p.type || p.slug) || []), p]);
  const one = pages.find((p) => pathOf(p.url) === home); const work = (type, l) => ({ type, pages: l.length, first: l.find(captured).slug });
  if (one && captured(one) && !seen(one)) return published(one) ? [] : [{ type: one.type || one.slug, pages: 1, first: one.slug, home: true }];
  return [...by].filter(([, l]) => l.some(captured) && !l.some((p) => published(p) || seen(p))).sort((a, b) => b[1].length - a[1].length).map(([type, l]) => work(type, l));
}
/** The same from the files under `cwd`. A page is captured when its pictures are there and the freeze no longer holds it. */
export function openWork(cwd = '.') {
  const state = read(join(cwd, 'stardust/state.json')); if (!state) return []; const at = (...p) => join(cwd, ...p); const { held = {} } = read(at(GATES, 'check/freeze.json')) || {};
  let widths; try { widths = readdirSync(at(GATES)).filter((d) => /^all-\d+$/.test(d)); } catch { return []; }
  const captured = (p) => !(p.slug in held) && widths.some((w) => existsSync(at(GATES, w, p.slug, 'baseline.json'))); const seen = (p) => existsSync(at(GATES, 'check/pages', `${p.slug}.json`));
  const sent = read(at('content/.deploy-ledger.json')) || {}; const published = (p) => { const path = pathOf(p.url); return path === null || [path === '/' ? '/index' : path, `${path}/index`].some((k) => /^(live|previewed)$/.test((sent[k] || {}).status)); };
  const taken = helpedTypes(cwd); return openTypes((state.pages || []).filter((p) => !p || !taken.includes(p.type)), { captured, published, seen, home: pathOf((state.site || {}).originUrl) || '/' });
}
/** The last line of a wait while there is such work. Pure. */
export function openLine(open) {
  const [a, ...rest] = open; if (!a) return '';
  return `NEXT: do not wait. ${a.home ? `The home page (${a.first})` : `The page type ${a.type} (${a.pages} page${a.pages > 1 ? 's' : ''}, the first is ${a.first})`} has its live pictures and is not published: build it now, publish it, check it with --only ${a.first}${rest.length ? `. So can ${rest.length} more type(s): ${rest.slice(0, 5).map((x) => x.first).join(', ')}` : ''}. Wait only if a helper of yours is on ${rest.length ? 'all of them' : 'it'}`;
}
/** Which of these types no wait has named yet; `tell` notes that it does now. */
export function untold(dir, open) { let told = []; try { told = readFileSync(join(dir, TOLD), 'utf8').split('\n'); } catch { /* none */ } return open.filter((x) => !told.includes(x.type)); }
export function tell(dir, open) { const n = untold(dir, open); if (n.length) try { appendFileSync(join(dir, TOLD), n.map((x) => `${x.type}\n`).join('')); } catch { /* no jobs here */ } }
/** How long a wait sat while a type was open, in the check's log: what this library is measured by. */
export function noteWait(cwd, seconds, open) { const f = join(cwd, GATES, 'check/log.jsonl'); if (seconds >= 1 && open.length && existsSync(f)) try { writeFileSync(f, `${JSON.stringify({ at: new Date().toISOString(), pid: process.pid, cmd: 'wait', step: 'waited beside work', took: Math.round(seconds * 10) / 10, open: open.map((x) => x.type) })}\n`, { flag: 'a' }); } catch { /* read-only */ } }
