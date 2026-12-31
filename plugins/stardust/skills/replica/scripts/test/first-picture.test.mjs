#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/** first-picture.mjs: which picture is the large one of the first screen, whether it comes with the page's first step, and the line for the pages where it waits.   Run: node <this file> */
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { firstInPage, firstRepairs } from '../first-picture.mjs';
import { openRepairs } from '../check-once.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
const page = (slug, a, b = a) => ({ slug, widths: { 360: b ? { first: b } : {}, 768: {}, 1440: a ? { first: a } : {} } }); const late = (at, section = 2) => ({ late: true, in: at, section }); const well = { late: false, in: '.hero', section: 1 };
await check('one line for all pages, each place once; none where the picture comes at once, where there is none, or in a record from before', () => {
  const rows = [page('a', late('.picture')), page('b', late('.picture'), null), page('c', well, late('.carousel')), page('d', late('plain content', 3)), page('e', well), page('f', null)];
  const l = firstRepairs(rows); assert.equal(l.length, 1); assert.match(l[0], /^4 pages \(a, b, c, …\) — first picture: .*\(\.picture, section 2; \.carousel, section 2; plain content, section 3\)/); assert.ok(openRepairs(rows).includes(`REPAIR ${l[0]}`));
  assert.deepEqual(firstRepairs(rows.slice(4)), []); assert.deepEqual(firstRepairs([{ slug: 'old' }]), []); assert.match(firstRepairs(rows.slice(0, 1))[0], /^a — first picture/);
});
await check('a line of its own for what comes before it, for a film beside it and for a second copy; a late one is not said twice', () => {
  const well2 = { late: false, in: '.hero', section: 1 }; const l = firstRepairs([page('a', { ...well2, ahead: ['/scripts/embed.js'] }), page('b', { ...well2, ahead: ['/scripts/embed.js'], film: '/media/a.mp4', twice: '/media_1.jpeg' }), page('c', { ...late('.x'), ahead: ['/styles/fonts.css'] })]); assert.equal(l.length, 4);
  assert.match(l[0], /^c — first picture: the largest/); assert.match(l[1], /^2 pages \(a, b\) — first picture: these are asked for before it, and it waits for them: \/scripts\/embed\.js\. /); assert.match(l[2], /^b — first picture: a film .*: \/media\/a\.mp4\. /); assert.match(l[3], /^b — first picture: it is loaded twice, in two sizes: \/media_1\.jpeg\. /);
});
await check('one line for the pages whose words wait for a picture beside them, also without a large one', () => {
  const l = firstRepairs([page('a', { ...well, waits: true }), page('b', { late: false, in: 'plain content', section: 1, waits: true }), page('c', well)]); assert.equal(l.length, 1); assert.match(l[0], /^2 pages \(a, b\) — first picture: the words of the first section stand beside it/);
});
let there = true; try { createRequire(import.meta.url).resolve('playwright'); } catch { there = false; console.log('skip  our page in a browser (playwright not importable from the scripts dir)'); }
if (there) {
  const browser = await (await import('../../../stardust/scripts/browser.mjs')).openBrowser({ mode: 'chrome' });
  try {
    const p = await browser.newPage({ viewport: { width: 1000, height: 900 } }); const img = (w, h, more = 'loading="lazy"') => `<img ${more} style="display:block;width:${w}px;height:${h}px" src="data:image/gif;base64,R0lGODlhAQABAAAAACw=">`; const sec = (inner, block = '') => `<div class="section">${block ? `<div class="${block} block">${inner}</div>` : inner}</div>`;
    const ours = async (h, y = 0) => { await p.setContent(`<body style="margin:0"><header>${img(900, 300)}</header><main>${h}</main>`); await p.evaluate((to) => window.scrollTo(0, to), y); return p.evaluate(firstInPage); };
    await check('behind a bar: late, with its block and section; also when the page stands scrolled down', async () => {
      const h = `${sec('bar', 'breadcrumb')}${sec(img(800, 400), 'picture')}${sec('<div style="height:3000px"></div>')}`;
      assert.deepEqual(await ours(h), { late: true, in: '.picture', section: 2 }); assert.deepEqual(await ours(h, 1500), { late: true, in: '.picture', section: 2 });
    });
    await check('the large one counts, not a small one before it; in the first section it waits for next to nothing', async () => {
      const head = sec(`${img(60, 60, 'loading="eager"')}${img(800, 400)}`, 'head'); assert.deepEqual(await ours(head), { late: false, in: '.head', section: 1 }); assert.deepEqual(await ours(sec('bar') + head), { late: true, in: '.head', section: 2 }); assert.deepEqual(await ours(sec(`${img(60, 60)}${img(800, 400, 'loading="eager"')}`)), { late: false, in: 'plain content', section: 1 });
    });
    await check('in a later section: well when the first picture of that section is urgent, the largest one beside it counts with it', async () => {
      assert.deepEqual(await ours(sec('bar') + sec(`${img(300, 150, 'loading="eager"')}${img(800, 400)}`, 'cards')), { late: false, in: '.cards', section: 2 }); assert.deepEqual(await ours(sec(img(20, 20, 'loading="eager"')) + sec(`${img(300, 150)}${img(800, 400)}`, 'cards')), { late: true, in: '.cards', section: 2 });
    });
    await check('on a phone a picture in a later section is not late: waiting for it brings it no sooner', async () => {
      await p.setViewportSize({ width: 360, height: 900 }); assert.deepEqual(await ours(sec('bar') + sec(img(330, 200), 'picture')), { late: false, in: '.picture', section: 2 }); await p.setViewportSize({ width: 1000, height: 900 });
    });
    await check('none: below the first screen, small, hidden, a slide that is not shown, or outside the content', async () => {
      assert.equal(await ours(`${sec('<div style="height:700px"></div>')}${sec(img(800, 400))}`), null); assert.equal(await ours(sec(img(150, 150))), null); assert.equal(await ours(sec(`<div style="visibility:hidden">${img(800, 400)}</div><div style="opacity:0">${img(800, 400)}</div>`)), null); assert.equal(await ours(sec('words')), null);
    });
    await check('from the order of the files: an import of scripts.js, the header before it, a film that does not wait and its poster; nothing where the picture comes first', async () => {
      const { createServer } = await import('node:http'); const { readFileSync } = await import('node:fs'); let code = ''; let head = ''; let bar = '';
      const GIF = Buffer.from('R0lGODlhAQABAAAAACw=', 'base64'); const srv = createServer((q, a) => { const [u] = q.url.split('?'); if (u === '/scripts/scripts.js') { a.setHeader('content-type', 'text/javascript'); a.end(code); } else if (/\.js$/.test(u)) { a.setHeader('content-type', 'text/javascript'); a.end('export const x = 1;'); } else if (/\.css$/.test(u)) { a.setHeader('content-type', 'text/css'); a.end(''); } else if (/gif$/.test(u)) { a.setHeader('content-type', 'image/gif'); setTimeout(() => a.end(GIF), 150); } else if (/mp4$/.test(u)) { a.setHeader('content-type', 'video/mp4'); a.end(readFileSync(new URL(import.meta.url))); } else { a.setHeader('content-type', 'text/html'); a.end(`<!doctype html><link rel="icon" href="data:,">${head}<script type="module" src="/scripts/scripts.js"></script><body style="margin:0"><main>${bar}${sec('', 'hero')}</main>`); } });
      await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const go = async (c, h = '', first = '') => { code = c; head = h; bar = first; await p.goto(`http://127.0.0.1:${srv.address().port}/`); await p.waitForFunction(() => window.done); await p.waitForTimeout(300); return p.evaluate(firstInPage); };
      const css = (f) => `await new Promise((ok) => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '${f}'; l.onload = ok; document.head.append(l); });`; const pic = "const b = document.querySelector('.hero'); const i = new Image(); i.style.cssText = 'display:block;width:800px;height:400px'; i.src = '/media_1.gif?width=2000'; b.append(i);"; const come = 'await i.decode().catch(() => {});'; const v = (poster) => `const v = document.createElement('video'); v.muted = true; ${poster ? "v.poster = '/media_1.gif?width=1200';" : ''} v.src = '/media/a.mp4'; b.append(v);`; const end = 'window.done = true;';
      try {
        assert.deepEqual(await go(`${css('/blocks/hero/hero.css')}${pic}${come}${v(false)}${css('/styles/fonts.css')}${end}`), { late: false, in: '.hero', section: 1 });
        assert.deepEqual(await go(`import { x } from './embed.js';${css('/blocks/header/header.css')}${pic}${v(true)}${come}${end}`), { late: false, in: '.hero', section: 1, ahead: ['/scripts/embed.js', '/blocks/header/header.css'], film: '/media/a.mp4', twice: '/media_1.gif' });
        // no trip of its own: linked in the page's head; needed: what the block imports itself; the menu beside a picture further down
        assert.deepEqual(await go(`${css('/blocks/hero/hero.css')} await import('/blocks/hero/hero.js'); await import('/scripts/icons.js');${pic}${come}${end}`, '<link rel="stylesheet" href="/styles/tokens.css">'), { late: false, in: '.hero', section: 1 });
        const menu = `${css('/blocks/header/header.css')} await import('/blocks/header/header.js');`; const eager = pic.replace('i.src', "i.setAttribute('loading', 'eager'); i.src"); assert.deepEqual(await go(`${menu}${eager}${come}${end}`, '', sec('bar')), { late: false, in: '.hero', section: 2 });
        await p.setViewportSize({ width: 360, height: 900 }); assert.equal((await go(`${css('/fragments/form.css')}${eager}${come}${end}`, '', sec('bar'))).ahead, undefined); await p.setViewportSize({ width: 1000, height: 900 });
        assert.deepEqual((await go(`${css('/styles/fonts.css')}${menu}${eager}${come}${end}`, '', sec('bar'))).ahead, ['/styles/fonts.css']);
        // words that wait for the picture beside them: only with the platform's own line, and not where they lie on it
        const stock = "const loadSection = () => {}; const waitForFirstImage = 0; await loadSection(document.querySelector('.section'), waitForFirstImage);"; const shown = "const loadSection = () => {}; const waitForFirstImage = () => {}; await loadSection(document.querySelector('.section')); await waitForFirstImage(document.querySelector('.section'));";
        const words = (w, more = '') => sec(`<h1 style="margin:0;height:60px;${more}">Words</h1><p><img src="/media_2.gif" style="display:block;width:${w}px;height:${w / 2}px"></p>`);
        assert.deepEqual(await go(`${stock}${end}`, '', words(800)), { late: false, in: 'plain content', section: 1, waits: true }); assert.deepEqual(await go(`${stock}${end}`, '', words(40)), { late: false, in: 'plain content', section: 1, waits: true });
        assert.deepEqual(await go(`${shown}${end}`, '', words(800)), { late: false, in: 'plain content', section: 1 }); assert.equal(await go(`${shown}${end}`, '', words(40)), null); assert.deepEqual(await go(`${stock}${end}`, '', words(800, 'position:absolute;top:100px')), { late: false, in: 'plain content', section: 1 });
      } finally { srv.closeAllConnections(); srv.close(); }
    });
    await check('the lines in SKILL.md, run as they stand there while the picture is held back: words beside it show, words on it and beside one without a height come with it, a full window ends the search, a bar leads on; the same where a fragment stands there', async () => {
      const { readFileSync } = await import('node:fs'); const skill = readFileSync(new URL('../../SKILL.md', import.meta.url), 'utf8'); const blocks = [...skill.matchAll(/```js\n([\s\S]*?)```/g)].map((m) => m[1]); const loop = blocks.find((x) => /^ *(const|let) top = /m.test(x)); const own = blocks.find((x) => x.includes('function firstPicture')); assert.ok(loop && own);
      // the platform's two functions, from aem.js
      const PLATFORM = `async function loadSection(section, loadCallback) { if (section.dataset.sectionStatus === 'loaded') return; section.dataset.sectionStatus = 'loading'; await 0; loaded.push(section.id); section.querySelectorAll('.own picture').forEach((e) => e.replaceWith(e.firstElementChild)); const part = section.querySelector('template'); if (part) section.replaceWith(...part.content.children); if (loadCallback) await loadCallback(section); section.dataset.sectionStatus = 'loaded'; section.style.display = null; }
        async function waitForFirstImage(section) { const c = section.querySelector('img'); await new Promise((ok) => { if (c && !c.complete) { c.setAttribute('loading', 'eager'); c.addEventListener('load', ok); c.addEventListener('error', ok); } else ok(); }); }`;
      let come; const hold = async (route) => { await new Promise((ok) => { come = ok; }); await route.fulfill({ contentType: 'image/gif', body: Buffer.from('R0lGODlhAQABAAAAACw=', 'base64') }); }; await p.route('**/held.gif', hold);
      const run = async (main, w = 1000) => { await p.setViewportSize({ width: w, height: 900 }); come = null; await p.route('http://made-up.test/', (route) => route.fulfill({ contentType: 'text/html', body: `<style>body{margin:0}h1{margin:0;height:60px}img{max-width:100%;height:auto;display:block}.section[data-section-status='loading']{display:none}</style><header></header><main>${main}</main>` })); await p.goto('http://made-up.test/');
        await p.evaluate(`window.loaded = []; window.over = false; window.menu = 0; ${PLATFORM} ${own} const loadHeader = () => { window.menu += 1; }; (async () => { const doc = document; const main = doc.querySelector('main'); ${loop} window.over = true; })(); 0`);
        const look = () => p.evaluate(() => ({ h1: document.querySelector('h1').checkVisibility(), over: window.over, loaded: window.loaded.join(), menu: window.menu })); await p.waitForTimeout(150); const before = await look(); if (come) come(); await p.waitForTimeout(150); return [before, await look()]; };
      const PIC = '<p><picture><img loading="lazy" src="/held.gif" width="800" height="400"></picture></p>'; const s = (id, h) => `<div class="section" id="${id}" style="display:none">${h}</div>`; const H = '<h1>Words</h1>';
      const [a, b] = await run(s('a', H + PIC) + s('b', 'x')); assert.deepEqual(a, { h1: true, over: false, loaded: 'a', menu: 0 }); assert.deepEqual(b, { ...a, over: true });
      const [c, d] = await run(s('a', `<h1 style="position:absolute;top:80px">Words</h1>${PIC}`)); assert.equal(c.h1, false); assert.deepEqual([d.h1, d.over], [true, true]);
      const [e, f] = await run(s('a', `${H}<p><img loading="lazy" src="/held.gif"></p>`)); assert.equal(e.h1, false); assert.equal(f.h1, true); const [g] = await run(s('a', H)); assert.deepEqual(g, { h1: true, over: true, loaded: 'a', menu: 0 });
      const [full] = await run(s('a', `${H}<div style="height:900px"></div>`) + s('b', PIC)); assert.deepEqual(full, { h1: true, over: true, loaded: 'a', menu: 0 }); // a film fills the window
      const [bar, there2] = await run(s('a', H) + s('b', PIC) + s('c', 'x')); assert.deepEqual(bar, { h1: true, over: false, loaded: 'a,b', menu: 1 }); assert.equal(there2.over, true); assert.equal((await run(s('a', H) + s('b', PIC), 360))[0].over, true);
      // a block that puts an img of its own in place of the picture: still the one to wait for, though the next section has a picture
      const tall = '<img loading="lazy" src="/held.gif" width="800" height="1000">'; const [own1, own2] = await run(s('a', `<h1 style="position:absolute;top:80px">Words</h1><p class="own"><picture>${tall}</picture></p>`) + s('b', PIC)); assert.deepEqual(own1, { h1: false, over: false, loaded: 'a', menu: 0 }); assert.deepEqual(own2, { ...own1, h1: true, over: true });
      // a fragment: its sections, finished, take the place of its own section when that one is loaded (the platform's fragment block)
      const f1 = (id, ...parts) => s(id, `<template>${parts.map((h) => `<div class="section" data-section-status="loaded">${h}</div>`).join('')}</template>`);
      const [on, on2] = await run(f1('a', `<h1 style="position:absolute;top:80px">Words</h1>${PIC}`) + s('b', PIC)); assert.deepEqual(on, { h1: false, over: false, loaded: 'a', menu: 0 }); assert.deepEqual(on2, { ...on, h1: true, over: true });
      const [bar2] = await run(f1('a', H) + s('b', PIC) + s('c', 'x')); assert.deepEqual(bar2, bar); assert.deepEqual((await run(f1('a', H, 'more') + s('b', PIC)))[0], bar); assert.deepEqual((await run(f1('a', `${H}<div style="height:900px"></div>`) + s('b', PIC)))[0], full);
      for (const rest of ['', s('b', PIC)]) assert.deepEqual((await run(H + f1('a') + rest))[0], { h1: true, over: true, loaded: 'a', menu: 0 }); // an empty one ends the search, without an error
    });
  } finally { await browser.close(); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
