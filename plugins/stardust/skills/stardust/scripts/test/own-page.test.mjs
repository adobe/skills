#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/** own-page.mjs: did a sister site on the same server answer for this page? Pure, but for the record in a folder.   node test/own-page.test.mjs */
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.STARDUST_OTHER_SITE_MS = '40';
const { TRIES, differ, dropSaved, loadAgain, namesOwn, oddOnes, otherHost, otherSiteLines, record, refused, saidInDom, saidInHtml, savedPages } = await import('../own-page.mjs');
let failed = 0; const check = async (n, f) => { try { await f(); console.log(`✓ ${n}`); } catch (e) { failed += 1; console.log(`✗ ${n}\n  ${e.message}`); } };
const AT = 'https://www.garden.example/a'; const SISTER = 'shop.example';
const html = ({ og, canonical = AT, title = 'A', body = '' } = {}) => `<!doctype html><html><head>${og ? `<meta content='${og}' property="og:url">` : ''}<link href="${canonical}" rel="canonical"><title>${title}</title></head><body>${body}</body></html>`;
const say = (x) => saidInHtml(html(x)); const far = say({ og: `https://${SISTER}/a`, canonical: `https://${SISTER}/a` });

await check('the host a page names: www makes no difference, one of both marks is enough, a page without them says nothing', () => {
  assert.equal(otherHost(say(), AT), null); assert.equal(otherHost(say({ canonical: 'http://garden.example/' }), AT), null); assert.equal(otherHost(say({ og: `https://${SISTER}/a` }), AT), SISTER); assert.equal(otherHost(say({ canonical: `https://www.${SISTER}/a` }), AT), SISTER);
  assert.equal(otherHost(saidInHtml('<title>x</title>'), AT), null); assert.equal(otherHost(say({ canonical: '/a' }), AT), null);
});
await check('the saved page and the frozen page say the same; what a script or a comment holds does not count', () => {
  const body = 'Write to <a href="mailto:Hello@garden.example?subject=Hi">us</a>, press@garden.example, call <a href="tel:+44 20 7946 0000">020 7946 0000</a>, 1234567 visits<script>var x="bot@tracker.example"</script>';
  const dom = ['html', null, 0, ['head', null, 1, ['meta', { property: 'og:url', content: AT }, 2], ['title', null, 3, 'A &', ' B']], ['body', null, 4, 'Write to', ['a', { href: 'mailto:Hello@garden.example?subject=Hi' }, 5, 'us'], ', press@garden.example, call', ['a', { href: 'tel:+442079460000' }, 6, '020 7946 0000'], ', 99 visits', ['script', null, 7, 'var x="bot@tracker.example"']]];
  const a = say({ title: 'A &amp; B', body }); const b = saidInDom(dom); assert.deepEqual(a, b); assert.deepEqual(a.marks, ['079460000', 'hello@garden.example', 'press@garden.example']); assert.equal(differ(a, b), null);
});
await check('a site whose pages all name another host means it so; half of them is not enough to say', () => {
  const own = say(); const other = say({ canonical: `https://${SISTER}/a` }); const none = saidInHtml(''); assert.ok(namesOwn([own, own, other, none], AT)); assert.ok(!namesOwn([other, other], AT)); assert.ok(!namesOwn([own, other], AT)); assert.ok(!namesOwn([none], AT)); assert.ok(!namesOwn([], AT));
});
await check('two loads differ when each says something the other lacks; one that only says less, or counts something, does not', () => {
  const a = say({ body: 'a@garden.example' }); const b = say({ body: 'b@garden.example' }); assert.deepEqual(differ(a, b), { here: ['a@garden.example'], there: ['b@garden.example'] }); assert.equal(differ(a, say()), null); assert.equal(differ(a, say({ body: 'a@garden.example b@garden.example' })), null);
  assert.deepEqual(differ(say({ title: 'Shop' }), say()), { here: ['Shop'], there: ['A'] }); assert.equal(differ(say({ body: '12 people look at this' }), say({ body: '4812345 people look at this' })), null);
  const w = (...l) => new Map(l.map((x, i) => [i, x])); assert.deepEqual(oddOnes(w(a, a, b, a)).map((x) => x.key), [2]); assert.deepEqual(oddOnes(w(a, a, b, b)), null); assert.deepEqual(oddOnes(w(a, a, a)), []);
});
await check('loaded again one at a time, three times at most, never sooner than the time between two loads of one page', async () => {
  const at = Date.now(); const l = [{ n: 'stays', at, tries: [] }, { n: 'comes', at, tries: [] }, { n: 'fails', at, tries: [] }]; const loads = []; const ended = []; let beats = 0; let now = 0;
  await loadAgain(l, async (x) => { now += 1; assert.equal(now, 1, 'one at a time'); assert.ok(Date.now() - x.at >= 39); loads.push(x.n); now -= 1; return { stays: SISTER, comes: loads.filter((n) => n === 'comes').length < 2 ? SISTER : null }[x.n]; }, { beat: () => { beats += 1; }, done: (x) => { ended.push(x.n); if (x.n === 'comes') l.push({ n: 'added', at: Date.now(), tries: [] }); } });
  assert.deepEqual(loads, ['stays', 'comes', 'fails', 'stays', 'comes', 'fails', 'stays', 'fails', 'added', 'added', 'added']); assert.deepEqual(ended, ['comes', 'stays', 'fails', 'added'], 'one that is added meanwhile gets its own three'); assert.ok(beats > 0); assert.deepEqual(l.map((x) => [!!x.own, x.tries]), [[false, Array(TRIES).fill(SISTER)], [true, [SISTER]], [false, Array(TRIES).fill('not loaded')], [false, Array(TRIES).fill('not loaded')]]);
});
const dir = mkdtempSync(join(tmpdir(), 'own-page-'));
await check('a page that rightly names another host needs three loads that name the same one, and a reason in words', () => {
  const r = record(dir); const row = (host, reason) => ({ otherHost: { host, reason } }); const why = 'the source links to the shop'; assert.equal(r.accepted(row(SISTER, why), 'a', SISTER, far, AT), null, 'never loaded again');
  r.put('a', 1440, { url: AT, host: SISTER, tries: [SISTER, 'third.example', SISTER], open: true }); assert.equal(r.accepted(row(SISTER, why), 'a', SISTER, far, AT), null, 'not the same one each time');
  r.put('a', 1440, { url: AT, host: SISTER, tries: Array(TRIES).fill(SISTER), open: true }); assert.equal(r.rows().length, 1);
  for (const x of [null, {}, row(SISTER), row(SISTER, 'ok'), row('third.example', why)]) assert.equal(r.accepted(x, 'a', SISTER, far, AT), null); assert.equal(r.accepted(row(SISTER, why), 'b', SISTER, far, AT), null); assert.equal(r.accepted(row(`www.${SISTER}`, why), 'a', SISTER, far, AT).kept, why);
  const w = (width, reason) => r.meant({ otherWords: { width, reason } }, 360); assert.equal(w(360, why), why); assert.equal(w(768, why), null); assert.equal(w(360, 'ok'), null); assert.equal(r.meant({}, 360), null);
  r.put('a', '1440', null); assert.deepEqual(r.rows(), []);
});
await check('no reason counts for a page that names the asked host itself, in one of its two marks: it is refused, and what was kept so is dropped', () => {
  const row = { slug: 'about', url: AT, otherHost: { host: SISTER, reason: 'one CMS serves both of them' } }; const tries = Array(TRIES).fill(SISTER); const at = mkdtempSync(join(tmpdir(), 'own-page-kept-')); const r = record(at); r.put('about', 'saved', { url: AT, host: SISTER, tries, kept: 'one CMS serves both of them' });
  const wrong = [say({ og: `https://${SISTER}/a` }), say({ og: AT, canonical: `https://${SISTER}/a` }), say({ og: `https://${SISTER}/a`, canonical: '/a' })]; for (const x of wrong) { assert.equal(r.accepted(row, 'about', SISTER, x, AT), null); assert.match(refused(row, SISTER, x, AT), /refused: the page itself names garden\.example .* asked for again/); }
  for (const x of [far, say({ og: `https://${SISTER}/a`, canonical: '' })]) { assert.equal(r.accepted(row, 'about', SISTER, x, AT).kept, 'one CMS serves both of them'); assert.equal(refused(row, SISTER, x, AT), null); } assert.equal(refused({}, SISTER, wrong[0], AT), null);
  mkdirSync(join(at, 'pages')); const put = (slug, x) => { for (const e of ['html', 'json']) writeFileSync(join(at, `pages/${slug}.${e}`), html(x)); }; put('about', { og: `https://${SISTER}/a` }); put('b', {}); put('c', {}); const saved = savedPages(join(at, 'pages'));
  assert.deepEqual(dropSaved(at, saved, [row], AT, () => true), []); assert.deepEqual(dropSaved(at, saved, [row], AT).map((x) => [x.slug, x.url, x.host, !!x.why]), [['about', AT, SISTER, true]]); assert.deepEqual(readdirSync(join(at, 'pages')).sort(), ['b.html', 'b.json', 'c.html', 'c.json']); assert.ok(!saved.has('about')); assert.deepEqual(r.rows(), [{ slug: 'about', at: 'saved', url: AT, host: SISTER, tries: [], open: true }]);
  put('about', { og: `https://${SISTER}/a`, canonical: `https://${SISTER}/a` }); r.put('about', 'saved', { url: AT, host: SISTER, tries, kept: 'its shop page' }); assert.deepEqual(dropSaved(at, savedPages(join(at, 'pages')), [row], AT), []); rmSync(at, { recursive: true, force: true });
});
await check('close-run: what is not captured is open, once for all its widths; what is kept or says two things is only named', () => {
  const tries = Array(TRIES).fill(SISTER); const l = otherSiteLines([{ slug: 'a', at: 360, url: AT, host: SISTER, tries, open: true }, { slug: 'a', at: 'saved', url: AT, host: SISTER, tries, open: true }, { slug: 'b', at: 360, url: AT, host: SISTER, tries, kept: 'its own shop page' }, { slug: 'c', at: 'saved', url: AT, words: { here: ['a@x.example'], there: ['b@x.example'] } }, { slug: 'd', at: 2560, url: AT, open: true, words: { here: ['a@x.example'], there: ['b@x.example'] } }]);
  assert.equal(l.open.length, 2); assert.match(l.open[1], /^d is not captured at 2560 px: .*"a@x\.example", at the other widths "b@x\.example"\. No fault of our page/); assert.match(l.open[0], /^a is not captured \(360 px, the saved page\).*shop\.example.*crawl\.mjs --pages https:\/\/www\.garden\.example\/a, then check-once\.mjs freeze/); assert.equal(l.named.length, 2); assert.match(l.named[0], /^b names shop\.example as its address, kept: its own shop page/); assert.match(l.named[1], /^c: the saved page says "a@x\.example", elsewhere "b@x\.example"/);
  assert.deepEqual(otherSiteLines([]), { open: [], named: [] });
});
writeFileSync(join(dir, 'a.html'), html()); await check('the saved pages by name; no folder is no page', () => { assert.deepEqual([...savedPages(dir).keys()], ['a']); assert.equal(savedPages(join(dir, 'none')).size, 0); });
rmSync(dir, { recursive: true, force: true }); console.log(failed ? `\n${failed} failing` : '\nown-page: all checks passed'); process.exit(failed ? 1 : 0);
