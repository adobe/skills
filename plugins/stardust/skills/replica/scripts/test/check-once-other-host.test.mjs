#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs freeze: a server that holds several sites answers now and then with a sister site's page. It is asked for again after all others and never used;
 * a page that rightly names another host needs a reason; words that differ at one width, or in the saved page, are loaded again too, three times at most.
 * Real Chrome with local servers.   Run: node check-once-other-host.test.mjs
 */
import assert from 'node:assert/strict';
import { cpSync, existsSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/24px sans-serif}main{height:900px;background:#eef}\n'; const G = 'stardust/replica/gates'; const SISTER = 'sister.example.net'; const W = [360, 768, 1024];
/** `from[slug]` = the loads of the live page that come from the sister site; `mail[slug]` = the loads that show the other address. */
const lives = new Set(); // the pages that live on the sister site: their canonical names it too
const site = async (name, slugs, from, mail = {}) => {
  const n = {}; const now = {}; const t = await siteFixture(name, { slugs, css: CSS, width: W.join(','), env: { STARDUST_OTHER_SITE_MS: '300' }, canonical: (p, side, host) => (side === 'live' && lives.has(p) ? SISTER : host),
    head: (p, side, host) => { if (side === 'live') { n[p] = (n[p] || 0) + 1; now[p] = n[p]; } return `<meta property="og:url" content="http://${side === 'live' && (from[p] || (() => false))(n[p]) ? SISTER : host}/${p}">`; },
    body: (p, side) => `<main><h1>Page ${p}</h1><p>Write to ${side === 'live' && (mail[p] || []).includes(now[p]) ? 'shop' : 'help'}@example.com</p></main>` }); if (!t) return null;
  const save = (p, mailbox = 'help') => { t.put(`stardust/current/pages/${p}.html`, `<title>Fixture</title><link rel="canonical" href="http://127.0.0.1/${p}"><p>Write to ${mailbox}@example.com</p>`); t.put(`stardust/current/pages/${p}.json`, JSON.stringify({ slug: p, title: 'Fixture', screenshot: null })); };
  return { ...t, n, save, rows: () => (existsSync(join(t.cwd, 'stardust/current/other-site.json')) ? JSON.parse(t.get('stardust/current/other-site.json')) : []), has: (p, w) => existsSync(join(t.cwd, `${G}/all-${w}/${p}/baseline.json`)) };
};
const slugs = ['stays', 'once', 'mail', 'saved', 'phone', 'own']; const t = await site('check-once-other-host', slugs, { stays: () => true, once: (k) => k === 2 }, { mail: [2], phone: [2, 4, 5, 6, 7, 8, 9, 10, 11] });
if (!t) process.exit(0);
for (const p of slugs) t.save(p, p === 'saved' ? 'shop' : 'help');
let r = await t.freeze('--max-browsers', '1');
await t.check('one width came from the sister site: it is asked for again after the others, and its own page is the reference', () => {
  assert.equal(t.n.once, 4, r.out); assert.ok(W.every((w) => t.has('once', w))); assert.ok(!t.get(`${G}/all-768/once/live-snapshot.json`).includes(SISTER)); assert.match(r.out, /NOW: freeze once 768: NOT captured yet: the live server answered with a page of sister\.example\.net/); assert.match(r.out, /freeze once 768: the site's own page after 1 more load/);
  const l = t.steps('capture').map((x) => x.slug); assert.ok(l.lastIndexOf('once') > l.indexOf('own'), `after the other pages: ${l}`);
});
await t.check('a page that stays the sister site\'s is loaded three times more at each width, is no reference, and is named', () => {
  assert.equal(r.code, 2); assert.equal(t.n.stays, 12); assert.ok(!W.some((w) => t.has('stays', w))); assert.deepEqual(t.rows().filter((x) => x.slug === 'stays').map((x) => [x.at, x.host, x.tries.length, x.open]), W.map((w) => [w, SISTER, 3, true])); assert.match(r.out, /freeze: 14 of 18 references ready/);
});
await t.check('one width with another e-mail address is loaded again, and taken when it says what the others say', () => {
  assert.equal(t.n.mail, 4, r.out); assert.ok(!t.get(`${G}/all-768/mail/live-snapshot.json`).includes('shop@example.com')); assert.match(r.out, /freeze mail 768: the live page said "shop@example\.com", elsewhere "help@example\.com"; loaded again 1 time\(s\) it says what the other widths say/); assert.match(r.out, /NOW: freeze mail 768: NOT captured yet: the live page says "shop@example\.com"/); assert.match(r.out, /NOW: freeze: all other pages are captured, check them\. 7 that/);
});
await t.check('a width that stays unlike the others is no reference either, and is named with its words', () => {
  assert.equal(t.n.phone, 6, r.out); assert.deepEqual(W.map((w) => t.has('phone', w)), [true, false, true]); assert.match(r.out, /NOW: freeze phone 768: .*stays unlike the other widths: NOT captured/); assert.deepEqual(t.rows().filter((x) => x.slug === 'phone').map((x) => [x.at, x.open, x.words]), [[768, true, { here: ['shop@example.com'], there: ['help@example.com'] }]]);
});
await t.check('a saved page that differs from all widths is loaded again and replaced: the content comes from it', () => {
  assert.match(t.get('stardust/current/pages/saved.html'), /help@example\.com/, r.out); const j = JSON.parse(t.get('stardust/current/pages/saved.json')); assert.deepEqual([j.slug, j.renderedHtml], ['saved', 'pages/saved.html']); assert.match(r.out, /the saved page saved said "shop@example\.com".*saved\.html is new, take its content from there/); assert.ok(!t.rows().some((x) => x.slug === 'saved'));
  assert.ok(!existsSync(join(t.cwd, `${G}/check/saved-again`))); assert.equal(t.n.own, 3, 'nothing else is loaded again');
});
await t.check('the check leaves the page out and says why; the others pass', async () => {
  r = await t.run(); assert.equal(r.code, 2, r.out); assert.match(r.out, /stays[^\n]*not captured at 360 px: the live server answered with a page of sister\.example\.net/); for (const p of ['once', 'mail', 'saved', 'own']) assert.ok(W.every((w) => t.file(p).widths[w].pass), `${p}: ${r.out}`);
  assert.deepEqual(W.map((w) => t.file('phone').widths[w].pass), [true, false, true], r.out); assert.equal(t.file('phone').widths[768].fails, undefined); assert.match(r.out, /phone — 768: not judged: the live server gives another site's page at this width \("shop@example\.com"\)/);
});
await t.check('its canonical names the asked host, og:url alone the other: a reason in state.json is refused, and what was kept so is dropped', async () => {
  const s = JSON.parse(t.get('stardust/state.json')); s.pages[0].otherHost = { host: SISTER, reason: 'one CMS serves both sites' }; t.put('stardust/state.json', JSON.stringify(s)); const page = `<title>Fixture</title><link rel="canonical" href="http://127.0.0.1/stays"><meta property="og:url" content="http://${SISTER}/stays"><p>help@example.com</p>`; t.put('stardust/current/pages/stays.html', page);
  for (const w of W) cpSync(join(t.cwd, `${G}/all-${w}/once`), join(t.cwd, `${G}/all-${w}/stays`), { recursive: true }); for (const w of W) { const f = `${G}/all-${w}/stays/live-snapshot.json`; t.put(f, t.get(f).replace(/http:\/\/127\.0\.0\.1:\d+\/once/, `http://${SISTER}/stays`)); } // kept by an earlier version
  const kept = { url: s.pages[0].url, host: SISTER, tries: [SISTER, SISTER, SISTER], kept: 'one CMS serves both sites' }; t.put('stardust/current/other-site.json', JSON.stringify([...t.rows().filter((x) => x.slug !== 'stays'), ...['saved', ...W].map((at) => ({ slug: 'stays', at, ...kept }))])); const before = t.steps('capture').filter((x) => x.slug === 'stays').length;
  r = await t.freeze('--only', 'stays'); assert.equal(r.code, 2, r.out); assert.match(r.out, /freeze stays: "otherHost" is refused: the page itself names 127\.0\.0\.1 .*asked for again/); assert.match(r.out, /NOW: the saved page stays was a page of sister\.example\.net and is removed/); assert.ok(!W.some((w) => t.has('stays', w))); assert.ok(!existsSync(join(t.cwd, 'stardust/current/pages/stays.html')));
  assert.equal(t.steps('capture').filter((x) => x.slug === 'stays').length - before, 9, 'three loads more at each width'); assert.deepEqual(t.rows().filter((x) => x.slug === 'stays').map((x) => [String(x.at), x.tries.length, x.open, x.kept]).sort(), ['1024', '360', '768', 'saved'].map((w) => [w, 3, true, undefined]));
});
await t.check('freeze again asks for just those pages; with a reason in state.json a page that lives on the other site is used and named', async () => {
  lives.add('stays'); t.put('stardust/current/pages/stays.html', `<title>Fixture</title><link rel="canonical" href="http://${SISTER}/stays"><p>help@example.com</p>`); t.put('stardust/current/other-site.json', JSON.stringify(t.rows().filter((x) => x.at !== 'saved')));
  const s = JSON.parse(t.get('stardust/state.json')); s.pages[0].otherHost = { host: SISTER, reason: 'the sister site owns this page' }; s.pages[4].otherWords = { width: 768, reason: 'tablets show the other address' }; t.put('stardust/state.json', JSON.stringify(s)); const before = { ...t.n }; r = await t.freeze(); assert.equal(r.code, 0, r.out);
  assert.deepEqual(t.n, { ...before, stays: before.stays + 3, phone: before.phone + 1 }); assert.ok(W.every((w) => t.has('stays', w))); assert.deepEqual(t.rows().map((x) => [x.slug, x.kept, !!x.open]).sort(), [['phone', 'tablets show the other address', false], ...W.map(() => ['stays', 'the sister site owns this page', false])]);
  r = await t.freeze(); assert.equal(t.n.phone, before.phone + 1, 'a page that is kept is not loaded again'); r = await t.run(); assert.ok(W.every((w) => w === 768 || t.file('phone').widths[w].pass), r.out); assert.ok(!t.file('phone').widths[768].away);
});
await t.check('a site whose pages all name another host is frozen as ever', async () => {
  const u = await site('check-once-other-host-all', ['one', 'two'], { one: () => true, two: () => true }); // t.end() ends its servers with the process
  try {
    for (const p of ['one', 'two']) u.put(`stardust/current/pages/${p}.html`, `<title>Fixture</title><link rel="canonical" href="https://${SISTER}/${p}"><p>help@example.com</p>`);
    r = await u.freeze('--max-browsers', '1'); assert.equal(r.code, 0, r.out); assert.deepEqual(u.n, { one: 3, two: 3 }); assert.deepEqual(u.rows(), []);
  } finally { rmSync(u.cwd, { recursive: true, force: true }); }
});
t.end();
