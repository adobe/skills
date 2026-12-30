#!/usr/bin/env node
/**
 * check-once.mjs freeze: a live page that shows a counter on some loads only is loaded again at the widths that contradict the others, twice at
 * most, and only where nothing else changed. What a script shows at one width on purpose stays, and a page that was judged is left alone.
 * The pure parts first, then real Chrome with local servers. Run: node check-once-states.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { comesAndGoes, elementsOf, minority, nameOf, newLoad } from '../page-states.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

let failed = 0; const check = (n, f) => { try { f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${e.message}`); } };
const dom = (count, title = 'Guide', href = '/a') => elementsOf(['html', null, 0, ['head', null, 1], ['body', null, 2, ['h1', null, 3, title], ['ul', { class: 'shares big' }, 4, ...(count ? [['li', { class: 'sum' }, 5, count, ['span', null, 6, 'shares']]] : []), ['li', null, 7, ['a', { href }, 8, 'Post']]]]]);
check('an element that comes and goes is found by its place, not by its text; one that only says something else is not', () => {
  const f = comesAndGoes({ 360: dom('12'), 768: dom(null), 1024: dom('15') }); assert.deepEqual(f.map((x) => [nameOf(x.at), x.there, x.away]), [['li.sum', [360, 1024], [768]]]); assert.deepEqual(minority(f)[768].map((x) => x.show), [true]);
  assert.deepEqual(comesAndGoes({ 360: dom('12'), 768: dom('13'), 1024: dom('15') }), []); assert.deepEqual(minority(comesAndGoes({ 360: dom('1'), 768: dom(null) })), {}, 'no majority');
});
check('a new load is taken only with the state of most widths and nothing else changed', () => {
  const asked = [{ at: 'body>ul.shares:1>li.sum:1', show: true }]; assert.equal(newLoad(dom(null), dom('9'), asked), 'taken'); assert.equal(newLoad(dom(null), dom(null), asked), 'same'); assert.equal(newLoad(dom(null), dom('9', 'New guide'), asked), 'other'); assert.equal(newLoad(dom(null), dom('9', 'Guide', '/b'), asked), 'other');
});
if (failed) process.exit(1);

const CSS = 'body{margin:0;font:16px/24px sans-serif}main{height:900px;background:#eef}aside{width:80px;background:#fff}.wide{color:#a00}\n'; const slugs = ['chance', 'news', 'script', 'script2', 'script3', 'judged'];
const n = {}; const count = { chance: [1, 1, 0, 0, 1], news: [1, 0, 1, 1, 1], judged: [1, 1, 1] };
const t = await siteFixture('check-once-states', { slugs, css: CSS, width: '360,768,1024', body: (p, side) => {
  const k = side === 'live' ? (n[p] = (n[p] || 0) + 1) : 0; const on = side === 'build' ? true : (count[p] || [])[k - 1]; const late = side === 'live' && p === 'news' && k > 3 ? 'Today' : 'Yesterday';
  return `<main><h1>Page ${p}</h1><aside>${on && count[p] ? '<p class="sum">3,111 shares</p>' : ''}<a href="/x">Post</a></aside><p>${late}</p><div id="s"></div></main>${/script/.test(p) ? '<script>if (innerWidth > 1000) document.getElementById("s").innerHTML = "<p class=wide>Only on a wide screen</p>";</script>' : ''}`;
} });
if (!t) process.exit(0);
const G = 'stardust/replica/gates'; const at = (slug, w) => join(t.cwd, G, `all-${w}/${slug}/baseline.png`); const again = () => JSON.parse(t.get(`${G}/check/frozen-again.json`)); const of = (slug) => again().filter((x) => x.slug === slug); const freeze = (...a) => t.freeze('--max-browsers', '1', ...a); const shows = (slug, w) => /3,111/.test(t.get(`${G}/all-${w}/${slug}/live-snapshot.json`));
let r = await freeze('--only', 'chance');
await t.check('the counter is missing at one width: loaded again until it is there, that capture is the reference, and it is named', () => {
  assert.equal(r.code, 0, r.out); assert.equal(n.chance, 5, 'three loads and two more'); assert.deepEqual([360, 768, 1024].map((w) => shows('chance', w)), [true, true, true]); assert.deepEqual(of('chance'), [{ slug: 'chance', width: 1024, elements: [{ name: 'p.sum', show: true }], taken: true, loads: 2 }]); assert.match(r.out, /taken again[^\n]*chance 1024 \(p\.sum there\)/);
  assert.equal(t.steps('capture').filter((x) => x.again).length, 2); assert.equal(JSON.parse(t.get(`${G}/check/freeze.json`)).held, undefined);
});
await t.check('one build matches every width now, and the summary names the capture', async () => { r = await t.run('--only', 'chance'); assert.equal(t.file('chance').widths[1024].pass, true, r.out); assert.equal(r.code, 0, r.out); assert.match(t.get(`${G}/check/summary.md`), /Live pictures taken again[^\n]*chance 1024/); });
await t.check('a page whose widths are still compared is not judged yet; a freeze that died holds nobody', async () => {
  const f = `${G}/check/freeze.json`; const was = t.get(f); const held = (pid) => t.put(f, JSON.stringify({ running: { [process.pid]: Date.now() }, failed: {}, held: { chance: pid } }));
  held(process.pid); r = await t.run('--only', 'chance'); assert.equal(r.code, 2, r.out); assert.match(r.out, /left out[^\n]*chance \(its live pictures are still being captured, or its controls used\)/); held(999999); r = await t.run('--only', 'chance'); assert.equal(r.code, 0, r.out); t.put(f, was);
});
await t.check('the same command again loads nothing', async () => { r = await freeze('--only', 'chance'); assert.equal(r.code, 0, r.out); assert.equal(n.chance, 5); });
await t.check('something else changed on the page too: not taken, and it says so', async () => { r = await freeze('--only', 'news'); assert.equal(n.news, 5); assert.equal(shows('news', 768), false); assert.deepEqual([of('news')[0].taken, of('news')[0].other], [false, true]); assert.match(r.out, /unlike the other widths[^\n]*news 768 \(p\.sum missing; something else had changed too\)/); });
await t.check('a script shows it at one width on purpose: nothing is replaced, and after two pages nobody asks again', async () => {
  r = await freeze('--only', 'script,script2,script3'); assert.equal(r.code, 0, r.out); assert.deepEqual([n.script, n.script2, n.script3], [5, 5, 3]); assert.deepEqual(again().filter((x) => /script/.test(x.slug)).map((x) => x.taken), [false, false]);
  const was = readFileSync(at('script', 1024)); r = await t.run('--only', 'script'); assert.equal(r.code, 0, r.out); assert.equal(t.file('script').widths[1024].pass, true); assert.ok(!Buffer.compare(was, readFileSync(at('script', 1024))));
});
await t.check('a page that was judged keeps its references', async () => { r = await freeze('--only', 'judged', '--widths', '360,768'); count.judged = [1, 1, 0, 1]; assert.equal((await t.run('--only', 'judged', '--widths', '360,768')).code, 0); r = await freeze('--only', 'judged'); assert.equal(r.code, 0, r.out); assert.equal(n.judged, 3); assert.deepEqual(of('judged'), []); });
t.end();
