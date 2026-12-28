#!/usr/bin/env node
/**
 * check-once.mjs: a page that failed is measured first when it is checked again, and the live page is looked at once more only where it
 * still fails. Also a check without --only where nothing is recorded as delivered. Real Chrome, local servers. Run: node check-once-looks.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const CSS = 'body{margin:0;font:16px/1.4 sans-serif}section{height:1200px;padding:20px;box-sizing:border-box;background:#e8eef7}\n';
const part = (h) => (h ? `<section style="height:${h}px;background:#f7ede8"></section>` : '');
const extra = { build: { fixed: 60, wrong: 60, moved: 60, tall: 0 }, live: {} }; // px that each side is too high
const t = await siteFixture('check-once-looks', { slugs: ['fixed', 'wrong', 'moved', 'tall'], css: CSS, body: (p, side) => `<main><section><p>The page called ${p}</p></section>${part(extra[side][p])}</main>` });
if (!t) process.exit(0);
let r; const looks = (slug) => t.steps('second look').filter((x) => x.slug === slug).length;
const S = 'stardust/state.json'; const C = 'stardust/rollout/coverage/pages.json';
await t.check('nothing is recorded as delivered: every page whose document is here is checked, and the output says so', async () => {
  r = await t.freeze(); assert.equal(r.code, 0, r.out); const was = t.get(C); t.put(C, '{"pages":[]}');
  r = await t.run(); assert.equal(r.code, 2, r.out); assert.match(r.out, /4 of 4 page\(s\) are not recorded as delivered and are checked too, their documents are here: fixed, wrong, moved, tall/); assert.match(r.out, /1 of 4 page\(s\) pass/); t.put(C, was);
  assert.equal(t.steps('second look').length, 0); for (const p of ['fixed', 'wrong', 'moved']) assert.equal(t.record(p).fails, 1);
});
await t.check('nothing to check: one line says why, exit 1', async () => {
  const was = t.get(S); const cov = t.get(C); t.put(C, '{"pages":[]}'); t.put(S, '{"pages":[]}'); r = await t.run(); t.put(S, was); t.put(C, cov); assert.equal(r.code, 1, r.out); assert.match(r.out, /^check-once: nothing to check: .*state\.json lists no pages/m);
});
await t.check('fixed since it failed: it passes and the live page is not loaded', async () => {
  extra.build.fixed = 0; r = await t.run('--only', 'fixed'); assert.equal(r.code, 0, r.out); assert.equal(looks('fixed'), 0, r.out); assert.equal(t.record('fixed').pass, true); assert.doesNotMatch(r.out, /looked again/);
});
await t.check('changed and still wrong: looked at again as before (four times for a height), then the round counts', async () => {
  extra.build.wrong = 90; r = await t.run('--only', 'wrong'); assert.equal(r.code, 2, r.out); assert.equal(looks('wrong'), 4, r.out); assert.match(r.out, /wrong 360: the live page has not changed/); assert.match(r.out, /looked again at the live page where a page still failed: 1 page × width, it had changed on 0/);
  const x = t.record('wrong'); assert.equal(x.pass, false); assert.equal(x.fails, 2); assert.doesNotMatch(x.reasons.join(), /second look/); assert.equal(t.file('wrong').pending, undefined);
  extra.build.wrong = 120; r = await t.run('--only', 'wrong'); assert.equal(t.record('wrong').fails, 3, r.out); assert.equal(looks('wrong'), 4, 'one second look, not one a round');
  const G = 'stardust/replica/gates/all-360/wrong'; assert.deepEqual(JSON.parse(t.get(`${G}/rechecks.json`)).map((x) => x.actions), [false]); assert.throws(() => t.get(`${G}/actions-2/record.json`), /ENOENT/, 'only the picture fails: the actions are not recorded again');
});
await t.check('still another page than the frozen one, because the live page changed: the new one is the reference, and it passes in the same check', async () => {
  const A = 'stardust/replica/gates/all-360/moved'; const old = JSON.parse(t.get(`${A}/actions/record.json`)).at; extra.live.moved = 60; const shots = t.steps('picture').filter((x) => x.slug === 'moved').length; r = await t.run('--only', 'moved'); assert.equal(r.code, 0, r.out); assert.equal(looks('moved'), 2, r.out); assert.match(r.out, /moved 360: the live page has changed: it is the reference now/); assert.equal(t.record('moved').pass, true); assert.equal(t.steps('picture').filter((x) => x.slug === 'moved').length, shots + 2, 'measured, looked at, measured against the new one');
  assert.notEqual(JSON.parse(t.get(`${A}/actions/record.json`)).at, old, 'the new reference has the actions of the new page'); assert.deepEqual(JSON.parse(t.get(`${A}/rechecks.json`)).map((x) => [x.action, x.actions]), [['replace', true]]);
});
await t.check('too high at three widths: that is no layout by chance, so one second look a width and no more', async () => {
  const wide = ['--widths', '360,768,1440']; r = await t.freeze(...wide, '--only', 'tall'); assert.equal(r.code, 0, r.out); for (const px of [60, 90]) { extra.build.tall = px; r = await t.run('--only', 'tall', ...wide); assert.equal(r.code, 2, r.out); }
  assert.deepEqual(t.steps('second look').filter((x) => x.slug === 'tall').map((x) => x.width).sort((a, b) => a - b), [360, 768, 1440]); assert.ok(Object.values(t.file('tall').widths).every((x) => !x.pass && x.fails === 2), r.out);
});
t.end();
