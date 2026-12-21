#!/usr/bin/env node
// skills/reskin/scripts/test/live-widget.test.mjs — a live data widget (form fields AND script-drawn charts) is found
// on the source only with that evidence and never holds the content around it; its rendered counterpart is the one
// headingless section with the same fields and first text; dom-equality measures both pages without the pair and
// writes the evidence slot-coverage reads; without a counterpart nothing is n/a. Run: node <this file> (the browser
// checks skip where playwright is not importable).
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { aroundWidget, findRenderedWidgets, findSourceWidgets, readWidgets, renderedKey, renderedWidgetContent, setWidgetsHidden, widgetFile, writeWidgets, CHART_AREA, CHART_SHAPES, LEAD } from '../live-widget.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

await check('renderedKey: a file path from the project root, a URL\'s path; widgetFile sits beside the report, one per render', () => {
  assert.equal(renderedKey('stardust/migrated/a.html'), 'stardust/migrated/a.html');
  assert.equal(renderedKey('http://127.0.0.1:4100/stardust/migrated/a.html'), 'stardust/migrated/a.html');
  assert.equal(dirname(widgetFile('/x/gates/p/migrated/dom-equality.md', 'a.html')), '/x/gates/p/migrated');
  assert.notEqual(widgetFile('/r/a.md', 'a.html'), widgetFile('/r/a.md', 'b.html'));
});
await check('writeWidgets / readWidgets: the evidence for one render; another render\'s file is never read', () => {
  const d = mkdtempSync(join(tmpdir(), 'lw-')); const report = join(d, 'dom-equality.md');
  try {
    writeWidgets(report, 'p.html', { at: 't', widgets: [{ slot: 's05', fields: { 'input:text': 6 }, charts: 2, canvas: 1, lead: '40 Substances', labels: [] }] });
    assert.equal(readWidgets(report, 'p.html').widgets[0].slot, 's05');
    assert.equal(readWidgets(report, 'q.html'), null);
    writeFileSync(widgetFile(report, 'p.html'), 'not json');
    assert.equal(readWidgets(report, 'p.html'), null, 'unreadable evidence is none');
  } finally { rmSync(d, { recursive: true, force: true }); }
});

await check('aroundWidget: the slot text before the widget\'s lead and from the text after it on; else without the counterpart\'s text; null when neither places it', () => {
  const slot = 'Dashboard Intro 40 Substances Aquatic No Detect 50.48% Explore the latest data';
  assert.deepEqual(aroundWidget(slot, { lead: '40 Substances Aquatic', after: 'Explore the latest' }), ['DashboardIntro', 'Explorethelatestdata']);
  assert.deepEqual(aroundWidget(slot, { lead: '40 Substances Aquatic', after: 'Next section' }), ['DashboardIntro'], 'the text after the widget is in a later slot: the widget ends this one');
  assert.deepEqual(aroundWidget(slot, { lead: '41 Substances', widgetText: '40 Substances  Aquatic No Detect 50.48%' }), ['DashboardIntro', 'Explorethelatestdata'], 'a lead the slot lacks: placed by the counterpart\'s own text');
  assert.equal(aroundWidget(slot, { lead: '41 Substances', widgetText: 'xaxis yaxis' }), null);
  assert.equal(aroundWidget('Dashboard Intro', {}), null);
});

const rects = (n) => Array.from({ length: n }, (_, i) => `<rect x="${i * 20}" y="0" width="10" height="${50 + i}"/>`).join('');
const widget = (lead = '40 Substances') => `<div class="embed"><div class="app"><button>${lead}</button><button>Aquatic</button><input type="text" value="40"><input type="text" value="231">
  <svg width="300" height="234" aria-label="A chart.">${rects(12)}</svg><canvas width="300" height="200" style="width:300px;height:200px"></canvas><table><tr><td>No Detect 50.48%</td></tr></table></div></div>`;
