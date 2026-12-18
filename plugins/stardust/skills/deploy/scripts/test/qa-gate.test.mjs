#!/usr/bin/env node
// skills/deploy/scripts/test/qa-gate.test.mjs — the pure part of qa-gate.mjs (checkUnits: each schema repeat
// group held to its own block instance, found by ORDER among the non-chrome sections, never by section name)
// --help, and the sizing model's setup errors (lib/sizing.mjs). No browser, no network: the rendered block measurements are plain objects.
// Run: node --test <this file>   (or node <this file>).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkSections, checkUnits, h1Check, isItemGroup, measureSection, renderChecks } from '../qa-gate.mjs';

const SCRIPT = join(dirname(fileURLToPath(import.meta.url)), '..', 'qa-gate.mjs');

// A rendered block as the page evaluation measures it.
const inst = (name, unitCount = 0, extra = {}) => ({
  name, unitCount, headingUnits: 0, tagCounts: {}, ...extra,
});
const rep = (count, unitSelector = '') => ({ count, unitSelector });
const lines = (found, kind) => found.filter((f) => f.kind === kind).map((f) => f.text);

// A reskin page: every section is `class="m m-<module>"`, so section-schema names every one of them "m".
const SAME_NAME = {
  sections: [
    { section: 'header' },
    { section: 'm', repeats: [] },
    { section: 'm', repeats: [rep(3, 'article.card')] },
    { section: 'm', repeats: [] },
    { section: 'm', repeats: [rep(4, 'li.tab')] },
    { section: 'footer', repeats: [rep(2, 'li')] },
  ],
};

