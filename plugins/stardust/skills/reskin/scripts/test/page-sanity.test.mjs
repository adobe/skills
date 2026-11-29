#!/usr/bin/env node
// skills/reskin/scripts/test/page-sanity.test.mjs — the page sanity gate's pure checks over hand-made snapshots
// (language detector, added text / links / images, tables, footnotes, hyphens, empty cells, clipped media, the
// advisory, the verdict line) and --help without a browser. No browser needed. Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chunks, detectLang, iconLigature, checkAdded, checkLang, checkTables, checkFootnotes, checkHyphens,
  checkEmptyCells, checkClippedMedia, textOverImage, runChecks, verdictLines, reportMd, parseArgs,
} from '../page-sanity.mjs';

let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'page-sanity.mjs');

const EN = 'Our team builds the tools that you need for all of your projects, and we are proud of them.';
const DE = 'Unser Team entwickelt die Werkzeuge, die Sie für Ihre Projekte brauchen, und wir sind stolz auf das Ergebnis.';
const FR = 'Notre équipe conçoit les outils dont vous avez besoin pour vos projets, et nous sommes fiers de ces résultats.';

const src = (over = {}) => ({
  url: 'https://www.example.com/de/produkte', lang: 'de-DE', width: 1440,
  text: `Produkte\n${DE}\nKontakt\nPreis ab 20 Euro¹\nImpressum`,
  blocks: [{ text: 'Produkte', landmark: 'header' }, { text: DE, landmark: 'main' }],
  links: [{ href: 'https://www.example.com/de/kontakt' }, { href: 'https://www.example.com/de/impressum/' }, { href: 'mailto:info@example.com' }],
  images: [{ src: 'https://cdn.example.com/assets/hero.jpg?w=800' }, { src: 'https://www.example.com/img/team.png' }],
  tables: 0, overlaps: [], inlineMarkers: [],
  ...over,
});
const rnd = (over = {}) => ({
  url: 'file:///work/stardust/reskin/pages/produkte.html', lang: 'de', width: 1440,
  blocks: [{ text: 'Produkte', landmark: 'header' }, { text: DE, landmark: 'section[data-slot="s01"]' }],
  links: [], images: [], tables: 0, headings: [], cells: [], media: [], overlaps: [],
  ...over,
});

await check('detectLang: English, German and French samples; null on short or stop-word-free text', () => {
  assert.equal(detectLang(EN), 'en');
  assert.equal(detectLang(DE), 'de');
  assert.equal(detectLang(FR), 'fr');
  assert.equal(detectLang('Hello world'), null);
  assert.equal(detectLang('Lorem ipsum dolor sit amet consectetur adipiscing elit'), null);
});

await check('chunks: lines and sentences; ≤ 2 characters, punctuation and digits dropped', () => {
  assert.deepEqual(chunks('First sentence here. Second one!\nThird line\n© 2026\n→\nOK\n12:30'), ['First sentence here.', 'Second one!', 'Third line']);
});

await check('iconLigature: a lowercase word in an icon font, icon class, at font-size 0 or aria-hidden', () => {
  assert.equal(iconLigature({ text: 'east', fontFamily: '"Material Symbols Outlined"' }), true);
  assert.equal(iconLigature({ text: 'search', className: 'glyph glyph-search' }), true);
  assert.equal(iconLigature({ text: 'menu', ariaHidden: true }), true);
  assert.equal(iconLigature({ text: 'Search', fontFamily: 'Material Icons' }), false);
  assert.equal(iconLigature({ text: 'search', fontFamily: 'Inter' }), false);
});

await check('added: a donor placeholder sentence in the footer is flagged with its landmark; source text and short chunks pass', () => {
  const r = rnd({ blocks: [...rnd().blocks, { text: 'Kontakt', landmark: 'footer' }, { text: 'Lorem ipsum dolor sit amet. Kontakt', landmark: 'footer' }, { text: '© ·', landmark: 'footer' }] });
  const { findings } = checkAdded(src(), r);
  assert.deepEqual(findings, ['added: footer: "Lorem ipsum dolor sit amet."']);
});

await check('added: case-sensitive; an appended sentence stop alone is not added text', () => {
  const { findings } = checkAdded(src(), rnd({ blocks: [{ text: 'PRODUKTE', landmark: 'header' }, { text: 'Impressum.', landmark: 'footer' }] }));
  assert.deepEqual(findings, ['added: header: "PRODUKTE"']);
});

await check('added: links — source host absolute, relative on the rendered host by path, a foreign link flagged', () => {
  const r = rnd({
    links: [
      { href: 'https://www.example.com/de/kontakt', landmark: 'footer' },
      { href: 'file:///de/impressum', landmark: 'footer' },
      { href: 'mailto:INFO@example.com', landmark: 'footer' },
      { href: 'file:///work/stardust/reskin/pages/produkte.html#top', landmark: 'main' },
      { href: 'https://donor.example.org/pricing', landmark: 'header' },
    ],
  });
  assert.deepEqual(checkAdded(src(), r).findings, ['added link: header: https://donor.example.org/pricing']);
});

