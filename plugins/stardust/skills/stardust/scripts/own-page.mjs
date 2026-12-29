/* eslint-disable max-len, no-restricted-syntax */
/**
 * own-page.mjs — is this the page that was asked for? Some servers hold several sites and answer an address now with its own page, now with the page of
 * a sister site: nearly the same words, another look. Two marks tell:
 * - the page names another host (og:url, canonical) than the one asked for, in one of the two is enough, while more than half of the site's pages name the asked one. A site whose
 *   pages all name another host goes through, with or without www is the same host.
 * - two loads of one page differ in title, e-mail address or tel: link, each having one that the other lacks. Other numbers do not count: many pages count live.
 * Read by extract/crawl.mjs and replica/check-once.mjs freeze: such a page is loaded again later, never used silently. What is still open, or was kept
 * with a reason, stands in RECORD; close-run.mjs names it.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** How often a page that came from another site is loaded again, and the time between two loads of it. The one place for both. */
export const TRIES = 3;
export const BETWEEN_MS = process.env.STARDUST_OTHER_SITE_MS ? Number(process.env.STARDUST_OTHER_SITE_MS) : 300000;
export const RECORD = 'other-site.json'; // beside the saved pages: stardust/current/

export const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const marksOf = (text, links) => [...new Set([...(`${text} ${links.join(' ')}`.match(/[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/gi) || []).map((x) => x.toLowerCase()), ...links.filter((l) => /^tel:/i.test(l)).map((l) => l.replace(/\D/g, '').slice(-9)).filter(Boolean)])].sort();
const said = (addresses, title, text, links) => ({ hosts: [...new Set(addresses.map(hostOf).filter(Boolean))], ...(addresses.some((a) => a && !hostOf(a)) ? { here: true } : {}), // an address without a host is on the asked one
  title: title.replace(/\s+/g, ' ').trim(), marks: marksOf(text, links) });

const attr = (tag, name) => (new RegExp(`\\s${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag) || []).slice(2).find((x) => x !== undefined) || '';
const plain = (t) => t.replace(/&amp;/g, '&').replace(/&#0?39;|&rsquo;/g, "'").replace(/&quot;/g, '"').replace(/&nbsp;|&#160;/g, ' ');
/** What a saved page says of itself → { hosts, title, marks }. */
export function saidInHtml(html) {
  const tags = html.match(/<(meta|link|a)\b[^>]*>/gi) || []; const of = (n) => tags.filter((t) => new RegExp(`^<${n}\\b`, 'i').test(t));
  const text = html.replace(/<(script|style|noscript|template|svg)\b[\s\S]*?<\/\1\s*>/gi, ' ').replace(/<[^>]*>/g, ' ');
  return said([...of('meta').filter((t) => /^og:url$/i.test(attr(t, 'property') || attr(t, 'name'))).map((t) => attr(t, 'content')), ...of('link').filter((t) => /^canonical$/i.test(attr(t, 'rel'))).map((t) => attr(t, 'href'))].map(plain), plain((/<title[^>]*>([\s\S]*?)<\/title/i.exec(html) || [])[1] || ''), plain(text), of('a').map((t) => attr(t, 'href')).filter((h) => /^(tel|mailto):/i.test(h)));
}
/** The same of a frozen page (`dom` of its live-snapshot.json). */
export function saidInDom(dom) {
  const addresses = []; const links = []; const text = []; let title = ''; const stack = [dom];
  while (stack.length) {
    const n = stack.pop(); if (typeof n === 'string') { text.push(n); continue; } if (!Array.isArray(n)) continue; // eslint-disable-line no-continue
    const [tag, at] = n; const a = at || {}; if (tag === 'meta' && /^og:url$/i.test(a.property || a.name || '')) addresses.push(a.content || ''); if (tag === 'link' && /^canonical$/i.test(a.rel || '')) addresses.push(a.href || '');
    if (tag === 'title' && !title) title = n.slice(3).filter((x) => typeof x === 'string').join(''); if (tag === 'a' && /^(tel|mailto):/i.test(a.href || '')) links.push(a.href);
    if (!/^(script|style|noscript|template|svg|title)$/.test(tag)) for (let i = n.length - 1; i > 2; i -= 1) stack.push(n[i]);
  }
  return said(addresses, title, text.join(' '), links);
}

/** Does the page name the asked host itself, in one of its marks? */
export const namesAsked = (page, asked) => !!page.here || page.hosts.includes(hostOf(asked));
/** The host a page names that is not the asked one, or null. */
export const otherHost = (page, asked) => page.hosts.find((h) => h !== hostOf(asked)) || null;
/** Do the site's pages name the asked host? More than half of those that name any. */
export function namesOwn(pages, asked) { const l = pages.filter((p) => p.hosts.length); return l.filter((p) => !otherHost(p, asked)).length > l.length / 2; }
/** What two loads of one page say differently, each something the other lacks, or null. */
export function differ(a, b) {
  const only = (x, y) => x.marks.filter((m) => !y.marks.includes(m)); const [p, q] = [only(a, b), only(b, a)]; const title = a.title && b.title && a.title !== b.title;
  return title || (p.length && q.length) ? { here: [...(title ? [a.title] : []), ...(q.length ? p : [])], there: [...(title ? [b.title] : []), ...(p.length ? q : [])] } : null;
}
/** The loads that differ from more than half of the others: Map key → said → [{ key, here, there }]. null: most of them do, so none is the odd one. */
export function oddOnes(loads) {
  const odd = [...loads].map(([key, x]) => { const others = [...loads].filter(([k]) => k !== key).map(([, y]) => differ(x, y)); const d = others.filter(Boolean); return d.length > others.length / 2 ? { key, ...d[0] } : null; }).filter(Boolean); return odd.length * 2 > loads.size ? null : odd;
}

/** The saved pages: Map slug → what it says. */
export const savedPages = (dir) => new Map((existsSync(dir) ? readdirSync(dir) : []).filter((f) => f.endsWith('.html')).map((f) => [f.slice(0, -5), saidInHtml(readFileSync(join(dir, f), 'utf8'))]));

const read = (f) => { try { return JSON.parse(readFileSync(f, 'utf8')); } catch { return []; } };
const all3 = (r, host) => r.host === host && r.tries.length >= TRIES && r.tries.every((h) => h === host);
/** The record in `dir`: rows { slug, at: 'saved' or a width, url, host + tries | words, open, kept }. `put` replaces the row of one page and place; null removes it. */
export function record(dir) {
  const file = join(dir, RECORD); const rows = () => read(file); const here = (r, slug, at) => r.slug === slug && String(r.at) === String(at);
  return {
    rows, of: (slug, at) => rows().find((r) => here(r, slug, at)) || null,
    put(slug, at, row) { const was = rows(); const l = was.filter((r) => !here(r, slug, at)); if (row) l.push({ slug, at, ...row }); if (!row && l.length === was.length) return; mkdirSync(dir, { recursive: true }); writeFileSync(file, `${JSON.stringify(l, null, 1)}\n`); },
    /**
     * May a page that names `host` be used all the same? Only one that lives there: nothing in it names the asked host. Its row in state.json says so,
     * `"otherHost": { "host": "…", "reason": "…" }`, with a reason in words, and it named that same host each time it was loaded again.
     * `page` = what it says of itself, `asked` = its address. → { url, host, tries, kept: the reason }, or null.
     */
    accepted(row, slug, host, page, asked) {
      if (namesAsked(page, asked)) return null;
      const k = (row || {}).otherHost; const why = String((k || {}).reason || '').trim(); if (!k || hostOf(`https://${k.host}`) !== host || why.split(/\s+/).length < 3) return null;
      const r = rows().find((x) => x.slug === slug && x.tries && all3(x, host)); return r ? { url: r.url, host, tries: r.tries, kept: why } : null;
    },
    /** Does the page mean it so that it says something else at width `at`? Its row says `"otherWords": { "width": 360, "reason": "…" }`. → the reason in words, or null. */
    meant(row, at) { const k = (row || {}).otherWords; const why = String((k || {}).reason || '').trim(); return k && Number(k.width) === Number(at) && why.split(/\s+/).length >= 3 ? why : null; },
  };
}
/**
 * Loads each waiting page { at: when it was loaded last, tries: [] } again: one at a time, the one that waited longest first, TRIES times at most and never
 * sooner than BETWEEN_MS after its last load. The list may grow meanwhile. load(x) → the host or words it comes with again, null = it is right now (x.own),
 * undefined = it could not be loaded. done(x) once it is right or its tries are used up. beat() is called while nothing is loaded.
 */
