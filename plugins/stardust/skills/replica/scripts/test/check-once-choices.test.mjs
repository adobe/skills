#!/usr/bin/env node
/* eslint-disable no-console, max-len */
/**
 * check-once.mjs: a filter of ours that finds nothing whatever is chosen fails its page, whose picture and texts are right; with the column in the data it passes. A page
 * without choices is loaded once. Real Chrome, local servers. Run: node test/check-once-choices.test.mjs
 */
import assert from 'node:assert/strict';
import { siteFixture } from './lib/check-fixture.mjs';

const JS = `const l = document.querySelector('ol'); if (l) { const rows = [...l.children]; const no = document.querySelector('.none'); const dialog = document.querySelector('dialog');
document.querySelector('main button').onclick = () => dialog.showModal(); dialog.querySelector('.go').onclick = () => { const want = [...dialog.querySelectorAll('input:checked')].map((e) => e.value); dialog.close();
  const found = rows.filter((r) => !want.length || want.includes(r.dataset.COLUMN)); l.replaceChildren(...found); no.hidden = found.length > 0; }; }\n`;
const list = '<button>Filters</button><p class="none" hidden>No trip was found.</p><ol><li data-type="walk"><a href="/walk">The long walk</a></li><li data-type="boat"><a href="/boat">Out by boat</a></li></ol><dialog><h2>Filters</h2><fieldset><legend>By type</legend><label><input type="checkbox" value="walk"> Walks</label><label><input type="checkbox" value="boat"> Boats</label></fieldset><button class="go">Apply</button></dialog>';
const f = await siteFixture('check-once-choices', { slugs: ['trips', 'plain'], width: 1440, code: { 'scripts/scripts.js': JS.replace('COLUMN', 'type') }, css: 'body{margin:0;font:16px/24px sans-serif;color:#222}main{height:700px}\n',
  body: (p) => `<main><h1>Page ${p}</h1>${p === 'trips' ? list : '<p>Words only.</p>'}</main><script src="/scripts/scripts.js"></script>` });
if (!f) process.exit(0); f.put('blocks/card/card.css', '.card { color: red; }\n'); f.put('scripts/scripts.js', JS.replace('COLUMN', 'kind')); let r;
await f.check('the picture is right, no choice of the filter finds anything: the page fails and the group is named', async () => {
  r = await f.freeze(); assert.equal(r.code, 0, r.out); f.loads.build = 0; r = await f.run(); assert.equal(r.code, 2, r.out); assert.equal(f.record('plain').pass, true, r.out); const x = f.record('trips'); assert.equal(x.pass, false);
  assert.match(x.reasons.join('\n'), /action "Filters › By type" finds nothing: none of its 2 choices leaves anything of the list; it says "[^"]*No trip was found\."\. Does the data have the column it asks for\?/); assert.equal(x.reasons.length, 1, x.reasons.join('\n'));
  const steps = f.steps('choices'); assert.deepEqual(steps.map((s) => [s.slug, s.groups, s.tried]), [['trips', 1, 2]]);
});
await f.check('the data has it: the page passes, after one choice', async () => { f.put('scripts/scripts.js', JS.replace('COLUMN', 'type')); r = await f.run(); assert.equal(r.code, 0, r.out); assert.equal(f.record('trips').pass, true); assert.equal(f.steps('choices').at(-1).tried, 1); });
f.end();
