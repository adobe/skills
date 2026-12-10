#!/usr/bin/env node
// skills/reskin/scripts/test/parity-layout.test.mjs — the parity gate's donor-aware layout verdict over hand-made
// source-spec compare records: missing / extra / reordered bands, band height, columns at 1440 and 360, image size /
// icon / side / missing, large text, band tone, page and header height; carousel and accordion bands are n/a for
// height; an image-only band is still judged. Run: node <this file>.
import assert from 'node:assert/strict';
import { RULES, columns, bodySize, luminance, judgeLayout } from '../parity/layout.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const sec = (i, o = {}) => ({ i, region: 'main', y: i * 1000, h: 400, background: 'rgba(0, 0, 0, 0)', paddingTop: 0, paddingBottom: 0, firstText: `Band ${i}`, ...o });
const txt = (section, o = {}) => ({ section, region: 'main', kind: 'text', tag: 'p', text: 'Body copy', x: 0, y: section * 1000 + 10, w: 600, h: 24, fontSize: 16, fontWeight: '400', lines: 1, ...o });
const img = (section, o = {}) => ({ section, region: 'main', kind: 'image', tag: 'img', text: '', x: 0, y: section * 1000 + 50, w: 600, h: 400, src: 'https://x/a.jpg', ...o });
const row = (l, b, o = {}) => ({ live: l, build: b, status: !b ? 'missing' : (!l ? 'extra' : 'ok'), dy: 0, dh: l && b ? b.h - l.h : 0, ...o });
const pair = (l, b) => ({ section: l.section, live: l, build: b, how: 'text', status: 'ok' });
// one paired band; liveNodes / buildNodes all paired in order, plus optional unpaired ones
const cmpOf = ({ width = 1440, rows, pairs = [], missing = [], extra = [], page } = {}) => {
  const liveSections = rows.map((r) => r.live).filter(Boolean);
  const buildSections = rows.map((r) => r.build).filter(Boolean);
  const h = (s) => s.reduce((a, x) => a + x.h, 0);
  return { width, sections: rows, nodes: pairs, missing, extra, liveSections, buildSections, page: page || { live: h(liveSections), build: h(buildSections) } };
};
const only = (res, check) => res.findings.filter((f) => f.check === check);

// ---- helpers -------------------------------------------------------------------------------------------------
await check('luminance: transparent / none → null, white → 1, black → 0', () => {
  assert.equal(luminance('rgba(0,0,0,0)'), null);
  assert.equal(luminance('none'), null);
  assert.equal(luminance('rgb(255,255,255)'), 1);
  assert.equal(luminance('rgb(0, 0, 0)'), 0);
});
await check('columns: three 400px blocks side by side → 3; stacked → 1', () => {
  const across = [0, 460, 920].map((x) => txt(0, { x, w: 400, y: 10 }));
  assert.equal(columns(across, 1440), 3);
  const stacked = [10, 60, 110].map((y) => txt(0, { x: 0, w: 400, y }));
  assert.equal(columns(stacked, 1440), 1);
});
await check('columns: two blocks 16px apart are one column; 40px apart are two', () => {
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 416, w: 400 })], 1440), 1);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 440, w: 400 })], 1440), 2);
});
await check('columns: controls and narrow nodes do not count', () => {
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 500, w: 90, kind: 'control', tag: 'a' })], 1440), 1);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 500, w: 100 })], 1440), 1);
});
await check('bodySize: median p / li size', () => {
  assert.equal(bodySize([txt(0, { fontSize: 16 }), txt(0, { fontSize: 18, tag: 'li' }), txt(0, { fontSize: 16 }), txt(0, { tag: 'h2', fontSize: 40 })]), 16);
});

