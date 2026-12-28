#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs freeze: the answer to a cookie notice is kept, so the first picture of a site is taken from a load that asked, the others from loads that
 * did not. They have to agree in everything else: in what the page shows at once after "Accept", and in what it shows only when it is loaded with the answer.
 * The live side stands on an address that counts as a live host (this machine's own on its network), with a real Chrome.
 *   node test/check-once-answer.test.mjs
 */
import assert from 'node:assert/strict';
import { networkInterfaces } from 'node:os';
import { elementsOf } from '../page-states.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const at = Object.values(networkInterfaces()).flat().find((a) => a.family === 'IPv4' && !a.internal);
if (!at) { console.log('skip  check-once-answer (this machine has no address on a network)'); process.exit(0); }
const WIDTHS = [360, 768, 1024, 1440]; const G = 'stardust/replica/gates';
// the notice only fades. `asked` is what the page says of itself: was it loaded without an answer?
const JS = `const main = document.querySelector('main'); const add = (c, t) => { const p = document.createElement('p'); p.className = c; p.textContent = t; main.append(p); };
const had = localStorage.getItem('answer'); const bar = document.querySelector('.notice'); document.body.dataset.asked = had ? 'no' : 'yes'; if (!had) bar.classList.add('show');
if (had) { add('at-once', 'Our film of the day'); if (document.body.classList.contains('later')) add('next-load', 'Places near you'); }
bar.querySelector('button').onclick = () => { localStorage.setItem('answer', 'yes'); bar.classList.remove('show'); add('at-once', 'Our film of the day'); };\n`;
const CSS = 'body{margin:0;font:16px/24px sans-serif}main{min-height:900px;background:#eef}.notice{position:fixed;left:20px;right:20px;top:200px;background:#450;color:#fff;opacity:0;pointer-events:none;transition:opacity .2s}.notice.show{opacity:1;pointer-events:auto}\n';
const site = (name, slug) => siteFixture(name, { slugs: [slug], width: WIDTHS.join(','), liveHost: at.address, code: { 'scripts/scripts.js': JS }, css: CSS, body: (p) => `<main><h1>Page ${p}</h1></main><div class="notice"><p>We use cookies.</p><button>Accept</button></div><script src="/scripts/scripts.js"></script>` });
const looks = (t, slug) => WIDTHS.map((w) => { const s = JSON.parse(t.get(`${G}/all-${w}/${slug}/live-snapshot.json`)); const l = [...elementsOf(s.dom).keys()]; const body = s.dom.slice(3).find((k) => Array.isArray(k) && k[0] === 'body'); return { w, asked: body[1]['data-asked'], once: l.some((x) => /p\.at-once/.test(x)), next: l.some((x) => /p\.next-load/.test(x)), height: s.page.docH }; });

const t = await site('check-once-answer', 'soon'); if (!t) process.exit(0);
let r = await t.freeze('--max-browsers', '1');
await t.check('the notice is asked once, no press is called in vain, and all widths show what "Accept" brings at once', () => {
  assert.equal(r.code, 0, r.out); const l = looks(t, 'soon'); assert.doesNotMatch(r.out, /did not go away/); assert.deepEqual(l.filter((x) => x.asked === 'yes').map((x) => x.w), [360], JSON.stringify(l)); assert.ok(l.every((x) => x.once), JSON.stringify(l)); assert.equal(t.loads.live, 4);
});
await t.check('what comes only on a load with the answer: the first picture is taken again, and all agree', async () => {
  const u = await site('check-once-answer-later', 'later');
  r = await u.freeze('--max-browsers', '1'); const l = looks(u, 'later'); const again = JSON.parse(u.get(`${G}/check/frozen-again.json`));
  assert.equal(r.code, 0, r.out); assert.ok(l.every((x) => x.once && x.next && x.asked === 'no'), JSON.stringify(l)); assert.deepEqual(again.map((x) => [x.width, x.taken, x.loads]), [[360, true, 1]], JSON.stringify(again)); assert.equal(u.loads.live, 5);
});
t.end();
