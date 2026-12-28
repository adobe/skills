#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs freeze: a site that keeps the pages of several hosts in one cache answers now and then with another host's page, in that host's colours. It is
 * loaded again, twice at most; where it stays, it is kept and named, and the check judges as ever. A site that names another host everywhere means it so.
 * The pure part first, then real Chrome with local servers. Run: node check-once-other-host.test.mjs
 */
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { againText } from '../check-once.mjs';
import { otherHost } from '../page-states.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

let failed = 0; const check = (n, f) => { try { f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${e.message}`); } };
check('the host a page names, unless it is its own; www makes no difference, and a page that names none says nothing', () => {
  const dom = (url) => ['html', null, 0, ['head', null, 1, ...(url ? [['meta', { property: 'og:url', content: url }, 2]] : []), ['title', null, 3, 'A']], ['body', null, 4]]; const at = 'https://www.example.com/a';
  assert.equal(otherHost(dom('https://sister.example.net/a'), at), 'sister.example.net'); assert.equal(otherHost(dom('https://www.example.com/a'), at), null); assert.equal(otherHost(dom('https://example.com/'), at), null);
  assert.equal(otherHost(dom(null), at), undefined); assert.equal(otherHost(dom('/a'), at), undefined); assert.equal(otherHost(undefined, at), undefined);
  assert.deepEqual(againText([{ slug: 'a', width: 360, host: 'x.net', taken: false, loads: 2 }]), [], 'a site that never names its own host is not told');
});
if (failed) process.exit(1);

const CSS = 'body{margin:0;font:16px/24px sans-serif}main{height:900px;background:#eef}\n'; const G = 'stardust/replica/gates'; const SISTER = 'sister.example.net';
/** `from[slug]` = which loads of the live page are made for the other host: its last line is dark there. */
const site = (name, slugs, from, css = CSS) => { const n = {}; const made = {}; return siteFixture(name, { slugs, css, width: '360,768,1024',
  head: (p, side, host) => { if (side === 'live') { n[p] = (n[p] || 0) + 1; made[p] = from[p](n[p]); } return `<meta property="og:url" content="http://${side === 'live' && made[p] ? SISTER : host}/${p}">`; },
  body: (p, side) => `<main><h1>Page ${p}</h1><p style="color:${side === 'live' && made[p] ? '#eef' : '#333'}">All rights reserved</p></main>` }).then((t) => t && { ...t, n }); };
const t = await site('check-once-other-host', ['stays', 'once', 'own'], { stays: () => true, once: (k) => k === 2, own: () => false });
if (!t) process.exit(0);
const file = () => JSON.parse(t.get(`${G}/check/frozen-again.json`)); const named = (s, w) => otherHost(JSON.parse(t.get(`${G}/all-${w}/${s}/live-snapshot.json`)).dom, `${t.page}/`) === SISTER;
let r = await t.freeze('--max-browsers', '1');
await t.check('one width came from the other host: its own page is the reference after one more load', () => {
  assert.equal(r.code, 0, r.out); assert.equal(t.n.once, 4); assert.deepEqual([360, 768, 1024].map((w) => named('once', w)), [false, false, false]);
  assert.deepEqual(file().filter((x) => x.slug === 'once'), [{ slug: 'once', width: 768, host: SISTER, taken: true, loads: 1, own: true }]); assert.match(r.out, /taken again, its own is the reference: once 768 \(sister\.example\.net\)/);
});
await t.check('a page that stays another host\'s is loaded twice more, not once more for every width; it is kept and named, also when the site named its own host only later', () => {
  assert.equal(t.n.stays, 5, 'three widths and two more loads'); assert.deepEqual(file().filter((x) => x.slug === 'stays').map((x) => [x.width, x.taken, x.loads, x.own]), [[360, false, 2, true], [768, false, 0, true], [1024, false, 0, true]]);
  assert.match(r.out, /after a new load too: that is the reference[^\n]*stays 360[^\n]*stays 1024/); assert.equal(t.n.own, 3); assert.equal(t.steps('other host').filter((x) => x.slug === 'once').length, 1);
});
await t.check('the same command again loads nothing', async () => { r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.deepEqual(t.n, { stays: 5, once: 4, own: 3 }); });
await t.check('the summary names it, and a page that is wrong still fails', async () => {
  t.put('styles/styles.css', `${CSS}.build.stays main{height:1200px}\n`); r = await t.run(); assert.equal(r.code, 2, r.out); assert.deepEqual(['stays', 'once', 'own'].map((s) => t.file(s).widths[768].pass), [false, true, true], r.out);
  assert.match(t.get(`${G}/check/summary.md`), /The live site answered with the page it makes for another host, after a new load too[^\n]*stays 360/);
});
await t.check('a site that names another host on every page: two loads for the whole site, and nothing is said', async () => {
  const u = await site('check-once-other-host-all', ['one', 'two'], { one: () => true, two: () => true }); // t.end() ends its servers with the process
  try { r = await u.freeze('--max-browsers', '1'); assert.equal(r.code, 0, r.out); assert.deepEqual(u.n, { one: 5, two: 3 }); assert.doesNotMatch(r.out, /another host/); } finally { rmSync(u.cwd, { recursive: true, force: true }); }
});
await t.check('both reasons at one width share its two loads; a page that stays another host\'s is not asked for its elements', async () => {
  const n = {}; const odd = { both: [2, 4, 5, 6], stays: [2, 4, 5, 6, 7] }; const sister = { both: [2], stays: [2, 4, 5, 6, 7] }; // the loads that lack the note, and those of the other host: load 2 is the one at 768
  const u = await siteFixture('check-once-other-host-both', { slugs: ['own', 'both', 'stays'], css: CSS, width: '360,768,1024',
    head: (p, side, host) => { if (side === 'live') n[p] = (n[p] || 0) + 1; return `<meta property="og:url" content="http://${side === 'live' && (sister[p] || []).includes(n[p]) ? SISTER : host}/${p}">`; },
    body: (p, side) => `<main><h1>Page ${p}</h1><p>All rights reserved</p>${side === 'live' && (odd[p] || []).includes(n[p]) ? '' : '<p class="note">Open all day</p>'}</main>` });
  try {
    r = await u.freeze('--max-browsers', '1'); const l = JSON.parse(u.get(`${G}/check/frozen-again.json`)); const of = (s) => l.filter((x) => x.slug === s).map((x) => [x.width, x.host ? 'host' : 'element', x.taken, x.loads]);
    assert.deepEqual(of('both'), [[768, 'host', true, 1], [768, 'element', false, 1]], JSON.stringify(l)); assert.equal(n.both, 5); assert.deepEqual(of('stays'), [[768, 'host', false, 2]]); assert.equal(n.stays, 5); assert.equal(n.own, 3);
  } finally { rmSync(u.cwd, { recursive: true, force: true }); }
});
t.end();
