/**
 * skills/stardust/scripts/lib/large.mjs — owns from how many pages on a site is a large one, and how long a job of one may take. Up to LARGE pages nothing differs: those limits
 * are proven. Above it a job gets the time its size needs, a day at most (run-bg.mjs takes no more).
 * A large site is captured in parts, and stardust/state.json names only the first ones for hours. So the crawl writes down once how many pages there are, where it
 * knows the list (--site-list, --pages-file): SITE_SIZE, { pages, from, at }. Without that file the pages in state.json count.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

export const LARGE = Number(process.env.STARDUST_LARGE) || 150; // the variable is for tests
export const DAY_SEC = 86400;
export const SITE_SIZE = 'stardust/site-size.json';
/** How many pages the site has: `listed` = those in state.json. They are the truth once they are many; until then the number written down, when it is higher. */
export function siteSize(listed, file = SITE_SIZE) {
  if (listed > LARGE || !existsSync(file)) return listed; let n = 0; try { n = Number(JSON.parse(readFileSync(file, 'utf8')).pages) || 0; } catch { /* not readable: as if it was not there */ } return Math.max(listed, n);
}
/** Writes it down. Only for a large site, and never a smaller number than there is: a later part of the list is no smaller site. → was it written? */
export function putSiteSize(pages, from, file = SITE_SIZE) {
  if (!(pages > LARGE) || siteSize(0, file) >= pages) return false; mkdirSync(dirname(file), { recursive: true }); const t = `${file}.${process.pid}.tmp`; writeFileSync(t, `${JSON.stringify({ writtenBy: 'skills/extract/scripts/crawl.mjs', pages, from, at: new Date().toISOString() }, null, 2)}\n`); renameSync(t, file); return true;
}
/** The seconds a batch of `pages` documents may take: 1.2 s a page with 4 at a time were measured; a slow hour needs several times that. */
export const batchSeconds = (pages, concurrency = 4) => (pages <= LARGE ? 900 : Math.min(DAY_SEC, Math.max(900, Math.ceil((pages * 16) / Math.min(concurrency, 4)))));
