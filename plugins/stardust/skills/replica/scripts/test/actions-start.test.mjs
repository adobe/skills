#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * skills/replica/scripts/test/actions-start.test.mjs — the actions of a live page are used from where its picture shows it. The inventory taken before them pictures every
 * small icon, and the browser scrolls a row of cards for that: it is put back, and where something still stands otherwise, the record and the findings say so.
 *   node test/actions-start.test.mjs [--pure]      --pure: only what needs no browser
 */
import assert from 'node:assert/strict'; import { spawn } from 'node:child_process'; import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer } from 'node:http'; import { tmpdir } from 'node:os'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url';
import { bothSay, compareActions, sayAction } from '../actions-compare.mjs';
import { ACTIONS_VERSION, actionsText } from '../actions-use.mjs';

let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${String(e.message).slice(0, 1200)}`); } };
const done = () => { console.log(failed ? `\nactions-start: ${failed} check(s) failed` : '\nactions-start: all checks passed'); process.exit(failed ? 1 : 0); };

const did = (dx) => ({ by: 'press', appeared: [], gone: [], dx, dy: 0, scroll: 0, media: [], goes: null, none: false });
const arrow = (says, y, more) => ({ kind: 'button', at: 'page', text: '', says, x: 300, y, w: 40, h: 40, ...more });
const record = (dx, off, more = {}) => ({ version: ACTIONS_VERSION, url: 'https://a.test/', width: 1440, height: 6000, header: { key: 'k' }, used: 1, links: [], words: [], forms: [], controls: [arrow('Next', 2000, { n: 1, did: did(dx) }), arrow('Previous', 2000, { n: 2, x: 250, ...(off ? { unused: 'switched off' } : { did: did(-dx) }) }), arrow('Play', 4000, { n: 3, did: did(300) })], ...more });
const start = [{ box: 'div.cards', x: 0, y: 1900, w: 1440, h: 400, from: [0, 0], to: [1233, 0] }, { control: 'Previous', x: 230, y: 1980, w: 40, h: 40, off: false }];
const place = (h) => h; const wrong = (live, build) => compareActions(live, build, { place }).problems;

await check('the finding of a moved slider says how the live record starts; the verdict is the same, and another control far from it says nothing', () => {
  const build = record(-514, true); build.controls[2].did = did(20); const plain = wrong(record(-205, false), build); const said = wrong(record(-205, false, { start }), build);
  assert.deepEqual(said.map(({ start: s, ...p }) => p), plain); assert.equal(plain.length, 3);
  assert.deepEqual(said.map((p) => !!p.start), [true, true, false]); assert.match(sayAction(said[0]), /moves another way: -514 px, on the live page -205\. The live record does not start as the live picture: div\.cards at y 1900 is moved by 1233 px sideways; "Previous" at y 1980 is switched on\. The picture is the start to build/);
  assert.ok(!/does not start/.test(sayAction(plain[0]))); assert.equal(bothSay(said, plain, record(-205, false)).length, 3);
});
await check('the text for whoever builds the page says it too, and only where it is so', () => { assert.match(actionsText(record(-205, false, { start })), /\*\*This record does not start as the page's picture shows it\*\*: div\.cards at y 1900/); assert.ok(!/does not start/.test(actionsText(record(-205, false)))); });
if (process.argv.includes('--pure')) done();

try { await import('playwright'); await import('pngjs'); } catch { console.log('skip  actions-start, in a browser (playwright or pngjs not importable from the scripts dir)'); done(); }
const HERE = dirname(dirname(fileURLToPath(import.meta.url)));
const svg = (i) => `<svg width="24" height="24" viewBox="0 0 24 24"><path d="M${2 + i} 2h12v${8 + i}H2z" fill="hsl(${i * 50} 90% 40%)"/></svg>`;
const row = (cls = '', icons = true) => `<div class="cards ${cls}" id="r">${[0, 1, 2, 3, 4, 5].map((i) => `<div class="card"><p>Card ${'abcdef'[i]}</p>${icons ? svg(i) : ''}</div>`).join('')}</div><button id="b" aria-label="Previous">‹</button><button id="n" aria-label="Next">›</button>`;
const arrows = (when) => `<script>const set=()=>{b.disabled=r.scrollLeft<2;n.disabled=r.scrollLeft>r.scrollWidth-r.clientWidth-2};set();${when};n.onclick=()=>r.scrollBy({left:200,behavior:'instant'});b.onclick=()=>r.scrollBy({left:-200,behavior:'instant'})</script>`;
const now = "r.addEventListener('scroll',set)"; const later = "let t;r.addEventListener('scroll',()=>{clearTimeout(t);t=setTimeout(set,250)})";
const pages = {
  native: row() + arrows(now), snap: row('snap') + arrows(now), later: row('snap') + arrows(later), none: row('', false) + arrows(now),
  // its own code takes it to its end as soon as anything moves it: nothing puts that back
  stuck: row() + arrows(`${now};r.addEventListener('scroll',()=>{if(r.scrollLeft<r.scrollWidth-r.clientWidth)r.scrollLeft=r.scrollWidth})`),
};
const srv = createServer((q, s) => { const p = q.url.slice(1); s.setHeader('content-type', 'text/html'); if (!(p in pages)) { s.statusCode = 404; s.end(); return; } s.end(`<!doctype html><html lang="en"><meta charset="utf-8"><title>A page</title><style>*{box-sizing:border-box}body{margin:0;font:16px/24px Arial}.cards{display:flex;gap:0;overflow-x:auto;width:360px;margin-top:300px}.card{flex:0 0 200px;height:120px}.snap{scroll-snap-type:x mandatory;scroll-behavior:smooth}.snap .card{scroll-snap-align:start}button{width:40px;height:40px}</style><body><main><h1>A page</h1>${pages[p]}<div style="height:900px">text</div></main></body></html>`); });
await new Promise((ok) => { srv.listen(0, '127.0.0.1', ok); }); const dir = mkdtempSync(join(tmpdir(), 'start-'));
const use = (p) => new Promise((ok, no) => {
  const at = join(dir, p); const c = spawn(process.execPath, [join(HERE, 'stitch-shot.mjs'), `http://127.0.0.1:${srv.address().port}/${p}`, join(dir, `${p}.png`), '--width', '360', '--settle', '--hold-timers', '--as-live', '--snapshot', join(dir, `${p}.json`), '--actions', at]);
  let said = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { said += d; }); c.on('close', (code) => { try { assert.equal(code, 0, said); assert.ok(existsSync(join(at, 'record.json')), said); const r = JSON.parse(readFileSync(join(at, 'record.json'), 'utf8')); ok({ r, of: (n) => r.controls.find((x) => x.says === n), snap: JSON.parse(readFileSync(join(dir, `${p}.json`), 'utf8')) }); } catch (e) { no(e); } });
});
const starts = async (p, icons = 6) => {
  const { r, of, snap } = await use(p); assert.equal(r.start, undefined, JSON.stringify(r.start)); assert.equal(of('Previous').off, true, JSON.stringify(of('Previous'))); assert.equal(of('Next').did.dx, -200, JSON.stringify(of('Next').did));
  const seen = Object.values(snap.probes.contentDiff[0].roots)[0].attrs.icons.filter((i) => i.sig); assert.equal(seen.length, icons, 'every icon of the row still has its picture');
};
await check('a row that scrolls by itself starts at its first card, with all its icons pictured', () => starts('native'));
await check('one that snaps and scrolls smoothly', () => starts('snap'));
await check('one whose own code sets its arrows a quarter of a second after it has moved', () => starts('later'));
await check('a page without any of it: the same record as before', () => starts('none', 0));
await check('a row that nothing brings back: the record says how it starts', async () => { const { r } = await use('stuck'); const m = (r.start || []).find((x) => x.box); assert.ok(m, JSON.stringify(r.start)); assert.equal(m.box, 'div#r'); assert.deepEqual(m.from, [0, 0]); assert.ok(m.to[0] > 700, JSON.stringify(m)); assert.ok(r.start.some((x) => x.control === 'Next' && x.off), JSON.stringify(r.start)); });
srv.close(); rmSync(dir, { recursive: true, force: true }); done();
