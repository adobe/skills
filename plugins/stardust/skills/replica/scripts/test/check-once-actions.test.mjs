#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * The actions of a page in check-once.mjs, with a real Chrome: freeze records them in the load it makes anyway, check uses ours and fails
 * the page whose picture is right and whose menu is not, a result stands only while what it is made of does, the menus of one header are
 * used once, and a second failure looks at the live page again, once.
 *   node test/check-once-actions.test.mjs
 */
import assert from 'node:assert/strict';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const NAV = '<ul><li><a href="/tours">Tours</a></li><li><a href="/boats">Boats</a></li></ul>';
const JS = `const h = document.querySelector('header'); const b = h.querySelector('button'); const p = h.querySelector('div');
fetch('/nav.plain.html').then((r) => r.text()).then((t) => { p.innerHTML = t; });
b.addEventListener('click', () => { const o = b.getAttribute('aria-expanded') !== 'true'; b.setAttribute('aria-expanded', o); p.hidden = !o; });
document.querySelectorAll('main button').forEach((x) => x.addEventListener('click', () => { x.nextElementSibling.hidden = !x.nextElementSibling.hidden; }));\n`;
const slugs = ['index', 'blog', 'shop'];
const f = await siteFixture('check-once-actions', { slugs, width: 1440, code: { 'scripts/scripts.js': JS, 'nav.plain.html': NAV }, css: 'body{margin:0;font:16px/24px sans-serif;color:#222} header{height:60px;background:#eee} header div{position:absolute;top:60px;left:0;width:300px;background:#fff} [hidden]{display:none}\n',
  body: (p) => `<header><button aria-expanded="false">Menu</button><a href="#">Top</a><div hidden></div></header><main><h1>Page ${p}</h1><button>Opening hours ${p}</button><p hidden>From nine to five.</p><div style="height:700px;background:#cde"></div></main><script src="/scripts/scripts.js"></script>` });
if (!f) process.exit(0);
f.put('blocks/card/card.css', '.card { color: red; }\n');
const { check } = f; const G = 'stardust/replica/gates'; const json = (x) => JSON.parse(f.get(x)); const used = () => f.steps('actions').length; const acts = (slug) => f.record(slug).actions;

const bare = await f.freeze();
await check('freeze: one live load a page, the actions and what they show beside the reference, the menus used on the first page only', () => {
  assert.equal(bare.code, 0, bare.out); assert.equal(f.loads.live, 3); const r = slugs.map((s) => json(`${G}/all-1440/${s}/actions/record.json`));
  assert.deepEqual(r.map((x) => x.header.same || null).sort(), [null, 'index', 'index'].sort()); assert.ok(r.every((x) => x.controls.length === 3));
  assert.match(f.get(`${G}/all-1440/index/actions/header.md`), /\*\*Menu\*\*[^\n]*pressed; shows/); assert.match(f.get(`${G}/all-1440/index/actions/header.md`), /- Boats → http/); assert.match(f.get(`${G}/all-1440/index/actions/record.md`), /controls of the header are in header\.md/); assert.doesNotMatch(f.get(`${G}/all-1440/index/actions/record.md`), /Boats/);
});
const first = await f.run();
await check('our pages do the same: they pass, the menus were used once', () => { assert.equal(first.code, 0, first.out); assert.match(first.out, /actions used on 3 page × width, 0 not again/); assert.equal(f.steps('actions').filter((x) => x.header === 'index').length, 2); assert.deepEqual(slugs.map((s) => acts(s).problems), [[], [], []]); });
const n1 = used(); const second = await f.run();
await check('nothing changed: no action is used again', () => { assert.equal(second.code, 0, second.out); assert.equal(used(), n1); assert.match(second.out, /actions used on 0 page × width, 3 not again/); });

f.put('scripts/scripts.js', JS.replace('x.nextElementSibling.hidden = !x.nextElementSibling.hidden;', "if (!/blog/.test(x.textContent)) x.nextElementSibling.hidden = !x.nextElementSibling.hidden;"));
const pictures = f.steps('picture').length; const third = await f.run();
await check('a script broke and no pixel changed: the pictures stand, the actions are used again, and that page alone fails', () => {
  assert.equal(third.code, 2, third.out); assert.equal(f.steps('picture').length, pictures, third.out); assert.equal(used(), n1 + 3); assert.match(third.out, /✗ blog — 1440: action "Opening hours blog" does nothing: on the live page it shows From nine to five/); assert.match(third.out, /2 of 3 page\(s\) pass/);
  assert.equal(f.record('blog').pixelPass, true); assert.equal(f.record('blog').fails, 1); assert.equal(f.loads.live, 3);
});
const fourth = await f.run('--only', 'blog');
await check('it fails again, unchanged: the live page is looked at once more and says the same', () => { assert.equal(fourth.code, 2, fourth.out); assert.equal(f.loads.live, 4, fourth.out); assert.ok(json(`${G}/all-1440/blog/actions-2/record.json`)); assert.equal(f.record('blog').fails, 1); });
await f.run('--only', 'blog'); await check('and never again', () => assert.equal(f.loads.live, 4));

