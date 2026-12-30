#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-restricted-syntax, no-await-in-loop, object-curly-newline */
/**
 * skills/replica/scripts/test/page-file.test.mjs — a frozen page as one text file, and what is off in ours. A page captured with the freeze's own functions, no site.
 *   node test/page-file.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { clipInventoryInPage, inPage, morePrelude } from '../../../diff/scripts/clip-probe.mjs';
import { snapshotTableInPage } from '../../../diff/scripts/live-snapshot-capture.mjs';
import { newContext, newPage, openBrowser } from '../../../stardust/scripts/browser.mjs';
import { align, largestFirst, offAlike, oneFont, split } from '../page-file.mjs';

try { await import('playwright'); } catch { console.log('skip  page-file (playwright not importable from the scripts dir)'); process.exit(0); }
const SCRIPT = fileURLToPath(new URL('../page-file.mjs', import.meta.url)); const dir = mkdtempSync(join(tmpdir(), 'page-file-'));
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };

const svg = (w, h) => `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="100%" height="100%" fill="#9ad"/></svg>`;
const page = ({ more = '', card = '', late = '<p id="late">The last words of the page.</p>', own = '' } = {}) => `<!doctype html><style>body{margin:0;font:16px/24px Arial;color:#222}h1,p{margin:0}h1{font-size:40px;line-height:48px}
  header{height:60px}#gone{display:none}#aloud{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}#card{background:#eef;padding:20px;margin:30px}#card strong{color:#a00}#photo{display:block;width:300px;height:200px}
  #shape{clip-path:polygon(0 0,100% 0,50% 100%);width:200px;height:100px}#phone{display:none}#shut{height:0;overflow:hidden}@media(max-width:600px){#phone{display:block}#photo{width:150px;height:100px}h1{font-size:28px;line-height:32px}}${more}</style>
  <header><a href="/start">Our shop</a> <span>${own}</span></header><main><section><h1>A page about bread</h1><p id="aloud">Only for a screen reader</p><p id="gone">Never drawn</p><p id="phone">Call us from your phone</p></section>
  <section id="card"><p id="text">Bread is <strong>baked daily</strong> in <a href="/oven">our oven</a>, by hand.</p>${card}<img id="photo" src="/large.svg" alt="A loaf"></section>
  <section style="height:300px"><div id="shape"><img src="/small.svg" alt="In a triangle" width="200" height="100"></div><div id="shut"><p>In a shut panel</p></div><div style="display:contents;overflow:hidden"><p>In a slider without a box</p></div><div style="position:absolute;left:3000px"><p>Next slide</p><img src="/small.svg" alt="The next one" width="60" height="40"></div>${late}</section></main>`;
const card = (name, seen) => `<div class="${name}" style="position:absolute;inset:0;opacity:${seen ? 1 : 0}"><p>Card of ${name}</p></div>`; const pile = (...cards) => `<div style="position:relative;width:300px;height:80px">${cards.join('')}</div>`;
const PAGES = { '/cards': page({ late: pile(card('blue', 0), card('green', 1), card('red', 0)) + pile(card('front', 1), card('shade', 0)) + pile(card('one', 1), card('two', 1), card('three', 0)) }), '/bread': page(), '/cake': page({ own: 'Cake week' }), '/ours': page({ more: '#card{margin-top:42px}#card strong{color:#00a}', late: '<p>Words nobody wrote</p>' }), '/same': page().replace(/<section id="card">/, '<section id="card" class="other"><div>').replace('alt="A loaf"></section>', 'alt="A loaf"></div></section>') };
// icons: on the source each an <svg>; ours a mask on a span, a mask on ::after, one of an icon font, a file, and one that nobody drew
const ICONS = { live: (n) => `<a href="/${n}"><svg width="24" height="24" aria-label="${n % 2 ? 'sign' : ''}"><circle cx="12" cy="12" r="9"/></svg> <span>Way ${n}</span></a>`, ours: (n) => [`<a href="/1"><i class="sign"></i> <span>Way 1</span></a>`, '<a href="/2" class="before"><span>Way 2</span></a>', '<a href="/3" class="letter"><span>Way 3</span></a>', '<a href="/4"><img src="/small.svg" alt="" width="24" height="24"> <span>Way 4</span></a>', '<a href="/5"><span>Way 5</span></a>'][n - 1] };
const signs = (side, photo) => `<!doctype html><style>body{margin:0;font:16px/24px Arial}.wave{display:block;height:80px;background:#9ad;mask:url(/large.svg)}a{display:flex;gap:8px;height:40px;margin:30px}.sign,.before::before{content:"";width:24px;height:24px;background:#222;mask:url(/small.svg)}.letter::before{content:"\\e901";width:24px;height:24px}img.photo{display:block;width:300px;height:150px;object-fit:cover}</style><main><h1>Signs</h1>${[1, 2, 3, 4, 5].map(ICONS[side]).join('')}${photo}${side === 'live' ? '<svg style="display:block;width:100%;height:80px"><rect width="100%" height="80"/></svg><p>Soft&nbsp;water runs here</p>' : '<div class="wave"></div><p>Soft water runs here</p>'}</main>`;
const bmp = (w, h) => { const row = Math.ceil((w * 3) / 4) * 4; const b = Buffer.alloc(54 + row * h, 120); b.fill(0, 0, 54); b.write('BM'); b.writeUInt32LE(b.length, 2); b.writeUInt32LE(54, 10); b.writeUInt32LE(40, 14); b.writeInt32LE(w, 18); b.writeInt32LE(h, 22); b.writeUInt16LE(1, 26); b.writeUInt16LE(24, 28); return b; };
Object.assign(PAGES, { '/signs': signs('live', '<img class="photo" src="/p-400-200.bmp" alt="A mill" style="object-position:50% 50%"><img class="photo" src="/p-400-400.bmp" alt="A field" style="object-position:50% 20%">'), '/signs-ours': signs('ours', '<img class="photo" src="/p-900-900.bmp" alt="A mill"><img class="photo" src="/p-400-400.bmp" alt="A field">') });
// what needs no repair: another line height that moves nothing, a map's own words, the same words in another order of the elements, a link with a box of its own, a smaller file that is large enough, a drawing from a file
const quiet = (ours) => `<!doctype html><style>body{margin:0;font:16px/24px Arial}p{margin:0}.two{display:flex;gap:200px}.first{order:${ours ? 2 : 1}}.second{order:${ours ? 1 : 2}}.photo{display:block;width:300px;height:150px}svg,.store{display:block;width:160px;height:120px}
  .still{line-height:${ours ? '20px;padding:2px 0' : '24px'}}.push{line-height:${ours ? 34 : 24}px}a{display:${ours ? 'inline-block' : 'inline'}}</style><p class="still">A line that stands where it should</p><p>And the next one</p><div class="gm-style"><p>Map data ${ours ? 2026 : 2025}</p></div>
  <div class="two"><p class="${ours ? 'second' : 'first'}">Read more</p><p class="${ours ? 'first' : 'second'}">Read more</p></div><p>Bread from <a href="/oven">our oven</a>, by hand.</p>${ours ? '<img class="store" src="/small.svg" alt="From the store">' : '<svg><circle cx="60" cy="60" r="50"/></svg>'}
  <img class="photo" src="/p-300-150.bmp"${ours ? ' style="position:relative;top:2px"' : ''}><p class="push">A line that pushes</p><p>What it pushes down</p>`;
Object.assign(PAGES, { '/quiet': quiet(false), '/quiet-ours': quiet(true) });
// the same font under another name (names of fonts are the same in small letters), and one line in a really different one
const fonts = (ours) => `<!doctype html><style>body{margin:0;font:16px/24px ${ours ? 'arial' : 'Arial'}}p{margin:0}.other{font-family:${ours ? 'Courier' : 'inherit'}}</style>${['The mill grinds in the morning', 'The oven is lit at four', 'The shop opens at seven'].map((t) => `<p>${t}</p>`).join('')}<p class="other">Closed on Mondays</p>`; Object.assign(PAGES, { '/fonts': fonts(false), '/fonts-ours': fonts(true) });
let drops = 1; const server = createServer((q, r) => { const m = /^\/p-(\d+)-(\d+)\.bmp$/.exec(q.url); if (q.url === '/drops' && drops) { drops -= 1; q.socket.destroy(); return; } if (m) { r.writeHead(200, { 'content-type': 'image/bmp' }); r.end(bmp(Number(m[1]), Number(m[2]))); return; } const s = q.url === '/large.svg' ? svg(1200, 800) : q.url.startsWith('/small.svg') ? svg(200, 100) : null; r.writeHead(s || PAGES[q.url] ? 200 : 404, { 'content-type': s ? 'image/svg+xml' : 'text/html; charset=utf-8' }); r.end(s || PAGES[q.url] || 'none'); });
await new Promise((done) => { server.listen(0, '127.0.0.1', done); }); const host = `http://127.0.0.1:${server.address().port}`;
const run = (...a) => new Promise((done) => { const p = spawn(process.execPath, [SCRIPT, ...a, '--widths', '360,1440'], { cwd: dir }); let out = ''; p.stdout.on('data', (d) => { out += d; }); p.stderr.on('data', (d) => { out += d; }); p.on('close', (code) => done({ code, out })); });

const browser = await openBrowser({ mode: 'chrome' });
try {
  for (const slug of ['bread', 'cake', 'cards', 'signs', 'quiet', 'fonts']) for (const width of [360, 1440]) {
    const ctx = await newContext(browser, { viewport: { width, height: 900 } }); const p = await newPage(ctx); await p.goto(`${host}/${slug}`); const t = await p.evaluate(inPage(snapshotTableInPage, {})); const { textBoxes } = await p.evaluate(inPage(clipInventoryInPage, { minCut: 2, rootSel: null, maxFindings: 1 }, morePrelude(null))); await ctx.close();
    const to = join(dir, 'stardust/replica/gates', `all-${width}`, slug); mkdirSync(to, { recursive: true }); writeFileSync(join(to, 'live-snapshot.json'), JSON.stringify({ url: `${host}/${slug}`, width, landmarks: t.landmarks, elements: { rows: t.rows }, nodes: t.nodes, dom: t.tree, probes: { contentPresence: { textBoxes } } }));
  }
} finally { await browser.close(); }
const file = (slug) => readFileSync(join(dir, 'stardust/replica/page-files', `${slug}.md`), 'utf8'); const line = (text, has) => text.split('\n').find((l) => l.includes(' @ ') && l.includes(has)) || '';

await check('every text and picture stands in the file with its box at each width, a paragraph as one line with its link and its other colours', async () => {
  const r = await run(); assert.equal(r.code, 0, r.out); const t = file('bread');
  assert.match(line(t, 'A page about bread'), /^ *h1 t\d+ "A page about bread" @ 0,60,360,32 \| 0,60,1440,48$/); assert.match(t, /: 28\/32 40\/48 · 700 · Arial · #222222 · start/);
  assert.match(line(t, 'Bread is'), /"Bread is \[strong t\d+: baked daily\] in \[a t\d+ → \/oven: our oven\], by hand\." @ 50,\d+,260,48 \| 50,\d+,1340,24$/); assert.match(line(t, 'section#card'), /bg #eeeeff @/);
  assert.match(line(t, 'large.svg'), /own 1200x800 alt "A loaf" ASK FOR 2000 @ 50,[\d.]+,150,100 \| 50,[\d.]+,300,200/);
});
await check('what is drawn at one width only, in a shape, in a shut panel or only read aloud is there and says so; what is never drawn is counted', () => {
  const t = file('bread'); assert.match(line(t, 'from your phone'), /@ 0,[\d.]+,360,24 \| -$/); assert.match(line(t, 'small.svg'), /alt "In a triangle" \(in a shape\)/); assert.match(line(t, 'shut panel'), /@ closed$/); assert.match(line(t, 'Next slide'), /@ beside$/); assert.match(line(t, 'The next one'), /@ beside 60,40 \| beside 60,40$/);
  assert.match(line(t, 'without a box'), /@ 0,[\d.]+,360,24 \| 0,[\d.]+,1440,24$/);
  assert.match(t, /"Only for a screen reader" \(only read aloud\)/); assert.ok(!t.includes('Never drawn')); assert.match(t, /- 1 elements? with words that/);
});
await check('a place that holds three designs, one of them seen, says so once; a pair, and several seen at once, do not', () => {
  const t = file('cards'); assert.equal(t.split('DESIGNS HERE,').length, 2, t); assert.match(line(t, 'Card of green'), / · 3 DESIGNS HERE, 1 seen: div\.green; not seen: div\.blue, div\.red\. Find out when$/); assert.match(t, /- 1 place\(s\) with "DESIGNS HERE"/); assert.ok(!file('bread').includes('DESIGNS HERE'));
});
await check('of the header only what this page alone has; --all has the rest', async () => {
  assert.ok(!file('cake').includes('Our shop')); assert.match(file('cake'), /"Cake week"/); assert.match(file('cake'), /1 lines of the header/); await run('cake', '--all'); assert.match(file('cake'), /"Our shop" → \/start/);
});
await check('the styles of one part agree with what the browser worked out, at each width', async () => {
  mkdirSync(join(dir, 'stardust/current/pages'), { recursive: true }); writeFileSync(join(dir, 'stardust/current/pages/bread.html'), PAGES['/bread']); const r = await run('styles', 'bread', 'section#card'); assert.equal(r.code, 0, r.out); const b = await openBrowser({ mode: 'chrome' });
  try { for (const width of [360, 1440]) { const p = await newPage(await newContext(b, { viewport: { width, height: 900 } })); await p.goto(`${host}/bread`); const v = await p.evaluate(() => { const c = getComputedStyle(document.querySelector('#card')); const i = getComputedStyle(document.querySelector('#photo')); return [c.paddingTop, c.marginTop, i.width, i.height]; }); assert.deepEqual(v, ['20px', '30px', ...(width === 360 ? ['150px', '100px'] : ['300px', '200px'])]); } } finally { await b.close(); }
  assert.match(r.out, /^section @ [\d,]+ \{ background #eef; margin 30px; padding 20px \}/m); assert.match(r.out, /img @ [\d,]+ \{ height 100px \| 200px from 601; width 150px \| 300px from 601 \}/);
});
await check('a page built otherwise that looks the same is not off', async () => { const r = await run('off', 'bread', `${host}/same`); assert.equal(r.code, 0, r.out); assert.match(r.out, /nothing is off; compared \d+ at 360, \d+ at 1440/); });
await check('a move is said once, where it starts; another colour, a missing and an extra text are named, one line for all widths', async () => {
  const r = await run('off', 'bread', `${host}/ours`); assert.equal(r.code, 2, r.out); const l = r.out.split('\n').filter((x) => x.startsWith('- '));
  assert.equal(l.filter((x) => /\+12 px/.test(x)).length, 1, r.out); assert.match(l[0], /"Bread is baked daily in our oven, by hand\." \(p#text\): down from here on \+12 px; colour of "baked daily" #0000aa, source #aa0000$/); assert.ok(l.some((x) => /last words.*: missing$/.test(x)), r.out); assert.ok(l.some((x) => x === '- only in ours: "Words nobody wrote"'), r.out);
});
await check('several pages in one call: what is off alike comes once with its pages, the rest under its page; a page that answers no is said, the others are compared', async () => {
  PAGES['/cake'] = page({ more: '#card strong{color:#00a}h1{letter-spacing:2px;font-weight:400}', own: 'Cake week' }); const was = PAGES['/bread']; PAGES['/bread'] = page({ more: '#card strong{color:#00a}#card{margin-top:42px}' });
  try {
    const r = await run('off', 'bread', 'cake', host); assert.equal(r.code, 2, r.out); const [head, ...pages] = r.out.split(/\n(?=bread: |cake: )/); assert.equal(pages.length, 2, r.out);
    assert.match(head, /Off alike on several pages: 1\..*\n- "Bread is baked daily in our oven, by hand\." \(p#text\): colour of "baked daily" #0000aa, source #aa0000 · on 2 pages: bread, cake$/m); assert.match(r.out, /^- .*\(p#text\): down from here on \+12 px$/m); assert.match(r.out, /^- "A page about bread" \(h1\): .*weight 400, source 700/m); assert.equal(r.out.split('#0000aa').length, 2, r.out);
    delete PAGES['/cake']; const no = await run('off', 'bread', 'cake', host); assert.equal(no.code, 1, no.out); assert.match(no.out, /cake: NOT compared: .* answered 404/); assert.match(no.out.trim().split('\n').at(-1), /^NOT compared, ask again for them: cake\./); assert.match(no.out, /bread: \d+ texts/);
  } finally { PAGES['/bread'] = was; PAGES['/cake'] = page({ own: 'Cake week' }); }
});
await check('an icon that ours draws in another way is not missing, one that nobody draws is; a picture of another part and from another copy is named with both values', async () => {
  const r = await run('off', 'signs', `${host}/signs-ours`); assert.equal(r.code, 2, r.out); const l = r.out.split('\n').filter((x) => x.startsWith('- ')); assert.equal(l.filter((x) => /svg/.test(x)).length, 1, r.out); assert.match(l[0], /svg.*: missing$/); assert.equal(l[1], '- "Way 5" (span): right -32 px', 'without its icon the text stands elsewhere'); assert.equal(l.length, 5, r.out); assert.equal(l[2], '- 1 hard space (&nbsp;) missing: "Soft&nbsp;water"');
  assert.match(l[3], /p-400-200\.bmp .*: shows another part: its file is 1 times as wide as high, source 2; copy 900 px wide, source 400$/); assert.match(l[4], /p-400-400\.bmp .*: object-position 50% 50%, source 50% 20%$/);
});
await check('what needs no repair is not said: only a photo without words that stands lower, and the line height that pushes the next text down', async () => {
  const r = await run('off', 'quiet', `${host}/quiet-ours`); const l = r.out.split('\n').filter((x) => x.startsWith('- ')); assert.equal(l.length, 3, r.out); assert.match(l[0], /p-300-150\.bmp.*: down.* \+2 px/); assert.match(l[1], /"A line that pushes" \(p\.push\): .*size 16\/34, source 16\/24/); assert.match(l[2], /"What it pushes down" \(p\): down/);
});
await check('a font that only has another name is said once; one that is drawn another way is said on its text', async () => {
  const r = await run('off', 'fonts', `${host}/fonts-ours`); assert.equal(r.code, 2, r.out); const l = r.out.split('\n').filter((x) => x.startsWith('- ')); assert.equal(l.length, 2, r.out); assert.match(l[0], /^- font "Arial" is called "arial" here and drawn alike/); assert.match(l[1], /"Closed on Mondays" \(p\.other\): .*family Courier, source Arial/); assert.match(r.out, /^fonts: 1 texts and pictures are off;/m);
  const row = (px, same, fact = 'family B, source A') => ({ name: 'x', facts: [fact, 'colour red'], fonts: [{ there: 'A', here: 'B', px, same }] }); const facts = (...rows) => oneFont([{ slug: 'p', rows: rows.slice(0, 1) }, { slug: 'q', rows: rows.slice(1) }]).pages.map((q) => q.rows.map((x) => x.facts.length).join('')).join(' ');
  assert.equal(facts(row(300, true), row(300, true), row(40, null)), '1 11', 'told over all pages'); assert.equal(facts(row(300, true), row(100, true)), '2 2', 'too few lines to know'); assert.equal(facts(row(600, true), row(600, false)), '2 2', 'another font'); assert.equal(facts(row(900, true), row(60, false)), '1 2', 'the text that is not as long keeps it');
});
await check('a file of another shape is no fault at a width whose picture passed', async () => {
  const to = join(dir, 'stardust/replica/gates/check/pages'); mkdirSync(to, { recursive: true }); writeFileSync(join(to, 'signs.json'), JSON.stringify({ widths: { 360: { pixelPass: true }, 1440: { pixelPass: false } } })); const r = await run('off', 'signs', `${host}/signs-ours`); assert.match(r.out, /p-400-200\.bmp .*shows another part: its file is 1 times as wide as high, source 2 at 1440$/m);
});
await check('a page that does not come beside the others is asked for once more, alone', async () => { PAGES['/drops'] = PAGES['/same']; const r = await run('off', 'bread', `${host}/drops`); assert.equal(r.code, 0, r.out); assert.equal(drops, 0); assert.match(r.out, /nothing is off; compared \d+ at 360, \d+ at 1440/); });
await check('a list that is cut keeps the largest differences, not the first, and says how many it leaves out', async () => {
  PAGES['/long'] = page({ late: Array.from({ length: 30 }, (_, i) => `<p${i === 28 ? ' style="font-size:30px;line-height:90px"' : ''}>Line number ${i + 1}</p>`).join('') }); const r = await run('off', 'bread', `${host}/long`); const l = r.out.split('\n').filter((x) => x.startsWith('- '));
  assert.match(r.out, /^The 25 largest of 31, the largest first:$/m); assert.match(r.out, /^… and 6 smaller ones left out: repair these first, the check says what is left$/m); assert.equal(l.length, 25, r.out); assert.match(l[0], /only in ours: "Line number 29"/, r.out);
});
await check('another copy or part of a picture comes after what moves or is missing, however large; when a list is cut five of them are still in it', () => {
  const it = (n, size, copy = false) => ({ n, size, copy }); const names = (l) => l.map((x) => x.n).join(''); assert.equal(names(largestFirst([it('a', 9, true), it('b', 1), it('c', 5), it('d', 7, true)])), 'cbad');
  const many = [...Array.from({ length: 30 }, (_, i) => it(`m${i} `, 100 - i)), ...Array.from({ length: 8 }, (_, i) => it(`c${i} `, 1000 - i, true))]; const seen = largestFirst(many, 25).slice(0, 25); assert.deepEqual([seen.filter((x) => x.copy).length, seen[19].n, seen[20].n], [5, 'm19 ', 'c0 ']); assert.equal(largestFirst(many, 25).length, 38); assert.equal(largestFirst(many.slice(20), 25).slice(0, 25).filter((x) => x.copy).length, 8, 'with room for all, all are there');
  const x = (name, fact, size) => ({ name, sel: 'img', facts: [fact], sizes: [size] }); const pages = ['a', 'b'].map((slug) => ({ slug, rows: [x('one', 'shows another part: its file is 1 times as wide as high, source 2', 900), x('two', 'down from here on +4 px', 10)] })); assert.match(offAlike(pages).alike[0], /down from here/);
});
await check('alike: the same finding on elements of one name counts on every page, a missing text only where it is the same one', () => {
  const x = (name, sel, ...facts) => ({ name, sel, facts }); const size = 'size 17/27, source 18/28'; const a = { slug: 'a', rows: [x('"One"', 'p.intro', size, 'down +5 px'), x('"Two"', 'p.intro', size), x('"Gone"', 'p', 'missing'), x('"Logo"', 'a', 'down +2 px'), x('"New"', undefined, 'only in ours')] }; const b = { slug: 'b', rows: [x('"Three"', 'p.intro', size), x('"Lost"', 'p', 'missing'), x('"Logo"', 'a', 'down +2 px'), x('"New"', undefined, 'only in ours')] };
  const r = offAlike([a, b]); assert.deepEqual(r.alike, [`p.intro: ${size}, first at "One" · on 2 pages: a (2), b`, '"Logo" (a): down +2 px · on 2 pages: a, b', 'only in ours: "New" · on 2 pages: a, b']); assert.deepEqual(r.pages, [{ slug: 'a', rows: [x('"One"', 'p.intro', 'down +5 px'), x('"Gone"', 'p', 'missing')] }, { slug: 'b', rows: [x('"Lost"', 'p', 'missing')] }]); assert.deepEqual(offAlike([a]).alike, []);
});
await check('a long page comes in parts, named with their lines at the head; a record from before slides without a box were known says the same', async () => {
  /* eslint-disable no-bitwise */ const from = join(dir, 'stardust/replica/gates/all-1440/bread/live-snapshot.json'); const s = JSON.parse(readFileSync(from, 'utf8')); const n = s.elements.rows.findIndex((r) => r[4] === 0 && r[6] === 0 && r[8] & 1); assert.ok(n > 0); s.elements.rows[n][8] |= 2; s.elements.rows[n + 1][8] |= 4; writeFileSync(from, JSON.stringify(s)); await run('bread'); assert.match(line(file('bread'), 'without a box'), /\| 0,[\d.]+,1440,24$/);
  const it = (depth) => ({ it: { depth }, line: 'x'.repeat(3000) }); const long = [it(0), it(1), it(2), it(2), it(1), it(1), it(1), it(0)]; const parts = split(long); assert.deepEqual(parts.map((p) => p.length), [4, 3, 1]); assert.deepEqual(parts.flat(), long);
});
await check('the comparison takes a place among the browsers of the project, one comparison at a time: it waits while others have them all, and while another one compares', async () => {
  const q = join(dir, 'stardust/.work/browsers'); const places = [join(q, 'place-0'), join(q, 'place-1'), join(q, 'place-2'), join(`${q}-off`, 'place-0')]; for (const d of [q, `${q}-off`]) mkdirSync(d, { recursive: true });
  for (const held of [places.slice(0, 3), places.slice(3)]) { for (const f of held) writeFileSync(f, String(process.pid)); const t0 = Date.now(); let ended = 0; const r = run('off', 'bread', `${host}/same`).then((x) => { ended = Date.now(); return x; }); await new Promise((ok) => { setTimeout(ok, 4000); }); assert.equal(ended, 0, 'it waits'); for (const f of held) rmSync(f); const { code, out } = await r; assert.equal(code, 0, out); assert.ok(ended - t0 > 4000); }
});
await check('no such page, no address and an unknown flag are said', async () => { assert.equal((await run('tea')).code, 2); assert.equal((await run('off', 'bread')).code, 125); assert.equal((await run('--fast')).code, 125); assert.match((await run('--help')).out, /Usage: node page-file/); });
await check('two lists are paired in order, whatever stands between', () => { assert.deepEqual(align([...'abcabc'], [...'abxabc']), [[0, 0], [1, 1], [3, 3], [4, 4], [5, 5]]); assert.deepEqual(align([], ['a']), []); assert.deepEqual(align([...'pqr'], [...'rq']).length, 1); });

server.close(); rmSync(dir, { recursive: true, force: true }); if (failed) { console.log(`${failed} failed`); process.exit(1); } console.log('page-file: all checks passed');
