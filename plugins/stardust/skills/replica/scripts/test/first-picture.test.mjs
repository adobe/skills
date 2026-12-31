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
      } finally { srv.closeAllConnections(); srv.close(); }
    });
  } finally { await browser.close(); }
}
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
