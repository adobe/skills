/* eslint-disable max-len, no-restricted-syntax */
/**
 * old-address.mjs — what in the new site still leads to the old one's address and has no answer on the new one: it works until the domain moves, and
 * stops that day. Read from the documents, the sheets and the code as they are here; nothing is loaded.
 *
 * Answered = a document under content/, a file of the repository, or a Source of the redirects sheet, by exactly that path: the platform gives no page for
 * `/a.html` or `/a/` when the document is `/a`. Only whole addresses count (https://…): a link by path leads to the new site already. Another subdomain of
 * the customer is another host and does not move with this one. Comments in code are left out.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

const bare = (h) => h.replace(/^www\./, '').toLowerCase();
const CHROME = /^(nav|header|footer)([-.]|$)/i;
const SEARCH = /\/(search|suche|recherche|buscar|busqueda|ricerca|zoeken)([-_]?results?)?(\.\w+)?\/?(\?|$)|[?&](q|query|search)=/i;
const FILE = /\.(mp4|webm|mov|m4v|mp3|jpe?g|png|gif|webp|avif|svg|ico|pdf|ics|zip|docx?|xlsx?|pptx?|json|xml|css|js)$/i;
/** In this order they are named: what a visitor uses first. */
export const KINDS = [['use', 'search, forms and code'], ['file', 'pictures, films and files'], ['chrome', 'menu and footer'], ['page', 'links in pages'], ['list', 'entries of lists']];

function filesUnder(dir, keep, out = []) {
  if (!existsSync(dir)) return out;
  for (const f of readdirSync(dir).sort()) { const p = join(dir, f); if (statSync(p).isDirectory()) { if (f !== 'node_modules') filesUnder(p, keep, out); } else if (keep(f)) out.push(p); }
  return out;
}
const withoutComments = (code) => code.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
const strings = (v) => (typeof v === 'string' ? [v] : v && typeof v === 'object' ? Object.values(v).flatMap(strings) : []);
const parsed = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return null; } };

/** The addresses of `host` in a text: [{ path, query }]. */
export function addressesOf(text, host) {
  const re = new RegExp(`https?://(?:www\\.)?${bare(host).replace(/[.]/g, '\\.')}(?![\\w.:-])([^\\s"'\`<>)\\\\$]*)`, 'gi');
  return [...text.matchAll(re)].map((m) => { const [path, query = ''] = m[1].replaceAll('&amp;', '&').split('#')[0].split('?'); return { path: path || '/', query: query && `?${query}` }; });
}

/** → [{ path, kind, at: [file, …] }], sorted by KINDS, then by how many places lead there. root: the project. */
export function oldAddresses({ source, content = 'content', root = '.' }) {
  const { host } = new URL(source); const dir = join(root, content); const found = new Map(); const rel = (f) => f.slice(root === '.' ? 0 : root.length + 1); const rank = (k) => KINDS.findIndex(([n]) => n === k);
  const documents = filesUnder(dir, (f) => f.endsWith('.html')); const sheets = filesUnder(dir, (f) => f.endsWith('.json')); const isRedirects = (f) => /^redirects?\.json$/i.test(f.slice(dir.length + 1));
  const answered = new Set(documents.map((f) => f.slice(dir.length, -5).replace(/(^|\/)index$/, '$1') || '/'));
  for (const f of sheets.filter(isRedirects)) for (const s of strings(parsed(f)).filter((x) => x.startsWith('/') || /^https?:/.test(x))) answered.add(s.startsWith('/') ? s : new URL(s).pathname); // a Destination is a page of the new site or outside it
  const has = (path) => { let p = path; try { p = decodeURI(path); } catch { /* as it is */ } return answered.has(p) || answered.has(path) || (p !== '/' && FILE.test(p) && existsSync(join(root, p))); };
  const add = (text, f, kindOf) => {
    for (const { path, query } of addressesOf(text, host)) {
      if (has(path)) continue; // eslint-disable-line no-continue
      const kind = SEARCH.test(path + query) ? 'use' : kindOf(path); const e = found.get(path) || { path, kind, at: [] }; if (rank(kind) < rank(e.kind)) e.kind = kind; if (!e.at.includes(rel(f))) e.at.push(rel(f)); found.set(path, e);
    }
  };
  for (const f of documents) { const name = f.slice(dir.length + 1); add(readFileSync(f, 'utf8'), f, (p) => (FILE.test(p) ? 'file' : CHROME.test(name.split('/').pop()) ? 'chrome' : 'page')); }
  for (const f of sheets.filter((x) => !isRedirects(x))) add(strings(parsed(f)).join('\n'), f, (p) => (FILE.test(p) ? 'file' : 'list'));
  for (const f of [...filesUnder(join(root, 'blocks'), (x) => /\.m?js$/.test(x)), ...filesUnder(join(root, 'scripts'), (x) => /\.m?js$/.test(x) && x !== 'aem.js'), ...['head.html'].map((x) => join(root, x)).filter(existsSync)]) add(withoutComments(readFileSync(f, 'utf8')), f, (p) => (FILE.test(p) ? 'file' : 'use'));
  return [...found.values()].sort((a, b) => rank(a.kind) - rank(b.kind) || b.at.length - a.at.length || a.path.localeCompare(b.path));
}