// ---- sections ------------------------------------------------------------------------------------------------
await check('layout: missing-section fails', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0)), row(sec(1), null)] }), { width: 1440 });
  assert.equal(r.pass, false); assert.equal(only(r, 'missing-section').length, 1);
  assert.equal(only(r, 'missing-section')[0].firstText, 'Band 1');
});
await check('layout: images addressed by query (/_next/image?url=…) stay distinct; only width/format params are dropped', () => {
  const r = judgeLayout(cmpOf({ width: 360, rows: [row(sec(0), sec(0))], missing: [img(0, { src: 'https://x/_next/image?url=%2Fa.jpg&w=640' })], extra: [img(0, { src: 'https://x/_next/image?url=%2Fb.jpg&w=640' })] }), { width: 360 });
  assert.equal(only(r, 'missing-image').length, 1);
  const ashx = judgeLayout(cmpOf({ width: 360, rows: [row(sec(0), sec(0))], missing: [img(0, { src: 'https://x/getimage.ashx?id=1' })], extra: [img(0, { src: 'https://x/getimage.ashx?id=2' })] }), { width: 360 });
  assert.equal(only(ashx, 'missing-image').length, 1);
});
await check('layout: a text-less band painted by its own background image or gradient is not empty', () => {
  for (const background of ['rgb(0, 0, 0) image(hero.jpg)', 'linear-gradient(red, blue)']) {
    const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0)), row(sec(1, { h: 500, firstText: '', background }), null)] }), { width: 1440 });
    assert.equal(only(r, 'missing-section').length, 1, background);
  }
});
await check('layout: an unnamed source background image (empty src) counts as rendered when the band renders an image of similar size', () => {
  const hero = img(0, { tag: 'section', bg: true, src: '', w: 1440, h: 410 });
  const ok = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], missing: [hero], extra: [img(0, { w: 1440, h: 500, src: 'https://x/hero.jpg' })] }), { width: 1440 });
  assert.equal(only(ok, 'missing-image').length, 0);
  const tiny = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], missing: [hero], extra: [img(0, { w: 40, h: 40, src: 'https://x/logo.png' })] }), { width: 1440 });
  assert.equal(only(tiny, 'missing-image').length, 1);
});
await check('layout: an empty source band (spacer, anchor: no text, no node) is not a missing-section; one with an image is', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0)), row(sec(1, { h: 70, firstText: '' }), null), row(sec(2), sec(1))] }), { width: 1440 });
  assert.equal(only(r, 'missing-section').length, 0);
  const withImg = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0)), row(sec(1, { h: 300, firstText: '' }), null)], missing: [img(1)] }), { width: 1440 });
  assert.equal(only(withImg, 'missing-section').length, 1);
  const spacerOut = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0)), row(null, sec(1, { h: 40, firstText: '' }))] }), { width: 1440 });
  assert.equal(only(spacerOut, 'extra-section').length, 0);
});
await check('layout: extra-section fails', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0)), row(null, sec(1, { firstText: 'Added' }))] }), { width: 1440 });
  assert.equal(only(r, 'extra-section').length, 1);
});
await check('layout: order fails when bands are rendered out of source order', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(1)), row(sec(1), sec(0))] }), { width: 1440 });
  assert.equal(only(r, 'order').length, 1);
});
await check('layout: header and footer bands are not judged for missing / extra (chrome is)', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { region: 'header' }), null), row(sec(1), sec(1)), row(null, sec(2, { region: 'footer' }))] }), { width: 1440 });
  assert.equal(r.findings.length, 0);
});

