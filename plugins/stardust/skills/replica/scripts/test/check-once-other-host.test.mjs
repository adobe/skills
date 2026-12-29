#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs freeze: a server that holds several sites answers now and then with a sister site's page. It is asked for again after all others and never used;
 * a page that rightly names another host needs a reason; words that differ at one width, or in the saved page, are loaded once more.
 * Real Chrome with local servers.   Run: node check-once-other-host.test.mjs
 */
import assert from 'node:assert/strict';
import { existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/24px sans-serif}main{height:900px;background:#eef}\n'; const G = 'stardust/replica/gates'; const SISTER = 'sister.example.net'; const W = [360, 768, 1024];
/** `from[slug]` = the loads of the live page that come from the sister site; `mail[slug]` = the loads that show the other address. */
const site = async (name, slugs, from, mail = {}) => {
  const n = {}; const now = {}; const t = await siteFixture(name, { slugs, css: CSS, width: W.join(','), env: { STARDUST_OTHER_SITE_MS: '300' },
    head: (p, side, host) => { if (side === 'live') { n[p] = (n[p] || 0) + 1; now[p] = n[p]; } return `<meta property="og:url" content="http://${side === 'live' && (from[p] || (() => false))(n[p]) ? SISTER : host}/${p}">`; },
    body: (p, side) => `<main><h1>Page ${p}</h1><p>Write to ${side === 'live' && (mail[p] || []).includes(now[p]) ? 'shop' : 'help'}@example.com</p></main>` }); if (!t) return null;
  const save = (p, mailbox = 'help') => { t.put(`stardust/current/pages/${p}.html`, `<title>Fixture</title><link rel="canonical" href="http://127.0.0.1/${p}"><p>Write to ${mailbox}@example.com</p>`); t.put(`stardust/current/pages/${p}.json`, JSON.stringify({ slug: p, title: 'Fixture', screenshot: null })); };
  return { ...t, n, save, rows: () => (existsSync(join(t.cwd, 'stardust/current/other-site.json')) ? JSON.parse(t.get('stardust/current/other-site.json')) : []), has: (p, w) => existsSync(join(t.cwd, `${G}/all-${w}/${p}/baseline.json`)) };
};
const slugs = ['stays', 'once', 'mail', 'saved', 'own']; const t = await site('check-once-other-host', slugs, { stays: () => true, once: (k) => k === 2 }, { mail: [2] });
if (!t) process.exit(0);
for (const p of slugs) t.save(p, p === 'saved' ? 'shop' : 'help');
let r = await t.freeze('--max-browsers', '1');
await t.check('one width came from the sister site: it is asked for again after the others, and its own page is the reference', () => {
  assert.equal(t.n.once, 4, r.out); assert.ok(W.every((w) => t.has('once', w))); assert.ok(!t.get(`${G}/all-768/once/live-snapshot.json`).includes(SISTER)); assert.match(r.out, /NOW: freeze once 768: NOT captured yet: the live server answered with a page of sister\.example\.net/); assert.match(r.out, /freeze once 768: the site's own page after 1 more load/);
  const l = t.steps('capture').map((x) => x.slug); assert.ok(l.lastIndexOf('once') > l.indexOf('own'), `after the other pages: ${l}`);
});
await t.check('a page that stays the sister site\'s is loaded three times more at each width, is no reference, and is named', () => {
  assert.equal(r.code, 2); assert.equal(t.n.stays, 12); assert.ok(!W.some((w) => t.has('stays', w))); assert.deepEqual(t.rows().filter((x) => x.slug === 'stays').map((x) => [x.at, x.host, x.tries.length, x.open]), W.map((w) => [w, SISTER, 3, true])); assert.match(r.out, /freeze: 12 of 15 references ready/);
});
await t.check('one width with another e-mail address is loaded once more, and taken when it says what the others say', () => {
  assert.equal(t.n.mail, 4, r.out); assert.ok(!t.get(`${G}/all-768/mail/live-snapshot.json`).includes('shop@example.com')); assert.match(r.out, /freeze mail 768: the live page said "shop@example\.com", elsewhere "help@example\.com"; loaded once more, it says what the other widths say/);
});
await t.check('a saved page that differs from all widths is loaded once more and replaced: the content comes from it', () => {
  assert.match(t.get('stardust/current/pages/saved.html'), /help@example\.com/, r.out); const j = JSON.parse(t.get('stardust/current/pages/saved.json')); assert.deepEqual([j.slug, j.renderedHtml], ['saved', 'pages/saved.html']); assert.match(r.out, /the saved page saved said "shop@example\.com".*saved\.html is new, take its content from there/); assert.ok(!t.rows().some((x) => x.slug === 'saved'));
  assert.ok(!existsSync(join(t.cwd, `${G}/check/saved-again`))); assert.equal(t.n.own, 3, 'nothing else is loaded again');
});
await t.check('the check leaves the page out and says why; the others pass', async () => {
  r = await t.run(); assert.equal(r.code, 2, r.out); assert.match(r.out, /stays[^\n]*not captured at 360 px: the live server answered with a page of sister\.example\.net/); for (const p of slugs.slice(1)) assert.ok(W.every((w) => t.file(p).widths[w].pass), `${p}: ${r.out}`);
});
await t.check('freeze again asks for just those pages; with a reason in state.json the page is used and named', async () => {
  const s = JSON.parse(t.get('stardust/state.json')); s.pages[0].otherHost = { host: SISTER, reason: 'the sister site owns this page' }; t.put('stardust/state.json', JSON.stringify(s)); const before = { ...t.n }; r = await t.freeze(); assert.equal(r.code, 0, r.out);
  assert.deepEqual(t.n, { ...before, stays: before.stays + 3 }); assert.ok(W.every((w) => t.has('stays', w))); assert.deepEqual(t.rows().map((x) => [x.slug, x.kept, !!x.open]), W.map(() => ['stays', 'the sister site owns this page', false]));
});
await t.check('a site whose pages all name another host is frozen as ever; words that stay different are named once', async () => {
  const u = await site('check-once-other-host-all', ['one', 'two'], { one: () => true, two: () => true }, { two: [2, 4, 6] }); // t.end() ends its servers with the process
  try {
    for (const p of ['one', 'two']) u.put(`stardust/current/pages/${p}.html`, `<title>Fixture</title><link rel="canonical" href="https://${SISTER}/${p}"><p>help@example.com</p>`);
    r = await u.freeze('--max-browsers', '1'); assert.equal(r.code, 0, r.out); assert.deepEqual(u.n, { one: 3, two: 4 }); assert.deepEqual(u.rows().map((x) => [x.slug, x.at, x.words]), [['two', 768, { here: ['shop@example.com'], there: ['help@example.com'] }]]); assert.match(r.out, /stays unlike the other widths/);
    r = await u.freeze(); assert.equal(r.code, 0, r.out); assert.deepEqual(u.n, { one: 3, two: 4 }); assert.equal(u.rows().length, 1);
  } finally { rmSync(u.cwd, { recursive: true, force: true }); }
});
t.end();