export async function loadAgain(waiting, load, { beat = () => {}, done = () => {} } = {}) {
  const next = () => waiting.filter((x) => !x.own && x.tries.length < TRIES).sort((a, b) => a.at - b.at)[0];
  for (let x = next(); x; x = next()) {
    while (Date.now() < x.at + BETWEEN_MS) { beat(); await new Promise((ok) => { setTimeout(ok, Math.min(30000, x.at + BETWEEN_MS - Date.now())); }); } // eslint-disable-line no-await-in-loop
    const h = await load(x); x.at = Date.now(); if (h === null) x.own = true; else x.tries.push(h || 'not loaded'); // eslint-disable-line no-await-in-loop
    if (x.own || x.tries.length >= TRIES) await done(x); // eslint-disable-line no-await-in-loop
  }
}
/** The seconds a script may need for that beside its own work: two rounds, because what one brings can show the next. */
export const againSeconds = () => Math.ceil((2 * TRIES * BETWEEN_MS) / 1000);
/** The line for a page whose row says "otherHost" while the page itself names the asked host, or null. */
export const refused = (row, host, page, asked) => (row && row.otherHost && host && namesAsked(page, asked) ? `"otherHost" is refused: the page itself names ${hostOf(asked)} (canonical or og:url), so this is the look of ${host} by mistake; it is asked for again` : null);
/**
 * Saved pages in `dir`/pages that are another site's and may not be used, by a row that is refused or from before this rule: their files go, the record says open.
 * `leave(slug)`: not these. → [{ slug, url, host, why }]
 */