/**
 * The run's pages whose own address is another one here (`/a.html`, `/a/`, `/About_Us`, `/café`), and nothing leads on from the old one: other sites, search
 * engines and bookmarks have it. pages = state.json's, served(url) = the address of the page's document, null without one, has = the old addresses with a
 * redirect. → { rows: [[old, new]], cdn: the ones the platform's sheet can't match (a "%" in it), a rule at the CDN }. Pure.
 */
export function pagesMoved(pages, served, has = new Set()) {
  const seen = new Set(has); const out = { rows: [], cdn: [] };
  for (const { url } of pages || []) {
    let old; try { old = new URL(url).pathname; } catch { continue; } // eslint-disable-line no-continue
    const to = served(url); if (!to || to === old || seen.has(old)) continue; // eslint-disable-line no-continue
    seen.add(old); out[/[^A-Za-z0-9._~/-]/.test(old) ? 'cdn' : 'rows'].push([old, to]);
  }
  return out;
}
const sourcesOf = (sheet) => ((sheet || {}).data || []).map((x) => x && (x.Source || x.source)).filter(Boolean);
/** The old addresses with a redirect: what the published site's sheet says, for that is what visitors get; only when it gives no answer, the lists of this project. */
export async function redirected(live, { tsv = 'stardust/redirects.tsv', json = 'content/redirects.json', ask = fetch } = {}) {
  try { const r = await ask(`${live}/redirects.json?limit=10000`, { signal: AbortSignal.timeout(15000) }); if (r.status === 404) return new Set(); if (r.ok) return new Set(sourcesOf(await r.json())); } catch { /* the lists here */ }
  return new Set([...(existsSync(tsv) ? readFileSync(tsv, 'utf8').split('\n').map((l) => l.split(/\t+|\s{2,}/)[0].trim()) : []), ...sourcesOf(existsSync(json) && parsed(json))]);
}

/** The one line for the owner; '' when nothing leads back. */
export function oldAddressLine(list, source, file) {
  if (!list.length) return ''; const { host } = new URL(source); const of = (k) => list.filter((e) => e.kind === k); const some = (l, n) => `${l.slice(0, n).map((e) => e.path).join(', ')}${l.length > n ? ` and ${l.length - n} more` : ''}`;
  const parts = KINDS.filter(([k]) => of(k).length).map(([k, name]) => `${name} ${of(k).length} (${some(of(k), k === 'use' ? 6 : 3)})`);
const one = list.length === 1; const [n, lead, have, they, them] = one ? ['1 address', 'leads', 'has', 'it is', 'it'] : [`${list.length} addresses`, 'lead', 'have', 'they are', 'them'];
  return `before ${host} points to the new site: ${n} in it still ${lead} to the old site and ${have} no answer on the new one; from that day on ${they} broken: ${parts.join('; ')}. To do: bring ${them} over or redirect ${them} first, or keep the old site at another address. The list: ${file}`;
}

/** The whole list, for the owner. */
export function oldAddressFile(list, source) {
  const { host } = new URL(source); const n = (e) => (e.at.length > 3 ? `${e.at.slice(0, 3).join(', ')} and ${e.at.length - 3} more` : e.at.join(', '));
  return `# Before ${host} points to the new site\n\nThese ${list.length} addresses lead to the old site and have no answer on the new one. They work today and stop on the day the domain moves.\n${KINDS.filter(([k]) => list.some((e) => e.kind === k)).map(([k, name]) => `\n## ${name[0].toUpperCase()}${name.slice(1)}: ${list.filter((e) => e.kind === k).length}\n\n| Address | Where |\n|---|---|\n${list.filter((e) => e.kind === k).map((e) => `| ${e.path.replaceAll('|', '%7C')} | ${n(e)} |`).join('\n')}\n`).join('')}`;
}
