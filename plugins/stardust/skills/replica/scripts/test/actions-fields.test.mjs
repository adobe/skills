#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * The words of a field are those a visitor sees: not what a tick box sends, nor the name of a field, nor its hint once something stands in it. The page's own address in a field is the same on our host; another page's is not. A box that is missing is still told. Real Chrome, no server.   node test/actions-fields.test.mjs
 */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compareActions, sayAction } from '../actions-compare.mjs';
import { recordActions } from '../actions-use.mjs';
import { linkKey } from '../check-once.mjs';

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
  // a share panel: the page's own address in a field that nobody can type in, as the live page has it, and ours on another host
  const share = async (host, { address = `https://${host}/dogs/rex`, attrs = '' } = {}) => {
    const c = await newContext(browser, { viewport: { width: 1440, height: 900 } }); const p = await c.newPage(); await p.route('**/*', (r) => r.fulfill({ contentType: 'text/html', body: `<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title><style>body{margin:0;font:16px/20px Arial}main{padding:200px 20px}input{width:400px}[hidden]{display:none}</style><main><h1>Rex</h1><button onclick="s.hidden=!s.hidden">Share</button><div id="s" hidden><p>Page link</p><input type="text" disabled value="${address}" ${attrs}></div></main>` }));
    await p.goto(`https://${host}/dogs/rex`); k += 1; const r = await recordActions(p, join(root, String(k)), { width: 1440 }); await c.close(); return r;
  };
  const own = ['www.site.test', 'site.test', 'main--site--org.preview.test']; const place = (h) => linkKey(h, 'https://www.site.test/', own); const told = (l, b) => compareActions(l, b, { place }).problems.map(sayAction).join('\n');
  const [there, here, named, fixed, wrong, query, hash, plain, hollow, away, none] = await Promise.all([share(own[0]), share(own[2]), share(own[2], { attrs: 'aria-label="Page link" placeholder="Address"' }), share(own[2], { address: 'https://www.site.test/dogs/rex' }), share(own[2], { address: `https://${own[2]}/dogs/max` }), share(own[2], { address: `https://${own[2]}/dogs/rex?from=home` }), share(own[2], { address: `https://${own[2]}/dogs/rex#photos` }), share(own[2], { address: 'http://site.test/dogs/rex/' }), share(own[2], { address: '', attrs: 'aria-label="Page link"' }), share(own[2], { address: 'https://other.test/dogs/rex' }), share(own[2], { address: '' })]);
  assert.deepEqual(named.controls.find((c) => c.text === 'Share').did.appeared.filter((r) => r.k === 'field').map((r) => r.t), [`https://${own[2]}/dogs/rex`]); console.log('✓ a field with something in it is read by that, not by its name or its hint');
  for (const b of [here, named, fixed, plain]) assert.equal(told(there, b), ''); console.log('✓ the page\'s own address, with our host or the live one, named or not: no fault');
  assert.match(told(there, query), /Share.*words too many: from home/); assert.match(told(there, hash), /Share.*words too many: photos/); assert.match(told(there, hollow), /Share.*words missing: own address dogs rex/);
  const notes = (l, b) => compareActions(l, b, { place }).notes.map(sayAction).join('\n'); assert.equal(told(named, here), ''); assert.match(notes(named, here), /Share.*not called as on the live page.*page link/); assert.doesNotMatch(notes(named, named) + notes(there, named), /not called/); console.log('✓ a filled field that has a name on the live page and none here: a note');
  assert.match(told(there, wrong), /Share.*words missing: rex/); assert.match(told(there, away), /Share.*words missing/); assert.match(told(there, none), /Share.*words missing: own address dogs rex/); console.log('✓ the address of another page, of another site, or none: told');
} catch (e) { console.log(`✗ ${e.stack.slice(0, 1500)}`); process.exitCode = 1; } finally { await browser.close(); rmSync(root, { recursive: true, force: true }); }