export function dropSaved(dir, saved, rows, asked, leave = () => false) {
  if (!namesOwn([...saved.values()], asked)) return []; const rec = record(dir); const out = [];
  for (const [slug, page] of [...saved]) {
    const row = rows.find((p) => p && p.slug === slug); const url = (row || {}).url || (rec.of(slug, 'saved') || {}).url; const host = otherHost(page, asked); if (!host || !url || leave(slug) || rec.accepted(row, slug, host, page, url)) continue; // eslint-disable-line no-continue
    for (const f of [`pages/${slug}.html`, `pages/${slug}.json`, `assets/screenshots/${slug}.png`]) rmSync(join(dir, f), { force: true });
    saved.delete(slug); rec.put(slug, 'saved', { url, host, tries: [], open: true }); out.push({ slug, url, host, why: refused(row, host, page, url) });
  }
  return out;
}
/** What close-run says of the record → { open: pages that are not captured, named: those kept with a reason, and those two loads of which say something else }. Pure. */
export function otherSiteLines(rows) {
  const by = new Map(); for (const r of rows) { const k = JSON.stringify([r.slug, r.host, r.kept, r.words]); if (!by.has(k)) by.set(k, { ...r, all: [] }); by.get(k).all.push(r.at); }
  const l = [...by.values()]; const where = (r) => r.all.map((a) => (a === 'saved' ? 'the saved page' : `${a} px`)).join(', '); const said = (x) => x.map((t) => `"${t}"`).join(', ');
  return {
    open: l.filter((r) => r.open).map((r) => (r.words ? `${r.slug} is not captured at ${where(r)}: the live server gives another site's page at this width, loaded again too: ${said(r.words.here)}, at the other widths ${said(r.words.there)}. No fault of our page. Once more: check-once.mjs freeze. A page that means it so: "otherWords" in its row of state.json (replica reference/check-once.md)`
      : `${r.slug} is not captured (${where(r)}): the live server answered with a page of ${r.host} each time. No fault of our page: say so in the report. Once more: ${r.all.includes('saved') ? `crawl.mjs --pages ${r.url}, then ` : ''}check-once.mjs freeze. Only a page that lives on ${r.host}, and names no other: "otherHost" in its row of state.json (replica reference/check-once.md)`)),
    named: l.filter((r) => !r.open).map((r) => (r.host ? `${r.slug} names ${r.host} as its address, kept: ${r.kept}` : `${r.slug}: ${where(r)} says ${said(r.words.here)}, elsewhere ${said(r.words.there)}${r.kept ? `, kept: ${r.kept}` : ', also after a new load. The content comes from the saved page: say which of them is right'}`)),
  };
}
