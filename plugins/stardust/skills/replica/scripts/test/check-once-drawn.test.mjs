#!/usr/bin/env node
/* eslint-disable no-console, max-len, object-curly-newline */
/**
 * check-once.mjs readPage: what a page draws is read when the pictures it has asked for are there, so the same page gives the same look each time.
 * One that never answers holds the read for some seconds and is written down; a lazy one in a closed panel is not asked for and holds nothing.
 * Real Chrome, a local server.   Run: node <this file>
 */
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { PICTURES_MS, readPage, widthResult } from '../check-once.mjs';
import * as front from '../../../stardust/scripts/browser.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 1200)}`); } };
await check('what had not come is kept in the record of the width', () => { assert.deepEqual(widthResult(null, { look: 'x', late: ['/a.svg'] }).late, ['/a.svg']); assert.equal('late' in widthResult(null, { look: 'x' }), false); });
try { createRequire(import.meta.url).resolve('playwright'); } catch { console.log('skip  the browser part (playwright not importable from the scripts dir)'); process.exit(failed ? 1 : 0); }

const SVG = '<svg xmlns="http://www.w3.org/2000/svg" width="110" height="73"><path fill="#06c" d="M0 0h110v73H0z"/></svg>'; const img = (name, more = '') => `<img src="/${name}.svg" alt="" style="width:110px;height:auto" ${more}>`; const asked = [];
const main = (n) => Array.from({ length: n }, (_, i) => `<h2>Part ${i}</h2><p style="height:600px">Text ${i}</p>${img(`any-${i}`, 'loading="lazy"')}`).join('');
const PAGES = { ready: '<p>All here</p>', logo: `<p>Text</p><footer></footer><script>addEventListener('load', () => { document.querySelector('footer').innerHTML = ${JSON.stringify(`${img('late')}<p>Below the logo</p>`)}; })</script>`, order: `${main(6)}<footer>${img('any-logo')}<p>Below the logo</p></footer>`, second: `<p>Text</p><footer></footer><script>const next = (n) => { document.querySelector('footer').insertAdjacentHTML('beforeend', '<p style="margin-top:3000px">Far below</p><img src="/step-' + n + '.svg" loading="lazy" style="width:110px">'); document.querySelector('footer').lastChild.onload = () => n < 3 && next(n + 1); }; </script>${img('second-1', 'loading="lazy" onload="next(2)"')}`, never: `<p>Text</p>${img('never', 'loading="lazy"')}<p>Below</p>`, panel: `<p>Text</p><div hidden>${img('panel', 'loading="lazy"')}</div>` };
const later = { late: () => 1500, second: () => 1500, step: () => 700, any: () => Math.random() * 1800, panel: () => 0 };
const srv = createServer((q, r) => {
  const p = q.url.slice(1); if (PAGES[p]) { r.setHeader('content-type', 'text/html'); r.end(`<!doctype html><title>t</title><body style="margin:0">${PAGES[p]}`); return; }
  if (p === 'says.js') { r.setHeader('content-type', 'text/javascript'); r.end("console.error('Reviews is not configured for the domain ' + location.hostname)"); return; } if (p === 'no.js') { r.statusCode = 403; r.end(); return; }
  asked.push(p); const f = later[p.split(/[-.]/)[0]]; if (f) setTimeout(() => { r.setHeader('content-type', 'image/svg+xml'); r.end(SVG); }, f()); else if (p !== 'never.svg') { r.statusCode = 404; r.end(); }
});
await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); PAGES.widget = `<p>Text</p><script src="http://localhost:${srv.address().port}/says.js"></script>`; PAGES.closed = PAGES.widget.replace('says', 'no'); const browser = await front.openBrowser({ mode: 'chrome' });
const read = async (p) => { const t0 = Date.now(); const r = await readPage(front, browser, `http://127.0.0.1:${srv.address().port}/${p}`, 360, null); return { ...r, ms: Date.now() - t0 }; };
try {
  const ready = await read('ready'); const never = await read('never'); const panel = await read('panel');
  await check('a logo that comes late in the footer: read with it, every time the same', async () => { const l = [await read('logo'), await read('logo')]; assert.equal(l[0].look, l[1].look); assert.ok(l[0].ms >= 1500 && !l[0].late); });
  await check('pictures in any order of arrival, lazy ones too: 60 of 60 reads give one look', async () => {
    const looks = []; await Promise.all([0, 1, 2].map(async () => { while (looks.length < 60) { const n = looks.push(null) - 1; looks[n] = (await read('order')).look; } })); assert.equal(looks.length, 60); assert.equal(new Set(looks).size, 1); assert.ok(looks[0]);
  });
  await check('a lazy picture that is put in while others are waited for: asked for too', async () => { const x = await read('second'); assert.ok(asked.includes('step-3.svg'), String(asked.filter((n) => n.startsWith('step')))); assert.ok(!x.late); });
  await check('a picture that never answers: some seconds, and it is named', () => { assert.ok(never.ms < ready.ms + PICTURES_MS + 1500, `${never.ms} ms`); assert.deepEqual(never.late.map((x) => x.split('/').pop()), ['never.svg']); });
  await check('another host that does not serve our address: named, by its own words and by its answer', async () => { const by = async (p) => ((await read(p)).refusedBy || []).map((x) => `${x.host.split(':')[0]} ${x.why}`); assert.deepEqual(await by('widget'), ['localhost says "Reviews is not configured for the domain 127.0.0.1"']); assert.deepEqual(await by('closed'), ['localhost answers 403']); assert.equal(ready.refusedBy, undefined); });
  await check('a lazy picture in a closed panel is not asked for and holds nothing', () => { assert.ok(!asked.includes('panel.svg')); assert.ok(panel.ms < ready.ms + 700, `${panel.ms} ms, with nothing to wait for ${ready.ms}`); assert.ok(!panel.late); });
} finally { await browser.close(); srv.closeAllConnections(); srv.close(); }
console.log(failed ? `\n${failed} check(s) failed` : '\nall checks passed'); process.exit(failed ? 1 : 0);
