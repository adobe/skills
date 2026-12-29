#!/usr/bin/env node
/* eslint-disable no-console, max-len, no-await-in-loop */
/**
 * skills/replica/scripts/test/shut-answer.test.mjs: the closed answer of a <details> is read the same way by everything that says what a visitor
 * sees: the frozen record (content-presence, the element table), the read of our page (shownInPage) and the actions. In a browser, then with check-once.mjs.
 *   node test/shut-answer.test.mjs
 */
import assert from 'node:assert/strict';
import { newContext, openBrowser } from '../../../stardust/scripts/browser.mjs';
import * as record from '../../../diff/scripts/clip-probe.mjs';
import { presenceInventoryInPage } from '../../../diff/scripts/content-presence.mjs';
import { snapshotTableInPage } from '../../../diff/scripts/live-snapshot-capture.mjs';
import * as ours from '../actions-in-page.mjs';
import { useActions } from '../actions-use.mjs';
import { shownInPage } from '../check-once.mjs';
import { siteFixture } from './lib/check-fixture.mjs';

const ANSWER = 'every day from nine to five.'; const CUT = 'd::details-content{content-visibility:visible;overflow:hidden;height:0}d[open]::details-content{height:auto}';
const faq = (attrs = '', inside = `<div><p>${ANSWER}</p></div>`) => `<details ${attrs}><summary>When is it open?</summary>${inside}</details><p>Below it</p>`;
const css = (t) => t.replace(/(^|\})d/g, '$1details'); const page = ([style, body]) => `<!doctype html><meta charset="utf-8"><style>body{font:16px/24px Arial}${css(style)}</style><main><h1>Page</h1>${body}</main>`;
const cases = { // [styles, body, is the answer seen]
  'closed by the browser itself': ['', faq(), false],
  'closed by height 0 on ::details-content': [CUT, faq(), false],
  'closed by content-visibility, although it is open': ['d::details-content{content-visibility:hidden}', faq('open'), false],
  open: ['', faq('open'), true],
  'open, with the styles that cut it': [CUT, faq('open'), true],
  'not open, and its styles show it for good': ['d::details-content{content-visibility:visible}', faq(), true],
  'see-through': ['d::details-content{content-visibility:visible;opacity:0}', faq(), false],
  'its own words, in no element': [CUT, faq('', ANSWER), false],
  'its own words, open': [CUT, faq('open', ANSWER), true],
  'fixed to the window, out of a cut answer': [CUT, faq('', `<p style="position:fixed;bottom:0;left:0">${ANSWER}</p>`), true],
  'fixed to the window, in one the browser closes': ['', faq('', `<p style="position:fixed;bottom:0;left:0">${ANSWER}</p>`), false],
  'an open one in a cut one': [CUT, `<details><summary>All questions</summary>${faq('open')}</details>`, false],
  'a cut one in an open one': [CUT, `<details open><summary>All questions</summary>${faq()}</details>`, false],
  'the heading of a cut one': [CUT, `<details><summary><h2>${ANSWER}</h2></summary><p>Ask us</p></details>`, true],
};
let failed = 0; const check = async (what, fn) => { try { await fn(); console.log(`✓ ${what}`); } catch (e) { failed += 1; console.log(`✗ ${what}\n  ${e.message.slice(0, 900)}`); } };
await check('both files hold the same two functions', () => { for (const f of ['answerShut', 'inShutAnswer']) assert.equal(String(ours[f]), String(record[f])); });
let browser = null; try { await import('playwright'); browser = await openBrowser({ mode: 'chrome' }); } catch { console.log('skip  shut-answer (playwright not importable from the scripts)'); process.exit(failed ? 1 : 0); }
const has = (t) => String(t).toLowerCase().replace(/\s+/g, ' ').includes(ANSWER);
for (const [name, c] of Object.entries(cases)) {
  const x = await newContext(browser, { viewport: { width: 900, height: 700 } }); const p = await x.newPage(); await p.setContent(page(c));
  const inventory = await p.evaluate(record.inPage(presenceInventoryInPage, {})); const { nodes } = await p.evaluate(record.inPage(snapshotTableInPage, {})); const read = await p.evaluate(ours.withAnswers(shownInPage));
  await p.evaluate(ours.withAnswers(ours.installActions)); const rows = await p.evaluate(() => Object.values(window.__sdAct.rows()));
  await check(`${name}: ${c[2] ? 'seen' : 'not seen'}, by all four`, () => assert.deepEqual({
    inventory: inventory.items.some((i) => i.state === 'visible' && has(i.text)), table: Object.values(nodes).some((n) => has(n.own)), read: has(read.text), actions: rows.some((r) => has(r.t)),
  }, { inventory: c[2], table: c[2], read: c[2], actions: c[2] }));
  if (!c[2]) await check(`${name}: what stands around it is seen`, () => { assert.ok(inventory.items.some((i) => i.text === 'Below it' && i.state === 'visible') || name.includes(' in '), JSON.stringify(inventory.items)); assert.match(read.text, /\?|All questions/); });
  await x.close();
}
for (const [name, style] of [['the browser itself', ''], ['height 0', CUT]]) {
  const x = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await x.newPage(); await p.setContent(page([style, faq()])); const r = await useActions(p, { width: 1440 }); await x.close();
  await check(`closed by ${name}: the record of the actions says what the answer is`, () => { const one = r.controls.find((q) => /When is it open/.test(q.text)); assert.ok(has(JSON.stringify(one.did)), JSON.stringify(one)); });
}
await browser.close();