// ---- height --------------------------------------------------------------------------------------------------
await check('layout: height passes within rules (300 → 160)', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 300 }), sec(0, { h: 160 }))] }), { width: 1440 });
  assert.equal(only(r, 'height').length, 0);
});
await check('layout: height fails (300 → 140, and 300 → 620)', () => {
  assert.equal(only(judgeLayout(cmpOf({ rows: [row(sec(0, { h: 300 }), sec(0, { h: 140 }))] }), { width: 1440 }), 'height').length, 1);
  assert.equal(only(judgeLayout(cmpOf({ rows: [row(sec(0, { h: 300 }), sec(0, { h: 620 }))] }), { width: 1440 }), 'height').length, 1);
});
await check('layout: a band under minSectionH is not judged for height', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { h: RULES.minSectionH - 1 }), sec(0, { h: 300 }))] }), { width: 1440 });
  assert.equal(only(r, 'height').length, 0);
});
await check('layout: carousel section height is n/a', () => {
  const behaviours = new Map([['Band 0', ['carousel']]]);
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 500 }), sec(0, { h: 1500 }))], page: { live: 500, build: 1500 } }), { width: 1440, behaviours });
  assert.equal(only(r, 'height').length, 0);
  assert.equal(only(r, 'page-height').length, 0, 'a flattened carousel does not fail the page height either');
  assert.match(r.na.map((n) => n.why).join(' '), /carousel flattened/);
});
await check('layout: accordion section height is n/a', () => {
  const behaviours = new Map([['Band 0', ['accordion']]]);
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 300 }), sec(0, { h: 900 }))] }), { width: 1440, behaviours });
  assert.equal(only(r, 'height').length, 0);
  assert.match(r.na.map((n) => n.why).join(' '), /accordion/);
});

// ---- columns -------------------------------------------------------------------------------------------------
const three = (section, xs, y = section * 1000 + 10) => xs.map((x, k) => txt(section, { x, y: typeof y === 'number' ? y : y[k], w: 400, text: `Card ${k}` }));
await check('layout: columns fails at 1440 when a 3-across band renders stacked', () => {
  const live = three(0, [0, 460, 920]); const build = three(0, [0, 0, 0], [10, 60, 110]);
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: live.map((l, k) => pair(l, build[k])) }), { width: 1440 });
  const f = only(r, 'columns');
  assert.equal(f.length, 1); assert.equal(f[0].blocking, true);
  assert.match(f[0].hint, /3-across/);
});
await check('layout: columns passes at 1440 when the render keeps 3 across', () => {
  const live = three(0, [0, 460, 920]); const build = three(0, [40, 500, 960]);
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: live.map((l, k) => pair(l, build[k])) }), { width: 1440 });
  assert.equal(only(r, 'columns').length, 0);
});
await check('layout: columns fails at 360 when the render is more across than the source', () => {
  const live = [txt(0, { x: 0, y: 10, w: 320 }), txt(0, { x: 0, y: 60, w: 320 })];
  const build = [txt(0, { x: 0, y: 10, w: 150 }), txt(0, { x: 180, y: 10, w: 150 })];
  const r = judgeLayout(cmpOf({ width: 360, rows: [row(sec(0), sec(0))], pairs: live.map((l, k) => pair(l, build[k])) }), { width: 360 });
  assert.match(only(r, 'columns')[0].hint, /mobile/);
});

