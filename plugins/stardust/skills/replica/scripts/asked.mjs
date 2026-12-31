/**
 * What a page is made of beside its document, its blocks and the shared code: the files of the project its own code asks our host for. A list reads the index of the pages
 * (helix-query.yaml says what stands in it), a calendar a data sheet (content/dates.json), a panel a fragment, a button an icon. When one of them changes, a pass from
 * before is no pass until the page is looked at again. The rows of the index do not count: every published page adds one.
 */
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, statSync } from 'node:fs';

export const INDEX = 'helix-query.yaml';
/** Its own part of what a page is made of already (gate-all localInputs): the shared code and fragments. */
const SHARED = /^(styles|scripts|fonts|blocks\/(header|footer))\/|^head\.html$|^content\/([^/]+\/)?((nav|footer)\.html$|fragments\/)/;
const isFile = (f) => { try { return statSync(f).isFile(); } catch { return false; } };
/** Is this address of our host noted? A picture of a document has its content in its name; an address without an ending is a page. */
export const isAsked = (pathname) => !/^\/media_/.test(pathname) && /\.[a-z0-9]+$/i.test(pathname);
/** The file of the project an address of our host is made from, or null. Data and fragments that are nowhere are named too: when they come, that is a change. */
export function fileOf(pathname, { has = isFile, index = () => (existsSync(INDEX) ? readFileSync(INDEX, 'utf8') : null) } = {}) {
  let p; try { p = decodeURIComponent(pathname).slice(1); } catch { return null; } if (!p || p.split('/').includes('..')) return null;
  if (p.endsWith('.plain.html')) return `content/${p.replace(/\.plain\.html$/, '.html')}`;
  if (!p.endsWith('.json')) return has(p) ? p : null;
  const own = [`content/${p}`, p].find(has); if (own) return own; const yaml = index();
  return yaml !== null && (p === 'query-index.json' || yaml.includes(`/${p}`)) ? INDEX : `content/${p}`;
}
/** The files behind what a page asked for, without those that count already: the shared code and `blocks`, the names of its blocks. → [file], sorted. */
export const filesAsked = (asked, blocks = [], how = {}) => [...new Set((asked || []).map((a) => fileOf(a, how)))].filter((f) => f && !SHARED.test(f) && !blocks.some((b) => f.startsWith(`blocks/${b}/`))).sort();
export const NOT_HERE = 'not here';
/** An index that is defined anew is served as before until its pages are read again: a page judged within this time may have drawn the old one. */
export const REBUILT_MS = 10 * 60000; const YOUNG = ' young';
/** What a file is now. */
export const sumOf = (f) => { try { return createHash('sha256').update(readFileSync(f)).digest('hex').slice(0, 16); } catch { return NOT_HERE; } };
/** The same for a page that was loaded after `began`, as it is noted beside its result. A file written since then may not be what the page drew, and a young index neither: both count as changed for a pass. */
export function noteOf(f, began, now = Date.now()) {
  const at = isFile(f) ? statSync(f).mtimeMs : 0; return at > began ? 'changed meanwhile' : `${sumOf(f)}${f === INDEX && now - at < REBUILT_MS ? YOUNG : ''}`;
}
/** What was noted, without the doubt whether the index was rebuilt: nobody changed a page by that. */
export const noted = (was) => was.replace(YOUNG, '');
/** Said at the end of a check: which passed pages may have been drawn from the index of before, and from when on they can be looked at once more. rows = [{ slug, pass, widths }]. → line or null. Pure. */
export function youngLine(rows, writtenAt) {
  const l = rows.filter((r) => r.pass && Object.values(r.widths || {}).some((w) => Object.values(w.asked || {}).some((x) => x.endsWith(YOUNG)))).map((r) => r.slug); if (!l.length) return null;
  return `${INDEX} is new: the host can still have given the index of before to ${l.length} page(s) that pass: ${l.slice(0, 8).join(', ')}${l.length > 8 ? ', …' : ''}. Look at them once more after ${new Date(writtenAt + REBUILT_MS).toTimeString().slice(0, 5)}, not before: check-once.mjs, one page load each where they draw the same`;
}
/** Which of these are not what they were: made = { file: note }. → [file] */
export const changedFiles = (made, sum = sumOf) => Object.entries(made || {}).filter(([f, was]) => sum(f) !== was).map(([f]) => f);
/** Pictures and fonts change how a page looks, not what its controls do. */
export const acting = (files) => files.filter((f) => !/\.(svg|png|jpe?g|gif|webp|avif|ico|woff2?|ttf|otf|mp4|webm)$/i.test(f));
