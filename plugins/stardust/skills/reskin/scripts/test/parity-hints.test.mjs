#!/usr/bin/env node
// skills/reskin/scripts/test/parity-hints.test.mjs — parity/hints.mjs: source bands matched to content-model slots in
// order (text prefix either way, an image-only band to the next image-led slot, no match → no hint), and the per-slot
// hints the renderer lays out from: columns and 12-col spans, band tone, background media + min height, display text,
// photo assets. Run: node <this file>.
import assert from 'node:assert/strict';
import { matchSlots, slotHints, normText, textBands } from '../parity/hints.mjs';
import { assetKey } from '../parity/layout.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const slot = (id, text, o = {}) => ({ slot: id, visibleText: text, ordered: [{ kind: 'heading', text }], ...o });
const band = (i, firstText, o = {}) => ({ i, region: 'main', y: i * 1000, h: 400, background: 'rgba(0, 0, 0, 0)', firstText, ...o });
const t = (section, o = {}) => ({ section, region: 'main', kind: 'text', tag: 'p', text: 'Body', x: 0, y: section * 1000 + 10, w: 600, h: 24, fontSize: '16px', ...o });
const im = (section, o = {}) => ({ section, region: 'main', kind: 'image', tag: 'img', text: '', x: 0, y: section * 1000 + 50, w: 400, h: 300, src: 'https://example.com/a.jpg', ...o });
const spec = (sections, nodes) => ({ sections, nodes, page: {} });

await check('matchSlots: in order, prefix either way, a band used once', () => {
  const model = { sections: [slot('s01', 'Rare disease overview and more'), slot('s02', 'Our pipeline')] };
  const m = matchSlots(model, spec([band(0, 'Rare disease'), band(1, 'Our pipeline of medicines today')], []));
  assert.equal(m.get('s01'), 0);
  assert.equal(m.get('s02'), 1);
});

await check('matchSlots: an image-only band goes to the next image-led slot', () => {
  const model = { sections: [slot('s01', 'Intro'), slot('s02', '', { ordered: [{ kind: 'image' }] })] };
  const m = matchSlots(model, spec([band(0, 'Intro'), band(1, '')], []));
  assert.equal(m.get('s02'), 1);
});

await check('matchSlots: an image-led slot goes to the band holding its lead image, past a spacer, whatever text that band opens with', () => {
  const photo = 'https://example.com/content/dam/centre.jpg/jcr:content/renditions/cq5dam.web.1200.centre.jpg';
  const model = { sections: [slot('s01', 'Intro'), slot('s02', '01 Gaithersburg', { ordered: [{ kind: 'image', currentSrc: photo }, { kind: 'text', text: '01' }] })] };
  const nodes = [im(2, { bg: true, src: 'https://example.com/content/dam/centre.jpg/jcr:content/renditions/cq5dam.web.320.centre.jpg', w: 360, h: 488 })];
  const m = matchSlots(model, spec([band(0, 'Intro'), band(1, ''), band(2, 'View all sections')], nodes));
  assert.equal(m.get('s02'), 2, 'the band painting the slot\'s photo, not the spacer before it');
  assert.equal(matchSlots(model, spec([band(0, 'Intro'), band(1, ''), band(2, 'View all sections')], [])).get('s02'), 1, 'without the image evidence the spacer rule holds');
});

await check('slotHints: a region of two rows with the same columns (a zig-zag) places each node on its own line (ln)', () => {
  const model = { sections: [slot('s01', 'About prostate cancer')] };
  const nodes = [t(0, { text: 'About prostate cancer', x: 0, y: 10, w: 560, h: 300 }), im(0, { src: 'https://example.com/a.jpg', x: 620, y: 10, w: 560, h: 300 }),
    im(0, { src: 'https://example.com/b.jpg', x: 0, y: 400, w: 560, h: 300 }), t(0, { text: 'Treatment options', x: 620, y: 400, w: 560, h: 300 })];
  const h = slotHints(model, { 1440: spec([band(0, 'About prostate cancer', { h: 800 })], nodes) }).s01;
  const ln = Object.fromEntries(h.rows.place.map((p) => [p.k, [p.r, p.col, p.ln]]));
  assert.deepEqual(ln[normText('About prostate cancer')], [0, 0, 0]);
  assert.deepEqual(ln[assetKey('https://example.com/a.jpg')], [0, 1, 0]);
  assert.deepEqual(ln[assetKey('https://example.com/b.jpg')], [0, 0, 1]);
  assert.deepEqual(ln[normText('Treatment options')], [0, 1, 1]);
});

await check('matchSlots: an image-led slot whose text starts the next band skips the empty band before it', () => {
  const model = { sections: [slot('s01', 'Intro'), slot('s02', 'A quote beside a headshot', { ordered: [{ kind: 'image' }, { kind: 'paragraph', text: 'A quote beside a headshot' }] })] };
  const m = matchSlots(model, spec([band(0, 'Intro'), band(1, ''), band(2, 'A quote beside a headshot')], []));
  assert.equal(m.get('s02'), 2);
});