const SOURCE = `<main id="main"><div class="page"><h2>EcoPharmacoVigilance Dashboard</h2><p>Due to data capacity limitations</p>${widget()}<p>Explore the latest data</p></div></main>`;
const DECOR = `<main id="main"><form><input type="search" name="q"></form><svg width="300" height="200">${rects(4)}</svg><p>Body</p></main>`;
const HEADED = `<main id="main"><div class="card"><h3>Calculator</h3><input type="text"><svg width="300" height="234">${rects(12)}</svg></div></main>`;
const RENDERED = (body) => `<!doctype html><html><head><title>t</title></head><body><main><section data-slot="s01"><h2>EcoPharmacoVigilance Dashboard</h2><p>Due to data capacity limitations</p></section>${body}<section data-slot="s03"><p>Explore the latest data</p></section></main></body></html>`;
const FLAT = '<section data-slot="s02"><div><button>40 Substances</button><button>Aquatic</button><input type="text"><input type="text"><p>No Detect 50.482 xaxis yaxis</p></div></section>';
// a merged slot (re-scoped capture): the heading and intro sit in the widget's section, around its counterpart
const MERGED = '<section data-slot="s02"><h2>EcoPharmacoVigilance Dashboard</h2><p>Due to data capacity limitations</p><div class="app"><button>40 Substances</button><button>Aquatic</button><input type="text"><input type="text"><table><tr><td>No Detect 50.482 xaxis yaxis</td></tr></table></div></section>';
const RENDERED_MERGED = (body = MERGED) => `<!doctype html><html><head><title>t</title></head><body><main>${body}<section data-slot="s03"><p>Explore the latest data</p></section></main></body></html>`;
const ARGS = { scopes: ['#main'], area: CHART_AREA, shapes: CHART_SHAPES, lead: LEAD };

