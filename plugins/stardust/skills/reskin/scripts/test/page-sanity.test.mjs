#!/usr/bin/env node
// skills/reskin/scripts/test/page-sanity.test.mjs — the page sanity gate's pure checks over hand-made snapshots
// (language detector, added text / links / images, tables, footnotes, split lines, accordions, hyphens, empty cells,
// clipped media, the advisory, the verdict line, --checks) and --help without a browser; then the in-page snapshot's
// block scope, raised-marker context and accordion count against a page (skipped without playwright).
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  chunks, detectLang, iconLigature, checkAdded, checkLang, checkTables, checkFootnotes, checkSplit, checkAccordion, checkBeside,
  checkHyphens, checkEmptyCells, checkClippedMedia, checkTabs, textOverImage, runChecks, verdictLines, reportMd, parseArgs,
  extractSnapshot, sourceTabs, probeTabs, MARKER, parseRedirectsTsv, redirectsFromRecords, loadRedirects,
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

await check('added: links — a migrated file render\'s relative local link matches the source path below the render root', () => {
  const s = src({ url: 'https://www.example.com/en/startseite/onkologie/brustkrebs', links: [{ href: '/de/copd.html' }, { href: '/' }] });
  const r = rnd({
    url: 'file:///work/stardust/migrated/en/startseite/onkologie/brustkrebs.html',
    links: [
      { href: '../../../de/copd.html', landmark: 'header' },
      { href: '../../../index.html', landmark: 'header' },
      { href: '../../../de/other.html', landmark: 'footer' },
    ],
  });
  assert.deepEqual(checkAdded(s, r).findings, ['added link: footer: ../../../de/other.html']);
});

await check('added: links — a redirect pair matches either way; the render of a redirected source URL keeps its root; no relation still fails', () => {
  const redirects = [...parseRedirectsTsv('# old\tnew\n/az-suppliers.html\t/partnering/az-suppliers.html\n/x.html\t/x\n'),
    ...redirectsFromRecords([{ url: 'https://www.example.com/old-news.html', finalUrl: 'https://www.example.com/news.html' },
      { url: 'https://www.example.com/a.html', finalUrl: 'https://other.example.org/a.html' }])];
  assert.deepEqual(redirects, [['/az-suppliers', '/partnering/az-suppliers'], ['/old-news', '/news']]);
  const s = src({ url: 'https://www.example.com/partnering/az-suppliers.html', links: [{ href: '/az-suppliers.html' }, { href: '/news.html' }, { href: '/partnering.html' }] });
  const r = rnd({
    url: 'file:///work/stardust/migrated/az-suppliers.html',
    links: [
      { href: 'partnering/az-suppliers.html', landmark: 'main' },
      { href: 'old-news.html', landmark: 'main' },
      { href: 'partnering.html', landmark: 'header' },
      { href: 'partnering/other.html', landmark: 'main' },
    ],
  });
  assert.deepEqual(checkAdded(s, r, { redirects }).findings, ['added link: main: partnering/other.html']);
  assert.equal(checkAdded(s, r).findings.length, 4, 'without the redirects every link is added');
});

