/**
 * skills/stardust/scripts/lib/large.mjs — owns from how many pages on a site is a large one, and how long a job of one may take. Up to LARGE pages nothing differs: those limits
 * are proven. Above it a job gets the time its size needs, a day at most (run-bg.mjs takes no more).
 */
export const LARGE = Number(process.env.STARDUST_LARGE) || 150; // the variable is for tests
export const DAY_SEC = 86400;
/** The seconds a batch of `pages` documents may take: 1.2 s a page with 4 at a time were measured; a slow hour needs several times that. */
export const batchSeconds = (pages, concurrency = 4) => (pages <= LARGE ? 900 : Math.min(DAY_SEC, Math.max(900, Math.ceil((pages * 16) / Math.min(concurrency, 4)))));
