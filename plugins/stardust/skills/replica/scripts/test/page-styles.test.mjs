#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-restricted-syntax, object-curly-newline */
/**
 * skills/replica/scripts/test/page-styles.test.mjs — what is set on one part of a frozen page, worked out from its record and its saved sheets. No browser, no site.
 *   node test/page-styles.test.mjs
 */
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseHTML } from '../../../spec/scripts/lib.mjs';
import { savedSheets } from '../page-file.mjs';
import { bare, fits, mediaAt, readSelector, sums, takes } from '../page-styles.mjs';

const SCRIPT = fileURLToPath(new URL('../page-file.mjs', import.meta.url)); const dir = mkdtempSync(join(tmpdir(), 'page-styles-'));
let failed = 0; const check = (what, fn) => { try { fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message}`); } };
const put = (f, text) => { const to = join(dir, f); mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, text); };
/** A page as the freeze records it: the box of an element is its attribute "box" (x,y,w,h), "off" = not drawn. */
function record(html, width) {
  const rows = []; const nodes = {}; const make = (el, parent, inBody) => {
    const inside = inBody || el.tag === 'body'; const n = inside ? rows.length : -1; const { box = '0,0,200,20', off, nat, ...attrs } = el.attrs; const own = el.children.filter((c) => c.text).map((c) => c.text).join(' ').trim();
    if (inside) { rows.push([n, parent, -1, `${el.tag}${attrs.id ? `#${attrs.id}` : ''}${(attrs.class || '').split(/\s+/).filter(Boolean).map((c) => `.${c}`).join('')}`, ...box.split(',').map(Number), off === undefined ? 17 : 0]); if (off === undefined) nodes[n] = { ...(nat ? { nat } : {}), role: el.tag === 'img' ? 'image' : null, own, fs: 16, lh: 24, fw: '400', color: 'rgb(0, 0, 0)', ff: 'Arial', tt: 'none', ta: 'start' }; }
    const node = [el.tag, attrs, n, ...el.children.map((c) => (c.tag ? make(c, n, inside) : c.text))]; if (inside) rows[n][0] = rows.length - 1; return node;
  };
  const dom = make(parseHTML(html).children.find((c) => c.tag === 'html'), -1, false); return { url: 'https://shop.example/bread', width, vh: 900, landmarks: [], elements: { rows }, nodes, dom, probes: {} };
}
const freeze = (slug, html, other = {}) => { for (const w of [360, 768, 1440]) put(`stardust/replica/gates/all-${w}/${slug}/live-snapshot.json`, JSON.stringify(record(other[w] || html, w))); put(`stardust/current/pages/${slug}.html`, html); };
const run = (...a) => { const r = spawnSync(process.execPath, [SCRIPT, 'styles', ...a, '--widths', '360,768,1440'], { cwd: dir, encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; };
const line = (out, has) => out.split('\n').slice(3).find((l) => l.includes(has)) || '';

const card = (n, tone) => `<a class="sf-Tile sf-Tile--${n}" style="--sf-tone:${tone}" href="/${n}" box="${n * 100},200,90,300"><div class="sf-Tile__veil" box="${n * 100},200,90,300"></div><h2>Loaf ${n}</h2><span class="sf-Tile__more" off>Read on</span></a>`;
const HTML = `<html><head><style>
  html{font-size:62.5%} :root{--sf-space:1.2rem;--sf-lift:calc(var(--sf-half) * -2);--sf-half:4px} /* sf-secret: the shop's own note */
  .sf-Grid{display:grid;grid-template-columns:[sf-start] 1fr [sf-end];gap:var(--sf-gap,12px 0);padding:var(--sf-pad,16px 0 0)}
  @media (min-width:750px){.sf-Grid{grid-template-columns:repeat(3,1fr)}} @media (width < 750px){.sf-Grid{background:#EEF}}
  .sf-Tile{position:relative;padding:var(--sf-space) 2rem;align-items:null;min-height:72px;min-width:10px;color:#111;background:var(--sf-tone);border:0 solid red;transition:--sf-x 1s,transform .3s ease}
  .sf-Tile{border-radius:4px;border-radius:nonsense()} .sf-Tile:hover{transform:translateY(var(--sf-lift));color:#111}
  .sf-Tile::before{content:"";position:absolute;inset:0;box-shadow:0 0 #0000,0 1px 2px #0003} .sf-Tile:hover .sf-Tile__veil{opacity:0} .sf-Tile::after{content:none;left:-10px}
  .sf-Tile__veil{position:absolute;top:0;left:0;width:100%;height:100%;background:url("https://files.example/a/b/veil.png?w=9#x") center;animation:sf-drift 3s infinite} .sf-Tile__more{opacity:0} .sf-Tile:hover .sf-Tile__more{opacity:1}
  .sf-Side{grid-area:sf-aside;margin:0 auto} .sf-Side:focus{margin:9px} #late{margin-top:5px} @media print{.sf-Side{margin:99px}} @container sf-box (min-width:1px){.sf-Side{padding:7px}} .sf-Side ul{ & li{padding-left:3px;&:hover{padding-left:6px}} }
</style><link rel="stylesheet" href="/theme/shop.min.css?v=3"><link rel="stylesheet" href="https://other.example/gone.css"></head><body><main box="0,0,360,900"><div class="sf-Grid" box="0,200,360,300">${card(1, '#fff')}${card(2, '#eee')}${card(3, '#ddd')}</div>
  <div class="sf-Side" box="0,600,200,99"><ul><li id="late">One</li></ul></div></main></body></html>`;
freeze('bread', HTML); put('stardust/current/assets/css/shop.min.css', '.sf-Grid{margin-top:3rem !important} .sf-Grid{margin-top:1px}');

check('layout, spacing and the width at which the source itself switches, with sizes and custom properties worked out', () => {
  const { code, out } = run('bread', 'div.sf-Grid'); assert.equal(code, 0, out); const l = line(out, 'div @ 0,200');
  assert.match(l, /grid-template-columns 1fr \| repeat\(3, ?1fr\) from 750/); assert.match(l, /background #eef \| - from 750/); assert.match(l, /row-gap 12px/); assert.match(l, /padding 16px 0 0/); assert.match(l, /margin 30px 0 0/);
  assert.match(line(out, '3× a @'), /padding 12px 20px/);
});
check('elements built alike are one line, a value that differs is given for each', () => { const l = line(run('bread', 'div.sf-Grid').out, '3× a @'); assert.match(l, /background #fff \/ #eee \/ #ddd/); });
check('hover on the element and on one around it, ::before, and what only a hover shows', () => {
  const { out } = run('bread', 'div.sf-Grid'); const l = line(out, '3× a @'); assert.match(l, /\{ hovered: transform translateY\(-8px\) \}/); assert.match(l, /\{ ::before: box-shadow 0 1px 2px #0003; inset 0; position absolute \}/); assert.ok(!l.includes('::after'), l);
  assert.match(line(out, 'div @ 100,200'), /inset 0;.*\{ hovered around it: opacity 0 \}/); assert.match(line(out, 'Read on'), /\(not seen at rest\) \{ opacity 0 \} \{ hovered around it: opacity 1 \}/);
});
check('values a browser does not take, and values that change nothing, are left out; the good one before a bad one stands', () => { const l = line(run('bread', 'div.sf-Grid').out, '3× a @'); assert.ok(!/null|nonsense|min-|border 0|color/.test(l), l); assert.match(l, /border-radius 4px/); });
check('the page file names the ring the source draws for the keyboard, and the links that open a new tab', () => {
  freeze('keys', `<html><head><style>:root{--ring:#123456} a:hover{color:red} a:focus-visible,button:focus{outline:none;box-shadow:0 0 0 2px var(--ring)} nav:focus a{color:blue} .dark a:focus{--ring:#fff} .own:focus-within{color:green} .mute:focus{outline:0}
    </style></head><body><nav><a href="/a">First</a><a href="https://maps.example/x" target="_blank">Map</a></nav><div class="dark"><a href="/b">Light</a></div><button>Send</button><input class="mute"><select class="own"></select><a href="/off" off>Never</a></body></html>`);
  const r = spawnSync(process.execPath, [SCRIPT, 'keys', '--all', '--widths', '360,768,1440'], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); const text = readFileSync(join(dir, 'stardust/replica/page-files/keys.md'), 'utf8'); const l = text.split('## Keyboard focus')[1].split('\n\n')[0].split('\n').filter((x) => x.startsWith('- '));
  assert.deepEqual(l, ['- 3 controls (a "First", a "Map", button "Send"): box-shadow 0 0 0 2px #123456; no ring of the browser', '- 1 control (a "Light"): box-shadow 0 0 0 2px #fff; no ring of the browser',
    '- 1 control (input.mute): no ring of the browser and nothing else: a script may draw one, look at the live page', '- 1 control (select.own): color green; the browser\'s own ring'], text);
  assert.match(text, /→ https:\/\/maps\.example\/x NEW TAB /); assert.ok(!/→ \/a NEW/.test(text));
});
check('no selector, class, comment, custom property or other name of the source', () => {
  const { out } = run('bread', '1'); const said = out.split('\n').slice(3).join('\n').split('\nNot here:')[0]; assert.ok(said.length > 300, said); assert.ok(!/sf-|--\w|secret|\/\*|var\(|cdn\.|[.#][a-z]+ \{|\?w=/i.test(said.replace(/veil\.png/g, '')), said); assert.match(said, /url\(veil\.png\)/); assert.match(said, /runs by itself 3s infinite/);
});
check('what it cannot say is said: time, names of the grid, containers, sheets that are not saved', () => { const { out } = run('bread', 'main'); for (const w of [/changes with time/, /grid uses names/, /1 rule\(s\) depend on the size of a container/, /MISSING here[^]*https:\/\/other\.example\/gone\.css/]) assert.match(out, w); assert.ok(!out.includes('shop.min.css')); assert.ok(!/padding 7px|99px|margin 9px/.test(out)); });
check('a rule inside a rule', () => { const l = line(run('bread', 'div.sf-Side').out, 'li "One"'); assert.match(l, /padding 0 0 0 3px/); assert.match(l, /hovered: padding-left 6px/); });
check('a value a script set is marked; one that no rule switches says at which width it was seen', () => {
  const at = (h) => `<html><head><style>.k{height:9px}</style></head><body><div class="k" ${h} box="0,0,99,60"><p>Words</p></div></body></html>`; freeze('late', at('style="height:60px"'), { 1440: at('style="height:80px"') }); const { out } = run('late', 'div.k'); assert.match(line(out, 'div @'), /height 60px \| 80px ~1440 \*/); assert.match(out, /a script may have set it/);
});
check('--up goes to the element around it, words find an element, an unknown one is said', () => { assert.match(run('bread', 'Loaf 2', '--up', '2').out, /3× a @/); assert.match(run('bread', '"Loaf 2"', '--up', '1').out, /^a @ 200,200/m); const r = run('bread', 'div.nowhere'); assert.equal(r.code, 2); assert.match(r.out, /nothing on bread is called/); assert.equal(run('bread', '9').code, 2); assert.equal(run('bread').code, 125); assert.equal(run('bread', '1', '--up', 'x').code, 125); });
check('an element of a component has no rules in the sheets of the page: said, not guessed', () => {
  const html = '<html><head><style>.k{padding:4px} b{margin:3px}</style></head><body><div class="k" box="0,0,99,60"><b>In</b></div></body></html>'; freeze('shadow', html); for (const w of [360, 768, 1440]) { const r = record(html, w); r.elements.rows.push([3, 1, 1, 'i', 0, 0, 9, 9, 1]); r.elements.rows[0][0] = 3; r.elements.rows[1][0] = 3; r.nodes[3] = { own: 'Deep', fs: 9, lh: 9 }; put(`stardust/replica/gates/all-${w}/shadow/live-snapshot.json`, JSON.stringify(r)); }
  assert.match(run('shadow', 'div.k').out, /1 element\(s\) stand in a component's shadow root/);
});

const tree = (html) => { const make = (n, parent) => { const e = { tag: n.tag, attrs: n.attrs, parent, own: n.children.filter((c) => c.text).map((c) => c.text).join(''), kids: [] }; e.classes = new Set((n.attrs.class || '').split(' ').filter(Boolean)); e.kids = n.children.filter((c) => c.tag).map((c) => make(c, e)); return e; }; return make(parseHTML(html).children[0], null); };
check('selectors: places, attributes, lists, escapes, siblings, :has', () => {
  const t = tree('<ul class="a"><li class="x md:flex" data-k="ab-c">1</li><li>2</li><li class="z"><i></i></li></ul>'); const [one, two, three] = t.kids; const yes = (s, e) => fits(e, readSelector(s));
  for (const [s, e] of [['ul > li:first-child', one], ['.md\\:flex', one], ['[data-k^="ab"]', one], ['[data-k|=ab]', one], ['li:nth-child(2n)', two], ['li:nth-last-child(1)', three], ['.x + li', two], ['.x ~ .z', three], ['li:not(.x, .z)', two], [':is(.q,.z)', three], ['li:has(> i)', three], ['i:empty', three.kids[0]], ['*', two]]) assert.ok(yes(s, e), s);
  for (const [s, e] of [['ul > i', three.kids[0]], ['li:nth-child(odd)', two], ['.x + .z', three], ['li:has(> i)', one], ['li:focus', one], ['li:hover', one]]) assert.ok(!yes(s, e), s); assert.deepEqual(readSelector(':where(#a) .b li:not(.c)').spec, [0, 2, 1]); assert.equal(typeof readSelector('li::-webkit-scrollbar'), 'symbol');
});
check('media queries: ranges, lists, not, em, and the widths at which they switch', () => {
  const ends = new Set(); assert.equal(mediaAt('screen and (min-width: 40em) and (max-width: 899.98px)', 700, 900, ends), true); assert.deepEqual([...ends].sort(), [640, 900]); assert.equal(mediaAt('(600px <= width < 900px)', 900), false); assert.equal(mediaAt('print, (width >= 600px)', 600), true); assert.equal(mediaAt('not all and (min-width: 600px)', 500), true); assert.equal(mediaAt('(hover: hover) and (pointer: fine)', 500), true); assert.equal(mediaAt('(prefers-reduced-motion: reduce)', 500), false); assert.equal(mediaAt('(min-width: 600px) or (color)', 500), null);
});
check('sums, values and names', () => {
  assert.equal(sums('calc(calc(20px + 180px)*-1)'), '-200px'); assert.equal(sums('translateY(calc(10px * -1))'), 'translateY(-10px)'); assert.equal(sums('calc(100% - 20px)'), 'calc(100% - 20px)'); assert.equal(sums('calc(50% * -1)'), '-50%');
  for (const [k, v] of [['padding-top', 'auto'], ['padding-top', '-3px'], ['width', '12'], ['align-items', 'null'], ['justify-content', "'space-between, row wrap'"], ['display', 'blok'], ['width', '10px\\9']]) assert.equal(takes(k, v), false, `${k}: ${v}`); for (const [k, v] of [['margin-top', 'auto'], ['width', 'min(10px, 5%)'], ['background', "url('a:b')"], ['border-radius', '4px / 8px'], ['content', '"\\f106"']]) assert.equal(takes(k, v), true, `${k}: ${v}`);
  assert.equal(bare('grid-area', 'hero'), null); assert.equal(bare('grid-area', '1 / 2'), '1 / 2'); assert.equal(bare('animation', 'spin 2s linear infinite'), 'runs by itself 2s linear infinite');
});
check('a sheet is found under its own name, under its path and without the number in it; two that fit are not guessed', () => {
  const { missing } = savedSheets('<link rel=stylesheet href="/lib/a/button/clientlib-button.lc-0123456789abcdef0123-lc.min.css"><link rel="stylesheet" href="/x/one.css"><link rel="stylesheet" media="print" href="/p.css"><!-- <link rel="stylesheet" href="/c.css"> -->', 'https://shop.example/', []); assert.deepEqual(missing, ['https://shop.example/lib/a/button/clientlib-button.lc-0123456789abcdef0123-lc.min.css', 'https://shop.example/x/one.css']);
  put('s/button_clientlib-button.css', 'a{}'); put('s/one.css', 'b{}'); put('t/one.css', 'c{}'); const r = savedSheets('<link rel=stylesheet href="/lib/a/button/clientlib-button.lc-0123456789abcdef0123-lc.min.css"><link rel="stylesheet" href="/x/one.css">', 'https://shop.example/', ['s/button_clientlib-button.css', 's/one.css', 't/one.css'].map((f) => join(dir, f))); assert.deepEqual(r.sheets, ['a{}']); assert.deepEqual(r.missing, ['https://shop.example/x/one.css']);
});
check('pictures whose frame has a height of its own: the page file says the rule once, with what is on the picture itself. Not: a frame in the shape of the file, one whose rule gives another height, two only', () => {
  const page = (n, pad, h, css = '') => `<html><head><style>.sf-Fig{position:relative;margin:0 0 16px} .sf-Fig picture{position:absolute;top:0;left:0;width:100%;content-visibility:auto} ${css}</style></head><body><main box="0,0,768,4000">${Array.from({ length: n }, (_, i) => `<figure class="sf-Fig" box="34,${i * 600},700,${h}"><div style="padding-bottom:${pad}%" box="34,${i * 600},700,${h}"></div><picture box="34,${i * 600},700,531.4"><img alt="Step ${i}" src="/${i}.png" nat="700x530" box="34,${i * 600},700,531.4"></picture></figure><p box="34,${i * 600 + 560},700,20">Words ${i}</p>`).join('')}</main></body></html>`;
  const file = (slug, html) => { freeze(slug, html); const r = spawnSync(process.execPath, [SCRIPT, slug, '--widths', '360,768,1440'], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stderr); return readFileSync(join(dir, `stardust/replica/page-files/${slug}.md`), 'utf8'); };
  const said = file('steps', page(4, 75.8, 530.6)); assert.match(said, /## Pictures\n4 pictures stand in a frame like this, whose height is a number of its own\. [^\n]+\nfigure @ 34,0,700,531 \{ [^\n]*position relative[^\n]*\}\n  div [^\n]*padding 0 0 75\.8%[^\n]*\n  picture [^\n]*content-visibility auto[^\n]*position absolute/); assert.equal(said.split('4 pictures').length, 2);
  const at = Number(/^1: lines (\d+)-/m.exec(said)?.[1] || 0); if (at) assert.equal(said.split('\n')[at - 1], '## 1');
  for (const [slug, html] of [['same', page(4, 75.8, 530.6).replaceAll('700,531.4', '700,530.6').replaceAll('700x530', '7000x5306')], ['odd', page(4, 60, 530.6)], ['two', page(2, 75.8, 530.6)]]) assert.doesNotMatch(file(slug, html), /## Pictures/, slug);
});
check('the page file says which copy of a picture the live page drew, from which list, and what part of it is kept; a page without lists has no word about it', () => {
  const list = (top) => [400, 750, 1000, ...top].map((w) => `/a?w=${w} ${w}w`).join(', '); const img = (n, over = '') => `<img src="/a${n}.jpg" alt="Loaf ${n}" nat="300x200" box="0,${n * 400},300,300"${over}>`;
  const page = (inner) => `<html><body box="0,0,1440,3000"><main box="0,0,1440,3000">${inner}</main></body></html>`; const file = (slug, html) => { freeze(slug, html); const r = spawnSync(process.execPath, [SCRIPT, slug, '--widths', '360,768,1440'], { cwd: dir, encoding: 'utf8' }); assert.equal(r.status, 0, r.stdout + r.stderr); return readFileSync(join(dir, 'stardust/replica/page-files', `${slug}.md`), 'utf8'); };
  const t = file('copies', page([1, 2].map((n) => img(n, ` srcset="${list(n === 1 ? [2400] : [2600])}" sizes="(max-width: 600px) 100vw, 500px"`)).join('') + img(3)));
  assert.match(line(t, 'a1.jpg'), / a1\.jpg file 400w 750w = \(A\) shape 1\.5 alt "Loaf 1"/); assert.match(line(t, 'a2.jpg'), /\(A\)/, 'above 2000 px the platform has nothing'); assert.match(line(t, 'a3.jpg'), / a3\.jpg own 300x200 alt/);
  assert.match(t, /\n## Pictures\n[^\n]+\nA: 2 pictures, 400w 750w 1000w and wider; sizes "\(max-width: 600px\) 100vw, 500px"\n/); const at = Number(/^1: lines (\d+)-/m.exec(t)?.[1] || 0); if (at) assert.equal(t.split('\n')[at - 1], '## 1');
  assert.doesNotMatch(file('plain', page(img(1))), /list A|## Pictures| file \d/);
});
rmSync(dir, { recursive: true, force: true }); if (failed) { console.log(`${failed} failed`); process.exitCode = 1; }
