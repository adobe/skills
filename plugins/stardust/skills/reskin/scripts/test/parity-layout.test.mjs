#!/usr/bin/env node
// skills/reskin/scripts/test/parity-layout.test.mjs — the parity gate's donor-aware layout verdict over hand-made
// source-spec compare records: missing / extra / reordered bands, band height, columns at 1440 and 360, image size /
// icon / side / missing, large text, band tone, page and header height; carousel and accordion bands are n/a for
// height; an image-only band is still judged. Run: node <this file>.
import assert from 'node:assert/strict';
import { RULES, columns, bodySize, luminance, judgeLayout, figmaHeights, assertedBands } from '../parity/layout.mjs';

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
await check('columns: two blocks 8px apart are one column; 16px apart (a donor gutter) are two', () => {
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 408, w: 400 })], 1440), 1);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 416, w: 400 })], 1440), 2);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 440, w: 400 })], 1440), 2);
});
await check('columns: controls and narrow nodes do not count', () => {
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 500, w: 90, kind: 'control', tag: 'a' })], 1440), 1);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 500, w: 100 })], 1440), 1);
});
await check('bodySize: median p / li size', () => {
  assert.equal(bodySize([txt(0, { fontSize: 16 }), txt(0, { fontSize: 18, tag: 'li' }), txt(0, { fontSize: 16 }), txt(0, { tag: 'h2', fontSize: 40 })]), 16);
});
await check('columns: a text link (its box no taller than its lines) counts as text; a padded button link does not', () => {
  const link = { kind: 'control', tag: 'a', role: 'link', x: 500, w: 400, lineHeight: 24 };
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { ...link, h: 42, lines: 2 })], 1440), 2);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { ...link, h: 42, lines: 1 })], 1440), 1);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { ...link, tag: 'button', role: 'button', h: 24, lines: 1 })], 1440), 1);
});
await check('columns: one-line pieces of a line of text (a breadcrumb) under 32px apart, one a link, are one column', () => {
  const crumb = { kind: 'control', tag: 'a', role: 'link', x: 74, w: 100, h: 21, lines: 1, lineHeight: 21 };
  const rest = { x: 198, w: 119, h: 21, lines: 1, tag: 'strong' };
  assert.equal(columns([txt(0, crumb), txt(0, rest)], 360), 1);
  assert.equal(columns([txt(0, crumb), txt(0, { ...rest, x: 210 })], 360), 2);
  assert.equal(columns([txt(0, { ...crumb, kind: 'text', role: undefined, tag: 'p' }), txt(0, rest)], 360), 2);
  assert.equal(columns([txt(0, crumb), txt(0, { ...rest, h: 42, lines: 2 })], 360), 2);
});
await check('bodySize: text under 12px (footnotes) is never body', () => {
  const notes = Array.from({ length: 5 }, () => txt(0, { fontSize: 10 }));
  assert.equal(bodySize([...notes, txt(0, { fontSize: 18 }), txt(0, { fontSize: 18 })]), 18);
  assert.equal(bodySize(notes), 10);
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
await check('layout: a source background with no URL (url(\'\') or a gradient) is not a missing image', () => {
  const hero = img(0, { tag: 'section', bg: true, src: '', w: 1440, h: 410 });
  for (const extra of [[], [img(0, { w: 40, h: 40, src: 'https://x/logo.png' })]]) {
    assert.equal(only(judgeLayout(cmpOf({ rows: [row(sec(0), sec(0))], missing: [hero], extra }), { width: 1440 }), 'missing-image').length, 0);
  }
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
await check('layout: a band whose whole height is within 0.8–1.25× passes though its content height drifts', () => {
  const near = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 200 }), sec(0, { h: 220, paddingTop: 70, paddingBottom: 70 }))] }), { width: 1440 });
  assert.equal(only(near, 'height').length, 0);
  const far = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 200 }), sec(0, { h: 300, paddingTop: 110, paddingBottom: 110 }))] }), { width: 1440 });
  assert.equal(only(far, 'height').length, 1);
});
await check('layout: a band under minSectionH is not judged for height', () => {
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { h: RULES.minSectionH - 1 }), sec(0, { h: 300 }))] }), { width: 1440 });
  assert.equal(only(r, 'height').length, 0);
});
await check('layout: height compares content, not padding — the source spaces bands with spacer rows, the build with padding', () => {
  const padded = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 300 }), sec(0, { h: 680, paddingTop: 40, paddingBottom: 40 }))] }), { width: 1440 });
  assert.equal(only(padded, 'height').length, 0);
  const tall = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 300 }), sec(0, { h: 720, paddingTop: 40, paddingBottom: 40 }))] }), { width: 1440 });
  assert.equal(only(tall, 'height').length, 1);
});
await check('layout: carousel section height is n/a', () => {
  const behaviours = new Map([['Band 0', ['carousel']]]);
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 500 }), sec(0, { h: 1500 }))], page: { live: 500, build: 1500 } }), { width: 1440, behaviours });
  assert.equal(only(r, 'height').length, 0);
  assert.equal(only(r, 'page-height').length, 0, 'a flattened carousel does not fail the page height either');
  assert.match(r.na.map((n) => n.why).join(' '), /carousel slides/);
});
await check('layout: a source carousel or dialog the render does not keep blocks; kept, it passes; unknown render behaviours skip it', () => {
  for (const kind of ['carousel', 'dialog']) {
    const behaviours = new Map([['Band 0', [kind]]]);
    const cmp = cmpOf({ rows: [row(sec(0), sec(0))] });
    const lost = only(judgeLayout(cmp, { width: 1440, behaviours, renderBehaviours: new Map() }), 'behaviour');
    assert.equal(lost.length, 1, kind);
    assert.equal(lost[0].blocking, true);
    assert.equal(lost[0].hint, `source ${kind} not kept: map behaviour "${kind}"`);
    assert.equal(only(judgeLayout(cmp, { width: 1440, behaviours, renderBehaviours: new Map([['Band 0', [kind]]]) }), 'behaviour').length, 0);
    assert.equal(only(judgeLayout(cmp, { width: 1440, behaviours }), 'behaviour').length, 0);
  }
});
await check('layout: a carousel known only from the slot class (carousel-flat) is n/a height, never required kept', () => {
  const behaviours = new Map([['Band 0', ['carousel-flat']]]);
  const r = judgeLayout(cmpOf({ rows: [row(sec(0, { h: 500 }), sec(0, { h: 1500 }))], page: { live: 500, build: 1500 } }), { width: 1440, behaviours, renderBehaviours: new Map() });
  assert.equal(only(r, 'behaviour').length, 0);
  assert.equal(only(r, 'height').length, 0);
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
await check('layout: a source accordion (closed) is n/a for columns at 360', () => {
  const live = [txt(0, { x: 0, y: 10, w: 320 }), txt(0, { x: 0, y: 60, w: 320 })];
  const build = [txt(0, { x: 0, y: 10, w: 150 }), txt(0, { x: 180, y: 10, w: 150 })];
  const behaviours = new Map([['Band 0', ['accordion']]]);
  const r = judgeLayout(cmpOf({ width: 360, rows: [row(sec(0), sec(0))], pairs: live.map((l, k) => pair(l, build[k])) }), { width: 360, behaviours });
  assert.equal(only(r, 'columns').length, 0);
  assert.ok(r.na.some((n) => n.check === 'columns' && /accordion/.test(n.why)));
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

await check('button-line: buttons the source lines up across cards must line up in the render; a source that staggers them holds nothing', () => {
  const btn = (x, y) => txt(1, { kind: 'control', tag: 'a', role: 'link', text: `More ${x}`, x, y, w: 120, h: 44 });
  const band = { rows: [row(sec(1), sec(1))] };
  const lined = [0, 460, 920].map((x) => btn(x, 1300));
  const loose = lineBuild(lined, [1300, 1220, 1300]);
  assert.equal(only(judgeLayout(cmpOf({ ...band, pairs: loose })), 'button-line').length, 1);
  assert.deepEqual(only(judgeLayout(cmpOf({ ...band, pairs: lineBuild(lined, [1302, 1300, 1301]) })), 'button-line'), []);
  const staggered = [0, 460, 920].map((x, i) => btn(x, [1300, 1220, 1300][i]));
  assert.deepEqual(only(judgeLayout(cmpOf({ ...band, pairs: lineBuild(staggered, [1300, 1220, 1300]) })), 'button-line'), []);
  function lineBuild(ls, ys) { return ls.map((l, i) => pair(l, { ...l, y: ys[i] })); }
});
await check('button-line: source text links (a breadcrumb, a link beside a button) are no buttons; padded buttons on the line stay judged', () => {
  const link = (x, text) => txt(1, { kind: 'control', tag: 'a', role: 'link', text, x, y: 1300, w: 120, h: 16, lines: 1, lineHeight: 20 });
  const btn = (x) => txt(1, { kind: 'control', tag: 'a', role: 'link', text: `More ${x}`, x, y: 1300, w: 120, h: 44 });
  const band = { rows: [row(sec(1), sec(1))] };
  const at = (ls, ys) => ls.map((l, i) => pair(l, { ...l, y: ys[i] }));
  const crumb = [link(0, 'Home'), link(160, 'R&D'), link(320, 'Glossary')];
  assert.deepEqual(only(judgeLayout(cmpOf({ ...band, pairs: at(crumb, [1300, 1324, 1348]) })), 'button-line'), [], 'a breadcrumb that wraps is not a card foot');
  assert.deepEqual(only(judgeLayout(cmpOf({ ...band, pairs: at([btn(0), link(460, 'Disease understanding')], [1300, 1360]) })), 'button-line'), [], 'one button beside a text link is no line of buttons');
  assert.equal(only(judgeLayout(cmpOf({ ...band, pairs: at([btn(0), link(200, 'Read'), btn(460)], [1300, 1300, 1380]) })), 'button-line').length, 1, 'the two padded buttons still must line up');
});

// ---- one source band split over several rendered sections (the Figma join: one section per slot) ---------------
// Source band 1 (1200px): a heading and three cards side by side. The render: the heading in section 1, the cards
// in section 2. compare pairs band 1 with section 1 only, so the cards read as missing and section 2 as extra.
const card = (section, x, o = {}) => txt(section, { x, w: 380, y: 1300, text: `Card ${x}`, ...o });
const splitBand = ({ cardsAcross = true, liveSpacer = false } = {}) => {
  const l1 = sec(1, { y: 1000, h: 1200, firstText: 'Heading' });
  const b1 = sec(1, { y: 1000, h: 200, firstText: 'Heading' });
  const b2 = sec(2, { y: 1200, h: 900, firstText: 'Card 0' });
  const head = txt(1, { text: 'Heading', y: 1010, w: 900 });
  const live = [0, 460, 920].map((x) => card(1, x));
  const build = [0, 460, 920].map((x, i) => card(2, cardsAcross ? x : 0, { y: cardsAcross ? 1300 : 1300 + i * 300, text: `Card ${x}` }));
  const rows = [row(l1, b1), ...(liveSpacer ? [row(sec(2, { y: 2200, h: 80, firstText: '' }), null)] : []), row(null, b2)];
  return cmpOf({ rows, pairs: [pair(head, { ...head })], missing: live, extra: build, page: { live: 1200, build: 1100 } });
};
const blocking = (r) => r.findings.filter((f) => f.blocking);
await check('fold: a source band split over sections, the extra sections holding its missing nodes, is judged whole and passes', () => {
  const r = judgeLayout(splitBand());
  assert.deepEqual(r.folded, [{ section: 1, build: [1, 2] }]);
  assert.deepEqual(blocking(r), []);
});
await check('fold: a source spacer between the split sections does not stop the fold', () => {
  const r = judgeLayout(splitBand({ liveSpacer: true }));
  assert.deepEqual(r.folded, [{ section: 1, build: [1, 2] }]);
  assert.deepEqual(blocking(r), []);
});
await check('fold: the folded band is still judged — 3-across source cards rendered stacked fail columns', () => {
  const r = judgeLayout(splitBand({ cardsAcross: false }));
  assert.equal(r.folded.length, 1);
  assert.equal(only(r, 'columns').length, 1);
});
await check('fold: a section mostly of content the source band lacks stays extra-section', () => {
  const cmp = splitBand();
  const own = [0, 1, 2, 3].map((i) => txt(3, { text: `New ${i}`, y: 2200 + i * 40 }));
  const r = judgeLayout({ ...cmp, sections: [...cmp.sections, row(null, sec(3, { y: 2100, h: 400, firstText: 'New 0' }))], extra: [...cmp.extra, ...own] });
  assert.deepEqual(r.folded, [{ section: 1, build: [1, 2] }]);
  assert.equal(only(r, 'extra-section').length, 1);
});
await check('fold: a source spacer paired by position with a content section is no pair; the section folds into the band before', () => {
  const cmp = splitBand();
  const r = judgeLayout({ ...cmp, sections: [cmp.sections[0], row(sec(2, { y: 2200, h: 80, firstText: '' }), cmp.sections[1].build)] });
  assert.deepEqual(r.folded, [{ section: 1, build: [1, 2] }]);
  assert.deepEqual(blocking(r), []);
});
await check('fold: every member\'s tone is judged — a dark source band with one light member fails tone', () => {
  const cmp = splitBand(); const dark = 'rgb(0, 30, 60)';
  cmp.sections[0].live.background = dark; cmp.sections[0].build.background = dark; cmp.sections[1].build.background = 'rgb(250, 250, 250)';
  assert.equal(only(judgeLayout(cmp), 'tone').length, 1);
});
await check('columns: whole-pixel rounding — 383px cards with a 16px gutter recorded 15px apart are 3 across; 14px apart is still one column', () => {
  assert.equal(columns([130, 529, 927].map((x) => txt(0, { x, w: 383 })), 1440), 3);
  assert.equal(columns([txt(0, { x: 0, w: 400 }), txt(0, { x: 414, w: 400 })], 1440), 1);
});
// A band of `n` cards: the heading section paired with it, then one section per card, each with the given padding.
const perCard = ({ n = 4, h = 300, pad = 0, liveH = 400 } = {}) => {
  const head = txt(1, { text: 'Heading', y: 1010, w: 900 });
  const rows = [row(sec(1, { y: 1000, h: liveH, firstText: 'Heading' }), sec(1, { y: 1000, h, paddingTop: pad, paddingBottom: pad, firstText: 'Heading' }))];
  const live = []; const build = [];
  for (let i = 1; i < n; i += 1) {
    rows.push(row(null, sec(1 + i, { y: 1000 + i * h, h, paddingTop: pad, paddingBottom: pad, firstText: `Card ${i}` })));
    live.push(txt(1, { text: `Card ${i}`, y: 1100 + i * 20 })); build.push(txt(1 + i, { text: `Card ${i}`, y: 1000 + i * h + pad }));
  }
  return cmpOf({ rows, pairs: [pair(head, { ...head })], missing: live, extra: build, page: { live: liveH, build: n * h } });
};
await check('fold: content height subtracts every member\'s padding, not only the first\'s top and the last\'s bottom', () => {
  // 4 sections of 300px with 110px padding each: 1200px, 320px of it content, against a 400px source band.
  const r = judgeLayout(perCard({ pad: 110 }));
  assert.deepEqual(r.folded, [{ section: 1, build: [1, 2, 3, 4] }]);
  assert.deepEqual(only(r, 'height'), []);
  assert.equal(only(judgeLayout(perCard({ pad: 0 })), 'height').length, 1, 'unpadded 1200px is still 3× the band');
});
// Band 1: a heading and three cards; band 2: an image only. compare pairs band 2 by position with the cards' section.
const orderPair = ({ ownImage = false } = {}) => {
  const head = txt(1, { text: 'Heading', y: 1010, w: 900 });
  const live = [0, 460, 920].map((x) => card(1, x)); const build = [0, 460, 920].map((x) => card(2, x));
  const photo = img(2, { y: 2300, src: 'https://x/photo.jpg' });
  const rows = [row(sec(1, { y: 1000, h: 1200, firstText: 'Heading' }), sec(1, { y: 1000, h: 200, firstText: 'Heading' })),
    row(sec(2, { y: 2200, h: 500, firstText: '' }), sec(2, { y: 1200, h: 900, firstText: 'Card 0' }), { how: 'order' }),
    row(null, sec(3, { y: 2100, h: 500, firstText: '' }))];
  const pairs = [pair(head, { ...head })];
  if (ownImage) pairs.push(pair(photo, { ...photo, section: 2 }));
  return cmpOf({ rows, pairs, missing: [...live, ...(ownImage ? [] : [photo])], extra: [...build, ...(ownImage ? [] : [{ ...photo, section: 3, y: 2150 }])], page: { live: 1700, build: 1600 } });
};
await check('fold: a section paired by position (order) with a band of none of its nodes goes to the band before; that band takes its own section', () => {
  const r = judgeLayout(orderPair());
  assert.deepEqual(r.folded, [{ section: 1, build: [1, 2] }, { section: 2, build: [3] }]);
  assert.deepEqual(blocking(r), []);
});
await check('fold: an order pair that shares a node with its own band stays a pair', () => {
  assert.deepEqual(judgeLayout(orderPair({ ownImage: true })).folded, []);
});
// Band 2 (a heading and its copy) has no section paired with it; the render holds it in an unpaired section.
const lonely = ({ before = false } = {}) => {
  const head = txt(1, { text: 'Intro', y: 1010, w: 900 });
  const own = ['Band two', 'Copy one', 'Copy two'].map((text, i) => txt(2, { text, y: 2010 + i * 40 }));
  const b2 = sec(2, { y: 1400, h: 380, firstText: 'Band two' });
  const rows = [row(sec(1, { y: 1000, h: 400, firstText: 'Intro' }), sec(1, { y: 1000, h: 400, firstText: 'Intro' })),
    ...(before ? [row(null, b2), row(sec(2, { y: 2000, h: 400, firstText: 'Band two' }), null)] : [row(sec(2, { y: 2000, h: 400, firstText: 'Band two' }), null), row(null, b2)])];
  return cmpOf({ rows, pairs: [pair(head, { ...head })], missing: own, extra: own.map((n, i) => ({ ...n, y: 1410 + i * 40 })), page: { live: 800, build: 780 } });
};
await check('fold: a band no section is paired with takes the unpaired section right after it (no missing-section, no extra-section)', () => {
  const r = judgeLayout(lonely());
  assert.deepEqual(r.folded, [{ section: 2, build: [2] }]);
  assert.deepEqual(blocking(r), []);
});
await check('fold: … or the unpaired section right before it, which did not fold into the band before', () => {
  const r = judgeLayout(lonely({ before: true }));
  assert.deepEqual(r.folded, [{ section: 2, build: [2] }]);
  assert.deepEqual(blocking(r), []);
});
await check('fold: a source spacer paired by position with an image-only section (no first text) is no pair either', () => {
  const photo = img(2, { y: 2300, src: 'https://x/photo.jpg' });
  const rows = [row(sec(1, { y: 1000, h: 400, firstText: 'Intro' }), sec(1, { y: 1000, h: 400, firstText: 'Intro' })),
    row(sec(2, { y: 1400, h: 500, firstText: '' }), null),
    row(sec(3, { y: 1900, h: 40, firstText: '' }), sec(2, { y: 1400, h: 500, firstText: '' }), { how: 'order' })];
  const r = judgeLayout(cmpOf({ rows, missing: [photo], extra: [{ ...photo, y: 1450 }], page: { live: 940, build: 900 } }));
  assert.deepEqual(r.folded, [{ section: 2, build: [2] }]);
  assert.deepEqual(blocking(r), []);
});
await check('fold: the input record is not changed', () => {
  const cmp = splitBand(); const before = JSON.stringify(cmp);
  judgeLayout(cmp);
  assert.equal(JSON.stringify(cmp), before);
});

await check('widgets: in the band holding the live widget\'s fields, its charts (svg, canvas) missing from the render are n/a — never more than it draws, never a photo, never without fields or evidence', () => {
  const field = (x) => txt(1, { kind: 'control', tag: 'input', role: 'field', text: '', x, w: 200, h: 40 });
  const chart = (tag, x) => img(1, { tag, src: null, text: tag === 'svg' ? 'A chart.' : '', x, w: 300, h: 234 });
  const photo = img(1, { src: 'https://x/photo.jpg', x: 900, text: 'A photo' });
  const band = (missing, fields = [field(0), field(220)]) => cmpOf({ rows: [row(sec(1), sec(1))], pairs: fields.map((f) => pair(f, { ...f })), missing });
  const w = [{ fields: { 'input:text': 2 }, charts: 2, canvas: 1 }];
  const all = [chart('svg', 0), chart('svg', 320), chart('canvas', 640)];
  const r = judgeLayout(band(all), { widgets: w });
  assert.deepEqual(only(r, 'missing-image'), []);
  assert.deepEqual(r.na.filter((n) => n.check === 'missing-image').map((n) => n.firstText), ['A chart.', 'A chart.', 'canvas']);
  assert.equal(only(judgeLayout(band([...all, chart('svg', 960)]), { widgets: w }), 'missing-image').length, 1, 'a fourth chart is more than the widget draws');
  assert.equal(only(judgeLayout(band([...all, photo]), { widgets: w }), 'missing-image').length, 1, 'a dropped photo is no chart');
  assert.equal(only(judgeLayout(band(all, []), { widgets: w }), 'missing-image').length, 3, 'a band without the fields holds no widget');
  assert.equal(only(judgeLayout(band(all)), 'missing-image').length, 3, 'no evidence, nothing is n/a');
});

// ---- a band height a Figma geometry check asserts (the donor's design) ---------------------------------------
const CHECKS = { sections: {
  s01: { geometry: [{ id: 'g1', selector: ':scope img', measure: 'width' }, { id: 'g2', selector: ':scope', measure: 'height' }], roots: { 375: 'm' } },
  s02: { geometry: [{ id: 'g3', selector: ':scope', measure: 'height', width: 375 }, { id: 'g4', selector: ':scope .card', measure: 'height', width: 375 }] },
} };
await check('figmaHeights: only height entries on the slot root, for the frame the width is judged against (no width: the desktop frame)', () => {
  assert.deepEqual(figmaHeights(CHECKS, 1440), [{ slot: 's01', id: 'g2' }]);
  assert.deepEqual(figmaHeights(CHECKS, 360), [{ slot: 's02', id: 'g3' }]);
  assert.deepEqual(figmaHeights(null, 360), []);
});
await check('assertedBands: a slot is its band by top and height (±4px), else by its one band with the same first text; none, it stays judged', () => {
  const cmp = cmpOf({ rows: [row(sec(1, { y: 100, h: 390, firstText: 'Hero' }), sec(1, { y: 102, h: 392, firstText: 'Hero' })), row(sec(2, { y: 500 }), sec(2, { y: 600, firstText: 'Band 2' }))] });
  assert.deepEqual([...assertedBands([{ slot: 's01', id: 'g2' }], [{ slot: 's01', y: 100, h: 390, firstText: 'Hero' }], cmp)], [[1, 's01 g2']]);
  assert.deepEqual([...assertedBands([{ slot: 's02', id: 'g3' }], [{ slot: 's02', y: 0, h: 10, firstText: 'Band 2' }], cmp)], [[2, 's02 g3']]);
  assert.deepEqual([...assertedBands([{ slot: 's09', id: 'g9' }], [{ slot: 's01', y: 100, h: 390, firstText: 'Hero' }], cmp)], []);
});
await check('asserted height: the band\'s height is n/a naming the entry and leaves page-height; an unasserted band is still judged', () => {
  // the donor's hero is 390px where the source's is 180px: a height finding unless figma.geometry asserts it
  const hero = () => cmpOf({ width: 360, rows: [row(sec(1, { h: 180, firstText: 'Hero' }), sec(1, { h: 390, firstText: 'Hero' }))], page: { live: 1000, build: 1700 } });
  const judged = judgeLayout(hero(), { width: 360 });
  assert.equal(only(judged, 'height').length, 1);
  const held = judgeLayout(hero(), { width: 360, asserted: new Map([[1, 's01 g2']]) });
  assert.deepEqual(only(held, 'height'), []);
  assert.deepEqual(held.na.filter((n) => n.check === 'height').map((n) => n.why), ['height asserted by figma.geometry s01 g2']);
  assert.deepEqual(only(held, 'page-height'), [], 'its height change is out of page-height');
  assert.equal(only(judged, 'page-height').length, 1, 'without the entry the page is 1.7× and fails');
});
if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