await check('matchSlots: a band matching no slot is skipped and gives no hint', () => {
  const model = { sections: [slot('s01', 'Alpha'), slot('s02', 'Beta')] };
  const m = matchSlots(model, spec([band(0, 'Main navigation'), band(1, 'Beta')], []));
  assert.equal(m.has('s01'), false);
  assert.equal(m.get('s02'), 1);
});

await check('matchSlots: order holds — a slot never matches a band before the previous match', () => {
  const model = { sections: [slot('s01', 'Beta'), slot('s02', 'Alpha')] };
  const m = matchSlots(model, spec([band(0, 'Alpha'), band(1, 'Beta')], []));
  assert.equal(m.get('s01'), 1);
  assert.equal(m.has('s02'), false);
});

await check('matchSlots: a slot with no visibleText matches by its stream text', () => {
  const model = { sections: [{ slot: 's01', ordered: [{ kind: 'heading', text: 'Item 1' }, { kind: 'paragraph', children: [{ kind: 'text', text: 'Copy' }] }] }] };
  assert.equal(matchSlots(model, spec([band(0, 'Item 1 Copy')], [])).get('s01'), 0);
});

await check('slotHints: 3 across gives cols 3 and spans [4,4,4]', () => {
  const model = { sections: [slot('s01', 'Three')] };
  const nodes = [0, 480, 960].map((x) => t(0, { x, w: 400 }));
  const h = slotHints(model, { 1440: spec([band(0, 'Three')], nodes), 360: null });
  assert.equal(h.s01.cols[1440], 3);
  assert.deepEqual(h.s01.spans, [4, 4, 4]);
  assert.equal(h.s01.cols[360], undefined);
});

await check('slotHints: widths 800 + 400 give spans [8,4]', () => {
  const model = { sections: [slot('s01', 'Two')] };
  const nodes = [t(0, { x: 0, w: 800 }), t(0, { x: 840, w: 400 })];
  assert.deepEqual(slotHints(model, { 1440: spec([band(0, 'Two')], nodes) }).s01.spans, [8, 4]);
});

await check('slotHints: 5 equal columns give equal spans [2,2,2,2,2]', () => {
  const model = { sections: [slot('s01', 'Five')] };
  const nodes = [0, 280, 560, 840, 1120].map((x) => t(0, { x, w: 250 }));
  assert.deepEqual(slotHints(model, { 1440: spec([band(0, 'Five')], nodes) }).s01.spans, [2, 2, 2, 2, 2]);
});

await check('slotHints: band tone dark / light / null', () => {
  const model = { sections: [slot('s01', 'A'), slot('s02', 'B'), slot('s03', 'C')] };
  const h = slotHints(model, { 1440: spec([band(0, 'A', { background: 'rgb(10, 10, 10)' }), band(1, 'B', { background: 'rgb(250, 250, 250)' }), band(2, 'C', { background: 'rgb(170, 170, 170)' })], []) });
  assert.equal(h.s01.tone, 'dark');
  assert.equal(h.s02.tone, 'light');
  assert.equal(h.s03.tone, null);
});

await check('slotHints: the largest background image of the source band is the slot backdrop (bgSrc)', () => {
  const model = { sections: [slot('s01', 'Ingrid'), slot('s02', 'Plain')] };
  const s1440 = spec([band(0, 'Ingrid', { h: 590 }), band(1, 'Plain')], [
    im(0, { bg: true, w: 1440, h: 590, src: 'https://example.com/portrait.jpg' }), im(0, { bg: true, w: 100, h: 100, src: 'https://example.com/dot.png' })]);
  const h = slotHints(model, { 1440: s1440 });
  assert.equal(h.s01.bgSrc, 'https://example.com/portrait.jpg');
  assert.equal(h.s02.bgSrc, null);
});
await check('slotHints: a phone background image that fills a strip, not the band, is a top image (bgTop)', () => {
  const model = { sections: [slot('s01', 'Ingrid'), slot('s02', 'Hero')] };
  const s360 = spec([band(0, 'Ingrid', { h: 2400 }), band(1, 'Hero', { h: 500 })], [
    im(0, { bg: true, w: 320, h: 147 }), im(1, { bg: true, w: 360, h: 500 })]);
  const h = slotHints(model, { 360: s360 });
  assert.deepEqual(h.s01.bgTop, { w: 320, h: 147 });
  assert.equal(h.s02.bgTop, null);
  // The source may swap the backdrop for a plain image on phones.
  const s360img = spec([band(0, 'Ingrid', { h: 2400 })], [im(0, { w: 320, h: 147 })]);
  assert.deepEqual(slotHints({ sections: [slot('s01', 'Ingrid')] }, { 360: s360img }).s01.bgTop, { w: 320, h: 147 });
});
await check('slotHints: gradient or bg image gives bgMedia and minH per width', () => {
  const model = { sections: [slot('s01', 'Hero'), slot('s02', 'Plain')] };
  const s1440 = spec([band(0, 'Hero', { background: 'gradient', h: 410 }), band(1, 'Plain')], []);
  const s360 = spec([band(0, 'Hero', { h: 300 }), band(1, 'Plain')], [im(0, { bg: true, w: 360 })]);
  const h = slotHints(model, { 1440: s1440, 360: s360 });
  assert.equal(h.s01.bgMedia, true);
  assert.deepEqual(h.s01.minH, { 1440: 410, 360: 300 });
  assert.equal(h.s02.bgMedia, false);
  assert.equal(h.s02.minH, null);
});

