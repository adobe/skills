#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** Which photos of ours came smaller than the live page's, and look it. No browser.   node test/picture-size.test.mjs */
import assert from 'node:assert/strict';
import { askFor, copyHint, fileWidth, heightHint, heights, holds, livePictures, looksSoft, offered, otherCopy, pictureRepairs, reckoned, sameDetail, tooFewPixels, wideRepairs } from '../picture-size.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
const live = (src, nat, box, alt = '') => ({ src, nat, box, alt }); const ours = (src, px, box, alt = '') => ({ src: `https://h.test/${src}?width=750`, px, box, alt });
const HERO = live('/hero.jpg', '3000x1500', [0, 80, 1440, 600]); const names = (r) => r.soft.map((s) => s.src);

check('soft = a third of its own width or smaller, from 100 px on; asked for is the live width, no more than 2000, or 1200 in a window below 600 px', () => {
  assert.equal(looksSoft(live('', '900x600', [0, 0, 300, 200])), true); assert.equal(looksSoft(live('', '899x600', [0, 0, 300, 200])), false); assert.equal(looksSoft(live('', '900x900', [0, 0, 99, 99])), false); assert.equal(looksSoft(live('', undefined, [0, 0, 300, 200])), false);
  assert.deepEqual([askFor(505, 360), askFor(3000, 360), askFor(3000, 599), askFor(3000, 600), askFor(3000)], [505, 1200, 1200, 2000, 2000]);
});
check('a frozen page gives its pictures in page order, with address and box', () => {
  const rows = [[2, -1, -1, 'body', 0, 0, 1440, 900, 1], [1, 0, -1, 'img', 10, 20, 300, 200, 1], [2, 0, -1, 'img', 10, 420, 300, 200, 1]];
  assert.deepEqual(livePictures({ elements: { rows }, nodes: { 0: { own: 'x' }, 1: { nat: '900x600', ia: 'A' }, 2: { nat: '600x400' } }, dom: ['body', {}, 0, 'x', ['img', { src: '/a.jpg' }, 1], ['img', { srcset: '/b.jpg 1x' }, 2]] }), [live('/a.jpg', '900x600', [10, 20, 300, 200], 'A'), live('/b.jpg', '600x400', [10, 420, 300, 200])]);
  assert.deepEqual(livePictures({}), []);
});
check('named: fewer pixels than live and fewer than 2000. Not: one as good as live, one at 2000, a small sign, a drawing', () => {
  const at = (n) => [100, 900 + n * 300, 300, 200]; const l = [HERO, live('/soft.jpg', '2400x1600', at(0)), live('/same.jpg', '1000x700', at(1)), live('/full.jpg', '4000x3000', at(2)), live('/face.jpg', '1000x1000', [100, 2000, 60, 60]), live('/map.svg', '1200x800', at(4)), live('/near.jpg', '800x600', at(5))];
  const o = [ours('hero.jpg', 750, HERO.box), ours('soft.jpg', 750, at(0)), ours('same.jpg', 1000, at(1)), ours('full.jpg', 2000, at(2)), ours('face.jpg', 100, [100, 2000, 60, 60]), ours('map.svg', 300, at(4)), ours('near.jpg', 750, at(5))];
  const r = tooFewPixels(l, o, 1440); assert.deepEqual(r.soft, [{ src: '/soft.jpg', n: 1, ours: 'https://h.test/soft.jpg?width=750', shown: 300, live: 2400, px: 750 }]);
});
check('one exactly as wide as the live page\'s is never named, nor one a hair narrower; what is asked for is the live width, and per window where it differs', () => {
  const box = [100, 900, 160, 90]; const at = (nat, px) => tooFewPixels([live('/a.jpg', nat, box)], [ours('a.jpg', px, box)], 360); for (const [nat, px] of [['505x284', 505], ['505x284', 500], ['505x284', 2000], ['3000x2000', 2000], ['3000x2000', 1200]]) assert.deepEqual(names(at(nat, px)), [], `${nat} ${px}`);
  assert.deepEqual(names(at('505x284', 400)), ['/a.jpg']); assert.match(pictureRepairs({ 360: { pictures: at('505x284', 400) } })[0], /the live page's 505 \(at 360\)\. Ask for 505 \(SKILL/); assert.match(pictureRepairs({ 360: { pictures: at('505x284', 400) }, 768: { pictures: at('729x410', 400) }, 1440: { pictures: at('3000x2000', 400) } })[0], /the live page's 505 to 3000 \(at 360, 768, 1440\)\. Ask for 505 at 360, 729 at 768, 2000 at 1440 \(SKILL/);
});
check('a file that is cut to another shape on the live page: ours is as sharp when what the place shows has as many pixels', () => {
  const sq = { ...live('/a.jpg', '576x576', [0, 900, 448, 448]), fit: 'cover' }; const o = (px, shape, fit = 'cover') => ({ ...ours('a.jpg', px, [0, 900, 448, 448]), shape, fit });
  assert.equal(sameDetail(sq, o(2000, 16 / 9)), 1024); assert.equal(sameDetail(sq, o(2000, 1)), 576); assert.equal(sameDetail(sq, o(2000, 9 / 16)), 576, 'a tall one: its width fills the place'); assert.equal(sameDetail(sq, o(2000, 16 / 9, 'fill')), 576); assert.equal(sameDetail({ ...sq, px: 0 }, o(2000, 1)), 0); assert.equal(sameDetail({ ...sq, nat: '0x0', px: 576 }, o(2000, 1)), 576);
  assert.equal(otherCopy(sq, o(1024, 16 / 9)), null); assert.deepEqual(otherCopy(sq, o(576, 16 / 9)), { there: 1024, here: 576 });
});
check('from a file twice as wide as there or more: named, all pages in one line, with the block. Not: less than twice, a small sign, a drawing, 2000 where live has more', () => {
  const at = (n) => [100, 900 + n * 300, 324, 182]; const l = [live('/a.jpg', '316x178', at(0)), live('/b.jpg', '729x410', at(1)), live('/c.jpg', '1100x620', at(2)), live('/d.jpg', '3000x1700', at(3)), live('/e.svg', '316x178', at(4)), live('/f.jpg', '60x60', [100, 3000, 60, 60])];
  const o = [{ ...ours('a.jpg', 2000, at(0)), block: 'cards' }, ours('b.jpg', 2000, at(1)), ours('c.jpg', 2000, at(2)), ours('d.jpg', 2000, at(3)), ours('e.svg', 2000, at(4)), ours('f.jpg', 2000, [100, 3000, 60, 60])]; const r = tooFewPixels(l, o, 1440); assert.deepEqual(r.soft, []);
  assert.deepEqual(r.wide, [{ src: '/a.jpg', n: 1, block: 'cards', live: 316, px: 2000 }, { src: '/b.jpg', n: 1, live: 729, px: 2000 }]); assert.equal('wide' in tooFewPixels(l, l.map((p) => ours(p.src, Math.min(2000, parseInt(p.nat, 10)), p.box)), 1440), false, 'as wide as there');
  assert.deepEqual(wideRepairs([{ slug: 'home', widths: { 768: { pictures: r }, 1440: { pictures: r } } }, { slug: 'news', widths: { 1440: { pictures: { first: null, soft: [], wide: [r.wide[0]] } } } }, { slug: 'old', widths: { 360: { pass: true } } }]), ["3 photos on 2 pages from a file at least twice as wide as the live page's: block cards (2), outside a block (1). The browser shrinks it, every edge differs, and it is several times as heavy. Ask for the live page's width in each window (SKILL.md), in the code of that block. The widest: /a.jpg on home at 768, 316 px there, 2000 here"]);
  assert.deepEqual(wideRepairs([{ slug: 'home', widths: {} }]), []); assert.deepEqual(wideRepairs(), []);
});
check('the same photo: place across and width, then the name, then the height; one that is not there or never came is no finding', () => {
  const l = [HERO, live('/a.jpg', '2400x1600', [100, 1000, 300, 200], 'A'), live('/b.jpg', '2400x1600', [100, 1000, 300, 200], 'B'), live('/c.jpg', '2400x1600', [500, 1000, 300, 200], 'C'), live('/d.jpg', '2400x1600', [900, 1000, 300, 200], 'D')];
  const o = [ours('b.jpg', 750, [100, 1012, 300, 200], 'B'), ours('a.jpg', 2000, [100, 1012, 300, 200], 'A'), ours('d.jpg', 0, [900, 1012, 300, 200], 'D')]; assert.deepEqual(names(tooFewPixels(l, o, 1440)), ['/b.jpg']);
});
check('one line per photo with all its widths, also where it stands twice', () => {
  const s = (src, px = 750, n = 1) => ({ n, src: `https://live.test${src}`, ours: `https://h.test/media_1${src}?width=${px}&format=webply`, shown: 300, live: 2400, px }); const w = { 360: { pictures: { soft: [s('/a.jpg')] } }, 768: { pictures: { soft: [s('/a.jpg', 1200), s('/a.jpg', 1200)] } }, 1440: { pass: true } };
  assert.deepEqual(pictureRepairs(w), ['photo /a.jpg: ours has 750 to 1200 px, the live page\'s 2400 (at 360, 768). Ask for 1200 at 360, 2000 at 768 (SKILL.md): /media_1/a.jpg']); assert.deepEqual(pictureRepairs({ 360: { pass: false } }), []); assert.deepEqual(pictureRepairs(), []);
});
check('the first large picture of a page follows the same rule: from 750 px on a phone it is named, from 1200 not', () => {
  const box = [15, 700, 330, 220]; const at = (px) => names(tooFewPixels([live('/hero.jpg', '3000x2000', box)], [ours('hero.jpg', px, box)], 360)); assert.deepEqual([at(750), at(1200), at(2000)], [['/hero.jpg'], [], []]);
  const p = live('/hero.jpg', '3000x2000', box); assert.deepEqual([750, 1200, 2000].map((px) => !!otherCopy(p, ours('hero.jpg', px, box), 360)), [true, false, false], 'nor is another copy the cause'); assert.equal(!!otherCopy(p, ours('hero.jpg', 1200, box), 1440), true);
});
check('how wide the file is that the live page loaded: from the srcset, whichever way it says it, else from the address; without a srcset the browser is right', () => {
  const set = '/i/a-768x512.png 768w, /i/a.png 1600w'; assert.equal(fileWidth('a-768x512.png', [set], '700x467'), 768); assert.equal(fileWidth('a.png', [null, set], '700x467'), 1600); assert.equal(fileWidth('a@2x.png', ['/a.png 1x, /a@2x.png 2x'], '400x300'), 800);
  assert.equal(fileWidth('a-1024x683.png', [set], '700x467'), 1024, 'the record cut the long srcset'); assert.equal(fileWidth('b.png', [set], '700x467'), null); assert.equal(fileWidth('a.png', [], '700x467'), null);
  const page = (srcset) => livePictures({ elements: { rows: [[0, -1, -1, 'img', 0, 900, 700, 467, 1]] }, nodes: { 0: { nat: '700x467' } }, dom: ['img', { src: '/i/a.png', srcset, sizes: '700px' }, 0], probes: { visualDiff: [{ metrics: { images: [{ src: 'a-768x512.png', natural: '700x467', rendered: '700x467' }] } }] } })[0];
  assert.equal(page('https://cdn.test/w/a-768x512.png 768w, https://cdn.test/w/a.png 900w').copy, 'https://cdn.test/w/a-768x512.png', 'the address of the copy that was loaded, from the list'); assert.equal(page('/i/a.png 900w').copy, '/i/a-768x512.png', 'the list was cut: beside the file itself');
  assert.deepEqual([page(set).px, page(set).sizes], [768, '700px']); assert.equal(page('/i/other.png 900w').px, 768, 'its address says it'); assert.equal(livePictures({ elements: { rows: [[0, -1, -1, 'img', 0, 900, 700, 467, 1]] }, nodes: { 0: { nat: '700x467' } }, dom: ['img', { srcset: set }, 0] })[0].px, 0, 'nobody can tell');
});
check('a page that fails for its pixels: pictures drawn from another copy are named in one line, as one cause, with what to ask for. Not: the same copy, a drawing, one nobody can tell, too small a share', () => {
  const at = (n) => [370, 1000 + n * 600, 700, 480]; const l = [0, 1, 2].map((n) => ({ ...live(`/p${n}.png`, '700x480', at(n), `Step ${n}`), px: 768, sizes: '(max-width: 700px) 100vw, 700px' })); const o = [0, 1, 2].map((n) => ours(`p${n}.png`, n ? 2000 : 768, at(n), `Step ${n}`)); const page = { width: 1440, height: 6000 };
  const px = { pass: false, pictures: { share: 0.9, area: 0.4 } }; assert.equal(copyHint(l, o, page, px), 'hint: the copies can be one cause: 2 pictures are drawn from a file of another width than on the live page, and every edge in them differs. The first, "Step 1" at y 1600: 768 px wide there, 2000 here, in a place of 700 px. Ask for the live page\'s width in each window (SKILL.md), here 768');
  assert.equal(copyHint(l, l.map((p) => ({ ...p, px: 768 })), page, px), null); assert.equal(copyHint(l.map((p) => ({ ...p, px: 0 })), o, page, px), null); assert.equal(copyHint(l, o, { width: 1440, height: 60000 }, px), null); assert.equal(copyHint([live('/map.svg', '1200x800', at(1))], [ours('map.svg', 300, at(1))], page, px), null);
  assert.equal(copyHint([live('/big.jpg', '4000x3000', at(1))], [ours('big.jpg', 2000, at(1))], page, px), null, 'the platform has no wider one'); assert.equal(copyHint(), null);
  const few = { pass: false, pictures: { share: 0.3, area: 0.4 } }; const spot = (y) => ({ ...few, spots: [{ x: 400, y, w: 16, h: 16 }] }); assert.equal(copyHint(l, o, page, few), null, 'the difference lies elsewhere'); assert.equal(copyHint(l, o, page, { ...px, pass: true }), null); assert.equal(copyHint(l, o, page, spot(1500)), null, 'a spot beside them'); assert.match(copyHint(l, o, { width: 1440, height: 4000 }, spot(2300)), /a picture is drawn .* The first, "Step 2" at y 2200/);
});
check('the copy the browser takes: the first <source> that holds, of its list the narrowest that fills the place. What cannot be worked out is not guessed', () => {
  assert.deepEqual(offered('/a?w=750 750w, /a?w=400 400w, /a 2x'), [400, 750]); assert.equal(reckoned('(max-width: 600px) 100vw, 312px', 360, 9), 360); assert.equal(reckoned('(max-width: 600px) 100vw, 312px', 1440, 9), 312); assert.equal(reckoned('(min-width: 900px) calc(50vw - 8px), 100vw', 1440, 9), null); assert.equal(reckoned('auto', 1440, 9), 9); assert.equal(reckoned(undefined, 768, 9), 768);
  assert.equal(holds({ media: '(min-width: 48em)' }, 768), true); assert.equal(holds({ media: 'screen and (min-width: 500px) and (max-width: 700px)' }, 768), false); assert.equal(holds({ media: '(orientation: portrait)' }, 768), null); assert.equal(holds({ type: 'image/jxl' }, 768), false);
  const of = (width, ...sources) => livePictures({ width, elements: { rows: [[2, -1, -1, 'picture', 0, 0, 300, 200, 1], [1, 0, -1, 'img', 0, 0, 300, 200, 1]] }, nodes: { 1: { nat: '300x200', of: 'cover' } }, dom: ['picture', {}, 0, ...sources.map((a) => ['source', a, -1]), ['img', { src: '/a.jpg', style: 'object-position: 45% 50%' }, 1]] })[0]; const list = '/a?w=400 400w, /a?w=750 750w, /a?w=1000 1000w';
  const p = of(1440, { media: '(max-width: 600px)', srcset: '/s?w=200 200w' }, { srcset: list, sizes: '(max-width: 600px) 100vw, 500px' }); assert.deepEqual([p.px, p.all, p.sizes, p.at, p.fit], [750, [400, 750, 1000], '(max-width: 600px) 100vw, 500px', '45% 50%', 'cover']); assert.equal(of(2560, { srcset: list }).px, 1000, 'none is wide enough: the widest');
  assert.equal(of(1440, { media: '(orientation: portrait)', srcset: list }).px, 0); assert.equal(of(1440, { srcset: '/one.jpg 1x, /two.jpg 2x' }).px, undefined, 'its own size is the browser\'s word'); assert.equal(of(1440, { srcset: '/a?width=505&dpr=1 1x,/a?width=505&dpr=2 2x,/a?wid' }).px, 505);
});
check('a page that fails mostly inside its pictures, half of them a part of a pixel higher or lower: said with its numbers. Not: another cause, the live heights, a page far above the limit, one that passes', () => {
  const at = (n, h) => [34, 1000 + n * 600, 700, h]; const l = [0, 1, 2, 3, 4, 5].map((n) => live(`/p${n}.png`, '700x480', at(n, 531.44), `Step ${n}`)); const o = l.map((p, n) => ours(p.src, 768, at(n, n < 4 ? 531.44 + (n + 1) / 8 : 531.44), p.alt)); const px = { pass: false, pct: 9, threshold: 1, aligned: { used: true, pct: 1.3 }, pictures: { share: 0.93, area: 0.41 } };
  assert.equal(heightHint(px, l, o), 'hint: 93 % of what differs lies inside pictures, which cover 41 % of the page, and 4 of 6 pictures are up to 0.5 px higher or lower than on the live page: probably the cause, for every edge in them is then drawn elsewhere. The most, "Step 3" at y 2800: 531.44 px high there, 531.94 here. Look for the one rule that gives the picture and its frame their height');
  for (const other of [{ pictures: { share: 0.45, area: 0.2 } }, { pictures: { share: 0.6, area: 0.5 } }, { pictures: null }, { pass: true }, { aligned: { used: false } }]) assert.equal(heightHint({ ...px, ...other }, l, o), null, JSON.stringify(other));
  assert.deepEqual(heights(l, o), { same: 2, of: 6 }); assert.deepEqual(heights(l, o.map((p) => ({ ...p, alt: p.alt.toUpperCase(), box: [p.box[0], 9000, ...p.box.slice(2)] }))), { same: 2, of: 6 }, 'wherever they stand'); assert.deepEqual(heights([live('/x.png', '700x480', at(0, 9))], o), { same: 0, of: 0 }, 'without a name nobody can tell');
  assert.equal(heightHint(px, l, l), null); assert.equal(heightHint(px, l, o.map((p, n) => (n < 2 ? p : { ...p, box: l[n].box }))), null); assert.equal(heightHint(null), null);
});
console.log(failed ? `\npicture-size: ${failed} check(s) failed` : '\npicture-size: all checks passed'); process.exitCode = failed ? 1 : 0;
