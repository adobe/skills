#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a page that follows the clock is compared at the moment of its live picture, on both sides. A page that does not
 * come up with an older clock is looked at with the time of now, and that is said.
 *   node test/check-once-clock.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const G = 'stardust/replica/gates'; const CSS = 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:900px;background:#e8eef7}main.late{background:#223}\n'; let turn = Date.now() + 1e9;
// before `turn` it is day, after it night. `wrong` and `strict` have too much on our side; `strict` shows nothing on the live side when the clock is behind
const body = (p, side) => `<main><h1>Page ${p}</h1><p id="t">It is day</p><script>if(Date.now()>=${turn}){document.querySelector('main').className='late';document.querySelector('#t').textContent='It is night'}</script>${p !== 'follows' && side === 'build' ? '<p style="height:200px;background:#c00">Too much</p>' : ''}${Array.from({ length: 12 }, (_, i) => `<p>Line ${i} of ${p}</p>`).join('')}</main>${p === 'strict' && side === 'live' ? `<script>if(Date.now()<${turn})if(${turn}<Date.now()+9e8)document.querySelector('main').innerHTML='<h1>Sign in</h1>'</script>` : ''}`;
const t = await siteFixture('check-once-clock', { slugs: ['follows', 'wrong', 'strict'], css: CSS, body, env: { STARDUST_STILL_LIMIT_MS: '60000' } });
if (!t) process.exit(0);
const base = (slug) => JSON.parse(t.get(`${G}/all-360/${slug}/baseline.json`));
const from = Date.now(); const freeze = await t.freeze(); assert.equal(freeze.code, 0, freeze.out); await new Promise((r) => { setTimeout(r, 1500); }); turn = Date.now(); let r;

await t.check('the live picture says when and where its page was opened', () => { const { clock } = base('follows'); assert.ok(Date.parse(clock.at) >= from && Date.parse(clock.at) < turn, JSON.stringify(clock)); assert.equal(clock.zone, Intl.DateTimeFormat().resolvedOptions().timeZone); });
await t.check('it is night by now: a page of ours that follows the clock is compared at the moment of the picture, and passes', async () => { r = await t.run('--only', 'follows'); assert.equal(r.code, 0, r.out); assert.equal(t.record('follows').pass, true, r.out); });
await t.check('without the moment it fails: this is what the clock is for', async () => {
  const f = `${G}/all-360/follows/baseline.json`; const was = t.get(f); const { clock, ...rest } = JSON.parse(was); t.put(f, JSON.stringify(rest)); t.put('content/follows.html', '<main><div>follows, edited</div></main>');
  const n = await t.run('--only', 'follows'); assert.equal(t.record('follows').pass, false, n.out); t.put(f, was);
});
await t.check('the second look at the live page has the same clock: the page has not changed, the fault is ours', async () => {
  await t.run('--only', 'wrong'); t.put('content/wrong.html', '<main><div>wrong, edited</div></main>'); const n = await t.run('--only', 'wrong'); assert.equal(t.record('wrong').pass, false, n.out);
  const looks = JSON.parse(t.get(`${G}/all-360/wrong/rechecks.json`)); assert.deepEqual(looks.map((x) => x.action), ['same'], n.out); assert.doesNotMatch(n.out, /looked at again with the time of now/);
});
await t.check('a live page that does not come up with the older clock is looked at with the time of now, and that is said', async () => {
  const m = await t.run('--only', 'strict'); t.put('content/strict.html', '<main><div>strict, edited</div></main>'); const n = await t.run('--only', 'strict');
  assert.match(m.out + n.out, /strict 360: with the clock of the frozen picture \([^)]+\) the live page (lacks|is) [^\n]*looked at again with the time of now/); assert.equal(t.steps('older clock').length, 1, m.out + n.out); assert.ok(JSON.parse(t.get(`${G}/all-360/strict/rechecks.json`)).length, n.out);
});
t.end();