await check('slotHints: the space the source leaves above and below a band\'s content, per width, background media aside (inset)', () => {
  const model = { sections: [slot('s01', 'Plain')] };
  const s1440 = spec([band(0, 'Plain', { y: 0, h: 400 })], [t(0, { y: 30, h: 40 }), im(0, { y: 100, h: 200 }), im(0, { bg: true, y: 0, h: 400, w: 1440 })]);
  const s360 = spec([band(0, 'Plain', { y: 0, h: 500 })], [t(0, { y: 0, h: 40 }), t(0, { y: 60, h: 0, text: 'hidden' }), t(0, { y: 100, h: 380 })]);
  assert.deepEqual(slotHints(model, { 1440: s1440, 360: s360 }).s01.inset, { 1440: [30, 100], 360: [0, 20] });
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Plain')], []) }).s01.inset, null);
});

await check('slotHints: large source text is display; photos ≥ 120 wide are media', () => {
  const model = { sections: [slot('s01', 'Stats')] };
  const nodes = [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { text: '180', fontSize: '64px', y: 90 }),
    im(0, { w: 400, src: 'https://example.com/photo.jpg?w=800' }), im(0, { w: 40, src: 'https://example.com/icon.svg' })];
  const h = slotHints(model, { 1440: spec([band(0, 'Stats')], nodes) });
  assert.deepEqual(h.s01.display, [normText('180')]);
  assert.deepEqual(h.s01.media, [assetKey('https://example.com/photo.jpg?w=800')]);
});