f.put('scripts/scripts.js', JS); f.put('content/nav.html', NAV.replace('/boats', '/ships')); const n2 = used(); const nav = await f.run();
await check('the menu\'s document changed: used again, and the page that used the menus fails with the link', () => { assert.equal(nav.code, 2, nav.out); assert.equal(used(), n2 + 3); assert.match(nav.out, /✗ index — 1440: action "Menu" links missing: \/boats/); assert.match(nav.out, /2 of 3 page\(s\) pass/); });
f.put('content/nav.html', NAV); const good = await f.run(); await check('repaired, with the same picture: it passes', () => assert.equal(good.code, 0, good.out));
f.put('content/shop.html', '<main><div>shop, edited</div></main>'); const n3 = used(); const doc = await f.run(); await check('one page\'s document changed: only its own actions are used again', () => { assert.equal(doc.code, 0, doc.out); assert.equal(used(), n3 + 1); });

const dir = join(f.cwd, G, 'all-1440/shop'); const bytes = () => ['baseline.png', 'baseline.json', 'live-snapshot.json'].map((x) => readFileSync(join(dir, x)).toString('base64')); const was = bytes();
rmSync(join(dir, 'actions'), { recursive: true }); const OLD = `${G}/all-1440/blog/actions/record.json`; f.put(OLD, JSON.stringify({ ...json(OLD), version: json(OLD).version - 1 })); const without = await f.run('--only', 'shop,blog');
await check('a reference from before actions were recorded, or with a record made another way, judges the pictures only, passes no page, and says what to do', () => { assert.equal(without.code, 2, without.out); assert.match(without.out, /cannot pass yet, the live page's menus and actions are not recorded by this version of the scripts \(of blog there are records of another one, which are not compared\): (?=[^\n]*shop)(?=[^\n]*blog)[^\n]*Start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze" again/); });
const before = f.loads.live; const again = await f.freeze();
await check('freeze then records them in one load each and leaves the reference as it is', () => { assert.equal(again.code, 0, again.out); assert.match(again.out, /3 already there, the actions of 2 recorded now/); assert.equal(f.loads.live, before + 2); assert.deepEqual(bytes(), was); });
const whole = await f.run(); await check('and the page passes', () => assert.equal(whole.code, 0, whole.out));

// a picture that fails twice, then an action: the live page is looked at once for each
const CARD = f.get('styles/styles.css'); const had = f.loads.live; f.put('styles/styles.css', `${CARD}.build.shop main div{background:#fcc!important}\n`); await f.run('--only', 'shop'); f.put('styles/styles.css', `${CARD}.build.shop main div{background:#fdd!important}\n`); const drawn = await f.run('--only', 'shop'); const n4 = f.loads.live;
await check('only the picture fails: the second look leaves the actions alone', () => { assert.equal(drawn.code, 2, drawn.out); assert.match(f.record('shop').reasons.join(), /^pixel/, drawn.out); assert.equal(n4, had + 1); assert.throws(() => f.get(`${G}/all-1440/shop/actions-2/record.json`), /ENOENT/); });
f.put('styles/styles.css', CARD); const back = await f.run(); await check('the picture is repaired: the page passes', () => assert.equal(back.code, 0, back.out));
f.put('scripts/scripts.js', JS.replace('x.nextElementSibling.hidden = !x.nextElementSibling.hidden;', "if (!/shop/.test(x.textContent)) x.nextElementSibling.hidden = !x.nextElementSibling.hidden;")); const later = await f.run('--only', 'shop'); await f.run('--only', 'shop');
await check('then an action fails: one more look, with the actions, and no other', () => { assert.equal(later.code, 2, later.out); assert.match(later.out, /action "Opening hours shop" does nothing/); assert.equal(f.loads.live, n4 + 1, later.out); assert.ok(json(`${G}/all-1440/shop/actions-2/record.json`)); assert.deepEqual(json(`${G}/all-1440/shop/rechecks.json`).map((x) => x.actions), [false, true]); });
f.put('scripts/scripts.js', JS); const right = await f.run(); await check('repaired: every page passes', () => assert.equal(right.code, 0, right.out));

// ours has the header first on another page than the live site: the home page is not part of this check
for (const s of slugs) { rmSync(join(f.cwd, G, 'all-1440', s, 'actions-here'), { recursive: true, force: true }); rmSync(join(f.cwd, G, 'check/pages', `${s}.json`)); } f.put('content/nav.html', NAV.replace('/boats', '/ships')); const looks = f.loads.live; const two = await f.run('--only', 'blog,shop');
await check('a header fault is listed on the page whose menus were used, the other one names that page and fails too', () => {
  assert.equal(two.code, 2, two.out); const lists = ['blog', 'shop'].find((s) => /"Menu" links missing: \/boats/.test(f.record(s).reasons.join())); const names = lists === 'blog' ? 'shop' : 'blog'; assert.ok(lists, two.out); assert.deepEqual(f.record(names).reasons, [`action "header" see ${lists}: 1 fault of the header they share`]);
});
f.put('content/nav.html', NAV); const both = await f.run('--only', 'blog,shop'); await check('repaired: both pass', () => { assert.equal(both.code, 0, both.out); assert.equal(f.loads.live, looks); });
f.end();
