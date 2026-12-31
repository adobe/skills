#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * A large drawing that shows nothing in the live picture is not seen: a visitor's computer may draw it. It is looked at twice, named, and the page does not pass on it; one that
 * starts late, a small one, a covered or hidden one, and one that is drawn, are not named. With an answer (not-seen.mjs) the page passes: it shows nothing by itself, like the
 * clear canvas over a page that draws after a press, or it was built and a person looks once. The answer falls with the page, the block or the live picture. Real Chrome.   node test/check-once-empty-drawing.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { emptyItems, measureDrawings } from '../capture-moves.mjs';
import { forClose, judged, newSince } from '../not-seen.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

assert.deepEqual([emptyItems(undefined), emptyItems([])], [[], []]); assert.match(emptyItems([{ name: 'canvas.wave', at: [0, 900, 320, 240] }])[0].text, /^the drawing at y 900 \(canvas\.wave, 320×240\) is empty .*NOT SEEN/);
const canvas = (id, js = '', style = '', [w, h] = [320, 240]) => `<canvas id="${id}" class="${id}" width="${w}" height="${h}" style="display:block;${style}"></canvas>${js ? `<script>{const g=${id}.getContext('2d');g.fillStyle='#64c';${js}}</script>` : ''}`; const LINES = 'for(let i=0;i<320;i+=8)g.fillRect(i,0,4,240)';
const PARTY = 'addEventListener("click",()=>{const g=party.getContext("2d");g.fillStyle="#c46";for(let i=0;i<360;i+=20)g.fillRect(i,i,8,8)})\n'; const OVER = '<canvas id="party" width="360" height="800" style="position:fixed;inset:0;width:100%;height:100%;pointer-events:none"></canvas><script src="/party.js"></script>';
const body = { party: `<h1>Thank you</h1><p>Your gift helps.</p>${OVER}`, full: canvas('full', `${LINES}`), bare: `<h1>Waves</h1>${canvas('bare')}<p>Below</p>` };
const t = await siteFixture('check-once-empty-drawing', { slugs: ['full', 'bare', 'party'], code: { 'party.js': PARTY, 'blocks/wave/wave.js': 'export default () => {};\n' }, css: 'body{margin:0;font:16px/24px sans-serif}main{height:900px}\n', body: (p) => `<main>${body[p]}</main>` }); if (!t) process.exit(0);
const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); const { PNG } = createRequire(import.meta.url)('pngjs');
await t.check('which of eight drawings are not seen', async () => {
  const b = await openBrowser(); try {
    const page = await (await newContext(b, { viewport: { width: 1440, height: 900 } })).newPage(); const at = (n) => `position:absolute;left:${(n % 4) * 350}px;top:${n < 4 ? 20 : 300}px`;
    await page.setContent(`<body style="margin:0">${canvas('drawn', LINES, at(0))}${canvas('empty', '', at(1))}${canvas('faint', 'g.fillStyle="rgba(100,60,200,.01)";g.fillRect(0,0,320,240)', at(2))}${canvas('late', `setTimeout(()=>{${LINES}},4000)`, at(3))}${canvas('small', '', at(4), [160, 120])}${canvas('covered', '', at(5))}<div style="${at(5)};width:320px;height:240px;background:#fc0"></div>${canvas('hidden', '', `${at(6)};opacity:0`)}${canvas('dot', 'g.fillRect(9,9,5,5)', at(7))}`);
    const r = await measureDrawings(page, { shot: async () => PNG.sync.read(await page.screenshot()), vh: 900 }); assert.deepEqual(r.empty.map((x) => x.name.replace(/.*\./, '')).sort(), ['dot', 'empty', 'faint']); assert.deepEqual(r.empty.find((x) => /empty/.test(x.name)).at, [350, 20, 320, 240]);
    await page.setContent(`<body style="margin:0"><div style="height:2000px"></div><div id="l" style="height:900px"></div><script>new IntersectionObserver(([e],o)=>{if(!e.isIntersecting)return;o.disconnect();setTimeout(()=>{l.innerHTML='<canvas class="wave" width="320" height="240"></canvas>'},300)}).observe(l)</script><div style="height:900px">${canvas('first', LINES)}</div>`);
    const late = await measureDrawings(page, { shot: async () => PNG.sync.read(await page.screenshot()), vh: 900 }); assert.deepEqual(late.empty.map((x) => x.name), ['canvas.wave'], 'one that is put in once its place was in view');
  } finally { await b.close(); }
});
const freeze = await t.freeze(); const base = (p) => JSON.parse(t.get(`stardust/replica/gates/all-360/${p}/baseline.json`));
const seen = t.loads.live; await t.check('the freeze says it, and the live picture keeps it', () => { assert.equal(freeze.code, 0, freeze.out); assert.deepEqual([base('full').empty, base('bare').empty.map((x) => x.name), base('party').empty.map((x) => x.name)], [[], ['canvas#bare.bare'], ['canvas#party']]); });
const passes = () => ['full', 'bare', 'party'].map((p) => t.record(p).pass); const enter = (...args) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/not-seen.mjs', ...args], { cwd: t.cwd }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
const PRESS = ['--page', 'party', '--name', 'canvas#party', '--script', `${t.page}/party.js`, '--why', 'it is filled after a press only']; const WAVE = ['--page', 'bare', '--name', 'canvas#bare.bare', '--script', 'wave.txt', '--words', 'renderer.render(scene', '--why', 'a violet wave', '--built'];
await t.check('the pages with an empty place do not pass, the other one does, and the line names the way out', async () => { const r = await t.run(); assert.notEqual(r.code, 0); assert.match(r.out, /NOT SEEN[^\n]*not-seen\.mjs --page/); assert.deepEqual(passes(), [true, false, false], r.out); assert.match((await enter()).out, /bare at 360: canvas#bare\.bare: NO ANSWER/); });
await t.check('an answer needs words that stand in the script, a thing the check named, and a block that is here', async () => {
  t.put('wave.txt', 'const scene = new Scene(); renderer.render(scene, camera);'); for (const [args, why] of [[[...PRESS, '--words', 'draws nothing at all'], /do not stand in/], [[...PRESS, '--words', 'click'], /12 characters/], [['--page', 'full', ...PRESS.slice(2), '--words', 'addEventListener("click"'], /does not name/], [[...WAVE, 'blocks/foam'], /blocks\/foam is not here/]]) { const r = await enter(...args); assert.equal(r.code, 1, r.out); assert.match(r.out, why); }
  const loads = () => { try { return t.get('stardust/replica/live-loads.jsonl').split('\n').filter((l) => /never\.example/.test(l)).length; } catch { return 0; } };
  const from = (script, words = 'addEventListener("click"') => enter(...PRESS.slice(0, 5), script, ...PRESS.slice(6), '--words', words);
  for (const final of [true, false]) { t.put('stardust/replica/live-stopped/never.example.json', JSON.stringify({ at: 'x', url: 'https://never.example/', marker: 'a block page', final })); const r = await from('https://www.never.example/a.js'); assert.equal(r.code, 1); assert.match(r.out, /STOPPED: never\.example/); assert.equal(loads(), 0, 'a site that refused us is not asked'); }
  const guard = createServer((q, r) => { r.statusCode = q.url === '/no.js' ? 403 : q.url === '/gone.js' ? 404 : 200; r.setHeader('content-type', 'text/html'); r.end('Access denied addEventListener("click"'); }); await new Promise((ok) => { guard.listen(0, '127.0.0.1', ok); }); const at = `http://127.0.0.1:${guard.address().port}`;
  for (const f of ['no.js', 'page.js']) { const r = await from(`${at}/${f}`); assert.equal(r.code, 1, f); assert.match(r.out, /is refused .*do not try another way in, tell the owner/); assert.doesNotMatch(r.out, /save/); } assert.match((await from(`${at}/gone.js`)).out, /answers 404: is it the address/); guard.close();
  const own = JSON.parse(t.get('stardust/state.json')).pages.find((x) => x.slug === 'party').url; t.put('stardust/current/pages/party.html', '<script>const inside = "a script in the page";</script>'); const before = t.loads.live; assert.match((await from(`${own}/`, 'no such words here')).out, /do not stand in/); assert.equal(t.loads.live, before, 'the saved page is read, the live one is not asked');
  assert.throws(() => t.get('stardust/replica/not-seen.json'));
});
await t.check('with their answers both pass: one is for the report, the other for a person', async () => {
  for (const r of [await enter(...PRESS, '--words', 'addEventListener("click"'), await enter(...WAVE, 'blocks/wave')]) assert.equal(r.code, 0, r.out); const kept = JSON.parse(t.get('stardust/replica/not-seen.json')).answers.map((a) => t.get(a.kept)); assert.equal(kept.length, 2); assert.ok(kept[0].startsWith('addEventListener("click"')); assert.equal(kept[1], t.get('wave.txt'));
  const r = await t.run(); assert.deepEqual(passes(), [true, true, true], r.out); const rows = JSON.parse(t.get('stardust/replica/gates/check/summary.json')).rows; const c = forClose(rows); assert.equal(c.person.length, 1); assert.match(c.person[0].text, /^\/bare at 360: canvas#bare\.bare .*a violet wave.*blocks\/wave/); assert.equal(c.nothing.length, 1); assert.match(c.nothing[0].text, /^\/party .*after a press only.*party\.js, character 0/);
  assert.deepEqual(forClose(rows.map((x) => ({ ...x, pass: false }))), { person: [], nothing: [] });
});
await t.check('they stand in the next check, and fall with the page and with the block', async () => {
  let r = await t.run(); assert.deepEqual(passes(), [true, true, true], r.out); t.put('content/party.html', '<main><div>party two</div></main>'); t.put('blocks/wave/wave.js', 'export default () => 1;\n');
  r = await t.run(); assert.deepEqual(passes(), [true, false, false], r.out); assert.match(r.out, /has fallen, the page is new/); assert.match(r.out, /has fallen, blocks\/wave is new/); assert.equal(t.loads.live, seen, 'no look at the live page for want of an answer');
});
await t.check('it falls with the live picture, is no answer at another width, and two of one name are two', () => {
  const a = { page: 'x', kind: 'empty', name: 'canvas.a', live: { 360: 'one' }, doc: 'd', at: '2026-01-01T10:00:00Z', why: 'w', place: 'p' }; assert.deepEqual([newSince(a, 360, { live: 'one', doc: 'd' }), newSince(a, 360, { live: 'two', doc: 'd' }), newSince(a, 1440, { live: 'one', doc: 'd' })], [null, 'the live picture', 'the live picture']);
  const j = judged([1, 2].map(() => ({ kind: 'empty', name: 'canvas.a', text: 't' })), { slug: 'x', width: 360, answers: [a], now: { live: 'one', doc: 'd' } }); assert.deepEqual(j.unseen.map((u) => [u.name, !!u.answer]), [['canvas.a', true], ['canvas.a (2)', false]]); assert.equal(j.problems.length, 1);
});
await t.end();
