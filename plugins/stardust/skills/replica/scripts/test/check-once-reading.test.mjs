#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs freeze, with a real Chrome: after its pictures a live page is read into the snapshot, and on a page with many icons that takes longer
 * than the limit for a page that stopped. It advances, so it is captured. One that stops while it is read is still given up, within the same limit.
 *   node test/check-once-reading.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const STUCK = 20; const ICONS = 40; let loads = 0; const G = 'stardust/replica/gates/all-768';
const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{background:#e8eef7}p{height:600px;margin:0}\n';
// a part of the reading is done in a window of 1000 px and only there: the pictures before it are not slowed down
const slow = "addEventListener('scroll', () => { const e = Date.now() + 900; while (innerHeight === 1000 && Date.now() < e); });";
const halts = "addEventListener('resize', () => { while (innerHeight === 1000); });";
const script = (p, side) => { if (side !== 'live') return ''; if (p === 'icons') return slow; loads += 1; return loads === 1 ? halts : ''; };
const icon = (i) => `<p>Line ${i} <svg width="24" height="24" viewBox="0 0 24 24"><circle cx="12" cy="12" r="${3 + (i % 8)}" fill="#a02"></circle></svg></p>`;
const t = await siteFixture('check-once-reading', { slugs: ['icons', 'halts'], css: CSS, width: 768, env: { STARDUST_STUCK_S: String(STUCK) }, body: (p, side) => `<main><h1>Page ${p}</h1>${Array.from({ length: p === 'icons' ? ICONS : 2 }, (_, i) => icon(i)).join('')}</main><script>${script(p, side)}</script>` });
if (!t) process.exit(0);

await t.check('a page that is read slowly is captured, whole; one that stops while it is read is given up within the limit and taken once more', async () => {
  const r = await t.freeze(); assert.equal(r.code, 0, r.out); const took = (slug) => t.steps('capture').filter((x) => x.slug === slug).map((x) => x.took);
  assert.deepEqual(t.steps('capture stuck').map((x) => [x.slug, x.actions]), [['halts', false]], r.out);
  const base = JSON.parse(t.get(`${G}/icons/baseline.json`)); const snap = JSON.parse(t.get(`${G}/icons/live-snapshot.json`));
  const reading = (Date.parse(base.capturedAt) - Date.parse(snap.capturedAt)) / 1000; assert.ok(reading > STUCK, `the reading took ${reading} s, more than the limit for a page that stopped`);
  assert.equal(snap.probes.contentDiff[0].roots['P:main'].attrs.icons.filter((x) => x.sig).length, ICONS);
  const [first, again] = took('halts'); assert.ok(first > STUCK && first < again + STUCK + 15, `given up after ${first} s, whole in ${again} s`); assert.ok(JSON.parse(t.get(`${G}/halts/live-snapshot.json`)).capturedAt);
});
t.end();
