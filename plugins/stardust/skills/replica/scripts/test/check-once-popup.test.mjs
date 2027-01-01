// The pop-up of an outside service on a live page, its words in a frame, as such services build it: closed by its own control, never blocked, at once, late, only at some loads, or not before the actions are used. The picture is the
// one of the page without it, its words are noted, ours passes without it, and a bar of the same service stays what it is, a part of the picture.
// Run: node plugins/stardust/skills/replica/scripts/test/check-once-popup.test.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { siteFixture } from './lib/check-fixture.mjs';

const WORDS = 'Our calming playlist Listen now';
/** The service: hidden first, shown after `ms`, its button hides it. `when` = a condition in the page. The words are in a frame, its page is not the site's. */
const popup = (ms, when = 'true') => `<style>.ub-emb-overlay,.ub-emb-iframe-wrapper{visibility:hidden}.ub-emb-overlay.ub-emb-visible,.ub-emb-iframe-wrapper.ub-emb-visible{visibility:visible}.ub-emb-backdrop{position:fixed;inset:0;background:rgba(0,0,0,.5);z-index:98}
  .ub-emb-iframe-wrapper{position:fixed;left:10%;top:60px;width:80%;height:420px;z-index:99;background:#fc0}.ub-emb-close{position:absolute;top:0;right:0;width:25px;height:25px;z-index:1}.ub-emb-iframe{border:0;width:100%;height:100%}</style>
  <div class="ub-emb-container"><div class="ub-emb-overlay"><div class="ub-emb-backdrop"></div><div class="ub-emb-scroll-wrapper"><div class="ub-emb-iframe-wrapper"><button type="button" class="ub-emb-close"></button><iframe class="ub-emb-iframe" sandbox srcdoc="<h2>Our calming playlist</h2><p>Listen now</p>"></iframe></div></div></div></div>
  <script>(() => { const all = document.querySelectorAll('.ub-emb-overlay,.ub-emb-iframe-wrapper'); const to = (on) => all.forEach((e) => e.classList.toggle('ub-emb-visible', on)); document.querySelector('.ub-emb-close').onclick = () => to(false); if (${when}) setTimeout(() => to(true), ${ms}); })();</script>`;
/** It comes at the first press, when the pictures are long taken. */
const PRESSED = popup(0, 'false').replace('if (false) setTimeout(() => to(true), 0);', "let n = 0; addEventListener('mousedown', () => { n += 1; if (n === 1) setTimeout(() => to(true), 300); });");
const BAR = '<div class="ub-emb-bar" style="position:absolute;top:0;left:0;right:0;height:40px;background:#0a0"><div class="ub-emb-bar-frame"><button type="button" class="ub-emb-close" onclick="this.closest(\'.ub-emb-bar\').remove()" aria-label="Away"></button></div></div>';
const page = (more = '') => `<main><h1>Fireworks</h1><p>${'Words of the page. '.repeat(30)}</p><button onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">More</button><p hidden>More words</p>${['Two', 'Three'].map((n) => `<button onclick="this.nextElementSibling.hidden=!this.nextElementSibling.hidden">${n}</button><p hidden>Words of ${n}</p>`).join('')}</main>${more}`;
let loads = 0; const LIVE = { now: () => popup(0), late: () => popup(4000), some: () => { loads += 1; return popup(500, String(loads % 2 === 0)); }, bar: () => BAR, press: () => PRESSED };
const s = await siteFixture('check-once-popup', { slugs: ['home', 'plain', ...Object.keys(LIVE)], width: '360,1440', css: 'body{margin:0;font:16px/1.5 Arial}main{padding:60px 20px 900px}', body: (p, side) => page(p === 'bar' ? BAR : side === 'live' && LIVE[p] ? LIVE[p]() : '') });
if (s) {
  const dir = (p, w) => join(s.cwd, `stardust/replica/gates/all-${w}/${p}`); const json = (p, w, f) => JSON.parse(readFileSync(join(dir(p, w), f), 'utf8'));
  await s.check('freeze: closed at once, late and where it comes only at some loads: picture, height and controls are those of the page without it', async () => {
    const r = await s.freeze(); assert.equal(r.code, 0, r.out); let met = 0;
    for (const w of [360, 1440]) {
      const controls = (p) => json(p, w, 'actions/record.json').controls.map((c) => c.text || c.says);
      for (const p of ['now', 'late', 'some']) {
        const b = json(p, w, 'baseline.json'); assert.equal(b.height, json('plain', w, 'baseline.json').height, `${p} ${w}`); assert.ok(readFileSync(join(dir(p, w), 'baseline.png')).equals(readFileSync(join(dir('plain', w), 'baseline.png'))), `${p} ${w}: another picture`); assert.deepEqual(controls(p), controls('plain'), `${p} ${w}`);
        if (p === 'some' && !b.popups) continue; if (p === 'some') met += 1; assert.deepEqual(b.popups, [{ service: 'Unbounce', says: WORDS }], `${p} ${w}`); assert.deepEqual(b.closedNotes, [WORDS], `${p} ${w}`);
      }
      assert.equal(json('plain', w, 'baseline.json').popups, undefined);
    }
    assert.ok(met, 'it came at no load');
  });
  await s.check('it comes while the actions are used: closed then, every control after it is still used, and the record names it', () => {
    assert.notEqual(PRESSED, popup(0, 'false')); for (const w of [360, 1440]) { const r = json('press', w, 'actions/record.json'); assert.deepEqual(r.popups, [{ service: 'Unbounce', says: WORDS }], `${w}`); assert.equal(json('press', w, 'baseline.json').popups, undefined); for (const n of ['More', 'Two', 'Three']) assert.ok(r.controls.find((c) => c.text === n).did?.appeared.length, `${n} ${w}: ${r.controls.find((c) => c.text === n).unused}`); }
  });
  await s.check('a bar of the service is not closed: it stays in the picture', () => { for (const w of [360, 1440]) { assert.equal(json('bar', w, 'baseline.json').popups, undefined); assert.ok(!readFileSync(join(dir('bar', w), 'baseline.png')).equals(readFileSync(join(dir('plain', w), 'baseline.png')))); } });
  await s.check('check: ours passes without the pop-up, at both widths', async () => { const r = await s.run(); assert.equal(r.code, 0, r.out); for (const p of ['plain', ...Object.keys(LIVE)]) for (const w of [360, 1440]) assert.equal(s.file(p).widths[w].pass, true, `${p} ${w}\n${r.out}`); });
  await s.end();
}