// ---- images --------------------------------------------------------------------------------------------------
await check('layout: image-icon fails (400 → 40)', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: [pair(img(0, { w: 400, h: 300 }), img(0, { w: 40, h: 40 }))] }), { width: 1440 });
  assert.equal(only(r, 'image-icon').length, 1);
});
await check('layout: image-size fails on a 5× area change; passes at 1.5×', () => {
  const big = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: [pair(img(0, { w: 300, h: 200 }), img(0, { w: 750, h: 400 }))] }), { width: 1440 });
  assert.equal(only(big, 'image-size').length, 1);
  const ok = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: [pair(img(0, { w: 600, h: 400 }), img(0, { w: 700, h: 514 }))] }), { width: 1440 });
  assert.equal(only(ok, 'image-size').length, 0);
});
await check('layout: image-side fails when the image moves to the other side of the text', () => {
  const lt = txt(0, { x: 760, w: 600 }); const bt = txt(0, { x: 0, w: 600 });
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: [pair(img(0, { x: 0 }), img(0, { x: 760 })), pair(lt, bt)] }), { width: 1440 });
  assert.equal(only(r, 'image-side').length, 1);
});
await check('layout: image-only band pairs by order and is judged', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { firstText: '' }), sec(0, { firstText: '' }))], pairs: [pair(img(0, { w: 600 }), img(0, { w: 40, h: 40 }))] }), { width: 1440 });
  assert.equal(only(r, 'image-icon').length, 1);
});
await check('layout: missing-image fails for a source image in a rendered band', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], missing: [img(0)] }), { width: 1440 });
  assert.equal(only(r, 'missing-image').length, 1);
});
await check('layout: a missing image rendered as another rendition of the same asset is not missing (cq5dam.web.480 vs web.1200)', () => {
  const asset = 'https://x/content/dam/az/CEOs-Review-1280x528.jpg/jcr:content/renditions/cq5dam.web.';
  const r = judgeLayout(cmpOf({ width: 360, rows: [row(sec(0), sec(1))], missing: [img(0, { src: `${asset}480.CEOs-Review-1280x528.jpg`, bg: true })], extra: [img(1, { src: `${asset}1200.CEOs-Review-1280x528.jpg` })] }), { width: 360 });
  assert.equal(only(r, 'missing-image').length, 0);
  const other = judgeLayout(cmpOf({ width: 360, rows: [row(sec(0), sec(1))], missing: [img(0, { src: 'https://x/a/one.jpg' })], extra: [img(1, { src: 'https://x/b/two.jpg' })] }), { width: 360 });
  assert.equal(only(other, 'missing-image').length, 1);
  const sameName = judgeLayout(cmpOf({ width: 360, rows: [row(sec(0), sec(1))], missing: [img(0, { src: 'https://x/a/hero.jpg?w=480' })], extra: [img(1, { src: 'https://x/a/hero.jpg?w=1200' })] }), { width: 360 });
  assert.equal(only(sameName, 'missing-image').length, 0);
});

// ---- emphasis, tone, page ------------------------------------------------------------------------------------
await check('layout: emphasis fails when a 64px stat renders at body size; passes at 1.3× body', () => {
  const body = [txt(0, { y: 300 }), txt(0, { y: 340 })];
  const stat = txt(0, { text: '90+', fontSize: 64, tag: 'p' });
  const lo = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: [...body.map((b) => pair(b, b)), pair(stat, { ...stat, fontSize: 18 })] }), { width: 1440 });
  assert.equal(only(lo, 'emphasis').length, 1);
  const hi = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], pairs: [...body.map((b) => pair(b, b)), pair(stat, { ...stat, fontSize: 24 })] }), { width: 1440 });
  assert.equal(only(hi, 'emphasis').length, 0);
});
await check('layout: tone fails when a dark band renders light; passes dark → dark and transparent', () => {
  const dark = 'rgb(20, 20, 40)'; const light = 'rgb(250, 250, 250)';
  assert.equal(only(judgeLayout(cmpOf({ rows: [row(sec(0, { background: dark }), sec(0, { background: light }))] }), { width: 1440 }), 'tone').length, 1);
  assert.equal(only(judgeLayout(cmpOf({ rows: [row(sec(0, { background: dark }), sec(0, { background: 'rgb(60,0,80)' }))] }), { width: 1440 }), 'tone').length, 0);
  assert.equal(only(judgeLayout(cmpOf({ rows: [row(sec(0, { background: dark }), sec(0, { background: 'rgba(0,0,0,0)' }))] }), { width: 1440 }), 'tone').length, 0);
});
await check('layout: page-height fails outside pageHRatio', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], page: { live: 4000, build: 7000 } }), { width: 1440 });
  assert.equal(only(r, 'page-height').length, 1);
});
await check('layout: header-height fails when the header wraps (60 → 120)', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { region: 'header', h: 60 }), sec(0, { region: 'header', h: 120 })), row(sec(1), sec(1))] }), { width: 1440 });
  assert.equal(only(r, 'header-height').length, 1);
});
await check('layout: a clean render passes with no findings', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0), sec(0)), row(sec(1), sec(1))] }), { width: 1440 });
  assert.equal(r.pass, true); assert.deepEqual(r.findings, []);
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