await check('slotHints: size is each source heading\'s size over body text, per width', () => {
  const model = { sections: [slot('s01', 'Intro line')] };
  const at = (hPx) => [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { tag: 'h2', text: 'Intro line', fontSize: hPx, y: 90 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Intro line')], at('23px')), 360: spec([band(0, 'Intro line')], at('20px')) });
  assert.deepEqual(h.s01.size, { 1440: { [normText('Intro line')]: 1.44 }, 360: { [normText('Intro line')]: 1.25 } });
});

await check('slotHints: display text keeps its size over body text at each width, even where the phone sets it smaller', () => {
  const model = { sections: [slot('s01', 'Quote')] };
  const at = (qPx) => [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { text: 'Body three', y: 70 }), t(0, { text: 'A long quote', fontSize: qPx, y: 90 }), t(0, { text: 'Lead', fontSize: '20px', y: 140 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Quote')], at('32px')), 360: spec([band(0, 'Quote')], at('20px')) });
  assert.deepEqual(h.s01.display, [normText('A long quote')]);
  assert.deepEqual(h.s01.size, { 1440: { [normText('A long quote')]: 2 }, 360: { [normText('A long quote')]: 1.25 } });
});

await check('slotHints: text the capture marks large keeps its source size even below display size', () => {
  const model = { sections: [slot('s01', 'Quote', { ordered: [{ kind: 'paragraph', text: 'A short quote', emphasis: 'large' }, { kind: 'paragraph', text: 'Lead' }] })] };
  const nodes = [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { text: 'Body three', y: 60 }), t(0, { text: 'Body four', y: 70 }), t(0, { text: 'A short quote', fontSize: '20px', y: 90 }), t(0, { text: 'Lead', fontSize: '20px', y: 140 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Quote')], nodes) });
  assert.deepEqual(h.s01.size, { 1440: { [normText('A short quote')]: 1.25 } });
});

await check('slotHints: text the capture marks small that the source sets at body size or larger is listed notSmall; text it sets small is not', () => {
  const model = { sections: [slot('s01', 'Intro', { ordered: [{ kind: 'paragraph', text: 'An intro', small: true }, { kind: 'paragraph', text: 'Fine print', small: true }] })] };
  const nodes = [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { text: 'Body three', y: 60 }), t(0, { text: 'An intro', fontSize: '18px', y: 90 }), t(0, { text: 'Fine print', fontSize: '12px', y: 140 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Intro')], nodes) });
  assert.deepEqual(h.s01.notSmall, [normText('An intro')]);
  const fine = slotHints({ sections: [slot('s01', 'Intro', { ordered: [{ kind: 'paragraph', text: 'Fine print', small: true }] })] }, { 1440: spec([band(0, 'Intro')], nodes) });
  assert.equal(fine.s01.notSmall, undefined);
});

await check('slotHints: an image the source sets beside its text (beside): side, share, gap and the texts, kept on phones only where the source keeps it', () => {
  const model = { sections: [slot('s01', 'Stories')] };
  const src = 'https://example.com/story.jpg';
  const row = (y) => [im(0, { src, x: 0, y, w: 265, h: 150 }), t(0, { kind: 'control', tag: 'a', text: 'A story', x: 285, y: y + 10, w: 283, h: 60 }), t(0, { kind: 'control', tag: 'a', text: 'Article', x: 285, y: y + 100, w: 40, h: 18 }), t(0, { text: 'Far column', x: 900, y: y + 10, w: 300 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Stories')], row(100)) });
  assert.deepEqual(h.s01.beside, { [assetKey(src)]: { side: 'left', share: 47, gap: 20, texts: [normText('A story'), normText('Article')], sm: false } });
  const stacked = [im(0, { src, x: 0, y: 100, w: 320, h: 200 }), t(0, { kind: 'control', tag: 'a', text: 'A story', x: 0, y: 320, w: 300, h: 40 })];
  const both = slotHints(model, { 360: spec([band(0, 'Stories')], stacked), 1440: spec([band(0, 'Stories')], row(100)) });
  assert.equal(both.s01.beside[assetKey(src)].sm, false);
  const kept = slotHints(model, { 360: spec([band(0, 'Stories')], row(100).slice(0, 3)), 1440: spec([band(0, 'Stories')], row(100)) });
  assert.equal(kept.s01.beside[assetKey(src)].sm, true);
  // A grid of image tiles, each title set on its own image: the next tile's title is on that image, not beside this one.
  const tiles = [im(0, { src, x: 100, y: 100, w: 396, h: 263 }), t(0, { text: 'Tile one', x: 120, y: 300, w: 317, h: 30 }),
    im(0, { src: 'https://example.com/two.jpg', x: 522, y: 100, w: 396, h: 263 }), t(0, { text: 'Tile two', x: 542, y: 300, w: 212, h: 30 })];
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Stories')], tiles) }).s01.beside, null);
});

await check('slotHints: a photo whose card text runs on just below it on a phone is a strip above that text there (stripSm)', () => {
  const model = { sections: [slot('s01', 'Focus')] };
  const a = 'https://example.com/a.jpg'; const b = 'https://example.com/b.jpg';
  // A: title on the photo's foot, body straight under it. B: all its text on the photo; the next text is far below.
  const phone = [im(0, { src: a, x: 20, y: 100, w: 320, h: 178 }), t(0, { text: 'Card A', x: 40, y: 220, w: 280 }), t(0, { text: 'Body A', x: 20, y: 281, w: 320 }),
    im(0, { src: b, x: 20, y: 500, w: 320, h: 300 }), t(0, { text: 'Card B', x: 40, y: 700, w: 280 }), t(0, { text: 'Footnote', x: 20, y: 900, w: 320 })];
  const h = slotHints(model, { 360: spec([band(0, 'Focus', { h: 900 })], phone) });
  assert.deepEqual(h.s01.stripSm, [assetKey(a)]);
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Focus', { h: 900 })], phone) }).s01.stripSm, null);
});
await check('slotHints: images the source sets side by side, same size, form a grid (imgRow: per image, how many share its row, at each width)', () => {
  const model = { sections: [slot('s01', 'Events')] };
  const a = 'https://example.com/a.jpg'; const b = 'https://example.com/b.jpg'; const c = 'https://example.com/c.jpg';
  const grid = [im(0, { src: a, x: 100, y: 100, w: 400, h: 263 }), im(0, { src: b, x: 518, y: 100, w: 400, h: 263, bg: true }),
    im(0, { src: c, x: 100, y: 383, w: 400, h: 263 }), t(0, { text: 'Share price', x: 950, y: 100, w: 300 })];
  const phone = [im(0, { src: a, x: 20, y: 100, w: 320, h: 210 }), im(0, { src: b, x: 20, y: 330, w: 320, h: 210 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Events')], grid), 360: spec([band(0, 'Events')], phone) });
  assert.deepEqual(h.s01.imgRow, { [assetKey(a)]: { 1440: 2, 360: 1 }, [assetKey(b)]: { 1440: 2, 360: 1 }, [assetKey(c)]: { 1440: 1 } });
  // A tile painted as a background counts; a backdrop half the page wide does not.
  const wide = [...grid, im(0, { src: 'https://example.com/bg.jpg', x: 0, y: 0, w: 1440, h: 700, bg: true })];
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Events')], wide) }).s01.imgRow[assetKey('https://example.com/bg.jpg')], undefined);
  // A wide image beside a small one is not a grid.
  const odd = [im(0, { src: a, x: 100, y: 100, w: 800, h: 263 }), im(0, { src: b, x: 918, y: 100, w: 300, h: 263 })];
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Events')], odd) }).s01.imgRow, null);
});

await check('slotHints: text the source shows on phones but hides at desktop (a panel that slides up on hover) is revealed text', () => {
  const model = { sections: [slot('s01', 'Focus')] };
  const desc = 'We are working to eliminate COPD as a leading cause of death';
  const desk = [t(0, { text: 'Focus' }), t(0, { text: 'COPD', y: 60 })];
  const phone = [t(0, { text: 'Focus' }), t(0, { text: 'COPD', y: 60 }), t(0, { text: desc, y: 100 }), t(0, { text: 'Short', y: 160 })];
  assert.deepEqual(slotHints(model, { 1440: spec([band(0, 'Focus')], desk), 360: spec([band(0, 'Focus')], phone) }).s01.reveal, [normText(desc)]);
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Focus')], phone), 360: spec([band(0, 'Focus')], phone) }).s01.reveal, null);
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Focus')], desk) }).s01.reveal, null);
});

await check('slotHints: text the source shows at desktop but hides on phones (articles past the first) is wide-only, by its count', () => {
  const model = { sections: [slot('s01', 'Articles')] };
  const card = (x, k) => [t(0, { text: 'Press release', x }), t(0, { kind: 'control', tag: 'a', text: `Story ${k}`, x, y: 40 }), t(0, { text: `${k} May`, x, y: 90 })];
  const desk = [t(0, { text: 'Articles' }), ...card(100, 'one'), ...card(500, 'two'), t(0, { kind: 'control', tag: 'a', text: 'More', y: 200 })];
  const phone = [t(0, { text: 'Articles' }), ...card(20, 'one'), t(0, { kind: 'control', tag: 'a', text: 'More', y: 200 })];
  assert.deepEqual(slotHints(model, { 1440: spec([band(0, 'Articles')], desk), 360: spec([band(0, 'Articles')], phone) }).s01.wide,
    { [normText('Press release')]: 1, [normText('Story two')]: 1, [normText('two May')]: 1 });
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Articles')], desk), 360: spec([band(0, 'Articles')], desk) }).s01.wide, null);
  assert.equal(slotHints(model, { 1440: spec([band(0, 'Articles')], desk) }).s01.wide, null);
});

await check('slotHints: a link the capture marks large keeps its source size (the source measures it as a control)', () => {
  const model = { sections: [slot('s01', 'Stories', { ordered: [{ kind: 'paragraph', text: 'A story title', emphasis: 'large' }] })] };
  const nodes = [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { kind: 'control', tag: 'a', text: 'A story title', fontSize: '23px', y: 90 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Stories')], nodes) });
  assert.equal(h.s01.size?.[1440]?.[normText('A story title')], 1.44);
});

await check('slotHints: a large heading keeps its own size where a small link above it has the same text', () => {
  const model = { sections: [slot('s01', 'Topic')] };
  const nodes = [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { tag: 'a', text: 'Topic', y: 70 }), t(0, { tag: 'h2', text: 'Topic', fontSize: '32px', y: 200 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Topic')], nodes) });
  assert.deepEqual(h.s01.size, { 1440: { [normText('Topic')]: 2 } });
});

await check('slotHints: two headings with the same text and different sizes each keep their size under their level', () => {
  const model = { sections: [slot('s01', 'Topic')] };
  const nodes = [t(0, { text: 'Body one' }), t(0, { text: 'Body two', y: 50 }), t(0, { tag: 'h2', text: 'Topic', fontSize: '32px', y: 70 }), t(0, { tag: 'h3', text: 'Topic', fontSize: '20px', y: 200 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Topic')], nodes) });
  assert.equal(h.s01.size[1440][`<h2>${normText('Topic')}`], 2);
  assert.equal(h.s01.size[1440][`<h3>${normText('Topic')}`], 1.25);
});

await check('slotHints: measure is the share of the page\'s text width a single centred column of text takes at 1440; full-width or off-centre text gives none', () => {
  const model = { sections: [slot('s01', 'The key quote'), slot('s02', 'Wide text'), slot('s03', 'Left text')] };
  const nodes = [t(0, { text: 'The key quote', x: 311, w: 818 }), t(0, { text: 'Davide', x: 311, y: 120, w: 818 }),
    t(1, { text: 'Wide text', x: 100, w: 1240 }), t(2, { text: 'Left text', x: 100, w: 818 })];
  const h = slotHints(model, { 1440: spec([band(0, 'The key quote'), band(1, 'Wide text'), band(2, 'Left text')], nodes) });
  assert.equal(h.s01.measure, '66%');
  assert.equal(h.s02.measure, null);
  assert.equal(h.s03.measure, null);
});

await check('slotHints: a column centred in the viewport keeps its measure when a hero\'s text runs further left than the rest of the page', () => {
  const model = { sections: [slot('s01', 'Hero title'), slot('s02', 'The key quote')] };
  const nodes = [t(0, { text: 'Hero title', x: 20, w: 387 }), t(0, { text: 'Hero body', x: 100, y: 60, w: 1240 }), t(1, { text: 'The key quote', x: 311, w: 818 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Hero title'), band(1, 'The key quote')], nodes) });
  assert.equal(h.s02.measure, '62%');
});

await check('slotHints: ctaRow when the source sets two or more buttons side by side at 1440', () => {
  const model = { sections: [slot('s01', 'Learn more one'), slot('s02', 'Stacked one')] };
  const ctl = (section, text, x, y) => ({ ...t(section, { text, x, y: section * 1000 + y, w: 290, h: 72 }), kind: 'control', tag: 'a' });
  const nodes = [ctl(0, 'Learn more one', 100, 10), ctl(0, 'Learn more two', 417, 10), ctl(0, 'Learn more three', 733, 10),
    ctl(1, 'Stacked one', 100, 10), ctl(1, 'Stacked two', 100, 100)];
  const h = slotHints(model, { 1440: spec([band(0, 'Learn more one'), band(1, 'Stacked one')], nodes) });
  assert.equal(h.s01.ctaRow, true);
  assert.equal(h.s02.ctaRow, false);
});

await check('slotHints: ctaFloor when the source lines up the buttons of cards in a row whose text runs to different lengths', () => {
  const model = { sections: [slot('s01', 'Floored card'), slot('s02', 'Loose card')] };
  const ctl = (section, text, x, y) => ({ ...t(section, { text, x, y: section * 1000 + y, w: 246, h: 48 }), kind: 'control', tag: 'a' });
  const card = (section, k, textH, ctaY) => [t(section, { text: k ? `Card ${k}` : (section ? 'Loose card' : 'Floored card'), tag: 'h3', x: 100 + 320 * k, w: 290, h: 44 }),
    t(section, { text: `Body ${k}`, x: 100 + 320 * k, y: section * 1000 + 64, w: 290, h: textH }), ctl(section, `Learn more ${k}`, 100 + 320 * k, ctaY)];
  const nodes = [...card(0, 0, 160, 240), ...card(0, 1, 100, 240), ...card(0, 2, 160, 237),
    ...card(1, 0, 160, 240), ...card(1, 1, 100, 180), ...card(1, 2, 160, 240)];
  const h = slotHints(model, { 1440: spec([band(0, 'Floored card'), band(1, 'Loose card')], nodes) });
  assert.equal(h.s01.ctaFloor, true);
  assert.equal(h.s02.ctaFloor, false);
});

await check('slotHints: place puts each source node in its 1440 column, full width as -1; gap is the narrowest gutter; one column gives no place', () => {
  const model = { sections: [slot('s01', 'Intro'), slot('s02', 'Solo')] };
  const nodes = [t(0, { text: 'Intro heading across', x: 100, w: 1240 }), t(0, { text: 'Jump to section:', x: 100, y: 100, w: 290 }),
    t(0, { text: 'Overview', tag: 'li', x: 100, y: 130, w: 290 }), t(0, { text: 'Cardiovascular disease is', x: 522, y: 100, w: 818 }),
    im(0, { x: 522, y: 200, w: 818, src: 'https://example.com/b.jpg?w=900' }), t(1, { text: 'Solo' })];
  const h = slotHints(model, { 1440: spec([band(0, 'Intro'), band(1, 'Solo')], nodes) });
  assert.deepEqual(h.s01.place.map(({ y, b, ...p }) => p), [
    { k: normText('Intro heading across'), col: -1 }, { k: normText('Jump to section:'), col: 0 }, { k: normText('Overview'), col: 0 },
    { k: normText('Cardiovascular disease is'), col: 1 }, { k: assetKey('https://example.com/b.jpg?w=900'), col: 1 }]);
  assert.deepEqual(h.s01.spans, [3, 9]);
  assert.equal(h.s01.gap, 132);
  assert.equal(h.s02.place, null);
  assert.equal(h.s02.gap, null);
});

await check('slotHints: place records links too, and marks headings and links, so a link and a heading sharing text keep their own columns', () => {
  const model = { sections: [slot('s01', 'Jump')] };
  const nodes = [t(0, { text: 'Jump', tag: 'h3', x: 100, w: 396 }), t(0, { text: 'Gastric cancer today', tag: 'h3', x: 522, w: 818 }),
    { ...t(0, { text: 'Gastric cancer today', x: 130, y: 60, w: 366 }), kind: 'control', tag: 'a' }];
  assert.deepEqual(slotHints(model, { 1440: spec([band(0, 'Jump')], nodes) }).s01.place.map(({ y, b, ...p }) => p), [
    { k: normText('Jump'), col: 0, h: true }, { k: normText('Gastric cancer today'), col: 1, h: true }, { k: normText('Gastric cancer today'), col: 0, c: true }]);
});

await check('slotHints: place records each source node\'s top and bottom, so a row the source starts lower is told apart', () => {
  const model = { sections: [slot('s01', 'Left')] };
  const nodes = [t(0, { text: 'Left', x: 100, y: 10, w: 500, h: 24 }), im(0, { x: 700, y: 10, w: 500, h: 300 }), t(0, { text: 'Next', x: 100, y: 420, w: 500, h: 24 })];
  assert.deepEqual(slotHints(model, { 1440: spec([band(0, 'Left')], nodes) }).s01.place.map(({ y, b }) => [y, b]), [[10, 34], [10, 310], [420, 444]]);
});

await check('slotHints: rows keeps a row of fewer cells, each inside one column of the row above (buttons under some cards), in that region', () => {
  const model = { sections: [slot('s01', 'Cards')] };
  const ctl = (o) => ({ ...t(0, o), kind: 'control', tag: 'a' });
  const xs = [100, 522, 944];
  const nodes = [t(0, { text: 'Cards', tag: 'h2', x: 100, y: 0, w: 1240, h: 30 }),
    ...xs.flatMap((x, j) => [im(0, { x, y: 100, w: 396, h: 200, src: `https://example.com/${j}.jpg` }), t(0, { text: `Title ${j}`, tag: 'h3', x: x + 20, y: 320, w: 356, h: 30 })]),
    ctl({ text: 'Examples', x: 180, y: 520, w: 236, h: 48 }), ctl({ text: 'More', x: 1024, y: 520, w: 236, h: 48 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Cards')], nodes) });
  assert.deepEqual(h.s01.rows.shapes, [{ spans: [4, 4, 4], gap: 26 }]);
  assert.deepEqual(h.s01.rows.place.slice(-2).map(({ k, r, col }) => [k, r, col]), [[normText('Examples'), 0, 0], [normText('More'), 0, 2]]);
});

await check('slotHints: rows gives each run of source rows its own columns — a nav beside an intro, then image-beside-text rows on alternating sides — and small text joins the row it sits in', () => {
  const model = { sections: [slot('s01', 'Jump'), slot('s02', 'Solo')] };
  const ctl = (o) => ({ ...t(0, o), kind: 'control', tag: 'a' });
  const nodes = [t(0, { text: 'Jump', tag: 'h3', x: 100, y: 10, w: 396, h: 22 }), t(0, { text: 'Our approach', tag: 'h2', x: 522, y: 20, w: 818, h: 30 }),
    ctl({ text: 'Biomarkers', x: 130, y: 52, w: 366, h: 48 }), t(0, { text: 'At AstraZeneca', x: 522, y: 60, w: 818, h: 140 }),
    t(0, { text: 'Biomarkers', tag: 'h2', x: 100, y: 300, w: 1240, h: 37 }),
    im(0, { x: 100, y: 350, w: 607, h: 336 }), t(0, { text: 'Matching', tag: 'h3', x: 733, y: 360, w: 607, h: 22 }),
    t(0, { text: '01', x: 733, y: 400, w: 40, h: 20 }),
    im(0, { x: 733, y: 800, w: 607, h: 336, src: 'https://example.com/b.jpg' }), t(0, { text: 'Harnessing', tag: 'h3', x: 100, y: 810, w: 607, h: 22 }),
    t(1, { text: 'Solo' })];
  const h = slotHints(model, { 1440: spec([band(0, 'Jump'), band(1, 'Solo')], nodes) });
  assert.deepEqual(h.s01.rows.shapes, [{ spans: [4, 8], gap: 26 }, { spans: [6, 6], gap: 26 }]);
  assert.deepEqual(h.s01.rows.place.map(({ k, r, col }) => [k, r, col]), [
    [normText('Jump'), 0, 0], [normText('Our approach'), 0, 1], [normText('Biomarkers'), 0, 0], [normText('At AstraZeneca'), 0, 1],
    [normText('Biomarkers'), -1, -1], [assetKey('https://example.com/a.jpg'), 1, 0], [normText('Matching'), 1, 1], [normText('01'), 1, 1],
    [assetKey('https://example.com/b.jpg'), 1, 1], [normText('Harnessing'), 1, 0]]);
  assert.deepEqual(h.s01.rows.place.slice(-2).map(({ y, b }) => [y, b]), [[800, 1136], [810, 832]]);
  assert.equal(h.s01.rows.place[4].h, true);
  assert.equal(h.s01.rows.place[2].c, true);
  assert.equal(h.s02.rows, null);
});

await check('slotHints: rows keeps a small node that starts just left of its column\'s wider ones (a price tab above a widget) in that column', () => {
  const model = { sections: [slot('s01', 'Facts')] };
  const ctl = (o) => ({ ...t(0, o), kind: 'control', tag: 'button' });
  const nodes = [im(0, { x: 100, y: 100, w: 396, h: 260 }), im(0, { x: 522, y: 100, w: 396, h: 260, src: 'https://example.com/b.jpg' }),
    ctl({ text: 'London', x: 944, y: 100, w: 81, h: 45 }), t(0, { text: 'Share price', x: 952, y: 160, w: 388, h: 40 }),
    t(0, { text: 'Upcoming events', x: 944, y: 300, w: 115, h: 18 })];
  const h = slotHints(model, { 1440: spec([band(0, 'Facts')], nodes) });
  assert.deepEqual(h.s01.rows.place.filter((p) => p.k !== assetKey('https://example.com/a.jpg') && p.k !== assetKey('https://example.com/b.jpg')).map(({ k, r, col }) => [k, r, col]),
    [[normText('London'), 0, 2], [normText('Share price'), 0, 2], [normText('Upcoming events'), 0, 2]]);
});

await check('slotHints: rows puts an icon set just above a column of a row (an icon over its link) in that column, not full width', () => {
  const model = { sections: [slot('s01', 'Areas')] };
  const ctl = (o) => ({ ...t(0, o), kind: 'control', tag: 'a' });
  const xs = [100, 522, 944];
  const nodes = [t(0, { text: 'Areas', tag: 'h2', x: 100, y: 0, w: 1240, h: 30 }),
    ...xs.flatMap((x, j) => [im(0, { x: x + 148, y: 100, w: 100, h: 100, src: `https://example.com/i${j}.png` }), ctl({ text: `Area ${j}`, x, y: 270, w: 396, h: 52 })]),
    im(0, { x: 248, y: 400, w: 100, h: 100, src: 'https://example.com/far.png' })];
  const h = slotHints(model, { 1440: spec([band(0, 'Areas')], nodes) });
  assert.deepEqual(h.s01.rows.shapes, [{ spans: [4, 4, 4], gap: 26 }]);
  assert.deepEqual(h.s01.rows.place.filter((p) => /\.png/.test(p.k)).map(({ k, r, col }) => [k, r, col]),
    [[assetKey('https://example.com/i0.png'), 0, 0], [assetKey('https://example.com/i1.png'), 0, 1], [assetKey('https://example.com/i2.png'), 0, 2],
      [assetKey('https://example.com/far.png'), -1, -1]]);
});

await check('slotHints: no specs at all gives no hints and does not throw', () => {
  assert.deepEqual(slotHints({ sections: [slot('s01', 'A')] }, { 1440: null, 360: null }), {});
});

// A slot that starts inside the band an earlier slot matched (the source wraps both in one band; dna-damage s04's body
// authored as h3) takes that band's text-level hints only.
const wrapped = () => {
  const model = { sections: [slot('s01', 'What happens in the DNA when cells divide'), slot('s02', 'The DNA damage response protects cells')] };
  const nodes = [
    t(0, { tag: 'h2', text: 'What happens in the DNA when cells divide', fontSize: '36px' }),
    t(0, { tag: 'h3', text: 'The DNA damage response protects cells', fontSize: '20px', y: 300 }),
    ...[0, 1, 2].map((k) => t(0, { text: `Body copy ${k}`, y: 400 + k * 40 })),
    im(0, { bg: true, w: 1440, h: 900, src: 'https://example.com/backdrop.jpg' }),
  ];
  return { model, specs: { 1440: spec([band(0, 'What happens in the DNA when cells divide', { background: 'rgb(0, 30, 60) image()' })], nodes) } };
};
await check('textBands: an unmatched slot whose first text sits in one band gets that band; text in no band or several gives nothing', () => {
  const { model, specs } = wrapped();
  assert.deepEqual([...textBands(model, specs[1440])], [['s02', 0]]);
  const twice = spec([band(0, 'A'), band(1, 'B')], [t(0, { text: 'Same words in two bands' }), t(1, { text: 'Same words in two bands' })]);
  assert.deepEqual([...textBands({ sections: [slot('s01', 'A'), slot('s02', 'Same words in two bands')] }, twice)], []);
  assert.deepEqual([...textBands({ sections: [slot('s01', 'Nowhere at all')] }, spec([band(0, 'Other')], []))], []);
});
await check('slotHints: that slot keeps its heading size and display, never the band\'s backdrop, height, columns or tone', () => {
  const { model, specs } = wrapped();
  const h = slotHints(model, specs).s02;
  assert.equal(h.size[1440][normText('The DNA damage response protects cells')], 1.25);
  assert.ok(h.display.includes(normText('What happens in the DNA when cells divide')));
  assert.deepEqual([h.bgSrc, h.bgMedia, h.minH, h.tone, h.cols, h.place, h.spans], [null, false, null, null, {}, null, null]);
  const own = slotHints(model, specs).s01;
  assert.equal(own.bgSrc, 'https://example.com/backdrop.jpg', 'the band\'s own slot keeps its band-level hints');
});

await check('slotHints: capture tiles the source shows as a tab row at 360 (labels = tile heads, no such control at 1440) get tabsSm; otherwise none', () => {
  const heads = ['Phase I', 'Phase II', 'Phase III'];
  const ordered = heads.flatMap((h) => [{ kind: 'paragraph', text: h }, { kind: 'paragraph', text: `${h} item` }]);
  const model = { sections: [slot('s01', 'Oncology', { ordered: [{ kind: 'heading', text: 'Oncology' }, ...ordered], tiles: [1, 3, 5].map((a) => ({ range: [a, a + 2], row: 0, width: 0.33 })) })] };
  const tab = (x, text, o = {}) => t(0, { kind: 'control', tag: 'a', text, x, y: 70, w: 110, h: 80, ...o });
  const desk = spec([band(0, 'Oncology')], [t(0, { text: 'Oncology', tag: 'h2' }), ...heads.map((h, k) => t(0, { text: h, tag: 'h3', x: k * 400, y: 60, w: 380 }))]);
  const phone = (tabs) => spec([band(0, 'Oncology')], [t(0, { text: 'Oncology', tag: 'h2', w: 320 }), ...tabs, t(0, { text: 'Phase I item', y: 200, w: 300 })]);
  const row = heads.map((h, k) => tab(k * 120, h));
  assert.deepEqual(slotHints(model, { 1440: desk, 360: phone(row) }).s01.tabsSm, heads);
  assert.equal(slotHints(model, { 1440: desk, 360: phone(row.slice(0, 2)) }).s01.tabsSm, undefined, 'a tile with no tab: none');
  assert.equal(slotHints(model, { 1440: desk, 360: phone(row.map((n, k) => ({ ...n, y: 70 + k * 90 }))) }).s01.tabsSm, undefined, 'stacked links, not a tab row: none');
  const deskTabs = spec(desk.sections, [...desk.nodes, ...heads.map((h, k) => tab(k * 200, h, { y: 30 }))]);
  assert.equal(slotHints(model, { 1440: deskTabs, 360: phone(row) }).s01.tabsSm, undefined, 'the same controls at 1440 (a filter bar on both): none');
});

console.log(failed ? `\n${failed} failed` : '\n0 failed');
process.exit(failed ? 1 : 0);
