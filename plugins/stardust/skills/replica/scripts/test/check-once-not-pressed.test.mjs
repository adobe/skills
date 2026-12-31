#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a control that no check presses (its name says that a press changes something for the site) is no pass in silence. The page passes with an answer
 * (not-seen.mjs), one for several controls and pages where the same script serves them; a link of such a name with the live page's address needs none, and a button of the live page
 * that opens a window and is a form's button here needs one too. The answer falls with the block.   node test/check-once-not-pressed.test.mjs
 */
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { RULES, pressItems } from '../actions-compare.mjs';
import { forClose, judged } from '../not-seen.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

assert.deepEqual(pressItems([{ control: ['Menu', 'Buy "it" | now'], what: 'not compared', detail: 'not used on the live page: would change something' }, { control: ['A'], what: 'not compared', detail: 'not used on the live page: leads away' }]).map((x) => x.name), ['Menu › Buy ’it’ / now']); assert.deepEqual(pressItems(undefined), []);
const two = judged([1, 2].map(() => ({ kind: 'press', name: 'Report' })), { slug: 'x', width: 360, answers: [], now: {} }); assert.equal(two.problems.length, 1); assert.match(two.problems[0].text, /^2 action\(s\) NOT TRIED: .*--page x --name 'Report \| Report \(2\)'/);

const card = (n) => `<p>Offer ${n}</p><button class="v">Add to basket</button>`; const note = '<div id="w" hidden><p>Four letters a year</p></div>';
const body = { votes: () => `${card(1)}${card(2)}`, more: () => card(3), link: () => '<p>Offer 4</p><a href="/basket/add-4">Add to basket</a>',
  form: (side) => (side === 'live' ? `<button aria-expanded="false" onclick="w.hidden=!w.hidden;this.setAttribute('aria-expanded',!w.hidden)">Subscribe</button>${note}` : `<form action="/join"><button>Subscribe</button></form>${note}`) };
const slugs = Object.keys(body); const t = await siteFixture('check-once-not-pressed', { slugs, code: { 'blocks/offer/offer.js': 'export default () => {};\n' }, css: 'body{margin:0;font:16px/24px sans-serif}main{height:900px}form{margin:0}button{width:140px;height:30px;padding:0}\n', body: (p, side) => `<main><h1>Page ${p}</h1>${body[p](side)}</main><script>const basket=(b)=>{b.textContent='In your basket'};document.querySelectorAll('.v').forEach((b)=>{b.onclick=()=>basket(b)})</script>` }); if (!t) process.exit(0);
const enter = (...args) => new Promise((ok) => { const c = spawn(process.execPath, ['stardust/scripts/replica/not-seen.mjs', ...args], { cwd: t.cwd }); let out = ''; for (const s of [c.stdout, c.stderr]) s.on('data', (d) => { out += d; }); c.on('close', (code) => ok({ code, out })); });
const passes = () => slugs.map((p) => t.record(p).pass); const why = (p) => t.record(p).reasons.join('\n'); const SCRIPT = ['--script', 'offer.txt', '--words', "b.textContent='In your basket'"]; t.put('offer.txt', "const basket=(b)=>{b.textContent='In your basket'};");
let r = await t.freeze(); assert.equal(r.code, 0, r.out); const loads = t.loads.live;
await t.check('no pass in silence; a link with the same address needs no answer', async () => {
  r = await t.run(); assert.deepEqual(passes(), [false, false, true, false], r.out); assert.match(why('votes'), /^2 action\(s\) NOT TRIED: .*Don't press them on the live page either.*--page votes --name 'Add to basket \| Add to basket \(2\)'/m); assert.match(why('form'), /^1 action\(s\) NOT TRIED: .*--page form --name 'Subscribe'/m); assert.match((await enter()).out, /votes at 360: Add to basket \(2\): NO ANSWER/);
});
await t.check('a name the check did not say enters nothing, not even the others', async () => { const x = await enter('--page', 'votes', '--name', 'Add to basket | Buy', ...SCRIPT, '--why', 'w'); assert.equal(x.code, 1); assert.match(x.out, /does not name "Buy"/); assert.throws(() => t.get('stardust/replica/not-seen.json')); });
await t.check('one answer for two controls; then the pages pass, and a person presses once on ours', async () => {
  for (const x of [await enter('--page', 'votes', '--name', 'Add to basket | Add to basket (2)', ...SCRIPT, '--why', 'says that it is in the basket', '--built', 'blocks/offer'), await enter('--page', 'more', '--name', 'Add to basket', ...SCRIPT, '--why', 'the word changes', '--built', 'blocks/offer'), await enter('--page', 'form', '--name', 'Subscribe', ...SCRIPT, '--why', 'nothing to see')]) assert.equal(x.code, 0, x.out);
  r = await t.run(); assert.deepEqual(passes(), [true, true, true, true], r.out); const c = forClose(JSON.parse(t.get('stardust/replica/gates/check/summary.json')).rows); assert.equal(c.person.length, 3); assert.match(c.person[0].text, /is pressed by no check, here or on the live page: .*Built in blocks\/offer\. Press it once on ours$/); assert.equal(c.nothing.length, 1); assert.match(c.nothing[0].text, /Subscribe is pressed by no check; a press shows a visitor nothing/);
});
await t.check('it stands in the next check, and falls with the block; the live page is not asked for any of it', async () => {
  const file = 'stardust/replica/gates/check/pages/link.json'; const old = t.file('link'); old.widths[360].actions.of = old.widths[360].actions.of.replace(`rules ${RULES}`, `rules ${RULES - 1}`); old.widths[360].actions.compared = 99; t.put(file, JSON.stringify(old)); // a verdict by the rules before these
  r = await t.run(); assert.deepEqual(passes(), [true, true, true, true], r.out); const { of, compared } = t.record('link').actions; assert.ok(of.startsWith(`rules ${RULES} `) && compared !== 99, 'compared again by the rules of now'); t.put('blocks/offer/offer.js', 'export default () => 1;\n'); r = await t.run(); assert.deepEqual(passes(), [false, false, true, true], r.out); assert.match(why('votes'), /Answers entered before have fallen, blocks\/offer is new/); assert.equal(t.loads.live, loads);
});
await t.end();
