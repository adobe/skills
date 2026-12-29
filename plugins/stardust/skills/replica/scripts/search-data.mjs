/* eslint-disable max-len, no-restricted-syntax */
/**
 * search-data.mjs — the data for search engines (JSON-LD): which kinds the live page describes itself with, which ours does, and what is missing.
 * Kinds only: what stands in them is not compared. A kind inside another one (an author, a picture) is not asked for, nor what only helps a machine
 * find its way. A live block that cannot be read is no example. Names, fails nothing.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

/** The same thing by another name. */
const SAME = [['Article', 'BlogPosting', 'NewsArticle', 'TechArticle'], ['Organization', 'NGO', 'Corporation', 'LocalBusiness', 'Store'], ['WebPage', 'CollectionPage', 'AboutPage', 'ContactPage', 'ItemPage']];
const HELPERS = new Set(['ImageObject', 'Person', 'ListItem', 'PostalAddress', 'Place', 'SpeakableSpecification', 'SiteNavigationElement', 'Thing', 'EntryPoint', 'SearchAction', 'Question', 'Answer']);
const kindOf = (t) => (SAME.find((l) => l.includes(t)) || [t])[0];

/** The texts of a page's blocks → { kinds: [each once], own: [the addresses it gives itself], unreadable }. Pure. */
export function kindsIn(texts) {
  const kinds = new Set(); const own = new Set(); let unreadable = 0;
  for (const t of texts) {
    let j; try { j = JSON.parse(t); } catch { unreadable += 1; continue; } // eslint-disable-line no-continue
    for (const n of [j].flat().flatMap((x) => (x && Array.isArray(x['@graph']) ? x['@graph'] : [x]))) {
      for (const k of [n?.['@type']].flat().filter((x) => typeof x === 'string').map((x) => kindOf(x.replace(/^.*[/#]/, '')))) { if (!HELPERS.has(k)) kinds.add(k); if (['WebPage', 'Article'].includes(k) && typeof n.url === 'string') own.add(n.url); }
    }
  }
  return { kinds: [...kinds].sort(), own: [...own], unreadable };
}
/** In a page: the texts of its blocks. Loads nothing and waits for nothing. */
export function searchDataInPage() { return [...document.querySelectorAll('script[type="application/ld+json"]')].map((e) => e.textContent); }
/** Of the page as it was captured. */
export function capturedKinds(html) { return kindsIn([...html.matchAll(/<script\b[^>]*\stype\s*=\s*["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)].map((m) => m[1])); }

const path = (u) => { try { return new URL(u, 'https://x').pathname; } catch { return null; } };
/** rows: the check's records ({ slug, path, widths: { width: { data } } }). One line for all pages that lack the same; a page nobody read yet, or without data on the live side, is none. */
export function dataRepairs(rows, dir = 'stardust/current/pages') {
  const lines = new Map(); const say = (text, slug) => { if (!lines.has(text)) lines.set(text, []); lines.get(text).push(slug); };
  for (const r of rows) {
    const ours = Object.values(r.widths || {}).map((x) => x.data).filter(Boolean); const file = join(dir, `${r.slug}.html`); if (!ours.length || !existsSync(file)) continue; // eslint-disable-line no-continue
    const live = capturedKinds(readFileSync(file, 'utf8')); const have = new Set(ours.flatMap((d) => d.kinds)); const lack = live.kinds.filter((k) => !have.has(k));
    if (lack.length) say(`data for search engines: the live page describes ${lack.join(', ')}, ours does not. One script builds it, SKILL.md`, r.slug);
    if (ours.some((d) => d.unreadable)) say('data for search engines: a block of ours cannot be read as JSON', r.slug);
    const other = r.path && ours.flatMap((d) => d.own).find((u) => path(u) !== r.path); if (other) say('data for search engines: it gives the page another address than it has here', r.slug);
  }
  return [...lines].map(([text, slugs]) => ({ text, slugs, line: `${slugs.length > 1 ? `${slugs.length} pages (${slugs.slice(0, 3).join(', ')}${slugs.length > 3 ? ', …' : ''})` : slugs[0]} — ${text}` }));
}