let playwright = null;
try { playwright = await import('playwright'); } catch { console.log('skip  browser checks (playwright not importable here)'); }
if (playwright) {
  const browser = await playwright.chromium.launch();
  const at = async (html) => { const p = await browser.newPage({ viewport: { width: 1440, height: 900 } }); await p.setContent(html); return p; };
  await check('findSourceWidgets: fields and a drawn chart are one widget, grown to the embed and no further — the heading and paragraphs around it stay out', async () => {
    const p = await at(SOURCE);
    const ws = await p.evaluate(findSourceWidgets, ARGS);
    assert.deepEqual(ws.map((w) => ({ fields: w.fields, charts: w.charts, canvas: w.canvas, lead: w.lead })), [{ fields: { 'input:text': 2 }, charts: 1, canvas: 1, lead: '40 SubstancesAquatic No ' }]);
    assert.equal(await p.evaluate(() => document.querySelector('[data-live-widget]').className), 'embed');
    await p.close();
  });
  await check('findSourceWidgets: no widget without both — a search field beside a decorative svg; a chart and a field under a heading', async () => {
    for (const html of [DECOR, HEADED]) { const p = await at(html); assert.deepEqual(await p.evaluate(findSourceWidgets, ARGS), [], html.slice(0, 40)); await p.close(); }
  });
  await check('findRenderedWidgets: the one headingless section with the same fields and first text; none with a heading, other fields or two matches', async () => {
    const want = [{ i: 0, fields: { 'input:text': 2 }, lead: '40 Substances Aquatic No'.slice(0, 13) }];
    for (const [body, slot] of [[FLAT, 's02'], [FLAT.replace('<div>', '<div><h3>Tool</h3>'), null], [FLAT.replace('<input type="text">', ''), null], [FLAT + FLAT.replace('s02', 's04'), null]]) {
      const p = await at(RENDERED(body));
      const [r] = await p.evaluate(findRenderedWidgets, { scope: 'main', wants: want });
      assert.equal(r.slot, slot, body.slice(0, 60));
      await p.close();
    }
  });
  await check('findRenderedWidgets: in a section with a heading and intro, the counterpart is the element holding the fields — not the section; two such elements are no match', async () => {
    const want = [{ i: 0, fields: { 'input:text': 2 }, lead: '40 Substances' }];
    let p = await at(RENDERED_MERGED());
    const [r] = await p.evaluate(findRenderedWidgets, { scope: 'main', wants: want });
    assert.equal(r.slot, 's02');
    assert.deepEqual(await p.evaluate(renderedWidgetContent), [{ i: 0, whole: false, text: '40 SubstancesAquatic No Detect 50.482 xaxis yaxis', srcs: [] }]);
    assert.equal(await p.evaluate(() => document.querySelector('[data-live-widget]').className), 'app');
    await p.close();
    p = await at(RENDERED_MERGED(MERGED.replace('</section>', '<div class="app"><button>40 Substances</button><input type="text"><input type="text"></div></section>')));
    assert.equal((await p.evaluate(findRenderedWidgets, { scope: 'main', wants: want }))[0].found, false, 'two candidates: none');
    await p.close();
    p = await at(RENDERED(FLAT));
    await p.evaluate(findRenderedWidgets, { scope: 'main', wants: want });
    assert.equal((await p.evaluate(renderedWidgetContent))[0].whole, true, 'a headingless section is its whole section, as before');
    await p.close();
  });
  await check('setWidgetsHidden: hides the marked elements and gives back their own style', async () => {
    const p = await at('<main><div data-live-widget="0" style="color: red">x</div><div data-live-widget="1">y</div></main>');
    await p.evaluate(setWidgetsHidden, true);
    assert.equal(await p.evaluate(() => document.querySelector('main').innerText.trim()), '');
    await p.evaluate(setWidgetsHidden, false);
    assert.deepEqual(await p.evaluate(() => [...document.querySelectorAll('[data-live-widget]')].map((e) => [getComputedStyle(e).display, e.style.color, e.getAttribute('style')])), [['block', 'red', 'color: red;'], ['block', '', null]]);
    await p.close();
  });
  await browser.close();

  // dom-equality end to end on files: the widget and its counterpart are n/a, the rest byte-compared; no counterpart, compared as is.
  const domEq = join(HERE, '..', 'dom-equality.mjs');
  const d = mkdtempSync(join(tmpdir(), 'lw-de-'));
  const run = (rendered) => {
    writeFileSync(join(d, 'source.html'), `<!doctype html><html><body>${SOURCE}</body></html>`);
    writeFileSync(join(d, 'rendered.html'), RENDERED(rendered));
    const r = spawnSync(process.execPath, [domEq, '--source', join(d, 'source.html'), '--source-scope', '#main', '--rendered', join(d, 'rendered.html'), '--report', join(d, 'dom-equality.md')], { encoding: 'utf8' });
    return { status: r.status, md: readFileSync(join(d, 'dom-equality.md'), 'utf8'), ev: readWidgets(join(d, 'dom-equality.md'), join(d, 'rendered.html')), err: r.stderr };
  };
  try {
    await check('dom-equality: a live widget with its counterpart is n/a on both sides; the text around it still byte-compares; the evidence names the slot', async () => {
      const r = run(FLAT);
      assert.match(r.md, /\| Visible text \(normalized chars\) \| (\d+) \| \1 \| PASS \|/, r.err);
      assert.match(r.md, /Live data widgets \(n\/a/);
      assert.deepEqual(r.ev.widgets.map((w) => w.slot), ['s02']);
    });
    await check('dom-equality: text around the widget the render drops still fails', async () => {
      writeFileSync(join(d, 'source.html'), `<!doctype html><html><body>${SOURCE}</body></html>`);
      writeFileSync(join(d, 'rendered.html'), RENDERED(FLAT).replace('<p>Explore the latest data</p>', '<p>Explore</p>'));
      const r = spawnSync(process.execPath, [domEq, '--source', join(d, 'source.html'), '--source-scope', '#main', '--rendered', join(d, 'rendered.html'), '--report', join(d, 'dom-equality.md')], { encoding: 'utf8' });
      assert.equal(r.status, 1); assert.match(readFileSync(join(d, 'dom-equality.md'), 'utf8'), /\| Visible text[^\n]*FAIL/);
    });
    await check('dom-equality: no counterpart on the render — nothing is n/a, the widget\'s text is compared and fails, and the evidence is empty', async () => {
      const r = run(FLAT.replace(/<input type="text">/g, ''));
      assert.match(r.md, /\| Visible text[^\n]*FAIL/);
      assert.match(r.md, /judged: not every one has its counterpart/);
      assert.deepEqual(r.ev.widgets, []);
    });
    await check('slot-coverage: reads the evidence beside its report — the widget slot\'s text is n/a while the render shows the counterpart; no evidence, it is judged and fails', async () => {
      run(FLAT);
      const sc = join(HERE, '..', 'slot-coverage.mjs');
      const slot = (id, visibleText) => ({ slot: id, visibleText, ctas: [], images: [] });
      writeFileSync(join(d, 'model.json'), JSON.stringify({ metadata: { title: 't', description: '', canonical: '', ogTags: {}, twitterTags: {}, jsonLd: [] }, sections: [slot('s01', 'EcoPharmacoVigilance Dashboard Due to data capacity limitations'), slot('s02', '40 Substances Aquatic No Detect 50.48%'), slot('s03', 'Explore the latest data')] }));
      const cover = () => { spawnSync(process.execPath, [sc, '--model', join(d, 'model.json'), '--rendered', join(d, 'rendered.html'), '--report', join(d, 'slot-coverage.md')], { encoding: 'utf8' }); return readFileSync(join(d, 'slot-coverage.md'), 'utf8'); };
      const withEv = cover();
      assert.match(withEv, /- n\/a s02 text present — live data widget/);
      assert.match(withEv, /- \[x\] s01 text present/); assert.match(withEv, /- \[x\] s03 text present/);
      rmSync(widgetFile(join(d, 'dom-equality.md'), join(d, 'rendered.html')));
      assert.match(cover(), /- \[ \] s02 text present/);
    });
    await check('merged slot: dom-equality judges the heading and intro around the widget and passes; slot-coverage holds only the widget\'s text n/a and fails when the intro is dropped', async () => {
      writeFileSync(join(d, 'source.html'), `<!doctype html><html><body>${SOURCE}</body></html>`);
      const de = (html) => { writeFileSync(join(d, 'rendered.html'), html); return spawnSync(process.execPath, [domEq, '--source', join(d, 'source.html'), '--source-scope', '#main', '--rendered', join(d, 'rendered.html'), '--report', join(d, 'dom-equality.md')], { encoding: 'utf8' }); };
      const ok = de(RENDERED_MERGED());
      const md = readFileSync(join(d, 'dom-equality.md'), 'utf8');
      assert.match(md, /\| Visible text \(normalized chars\) \| (\d+) \| \1 \| PASS \|/, ok.stderr);
      assert.deepEqual(readWidgets(join(d, 'dom-equality.md'), join(d, 'rendered.html')).widgets.map((w) => w.slot), ['s02']);
      const sc = join(HERE, '..', 'slot-coverage.mjs');
      writeFileSync(join(d, 'model.json'), JSON.stringify({ metadata: { title: 't', description: '', canonical: '', ogTags: {}, twitterTags: {}, jsonLd: [] }, sections: [{ slot: 's02', visibleText: 'EcoPharmacoVigilance Dashboard Due to data capacity limitations 40 Substances Aquatic No Detect 50.482 xaxis yaxis', ctas: [], images: [] }, { slot: 's03', visibleText: 'Explore the latest data', ctas: [], images: [] }] }));
      const cover = () => { spawnSync(process.execPath, [sc, '--model', join(d, 'model.json'), '--rendered', join(d, 'rendered.html'), '--report', join(d, 'slot-coverage.md')], { encoding: 'utf8' }); return readFileSync(join(d, 'slot-coverage.md'), 'utf8'); };
      const good = cover();
      assert.match(good, /- n\/a s02 live data widget text — live data widget/);
      assert.match(good, /- \[x\] s02 text present \(outside the live data widget\)/);
      // the render drops the intro: the widget is still n/a, the intro is not
      const evFile = widgetFile(join(d, 'dom-equality.md'), join(d, 'rendered.html')); const ev = readFileSync(evFile, 'utf8');
      writeFileSync(join(d, 'rendered.html'), RENDERED_MERGED(MERGED.replace('<p>Due to data capacity limitations</p>', '')));
      writeFileSync(widgetFile(join(d, 'dom-equality.md'), join(d, 'rendered.html')), ev);
      assert.match(cover(), /- \[ \] s02 text present \(outside the live data widget\)/);
    });
  } finally { rmSync(d, { recursive: true, force: true }); }
}

if (failed) { console.log(`\n${failed} failed`); process.exit(1); }
console.log('\nall passed');