await check('added: images — same host+path, host-rewritten local copy matched by file name, data-source-src, a donor image flagged', () => {
  const r = rnd({
    images: [
      { src: 'https://cdn.example.com/assets/hero.jpg', landmark: 'main' },
      { src: 'file:///work/stardust/reskin/pages/img/team.png', landmark: 'main' },
      { src: 'file:///work/x/renamed.webp', sourceSrc: 'https://cdn.example.com/assets/hero.jpg', landmark: 'main' },
      { src: 'https://s3.example.net/figma/sample-photo.png', landmark: 'section[data-slot="s02"]' },
      { src: 'https://main--site--org.aem.page/media_0123abcd4567ef.jpeg?width=750', landmark: 'main' },
    ],
  });
  const out = checkAdded(src(), r);
  assert.deepEqual(out.findings, ['added image: section[data-slot="s02"]: https://s3.example.net/figma/sample-photo.png']);
  assert.match(out.notes[0], /1 image\(s\) under media-bus names/);
});

await check('added: a file name on a host that serves source images is not enough', () => {
  const r = rnd({ images: [{ src: 'https://cdn.example.com/other/hero.jpg', landmark: 'main' }] });
  assert.equal(checkAdded(src(), r).findings.length, 1);
});

await check('lang: html lang primary subtag compared; a foreign block not on the source fails, one the source owns passes', () => {
  assert.deepEqual(checkLang(src(), rnd({ lang: 'de-AT' })).findings, []);
  assert.deepEqual(checkLang(src(), rnd({ lang: 'en' })).findings.slice(0, 1), ['lang: html lang "en", source "de-DE"']);
  const r = rnd({ blocks: [{ text: EN, landmark: 'footer' }, { text: DE, landmark: 'main' }] });
  assert.deepEqual(checkLang(src(), r).findings, [`lang: footer: detected en, page de: "${EN.slice(0, 59)}…"`]);
  assert.deepEqual(checkLang(src({ text: `${src().text}\n${EN}` }), r).findings, []);
});

await check('tables: fewer rendered than source fails', () => {
  assert.deepEqual(checkTables(src({ tables: 2 }), rnd({ tables: 0 })).findings, ['tables: source 2, rendered 0']);
  assert.deepEqual(checkTables(src({ tables: 1 }), rnd({ tables: 1 })).findings, []);
});

await check('footnotes: a marker inline on the source split into its own block fails; on the same line or not inline passes', () => {
  const s = src({ inlineMarkers: ['1'] });
  assert.deepEqual(checkFootnotes(s, rnd({ blocks: [{ text: 'Preis ab 20 Euro', landmark: 'main' }, { text: '1', landmark: 'main', sameLine: false }] })).findings, ['footnote split: "1" in main']);
  assert.deepEqual(checkFootnotes(s, rnd({ blocks: [{ text: '(1)', landmark: 'footer' }] })).findings, ['footnote split: "(1)" in footer']);
  assert.deepEqual(checkFootnotes(s, rnd({ blocks: [{ text: '1', landmark: 'main', sameLine: true }] })).findings, []);
  assert.deepEqual(checkFootnotes(src(), rnd({ blocks: [{ text: '24', landmark: 'main' }] })).findings, []);
  // glued to a word in the source text ("Euro¹")
  assert.deepEqual(checkFootnotes(src({ blocks: [{ text: 'Preis ab 20 Euro¹', landmark: 'main' }] }), rnd({ blocks: [{ text: '¹', landmark: 'main' }] })).findings, ['footnote split: "¹" in main']);
});

await check('hyphens: hyphens:auto, break-all, overflow-wrap:anywhere and a broken word fail, merged across widths', () => {
  const h = (over) => ({ text: 'Produktübersicht', tag: 'h1', landmark: 'main', hyphens: 'manual', wordBreak: 'normal', overflowWrap: 'normal', brokenWords: [], ...over });
  const w1440 = rnd({ width: 1440, headings: [h({ hyphens: 'auto' })] });
  const w360 = rnd({ width: 360, headings: [h({ hyphens: 'auto', brokenWords: ['Produktübersicht'] }), h({ tag: 'h2', wordBreak: 'break-all', overflowWrap: 'anywhere' })] });
  assert.deepEqual(checkHyphens([w1440, w360]).findings, [
    'hyphens: main h1 "Produktübersicht": hyphens: auto @1440,360',
    'hyphens: main h1 "Produktübersicht": word broken across lines "Produktübersicht" @360',
    'hyphens: main h2 "Produktübersicht": word-break: break-all @360',
    'hyphens: main h2 "Produktübersicht": overflow-wrap: anywhere @360',
  ]);
  assert.deepEqual(checkHyphens([rnd({ headings: [h({})] })]).findings, []);
});

