#!/usr/bin/env node
/**
 * check-once.mjs says where a failing page differs from what it has compared already, and ends with its last verdict; what stands in which
 * part, live and ours, is loaded only when it is asked for. Real Chrome, local servers. Run: node check-once-detail.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const G = 'stardust/replica/gates/check'; const names = { right: 'A page that is right', wrong: 'A page that lacks a part' };
const t = await siteFixture('check-once-detail', { slugs: Object.keys(names), css: 'body{margin:0;font:16px/1.4 sans-serif}section{height:400px;padding:20px;box-sizing:border-box;background:#e8eef7}section+section{background:#27408b;color:#fff}\n',
  body: (p, side) => `<main><section><h1>${names[p]}</h1></section>${p === 'wrong' && side === 'build' ? '' : '<section><h2>Opening hours</h2><p><a href="/right">Plan a visit</a></p></section>'}<section><h2>Prices</h2></section></main>` });
if (!t) process.exit(0);
let r = await t.freeze(); assert.equal(r.code, 0, r.out);
await t.check('nothing is asked before there is a verdict, and only by page and width', async () => {
  r = await t.cmd('detail', 'wrong', '--width', '360'); assert.equal(r.code, 1); assert.match(r.out, /no check has judged wrong at 360 px yet/); r = await t.cmd('detail', 'wrong'); assert.equal(r.code, 1); assert.match(r.out, /detail needs <slug> and --width/);
});
await t.check('a failing page: its places come with the verdict and no page is loaded after it; the output names the command, the missing text is named as before', async () => {
  r = await t.cmd('--eds-host', t.page, '--widths', '360'); assert.equal(r.code, 2, r.out); assert.match(r.out, /✗ wrong — [^\n]*missing text \d+: [^\n]*opening hours/i); assert.match(r.out, /places wrong-360: [^\n]*worst bands y \d+ [\d.]+%/); assert.doesNotMatch(r.out, /places right-/); assert.match(r.out, /check-once\.mjs detail wrong --width 360 /);
  const v = JSON.parse(t.get(`${G}/detail/wrong-360.json`)); assert.ok(v.bands.length); assert.equal(v.findings, undefined);
  const count = () => t.loads.build; const all = count(); r = await t.cmd('--eds-host', t.page, '--widths', '360', '--no-detail', '--only', 'wrong'); assert.equal(r.code, 2, r.out); assert.doesNotMatch(r.out, /places /); const quiet = count() - all;
  r = await t.cmd('--eds-host', t.page, '--widths', '360', '--only', 'wrong'); assert.match(r.out, /places wrong-360/); assert.equal(count() - all - quiet, quiet, 'with the places it loads no more than without them');
});
await t.check('asked for: one load, what is missing in which part; the verdict and the rounds stay', async () => {
  const was = t.file('wrong'); const n = t.loads.build; r = await t.cmd('detail', 'wrong', '--width', '360'); assert.equal(r.code, 0, r.out); assert.match(r.out, /MISSING HEADING: [^\n]*opening hours/i); assert.match(r.out, /detail wrong at 360 px: \d+ finding\(s\), missing [1-9]/);
  assert.equal(t.loads.build, n + 1); const v = JSON.parse(t.get(`${G}/detail/wrong-360.json`)); assert.ok(v.bands.length && v.findings.length && v.totals.missing); assert.deepEqual(t.file('wrong'), was);
});
t.end();