test('sections sharing one name: each repeat group is checked against the block at its own position', () => {
  // positions 1 and 3 among the non-chrome sections; the hero (0) and the plain section (2) hold no units
  const instances = [inst('hero', 0), inst('cards', 3), inst('text', 0), inst('tabs', 4)];
  const found = checkUnits(SAME_NAME, instances);
  assert.deepEqual(lines(found, 'fail'), []);
  const ok = lines(found, 'ok');
  assert.equal(ok.length, 2);
  assert.match(ok[0], /^units: "m" #2 → block cards renders ≥3 — rendered 3 /);
  assert.match(ok[1], /^units: "m" #4 → block tabs renders ≥4 — rendered 4 /);
});

test('a short block fails against its own instance, not against the hero', () => {
  const instances = [inst('hero', 9), inst('cards', 3), inst('text', 0), inst('tabs', 2)];
  const found = checkUnits(SAME_NAME, instances);
  const fail = lines(found, 'fail');
  assert.equal(fail.length, 1);
  assert.match(fail[0], /^units: "m" #4 → block tabs renders ≥4 — rendered 2 /);
  assert.equal(lines(found, 'ok').length, 1);
});

// A member's composition as section-schema writes it.
const unit = (headings = 0, ctas = 0, imgs = 0, textRuns = 1) => ({ headings, ctas, imgs, textRuns });

test('a run of prose paragraphs is no repeat unit: its count is not held to the block; card groups still are', () => {
  const schema = {
    sections: [
      { section: 'm', repeats: [{ ...rep(2, 'DIV.card'), unit: unit(0, 0, 0, 5) }, { ...rep(2, 'P.lead'), unit: unit(0, 0, 0, 2) }] },
      { section: 'm', repeats: [{ ...rep(6, 'P.lead'), unit: unit(0, 0, 0, 0) }] },
      { section: 'm', repeats: [{ ...rep(4, 'P.lead'), unit: unit(0, 0, 0, 1), members: [unit(), unit(), unit(0, 0, 0, 3), unit()] }] },
      { section: 'm', repeats: [{ ...rep(3, 'DIV.card'), unit: unit(0, 0, 1, 1) }] },
    ],
  };
  const found = checkUnits(schema, [inst('columns', 2), inst('accordion', 2), inst('text', 3), inst('cards', 2)]);
  assert.deepEqual(lines(found, 'ok'), [lines(found, 'ok')[0]]);
  assert.match(lines(found, 'ok')[0], /^units: "m" #1 → block columns renders ≥2 — rendered 2 /, 'the card pair wants 2, not the prose pair\'s count');
  assert.deepEqual(lines(found, 'fail').map((l) => l.replace(/ \(.*$/, '')), ['units: "m" #4 → block cards renders ≥3 — rendered 2']);
});

test('isItemGroup: item tags and card-like classes; a prose tag only with a heading, an image or a link in every member; another tag with a heading, image, link or two text runs', () => {
  for (const sel of ['LI.', 'ARTICLE.post', 'A.tile', 'DIV.card', 'DIV.teaser-item', 'SECTION.product-tile', 'DIV.news-item']) assert.ok(isItemGroup({ unitSelector: sel, unit: unit(0, 0, 0, 0) }), sel);
  assert.ok(isItemGroup({ unitSelector: 'P.lead', unit: unit(0, 1, 0, 1) }), 'a run of linked paragraphs is a link list: still held');
  assert.ok(!isItemGroup({ unitSelector: 'P.lead', unit: unit(0, 0, 0, 3) }), 'prose, however many runs');
  assert.ok(isItemGroup({ unitSelector: 'P.logo', unit: unit(0, 0, 1, 0) }));
  assert.ok(isItemGroup({ unitSelector: 'DIV.col', unit: unit(1, 0, 0, 1) }));
  assert.ok(isItemGroup({ unitSelector: 'DIV.stat', unit: unit(0, 0, 0, 2) }), 'number and label');
  assert.ok(!isItemGroup({ unitSelector: 'DIV.wrap', unit: unit(0, 0, 0, 1) }));
  assert.ok(!isItemGroup({ unitSelector: 'DIV.col', unit: unit(1), members: [unit(1), unit(0, 0, 0, 1)] }), 'every member, not just the first');
  assert.ok(!isItemGroup({ unitSelector: 'DIV.cardinal', unit: unit(0, 0, 0, 1) }), 'a class word, not a substring');
});

test('distinct names resolve to the same positions as shared ones', () => {
  const named = {
    sections: SAME_NAME.sections.map((s, i) => (['header', 'footer'].includes(s.section) ? s : { ...s, section: `s${i}` })),
  };
  const instances = [inst('hero', 0), inst('cards', 3), inst('text', 0), inst('tabs', 4)];
  const found = checkUnits(named, instances);
  assert.deepEqual(lines(found, 'fail'), []);
  assert.deepEqual(lines(found, 'ok').map((t) => t.match(/→ block (\w+)/)[1]), ['cards', 'tabs']);
});

test('the unit count is the densest of grid kids, unit headings and the unitSelector tag', () => {
  const schema = { sections: [{ section: 'm', repeats: [rep(5, 'article.card')] }] };
  assert.equal(lines(checkUnits(schema, [inst('cards', 1, { tagCounts: { article: 5 } })]), 'ok').length, 1);
  assert.equal(lines(checkUnits(schema, [inst('cards', 1, { headingUnits: 5 })]), 'ok').length, 1);
  assert.equal(lines(checkUnits(schema, [inst('cards', 1, { tagCounts: { li: 9 } })]), 'fail').length, 1);
});

test('with a join, a slot is held to the block in its joined section, not to the block at its order', () => {
  // s01 is default content (no block), so by order s02 would be held to the tabs block
  const schema = { sections: [{ section: 'm', slot: 's01', repeats: [] }, { section: 'm', slot: 's02', repeats: [rep(3, 'article.card')] }, { section: 'm', slot: 's03', repeats: [rep(4, 'li.tab')] }] };
  const instances = [inst('cards', 3, { section: 1 }), inst('tabs', 4, { section: 2 })];
  const join = { sections: [{ slot: 's01', index: 0 }, { slot: 's02', index: 1 }, { slot: 's03', index: 2 }, { slot: 'header', selector: 'header' }] };
  const found = checkUnits(schema, instances, join);
  assert.deepEqual(lines(found, 'fail'), []);
  assert.deepEqual(lines(found, 'ok').map((t) => t.match(/^units: "(\w+)" → block (\w+)/).slice(1)), [['s02', 'cards'], ['s03', 'tabs']]);
  const lost = checkUnits(schema, instances, { sections: [{ slot: 's02', index: 1 }] });
  assert.deepEqual(lines(lost, 'warn'), ['schema section "s03" (repeats) is not in the join — verify manually']);
  assert.deepEqual(lines(checkUnits(schema, [inst('cards', 3, { section: 1 })], join), 'warn'), ['schema section "s03" (repeats) has no block in joined section 2 — verify manually']);
});

test('a repeat group with no block at its position, or in chrome, warns instead of checking another block', () => {
  const found = checkUnits(SAME_NAME, [inst('hero', 0), inst('cards', 3)]);
  assert.deepEqual(lines(found, 'warn'), [
    'schema section "m" (repeats) has no matching page block by order — verify manually',
    'schema section "footer" (repeats) has no matching page block by order — verify manually',
  ]);
  assert.equal(lines(found, 'ok').length, 1);
});

test('groups below 2 units and a schema without sections check nothing', () => {
  assert.deepEqual(checkUnits({ sections: [{ section: 'm', repeats: [rep(1)] }] }, [inst('x')]), []);
  assert.deepEqual(checkUnits(null, []), []);
  assert.deepEqual(checkUnits({}, []), []);
});

test('--h1 holds the page to the source\'s count: 0 or 2 pass when the source has them, 1 is the default', () => {
  assert.equal(h1Check(1).pass, true);
  assert.equal(h1Check(0).pass, false);
  assert.equal(h1Check(0, 0).pass, true);
  assert.equal(h1Check(2, 2).pass, true);
  assert.equal(h1Check(1, 2).pass, false);
});

test('a block in a closed tab panel is skipped, not failed, by the non-empty render check', () => {
  const [open, closed, empty] = renderChecks([
    { name: 'cards', height: 300, kids: 4 },
    { name: 'cards', height: 0, kids: 4, inClosedPanel: true },
    { name: 'cards', height: 0, kids: 4 },
  ]);
  assert.deepEqual([open.pass, closed.pass, empty.pass], [true, true, false]);
  assert.match(closed.detail, /closed tab panel/);
});

test('--help: exit 0 and the usage header, before any browser or file work', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^skills\/deploy\/scripts\/qa-gate\.mjs — the stock Local-QA assertion gate/);
  assert.match(r.stdout, /matched by ORDER among\s+the non-chrome/);
  assert.equal(r.stderr, '');
});

// qa-gate names a missing playwright first; the sizing checks run where playwright resolves (a project copy).
const PW = spawnSync(process.execPath, ['--input-type=module', '-e', "import('playwright').then(() => process.exit(0), () => process.exit(1))"], { cwd: dirname(SCRIPT) }).status === 0;
test('no sizing model is exit 2 naming the capture (never a 2560 / 1340 default); the old --design names its replacement', { skip: !PW && 'playwright not importable here' }, () => {
  const cwd = mkdtempSync(join(tmpdir(), 'qa-gate-'));
  try {
    const r = spawnSync(process.execPath, [SCRIPT, 'http://localhost:1/page.html'], { encoding: 'utf8', cwd });
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /no sizing model at stardust\/replica\/sizing\.json — run cap-probe\.mjs <archetype-url>… --write-sizing first .*; or pass --no-cap/);
    mkdirSync(join(cwd, 'stardust/replica'), { recursive: true });
    writeFileSync(join(cwd, 'stardust/replica/sizing.json'), JSON.stringify({ probeWidth: 2560 }));
    const noCmw = spawnSync(process.execPath, [SCRIPT, 'http://localhost:1/page.html'], { encoding: 'utf8', cwd });
    assert.equal(noCmw.status, 2); assert.match(noCmw.stderr, /has no containerMaxWidth/);
    const old = spawnSync(process.execPath, [SCRIPT, 'http://localhost:1/page.html', '--design', 'DESIGN.json'], { encoding: 'utf8', cwd });
    assert.equal(old.status, 2); assert.match(old.stderr, /--design is gone: .* use --sizing <file> \(or --no-cap/);
  } finally { rmSync(cwd, { recursive: true, force: true }); }
});

// Per slot: the page's photos (img + painted background photos) and its rows of units, held to the schema's.
const AZ = { sections: [
  { section: 'm', slot: 's05', photos: 5, rows: [{ n: 3, h: 500 }, { n: 2, h: 500 }] },
  { section: 'm', slot: 's09', photos: 1, rows: [] },
] };

test('a section that publishes fewer photos than the page fails, naming its slot', () => {
  const found = checkSections(AZ, { s05: { photos: 5, rows: [{ n: 3, h: 500 }, { n: 2, h: 500 }] }, s09: { photos: 0, rows: [] } });
  const fail = lines(found, 'fail');
  assert.equal(fail.length, 1);
  assert.match(fail[0], /^photos: "s09" renders 0 — the page has 1/);
});

test('cards per row: one row of 5 where the page has 3 then 2 fails', () => {
  const found = checkSections(AZ, { s05: { photos: 5, rows: [{ n: 5, h: 700 }] }, s09: { photos: 1, rows: [] } });
  const fail = lines(found, 'fail');
  assert.equal(fail.length, 1);
  assert.match(fail[0], /^rows: "s05" renders 5 per row — the page has 3, 2/);
});

test('card height: a row more than 10% taller or shorter than the page fails; within 10% passes', () => {
  const off = lines(checkSections(AZ, { s05: { photos: 5, rows: [{ n: 3, h: 500 }, { n: 2, h: 600 }] }, s09: { photos: 1, rows: [] } }), 'fail');
  assert.equal(off.length, 1);
  assert.match(off[0], /^card height: "s05" row 2 is 600px — the page's is 500px/);
  const near = checkSections(AZ, { s05: { photos: 5, rows: [{ n: 3, h: 540 }, { n: 2, h: 460 }] }, s09: { photos: 1, rows: [] } });
  assert.deepEqual(lines(near, 'fail'), []);
});

test('buttons: a row whose cards line their buttons up on the page fails when the published cards don\'t; a page row that doesn\'t line them up holds nothing', () => {
  const fl = { sections: [{ section: 'm', slot: 's05', photos: 4, rows: [{ n: 4, h: 600, floor: true }] }] };
  const loose = lines(checkSections(fl, { s05: { photos: 4, rows: [{ n: 4, h: 600 }] } }), 'fail');
  assert.equal(loose.length, 1);
  assert.match(loose[0], /^buttons: "s05" row 1 doesn't line its cards' buttons up — the page sets them at the foot of each card/);
  assert.deepEqual(lines(checkSections(fl, { s05: { photos: 4, rows: [{ n: 4, h: 600, floor: true }] } }), 'fail'), []);
  const free = { sections: [{ section: 'm', slot: 's05', photos: 4, rows: [{ n: 4, h: 600 }] }] };
  assert.deepEqual(lines(checkSections(free, { s05: { photos: 4, rows: [{ n: 4, h: 600 }] } }), 'fail'), []);
});

test('a single-column section is not held to rows; a slot missing from the page is a warning; an older schema is skipped', () => {
  const one = { sections: [{ section: 'm', slot: 's02', photos: 0, rows: [{ n: 1, h: 90 }, { n: 1, h: 90 }] }] };
  assert.deepEqual(checkSections(one, { s02: { photos: 0, rows: [] } }).filter((f) => f.kind !== 'ok'), []);
  const gone = checkSections(AZ, { s09: { photos: 1, rows: [] } });
  assert.match(lines(gone, 'warn')[0], /^"s05" is not on the page \(no main \[data-slot="s05"\]\)/);
  assert.deepEqual(checkSections({ sections: [{ section: 'm', slot: 's01', imgCount: 2 }] }, { s01: { photos: 0, rows: [] } }), []);
});

test('measureSection counts background photos and groups units into rows', { skip: !PW && 'playwright not importable here' }, async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const card = (h) => `<div style="height:${h}px"><h3>t</h3><p>x</p></div>`;
    await page.setContent(`<section id="s">
      <div style="width:600px;height:300px;background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=) center/cover"></div>
      <div style="width:20px;height:20px;background:url(data:image/gif;base64,R0lGODlhAQABAAAAACw=)"></div>
      <img src="data:image/gif;base64,R0lGODlhAQABAAAAACw=" width="10" height="10">
      <div style="display:flex;flex-direction:column"><h2>Regions</h2>
        <div style="display:grid;grid-template-columns:1fr 1fr 1fr">${card(400)}${card(400)}${card(400)}</div>
        <div style="display:grid;grid-template-columns:1fr 1fr">${card(380)}${card(380)}</div>
      </div></section>`);
    const m = await page.evaluate(measureSection, '#s');
    assert.equal(m.photos, 2);
    assert.deepEqual(m.rows, [{ n: 3, h: 400 }, { n: 2, h: 380 }]);
  } finally { await browser.close(); }
});

test('measureSection marks a row floor when every card\'s last button shares a bottom edge', { skip: !PW && 'playwright not importable here' }, async () => {
  const { chromium } = await import('playwright');
  const browser = await chromium.launch();
  try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    const card = (lines, flex) => `<div style="${flex ? 'display:flex;flex-direction:column;' : ''}"><h3>t</h3><p style="height:${lines * 20}px">x</p><p style="${flex ? 'margin-top:auto' : ''}"><a href="#">More</a></p></div>`;
    const row = (flex) => `<div style="display:grid;grid-template-columns:1fr 1fr 1fr">${card(3, flex)}${card(6, flex)}${card(4, flex)}</div>`;
    await page.setContent(`<section id="a">${row(true)}</section><section id="b">${row(false)}</section>`);
    assert.equal((await page.evaluate(measureSection, '#a')).rows[0].floor, true);
    assert.equal((await page.evaluate(measureSection, '#b')).rows[0].floor, undefined);
  } finally { await browser.close(); }
});
