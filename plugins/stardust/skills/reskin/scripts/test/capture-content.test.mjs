#!/usr/bin/env node
// skills/reskin/scripts/test/capture-content.test.mjs — capture-content.mjs: --help answers before any I/O, and the
// slots of a scope never include a <script>, <style>, <noscript> or <template> child (a JSON-LD <script> in `main` is
// metadata, not a section), though JSON-LD still reaches metadata.jsonLd; a source-clamped feed card body keeps its
// line clamp (capture's lineClamp/clampGroup → stream-render's .clamp box, measured in Chromium); the model's embeds
// inventory and altFlags. The page cases run the CLI on a local file in
// plain Chromium (needs playwright; prints a skip line otherwise), with the text-less links a slot keeps as iconLinks.
// Run: node <this file>.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(HERE, '..', 'capture-content.mjs');
const scratch = mkdtempSync(join(tmpdir(), 'capture-content-'));
let failed = 0;
const check = async (name, fn) => { try { await fn(); console.log(`✓ ${name}`); } catch (e) { failed += 1; console.log(`✗ ${name}\n  ${e.message.split('\n').join('\n  ')}`); } };

const LD_PAGE = '{"@context":"https://schema.org","@type":"WebPage","name":"Home page"}';
const LD_ORG = '{"@context":"https://schema.org","@type":"Organization","name":"Org"}';
const page = (body) => `<!doctype html><html lang="en"><head><title>Home</title><script type="application/ld+json">${LD_ORG}</script></head><body>${body}</body></html>`;
const SECTIONS = '<section><h2>First section</h2><p>Alpha copy</p></section><section><h2>Second section</h2><p>Beta copy</p></section>';

const capture = (name, html, extra = []) => {
  const file = join(scratch, `${name}.html`);
  const out = join(scratch, `${name}-out`);
  writeFileSync(file, html);
  const r = spawnSync(process.execPath, [SCRIPT, '--url', pathToFileURL(file).href, '--out', out, ...extra], { encoding: 'utf8', cwd: scratch });
  const modelFile = join(out, 'content-model.json');
  return { ...r, model: existsSync(modelFile) ? JSON.parse(readFileSync(modelFile, 'utf8')) : null };
};

await check('--help answers with usage and exit 0, and writes nothing', () => {
  const r = spawnSync(process.execPath, [SCRIPT, '--help'], { encoding: 'utf8', cwd: scratch });
  assert.equal(r.status, 0, r.stderr);
  assert.match(r.stdout, /^usage: node capture-content\.mjs --url <page-url> --out <dir>/);
});

let playwrightOk = false;
try { await import('playwright'); playwrightOk = true; } catch { console.log('skip  capture-content against a page (playwright not importable here; run this test in an environment that has it)'); }

