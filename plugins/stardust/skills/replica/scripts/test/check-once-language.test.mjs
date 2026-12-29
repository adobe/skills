#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs, with a real Chrome: a page that shows a note to visitors of one language only. Our page is read and used in the language the live record was
 * taken in, whatever this machine speaks.
 *   node test/check-once-language.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const G = 'stardust/replica/gates'; const spoken = Intl.DateTimeFormat().resolvedOptions().locale; const tag = /^de/.test(spoken) ? 'fr-FR' : 'de-DE'; // not this machine's
const note = `<div id="note" hidden><p>For readers abroad</p><button type="button" onclick="this.parentElement.remove()">Hide this note</button></div><script>if (navigator.language === '${tag}') document.querySelector('#note').hidden = false;</script>`;
const t = await siteFixture('check-once-language', { slugs: ['abroad'], css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:900px;background:#e8eef7}\n', body: (p) => `<main><h1>Page ${p}</h1>${note}<p>Our news</p></main>` });
if (!t) process.exit(0);
const freeze = await t.freeze('--locale', tag); assert.equal(freeze.code, 0, freeze.out); const r = await t.run();
const names = (side) => JSON.parse(t.get(`${G}/all-360/abroad/${side}/record.json`)).controls.map((c) => c.says || c.text);
await t.check('the live record has the note and its language', () => { assert.deepEqual(names('actions'), ['Hide this note']); assert.equal(JSON.parse(t.get(`${G}/all-360/abroad/baseline.json`)).flags.locale, tag); });
await t.check('ours has it too, in its text and among its actions, and passes', () => { assert.equal(t.record('abroad').pass, true, r.out); assert.deepEqual(names('actions-here'), ['Hide this note']); });
t.end();
