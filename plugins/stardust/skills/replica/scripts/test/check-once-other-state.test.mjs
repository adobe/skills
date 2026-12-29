#!/usr/bin/env node
/**
 * check-once.mjs: a live page that loads in two states by chance (a share count that is there on some loads only and moves the icons below it).
 * Ours, whole, may be right against either load, by the same limits; a mix of both is right against none. One look a round, two in all, and only
 * where the first showed another state; a load that is kept is tried without a visit. Real Chrome, local servers. Run: node <this file>
 */
/* eslint-disable no-console, max-len, object-curly-newline */
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { rowsThatDiffer, stateText } from '../other-state.mjs';
import { oneMore } from '../check-once.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

assert.deepEqual(rowsThatDiffer([{ y: 0, h: 20, pct: 0 }, { y: 20, h: 20, pct: 0.1 }, { y: 60, h: 20, pct: 1 }, { y: 400, h: 20, pct: 2 }]), [[20, 80], [400, 420]]); assert.equal(stateText(null), null);
assert.match(stateText({ rows: [[20, 80]], words: [], gone: ['105 shares'], height: 0 }), /not there "105 shares"; different rows 20-80$/); assert.deepEqual([oneMore({ once: 2 }, 2), oneMore({ once: 2 }, 3), oneMore({ once: null }, 3)], [false, true, false]);
console.log('✓ what differs between two loads, in words; one more look only in a later round');

const slugs = ['chance', 'later', 'mix', 'wrong', 'calm']; const n = {}; const COUNT = { chance: ['105', ''], later: ['105', '9,522', ''], mix: ['105', '', ''], wrong: ['105', '', ''], calm: ['105'] }; const edit = {};
const ICONS = ['#111', '#06f', '#f50', '#06c'].map((c) => `<i style="background:${c}"></i>`).join('');
const CSS = 'body{margin:0;font:16px/24px sans-serif}main{height:1500px;padding-left:200px}aside{position:absolute;left:70px;top:200px;width:90px;text-align:center}.sum{height:27px;margin:0;font-size:14px;line-height:24px}i{display:block;width:24px;height:24px;margin:0 auto 26px}\n';
const t = await siteFixture('check-once-other-state', { slugs, css: CSS, width: 1440, body: (p, side) => {
  let count = ''; let gap = ''; if (side === 'live') { n[p] = (n[p] || 0) + 1; const l = COUNT[p]; count = l[Math.min(n[p], l.length) - 1]; } else if (p === 'mix') gap = '<p class="sum"></p>'; // the icons stand where the count would push them, and there is no count
  return `<main><h1>Page ${p}</h1><p>What it says.${side === 'build' && p === 'wrong' ? '' : ' And what it says next.'}</p><!-- ${side === 'build' ? edit[p] || 0 : ''} --></main><aside>${count ? `<p class="sum">${count} shares</p>` : gap}${ICONS}</aside>`;
} });
if (!t) process.exit(0);
const G = 'stardust/replica/gates/all-1440'; const looks = (slug) => { const f = join(t.cwd, G, slug, 'rechecks.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')).map((x) => `${x.action}${x.kept ? ' kept' : ''}`) : []; };
let turn = 0; const round = async (...only) => { turn += 1; for (const s of only) { edit[s] = turn; t.put(`content/${s}.html`, `<main><div>${s} ${turn}</div></main>`); } return t.run('--only', only.join(',')); };
let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await round(...slugs);
await t.check('against the frozen load, with the count, none passes; the live page is not visited for it', () => { assert.deepEqual(slugs.map((s) => t.record(s).pass), [false, false, false, false, false], r.out); assert.deepEqual(slugs.map((s) => n[s]), [1, 1, 1, 1, 1]); });
r = await round(...slugs);
await t.check('second round, one look each: right against the load without the count, whole, and the summary says what differs', () => {
  assert.equal(t.record('chance').pass, true, r.out); assert.deepEqual(looks('chance'), ['state']); assert.deepEqual(slugs.map((s) => n[s]), [2, 2, 2, 2, 2]);
  const base = JSON.parse(t.get(`${G}/chance/baseline.json`)); assert.ok(base.other.gone.some((x) => /105/.test(x)), JSON.stringify(base.other)); assert.equal(base.other.words.length, 0); assert.equal(base.variable?.length || 0, 0, 'no mask');
  assert.match(t.get('stardust/replica/gates/check/summary.md'), /chance: 1440: compared with a second state of the live page[^\n]*not there "105/); assert.deepEqual(readdirSync(join(t.cwd, G, 'chance/states')), ['1'], 'the first load is kept beside it');
});
await t.check('a mix of both states is right against none, nor is a page with a fault of its own', () => assert.deepEqual([t.record('mix').pass, t.record('wrong').pass, t.record('later').pass], [false, false, false], r.out));
r = await round('later', 'mix', 'wrong', 'calm');
await t.check('third round: one more look where the first one showed another state, and none where it did not', () => {
  assert.equal(t.record('later').pass, true, r.out); assert.deepEqual([n.later, n.mix, n.wrong, n.calm], [3, 3, 3, 2]); assert.deepEqual([t.record('mix').pass, t.record('wrong').pass, t.record('calm').pass], [false, false, false], r.out);
});
r = await round('mix', 'wrong', 'calm');
await t.check('two looks are all: a later round does not visit the live page again', () => assert.deepEqual([n.mix, n.wrong, n.calm], [3, 3, 2], r.out));
edit.back = 1; const was = n.chance; t.put('styles/styles.css', CSS.replace('.sum{height:27px', '.sum{height:27px;')); r = await round('chance');
await t.check('the page that passed passes again, against the same load, without a visit', () => { assert.equal(t.record('chance').pass, true, r.out); assert.equal(n.chance, was); });
t.end();