await check('loadRedirects: --redirects adds to the defaults (redirects.tsv, capture records), never replaces them; a named file must exist', async () => {
  const { mkdtempSync, mkdirSync, writeFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const d = mkdtempSync(join(tmpdir(), 'ps-redir-'));
  mkdirSync(join(d, 'stardust/current/pages'), { recursive: true });
  writeFileSync(join(d, 'stardust/current/pages/a.json'), JSON.stringify({ url: 'https://www.example.com/az-suppliers.html', finalUrl: 'https://www.example.com/partnering/az-suppliers.html' }));
  writeFileSync(join(d, 'extra.tsv'), '/old.html\t/new.html\n');
  assert.deepEqual(loadRedirects(null, d), [['/az-suppliers', '/partnering/az-suppliers']]);
  assert.deepEqual(loadRedirects('extra.tsv', d), [['/az-suppliers', '/partnering/az-suppliers'], ['/old', '/new']]);
  assert.throws(() => loadRedirects('missing.tsv', d), /--redirects: not found: missing\.tsv/);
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

await check('footnotes: a marker the source raises after a run of text, rendered after it but not raised, is flattened', () => {
  const s = src({ blocks: [{ text: 'Weltweit sind mehr als 64 Millionen Menschen betroffen2.', landmark: 'main', marks: [{ m: '2', before: 'Millionen Menschen betroffen' }] }] });
  const flat = { text: 'Weltweit sind mehr als 64 Millionen Menschen betroffen2.', landmark: 'section[data-slot="s02"]', markers: [] };
  assert.deepEqual(checkFootnotes(s, rnd({ blocks: [flat] })).findings, ['footnote flattened: "…Millionen Menschen betroffen2" in section[data-slot="s02"]']);
  assert.deepEqual(checkFootnotes(s, rnd({ blocks: [{ ...flat, markers: ['2'] }] })).findings, [], 'still raised');
  assert.deepEqual(checkFootnotes(s, rnd({ blocks: [{ ...flat, inScope: false }] })).findings, [], 'out of the rendered scope');
  const short = src({ blocks: [{ text: 'Kosten2', landmark: 'main', marks: [{ m: '2', before: 'Kosten' }] }] });
  assert.deepEqual(checkFootnotes(short, rnd({ blocks: [{ text: 'Kosten2', landmark: 'main', markers: [] }] })).findings, [], 'too little context to tell');
});

await check('split: a source line rebuilt from blocks on separate lines fails; one block, one line or a short line passes', () => {
  const line = 'Herzinsuffizienz ist eine chronische und fortschreitende Erkrankung, die auf eine Störung zurückgeht.';
  const s = src({ blocks: [{ text: line, landmark: 'main' }] });
  const parts = [
    { text: 'Herzinsuffizienz ist eine chronische und fortschreitende Erkrankung,', landmark: 'main', sameLine: false },
    { text: 'die auf eine Störung zurückgeht.', landmark: 'main', sameLine: false },
  ];
  assert.deepEqual(checkSplit(s, rnd({ blocks: parts })).findings, [`split: "${line.slice(0, 69)}…" over 2 blocks in main`]);
  assert.deepEqual(checkSplit(s, rnd({ blocks: [{ text: line.replace('und ', 'und\u00ad '), landmark: 'main' }] })).findings, [], 'one block');
  assert.deepEqual(checkSplit(s, rnd({ blocks: [parts[0], { ...parts[1], sameLine: true }] })).findings, [], 'inline-block on one line');
  assert.deepEqual(checkSplit(src({ blocks: [{ text: 'Mehr erfahren über uns', landmark: 'main' }] }), rnd({ blocks: [{ text: 'Mehr erfahren', landmark: 'main' }, { text: 'über uns', landmark: 'main' }] })).findings, [], 'under 5 words');
  assert.deepEqual(checkSplit(src({ blocks: [{ text: line, landmark: 'footer', inScope: false }] }), rnd({ blocks: parts })).findings, [], 'source block out of scope');
});

await check('accordion: fewer rendered items that open and close than the source\'s (2 or more) fails', () => {
  assert.deepEqual(checkAccordion(src({ accordions: 5 }), rnd({ accordions: 0 })).findings, ['accordion: source 5 items open and close, rendered 0']);
  assert.deepEqual(checkAccordion(src({ accordions: 5 }), rnd({ accordions: 5 })).findings, []);
  assert.deepEqual(checkAccordion(src({ accordions: 1 }), rnd({ accordions: 0 })).findings, [], 'a lone toggle is not an accordion');
});

await check('beside: a heading or 5+ word line level with image N that the source sets full width fails; images paired by order', () => {
  const pair = { landmark: 'main', blocks: [{ text: 'Symptoms', tag: 'h4' }, { text: 'Most patients experience no symptoms early on', tag: 'p' }] };
  const s = src({ beside: [{ landmark: 'main', blocks: [] }, pair] });
  const r = (extra) => rnd({ beside: [{ landmark: 'main', blocks: [] }, { landmark: 'div[data-slot="s05"]', blocks: [...pair.blocks, ...extra] }] });
  assert.deepEqual(checkBeside(s, r([{ text: 'Risk Factors', tag: 'h3' }, { text: 'The most important risk factors are\nAge', tag: 'p' }, { text: 'See also', tag: 'p' }])).findings, [
    'beside: "Risk Factors" beside image 2 in div[data-slot="s05"]; the source has it full width',
    'beside: "The most important risk factors are" beside image 2 in div[data-slot="s05"]; the source has it full width',
  ]);
  assert.deepEqual(checkBeside(s, r([])).findings, [], 'the source pair itself');
  assert.deepEqual(checkBeside(src({ beside: [pair] }), r([{ text: 'Risk Factors', tag: 'h3' }])).findings, [], 'image counts differ');
});

await check('tabs: a source tab whose panel a click does not show on the rendered page fails; under 2 source tabs or no probe passes', () => {
  const tabs = [{ set: 0, label: 'Herz', lines: ['Forxiga', 'Xigduo'] }, { set: 0, label: 'Lunge', lines: ['Breztri', 'Fasenra', 'Tezspire'] }, { set: 0, label: 'Onkologie', lines: ['Tagrisso'] }];
  const probe = [{ label: 'Herz', found: true, seen: 2, of: 2 }, { label: 'Lunge', found: true, seen: 1, of: 3 }, { label: 'Onkologie', found: false, seen: 0, of: 1 }];
  assert.deepEqual(checkTabs(src({ tabs }), rnd({ tabs: probe })).findings, [
    'tabs: "Lunge" clicked, 1 of 3 lines of its source panel shown',
    'tabs: "Onkologie" no control with this label, 0 of 1 lines of its source panel shown',
  ]);
  assert.deepEqual(checkTabs(src({ tabs }), rnd({ tabs: probe.map((t) => ({ ...t, seen: Math.ceil(t.of / 2) })) })).findings, [], 'half the lines or more');
  assert.deepEqual(checkTabs(src({ tabs: tabs.slice(0, 1) }), rnd({ tabs: probe.slice(1) })).findings, [], 'a lone tab');
  assert.deepEqual(checkTabs(src({ tabs }), rnd()).findings, [], 'not probed');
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

await check('clipped-media: an image drawn with object-fit fill at another shape than its own fails; cover, a kept shape and out-of-scope pass', () => {
  const m = (over) => ({ path: 'main > img', tag: 'img', src: 'card.jpg', inScope: true, visible: 1, objectFit: 'fill', clipOwn: false, carousel: false, broken: false, width: 255, height: 103, natural: [1200, 800], ...over });
  const media = [
    m({ path: 's1' }),
    m({ path: 's2', objectFit: 'cover' }),
    m({ path: 's3', width: 255, height: 170 }),
    m({ path: 's4', inScope: false }),
    m({ path: 's5', natural: null }),
  ];
  assert.deepEqual(checkClippedMedia([rnd({ width: 1440, media })]).findings, ['stretched: s1 255×103 drawn from 1200×800 (object-fit: fill) @1440']);
});

await check('clipped-media: an SVG is never stretched, and the shape is the content box, padding excluded', () => {
  const m = (over) => ({ path: 'main > img', tag: 'img', src: 'logo.svg', inScope: true, visible: 1, objectFit: 'fill', clipOwn: false, carousel: false, broken: false, width: 1200, height: 100, natural: [300, 100], ...over });
  const media = [
    m({ path: 'v1', svg: true }),
    m({ path: 'p1', src: 'card.jpg', width: 255, height: 210, content: [255, 170], natural: [1200, 800] }),
    m({ path: 'p2', src: 'card.jpg', width: 255, height: 170, content: [255, 103], natural: [1200, 800] }),
  ];
  assert.deepEqual(checkClippedMedia([rnd({ width: 1440, media })]).findings, ['stretched: p2 255×103 drawn from 1200×800 (object-fit: fill) @1440']);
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

await check('--checks runs only the named checks; an unknown name is a usage error', () => {
  assert.deepEqual(parseArgs(['--source', 'a', '--rendered', 'b', '--checks', 'tables, split']).checkList, ['tables', 'split']);
  assert.throws(() => parseArgs(['--source', 'a', '--rendered', 'b', '--checks', 'tables,tabels']), (e) => e.code === 2 && /tabels/.test(e.message));
  const many = Array.from({ length: 3 }, (_, i) => ({ text: `Platzhalter Nummer ${i} von vielen`, landmark: 'footer' }));
  const result = runChecks(src({ tables: 1, accordions: 3 }), [rnd({ blocks: many, tables: 0 })], { only: ['tables', 'accordion'] });
  assert.deepEqual(Object.keys(result.checks), ['tables', 'accordion']);
  assert.equal(verdictLines(result)[0], 'page-sanity FAIL 2 checks: tables 1, accordion 1');
  assert.doesNotMatch(reportMd(result), /\| added \|/);
});

await check('--help exits 0 with the usage, no browser', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0);
  assert.match(r.stdout, /^usage: node page-sanity\.mjs/);
  for (const c of ['added', 'lang', 'tables', 'footnotes', 'split', 'accordion', 'tabs', 'hyphens', 'empty-cells', 'clipped-media', '--checks', '124']) assert.ok(r.stdout.includes(c), `usage names ${c}`);
});

await check('an unknown flag exits 2 before any browser work', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--source', 'a', '--rendered', 'b', '--sauce', 'c'], { encoding: 'utf8' });
  assert.equal(r.status, 2);
  assert.match(r.stderr, /unknown arg: --sauce/);
});

let playwrightOk = false;
try { await import('playwright'); playwrightOk = true; } catch { console.log('skip  snapshot against a page (playwright not importable here)'); }
if (playwrightOk) {
  await check('snapshot: blocks carry scope and raised-marker context; accordion items counted once, nav toggles and tabs not', async () => {
    const { IMG_VISIBLE } = await import('../source-normalize.mjs');
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent(`<html lang="de"><body>
        <nav><button aria-expanded="false" aria-controls="m1">Menü</button><ul id="m1" hidden><li>A</li></ul></nav>
        <main>
          <p>Weltweit sind mehr als 64 Millionen Menschen betroffen<sup>2</sup>.</p>
          <details><summary>Frage 1</summary><p>Antwort 1</p></details>
          <details><summary>Frage 2</summary><p>Antwort 2</p></details>
          <h3><button aria-expanded="false" aria-controls="p3">Frage 3</button></h3><div id="p3" hidden>Antwort 3</div>
          <button aria-expanded="true" aria-controls="p3">Alle öffnen</button>
          <div role="tablist"><button role="tab" aria-expanded="true" aria-controls="t1">Tab</button></div><div id="t1">Tab-Inhalt</div>
        </main>
        <footer><p>Impressum und Datenschutz für alle Seiten dieser Website</p></footer></body></html>`);
      const snap = await page.evaluate(extractSnapshot, { scope: 'main', source: false, imgVisibleSrc: IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source });
      assert.equal(snap.accordions, 3);
      // a popup (its hidden target holds its own close control; the id holds a space) is a dialog, not an accordion item
      await page.evaluate(() => document.querySelector('main').insertAdjacentHTML('beforeend', '<a href="#" role="button" aria-expanded="false" aria-controls="AZD0120 DURGA-1">AZD0120</a>'
        + '<div id="AZD0120 DURGA-1" hidden><button aria-label="Close">×</button><p>Mechanism</p></div>'
        + '<a href="#" role="button" aria-expanded="false" aria-controls="AZD0240">AZD0240</a><div id="AZD0240" hidden><button>Close</button><p>Phase II</p></div>'));
      const popups = await page.evaluate(extractSnapshot, { scope: 'main', source: false, imgVisibleSrc: IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source });
      assert.equal(popups.accordions, 3, 'popup toggles are not accordion items');
      const p = snap.blocks.find((b) => b.text.startsWith('Weltweit'));
      assert.deepEqual([p.inScope, p.markers, p.marks], [true, ['2'], [{ m: '2', before: 'ionen Menschen betroffen' }]]);
      assert.equal(snap.blocks.find((b) => b.text.startsWith('Impressum')).inScope, false);
      await page.setContent(`<html><body><main>
        <h2>Brustkrebs</h2>
        <div style="display:flex;gap:20px"><div><h4>Symptome</h4><p>Die meisten Patientinnen haben früh keine Symptome</p></div>
          <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" style="width:200px;height:200px"></div>
        <p>Weitere Risikofaktoren lassen sich in drei Gruppen teilen</p></main></body></html>`);
      const side = await page.evaluate(extractSnapshot, { scope: 'main', source: true, imgVisibleSrc: IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source });
      assert.deepEqual(side.beside.map((i) => i.blocks.map((b) => b.tag)), [['h4', 'p']]);
      await page.setContent(`<html><head><base href="https://www.example.com/"></head><body><main>
        <div style="height:50px;background-image:url('img/hero(1).jpg'), linear-gradient(red, blue)"></div></main></body></html>`);
      const bgs = await page.evaluate(extractSnapshot, { scope: 'main', source: true, imgVisibleSrc: IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source });
      assert.deepEqual(bgs.images.map((i) => i.src), ['https://www.example.com/img/hero(1).jpg'], 'a "(1)" in a background file name is kept whole');
      await page.setContent(`<html><body><main style="font:36px serif">
        <h2 style="width:200px;overflow-wrap:break-word">Produktinformationsübersicht</h2>
        <h2 style="width:360px;word-break:break-all">Ein Wortspielzeug</h2></main></body></html>`);
      const heads = (await page.evaluate(extractSnapshot, { scope: 'main', source: false, imgVisibleSrc: IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source })).headings;
      assert.deepEqual(heads.map((x) => x.brokenWords), [[], ['Wortspielzeug']], 'a word wider than its heading may break; one that fits whole may not');
    } finally { await browser.close(); }
  });

  await check('clipped-media in the browser: a full-width SVG logo and a padded img of its own shape pass; a squashed raster fails', async () => {
    const { IMG_VISIBLE } = await import('../source-normalize.mjs');
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="red"/></svg>')}`;
      const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///ywAAAAAAQABAAACAkQBADs=';
      await page.setContent(`<html><body><main>
        <img id="logo" src="${svg}" style="display:block;width:1200px;height:100px">
        <img id="pad" src="${gif}" style="display:block;box-sizing:border-box;width:120px;height:140px;padding:10px 10px 30px">
        <img id="squash" src="${gif}" style="display:block;width:300px;height:100px"></main></body></html>`);
      const snap = await page.evaluate(extractSnapshot, { scope: 'main', source: false, imgVisibleSrc: IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source });
      assert.deepEqual(checkClippedMedia([rnd({ width: 1440, media: snap.media })]).findings.filter((f) => f.startsWith('stretched')).map((f) => f.split(' ')[1]), ['img#squash']);
    } finally { await browser.close(); }
  });

  const TABS_SRC = `<html><body><main><div class="tabs">
    <ol role="tablist">
      <li role="tab" aria-controls="p1" aria-selected="true">Herz &amp; Niere</li>
      <li role="tab" aria-controls="p2" aria-selected="false">Lunge</li>
      <li role="tab" aria-controls="p3" aria-selected="false">Onkologie</li>
    </ol>
    <div role="tabpanel" id="p1"><h3>Forxiga</h3><p>Chronische Herzinsuffizienz</p><h3>Xigduo</h3><p>Diabetes mellitus Typ 2</p><p>Mehr erfahren</p></div>
    <div role="tabpanel" id="p2" hidden><h3>Breztri</h3><p>COPD Erhaltungstherapie</p><h3>Fasenra</h3><p>Schweres eosinophiles Asthma</p><p>Mehr erfahren</p></div>
    <div role="tabpanel" id="p3" hidden><h3>Tagrisso</h3><p>Nicht-kleinzelliges Lungenkarzinom</p><h3>Lunge</h3><p>Mehr erfahren</p></div>
    <script>for (const t of document.querySelectorAll('[role=tab]')) t.addEventListener('click', () => {
      for (const u of document.querySelectorAll('[role=tab]')) { u.setAttribute('aria-selected', String(u === t)); document.getElementById(u.getAttribute('aria-controls')).hidden = u !== t; }
    });</script></div></main></body></html>`;
  const PANELS = {
    'Herz & Niere': '<h4>Forxiga</h4><p>Chronische Herzinsuffizienz</p><h4>Xigduo</h4><p>Diabetes mellitus Typ 2</p>',
    Lunge: '<h4>Breztri</h4><p>COPD Erhaltungstherapie</p><h4>Fasenra</h4><p>Schweres eosinophiles Asthma</p>',
    Onkologie: '<h4>Tagrisso</h4><p>Nicht-kleinzelliges Lungenkarzinom</p>',
  };
  const labels = Object.keys(PANELS);
  const WORKING = `<html><body><main><div class="tabs block"><div class="tabs-list" style="text-transform:uppercase">
    ${labels.map((l, i) => `<button class="tabs-tab" data-i="${i}">${l.replace('&', '&amp;')}</button>`).join('')}</div>
    ${labels.map((l, i) => `<div class="tabs-panel" data-i="${i}" style="display:${i ? 'none' : 'block'}">${PANELS[l]}</div>`).join('')}
    <script>for (const b of document.querySelectorAll('.tabs-tab')) b.addEventListener('click', () => {
      for (const p of document.querySelectorAll('.tabs-panel')) p.style.display = p.dataset.i === b.dataset.i ? 'block' : 'none';
    });</script></div></main></body></html>`;
  const DEAD = `<html><body><main><div class="cards"><div class="cards-tabs"><ul>
    <li class="cards-tab-current">Herz &amp; Niere</li><li>Lunge</li><li><a href="https://example.invalid/onkologie">Onkologie</a></li></ul></div>
    <ul><li>${PANELS['Herz & Niere']}</li></ul></div></main></body></html>`;
  const STACKED = `<html><body><main>${labels.map((l) => `<h2>${l.replace('&', '&amp;')}</h2>${PANELS[l]}`).join('')}</main></body></html>`;

  await check('tabs snapshot: the source\'s ARIA tabs clicked one by one, each with the lines only its panel holds; the rendered probe clicks each label', async () => {
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage();
      await page.setContent(TABS_SRC);
      const tabs = await page.evaluate(sourceTabs, { scope: 'main', waitMs: 50 });
      assert.deepEqual(tabs, [
        { set: 0, label: 'Herz & Niere', lines: ['Forxiga', 'Chronische Herzinsuffizienz', 'Xigduo', 'Diabetes mellitus Typ 2'] },
        { set: 0, label: 'Lunge', lines: ['Breztri', 'COPD Erhaltungstherapie', 'Fasenra', 'Schweres eosinophiles Asthma'] },
        { set: 0, label: 'Onkologie', lines: ['Tagrisso', 'Nicht-kleinzelliges Lungenkarzinom'] },
      ]);
      const probe = async (html) => { await page.setContent(html); return page.evaluate(probeTabs, { scope: 'main', tabs, waitMs: 50 }); };
      assert.deepEqual(await probe(WORKING), [
        { label: 'Herz & Niere', found: true, seen: 4, of: 4 }, { label: 'Lunge', found: true, seen: 4, of: 4 }, { label: 'Onkologie', found: true, seen: 2, of: 2 },
      ], 'working tabs');
      assert.deepEqual(await probe(STACKED), [
        { label: 'Herz & Niere', found: true, seen: 4, of: 4 }, { label: 'Lunge', found: true, seen: 4, of: 4 }, { label: 'Onkologie', found: true, seen: 2, of: 2 },
      ], 'every panel shown at once');
      assert.deepEqual(await probe(DEAD), [
        { label: 'Herz & Niere', found: true, seen: 4, of: 4 }, { label: 'Lunge', found: true, seen: 0, of: 4 }, { label: 'Onkologie', found: true, seen: 0, of: 2 },
      ], 'dead tabs: every label shows the first panel');
      assert.equal(page.url(), 'about:blank', 'a link label is clicked without leaving the page');
      assert.deepEqual(checkTabs({ tabs }, { tabs: await probe(DEAD) }).findings, [
        'tabs: "Lunge" clicked, 0 of 4 lines of its source panel shown',
        'tabs: "Onkologie" clicked, 0 of 2 lines of its source panel shown',
      ]);
    } finally { await browser.close(); }
  });

  await check('clipped-media in the browser: a full-width SVG logo and a padded img of its own shape pass; a squashed raster fails', async () => {
    const { IMG_VISIBLE } = await import('../source-normalize.mjs');
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
      const svg = `data:image/svg+xml,${encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="red"/></svg>')}`;
      const gif = 'data:image/gif;base64,R0lGODlhAQABAIAAAP8AAP///ywAAAAAAQABAAACAkQBADs=';
      await page.setContent(`<html><body><main>
        <img id="logo" src="${svg}" style="display:block;width:1200px;height:100px">
        <img id="pad" src="${gif}" style="display:block;box-sizing:border-box;width:120px;height:140px;padding:10px 10px 30px">
        <img id="squash" src="${gif}" style="display:block;width:300px;height:100px"></main></body></html>`);
      const snap = await page.evaluate(extractSnapshot, { scope: 'main', source: false, imgVisibleSrc: IMG_VISIBLE, iconSrc: iconLigature.toString(), markerSrc: MARKER.source });
      assert.deepEqual(checkClippedMedia([rnd({ width: 1440, media: snap.media })]).findings.filter((f) => f.startsWith('stretched')).map((f) => f.split(' ')[1]), ['img#squash']);
    } finally { await browser.close(); }
  });
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
