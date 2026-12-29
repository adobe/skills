#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** Which photos of ours came smaller than the live page's, and look it. No browser.   node test/picture-size.test.mjs */
import assert from 'node:assert/strict';
import { isLarge, livePictures, looksSoft, pictureRepairs, tooFewPixels } from '../picture-size.mjs';

let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
const live = (src, nat, box, alt = '') => ({ src, nat, box, alt }); const ours = (src, px, box, alt = '') => ({ src: `https://h.test/${src}?width=750`, px, box, alt });
const HERO = live('/hero.jpg', '3000x1500', [0, 80, 1440, 600]); const names = (r) => r.soft.map((s) => s.src);

check('soft = a third of its own width or smaller, from 100 px on; large = over half the window, near the top', () => {
  assert.equal(looksSoft(live('', '900x600', [0, 0, 300, 200])), true); assert.equal(looksSoft(live('', '899x600', [0, 0, 300, 200])), false); assert.equal(looksSoft(live('', '900x900', [0, 0, 99, 99])), false); assert.equal(looksSoft(live('', undefined, [0, 0, 300, 200])), false);
  assert.equal(isLarge(HERO, 1440), true); assert.equal(isLarge(live('', '9x9', [0, 900, 1440, 600]), 1440), false); assert.equal(isLarge(live('', '9x9', [0, 0, 720, 600]), 1440), false);
});
check('a frozen page gives its pictures in page order, with address and box', () => {
  const rows = [[2, -1, -1, 'body', 0, 0, 1440, 900, 1], [1, 0, -1, 'img', 10, 20, 300, 200, 1], [2, 0, -1, 'img', 10, 420, 300, 200, 1]];
  assert.deepEqual(livePictures({ elements: { rows }, nodes: { 0: { own: 'x' }, 1: { nat: '900x600', ia: 'A' }, 2: { nat: '600x400' } }, dom: ['body', {}, 0, 'x', ['img', { src: '/a.jpg' }, 1], ['img', { srcset: '/b.jpg 1x' }, 2]] }), [live('/a.jpg', '900x600', [10, 20, 300, 200], 'A'), live('/b.jpg', '600x400', [10, 420, 300, 200])]);
  assert.deepEqual(livePictures({}), []);
});
check('named: fewer pixels than live and fewer than 2000. Not: the first large one, one as good as live, one at 2000, a small sign, a drawing', () => {
  const at = (n) => [100, 900 + n * 300, 300, 200]; const l = [HERO, live('/soft.jpg', '2400x1600', at(0)), live('/same.jpg', '1000x700', at(1)), live('/full.jpg', '4000x3000', at(2)), live('/face.jpg', '1000x1000', [100, 2000, 60, 60]), live('/map.svg', '1200x800', at(4)), live('/near.jpg', '800x600', at(5))];
  const o = [ours('hero.jpg', 750, HERO.box), ours('soft.jpg', 750, at(0)), ours('same.jpg', 1000, at(1)), ours('full.jpg', 2000, at(2)), ours('face.jpg', 100, [100, 2000, 60, 60]), ours('map.svg', 300, at(4)), ours('near.jpg', 750, at(5))];
  const r = tooFewPixels(l, o, 1440); assert.deepEqual(r.first, { src: '/hero.jpg', n: 1 }); assert.deepEqual(r.soft, [{ src: '/soft.jpg', n: 1, ours: 'https://h.test/soft.jpg?width=750', shown: 300, live: 2400, px: 750 }]);
});
check('the same photo: place across and width, then the name, then the height; one that is not there or never came is no finding', () => {
  const l = [HERO, live('/a.jpg', '2400x1600', [100, 1000, 300, 200], 'A'), live('/b.jpg', '2400x1600', [100, 1000, 300, 200], 'B'), live('/c.jpg', '2400x1600', [500, 1000, 300, 200], 'C'), live('/d.jpg', '2400x1600', [900, 1000, 300, 200], 'D')];
  const o = [ours('b.jpg', 750, [100, 1012, 300, 200], 'B'), ours('a.jpg', 2000, [100, 1012, 300, 200], 'A'), ours('d.jpg', 0, [900, 1012, 300, 200], 'D')]; assert.deepEqual(names(tooFewPixels(l, o, 1440)), ['/b.jpg']);
});
check('one line per photo with all its widths, also where it stands twice; what is the first large picture at one width is left alone at the others', () => {
  const s = (src, px = 750, n = 1) => ({ n, src: `https://live.test${src}`, ours: `https://h.test/media_1${src}?width=${px}&format=webply`, shown: 300, live: 2400, px }); const w = { 360: { pictures: { first: { src: 'https://live.test/hero.jpg', n: 1 }, soft: [s('/a.jpg')] } }, 768: { pictures: { first: null, soft: [s('/hero.jpg'), s('/a.jpg', 1200), s('/a.jpg', 1200)] } }, 1440: { pass: true } };
  assert.deepEqual(pictureRepairs(w), ['photo /a.jpg: ours has 750 to 1200 px, the live page\'s 2400 (at 360, 768). Ask for 2000 (SKILL.md): /media_1/a.jpg']); assert.deepEqual(pictureRepairs({ 360: { pass: false } }), []); assert.deepEqual(pictureRepairs(), []);
});
check('the first large picture used once more as a card: the card is named', () => {
  const card = [100, 1200, 300, 200]; const l = [HERO, { ...HERO, box: card }]; const r = tooFewPixels(l, [ours('hero.jpg', 750, HERO.box), ours('hero.jpg', 750, card)], 1440); assert.deepEqual(r.soft.map((x) => x.n), [2]); assert.equal(pictureRepairs({ 1440: { pictures: r } }).length, 1);
});
console.log(failed ? `\npicture-size: ${failed} check(s) failed` : '\npicture-size: all checks passed'); process.exitCode = failed ? 1 : 0;