if (playwrightOk) {
  await check('a JSON-LD script in main is no slot: the sections are the two that hold text, and the JSON-LD is in metadata.jsonLd', () => {
    const r = capture('ld-in-main', page(`<main><script type="application/ld+json">${LD_PAGE}</script>${SECTIONS}</main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections.map((s) => s.headings.map((h) => h.text)), [['First section'], ['Second section']]);
    assert.ok(!JSON.stringify(r.model.sections).includes('@context'), 'no slot holds the JSON');
    assert.deepEqual(r.model.metadata.jsonLd.map((j) => j['@type']).sort(), ['Organization', 'WebPage'], 'both scripts are metadata');
    assert.ok(!r.model.visibleTextNormalized.includes('@context'));
  });

  await check('a script beside a single wrapper does not stop the descent into it: the wrapper\'s sections are the slots', () => {
    const r = capture('ld-beside-wrapper', page(`<main><div class="wrap">${SECTIONS}</div><script type="application/ld+json">${LD_PAGE}</script></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections.map((s) => s.headings.map((h) => h.text)), [['First section'], ['Second section']]);
    assert.equal(r.model.metadata.jsonLd.length, 2);
  });

  await check('style, noscript and template children of the scope are no slots either', () => {
    const r = capture('other-hidden', page(`<main><style>.x { color: red; }</style><template><p>Template copy</p></template><noscript>Enable scripts</noscript>${SECTIONS}</main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.model.sections.length, 2);
    assert.deepEqual(r.model.sections.map((s) => s.headings[0].text), ['First section', 'Second section']);
  });

  await check('a text-less link is an iconLink named by aria-label, title, img alt, svg title or its host; ctas keep the texted ones', () => {
    const svg = (t) => `<svg width="24" height="24" viewBox="0 0 24 24">${t ? `<title>${t}</title>` : ''}<rect width="24" height="24"/></svg>`;
    const icons = [
      `<a href="https://www.facebook.com/sample" aria-label="Facebook">${svg()}</a>`,
      `<a href="https://x.example/sample" title="X">${svg()}</a>`,
      '<a href="/crest"><img alt="Crest" width="24" height="24" src="data:image/gif;base64,R0lGODlhAQABAAAAACw="></a>',
      `<a href="https://www.instagram.com/sample">${svg('Instagram')}</a>`,
      `<a href="https://www.youtube.com/sample">${svg()}</a>`,
      `<a href="https://hidden.example/" style="display:none">${svg()}</a>`,
    ].join('');
    const r = capture('icon-links', page(`<footer><section><h2>Follow us</h2><p><a href="/contact">Contact</a></p>${icons}</section></footer>`), ['--scope', 'footer!']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [s] = r.model.sections;
    assert.deepEqual(s.ctas.map((a) => a.text), ['Contact']);
    assert.deepEqual(s.iconLinks.map((a) => [a.label, a.href]), [
      ['Facebook', 'https://www.facebook.com/sample'], ['X', 'https://x.example/sample'], ['Crest', '/crest'],
      ['Instagram', 'https://www.instagram.com/sample'], ['youtube.com', 'https://www.youtube.com/sample'],
    ]);
    assert.match(s.iconLinks[2].absHref, /^file:.*\/crest$/);
  });

  await check('0.41 structure: tables as rows, disclosures with rest state (read before the ledger opens them), glyphs, sr-only, image width', () => {
    const ledger = join(scratch, 'open-all.mjs');
    writeFileSync(ledger, `export const NORMALIZE = \`(() => { document.querySelectorAll('[aria-expanded]').forEach((b) => { b.setAttribute('aria-expanded', 'true'); const p = document.getElementById(b.getAttribute('aria-controls')); if (p) p.removeAttribute('hidden'); }); })()\`;\nexport const LEDGER = [{ id: 'N1', what: 'open every accordion', why: 'test' }];\n`);
    const acc = (id, open, title, body) => `<h3><button aria-expanded="${open}" aria-controls="${id}">${title} <span aria-hidden="true" style="font-family: 'Material Icons'">keyboard_arrow_down</span></button></h3><div id="${id}"${open ? '' : ' hidden'}><p>${body}</p></div>`;
    const body = `<main><section>
      <span style="position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)">Skip note</span>
      <h2>Facts</h2>
      <table><tr><th>Year</th><th>Count</th></tr><tr><td>2024</td><td><a href="/c">12</a></td></tr></table>
      ${acc('p1', false, 'Closed one', 'Closed body')}${acc('p2', true, 'Open one', 'Open body')}
      <p><img alt="Hero" width="640" height="320" src="data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7"></p>
    </section></main>`;
    const r = capture('structure', page(body), ['--normalize', ledger, '--scope', 'main section!']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [s] = r.model.sections;
    assert.equal(s.orderedVerified, true, 'the stream still tiles visibleText');
    const flat = (ns) => ns.flatMap((n) => [n, ...flat(n.children || [])]);
    const all = flat(s.ordered);
    const table = s.ordered.find((n) => n.kind === 'table');
    assert.deepEqual(table.rows.map((row) => row.map((c) => c.text)), [['Year', 'Count'], ['2024', '12']]);
    assert.equal(table.rows[0][0].header, true);
    assert.equal(table.rows[1][1].children[0].kind, 'cta');
    assert.ok(all.some((n) => n.text === 'Skip note' && n.srOnly), 'sr-only text is marked');
    const glyphs = all.filter((n) => n.text === 'keyboard_arrow_down');
    assert.equal(glyphs.length, 2); assert.ok(glyphs.every((g) => g.glyph && g.toggle), 'ligature is a glyph inside its toggle');
    assert.ok(all.some((n) => n.text === 'Closed one' && n.toggle === 'p1' && !n.toggleOpen), 'closed at rest');
    assert.ok(all.some((n) => n.text === 'Open one' && n.toggle === 'p2' && n.toggleOpen), 'open at rest');
    assert.deepEqual(s.ordered.find((n) => n.text === 'Closed body').panels, ['p1']);
    assert.equal(all.find((n) => n.kind === 'image').rw, 640);
  });

  // A social feed: each post body is clamped in the source (a -webkit-box wrapper holding text and a raw URL link).
  const CLAMP = 'display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 3; overflow: hidden';
  const LONG = 'Feed post body that runs on well past three lines of text in a narrow card. '.repeat(6).trim();
  const post = (k) => `<div class="post"><h3>Post ${k}</h3><div class="post-body" style="${CLAMP}">${LONG} <a href="https://feed.test/p/${k}">https://feed.test/p/${k}</a></div></div>`;
  const FEED = `<main><section><h2>Feed</h2><div class="posts" style="width: 320px">${[1, 2, 3].map(post).join('')}</div>
    <p class="teaser" style="display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden">${LONG}</p>
    <p class="plain" style="-webkit-line-clamp: 2">Not a box, not clamped.</p></section></main>`;
  await check('a source-clamped feed card body keeps its clamp: lineClamp + one clampGroup per clamped element on its stream nodes', () => {
    const r = capture('feed-clamp', page(FEED));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const ord = r.model.sections.flatMap((x) => x.ordered);
    const bodies = ord.filter((n) => n.kind === 'text' && n.parentClass === 'post-body');
    const links = ord.filter((n) => n.kind === 'cta');
    assert.equal(bodies.length, 3); assert.equal(links.length, 3);
    for (let k = 0; k < 3; k++) {
      assert.equal(bodies[k].lineClamp, 3); assert.equal(links[k].lineClamp, 3);
      assert.equal(bodies[k].clampGroup, links[k].clampGroup, 'the body text and its URL link clamp together');
    }
    assert.equal(new Set(bodies.map((b) => b.clampGroup)).size, 3, 'one group per post');
    assert.equal(ord.find((n) => n.kind === 'heading' && n.text === 'Post 1').lineClamp, undefined);
    assert.equal(ord.find((n) => n.kind === 'paragraph' && n.text.startsWith('Feed post')).lineClamp, 2, 'an element that clamps itself');
    assert.equal(ord.find((n) => n.kind === 'paragraph' && n.text.startsWith('Not a box')).lineClamp, undefined, 'line-clamp without a -webkit-box clamps nothing');
    assert.ok(r.model.sections.every((x) => x.orderedVerified));
  });

  await check('rendered from that model, the target clamps the card bodies too (3 lines in Chromium) and keeps every byte of their text', async () => {
    const r = capture('feed-clamp-render', page(FEED));
    const { render } = await import('../stream-render.mjs');
    const slug = 'feed';
    const out = render({ slug, model: r.model, tokens: { type: { family: 'sans-serif', body: { fontSize: '16px', lineHeight: '24px' } } }, mapping: { pages: { feed: { slots: { s02: { layout: 'cards', columns: 3 } } } } }, now: 'T' });
    assert.equal((out.html.match(/<div class="clamp" style="-webkit-line-clamp: 3">/g) || []).length, 3);
    assert.match(out.html, /<div class="clamp" style="-webkit-line-clamp: 2"><p class="lead">/);
    assert.match(out.html, /\.site-main \.clamp \{ display: -webkit-box; -webkit-box-orient: vertical; overflow: hidden; \}/);
    const { chromium } = await import('playwright');
    const browser = await chromium.launch();
    try {
      const pg = await browser.newPage({ viewport: { width: 1200, height: 900 } });
      await pg.setContent(out.html);
      const m = await pg.evaluate(() => [...document.querySelectorAll('.card .clamp')].map((c) => ({ h: c.getBoundingClientRect().height, sh: c.scrollHeight, lh: parseFloat(getComputedStyle(c.querySelector('p')).lineHeight), text: c.innerText })));
      assert.equal(m.length, 3);
      for (const c of m) {
        assert.ok(c.h <= 3 * c.lh + 1 && c.h >= 3 * c.lh - 1, `clamped to 3 lines: ${c.h}px at ${c.lh}px a line`);
        assert.ok(c.sh > c.h, 'the rest of the text is still there, hidden');
        assert.ok(c.text.includes('https://feed.test/p/'), 'the URL stays in innerText');
      }
    } finally { await browser.close(); }
  });

  await check('behaviour: a tray pinned to the bottom edge, its hidden tabs with two side-by-side panels as stream ranges, and a scroll box', () => {
    const lines = ['one', 'two', 'three', 'four', 'five'].map((w) => `<p>Line ${w}</p>`).join('');
    const r = capture('behaviour', page(`<main><section><h2>Plain</h2><p>Copy</p></section>`
      + `<section><h2>Scroll</h2><div style="max-height:60px;overflow-y:auto">${lines}</div></section></main>`
      + '<section id="isi" style="position:fixed;left:0;right:0;bottom:0;height:160px;overflow:hidden;background:#fff">'
      + '<h3>Safety information</h3><button aria-expanded="false">Show more</button>'
      + '<ul role="tablist" style="display:none"><li><a role="tab" href="#p1">Alpha</a></li><li><a role="tab" href="#p2">Beta</a></li></ul>'
      + '<div style="display:grid;grid-template-columns:1fr 1fr"><div id="p1" role="tabpanel"><h4>Alpha safety</h4><p>Alpha text</p></div>'
      + '<div id="p2" role="tabpanel"><h4>Beta safety</h4><p>Beta text</p></div></div></section>'), ['--scope', 'main,#isi!']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [plain, scroll, isi] = r.model.sections;
    assert.equal(plain.behaviour, undefined, 'a plain section has no behaviour');
    assert.deepEqual(scroll.behaviour, { scroll: { maxHeight: 60 } });
    assert.deepEqual(isi.behaviour.tray, { position: 'fixed', height: 160, toggle: true });
    assert.equal(isi.behaviour.scroll, undefined, 'the tray itself is not a scroll box');
    const { tabs } = isi.behaviour;
    assert.deepEqual({ ...tabs, panels: undefined }, { labels: ['Alpha', 'Beta'], visible: false, list: null, panels: undefined, columns: 2 });
    assert.deepEqual(tabs.panels.map(([a, b]) => isi.ordered.slice(a, b).map((n) => n.text)), [['Alpha safety', 'Alpha text'], ['Beta safety', 'Beta text']]);
  });

  await check('behaviour: an accordion\'s closed panels are captured as content, each item a header run then a panel run; a nav disclosure is not one', () => {
    const item = (n, hidden) => `<div class="item"><h3><button aria-controls="pa${n}">Question ${n}</button></h3>`
      + `<div id="pa${n}" class="${hidden ? 'shut' : ''}"><p>Answer ${n}</p></div></div>`;
    const r = capture('accordion', page('<style>.shut{display:none}</style><main>'
      + `<section><h2>FAQ</h2>${item(1, true)}${item(2, true)}</section>`
      + '<section><h2>More</h2><details><summary>Why</summary><p>Because</p></details><details open><summary>How</summary><p>Thus</p></details></section>'
      + '<section><h2>Menu</h2><nav><button aria-controls="m1">One</button><ul id="m1" hidden><li>a</li></ul><button aria-controls="m2">Two</button><ul id="m2" hidden><li>b</li></ul></nav></section>'
      + '</main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [faq, more, menu] = r.model.sections;
    const runs = (s) => s.behaviour.accordion.items.map(({ head, panel }) => [s.ordered.slice(...head).map((n) => n.text).join('|'), s.ordered.slice(...panel).map((n) => n.text).join('|')]);
    assert.deepEqual(runs(faq), [['Question 1', 'Answer 1'], ['Question 2', 'Answer 2']]);
    assert.match(faq.visibleText, /Answer 2/);
    assert.doesNotMatch(r.model.visibleTextNormalized, /Answer 1/, 'the panels close again after the capture');
    assert.deepEqual(runs(more), [['Why', 'Because'], ['How', 'Thus']]);
    assert.equal(menu.behaviour, undefined);
  });

  await check('header tiers: each list item names its list and the list\'s page box', () => {
    const r = capture('tiers', page('<header style="margin:0"><ul style="margin:0;height:30px"><li><a href="/p">Patients</a></li><li><a href="/h">HCPs</a></li></ul>'
      + '<div style="display:flex"><a href="/"><img alt="Logo" width="80" height="40" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'8\' height=\'4\'/%3E"></a>'
      + '<ul style="margin:0"><li><a href="/">Home</a></li></ul></div></header><main><section><h2>Body</h2><p>Copy</p></section></main>'), ['--scope', 'header!']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const items = r.model.sections[0].ordered.filter((n) => n.kind === 'listItem');
    assert.deepEqual(items.map((n) => n.list), [0, 0, 1]);
    assert.ok(items[0].listBottom <= items[2].listTop, `the first list (bottom ${items[0].listBottom}) sits above the second (top ${items[2].listTop})`);
  });

  await check('embeds: an iframe player, a Wistia player and a <video> are inventoried by identity (a player script naming the same video adds none); altFlags names non-descriptive alts', () => {
    const img = (alt, n) => `<img width="120" height="80" alt="${alt}" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8'%3E%3Ctext%3E${n}%3C/text%3E%3C/svg%3E">`;
    const r = capture('embeds', page(`<main><section><h2>Watch</h2><iframe width="560" height="315" data-src="https://www.youtube.com/embed/dQw4w9WgXcQ"></iframe>
      <div class="wistia_embed wistia_async_abc123def4" style="width:400px;height:225px"></div><script type="text/x-inert" src="https://fast.wistia.com/embed/medias/abc123def4.jsonp"></script></section>
      <section><h2>Gallery</h2><video preload="none" width="320" height="180" src="https://cdn.example.com/v/intro.mp4"></video>${img('icon', 1)}${img('IMG_1234.jpg', 2)}${img('A nurse with a patient', 3)}${img('', 4)}</section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.embeds.map((e) => `${e.slot} ${e.kind} ${e.key}`), ['s01 iframe youtube:dQw4w9WgXcQ', 's01 player wistia:abc123def4', 's02 video url:cdn.example.com/v/intro.mp4']);
    assert.deepEqual(r.model.altFlags.map((f) => `${f.slot} ${f.alt} ${f.reason}`), ['s02 icon generic', 's02 IMG_1234.jpg file-name']);
    assert.match(r.stdout, /alt flag \(generic\): s02 "icon"/);
  });
}

rmSync(scratch, { recursive: true, force: true });
if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log('all checks passed');