await check('empty-cells: a 40×40+ cell with no text, media or background fails; media, background and small cells pass', () => {
  const cells = [
    { path: 'section[data-slot="s03"] > div.grid > div:nth-of-type(3)', width: 320, height: 240, text: false, media: false, background: false },
    { path: 'a', width: 320, height: 240, text: false, media: true, background: false },
    { path: 'b', width: 320, height: 240, text: false, media: false, background: true },
    { path: 'c', width: 320, height: 240, text: true, media: false, background: false },
    { path: 'd', width: 24, height: 240, text: false, media: false, background: false },
  ];
  assert.deepEqual(checkEmptyCells([rnd({ cells })]).findings, ['empty cell: section[data-slot="s03"] > div.grid > div:nth-of-type(3) (320×240) @1440']);
});

await check('clipped-media: under 60% visible fails; cover in its own frame, hidden (0%), carousel and out-of-scope pass; broken images fail', () => {
  const m = (over) => ({ path: 'main > img', tag: 'img', src: 'hero.jpg', inScope: true, visible: 1, objectFit: 'fill', clipOwn: false, carousel: false, broken: false, ...over });
  const media = [
    m({ path: 'p1', visible: 0.42 }),
    m({ path: 'p2', visible: 0.42, objectFit: 'cover', clipOwn: true }),
    m({ path: 'p3', visible: 0.42, objectFit: 'cover', clipOwn: false }),
    m({ path: 'p4', visible: 0 }),
    m({ path: 'p5', visible: 0.3, carousel: true }),
    m({ path: 'p6', visible: 0.3, inScope: false }),
    m({ path: 'p7', visible: 0.75 }),
    m({ path: 'p8', broken: true, inScope: false, src: 'logo.svg' }),
  ];
  assert.deepEqual(checkClippedMedia([rnd({ width: 360, media })]).findings, ['clipped: p1 42% visible @360', 'clipped: p3 42% visible @360', 'broken image: p8 logo.svg @360']);
});

await check('text over image is advisory: listed, never fails the run; text the source also laid over an image is not listed', () => {
  const r = rnd({ overlaps: [{ text: 'Neu im Sortiment', landmark: 'section[data-slot="s01"]', src: 'promo.jpg' }, { text: 'Produkte', landmark: 'main', src: 'hero.jpg' }] });
  const s = src({ overlaps: [{ text: 'Produkte' }], text: `${src().text}\nNeu im Sortiment` });
  assert.deepEqual(textOverImage(s, [r]), ['text over image: check the image holds no baked-in text — section[data-slot="s01"]: "Neu im Sortiment" over promo.jpg @1440']);
  const result = runChecks(s, [r]);
  assert.equal(result.pass, true);
  assert.equal(result.advisories.length, 1);
  const lines = verdictLines(result);
  assert.equal(lines[0], 'page-sanity PASS');
  assert.match(lines[1], /^ {2}advisory: text over image/);
});

await check('verdict line and report: failed checks counted, findings capped at 20 with "+N more"', () => {
  const many = Array.from({ length: 25 }, (_, i) => ({ text: `Platzhalter Nummer ${i} von vielen`, landmark: 'footer' }));
  const result = runChecks(src({ tables: 1 }), [rnd({ blocks: many, tables: 0 })]);
  assert.equal(result.pass, false);
  const lines = verdictLines(result);
  assert.equal(lines[0], 'page-sanity FAIL 2 checks: added 25, tables 1');
  assert.equal(lines[1], '  added: footer: "Platzhalter Nummer 0 von vielen"');
  assert.equal(lines[21], '  +5 more');
  assert.equal(lines[22], '  tables: source 1, rendered 0');
  assert.equal(verdictLines(runChecks(src({ tables: 1 }), [rnd({ tables: 0 })]))[0], 'page-sanity FAIL 1 check: tables 1');
  const md = reportMd(result, { source: 'https://www.example.com/de/produkte', rendered: 'pages/produkte.html', widths: '1440' });
  assert.match(md, /\| added \| FAIL \| 25 \|/);
  assert.match(md, /\*\*Overall: FAIL\*\*/);
  assert.equal(JSON.parse(JSON.stringify({ pass: result.pass, checks: result.checks })).checks.lang.pass, true);
});

await check('parseArgs: defaults, --widths validated, unknown flag and missing value are usage errors (exit 2)', () => {
  const o = parseArgs(['--source', 'https://www.example.com/', '--rendered', 'p.html']);
  assert.deepEqual(o.widthList, [1440, 360]);
  assert.equal(o['rendered-scope'], 'main');
  for (const bad of [['--source', 'a', '--rendered', 'b', '--widths', '1440,x'], ['--source', 'a', '--rendered', 'b', '--sauce', 'c'], ['--source', '--rendered', 'b'], ['--rendered', 'b']]) {
    assert.throws(() => parseArgs(bad), (e) => e.code === 2);
  }
});

await check('--help exits 0 with the usage, no browser', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^usage: node page-sanity\.mjs/);
  for (const c of ['added', 'lang', 'tables', 'footnotes', 'hyphens', 'empty-cells', 'clipped-media', '124']) assert.ok(r.stdout.includes(c), `usage names ${c}`);
});

await check('an unknown flag exits 2 before any browser work', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--source', 'a', '--rendered', 'b', '--sauce', 'c'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown arg: --sauce/);
});

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
