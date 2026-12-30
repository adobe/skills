#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * The words of a field are those a visitor sees: not what a tick box sends, nor the name of a field. A box that is missing is still told. Real Chrome, no server.   node test/actions-fields.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareActions, sayAction } from '../actions-compare.mjs';
import { recordActions } from '../actions-use.mjs';

const { newContext, openBrowser } = await import('../../../stardust/scripts/browser.mjs'); let browser; try { browser = await openBrowser({ mode: 'chrome' }); } catch { console.log('skip  actions-fields (playwright not importable from the scripts dir)'); process.exit(0); }
const root = mkdtempSync(join(tmpdir(), 'actions-fields-')); let k = 0; const GROUPS = { place: [['houses-and-forges', 'Houses'], ['mills', 'Mills']], cost: [['free-of-charge', 'Free']] };
const use = async ({ value = (v) => v, groups = Object.keys(GROUPS), day = '1' }) => {
  const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); const box = ([v, l]) => `<label><input type="checkbox" value="${value(v, l)}"> ${l}</label>`;
  const body = `<main><h1>Visits</h1><button onclick="f.hidden=!f.hidden">Filters</button><form id="f" hidden>${Object.keys(GROUPS).map((g) => `<h2>By ${g}</h2>${groups.includes(g) ? GROUPS[g].map(box).join('') : ''}`).join('')}<select name="${value('when-to-go', 'w')}"><option value="${day}">Today</option></select><input name="${value('postal-area', 'q')}"><input value="${day === '1' ? 'Leeds' : 'York'}"></form></main>`;
  await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/20px Arial}main{padding:200px 20px}label{display:block}[hidden]{display:none}</style>${body}</html>` }));
  await p.goto('http://a.test/'); k += 1; const r = await recordActions(p, join(root, String(k)), { width: 1440 }); await c.close(); return r;
};
const say = (l, b) => compareActions(l, b, { place: (h) => h }).problems.map(sayAction).join('\n');
try {
  const [live, same, less, other] = await Promise.all([use({}), use({ value: (v, l) => l }), use({ value: (v, l) => l, groups: ['place'] }), use({ day: '2' })]); const said = live.controls.find((c) => c.text === 'Filters').did.appeared.filter((r) => r.k === 'field').map((r) => r.t);
  assert.deepEqual(said, ['', '', '', 'Today', '', 'Leeds']); console.log('✓ the words of a field are those that can be read in it');
  assert.equal(say(live, same), ''); console.log('✓ boxes that send another value, fields with another name: no fault');
  assert.match(say(live, less), /Filters.*words missing: free/); console.log('✓ a group without its box is told'); assert.match(say(live, other), /words missing: leeds/); console.log('✓ a value that is read in the field counts');
} catch (e) { console.log(`✗ ${e.stack.slice(0, 1500)}`); process.exitCode = 1; } finally { await browser.close(); rmSync(root, { recursive: true, force: true }); }
