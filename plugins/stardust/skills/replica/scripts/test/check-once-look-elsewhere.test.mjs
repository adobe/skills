#!/usr/bin/env node
/* eslint-disable max-len */
/**
 * check-once.mjs: a second look at the live page that gets another site's page says nothing about ours. It is said once, no other width of that page is asked for in this check, the page
 * stays failed, and the next check asks again. The log says why each look gave nothing. Real Chrome with local servers.
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const W = [360, 768, 1024]; const SISTER = 'sister.example.net'; const away = new Set(); const down = new Set(); const n = {}; const line = (p) => `<p>Words of ${p}</p>`;
const t = await siteFixture('check-once-look-elsewhere', { slugs: ['away', 'here', 'down'], css: 'body{margin:0;font:16px/24px sans-serif}main{height:900px;background:#eef}\n', width: W.join(','), status: (p, side) => { if (side === 'live') n[p] = (n[p] || 0) + 1; return side === 'live' && down.has(p) ? 500 : 200; },
  head: (p, side, host) => `<meta property="og:url" content="http://${side === 'live' && away.has(p) ? SISTER : host}/${p}">`, body: (p, side) => `<main><h1>Page ${p}</h1>${side === 'live' ? line(p) : `<p>Something else about ${p} here</p>`}</main>` });
if (!t) process.exit(0);
let r = await t.freeze('--max-browsers', '1'); assert.equal(r.code, 0, r.out); r = await t.run('--max-browsers', '1'); // the first failure is told without a look
const looks = (p) => t.steps('second look').filter((x) => x.slug === p);
await t.check('one load of that page and no more, said once; every width of it stays failed and still owes its look', async () => {
  away.add('away'); down.add('down'); const was = { ...n }; r = await t.run('--max-browsers', '1'); assert.equal(r.code, 2, r.out); assert.equal(n.away - was.away, 1, r.out); assert.equal(n.here - was.here, W.length, 'the other page is looked at at every width');
  assert.equal(r.out.split('with a page of sister.example.net').length, 2, r.out); assert.match(r.out, /recheck away: the live server answers http:\S+\/away with a page of sister\.example\.net: this says nothing about ours\. Not looked at again in this check; the page stays failed/); assert.match(r.out, /looked again at the live page where a page still failed: 7 page × width/);
  for (const w of W) { const x = t.file('away').widths[w]; assert.equal(x.pass, false); assert.match(x.reasons.join(), /still needs its second look/); assert.equal(x.fails, t.file('here').widths[w].fails, 'the round counts as for any page'); }
});
await t.check('the log: whose page came, with its title; an answer that is none, with its reason; a look that worked, with neither', () => {
  const [x, ...more] = looks('away').filter((y) => y.other); assert.deepEqual([x.other, x.title, more.length], [SISTER, 'Fixture', 0]); assert.ok(looks('down').length && looks('down').every((y) => /500/.test(y.failed)), JSON.stringify(looks('down'))); assert.ok(looks('here').every((y) => !y.failed && !y.other && !y.title));
});
await t.check('the next check asks again, and judges by what it gets', async () => {
  away.clear(); down.clear(); const was = n.away; r = await t.run('--max-browsers', '1'); assert.equal(n.away - was, W.length, r.out); assert.doesNotMatch(r.out, /sister/); for (const w of W) { const x = t.file('away').widths[w]; assert.equal(x.pass, false); assert.doesNotMatch(x.reasons.join(), /still needs its second look/); }
});
t.end();