const sites = { // the live page, ours, and what holds
  shut: { live: faq(), build: faq() }, other: { live: faq(), build: faq('', '<p>Ask us.</p>') }, lost: { live: faq('open'), build: faq() },
};
const t = await siteFixture('shut-answer', { slugs: Object.keys(sites), css: `body{margin:0;font:16px/24px sans-serif}main{min-height:3000px}h1,p{margin:0;height:24px}\n${css(CUT)}\n`, body: (s, side) => `<main><h1>Page ${s}</h1>${sites[s][side === 'live' ? 'live' : 'build']}</main>` });
if (t) {
  let r = await t.freeze(); assert.equal(r.code, 0, r.out); r = await t.run(); const why = (s) => t.record(s).reasons.join('; ');
  await t.check('cut on both sides: nothing is missing, and it is used', () => { assert.equal(t.record('shut').pass, true, why('shut')); assert.equal(t.record('shut').actions.used, 1); });
  await t.check('cut on both sides with another text: using it finds that', () => { assert.deepEqual(t.record('other').missing, []); assert.match(why('other'), /words missing: [^;]*every day from nine to five/i); });
  await t.check('open on the live page and cut on ours: its text is missing', () => { assert.equal(t.record('lost').pass, false); assert.match(why('lost'), /missing text 1: "every day from nine to five/i); });
  const at = 'stardust/replica/gates/all-360/shut'; const asked = t.loads.live;
  t.put(`${at}/live-snapshot.json`, t.get(`${at}/live-snapshot.json`).replace(/"schema": ?\d+/, '"schema":1')); t.put(`${at}/actions/record.json`, t.get(`${at}/actions/record.json`).replace(/"version": ?\d+/, '"version":5'));
  await t.check('a record of an older version is not judged against, and that is said', async () => { r = await t.run('--only', 'shut'); assert.match(r.out, /left out, neither passed nor failed: shut \(its live pictures were recorded by another version of these scripts: start the job "run-bg\.mjs start --name freeze -- node … check-once\.mjs freeze"/); assert.equal(t.loads.live, asked); });
  await t.check('freeze records that page again and leaves the others alone; then it passes', async () => {
    r = await t.freeze(); assert.equal(r.code, 0, r.out); assert.equal(t.loads.live, asked + 1, r.out); assert.match(t.get(`${at}/live-snapshot.json`).slice(0, 300), /"schema": ?2/); r = await t.run('--only', 'shut'); assert.equal(t.record('shut').pass, true, r.out);
  });
  await t.check('nothing failed before', () => assert.equal(failed, 0)); await t.end();
}
process.exit(failed ? 1 : 0);
