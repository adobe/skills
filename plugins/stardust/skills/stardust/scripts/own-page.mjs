/* eslint-disable max-len, no-restricted-syntax */
/**
 * own-page.mjs — is this the page that was asked for? Some servers hold several sites and answer an address now with its own page, now with the page of
 * a sister site: nearly the same words, another look. Two marks tell:
 * - the page names another host (og:url, canonical) than the one asked for, while more than half of the site's pages name the asked one. A site whose
 *   pages all name another host goes through, with or without www is the same host.
 * - two loads of one page differ in title, e-mail address or tel: link, each having one that the other lacks. Other numbers do not count: many pages count live.
 * Read by extract/crawl.mjs and replica/check-once.mjs freeze: such a page is loaded again later, never used silently. What is still open, or was kept
 * with a reason, stands in RECORD; close-run.mjs names it.
 */
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

/** How often a page that came from another site is loaded again, and the time between two loads of it. The one place for both. */
export const TRIES = 3;
export const BETWEEN_MS = process.env.STARDUST_OTHER_SITE_MS ? Number(process.env.STARDUST_OTHER_SITE_MS) : 120000;
export const RECORD = 'other-site.json'; // beside the saved pages: stardust/current/

export const hostOf = (u) => { try { return new URL(u).hostname.toLowerCase().replace(/^www\./, ''); } catch { return null; } };
const marksOf = (text, links) => [...new Set([...(`${text} ${links.join(' ')}`.match(/[\w.+-]+@[\w-]+(\.[\w-]+)*\.[a-z]{2,}/gi) || []).map((x) => x.toLowerCase()), ...links.filter((l) => /^tel:/i.test(l)).map((l) => l.replace(/\D/g, '').slice(-9)).filter(Boolean)])].sort();
const said = (addresses, title, text, links) => ({ hosts: [...new Set(addresses.map(hostOf).filter(Boolean))], title: title.replace(/\s+/g, ' ').trim(), marks: marksOf(text, links) });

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
     * May a page that names `host` be used all the same? Its row in state.json says so, `"otherHost": { "host": "…", "reason": "…" }`, with a reason in
     * words, and it named that same host each time it was loaded again. → { url, host, tries, kept: the reason }, or null.
     */
    accepted(row, slug, host) {
      const k = (row || {}).otherHost; const why = String((k || {}).reason || '').trim(); if (!k || hostOf(`https://${k.host}`) !== host || why.split(/\s+/).length < 3) return null;
      const r = rows().find((x) => x.slug === slug && x.tries && all3(x, host)); return r ? { url: r.url, host, tries: r.tries, kept: why } : null;
    },
  };
}
/**
 * Loads each waiting page { at: when it was loaded last, tries: [] } again, one at a time, TRIES times at most and never sooner than BETWEEN_MS after its last load.
 * load(x) → the host it names again, null = it is the site's own (x.own), undefined = it could not be loaded. beat() is called while nothing is loaded.
 */
export async function loadAgain(waiting, load, beat = () => {}) {
  for (let n = 0; n < TRIES; n += 1) for (const x of waiting.filter((y) => !y.own)) {
    while (Date.now() < x.at + BETWEEN_MS) { beat(); await new Promise((ok) => { setTimeout(ok, Math.min(30000, x.at + BETWEEN_MS - Date.now())); }); } // eslint-disable-line no-await-in-loop
    const h = await load(x); x.at = Date.now(); if (h === null) x.own = true; else x.tries.push(h || 'not loaded'); // eslint-disable-line no-await-in-loop
  }
}
/** What close-run says of the record → { open: pages that are not captured, named: those kept with a reason, and those two loads of which say something else }. Pure. */
export function otherSiteLines(rows) {
  const by = new Map(); for (const r of rows) { const k = JSON.stringify([r.slug, r.host, r.kept, r.words]); if (!by.has(k)) by.set(k, { ...r, all: [] }); by.get(k).all.push(r.at); }
  const l = [...by.values()]; const where = (r) => r.all.map((a) => (a === 'saved' ? 'the saved page' : `${a} px`)).join(', '); const said = (x) => x.map((t) => `"${t}"`).join(', ');
  return {
    open: l.filter((r) => r.open).map((r) => `${r.slug} is not captured (${where(r)}): the live server answered with a page of ${r.host} each time. Once more: ${r.all.includes('saved') ? `crawl.mjs --pages ${r.url}, then ` : ''}check-once.mjs freeze. A page that rightly names ${r.host}: "otherHost" in its row of state.json (replica reference/check-once.md)`),
    named: [...l.filter((r) => r.kept).map((r) => `${r.slug} names ${r.host} as its address, kept: ${r.kept}`), ...l.filter((r) => r.words).map((r) => `${r.slug}: the live server gives this page with other words now and then. ${where(r)}: ${said(r.words.here)}; elsewhere: ${said(r.words.there)}. ${r.all.includes('saved') ? 'The content comes from the saved page: say which of them is right' : 'Our page is compared with both'}`)],
  };
}
