#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * A group that is folded away is closed to a visitor, whichever way the page folds it: cut off in height only, by a clip path, by containment. Pressing it shows what is in it,
 * and a panel of closed groups is the same as one that folds them another way. An empty group is told. Real Chrome, no server.   node test/actions-fold.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareActions, sayAction } from '../actions-compare.mjs';
import { recordActions } from '../actions-use.mjs';

const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch { console.log('skip  actions-fold (playwright not importable from the scripts dir)'); process.exit(0); }
const root = mkdtempSync(join(tmpdir(), 'actions-fold-')); let k = 0; const STYLE = 'body{margin:0;font:16px/20px Arial}main{padding:200px 20px;min-height:2000px}button{display:block}p{margin:0;height:20px}[hidden]{display:none}#panel{position:fixed;inset:40px 300px;overflow-y:auto;background:#fff;border:1px solid}';
const WAYS = { hidden: 'height:0;overflow:hidden', down: 'height:0;overflow-y:clip', both: 'height:0;overflow:clip', path: 'height:0;clip-path:inset(0)', paint: 'height:0;contain:paint', max: 'max-height:0;overflow:hidden' };
const group = (name, way, rows) => `<button onclick="const g=this.nextElementSibling;g.style.cssText=g.style.height==='auto'?'${way}':'height:auto'">${name}</button><div style="${way}">${rows.map((r) => `<p>${r}</p>`).join('')}</div>`;
const use = async (main) => {
  const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>${STYLE}</style><main><h1>Visits</h1>${main}<p>End</p></main></html>` }));
  await p.goto('http://a.test/'); k += 1; const r = await recordActions(p, join(root, String(k)), { width: 1440 }); await c.close(); return r;
};
const say = (l, b) => compareActions(l, b, { place: (h) => h }).problems.map(sayAction); const texts = (c) => (c?.did?.appeared || []).filter((r) => r.k === 'text').map((r) => r.t);
const GROUPS = { access: ['Accessible toilet', 'Induction loop'], cost: ['Free parking', 'Free garden'] }; const panel = (way, less = {}) => use(`<button onclick="panel.hidden=false">Filters</button><div id="panel" hidden role="dialog"><h2>Add filters</h2>${Object.entries({ ...GROUPS, ...less }).map(([n, rows]) => group(`By ${n}`, way, rows)).join('')}<button onclick="panel.hidden=true">Close</button></div>`);
try {
  const [page, live, same, less] = await Promise.all([use(Object.entries(WAYS).map(([n, way]) => group(`Open ${n}`, way, [`${n} one`, `${n} two`])).join('')), panel(WAYS.down), panel(WAYS.hidden), panel(WAYS.hidden, { cost: [] })]);
  assert.deepEqual(Object.keys(WAYS).map((n) => texts(page.controls.find((c) => c.text === `Open ${n}`))), Object.keys(WAYS).map((n) => [`${n} one`, `${n} two`])); console.log('✓ six ways to fold a group away: each is closed, and pressing it shows what is in it');
  const filters = live.controls.find((c) => c.text === 'Filters'); assert.deepEqual(texts(filters).filter((t) => /toilet|parking/.test(t)), []); assert.deepEqual(texts(filters.inside.find((c) => c.text === 'By cost')), GROUPS.cost); console.log('✓ a closed group in a panel that scrolls is not among what the panel shows');
  assert.deepEqual(say(live, same), []); console.log('✓ the same panel, folded another way: no fault'); const said = say(live, less); assert.equal(said.filter((t) => !/› Close"/.test(t)).length, 1, said.join('\n')); assert.match(said[0], /Filters › By cost.*does nothing.*Free parking/); console.log('✓ an empty group is told, once, by its name');
} catch (e) { console.log(`✗ ${e.stack.slice(0, 1500)}`); process.exitCode = 1; } finally { await browser.close(); rmSync(root, { recursive: true, force: true }); }
