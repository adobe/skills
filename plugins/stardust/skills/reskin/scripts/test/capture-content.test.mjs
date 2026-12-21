#!/usr/bin/env node
// skills/reskin/scripts/test/capture-content.test.mjs — capture-content.mjs: --help answers before any I/O, and the
// slots of a scope never include a <script>, <style>, <noscript> or <template> child (a JSON-LD <script> in `main` is
// metadata, not a section), though JSON-LD still reaches metadata.jsonLd; a source-clamped feed card body keeps its
// line clamp (capture's lineClamp/clampGroup → stream-render's .clamp box, measured in Chromium); the model's embeds
// inventory and altFlags; links with no href, tabs vs accordions (a stacked tablist, tabs with no tab markup, one
// item). The page cases run the CLI on a local file in
// plain Chromium (needs playwright; prints a skip line otherwise). Run: node <this file>.
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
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

  await check('small print: a paragraph or list item set clearly below the body copy size carries small; body copy does not', () => {
    const r = capture('small-print', page('<main><section><h2>COPD</h2><p>Body copy that runs long enough to be the page size.</p><p>More body copy.</p></section><section><h2>References</h2><p style="font-size:12px">Abbreviations: x</p><ul><li style="font-size:12px">Ref one</li></ul><p style="font-size:15px">Near body size</p></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const nodes = r.model.sections.flatMap((s) => s.ordered);
    const by = (t) => nodes.find((n) => n.text === t);
    assert.equal(by('Abbreviations: x').small, true);
    assert.equal(by('Ref one').small, true);
    assert.equal(by('More body copy.').small, undefined);
    assert.equal(by('Near body size').small, undefined, 'a size within 10% of the body copy is body copy');
  });

  await check('band tone: a dark band on a white page is dark, a pale band on a dark page is light, a band in the page colour has none', () => {
    const body = (bg) => `<main><section style="background:${bg};color:#888"><h2>Dark band</h2><p>Copy in the dark band.</p></section><section style="background:#fafafa"><h2>Pale band</h2><p>Copy in the pale band.</p></section><section><h2>Page band</h2><p>Copy on the page colour.</p></section></main>`;
    const r = capture('tone', page(body('#111')));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const tone = (m, h) => m.sections.find((s) => s.ordered.some((n) => n.text === h)).tone;
    assert.equal(tone(r.model, 'Dark band'), 'dark');
    assert.equal(tone(r.model, 'Pale band'), undefined, 'a near-white band on a white page is the page colour');
    assert.equal(tone(r.model, 'Page band'), undefined);
    const d = capture('tone-dark-page', page(body('#111')).replace('<body>', '<body style="background:#000">'));
    assert.equal(tone(d.model, 'Pale band'), 'light');
    assert.equal(tone(d.model, 'Page band'), undefined, 'a band in the page colour has no tone, even on a dark page');
  });

  await check('a large stat: copy at 1.6× the body size or more carries emphasis large; headings and body copy do not', () => {
    const r = capture('emphasis', page('<main><section><h2>Results</h2><p>Body copy that runs long enough to be the page size.</p><p>More body copy here.</p><p style="font-size:64px">72%</p><div><span style="font-size:48px">$45bn</span></div><p style="font-size:20px">Near body</p></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const nodes = r.model.sections.flatMap((s) => s.ordered);
    const by = (t) => nodes.find((n) => n.text === t);
    assert.equal(by('72%').emphasis, 'large');
    assert.equal(by('$45bn')?.emphasis, 'large');
    assert.equal(by('More body copy here.').emphasis, undefined);
    assert.equal(by('Near body').emphasis, undefined);
    assert.equal(by('Results').emphasis, undefined, 'a heading is already large');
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

  await check('behaviour: a swiper carousel records its real slides as stream ranges, each slide once; its clones are not content', () => {
    const sl = (k, dup) => `<div class="swiper-slide${dup ? ' swiper-slide-duplicate' : ''}"><h3>Slide ${k}</h3><p>Copy ${k}</p></div>`;
    const r = capture('carousel', page('<main><section><h2>Intro</h2><p>Copy</p></section><section><h2>Stories</h2><div class="swiper"><div class="swiper-wrapper">'
      + `${sl(3, true)}${sl(1)}${sl(2)}${sl(3)}${sl(1, true)}</div><div class="swiper-pagination"></div></div></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const s = r.model.sections[1];
    assert.equal(s.behaviour.carousel.slides.length, 3);
    assert.deepEqual(s.behaviour.carousel.slides.map((x) => s.ordered.slice(...x).map((n) => n.text)), [['Slide 1', 'Copy 1'], ['Slide 2', 'Copy 2'], ['Slide 3', 'Copy 3']]);
    assert.equal((s.visibleText.match(/Slide 1/g) || []).length, 1);
    assert.equal(r.model.sections[0].behaviour, undefined);
  });

  await check('behaviour: a synced pair of tracks (an image track and its text track) is one carousel: slide k of the text track is synced[0][k]', () => {
    const img = (k) => `<div class="slick-slide"><img src="p${k}.jpg" alt="Portrait ${k}" width="400" height="300"></div>`;
    const txt = (k) => `<div class="slick-slide"><h3>Name ${k}</h3><p>Story ${k}</p></div>`;
    const track = (cls, f, n = 3) => `<div class="${cls}"><div class="slick-list"><div class="slick-track">${Array.from({ length: n }, (_, i) => f(i + 1)).join('')}</div></div></div>`;
    const r = capture('synced-carousel', page(`<main><section><h2>Intro</h2><p>Copy</p></section><section><h2>Stories</h2>${track('bg', img)}${track('fg', txt)}</section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const s = r.model.sections[1]; const { carousel } = s.behaviour;
    assert.deepEqual(carousel.slides.map((x) => s.ordered.slice(...x).map((n) => n.kind)), [['image'], ['image'], ['image']]);
    assert.equal(carousel.synced?.length, 1);
    assert.deepEqual(carousel.synced[0].map((x) => s.ordered.slice(...x).map((n) => n.text)), [['Name 1', 'Story 1'], ['Name 2', 'Story 2'], ['Name 3', 'Story 3']]);
    const two = capture('unsynced-carousel', page(`<main><section><h2>Intro</h2><p>Copy</p></section><section><h2>Stories</h2>${track('bg', img, 2)}${track('fg', txt)}</section></main>`));
    assert.equal(two.model.sections[1].behaviour.carousel.synced, undefined, 'a track with another slide count is not synced');
  });

  await check('tiles: a row of four columns beside an empty spacer is four tiles, link tiles (no heading) included', () => {
    const card = (k) => `<div class="col"><img src="c${k}.jpg" alt="Card ${k}" width="290" height="160"><h3>Card ${k} title</h3></div>`;
    const link = (k) => `<div class="col"><a class="tile" href="/t${k}"><img src="t${k}.jpg" alt="Tile ${k}" width="290" height="160"><div>Tile ${k} title</div><p>Tile ${k} copy</p></a></div>`;
    const r = capture('four-cols', page('<style>.row{display:flex;gap:26px;width:1240px}.col{width:290px}.col img{display:block;width:290px}</style>'
      + `<main><section><h2>Intro</h2><p>Copy</p></section><section><div class="wrap"><div class="row">${card(1)}${card(2)}${link(3)}${link(4)}</div><div class="spacer"><hr></div></div></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const s = r.model.sections[1];
    assert.equal(s.tiles?.length, 4, JSON.stringify(s.tiles));
    assert.deepEqual(s.tiles.map((t) => t.row), [0, 0, 0, 0]);
  });

  await check('tiles: an intro above a row of cards in one band (a band kept whole) is the intro plus one tile per card; an intro above a text beside its image gets none', () => {
    const card = (k) => `<div class="c"><div class="im"><img src="k${k}.jpg" alt="Card ${k}" width="280" height="160"></div><div class="tx"><h3>Card ${k}</h3><p>Copy ${k}</p></div><div class="cta"><a class="button" href="/k${k}">Learn more</a></div></div>`;
    const css = '<style>.four{display:flex;gap:26px;width:1240px}.c{width:290px}.c img{display:block;width:280px}.two{display:flex;gap:40px;width:1240px}.two>div{width:600px}</style>';
    const intro = '<div class="intro"><div class="t"><h2>Our catalysts</h2></div><div class="t"><p>Explore the drivers</p></div></div><div class="spacer"></div>';
    const split = '<div class="two"><div><h3>Beside</h3><p>Copy</p></div><div><img src="s.jpg" alt="Side" width="600" height="300"></div></div>';
    const r = capture('intro-cards', page(`${css}<main><section><div class="wrap">${intro}<div class="four">${[1, 2, 3, 4].map(card).join('')}</div></div></section>`
      + `<section><div class="wrap">${intro}${split}</div></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [cards, pair] = r.model.sections;
    assert.deepEqual(cards.tiles?.map((t) => t.range), [[2, 6], [6, 10], [10, 14], [14, 18]], JSON.stringify(cards.tiles));
    assert.deepEqual(cards.tiles.map((t) => t.row), [0, 0, 0, 0]);
    assert.deepEqual(cards.ordered.slice(0, 2).map((n) => n.text), ['Our catalysts', 'Explore the drivers'], 'the intro stays outside every tile');
    assert.equal(pair.tiles, undefined, 'a text beside its image under an intro is a split, not tiles');
  });

  await check('tiles: rows stacked in one band (a heading, a row of three, the next heading, its row) are each row\'s tiles with every heading a full-width tile on its own row', () => {
    const col = (c, k) => `<div class="col"><h3>${c} ${k}</h3><p>Report ${c} ${k}</p></div>`;
    const css = '<style>.three{display:flex;gap:26px;width:1240px}.col{width:396px}</style>';
    const block = (c) => `<div class="h"><h2>${c}</h2></div><div class="three">${[1, 2, 3].map((k) => col(c, k)).join('')}</div>`;
    const r = capture('stacked-rows', page(`${css}<main><section><div class="wrap">${block('Austria')}${block('Belgium')}</div></section></main>`), ['--scope', 'main > section!']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [s] = r.model.sections;
    assert.deepEqual(s.tiles?.map((t) => [t.range, t.row]), [[[0, 1], 0], [[1, 3], 1], [[3, 5], 1], [[5, 7], 1], [[7, 8], 2], [[8, 10], 3], [[10, 12], 3], [[12, 14], 3]], JSON.stringify(s.tiles));
  });

  await check('behaviour: a dialog trigger records its hidden target\'s title and content; a trigger whose target is missing records nothing', () => {
    const r = capture('dialog', page('<main><section><h2>Intro</h2><p>Copy <a href="#m1" aria-haspopup="dialog">More</a></p></section>'
      + '<section><h2>Team</h2><button data-bs-toggle="modal" data-bs-target="#m2">Bio</button></section>'
      + '<section><h2>Lost</h2><a href="#gone" aria-haspopup="dialog">Open</a></section></main>'
      + '<div id="m1" role="dialog" hidden><h2>Title</h2><p>Body</p></div>'
      + '<div id="m2" class="modal" style="display:none"><div class="modal-dialog"><h3>Ann Lee</h3><p>Ann leads research.</p></div></div>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [intro, team, lost] = r.model.sections;
    const [it] = intro.behaviour.dialog.items;
    assert.equal(it.id, 'm1'); assert.equal(it.title, 'Title');
    assert.equal(intro.ordered[it.trigger].kind, 'paragraph');
    assert.ok(JSON.stringify(it.parts).includes('Body'));
    const [bio] = team.behaviour.dialog.items;
    assert.equal(bio.id, 'm2'); assert.equal(bio.title, 'Ann Lee');
    assert.ok(JSON.stringify(bio.parts).includes('Ann leads research.'));
    assert.equal(lost.behaviour, undefined);
    assert.doesNotMatch(r.model.visibleTextNormalized, /Body|Ann leads/, 'the dialogs stay closed for the text');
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

  await check('behaviour: tabs whose inactive panels are hidden are captured whole, every panel a stream range, and closed again after', () => {
    const tab = (n, on) => `<li role="tab" aria-selected="${on}" aria-controls="tp${n}">Area ${n}</li>`;
    const panel = (n, on) => `<div id="tp${n}" role="tabpanel" class="${on ? '' : 'off'}"><h4>Product ${n}</h4><p>Use ${n}</p></div>`;
    const r = capture('hidden-tabs', page('<style>.off{display:none}</style><main><section><h2>Intro</h2><p>Copy</p></section><section><h2>Products</h2>'
      + `<ol role="tablist">${tab(1, true)}${tab(2, false)}${tab(3, false)}</ol>${panel(1, true)}${panel(2, false)}${panel(3, false)}</section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const s = r.model.sections[1];
    assert.match(s.visibleText, /Product 2 Use 2 Product 3 Use 3/);
    assert.deepEqual(s.behaviour.tabs.panels.map((p) => p && s.ordered.slice(...p).map((n) => n.text)), [['Product 1', 'Use 1'], ['Product 2', 'Use 2'], ['Product 3', 'Use 3']]);
    assert.equal(s.behaviour.tabs.columns, 1);
    assert.doesNotMatch(r.model.visibleTextNormalized, /Product 2/, 'the panels close again after the capture');
  });

  await check('links: an <a> with no href is inline text, never a CTA, and a loose one is a leftover', () => {
    const r = capture('no-href', page('<main><section><h2>In <a>oncology</a></h2><p>See <a>this</a> and <a href="/x">More</a></p><div><a href=" ">Loose</a></div></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const all = (k) => r.model.sections.flatMap((s) => s[k]);
    assert.deepEqual(all('ctas').map((c) => c.text), ['More']);
    const flat = []; (function walk(ns) { for (const n of ns) { flat.push(n); if (n.children) walk(n.children); } })(all('ordered'));
    assert.deepEqual(flat.filter((n) => n.kind === 'cta').map((n) => n.text), ['More']);
    assert.ok(all('leftovers').some((l) => l.text === 'Loose'), JSON.stringify(all('leftovers')));
  });

  await check('behaviour: role=tab headers interleaved with their panels (a jQuery UI accordion) are an accordion, one item too; a single <details> is one; tab links are no CTAs', () => {
    const jq = (n) => `<h3 role="tab" id="h${n}" aria-controls="j${n}" aria-expanded="false" aria-selected="false">Ask ${n}</h3><div id="j${n}" role="tabpanel" aria-hidden="true" style="display:none"><p>Reply ${n}</p></div>`;
    const r = capture('jq-accordion', page('<main>'
      + `<section><h2>FAQ</h2><div role="tablist">${jq(1)}${jq(2)}</div></section>`
      + `<section><h2>Once</h2><div role="tablist">${jq(3)}</div></section>`
      + '<section><h2>Why</h2><details><summary>Single</summary><p>Only answer</p></details></section>'
      + '<section><h2>Tabs</h2><ul role="tablist"><li><a role="tab" href="#t1" aria-controls="t1">One</a></li><li><a role="tab" href="#t2" aria-controls="t2">Two</a></li></ul>'
      + '<div id="t1" role="tabpanel"><p>First</p></div><div id="t2" role="tabpanel" hidden><p>Second</p></div></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [faq, once, why, tabs] = r.model.sections;
    const runs = (s) => s.behaviour.accordion.items.map(({ head, panel }) => [s.ordered.slice(...head).map((n) => n.text).join('|'), s.ordered.slice(...panel).map((n) => n.text).join('|')]);
    assert.equal(faq.behaviour.tabs, undefined, 'an accordion is not tabs');
    assert.deepEqual(runs(faq), [['Ask 1', 'Reply 1'], ['Ask 2', 'Reply 2']]);
    assert.deepEqual(runs(once), [['Ask 3', 'Reply 3']]);
    assert.deepEqual(runs(why), [['Single', 'Only answer']]);
    assert.ok(once.behaviour.accordion.one && why.behaviour.accordion.one && !faq.behaviour.accordion.one, 'a one-item accordion is marked');
    assert.deepEqual(tabs.behaviour.tabs.labels, ['One', 'Two']);
    assert.match(tabs.visibleText, /Second/);
    assert.deepEqual(tabs.ctas, [], 'a tab is a control, not a link');
  });

  await check('behaviour: a strip of #links to sibling panels, all but one hidden, is tabs and every panel is captured; a table of contents to shown sections is not', () => {
    const r = capture('plain-tabs', page('<style>.off{display:none}</style><main>'
      + '<section><h2>Areas</h2><ul class="strip"><li><a href="#q1">Heart</a></li><li><a href="#q2">Lungs</a></li><li><a href="#q3">Kidney</a></li></ul>'
      + '<div><div id="q1"><p>Panel heart</p></div><div id="q2" class="off"><p>Panel lungs</p></div><div id="q3" class="off"><p>Panel kidney</p></div></div></section>'
      + '<section><h2>Contents</h2><ul><li><a href="#c1">Go one</a></li><li><a href="#c2">Go two</a></li></ul><div><h3 id="c1">Chapter one</h3><h3 id="c2">Chapter two</h3></div></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [areas, toc] = r.model.sections;
    const { tabs } = areas.behaviour;
    assert.deepEqual(tabs.labels, ['Heart', 'Lungs', 'Kidney']);
    assert.deepEqual(tabs.panels.map((p) => areas.ordered.slice(...p).map((n) => n.text)), [['Panel heart'], ['Panel lungs'], ['Panel kidney']]);
    assert.deepEqual(areas.ctas, []);
    assert.doesNotMatch(r.model.visibleTextNormalized, /Panel lungs/, 'the panels close again after the capture');
    assert.equal(toc.behaviour, undefined);
    assert.deepEqual(toc.ctas.map((c) => c.text), ['Go one', 'Go two']);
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

  await check('inline marks and line breaks: a text run inside <b>, <sup> or <em> names its marks, a run after a <br> carries br, and a paragraph that is all bold keeps its marked child', () => {
    const r = capture('marks', page('<main><section><h2>Marks</h2><p>Fig. 2.10<sup>6</sup> and <b><span>bold</span></b> and <em>it</em></p><p><b>History</b></p><p>Line one<br>Line two</p></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [p1, p2, p3] = r.model.sections.flatMap((s) => s.ordered).filter((n) => n.kind === 'paragraph');
    assert.deepEqual(p1.children.map((c) => [c.text, c.marks || []]), [['Fig. 2.10', []], ['6', ['sup']], ['and', []], ['bold', ['strong']], ['and', []], ['it', ['em']]]);
    assert.deepEqual(p2.children.map((c) => [c.text, c.marks]), [['History', ['strong']]]);
    assert.deepEqual(p3.children.map((c) => [c.text, !!c.br]), [['Line one', false], ['Line two', true]]);
  });

  await check('a data table: each node in a cell names its table, row, column and whether the cell is a header', () => {
    const r = capture('table', page('<main><section><h2>Grades</h2><table border="1"><tr><th>Grade</th><td><p>FEV1</p></td></tr><tr><td><p>1</p></td><td>&ge; 80%</td></tr></table><p>After</p></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const nodes = r.model.sections.flatMap((s) => s.ordered);
    const cells = nodes.filter((n) => n.cell).map((n) => [n.text, n.cell.table, n.cell.row, n.cell.col, !!n.cell.header]);
    assert.deepEqual(cells, [['Grade', 0, 0, 0, true], ['FEV1', 0, 0, 1, false], ['1', 0, 1, 0, false], ['≥ 80%', 0, 1, 1, false]]);
    assert.ok(!nodes.find((n) => n.text === 'After').cell, 'text after the table is not a cell');
  });

  await check('a table cell names its share of the table width, in percent', () => {
    const r = capture('table-w', page('<main><section><h2>Grades</h2><table border="1" width="100%"><tr><td width="25%"><p>Grade</p></td><td width="75%"><p>FEV1 of the predicted value</p></td></tr><tr><td><p>1</p></td><td><p>Mild</p></td></tr></table></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const w = r.model.sections.flatMap((s) => s.ordered).filter((n) => n.cell).map((n) => n.cell.w);
    assert.deepEqual(w, [25, 75, 25, 75]);
  });

  await check('a table with spans: col is the grid column under a colspan or rowspan, and the spans are recorded', () => {
    const r = capture('table-span', page('<main><section><h2>Grades</h2><table border="1"><tr><th colspan="2">Grade</th><th>Note</th></tr><tr><td rowspan="2">A</td><td>B</td><td>C</td></tr><tr><td>D</td><td>E</td></tr></table></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const cells = r.model.sections.flatMap((s) => s.ordered).filter((n) => n.cell).map((n) => [n.text, n.cell.row, n.cell.col, n.cell.colspan, n.cell.rowspan]);
    assert.deepEqual(cells, [['Grade', 0, 0, 2, undefined], ['Note', 0, 2, undefined, undefined], ['A', 1, 0, undefined, 2], ['B', 1, 1, undefined, undefined], ['C', 1, 2, undefined, undefined], ['D', 2, 1, undefined, undefined], ['E', 2, 2, undefined, undefined]]);
  });

  await check('an in-page link target: the first node at its element carries anchor, once', () => {
    const r = capture('anchor', page('<main><section><h2>Help</h2><p><a href="#faq">FAQ</a></p></section><section id="faq"><h2>Questions</h2><p>Answer</p></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const nodes = r.model.sections.flatMap((s) => s.ordered).flatMap(function flat(n) { return [n, ...(n.children || []).flatMap(flat)]; });
    assert.deepEqual(nodes.filter((n) => n.anchor).map((n) => [n.text, n.anchor]), [['Questions', 'faq']]);
  });

  await check('a labelled chrome root: its aria-label is the section rootLabel; an unlabelled root has none', () => {
    const r = capture('root-label', page('<nav id="navigation" aria-label="main navigation"><ul><li><a href="/a">Alpha</a></li></ul></nav><main><section><h2>Body</h2><p>Copy</p></section></main><footer id="footer"><a href="/b">Beta</a></footer>'), ['--scope', '#navigation!,#footer!']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections.map((s) => s.rootLabel), ['main navigation', undefined]);
  });

  await check('small print: body size counts list text too, so 16px list body beside one large intro is not small', () => {
    const items = Array.from({ length: 6 }, (_, i) => `<li>Body list item ${i} with enough words to weigh in on the body size.</li>`).join('');
    const r = capture('small-li', page(`<main><section><h2>COPD</h2><p style="font-size:24px">A large intro paragraph that is the only p on the page.</p><ul style="font-size:16px">${items}</ul><p style="font-size:12px">Ref one</p></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const nodes = r.model.sections.flatMap((s) => s.ordered).flatMap(function flat(n) { return [n, ...(n.children || []).flatMap(flat)]; });
    assert.ok(nodes.filter((n) => /^Body list item/.test(n.text)).every((n) => !n.small), 'list body is not small');
    assert.equal(nodes.find((n) => n.text === 'Ref one').small, true);
  });

  await check('an image beside its text names the side it sits on; an image above its text names none', () => {
    const pic = '<img width="400" height="300" alt="Lungs" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'/%3E">';
    const row = (dir) => `<section><h2>Teaser</h2><div style="display:flex;flex-direction:${dir};gap:40px;width:1000px">${pic}<div><p>Text beside the image</p></div></div></section>`;
    const r = capture('side', page(`<main>${row('row')}${row('row-reverse')}<section><h2>Card</h2><div style="width:400px">${pic}<p>Text below the image</p></div></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections.map((s) => s.ordered.find((n) => n.kind === 'image').side), ['left', 'right', null]);
    assert.equal(r.model.sections[2].parts, undefined, 'no image beside its text, no parts');
  });

  await check('a slot holding one image-and-text component among full-width ones records parts: the component is the media part, the rest flow', () => {
    const pic = '<img width="400" height="300" alt="Symptoms" src="data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'/%3E">';
    const r = capture('parts', page(`<main><section><h2>Breast cancer</h2><p>Intro copy</p>
      <div class="teaser" style="display:flex;gap:40px;width:1000px"><div><h4>Symptoms</h4><p>Lumps and changes</p></div>${pic}</div>
      <p>Spread to other organs</p><h3>Risk factors</h3><p>Age and genes</p></section></main>`), ['--scope', 'section!']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [s] = r.model.sections;
    assert.equal(s.partInfo, undefined, 'the raw component map stays in the browser');
    assert.deepEqual(s.parts.map((p) => [p.kind, s.ordered.slice(...p.range).map((n) => n.text || n.alt)]), [
      ['flow', ['Breast cancer', 'Intro copy']], ['media', ['Symptoms', 'Lumps and changes', 'Symptoms']], ['flow', ['Spread to other organs', 'Risk factors', 'Age and genes']],
    ]);
  });

  await check('a slot whose every heading and paragraph is centered names align center; one left-aligned paragraph names none', () => {
    const r = capture('align', page('<main><section style="text-align:center"><h2>Centered</h2><p>Copy</p><a href="#a">Go</a></section><section><h2 style="text-align:center">Mixed</h2><p>Left copy</p></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections.map((s) => s.align ?? null), ['center', null]);
  });

  await check('text over an image names its backdrop (bare, or panel when a box between them paints), whether the image bleeds, and its height; text below names none', () => {
    const src = 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'/%3E';
    const over = (w, h, inner) => `<section><div style="position:relative;width:${w};height:${h}px"><img alt="Band" src="${src}" style="display:block;width:100%;height:${h}px"><div style="position:absolute;inset:0;padding:40px">${inner}</div></div></section>`;
    const r = capture('over', page(`<style>body{margin:0}</style><main>${over('600px', 300, '<h2>Bare</h2><a href="#c" style="background:#d0006f;padding:10px 20px;border-radius:4px">Contact</a>')}${over('600px', 300, '<div style="background:#fff;padding:20px"><h2>Panel</h2></div>')}${over('100%', 200, '<h2>Wide</h2>')}<section><h2>Card</h2><div style="width:400px"><img alt="Card" width="400" height="300" src="${src}"><p>Text below the image</p></div></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const facts = r.model.sections.map((s) => s.ordered.find((n) => n.kind === 'image')).map((n) => [n.backdrop ?? null, n.bleed ?? null, n.height ?? null]);
    assert.deepEqual(facts, [['bare', false, 300], ['panel', false, 300], ['bare', true, 200], [null, null, null]]);
  });

  await check('an image beside its text whose only overlap is a button panel stays beside it: side named, no backdrop', () => {
    const src = 'data:image/svg+xml,%3Csvg xmlns=\'http://www.w3.org/2000/svg\' width=\'4\' height=\'3\'/%3E';
    const r = capture('cta-over-beside', page(`<style>body{margin:0}</style><main><section><h2>Collaborating</h2><div style="display:flex;gap:26px;width:1240px"><div style="width:600px"><p>Text beside the image</p></div>`
      + `<div style="position:relative;width:607px;height:263px"><img alt="Team" src="${src}" style="display:block;width:100%;height:263px"><a href="#p" style="position:absolute;left:0;bottom:0;display:block;width:240px;background:#003865;color:#fff;padding:20px"><h3>Partner with us</h3></a></div></div></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const im = r.model.sections.flatMap((x) => x.ordered).find((n) => n.kind === 'image');
    assert.deepEqual([im.side, im.backdrop ?? null], ['right', null]);
  });

  await check('a translucent gradient over most of the image between it and its text is a scrim, not a panel: bare, placed by the text', () => {
    const r = capture('gradient-scrim', page('<style>body{margin:0}</style><main><section><div style="width:1000px;height:300px;background:url(hero.jpg) center/cover">'
      + '<div style="height:100%;background-image:linear-gradient(to right,rgba(27,27,27,.7),rgba(27,27,27,0) 60%)"><div style="padding:40px;width:400px"><h2>Investors</h2><p>Results</p></div></div></div></section><section><h2>Next</h2><p>More copy</p></section></main>'));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const im = r.model.sections[0].ordered.find((n) => n.kind === 'image');
    assert.deepEqual([im.backdrop, im.scrim, im.place.x], ['bare', true, 'start']);
  });

  // A hero painted as a CSS background (role="img" names it), a band painted by a positioned ::before, a tile whose
  // background repeats an <img> inside it, a small icon, a repeating texture, an SVG wash and an <img> card.
  const BG_STYLE = '<style>body{margin:0} .band{position:relative;width:600px;height:200px} .band::before{content:"";position:absolute;inset:0;background:url(band.jpg) center/cover}</style>';
  const BG_MAIN = '<main><section><div role="img" aria-label="Lab team" style="width:800px;height:300px;background:url(hero.jpg) center/cover"><h1>Hero</h1></div>'
    + '<div style="width:40px;height:40px;background:url(icon.jpg) center/cover"></div><div style="width:800px;height:200px;background:url(texture.png)"></div></section>'
    + '<section><div style="width:400px;height:300px;background:url(card.jpg) center/cover"><img alt="Card" src="card.jpg" width="400" height="300"></div><h2>Tile</h2></section>'
    + '<section><div class="band"><h2>Band</h2></div><div style="width:800px;height:200px;background:url(wave.svg) center/cover"></div></section>'
    + '<section><h2>Photo</h2><img alt="Photo" src="photo.jpg" width="300" height="200"></section></main>';
  const bgPage = (main) => page(`${BG_STYLE}${main}`);
  const fileOf = (u) => u.split('/').pop();

  await check('a photo painted as a CSS background is an image: in images and first in the stream, with its backdrop; icons, textures, SVG washes and a background an <img> repeats are not', () => {
    const r = capture('bg-images', bgPage(BG_MAIN));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections.map((s) => s.images.map((im) => [fileOf(im.currentSrc), im.alt, im.background ?? false])),
      [[['hero.jpg', 'Lab team', true]], [['card.jpg', 'Card', false]], [['band.jpg', '', true]], [['photo.jpg', 'Photo', false]]]);
    const [hero] = r.model.sections[0].ordered;
    assert.deepEqual([hero.kind, fileOf(hero.currentSrc), hero.background, hero.backdrop], ['image', 'hero.jpg', true, 'bare']);
    assert.equal(r.model.sections[0].ordered[1].kind, 'heading');
    assert.deepEqual(r.model.sections[0].images.map((im) => [im.w, im.h]), [[800, 300]], 'a background is sized by its box');
  });

  await check('dom-equality counts the source\'s background photos: a render showing them as <img> passes the image check, one that drops them fails', () => {
    const write = (name, html) => { const f = join(scratch, `${name}.html`); writeFileSync(f, html); return f; };
    const src = write('bg-src', bgPage(BG_MAIN));
    const asImg = BG_MAIN.replace('<div role="img" aria-label="Lab team" style="width:800px;height:300px;background:url(hero.jpg) center/cover">', '<div><img alt="Lab team" src="hero.jpg" width="800" height="300">')
      .replace('<div class="band">', '<div><img alt="" src="band.jpg" width="600" height="200">');
    const dropped = BG_MAIN.replace(/background:url\((hero|band)\.jpg\)[^"]*/g, '').replace('class="band"', '');
    const gate = (rendered, name) => spawnSync(process.execPath, [join(HERE, '..', 'dom-equality.mjs'), '--source', src, '--rendered', write(name, page(`<style>body{margin:0}</style>${rendered}`)), '--report', join(scratch, `${name}.md`)], { encoding: 'utf8', cwd: scratch });
    const row = (name) => readFileSync(join(scratch, `${name}.md`), 'utf8').split('\n').find((l) => /^\| Visible image srcs/.test(l));
    gate(asImg, 'bg-as-img');
    assert.match(row('bg-as-img'), /\| 4 \| 4 \| PASS/);
    const r = gate(dropped, 'bg-dropped');
    assert.match(row('bg-dropped'), /\| 4 \| 2 \| FAIL/);
    assert.notEqual(r.status, 0);
  });

  await check('a band that holds only a background photo is a slot, and a wrapper that paints one is kept whole: capture and dom-equality agree', () => {
    const write = (name, html) => { const f = join(scratch, `${name}.html`); writeFileSync(f, html); return f; };
    const lone = '<main><section style="width:800px;height:300px;background:url(hero.jpg) center/cover"></section><section><h2>After</h2><p>Text</p></section></main>';
    const r = capture('bg-only', page(`<style>body{margin:0}</style>${lone}`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections.map((s) => s.images.map((im) => fileOf(im.currentSrc))), [['hero.jpg'], []]);
    const wrapped = '<main><div style="width:800px;height:300px;background:url(wrap.jpg) center/cover"><div><h2>One</h2><p>A</p><h2>Two</h2></div></div></main>';
    const w = capture('bg-wrap', page(`<style>body{margin:0}</style>${wrapped}`));
    assert.deepEqual(w.model.sections.flatMap((s) => s.images.map((im) => fileOf(im.currentSrc))), ['wrap.jpg']);
    const src = write('bg-only-src', page(`<style>body{margin:0}</style>${lone}`));
    const rendered = write('bg-only-out', page(`<style>body{margin:0}</style><main><section><img alt="" src="hero.jpg" width="800" height="300"></section><section><h2>After</h2><p>Text</p></section></main>`));
    spawnSync(process.execPath, [join(HERE, '..', 'dom-equality.mjs'), '--source', src, '--rendered', rendered, '--report', join(scratch, 'bg-only.md')], { encoding: 'utf8', cwd: scratch });
    assert.match(readFileSync(join(scratch, 'bg-only.md'), 'utf8').split('\n').find((l) => /^\| Visible image srcs/.test(l)), /\| 1 \| 1 \| PASS/);
  });

  await check('a carousel slide that is only a background photo keeps its width after de-carousel: its photo is captured', () => {
    const slide = (f, cls = '') => `<div class="slick-slide${cls}" style="float:left;height:400px;width:1200px;background-image:url(${f});background-size:cover"></div>`;
    const html = page(`<style>body{margin:0}.slick-track{width:3600px}</style><main><section class="carousel"><div class="slick-list"><div class="slick-track" style="transform:translate3d(-1200px,0,0)">${slide('slide-a.jpg')}${slide('slide-b.jpg')}${slide('slide-a.jpg', ' slick-cloned')}</div></div><h3>Slide title</h3><p>Slide copy</p></section><section><h2>After</h2><p>Text</p></section></main>`);
    const r = capture('bg-carousel', html);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.deepEqual(r.model.sections[0].images.map((im) => im.currentSrc.split('/').pop()), ['slide-a.jpg', 'slide-b.jpg']);
  });
}

if (playwrightOk) {
  // An AEM page: the content root's lone wrapper holds the bands; the first band's inner parsys holds its parts.
  const BANDS = '<div class="par"><div class="band" style="background:#eee"><div class="inner"><div class="t"><h2>Band heading</h2></div><div class="t"><p>Intro copy</p></div><div class="cols"><p>Card one</p><p>Card two</p></div></div></div><div class="band"><h2>Other band</h2><p>Other copy</p></div></div>';

  await check('a scope inside one source band that cuts it into slots is refused, naming the band; no model is written', () => {
    const r = capture('band-split', page(`<main>${BANDS}</main>`), ['--scope', '.band:nth-child(1) .inner,.band:nth-child(2)!']);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /splits source band 0 .*Band heading.* into 3 slots/);
    assert.equal(r.model, null);
    // the refusal names the scope to use: the band kept whole in place of the scopes inside it, the rest as given
    const fixed = r.stderr.match(/with this band kept whole: --scope "([^"]+)"/)?.[1];
    assert.equal(fixed, 'main > :nth-child(1) > :nth-child(1)!,.band:nth-child(2)!');
    const again = capture('band-split-fixed', page(`<main>${BANDS}</main>`), ['--scope', fixed]);
    assert.equal(again.status, 0, again.stdout + again.stderr);
    assert.equal(again.model.sections.length, 2);
  });

  await check('every split band is named at once, with one scope that keeps each of them whole', () => {
    const two = '<div class="par"><div class="band"><div class="inner"><div><h2>One</h2></div><div><p>One copy</p></div></div></div><div class="band"><div class="inner"><div><h2>Two</h2></div><div><p>Two copy</p></div></div></div></div>';
    const r = capture('band-split-two', page(`<main>${two}</main>`), ['--scope', '.band:nth-child(1) .inner,.band:nth-child(2) .inner']);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /splits source band 0 .*; .*splits source band 1 /);
    const fixed = r.stderr.match(/with these bands kept whole: --scope "([^"]+)"/)?.[1];
    assert.equal(fixed, 'main > :nth-child(1) > :nth-child(1)!,main > :nth-child(1) > :nth-child(2)!');
    assert.equal(capture('band-split-two-fixed', page(`<main>${two}</main>`), ['--scope', fixed]).status, 0);
  });

  await check('whole scopes on two parts of the same source band are refused too', () => {
    const r = capture('band-split-whole', page(`<main>${BANDS}</main>`), ['--scope', '.band:nth-child(1) .t!,.band:nth-child(1) .cols!']);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /splits source band 0 .* into 2 slots/);
  });

  await check('a scope on the band wrapper keeps one slot per band and passes', () => {
    const r = capture('band-whole', page(`<main>${BANDS}</main>`), ['--scope', '.par']);
    assert.equal(r.status, 0, r.stdout + r.stderr);
    assert.equal(r.model.sections.length, 2);
  });

  await check('--main names the source content root the bands are read from, as the parity gate does', () => {
    const r = capture('band-split-main', page(`<div id="content">${BANDS}</div>`), ['--main', '#content', '--scope', '.band:nth-child(1) .inner']);
    assert.equal(r.status, 2, r.stdout + r.stderr);
    assert.match(r.stderr, /splits source band 0/);
  });
}

if (playwrightOk) {
  await check('a hero painted by a child that covers the band, with background-image url(\'\'), is dark and has no image (url(\'\') is the page itself)', () => {
    const hero = '<div class="h1Header"><div class="hero" style="background-color:rgb(0,56,101);background-image:url(\'\');height:235px;color:#fff"><h1>Dashboard archive</h1></div></div>';
    const r = capture('empty-url-hero', page(`<main>${hero}<section><h2>After</h2><p>Body copy on the page.</p></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const s = r.model.sections[0];
    assert.deepEqual(s.images, [], 'no image: url(\'\') resolves to the document');
    assert.ok(!JSON.stringify(s.ordered).includes('empty-url-hero.html'), 'the page URL is no image node');
    assert.equal(s.tone, 'dark', 'the covering child\'s navy is the band\'s colour');
    assert.equal(r.model.sections[1].tone, undefined);
  });

  // A pipeline explorer: each compound opens a popup (aria-expanded + aria-controls, the id may hold a space, a 0.5s
  // visibility/opacity transition, its own close button). The opener is a control, the popup a dialog.
  const POPUP_CSS = '<style>.pop{position:absolute;visibility:hidden;opacity:0;height:0;overflow:hidden;transition:opacity .5s,visibility .5s}</style>';
  const compound = (id, name) => `<li><a class="trig" href="#" role="button" aria-expanded="false" aria-controls="${id}"><strong>${name}</strong> <em>solid tumours</em></a><div id="${id}" class="pop" aria-hidden="true"><h4>${name} - Phase I</h4><button aria-label="Close this modal"><span>Close</span></button><ul><li><strong>Mechanism:</strong> ${name} mechanism</li></ul></div></li>`;
  await check('popup openers (href "#", role=button) are controls, not links; each hidden popup with a close button is a dialog of its content, out of the visible text and never an accordion', () => {
    const r = capture('popups', page(`${POPUP_CSS}<main><section><h2>Phase I</h2><ul>${compound('AZD0240', 'AZD0240')}${compound('AZD0120 DURGA-1', 'AZD0120')}</ul><p><a href="/r-d.html">R&amp;D</a></p></section><section><h2>After</h2><p>Text after</p></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const s = r.model.sections[0];
    assert.deepEqual(s.ctas.map((c) => c.href), ['/r-d.html'], 'an href "#" opener is no link the slot must keep');
    const stream = JSON.stringify(s.ordered);
    assert.equal((stream.match(/"control":true/g) || []).length, 2, 'each opener is a cta with control: true');
    const items = s.behaviour?.dialog?.items || [];
    assert.deepEqual(items.map((d) => d.id), ['AZD0240', 'AZD0120 DURGA-1'], 'an id with a space is found as written');
    assert.deepEqual(items.map((d) => d.title), ['AZD0240 - Phase I', 'AZD0120 - Phase I']);
    assert.ok(JSON.stringify(items[0].parts).includes('AZD0240 mechanism'), 'the popup content opens through its transition');
    assert.ok(!JSON.stringify(items.map((d) => d.parts)).includes('Close'), 'the popup\'s own close button is not content');
    assert.equal(s.behaviour.accordion, undefined, 'a popup is no accordion item');
    assert.ok(!r.model.visibleTextNormalized.includes('mechanism'), 'the source hides the popups: not visible text');
  });

  await check('a stats row under an intro heading (headings side by side, components stack) gets tiles from its heading groups; a stack of headings gets none', () => {
    const SR = '<style>.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}</style>';
    const stat = (h, p, label) => `<div style="flex:1">${label ? `<p class="sr">${label}</p>` : ''}<h3>${h}</h3><p>${p}</p></div>`;
    const row = `<div style="display:flex;gap:40px">${stat('400 million+', 'people live with rare diseases')}${stat('90%', 'of the known rare diseases', 'Second')}${stat('5+', 'years to a diagnosis', 'Third')}</div>`;
    const r = capture('stat-tiles', page(`${SR}<main><section><h2>Rare diseases by the numbers</h2>${row}</section><section><h2>Stacked</h2><h3>One</h3><p>a</p><h3>Two</h3><p>b</p></section></main>`));
    assert.equal(r.status, 0, r.stdout + r.stderr);
    const [stats, stacked] = r.model.sections;
    assert.equal(stats.row, 3);
    assert.deepEqual(stats.tiles?.map((t) => [t.range[0], t.row]), [[1, 0], [3, 0], [6, 0]], 'one tile per h3, the intro h2 outside, one row; a 1px label does not widen a tile');
    assert.ok(stats.tiles.every((t) => t.width > 0.2 && t.width < 0.4), JSON.stringify(stats.tiles));
    assert.equal(stacked.tiles, undefined, 'headings one under another are no row');
  });

  // Served over http, so the section path is the page's own (/area/oncology/lung-cancer.html), not a scratch dir's.
  await check('sectionNav: the header row of the current section\'s pages is captured with the current page marked; the site-wide menu and a breadcrumb are not', async () => {
    const header = '<header><nav><ul class="primary"><li><a href="/r-d.html">R&amp;D</a></li><li><a href="/area.html">Therapy areas</a></li><li><a href="/media.html">Media</a></li></ul>'
      + '<ul class="crumbs"><li><a href="/">Home</a></li><li><a href="/area.html">Therapy areas</a></li></ul>'
      + '<ul class="tertiary"><li><a href="/area/oncology.html">Oncology</a></li><li><a href="/area/oncology/lung-cancer.html">Lung cancer</a></li><li><a href="/area/oncology/breast-cancer.html">Breast cancer</a></li></ul></nav></header>';
    const html = page(`${header}<main>${SECTIONS}</main>`);
    const server = createServer((req, res) => { res.writeHead(200, { 'content-type': 'text/html' }); res.end(req.url === '/area/oncology/lung-cancer.html' ? html : page('<main><section><h2>Other</h2><p>Page</p></section></main>')); });
    await new Promise((ok) => server.listen(0, '127.0.0.1', ok));
    const out = join(scratch, 'section-nav-out');
    try {
      const url = `http://127.0.0.1:${server.address().port}/area/oncology/lung-cancer.html`;
      const code = await new Promise((ok) => { const p = spawn(process.execPath, [SCRIPT, '--url', url, '--out', out], { cwd: scratch, stdio: 'ignore' }); p.on('exit', ok); });
      assert.equal(code, 0);
      const model = JSON.parse(readFileSync(join(out, 'content-model.json'), 'utf8'));
      assert.deepEqual(model.sectionNav?.links.map((l) => [l.text, l.href, !!l.current]), [['Oncology', '/area/oncology.html', false], ['Lung cancer', '/area/oncology/lung-cancer.html', true], ['Breast cancer', '/area/oncology/breast-cancer.html', false]]);
      assert.equal(model.sections.length, 2, 'the section nav is no slot: the slot ids stay as they are');
    } finally { server.close(); }
  });
}

rmSync(scratch, { recursive: true, force: true });
if (failed) { console.log(`${failed} check(s) failed`); process.exit(1); }
console.log('all checks passed');
